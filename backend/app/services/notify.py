"""In-app notifications (the bell) and their Telegram copy to the linked owner chat (Phase 4d).

Kinds match the frontend's NotificationKind; params are interpolated into its translated message.
A dedupe key makes a repeat (a double-run job) a no-op. Telegram is best effort: a failure never blocks
the job that sent it, and nothing is sent when no owner chat is linked.
"""

import logging

from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.automation import clock
from app.core.ids import new_id
from app.models import Notification

log = logging.getLogger("nexa.notify")
KEEP = 50


def notify(db: Session, workspace_id: str, kind: str, params: dict, href: str, *, dedupe_key: str | None = None,
           telegram_text: str | None = None) -> Notification | None:  # fmt: skip
    """Adds a notification (committed). Returns None when the dedupe key was already used."""
    if dedupe_key and db.scalar(select(Notification.id).where(Notification.dedupe_key == dedupe_key)):
        return None
    row = Notification(id=new_id("ntf"), workspace_id=workspace_id, kind=kind, params=params, href=href,
                       dedupe_key=dedupe_key, created_at=clock.now())  # fmt: skip
    try:
        with db.begin_nested():
            db.add(row)
    except IntegrityError:
        return None
    db.commit()
    if telegram_text:
        send_owner(db, workspace_id, telegram_text)
    return row


def send_owner(db: Session, workspace_id: str, text: str) -> bool:
    from app.telegram import service as tg
    from app.telegram.api import TelegramError

    conn = tg.get_conn(db, workspace_id)
    if conn is None or conn.status != "connected" or not conn.owner_chat_id or conn.last_error == "invalid_token":
        return False
    try:
        tg.bot_for(conn).send_message(conn.owner_chat_id, text)
        return True
    except TelegramError as e:
        log.info("owner notification not sent: %s", e.code)
        return False
    except Exception:  # noqa: BLE001  (never break the caller)
        log.exception("owner notification failed")
        return False


def out(n: Notification) -> dict:
    return {"id": n.id, "kind": n.kind, "params": n.params or {}, "createdAt": n.created_at.isoformat(),
            "read": n.read_at is not None, "href": n.href}  # fmt: skip


def list_for(db: Session, workspace_id: str) -> list[dict]:
    rows = db.scalars(
        select(Notification).where(Notification.workspace_id == workspace_id)
        .order_by(Notification.created_at.desc()).limit(KEEP)
    ).all()  # fmt: skip
    return [out(n) for n in rows]


def mark_read(db: Session, workspace_id: str, ids: list[str] | None = None) -> None:
    q = update(Notification).where(Notification.workspace_id == workspace_id, Notification.read_at.is_(None))
    if ids:
        q = q.where(Notification.id.in_(ids[:100]))
    db.execute(q.values(read_at=clock.now()))
    db.commit()


def mark_read_kind(db: Session, workspace_id: str, kind: str) -> None:
    where = (Notification.workspace_id == workspace_id, Notification.kind == kind, Notification.read_at.is_(None))
    db.execute(update(Notification).where(*where).values(read_at=clock.now()))
    db.commit()
