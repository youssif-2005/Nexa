"""Telegram connection (Phase 4b): connect a bot, check the channel, link the owner, test, publish.

Security (decision P4B-TOKEN):
- The token is checked with getMe, then stored only encrypted (Fernet, TELEGRAM_TOKEN_ENCRYPTION_KEY).
  The API returns the mask only ("123456:••••wxyz"); the full token never leaves the server again.
- Nothing here logs a token or puts one in an error (see app.telegram.api).
- Connecting needs the owner's explicit consent (consent_at, consent_by).
- Only the linked owner chat can act (owner linking uses a one-time code: hashed, 15 minutes, single use).
- Approval buttons and owner commands live in app.telegram.approvals (Phase 4c).
"""

import hashlib
import hmac
import logging
import re
import secrets
from datetime import timedelta

from cryptography.fernet import Fernet, InvalidToken
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.automation import clock
from app.automation.channels import ChannelError, PublishResult
from app.core import ratelimit
from app.core.config import get_settings
from app.core.errors import AppError
from app.core.ids import new_id
from app.models import ChannelConnection, File, GeneratedImageRow, Post, TelegramUpdate
from app.services.files import storage_path
from app.telegram.api import CAPTION_LIMIT, TEXT_LIMIT, TOKEN_RE, Bot, TelegramError, tg_len

log = logging.getLogger("nexa.telegram")

CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"  # no 0/O, 1/I
CODE_TTL = timedelta(minutes=15)
ALLOWED_UPDATES = ["message", "my_chat_member", "callback_query"]
CHANNEL_RE = re.compile(r"^(@[A-Za-z][A-Za-z0-9_]{3,31}|-100\d{5,15})$")

# What the bot says in the owner's private chat (Arabic first: the owner chose Arabic at sign-up).
SAY = {
    "linked": "تمام يا {name}! حسابك اتربط بـ MINTA. هنا هتوصلك إشعارات البوستات والموافقات.",
    "bad_code": "الكود ده مش صح أو انتهى. اطلب كود جديد من صفحة الربط في MINTA.",
    "test": "رسالة تجربة من MINTA ✅\nالبوت شغال وبيوصلك.\nالقناة: {channel}",
    "channel_ok": "{title} (البوت يقدر ينشر فيها)",
    "channel_missing": "لسه مفيش قناة متظبطة",
    "channel_bad": "{title} (فيها مشكلة، افتح صفحة الربط)",
}


# ---------- token encryption ----------


def _fernet() -> Fernet:
    key = get_settings().telegram_token_encryption_key
    if not key:
        raise AppError("tg_key_missing", 500)
    try:
        return Fernet(key.encode())
    except ValueError:
        raise AppError("tg_key_missing", 500) from None


def encrypt(token: str) -> str:
    return _fernet().encrypt(token.encode()).decode()


def decrypt(enc: str) -> str:
    try:
        return _fernet().decrypt(enc.encode()).decode()
    except InvalidToken:
        raise AppError("tg_key_missing", 500) from None  # the key changed: the owner reconnects the bot


def mask(token: str) -> str:
    return f"{token.split(':', 1)[0]}:••••{token[-4:]}"


def bot_for(conn: ChannelConnection) -> Bot:
    return Bot(decrypt(conn.credentials_enc or ""))


# ---------- reading ----------


def get_conn(db: Session, wid: str) -> ChannelConnection | None:
    return db.scalar(select(ChannelConnection).where(ChannelConnection.workspace_id == wid,
                                                     ChannelConnection.platform == "telegram",
                                                     ChannelConnection.status == "connected"))  # fmt: skip


def _need(db: Session, wid: str) -> ChannelConnection:
    conn = get_conn(db, wid)
    if conn is None:
        raise AppError("tg_not_connected", 409)
    return conn


def ready(conn: ChannelConnection | None) -> bool:
    """Posts can go out: a working bot and a channel where it may post."""
    return bool(conn and conn.channel_ok and conn.channel_id and conn.last_error != "invalid_token")


def out(conn: ChannelConnection | None) -> dict:
    if conn is None:
        return {"connected": False}
    o = {
        "connected": True,
        "botName": conn.bot_username,
        "botTitle": conn.bot_name,
        "tokenMasked": conn.token_mask,
        "connectedAt": conn.connected_at.isoformat() if conn.connected_at else None,
        "channel": {"ref": conn.channel_ref, "title": conn.channel_title, "ok": conn.channel_ok}
        if conn.channel_ref
        else None,
        "detectedChannel": conn.detected_channel if conn.detected_channel and not conn.channel_ok else None,
        "ownerLinked": bool(conn.owner_chat_id),
        "ownerName": conn.owner_name,
        "lastError": conn.last_error,
        "ready": ready(conn),
    }
    return o


# ---------- connect / disconnect ----------


def _api_error(e: TelegramError) -> AppError:
    if e.code == "invalid_token":
        return AppError("tg_invalid_token", 422)
    if e.code == "rate_limited":
        after = int(e.retry_after or 30)
        return AppError("tg_rate_limited", 429, {"retryAfter": after}, headers={"Retry-After": str(after)})
    return AppError("tg_network", 502)


def _setup_updates(bot: Bot, conn: ChannelConnection) -> None:
    s = get_settings()
    if s.telegram_mode == "webhook" and s.public_base_url:
        bot.call("setWebhook", {"url": f"{s.public_base_url.rstrip('/')}/api/v1/telegram/webhook/{conn.id}",
                                "secret_token": conn.webhook_secret, "allowed_updates": ALLOWED_UPDATES})  # fmt: skip
    else:
        bot.call("deleteWebhook", {"drop_pending_updates": False})  # getUpdates refuses while a webhook is set
    try:  # the owner commands in the bot's menu (private chats); nice to have, never blocks connecting
        from app.telegram.approvals import COMMANDS

        bot.call("setMyCommands", {"commands": COMMANDS, "scope": {"type": "all_private_chats"}})
    except TelegramError as e:
        log.info("setMyCommands failed: %s", e.code)


def connect(db: Session, wid: str, user_id: str, token: str, consent: bool) -> dict:
    if not consent:
        raise AppError("consent_required", 422)
    ratelimit.check(f"tg-connect:{wid}", 10, 3600)
    token = token.strip()
    if not TOKEN_RE.match(token):
        raise AppError("tg_invalid_token", 422)
    bot = Bot(token)
    try:
        me = bot.get_me()
    except TelegramError as e:
        raise _api_error(e) from None
    if not me.get("is_bot"):
        raise AppError("tg_invalid_token", 422)
    taken = db.scalar(select(ChannelConnection.id).where(ChannelConnection.bot_id == me["id"],
                                                         ChannelConnection.status == "connected",
                                                         ChannelConnection.workspace_id != wid))  # fmt: skip
    if taken:
        raise AppError("tg_bot_in_use", 409)
    conn = db.scalar(select(ChannelConnection).where(ChannelConnection.workspace_id == wid,
                                                     ChannelConnection.platform == "telegram"))  # fmt: skip
    if conn is None:
        conn = ChannelConnection(id=new_id("chn"), workspace_id=wid, platform="telegram", update_offset=0)
        db.add(conn)
    elif conn.bot_id != me["id"]:
        # Another bot: what we knew about the old one (channel, owner chat, updates) does not apply.
        _reset(db, conn)
    now = clock.now()
    conn.status, conn.credentials_enc, conn.token_mask = "connected", encrypt(token), mask(token)
    conn.bot_id, conn.bot_username, conn.bot_name = me["id"], me.get("username"), me.get("first_name")
    conn.consent_at, conn.consent_by, conn.connected_at, conn.last_error = now, user_id, now, None
    conn.webhook_secret = conn.webhook_secret or secrets.token_urlsafe(32)
    db.flush()
    try:
        _setup_updates(bot, conn)
        if conn.channel_ref:
            _check_channel(bot, conn)
    except TelegramError:
        pass  # the bot itself is fine; the channel check or webhook is retried from the page
    db.commit()
    log.info("workspace %s connected telegram bot %s", wid, conn.bot_id)
    return out(conn)


def _reset(db: Session, conn: ChannelConnection) -> None:
    conn.channel_ref = conn.channel_id = conn.channel_title = None
    conn.channel_ok, conn.detected_channel = False, None
    conn.owner_chat_id = conn.owner_name = conn.link_code_hash = conn.link_code_expires_at = None
    conn.update_offset = 0
    if conn.id:
        db.execute(delete(TelegramUpdate).where(TelegramUpdate.connection_id == conn.id))


def disconnect(db: Session, wid: str) -> None:
    conn = get_conn(db, wid)
    if conn is None:
        return
    if get_settings().telegram_mode == "webhook":
        try:
            bot_for(conn).call("deleteWebhook")
        except (TelegramError, AppError):
            pass
    db.delete(conn)  # the encrypted token goes with it; reconnecting asks for consent again
    db.commit()


# ---------- channel ----------


def normalize_channel(ref: str) -> str:
    ref = ref.strip()
    m = re.match(r"^(?:https?://)?(?:t\.me|telegram\.me)/([A-Za-z0-9_]+)/?$", ref)
    if m:
        ref = "@" + m.group(1)
    elif re.match(r"^[A-Za-z][A-Za-z0-9_]{3,31}$", ref):
        ref = "@" + ref
    if not CHANNEL_RE.match(ref):
        raise AppError("tg_bad_channel", 422)
    return ref


_CHANNEL_ERRORS = {"chat_not_found": "tg_chat_not_found", "not_admin": "tg_not_admin", "forbidden": "tg_not_admin",
                   "bot_removed": "tg_not_admin"}  # fmt: skip


def _check_channel(bot: Bot, conn: ChannelConnection) -> str | None:
    """Sets channel_ok. Returns an error code (tg_*) or None. TelegramError for network trouble."""
    conn.channel_ok = False
    try:
        chat = bot.call("getChat", {"chat_id": conn.channel_ref})
    except TelegramError as e:
        if e.code in _CHANNEL_ERRORS or e.code == "bad_request":
            conn.last_error = "tg_chat_not_found"
            return conn.last_error
        raise
    conn.channel_id, conn.channel_title = str(chat["id"]), chat.get("title")
    if chat.get("type") != "channel":
        conn.last_error = "tg_not_channel"
        return conn.last_error
    try:
        member = bot.call("getChatMember", {"chat_id": chat["id"], "user_id": conn.bot_id})
    except TelegramError as e:
        if e.code in _CHANNEL_ERRORS or e.code == "bad_request":
            conn.last_error = "tg_not_admin"
            return conn.last_error
        raise
    if member.get("status") != "administrator":
        conn.last_error = "tg_not_admin"
    elif not member.get("can_post_messages"):
        conn.last_error = "tg_cannot_post"
    else:
        conn.channel_ok, conn.last_error = True, None
    return conn.last_error


def set_channel(db: Session, wid: str, ref: str) -> dict:
    conn = _need(db, wid)
    ratelimit.check(f"tg-channel:{wid}", 20, 600)
    conn.channel_ref = normalize_channel(ref)
    conn.channel_id = conn.channel_title = None
    try:
        err = _check_channel(bot_for(conn), conn)
    except TelegramError as e:
        db.commit()
        raise _api_error(e) from None
    db.commit()
    if err:
        raise AppError(err, 422)
    return out(conn)


# ---------- owner linking ----------


def _hash(code: str) -> str:
    return hashlib.sha256(code.encode()).hexdigest()


def link_code(db: Session, wid: str) -> dict:
    conn = _need(db, wid)
    ratelimit.check(f"tg-code:{wid}", 10, 600)
    code = "".join(secrets.choice(CODE_ALPHABET) for _ in range(8))
    conn.link_code_hash, conn.link_code_expires_at = _hash(code), clock.now() + CODE_TTL
    db.commit()
    return {"code": code, "deepLink": f"https://t.me/{conn.bot_username}?start={code}",
            "expiresAt": conn.link_code_expires_at.isoformat()}  # fmt: skip


def _try_link(conn: ChannelConnection, chat_id: int, name: str, code: str) -> bool:
    try:
        ratelimit.check(f"tg-link:{conn.id}:{chat_id}", 5, 600)  # guessing codes from one chat
    except AppError:
        return False
    if not conn.link_code_hash or not conn.link_code_expires_at or conn.link_code_expires_at < clock.now():
        return False
    if not hmac.compare_digest(conn.link_code_hash, _hash(code.strip().upper())):
        return False
    conn.owner_chat_id, conn.owner_name = str(chat_id), name[:128] or None
    conn.link_code_hash = conn.link_code_expires_at = None  # single use
    return True


# ---------- updates (long polling in dev, webhook in production) ----------


def _reply(bot: Bot, chat_id: int, text: str) -> None:
    try:
        bot.send_message(chat_id, text)
    except TelegramError as e:
        log.info("telegram reply failed: %s", e.code)


def handle_update(db: Session, conn: ChannelConnection, update: dict, bot: Bot | None = None) -> bool:
    """Handles one update once. Returns False for a duplicate update_id (already handled)."""
    uid = int(update.get("update_id", -1))
    kind = next((k for k in ALLOWED_UPDATES if k in update), "other")
    try:
        with db.begin_nested():
            db.add(TelegramUpdate(connection_id=conn.id, update_id=uid, kind=kind))
    except IntegrityError:
        conn.update_offset = max(conn.update_offset or 0, uid + 1)
        return False
    conn.update_offset = max(conn.update_offset or 0, uid + 1)
    bot = bot or bot_for(conn)
    if kind == "message":
        _on_message(db, conn, update["message"], bot)
    elif kind == "my_chat_member":
        _on_member(conn, update["my_chat_member"])
    elif kind == "callback_query":
        from app.telegram.approvals import on_callback

        on_callback(db, conn, update["callback_query"], bot)
    return True


def _on_message(db: Session, conn: ChannelConnection, msg: dict, bot: Bot) -> None:
    from app.telegram.approvals import is_command, on_command

    chat = msg.get("chat") or {}
    if chat.get("type") != "private":
        return
    text = (msg.get("text") or "").strip()
    command = is_command(text)
    if command:
        _reply(bot, chat["id"], on_command(db, conn, chat["id"], command))
        return
    if text.startswith("/start"):
        parts = text.split(maxsplit=1)
        if len(parts) == 2:
            name = (msg.get("from") or {}).get("first_name") or ""
            if _try_link(conn, chat["id"], name, parts[1]):
                _reply(bot, chat["id"], SAY["linked"].format(name=name or ""))
            else:
                _reply(bot, chat["id"], SAY["bad_code"])
        return
    origin = msg.get("forward_origin") or {}
    if str(chat.get("id")) == conn.owner_chat_id and origin.get("type") == "channel":
        c = origin.get("chat") or {}
        conn.detected_channel = {"id": str(c.get("id")), "title": c.get("title"), "username": c.get("username")}
        return
    from app.services import chatbot

    if conn.owner_chat_id and str(chat.get("id")) == conn.owner_chat_id:
        if text and not text.startswith("/"):
            _reply(bot, chat["id"], chatbot.OWNER_HINT)
        return
    chatbot.on_customer_message(db, conn, msg, bot)


def _on_member(conn: ChannelConnection, change: dict) -> None:
    chat = change.get("chat") or {}
    if chat.get("type") != "channel":
        return
    new = change.get("new_chat_member") or {}
    if int((new.get("user") or {}).get("id") or 0) != conn.bot_id:
        return
    status = new.get("status")
    if status == "administrator":
        conn.detected_channel = {"id": str(chat["id"]), "title": chat.get("title"), "username": chat.get("username")}
        if conn.channel_id == str(chat["id"]):
            conn.channel_ok = bool(new.get("can_post_messages"))
            conn.last_error = None if conn.channel_ok else "tg_cannot_post"
    elif conn.channel_id == str(chat["id"]):
        conn.channel_ok, conn.last_error = False, "bot_removed"
    elif conn.detected_channel and conn.detected_channel.get("id") == str(chat["id"]):
        conn.detected_channel = None


def poll_once(db: Session) -> int:
    """Dev mode: fetch pending updates for every connected bot (non-blocking getUpdates). Returns the count."""
    handled = 0
    db.expire_all()  # act on what the app changed meanwhile (e.g. the owner marked a chat done)
    conns = db.scalars(select(ChannelConnection).where(ChannelConnection.platform == "telegram",
                                                       ChannelConnection.status == "connected")).all()  # fmt: skip
    for conn in conns:
        if conn.last_error == "invalid_token":
            continue
        try:
            bot = bot_for(conn)
            updates = bot.call("getUpdates", {"offset": conn.update_offset or 0, "timeout": 0,
                                              "allowed_updates": ALLOWED_UPDATES})  # fmt: skip
        except TelegramError as e:
            if e.code == "invalid_token":
                conn.last_error = "invalid_token"
                db.commit()
            continue
        except AppError:
            continue
        for u in updates or []:
            handled += handle_update(db, conn, u, bot)
            db.commit()
    return handled


def webhook(db: Session, conn_id: str, secret: str | None, update: dict) -> None:
    conn = db.get(ChannelConnection, conn_id)
    if conn is None or conn.status != "connected" or not secret or not conn.webhook_secret:
        raise AppError("not_found", 404)
    if not hmac.compare_digest(secret, conn.webhook_secret):
        raise AppError("not_found", 404)
    ratelimit.check(f"tg-hook:{conn_id}", 120, 60)
    handle_update(db, conn, update)
    db.commit()


# ---------- test connection ----------


def test(db: Session, wid: str) -> dict:
    conn = _need(db, wid)
    ratelimit.check(f"tg-test:{wid}", 5, 60)
    bot = bot_for(conn)
    try:
        bot.get_me()
    except TelegramError as e:
        if e.code == "invalid_token":
            conn.last_error = "invalid_token"
            db.commit()
        raise _api_error(e) from None
    if conn.last_error == "invalid_token":
        conn.last_error = None
    channel_error = None
    if conn.channel_ref:
        try:
            channel_error = _check_channel(bot, conn)
        except TelegramError as e:
            db.commit()
            raise _api_error(e) from None
    db.commit()
    if not conn.owner_chat_id:
        raise AppError("tg_owner_not_linked", 409)
    if not conn.channel_ref:
        channel = SAY["channel_missing"]
    else:
        channel = SAY["channel_ok" if conn.channel_ok else "channel_bad"].format(
            title=conn.channel_title or conn.channel_ref
        )
    try:
        bot.send_message(conn.owner_chat_id, SAY["test"].format(channel=channel))
    except TelegramError as e:
        if e.code in ("blocked", "forbidden", "chat_not_found"):
            conn.owner_chat_id = conn.owner_name = None  # the owner blocked the bot: link again
            db.commit()
            raise AppError("tg_owner_blocked", 409) from None
        raise _api_error(e) from None
    return {
        **out(conn),
        "test": {"bot": True, "owner": True, "channel": channel_error or ("ok" if conn.channel_ok else "missing")},
    }


# ---------- publishing adapter ----------


def _image(db: Session, post: Post) -> tuple[bytes | str, str] | None:
    ref = post.image_ref
    if not ref:
        return None
    if ref.startswith("https://"):
        return ref, "image/png"
    row = db.get(GeneratedImageRow, ref.removeprefix("image:"))
    if row is None or row.workspace_id != post.workspace_id or row.deleted_at:
        raise ChannelError("image_missing", retryable=False)
    f = db.get(File, row.final_file_id)
    if f is None or f.workspace_id != post.workspace_id:
        raise ChannelError("image_missing", retryable=False)
    try:
        return storage_path(f.storage_key).read_bytes(), f.mime
    except OSError:
        raise ChannelError("image_missing", retryable=False) from None


def check_caption(caption: str, has_image: bool) -> None:
    """Raised early (when the post is saved) so the owner fixes it before its time."""
    limit = CAPTION_LIMIT if has_image else TEXT_LIMIT
    if tg_len(caption) > limit:
        raise AppError("caption_too_long", 422, {"limit": limit, "fields": {"caption": "too_long"}})


class TelegramAdapter:
    platform = "telegram"

    def publish(self, db: Session, post: Post) -> PublishResult:
        conn = get_conn(db, post.workspace_id)
        if conn is None:
            raise ChannelError("not_connected", retryable=False)
        if not ready(conn):
            raise ChannelError("channel_not_ready", retryable=False)
        image = _image(db, post)
        if tg_len(post.caption) > (CAPTION_LIMIT if image else TEXT_LIMIT):
            raise ChannelError("too_long", retryable=False)
        try:
            bot = bot_for(conn)
        except AppError:
            raise ChannelError("not_connected", retryable=False) from None
        try:
            if image:
                msg = bot.send_photo(conn.channel_id, image[0], post.caption, image[1])
            else:
                msg = bot.send_message(conn.channel_id, post.caption)
        except TelegramError as e:
            raise self._error(conn, e) from None
        return PublishResult(external_id=f"{conn.channel_id}:{msg['message_id']}")

    @staticmethod
    def _error(conn: ChannelConnection, e: TelegramError) -> ChannelError:
        if e.code == "rate_limited":
            return ChannelError("rate_limited", retryable=True, retry_after=int(e.retry_after or 30))
        if e.code in ("network", "server"):
            return ChannelError(e.code, retryable=True)  # the request was not taken: safe to send again
        if e.code in ("bot_removed", "not_admin", "chat_not_found", "forbidden"):
            conn.channel_ok, conn.last_error = False, "bot_removed"
            return ChannelError("bot_removed", retryable=False)
        if e.code == "invalid_token":
            conn.last_error = "invalid_token"
            return ChannelError("invalid_token", retryable=False)
        return ChannelError(e.code, retryable=False)  # too_long, unknown_outcome, bad_request
