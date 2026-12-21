from typing import Literal

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import Ctx, csrf_guard, current_ctx, owner
from app.core.errors import AppError
from app.core.security import hash_password, verify_password
from app.db.session import get_db
from app.models import Membership, Workspace
from app.schemas import CamelModel, PasswordChangeIn, ProfilePatch, UserOut
from app.services.accounts import user_out

router = APIRouter(tags=["account"], dependencies=[Depends(csrf_guard)])


@router.patch("/account", response_model=UserOut)
def update_profile(body: ProfilePatch, ctx: Ctx = Depends(current_ctx), db: Session = Depends(get_db)):
    patch = body.model_dump(exclude_unset=True)
    for key, value in patch.items():
        setattr(ctx.user, key, value)
    db.add(ctx.user)
    db.commit()
    return user_out(ctx.user, ctx.workspace, ctx.role)


@router.post("/account/password")
def change_password(body: PasswordChangeIn, ctx: Ctx = Depends(current_ctx), db: Session = Depends(get_db)):
    if not verify_password(body.current, ctx.user.password_hash):
        raise AppError("wrong_password", 400, {"fields": {"current": "wrong_password"}})
    ctx.user.password_hash = hash_password(body.next)
    db.add(ctx.user)
    db.commit()
    return {"ok": True}


@router.get("/workspaces")
def my_workspaces(ctx: Ctx = Depends(current_ctx), db: Session = Depends(get_db)):
    rows = db.execute(
        select(Workspace, Membership.role)
        .join(Membership, Membership.workspace_id == Workspace.id)
        .where(Membership.user_id == ctx.user.id, Membership.status == "active")
    ).all()
    return [{"id": w.id, "name": w.name, "role": role, "plan": w.plan_id} for w, role in rows]


class WorkspacePatch(CamelModel):
    name: str | None = None
    timezone: str | None = None


@router.patch("/workspace")
def update_workspace(body: WorkspacePatch, ctx: Ctx = Depends(owner), db: Session = Depends(get_db)):
    from zoneinfo import available_timezones

    if body.timezone is not None and body.timezone not in available_timezones():
        raise AppError("validation", 422, {"fields": {"timezone": "invalid"}})
    if body.name is not None:
        if not 1 <= len(body.name.strip()) <= 120:
            raise AppError("validation", 422, {"fields": {"name": "invalid"}})
        ctx.workspace.name = body.name.strip()
    if body.timezone is not None:
        ctx.workspace.timezone = body.timezone
    db.add(ctx.workspace)
    db.commit()
    return {"id": ctx.workspace.id, "name": ctx.workspace.name, "timezone": ctx.workspace.timezone}


class PlanChangeIn(CamelModel):
    plan: Literal["free", "pro", "business"]
    billing: Literal["monthly", "yearly"] = "monthly"


@router.post("/billing/plan", response_model=UserOut)
def change_plan(body: PlanChangeIn, ctx: Ctx = Depends(owner), db: Session = Depends(get_db)):
    """Demo checkout: no payment is processed (Phase 5 placeholder). The plan and its credits are real."""
    from app.services import credits

    credits.change_plan(db, ctx.wid, body.plan)
    db.refresh(ctx.workspace)
    return user_out(ctx.user, ctx.workspace, ctx.role)
