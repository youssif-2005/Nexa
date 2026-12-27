"""The admin panel's database session. It refuses to read what belongs to the business owners' own customers.

Site admins manage the businesses that subscribed (account, plan, usage). They must never see those businesses'
customers, conversations, uploaded files or generated content, so every statement on this session is checked
here, whatever a route asks for.
"""

import re

from fastapi import Depends
from sqlalchemy import event
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.models import Base

# Everything else in the database is refused, including tables added later.
ALLOWED_TABLES = {
    "admins", "admin_tokens", "admin_actions", "site_settings", "support_chats", "support_messages",
    "users", "workspaces", "auth_tokens", "credit_accounts", "credit_ledger", "ai_calls",
    "posts", "images", "products", "jobs", "channel_connections",
}  # fmt: skip
# Allowed tables, but these columns hold content or secrets.
PRIVATE_COLUMNS = (
    "posts.caption", "posts.image_ref", "jobs.payload", "images.request", "images.overlay",
    "channel_connections.credentials_enc", "channel_connections.owner_name", "users.password_hash",
)  # fmt: skip
_names = sorted(set(Base.metadata.tables) - ALLOWED_TABLES) + list(PRIVATE_COLUMNS)
_private = re.compile(r"\b(" + "|".join(re.escape(n) for n in _names) + r")\b")


class PrivateDataError(RuntimeError):
    pass


def _guard(state) -> None:
    hit = _private.search(str(state.statement))
    if hit:
        raise PrivateDataError(f"the admin panel may not read {hit.group(1)}")


def admin_db(db: Session = Depends(get_db)) -> Session:
    if not event.contains(db, "do_orm_execute", _guard):
        event.listen(db, "do_orm_execute", _guard)
    return db
