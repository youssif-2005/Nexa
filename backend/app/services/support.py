"""The chat between a business and the MINTA team ("contact us").

A bot answers questions about MINTA itself. What it cannot answer, and anyone who asks for a person, goes to the
site admins' inbox; the bot then stays quiet until the chat is handed back to it. Businesses' chats with their own
customers live in other tables (services/chatbot.py), which admins cannot read.
"""

import logging
import re
from datetime import timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.ai.config import has_real_model
from app.automation import clock
from app.core.errors import AppError
from app.core.ids import new_id
from app.models import Admin, SupportChat, SupportMessage, User, Workspace
from app.services import notify, support_info
from app.services.admin import _is_test, _workspaces, get_workspace

log = logging.getLogger("nexa.support")

MAX_CHARS = 1000
SHOWN = 200  # latest messages returned
HISTORY, HISTORY_CHARS = 8, 300  # what the model sees
BOT_REPLIES_PER_DAY = 50  # per business; each may cost USD
PAGE = 25
HANDOVER = {
    "ar": "حوّلت رسالتك لفريق MINTA، وهيردوا عليك هنا في نفس الصفحة. تقدر تكتب أي تفاصيل تانية لحد ما يردوا.",
    "en": "I passed your message to the MINTA team. They will answer you here on this page. "
    "You can add more details meanwhile.",
}


# Contact details and long numbers (phones, cards, IDs) are not needed to answer, so the model never gets them.
_EMAIL = re.compile(r"\S+@\S+\.\S+")
_NUMBER = re.compile(r"\+?\d(?:[\s().-]?\d){6,}")


def _clean(text: str) -> str:
    return _NUMBER.sub("[number]", _EMAIL.sub("[email]", text))


def _history(messages: list[SupportMessage]) -> list[dict]:
    """Only questions the bot itself answered, with its answers: what they told the team stays with the team."""
    out = []
    for m, answer in zip(messages, messages[1:], strict=False):
        if m.role == "owner" and answer.role == "bot" and not answer.note:
            out += [{"role": x.role, "text": _clean(x.text)[:HISTORY_CHARS]} for x in (m, answer)]
    return out


def lang_of(text: str) -> str:
    return "ar" if re.search(r"[\u0600-\u06ff]", text) else "en"


def _messages(db: Session, wid: str, limit: int = SHOWN) -> list[SupportMessage]:
    q = select(SupportMessage).where(SupportMessage.workspace_id == wid)
    rows = db.scalars(q.order_by(SupportMessage.created_at.desc(), SupportMessage.id.desc()).limit(limit)).all()
    return list(reversed(rows))


def _out(db: Session, wid: str, chat: SupportChat | None, *, for_admin: bool) -> dict:
    return {
        "status": chat.status if chat else "bot",
        "messages": [
            {
                "id": m.id,
                "from": m.role,
                "text": m.text,
                "at": m.created_at,
                "note": m.note,
                # The business sees "MINTA team", not which admin wrote.
                "author": m.author_name if for_admin or m.role == "owner" else None,
            }
            for m in (_messages(db, wid) if chat else [])
        ],
    }


def _chat(db: Session, wid: str) -> SupportChat:
    chat = db.get(SupportChat, wid)
    if chat is None:
        chat = SupportChat(workspace_id=wid, status="bot", owner_unread=False, last_message_at=clock.now())
        db.add(chat)
        db.flush()
    return chat


def _store(db: Session, chat: SupportChat, role: str, text: str, *, note: str | None = None,
           author: str | None = None) -> SupportMessage:  # fmt: skip
    m = SupportMessage(id=new_id("spm"), workspace_id=chat.workspace_id, role=role, text=text, note=note,
                       author_name=author, created_at=clock.now())  # fmt: skip
    db.add(m)
    chat.last_message_at = m.created_at
    return m


def _wait(chat: SupportChat) -> None:
    if chat.status != "waiting":
        chat.status, chat.waiting_since = "waiting", clock.now()


# ---------- the business ----------


def read(db: Session, wid: str) -> dict:
    chat = db.get(SupportChat, wid)
    if chat and chat.owner_unread:
        chat.owner_unread = False
        db.commit()
        notify.mark_read_kind(db, wid, "support")
    return _out(db, wid, chat, for_admin=False)


def _bot_answer(db: Session, ws: Workspace, user: User, text: str, history: list[dict]) -> str | None:
    """None: a person should answer. Without an allowed model (or when it fails) the written answers are used."""
    lang = lang_of(text)
    if has_real_model("support_reply"):
        from app.ai.service import run_text

        inputs = {"language": "egyptian" if lang == "ar" else "english", "message": _clean(text), "history": history,
                  "plan": ws.plan_id, "facts": support_info.facts(lang)}  # fmt: skip
        try:
            r = run_text(db, task="support_reply", workspace_id=ws.id, user_id=user.id, inputs=inputs)
            db.commit()
            return (r.data.reply.strip() or None) if r.data.answered else None
        except AppError as e:
            log.info("support reply not generated: %s", e.code)
            db.commit()
    return support_info.match(text, ws.plan_id, lang)


def send(db: Session, ws: Workspace, user: User, text: str) -> dict:
    chat = _chat(db, ws.id)
    history = _history(_messages(db, ws.id, HISTORY))
    _store(db, chat, "owner", text, author=user.name)
    if chat.status != "bot":
        _wait(chat)
        db.commit()
        return _out(db, ws.id, chat, for_admin=False)
    db.commit()
    today = db.scalar(select(func.count(SupportMessage.id)).where(
        SupportMessage.workspace_id == ws.id, SupportMessage.role == "bot",
        SupportMessage.created_at > clock.now() - timedelta(days=1)))  # fmt: skip
    answer = _bot_answer(db, ws, user, text, history) if today < BOT_REPLIES_PER_DAY else None
    db.refresh(chat)
    if chat.status == "bot":  # an admin may have taken over while the model was writing
        if answer:
            _store(db, chat, "bot", answer)
        else:
            _store(db, chat, "bot", HANDOVER[lang_of(text)], note="handover")
            _wait(chat)
        db.commit()
    return _out(db, ws.id, chat, for_admin=False)


def ask_person(db: Session, wid: str, lang: str) -> dict:
    chat = _chat(db, wid)
    if chat.status == "bot":
        _store(db, chat, "bot", HANDOVER[lang], note="handover")
        _wait(chat)
    db.commit()
    return _out(db, wid, chat, for_admin=False)


def to_bot(db: Session, wid: str) -> SupportChat:
    """The conversation with a person is over: the bot answers again."""
    chat = _chat(db, wid)
    chat.status, chat.waiting_since = "bot", None
    db.commit()
    return chat


def resume(db: Session, wid: str) -> dict:
    return _out(db, wid, to_bot(db, wid), for_admin=False)


# ---------- the admins (runs on admin_db) ----------


def waiting(db: Session) -> int:
    return db.scalar(select(func.count(SupportChat.workspace_id)).where(SupportChat.status == "waiting"))


def inbox(db: Session, *, only_waiting: bool, page: int) -> dict:
    where = [SupportChat.status == "waiting"] if only_waiting else []
    last = (
        select(SupportMessage.text).where(SupportMessage.workspace_id == SupportChat.workspace_id,
                                          SupportMessage.note.is_(None))  # not the bot's "passed to the team" line
        .order_by(SupportMessage.created_at.desc(), SupportMessage.id.desc()).limit(1).scalar_subquery()
    )  # fmt: skip
    # Whoever has waited longest comes first, then the latest chats.
    order = (SupportChat.waiting_since.is_(None), SupportChat.waiting_since, SupportChat.last_message_at.desc())
    rows = db.execute(
        _workspaces().join(SupportChat, SupportChat.workspace_id == Workspace.id)
        .add_columns(SupportChat, last).where(*where).order_by(*order).limit(PAGE).offset((page - 1) * PAGE)
    ).all()  # fmt: skip
    return {
        "items": [
            {
                "id": ws.id,
                "business": ws.name,
                "ownerName": user.name if user else None,
                "test": _is_test(user.email if user else None),
                "status": chat.status,
                "waitingSince": chat.waiting_since,
                "lastText": (text or "")[:160],
                "lastAt": chat.last_message_at,
            }
            for ws, user, chat, text in rows
        ],
        "total": db.scalar(select(func.count(SupportChat.workspace_id)).where(*where)),
        "waiting": waiting(db),
        "page": page,
        "pageSize": PAGE,
    }


def thread(db: Session, wid: str) -> dict:
    ws, user = get_workspace(db, wid)
    return {
        "id": ws.id,
        "business": ws.name,
        "ownerName": user.name if user else None,
        "plan": ws.plan_id,
        "suspended": ws.suspended_at is not None,
        **_out(db, wid, db.get(SupportChat, wid), for_admin=True),
    }


def reply(db: Session, admin: Admin, wid: str, text: str) -> dict:
    get_workspace(db, wid)
    chat = _chat(db, wid)
    _store(db, chat, "admin", text, author=admin.name)
    chat.status, chat.waiting_since = "answered", None
    first_unread, chat.owner_unread = not chat.owner_unread, True
    db.commit()
    if first_unread:  # one bell for several replies in a row
        notify.notify(db, wid, "support", {}, "/app/support")
    return thread(db, wid)


def finish(db: Session, wid: str) -> dict:
    get_workspace(db, wid)
    to_bot(db, wid)
    return thread(db, wid)
