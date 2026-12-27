"""Site admin accounts: invite links, sessions and the log of what admins do.

An admin account is made only by `uv run python -m app.admin_add` on the server or by another admin. Its owner opens a
one-time link and picks the password, so nobody else (the inviting admin included) ever knows it.
"""

from datetime import timedelta

from fastapi import Response
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.errors import AppError
from app.core.ids import new_id
from app.core.security import hash_password, hash_token, new_opaque_token, utcnow, verify_password
from app.models import Admin, AdminAction, AdminToken

ADMIN_COOKIE = "nexa_admin"
COOKIE_PATH = "/api/v1/admin"  # never sent to the customer API
SESSION_TTL = timedelta(hours=12)
INVITE_TTL = timedelta(hours=48)


def record(db: Session, admin: Admin, action: str, *, target_id=None, target_label=None, **details) -> None:
    """Not committed: saved in the same transaction as the change itself."""
    db.add(AdminAction(id=new_id("act"), admin_id=admin.id, admin_name=admin.name, action=action, target_id=target_id,
                       target_label=target_label, details=details, created_at=utcnow()))  # fmt: skip


def _token(db: Session, admin: Admin, kind: str, ttl: timedelta) -> str:
    raw = new_opaque_token()
    db.add(AdminToken(id=new_id("atk"), admin_id=admin.id, kind=kind, token_hash=hash_token(raw),
                      created_at=utcnow(), expires_at=utcnow() + ttl))  # fmt: skip
    return raw


def revoke(db: Session, admin_id: str, *kinds: str) -> None:
    db.execute(
        update(AdminToken)
        .where(AdminToken.admin_id == admin_id, AdminToken.kind.in_(kinds), AdminToken.used_at.is_(None))
        .values(used_at=utcnow())
    )


def _live(db: Session, raw: str | None, kind: str) -> tuple[AdminToken, Admin] | None:
    if not raw:
        return None
    row = db.scalar(select(AdminToken).where(AdminToken.token_hash == hash_token(raw), AdminToken.kind == kind))
    if row is None or row.used_at is not None or row.expires_at <= utcnow():
        return None
    admin = db.get(Admin, row.admin_id)
    return (row, admin) if admin is not None and admin.disabled_at is None else None


def invite_link(db: Session, admin: Admin) -> str:
    """A fresh one-time link to set the password; older links stop working. Not committed."""
    revoke(db, admin.id, "invite")
    # After "#", so the token never reaches a server log or a Referer header.
    return f"{get_settings().frontend_url}/admin/invite#{_token(db, admin, 'invite', INVITE_TTL)}"


def create(db: Session, name: str, email: str) -> Admin:
    email = email.strip().lower()
    if db.scalar(select(Admin.id).where(Admin.email == email)):
        raise AppError("admin_exists", 409)
    admin = Admin(id=new_id("adm"), name=name.strip(), email=email)
    db.add(admin)
    db.flush()
    return admin


def start_session(db: Session, response: Response, admin: Admin) -> None:
    admin.last_login_at = utcnow()
    raw = _token(db, admin, "session", SESSION_TTL)
    response.set_cookie(ADMIN_COOKIE, raw, max_age=int(SESSION_TTL.total_seconds()), path=COOKIE_PATH,
                        httponly=True, secure=get_settings().cookie_secure, samesite="strict")  # fmt: skip


def end_session(db: Session, response: Response, raw: str | None) -> None:
    if raw:
        db.execute(update(AdminToken).where(AdminToken.token_hash == hash_token(raw)).values(used_at=utcnow()))
    response.delete_cookie(ADMIN_COOKIE, path=COOKIE_PATH)


def current(db: Session, raw: str | None) -> Admin | None:
    found = _live(db, raw, "session")
    return found[1] if found else None


def login(db: Session, email: str, password: str) -> Admin:
    admin = db.scalar(select(Admin).where(Admin.email == email.strip().lower()))
    ok = verify_password(password, admin.password_hash if admin else None)
    if not ok or admin is None or admin.disabled_at is not None:
        raise AppError("invalid_credentials", 401)
    return admin


def accept_invite(db: Session, raw: str, password: str) -> Admin:
    found = _live(db, raw, "invite")
    if found is None:
        raise AppError("invalid_token", 400)
    row, admin = found
    admin.password_hash = hash_password(password)
    row.used_at = utcnow()
    revoke(db, admin.id, "session")  # a new password ends every other session
    return admin


def change_password(db: Session, admin: Admin, old: str, new: str) -> None:
    if not verify_password(old, admin.password_hash):
        raise AppError("wrong_password", 400, {"fields": {"current": "wrong_password"}})
    admin.password_hash = hash_password(new)
    revoke(db, admin.id, "session")
