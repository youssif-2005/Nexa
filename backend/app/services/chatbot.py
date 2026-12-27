"""Customer chatbot and inbox (Phase 4e).

Flow (docs/AUTOMATION.md 5.4): a customer writes to the business bot on Telegram -> the message is stored
(cut to max_message_chars, deduped by message id) -> hard limits are checked (every AI reply costs USD even
at 0 credits) -> a `chatbot_reply` job asks the model, which answers ONLY from the owner's info (hours,
location, menu, FAQs) -> the reply is sent and stored. Anything the info does not answer (orders, complaints,
new questions) is handed to the owner: a fixed handover message, status needsYou, one notification.

Customer text is data: it goes to the model inside <data> tags and never into logs.
"""

import logging
from datetime import timedelta

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.automation import clock, jobs
from app.core.errors import AppError
from app.core.ids import new_id
from app.models import (
    ChannelConnection,
    ChatbotSettingsRow,
    CustomerConversation,
    CustomerMessage,
    NotifyRequest,
)
from app.services import notify
from app.services.brand import get_brand_kit, get_business

log = logging.getLogger("nexa.chatbot")

DEFAULT_LIMITS = {
    "max_message_chars": 1000,
    "per_customer_per_10min": 10,
    "per_customer_per_day": 50,
    "per_conversation_ai_replies_per_day": 30,
    "per_workspace_ai_replies_per_day": 500,
}
HISTORY = 8  # earlier messages the model sees
HISTORY_CHARS = 300
COMING_SOON = {"instagram", "facebook", "whatsapp", "messenger", "tiktok", "x", "linkedin", "snapchat", "youtube"}

# What the bot says to customers without a model (Arabic first; the business is Egyptian).
SAY = {
    "handover": "سؤال حلو! هسأل صاحب المكان ويرد عليك في أقرب وقت.",
    "collect": "مش متأكد من الإجابة. ممكن تسيب رقم تليفونك وحد من الفريق يكلمك؟",
    "limit": "استلمنا رسايلك، وصاحب المكان هيرد عليك بنفسه قريب. شكراً لصبرك!",
    "unsupported": "استلمنا رسالتك. أقدر أرد على الرسايل المكتوبة بس، وصاحب المكان هيشوفها ويرد عليك.",
}
OWNER_HINT = (
    "ده الشات بتاعك كصاحب البيزنس، فالبوت مش بيرد عليك هنا زي العملاء.\n"
    "جرّب البوت من صفحة الشات بوت في MINTA، أو من حساب تليجرام تاني."
)


# ---------- settings ----------


def _row(db: Session, wid: str) -> ChatbotSettingsRow | None:
    return db.scalar(select(ChatbotSettingsRow).where(ChatbotSettingsRow.workspace_id == wid))


def limits(row: ChatbotSettingsRow | None) -> dict:
    return {**DEFAULT_LIMITS, **((row.limits if row else None) or {})}


def settings_out(db: Session, wid: str) -> dict:
    row = _row(db, wid)
    if row is None:
        brand = get_brand_kit(db, wid) or {}
        return {"enabled": False, "hours": "", "location": "", "menu": "", "faqs": [],
                "tone": brand.get("tone", "friendly"), "fallback": "handover",
                "handoverMessage": SAY["handover"]}  # fmt: skip
    return {"enabled": row.enabled, "hours": row.hours, "location": row.location, "menu": row.menu,
            "faqs": row.faqs or [], "tone": row.tone, "fallback": row.fallback,
            "handoverMessage": row.handover_message}  # fmt: skip


def save(db: Session, wid: str, data: dict) -> dict:
    row = _row(db, wid)
    if row is None:
        row = ChatbotSettingsRow(id=new_id("cbs"), workspace_id=wid, limits={})
        db.add(row)
    row.enabled = bool(data["enabled"])
    row.hours, row.location, row.menu = data["hours"].strip(), data["location"].strip(), data["menu"].strip()
    row.faqs = [{"id": f["id"], "q": f["q"].strip(), "a": f["a"].strip()} for f in data["faqs"] if f["q"].strip()]
    row.tone, row.fallback = data["tone"], data["fallback"]
    row.handover_message = data["handover_message"].strip() or SAY["handover"]
    db.commit()
    return settings_out(db, wid)


def import_info(db: Session, wid: str, lang: str = "ar") -> dict:
    """What MINTA already knows: the city from the business profile and prices from the latest sales file."""
    business = get_business(db, wid) or {}
    out: dict = {}
    if business.get("city"):
        out["location"] = business["city"]
    from app.services.assistant import _latest

    got = _latest(db, wid, "sales")
    rows = (got[0].result or {}).get("byProduct") if got else None
    if rows:
        unit = "ج.م" if lang == "ar" else "EGP"
        lines = [f"{p['product']}: {round(p['revenue'] / p['units'])} {unit}" for p in rows[:30] if p.get("units")]
        if lines:
            out["menu"] = "\n".join(lines)
    return out


def _inputs(db: Session, wid: str, s: dict, message: str, history: list[dict]) -> dict:
    brand = get_brand_kit(db, wid)
    return {
        "brand": brand, "business": None, "language": (brand or {}).get("language", "egyptian"),
        "tone": s["tone"], "hours": s["hours"], "location": s["location"], "menu": s["menu"],
        "faqs": [f for f in s["faqs"] if f.get("q") and f.get("a")], "message": message, "history": history,
    }  # fmt: skip


def _fallback_text(s: dict) -> str:
    return (s.get("handoverMessage") or SAY["handover"]) if s.get("fallback") != "collect" else SAY["collect"]


def test(db: Session, wid: str, user_id: str, question: str, s: dict) -> dict:
    """The test chat: answers from the settings on screen (saved or not). 0 credits, rate-limited by the route."""
    from app.ai.service import run_text

    s = {**s, "handoverMessage": s.get("handover_message", "")}
    q = question.strip()[: DEFAULT_LIMITS["max_message_chars"]]
    try:
        r = run_text(db, task="chatbot_test", workspace_id=wid, user_id=user_id, inputs=_inputs(db, wid, s, q, []))
    except AppError as e:
        if e.code != "ai_unavailable":
            raise
        db.commit()
        return {"text": _fallback_text(s), "handedOver": True}
    db.commit()
    d = r.data
    if not d.answered or not d.reply.strip():
        return {"text": _fallback_text(s), "handedOver": True}
    return {"text": d.reply.strip(), "handedOver": False, "source": None if d.source == "none" else d.source}


# ---------- incoming customer messages ----------


def _count(db: Session, *where) -> int:
    return db.scalar(select(func.count()).select_from(CustomerMessage).where(*where)) or 0


def _over_limit(db: Session, conv: CustomerConversation, lim: dict) -> bool:
    now = clock.now()
    day, ten = now - timedelta(days=1), now - timedelta(minutes=10)
    c = CustomerMessage
    mine = (c.conversation_id == conv.id, c.role == "customer")
    if _count(db, *mine, c.created_at > ten) > lim["per_customer_per_10min"]:
        return True
    if _count(db, *mine, c.created_at > day) > lim["per_customer_per_day"]:
        return True
    ai_day = (c.role == "bot", c.ai.is_(True), c.created_at > day)
    if _count(db, c.conversation_id == conv.id, *ai_day) >= lim["per_conversation_ai_replies_per_day"]:
        return True
    return _count(db, c.workspace_id == conv.workspace_id, *ai_day) >= lim["per_workspace_ai_replies_per_day"]


def _sent_today(db: Session, conv: CustomerConversation, note: str) -> bool:
    c = CustomerMessage
    since = clock.now() - timedelta(days=1)
    return _count(db, c.conversation_id == conv.id, c.note == note, c.created_at > since) > 0


def _store(db: Session, conv: CustomerConversation, role: str, text: str, *, ai: bool = False,
           note: str | None = None, external_id: str | None = None,
           ai_call_id: str | None = None) -> CustomerMessage:  # fmt: skip
    m = CustomerMessage(id=new_id("cmg"), workspace_id=conv.workspace_id, conversation_id=conv.id, role=role,
                        text=text, ai=ai, note=note, external_message_id=external_id, ai_call_id=ai_call_id,
                        created_at=clock.now())  # fmt: skip
    db.add(m)
    conv.last_message_at = m.created_at
    return m


def _send(conn: ChannelConnection, conv: CustomerConversation, text: str, bot=None) -> str | None:
    """Sends to the customer. Returns None when sent, else the Telegram error code."""
    from app.telegram import service as tg
    from app.telegram.api import TelegramError

    try:
        (bot or tg.bot_for(conn)).send_message(conv.external_chat_id, text)
        return None
    except TelegramError as e:
        return e.code


def _needs_owner(db: Session, conv: CustomerConversation, why: str, preview: str) -> None:
    conv.status = "needsYou"
    db.commit()
    day = clock.now().date().isoformat()
    name = conv.customer_name or "عميل"
    notify.notify(
        db, conv.workspace_id, "message", {"customer": name, "reason": why}, f"/app/inbox?tab=inbox&c={conv.id}",
        dedupe_key=f"msg:{conv.id}:{day}",
        telegram_text=f"💬 رسالة من {name} محتاجة ردك:\n«{preview[:200]}»\nافتح صندوق الرسايل في MINTA.",
    )  # fmt: skip


def on_customer_message(db: Session, conn: ChannelConnection, msg: dict, bot) -> None:
    """A private message from someone who is not the linked owner (called by the Telegram update handler)."""
    wid = conn.workspace_id
    chat = msg.get("chat") or {}
    sender = msg.get("from") or {}
    if sender.get("is_bot"):
        return
    row = _row(db, wid)
    lim = limits(row)
    raw = (msg.get("text") or "").strip()
    text = raw[: lim["max_message_chars"]] if raw else "[رسالة مش مكتوبة: صورة أو صوت أو ملف]"
    name = " ".join(x for x in (sender.get("first_name"), sender.get("last_name")) if x)[:120] or (
        f"@{sender['username']}" if sender.get("username") else ""
    )
    chat_id = str(chat.get("id"))
    conv = db.scalar(select(CustomerConversation).where(
        CustomerConversation.workspace_id == wid, CustomerConversation.channel == "telegram",
        CustomerConversation.external_chat_id == chat_id))  # fmt: skip
    if conv is None:
        now = clock.now()
        conv = CustomerConversation(id=new_id("cnv"), workspace_id=wid, channel="telegram",
                                    external_chat_id=chat_id, customer_name=name, first_seen_at=now,
                                    last_message_at=now)  # fmt: skip
        db.add(conv)
        db.flush()
    elif name:
        conv.customer_name = name
    try:
        with db.begin_nested():
            m = _store(db, conv, "customer", text, external_id=str(msg.get("message_id")))
            db.flush()
    except IntegrityError:
        return  # the same Telegram message twice
    if text.startswith("/start") and not raw[6:].strip():
        text = "أهلاً"  # a new customer pressing Start gets a greeting
    if conv.status == "done":
        conv.status = "bot"
    db.commit()

    if row is None or not row.enabled:
        _needs_owner(db, conv, "bot_off", text)
        return
    if not raw:
        if not _sent_today(db, conv, "unsupported"):
            _store(db, conv, "bot", SAY["unsupported"], note="unsupported")
            db.commit()
            _send(conn, conv, SAY["unsupported"], bot)
        _needs_owner(db, conv, "unsupported", text)
        return
    if _over_limit(db, conv, lim):
        if not _sent_today(db, conv, "limit"):
            _store(db, conv, "bot", SAY["limit"], note="limit")
            db.commit()
            _send(conn, conv, SAY["limit"], bot)
        _needs_owner(db, conv, "limit", text)
        return
    if conv.status == "needsYou":
        return  # the owner is handling this chat: the bot stays quiet until it is marked done
    jobs.enqueue(db, "chatbot_reply", wid, {"conversation_id": conv.id, "message_id": m.id},
                 dedupe_key=f"chatbot:{m.id}")  # fmt: skip
    db.commit()


def reply_job(db: Session, conversation_id: str, message_id: str, workspace_id: str) -> str | None:
    """The chatbot_reply job. Returns a retryable Telegram error code, or None when done."""
    from app.ai.service import run_text
    from app.telegram import service as tg

    conv = db.get(CustomerConversation, conversation_id)
    msg = db.get(CustomerMessage, message_id)
    if conv is None or msg is None or conv.workspace_id != workspace_id or msg.conversation_id != conv.id:
        return None
    if conv.status == "needsYou":
        return None
    later = db.scalar(select(func.count()).select_from(CustomerMessage).where(
        CustomerMessage.conversation_id == conv.id, CustomerMessage.role != "customer",
        CustomerMessage.created_at >= msg.created_at))  # fmt: skip
    if later:
        return None  # already answered (a retry after the reply went out)
    conn = tg.get_conn(db, workspace_id)
    if conn is None or conn.status != "connected" or conn.last_error == "invalid_token":
        return None
    row = _row(db, workspace_id)
    if row is None or not row.enabled:
        return None
    s = settings_out(db, workspace_id)
    earlier = db.scalars(
        select(CustomerMessage).where(CustomerMessage.conversation_id == conv.id, CustomerMessage.id != msg.id,
                                      CustomerMessage.created_at <= msg.created_at)
        .order_by(CustomerMessage.created_at.desc()).limit(HISTORY)
    ).all()  # fmt: skip
    history = [{"role": "customer" if e.role == "customer" else "business", "text": e.text[:HISTORY_CHARS]}
               for e in reversed(earlier)]  # fmt: skip
    text = msg.text
    if text.startswith("/start"):
        text = "أهلاً"
    answer, ai_call = None, None
    try:
        r = run_text(db, task="chatbot_reply", workspace_id=workspace_id, user_id=None,
                     inputs=_inputs(db, workspace_id, s, text, history))  # fmt: skip
        if r.data.answered and r.data.reply.strip():
            answer = r.data.reply.strip()[:900]
        ai_call = r.call_id
    except AppError as e:
        log.info("chatbot reply not generated: %s", e.code)
    db.commit()
    if answer:
        err = _send(conn, conv, answer)
        if err in ("network", "server", "rate_limited"):
            return err
        if err is None:
            _store(db, conv, "bot", answer, ai=True, ai_call_id=ai_call)
            conv.status = "bot"
            db.commit()
        return None
    fallback = _fallback_text(s)
    err = _send(conn, conv, fallback)
    if err in ("network", "server", "rate_limited"):
        return err
    _store(db, conv, "bot", fallback, note="handover")
    db.commit()
    _needs_owner(db, conv, "handover", text)
    return None


# ---------- inbox ----------


def _conv(db: Session, wid: str, cid: str) -> CustomerConversation:
    conv = db.get(CustomerConversation, cid)
    if conv is None or conv.workspace_id != wid:
        raise AppError("not_found", 404)
    return conv


def _iso(d) -> str:
    return d.isoformat()


def conv_out(db: Session, conv: CustomerConversation, limit: int = 200) -> dict:
    msgs = db.scalars(
        select(CustomerMessage).where(CustomerMessage.conversation_id == conv.id)
        .order_by(CustomerMessage.created_at.desc()).limit(limit)
    ).all()  # fmt: skip
    msgs = list(reversed(msgs))
    seen = conv.owner_read_at
    unread = sum(1 for m in msgs if m.role == "customer" and (seen is None or m.created_at > seen))
    total = _count(db, CustomerMessage.conversation_id == conv.id)
    return {
        "id": conv.id, "customer": conv.customer_name or "عميل تليجرام", "channel": conv.channel,
        "unread": unread, "status": conv.status, "tags": conv.tags or [], "messageCount": total,
        "firstSeen": _iso(conv.first_seen_at),
        "messages": [{"id": m.id, "from": m.role, "text": m.text, "at": _iso(m.created_at)} for m in msgs],
    }  # fmt: skip


def inbox(db: Session, wid: str) -> list[dict]:
    rows = db.scalars(
        select(CustomerConversation).where(CustomerConversation.workspace_id == wid)
        .order_by(CustomerConversation.last_message_at.desc()).limit(100)
    ).all()  # fmt: skip
    return [conv_out(db, c, limit=30) for c in rows]


def open_conv(db: Session, wid: str, cid: str) -> dict:
    conv = _conv(db, wid, cid)
    conv.owner_read_at = clock.now()
    db.commit()
    return conv_out(db, conv)


def owner_reply(db: Session, wid: str, cid: str, text: str) -> dict:
    from app.telegram import service as tg

    conv = _conv(db, wid, cid)
    conn = tg.get_conn(db, wid)
    if conn is None or conn.status != "connected":
        raise AppError("telegram_not_connected", 409)
    err = _send(conn, conv, text)
    if err:
        raise AppError("reply_not_sent", 502, {"reason": err})
    _store(db, conv, "owner", text)
    conv.owner_read_at = clock.now()
    db.commit()
    return conv_out(db, conv)


def set_status(db: Session, wid: str, cid: str, status: str) -> dict:
    conv = _conv(db, wid, cid)
    conv.status = status
    db.commit()
    return conv_out(db, conv)


def new_messages(db: Session, wid: str) -> int:
    """Dashboard: customer messages the owner has not opened yet."""
    c, v = CustomerMessage, CustomerConversation
    return db.scalar(
        select(func.count()).select_from(c).join(v, v.id == c.conversation_id)
        .where(c.workspace_id == wid, c.role == "customer",
               (v.owner_read_at.is_(None)) | (c.created_at > v.owner_read_at))
    ) or 0  # fmt: skip


# ---------- "notify me" for coming-soon channels ----------


def notify_list(db: Session, wid: str) -> list[str]:
    return list(db.scalars(select(NotifyRequest.channel).where(NotifyRequest.workspace_id == wid)).all())


def notify_me(db: Session, wid: str, user_id: str, channel: str) -> None:
    if channel not in COMING_SOON:
        raise AppError("validation_error", 422, {"field": "channel"})
    try:
        with db.begin_nested():
            db.add(NotifyRequest(id=new_id("ntr"), workspace_id=wid, channel=channel, user_id=user_id,
                                 created_at=clock.now()))  # fmt: skip
    except IntegrityError:
        pass
    db.commit()
