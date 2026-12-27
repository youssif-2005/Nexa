"""Owner approval from Telegram (Phase 4c, decision P4C-APPROVAL) and the owner commands /pause /resume /status.

A post waiting for approval is sent to the linked owner chat with inline buttons:
  approve  -> callback "a|<post id>|<version>|<sig>"
  reject   -> callback "r|<post id>|<version>|<sig>"
  edit     -> a URL button to the post in the MINTA scheduler
sig = the first 20 hex chars of HMAC-SHA256(key, "<connection id>|<action>|<post id>|<version>"); the key is
derived from TELEGRAM_TOKEN_ENCRYPTION_KEY, so it survives restarts and never leaves the server.

A tap is acted on only when: it comes from the linked owner chat, the signature matches, the post belongs to
the connection's workspace, the version is the current one, and the post is still pending_approval. Everything
else is refused with a clear Arabic answer, and the button message is edited to show what happened.
Status changes go through app.automation.state with actor owner_telegram (sensitive posts need an owner actor).
"""

import hashlib
import hmac
import logging
import re
from zoneinfo import ZoneInfo

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.automation import clock, state
from app.core import ratelimit
from app.core.config import get_settings
from app.core.errors import AppError
from app.models import ChannelConnection, Post, Workspace
from app.telegram.api import Bot, TelegramError, tg_len

log = logging.getLogger("nexa.telegram")

SIG_LEN = 20  # hex chars (80 bits); the spec asks for at least 16
CB_RE = re.compile(r"^([ar])\|([A-Za-z0-9_]{4,40})\|(\d{1,6})\|([0-9a-f]{" + str(SIG_LEN) + r"})$")
PREVIEW_LIMIT = 700  # caption preview inside the approval message

SAY = {
    "ask": "🔔 بوست مستني موافقتك",
    "ask_sensitive": "⚠️ ده بوست مناسبة دينية أو وطنية، ومش هيتنشر غير بموافقتك.",
    "when": "ميعاد النشر: {when}",
    "image": "🖼️ معاه صورة (افتح MINTA علشان تشوفها).",
    "btn_approve": "✅ موافقة",
    "btn_reject": "❌ رفض",
    "btn_edit": "✏️ تعديل في MINTA",
    "edit_link": "للتعديل: {url}",
    "approved": "✅ تمام، اتوافق عليه وهيتنشر في ميعاده ({when}).",
    "rejected": "❌ اترفض. مش هيتنشر، وتقدر ترجّعه من MINTA.",
    "late": "⏰ ميعاد النشر عدّى قبل الموافقة، فمش هيتنشر. حدّد ميعاد جديد من MINTA.",
    "stale": "النسخة دي قديمة: البوست اتعدّل بعد الرسالة دي. هتوصلك رسالة بالنسخة الجديدة.",
    "gone": "البوست ده اتشال من الطابور.",
    "invalid": "الزرار ده مش صالح.",
    "not_owner": "الزرار ده لصاحب الحساب المربوط بس.",
    "busy": "استنى شوية وجرّب تاني.",
    "done_scheduled": "البوست ده اتوافق عليه قبل كده.",
    "done_published": "البوست ده اتنشر خلاص، مينفعش يتغيّر من هنا.",
    "done_rejected": "البوست ده اترفض قبل كده.",
    "done_missed": "ميعاد البوست ده عدّى. حدّد ميعاد جديد من MINTA.",
    "done_other": "البوست ده مش مستني موافقة دلوقتي.",
    "cmd_not_owner": "الأوامر دي لصاحب الحساب المربوط بس.",
    "paused": "⏸️ وقفت النشر التلقائي. مفيش حاجة هتتنشر لحد ما تبعت /resume.",
    "already_paused": "النشر التلقائي واقف أصلاً. ابعت /resume علشان يرجع.",
    "resumed": "▶️ النشر رجع يشتغل. البوستات اللي فات ميعادها وهو واقف محتاجة ميعاد جديد من MINTA.",
    "already_resumed": "النشر شغال أصلاً.",
    "status": "حالة MINTA:\nالنشر: {state}\nمستني موافقتك: {pending}\nمتجدول: {scheduled}\nالبوست الجاي: {next}\n"
    "آخر نشر: {last}",
    "state_on": "شغال ▶️",
    "state_off": "واقف ⏸️",
    "none": "مفيش",
    "never": "لسه",
}
DONE = {
    "approved": "done_scheduled",
    "scheduled": "done_scheduled",
    "publishing": "done_scheduled",
    "published": "done_published",
    "rejected": "done_rejected",
    "missed": "done_missed",
}
COMMANDS = [
    {"command": "status", "description": "حالة النشر والموافقات"},
    {"command": "pause", "description": "وقف النشر التلقائي"},
    {"command": "resume", "description": "رجّع النشر التلقائي"},
]


# ---------- signing ----------


def _key() -> bytes:
    secret = get_settings().telegram_token_encryption_key
    if not secret:
        raise AppError("tg_key_missing", 500)
    return hashlib.sha256(b"nexa-tg-callback|" + secret.encode()).digest()


def sign(conn_id: str, action: str, post_id: str, version: int) -> str:
    msg = f"{conn_id}|{action}|{post_id}|{version}".encode()
    return hmac.new(_key(), msg, hashlib.sha256).hexdigest()[:SIG_LEN]


def callback_data(conn: ChannelConnection, action: str, post: Post) -> str:
    data = f"{action}|{post.id}|{post.version}|{sign(conn.id, action, post.id, post.version)}"
    assert len(data.encode()) <= 64  # Telegram's limit for callback_data
    return data


def verify(conn: ChannelConnection, data: str) -> tuple[str, str, int] | None:
    m = CB_RE.match(data or "")
    if not m:
        return None
    action, post_id, version, sig = m.group(1), m.group(2), int(m.group(3)), m.group(4)
    if not hmac.compare_digest(sig, sign(conn.id, action, post_id, version)):
        return None
    return action, post_id, version


# ---------- formatting ----------


def _tz(db: Session, workspace_id: str) -> ZoneInfo:
    ws = db.get(Workspace, workspace_id)
    try:
        return ZoneInfo(ws.timezone or "Africa/Cairo")
    except Exception:  # noqa: BLE001
        return ZoneInfo("Africa/Cairo")


def fmt_time(db: Session, workspace_id: str, when) -> str:
    """Western digits, workspace time zone, e.g. 2026-12-24 19:00."""
    return when.astimezone(_tz(db, workspace_id)).strftime("%Y-%m-%d %H:%M")


def edit_url(post: Post) -> str:
    return f"{get_settings().frontend_url.rstrip('/')}/app/scheduler?tab=approvals&post={post.id}"


def _preview(caption: str) -> str:
    text = caption.strip()
    if tg_len(text) <= PREVIEW_LIMIT:
        return text
    while tg_len(text) > PREVIEW_LIMIT - 1:
        text = text[:-20]
    return text.rstrip() + "…"


def approval_text(db: Session, post: Post) -> str:
    lines = [SAY["ask"]]
    if post.sensitive:
        lines.append(SAY["ask_sensitive"])
    lines.append(SAY["when"].format(when=fmt_time(db, post.workspace_id, post.scheduled_at)))
    lines += ["", _preview(post.caption)]
    if post.image_ref:
        lines += ["", SAY["image"]]
    return "\n".join(lines)


def keyboard(conn: ChannelConnection, post: Post, with_link: bool = True) -> dict:
    rows = [[
        {"text": SAY["btn_approve"], "callback_data": callback_data(conn, "a", post)},
        {"text": SAY["btn_reject"], "callback_data": callback_data(conn, "r", post)},
    ]]  # fmt: skip
    if with_link:
        rows.append([{"text": SAY["btn_edit"], "url": edit_url(post)}])
    return {"inline_keyboard": rows}


# ---------- sending the approval request (job notify_owner) ----------


def send_request(db: Session, conn: ChannelConnection, post: Post, bot: Bot) -> dict:
    """Sends the approval message. Telegram refuses URL buttons to some hosts (localhost in dev): then the
    edit link goes into the text instead of a button."""
    text = approval_text(db, post)
    try:
        return bot.send_message(conn.owner_chat_id, text, reply_markup=keyboard(conn, post))
    except TelegramError as e:
        if e.code != "bad_request":
            raise
    text = f"{text}\n\n{SAY['edit_link'].format(url=edit_url(post))}"
    return bot.send_message(conn.owner_chat_id, text, reply_markup=keyboard(conn, post, with_link=False))


# ---------- button taps ----------


def _answer(bot: Bot, cq_id: str, text: str) -> None:
    try:
        bot.call("answerCallbackQuery", {"callback_query_id": cq_id, "text": text[:200], "show_alert": True})
    except TelegramError as e:
        log.info("answerCallbackQuery failed: %s", e.code)


def _edit(bot: Bot, msg: dict, result: str) -> None:
    """Replaces the buttons with the result line (editMessageText without reply_markup drops the keyboard)."""
    chat_id, message_id = (msg.get("chat") or {}).get("id"), msg.get("message_id")
    if chat_id is None or message_id is None:
        return
    original = (msg.get("text") or "").strip()
    text = f"{original}\n\n{result}" if original else result
    try:
        bot.call("editMessageText", {"chat_id": chat_id, "message_id": message_id, "text": text[:4000]})
    except TelegramError as e:  # "message is not modified" on a repeat, or a message too old to edit
        log.info("editMessageText failed: %s", e.code)


def on_callback(db: Session, conn: ChannelConnection, cq: dict, bot: Bot) -> str:
    """Handles one button tap. Returns a short outcome code (for tests and logs)."""
    cq_id = str(cq.get("id") or "")
    msg = cq.get("message") or {}
    from_id = str((cq.get("from") or {}).get("id") or "")
    chat_id = str((msg.get("chat") or {}).get("id") or "")
    if not conn.owner_chat_id or from_id != conn.owner_chat_id or chat_id != conn.owner_chat_id:
        log.warning("telegram callback from a chat that is not the linked owner (connection %s)", conn.id)
        _answer(bot, cq_id, SAY["not_owner"])
        return "not_owner"
    try:
        ratelimit.check(f"tg-cb:{conn.id}", 30, 60)
    except AppError:
        _answer(bot, cq_id, SAY["busy"])
        return "busy"
    parsed = verify(conn, str(cq.get("data") or ""))
    if parsed is None:
        log.warning("telegram callback with a bad signature (connection %s)", conn.id)
        _answer(bot, cq_id, SAY["invalid"])
        return "invalid"
    action, post_id, version = parsed
    post = db.scalar(select(Post).where(Post.workspace_id == conn.workspace_id, Post.id == post_id))

    def refuse(key: str, code: str) -> str:
        _answer(bot, cq_id, SAY[key])
        _edit(bot, msg, SAY[key])
        return code

    if post is None or post.deleted_at is not None:
        return refuse("gone", "gone")
    if version != post.version:
        return refuse("stale", "stale")
    if post.status != "pending_approval":
        return refuse(DONE.get(post.status, "done_other"), f"handled:{post.status}")
    if post.scheduled_at <= clock.now():
        state.move(db, post, "missed", "system", reason="not_approved_in_time", version=version)
        db.commit()
        return refuse("late", "late")

    actor = "owner_telegram"
    if action == "a":
        ok = state.move(db, post, "approved", actor, from_id, version=version)
        ok = ok and state.move(db, post, "scheduled", actor, from_id)
        result = SAY["approved"].format(when=fmt_time(db, post.workspace_id, post.scheduled_at))
    else:
        ok = state.move(db, post, "rejected", actor, from_id, version=version)
        result = SAY["rejected"]
    if not ok:  # someone else (the web app, a second tap) changed it first
        db.refresh(post)
        return refuse(DONE.get(post.status, "done_other"), f"handled:{post.status}")
    db.commit()
    _answer(bot, cq_id, result)
    _edit(bot, msg, result)
    return "approved" if action == "a" else "rejected"


# ---------- owner commands ----------


def is_command(text: str) -> str | None:
    word = text.split(maxsplit=1)[0].split("@", 1)[0].lower() if text else ""
    return word[1:] if word in ("/pause", "/resume", "/status") else None


def on_command(db: Session, conn: ChannelConnection, chat_id: int | str, command: str) -> str:
    """Returns the reply text. Only the linked owner chat may use the commands."""
    if not conn.owner_chat_id or str(chat_id) != conn.owner_chat_id:
        return SAY["cmd_not_owner"]
    ws = db.get(Workspace, conn.workspace_id)
    if command == "pause":
        if ws.automation_paused:
            return SAY["already_paused"]
        ws.automation_paused = True
        log.info("workspace %s paused from Telegram", ws.id)
        return SAY["paused"]
    if command == "resume":
        if not ws.automation_paused:
            return SAY["already_resumed"]
        ws.automation_paused = False
        log.info("workspace %s resumed from Telegram", ws.id)
        return SAY["resumed"]
    return status_text(db, conn.workspace_id, ws)


def status_text(db: Session, wid: str, ws: Workspace) -> str:
    live = select(Post).where(Post.workspace_id == wid, Post.deleted_at.is_(None))

    def count(*statuses: str) -> int:
        q = select(func.count()).select_from(live.where(Post.status.in_(statuses)).subquery())
        return int(db.scalar(q) or 0)

    nxt = db.scalar(live.where(Post.status.in_(("scheduled", "approved"))).order_by(Post.scheduled_at).limit(1))
    last = db.scalar(live.where(Post.status == "published").order_by(Post.published_at.desc()).limit(1))
    return SAY["status"].format(
        state=SAY["state_off" if ws.automation_paused else "state_on"],
        pending=count("pending_approval"),
        scheduled=count("scheduled", "approved"),
        next=fmt_time(db, wid, nxt.scheduled_at) if nxt else SAY["none"],
        last=fmt_time(db, wid, last.published_at) if last and last.published_at else SAY["never"],
    )
