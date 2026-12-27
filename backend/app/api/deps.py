"""Request context: who is calling and in which workspace."""

from dataclasses import dataclass

from fastapi import Depends, Header, Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.core.security import ACCESS_COOKIE, decode_access_token
from app.db.session import get_db
from app.models import Membership, User, Workspace
from app.services.site import require_active

ROLE_RANK = {"viewer": 0, "editor": 1, "owner": 2}


@dataclass
class Ctx:
    user: User
    workspace: Workspace
    role: str

    @property
    def wid(self) -> str:
        return self.workspace.id


def csrf_guard(request: Request) -> None:
    """Unsafe methods must carry X-Requested-With: nexa (on top of SameSite cookies)."""
    if request.method not in ("GET", "HEAD", "OPTIONS") and request.headers.get("x-requested-with") != "nexa":
        raise AppError("csrf", 403)


def current_ctx(
    request: Request,
    db: Session = Depends(get_db),
    x_workspace_id: str | None = Header(default=None),
) -> Ctx:
    token = request.cookies.get(ACCESS_COOKIE)
    data = decode_access_token(token) if token else None
    if not data:
        raise AppError("unauthenticated", 401)
    user = db.get(User, data["sub"])
    if user is None:
        raise AppError("unauthenticated", 401)
    wid = x_workspace_id or data.get("wid")
    m = (
        db.scalar(
            select(Membership).where(
                Membership.user_id == user.id, Membership.workspace_id == wid, Membership.status == "active"
            )
        )
        if wid
        else None
    )
    if m is None and x_workspace_id:
        # An explicit workspace the user is not a member of: refuse instead of silently switching.
        raise AppError("forbidden", 403)
    if m is None:
        # Token from before a workspace switch, or a workspace the user left: use their first one.
        m = db.scalar(
            select(Membership)
            .where(Membership.user_id == user.id, Membership.status == "active")
            .order_by(Membership.created_at)
        )
    if m is None:
        raise AppError("forbidden", 403)
    ws = db.get(Workspace, m.workspace_id)
    assert ws is not None
    require_active(ws)  # suspended by a site admin
    return Ctx(user=user, workspace=ws, role=m.role)


def require_role(minimum: str):
    def dep(ctx: Ctx = Depends(current_ctx)) -> Ctx:
        if ROLE_RANK[ctx.role] < ROLE_RANK[minimum]:
            raise AppError("forbidden", 403)
        return ctx

    return dep


editor = require_role("editor")
owner = require_role("owner")
