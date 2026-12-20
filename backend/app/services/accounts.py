"""Creating accounts and sessions."""

from datetime import timedelta

from fastapi import Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.ids import new_id
from app.core.plans import plan_credits, plan_usd_cap
from app.core.security import (
    create_access_token,
    hash_token,
    new_opaque_token,
    set_auth_cookies,
    utcnow,
)
from app.models import AuthToken, CreditAccount, Membership, User, Workspace
from app.schemas import UserOut, WorkspaceOut


def create_account(
    db: Session, *, name: str, email: str, password_hash: str | None, phone: str | None, plan: str = "free"
) -> tuple[User, Workspace]:
    """User + their first workspace (owner) + credit account, in one transaction."""
    now = utcnow()
    user = User(id=new_id("usr"), email=email.lower(), password_hash=password_hash, name=name, phone=phone)
    ws = Workspace(id=new_id("ws"), name=name, plan_id=plan, created_by=user.id)
    db.add_all([user, ws])
    db.flush()
    db.add(Membership(id=new_id("mem"), workspace_id=ws.id, user_id=user.id, role="owner", status="active"))
    credits = plan_credits(plan)
    db.add(
        CreditAccount(
            id=new_id("cred"),
            workspace_id=ws.id,
            monthly_allowance=credits,
            balance=credits,
            cycle_start=now,
            cycle_end=now + timedelta(days=30),
            usd_cap_month=plan_usd_cap(plan),
            usd_spent_month=0,
        )
    )
    # A pending team invite for this email becomes an active membership (decision C11).
    for m in db.scalars(
        select(Membership).where(Membership.invited_email == user.email, Membership.status == "invited")
    ):
        m.user_id, m.status, m.invited_email = user.id, "active", None
    return user, ws


def start_session(db: Session, response: Response, user: User, workspace_id: str) -> None:
    s = get_settings()
    refresh = new_opaque_token()
    db.add(
        AuthToken(
            id=new_id("tok"),
            user_id=user.id,
            kind="refresh",
            token_hash=hash_token(refresh),
            workspace_id=workspace_id,
            created_at=utcnow(),
            expires_at=utcnow() + timedelta(days=s.refresh_ttl_days),
        )
    )
    user.last_login_at = utcnow()
    set_auth_cookies(response, create_access_token(user.id, workspace_id), refresh)


def user_out(user: User, ws: Workspace, role: str) -> UserOut:
    done = ws.onboarding_completed_at is not None
    return UserOut(
        id=user.id,
        name=user.name,
        email=user.email,
        phone=user.phone,
        plan=ws.plan_id,
        onboarding_complete=done,  # type: ignore[arg-type]
        workspace=WorkspaceOut(
            id=ws.id,
            name=ws.name,
            role=role,
            plan=ws.plan_id,
            timezone=ws.timezone,  # type: ignore[arg-type]
            onboarding_complete=done,
        ),
    )


def first_membership(db: Session, user_id: str) -> Membership | None:
    return db.scalar(
        select(Membership)
        .where(Membership.user_id == user_id, Membership.status == "active")
        .order_by(Membership.created_at)
    )
