"""The admin panel API (/api/v1/admin): for the people who run MINTA, never for customers.

Its accounts, cookie and database session are separate from the customer API. Every route except login and the
invite link needs a live admin session, checked in the database on each request, so disabling an admin works at
once. `admin_db` refuses to read the businesses' own customers and conversations.
"""

import logging
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query, Request, Response
from pydantic import AfterValidator, EmailStr, Field, field_validator
from sqlalchemy.orm import Session

from app.api.deps import csrf_guard
from app.api.routes.support import SupportTextIn
from app.core.errors import AppError
from app.core.ratelimit import auth_limit
from app.core.security import utcnow
from app.db.admin import admin_db
from app.models import Admin
from app.schemas import CamelModel, PlanId, check_password
from app.services import admin as svc
from app.services import admin_auth, credits, site, support

log = logging.getLogger("nexa.admin")


def _period(v: int) -> int:
    if v not in (7, 30, 90):
        raise ValueError("period")
    return v


Days = Annotated[int, AfterValidator(_period)]


def current_admin(request: Request, db: Session = Depends(admin_db)) -> Admin:
    admin = admin_auth.current(db, request.cookies.get(admin_auth.ADMIN_COOKIE))
    if admin is None:
        raise AppError("unauthenticated", 401)
    return admin


public = APIRouter(prefix="/admin", tags=["admin"], dependencies=[Depends(csrf_guard)])
router = APIRouter(prefix="/admin", tags=["admin"], dependencies=[Depends(csrf_guard), Depends(current_admin)])


def _me(a: Admin) -> dict:
    return {"id": a.id, "name": a.name, "email": a.email}


# ---------- sign in ----------


class LoginIn(CamelModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)


class AcceptIn(CamelModel):
    token: str = Field(min_length=10, max_length=200)
    password: str

    _pw = field_validator("password")(check_password)


class PasswordIn(CamelModel):
    current: str = Field(min_length=1, max_length=128)
    next: str

    _pw = field_validator("next")(check_password)


@public.post("/login", dependencies=[Depends(auth_limit("admin-login"))])
def login(body: LoginIn, response: Response, db: Session = Depends(admin_db)):
    admin = admin_auth.login(db, body.email, body.password)
    admin_auth.start_session(db, response, admin)
    db.commit()
    return _me(admin)


@public.post("/logout")
def logout(request: Request, response: Response, db: Session = Depends(admin_db)):
    admin_auth.end_session(db, response, request.cookies.get(admin_auth.ADMIN_COOKIE))
    db.commit()
    return {"ok": True}


@public.post("/invite/accept", dependencies=[Depends(auth_limit("admin-invite"))])
def accept_invite(body: AcceptIn, response: Response, db: Session = Depends(admin_db)):
    admin = admin_auth.accept_invite(db, body.token, body.password)
    admin_auth.start_session(db, response, admin)
    admin_auth.record(db, admin, "password_set")
    db.commit()
    return _me(admin)


@router.get("/me")
def me(admin: Admin = Depends(current_admin)):
    return _me(admin)


@router.post("/password", dependencies=[Depends(auth_limit("admin-password"))])
def change_password(
    body: PasswordIn, response: Response, admin: Admin = Depends(current_admin), db: Session = Depends(admin_db)
):
    admin_auth.change_password(db, admin, body.current, body.next)
    admin_auth.start_session(db, response, admin)  # this browser stays signed in, the others do not
    admin_auth.record(db, admin, "password_set")
    db.commit()
    return {"ok": True}


# ---------- what is going on ----------


@router.get("/overview")
def overview(days: Days = 30, db: Session = Depends(admin_db)):
    return svc.overview(db, days)


@router.get("/ai")
def ai_usage(days: Days = 30, db: Session = Depends(admin_db)):
    return svc.ai_usage(db, days)


@router.get("/problems")
def problems(days: Days = 30, db: Session = Depends(admin_db)):
    return svc.problems(db, days)


@router.get("/actions")
def actions(db: Session = Depends(admin_db)):
    return svc.actions(db)


# ---------- the businesses ----------


@router.get("/customers")
def customers(
    q: str = Query(default="", max_length=120),
    plan: PlanId | None = None,
    status: Literal["active", "suspended", "test"] | None = None,
    page: int = Query(default=1, ge=1, le=10_000),
    db: Session = Depends(admin_db),
):
    return svc.customers(db, q=q, plan=plan, status=status, page=page)


@router.get("/customers/{wid}")
def customer(wid: str, db: Session = Depends(admin_db)):
    return svc.customer(db, wid)


class PlanIn(CamelModel):
    plan: PlanId


class CreditsIn(CamelModel):
    amount: int = Field(ge=-10_000, le=10_000)

    @field_validator("amount")
    @classmethod
    def _not_zero(cls, v: int) -> int:
        if v == 0:
            raise ValueError("zero")
        return v


class SuspendIn(CamelModel):
    reason: str = Field(default="", max_length=300)


@router.post("/customers/{wid}/plan")
def set_plan(wid: str, body: PlanIn, admin: Admin = Depends(current_admin), db: Session = Depends(admin_db)):
    ws, _ = svc.get_workspace(db, wid)
    if ws.plan_id != body.plan:
        admin_auth.record(db, admin, "plan", target_id=wid, target_label=ws.name, before=ws.plan_id, after=body.plan)
        credits.change_plan(db, wid, body.plan)  # commits; starts a fresh 30-day credit cycle
    return svc.customer(db, wid)


@router.post("/customers/{wid}/credits")
def add_credits(wid: str, body: CreditsIn, admin: Admin = Depends(current_admin), db: Session = Depends(admin_db)):
    ws, _ = svc.get_workspace(db, wid)
    balance = credits.admin_adjust(db, wid, body.amount)
    admin_auth.record(db, admin, "credits", target_id=wid, target_label=ws.name, amount=body.amount, balance=balance)
    db.commit()
    return svc.customer(db, wid)


@router.post("/customers/{wid}/suspend")
def suspend(wid: str, body: SuspendIn, admin: Admin = Depends(current_admin), db: Session = Depends(admin_db)):
    """The owner cannot open MINTA and nothing is generated or published. No data is deleted."""
    ws, _ = svc.get_workspace(db, wid)
    if ws.suspended_at is None:
        ws.suspended_at, ws.suspend_reason = utcnow(), body.reason.strip() or None
        admin_auth.record(db, admin, "suspend", target_id=wid, target_label=ws.name, reason=ws.suspend_reason)
        db.commit()
    return svc.customer(db, wid)


@router.post("/customers/{wid}/reactivate")
def reactivate(wid: str, admin: Admin = Depends(current_admin), db: Session = Depends(admin_db)):
    ws, _ = svc.get_workspace(db, wid)
    if ws.suspended_at is not None:
        ws.suspended_at = ws.suspend_reason = None
        admin_auth.record(db, admin, "reactivate", target_id=wid, target_label=ws.name)
        db.commit()
    return svc.customer(db, wid)


# ---------- the site ----------


class SiteIn(CamelModel):
    ai_enabled: bool | None = None
    signups_open: bool | None = None
    publishing_enabled: bool | None = None


@router.get("/site")
def read_site(db: Session = Depends(admin_db)):
    return svc.site_state(db)


@router.patch("/site")
def update_site(body: SiteIn, admin: Admin = Depends(current_admin), db: Session = Depends(admin_db)):
    for key, value in body.model_dump(exclude_none=True).items():
        if site.enabled(db, key) != value:
            site.set_enabled(db, key, value)
            admin_auth.record(db, admin, "site", setting=key, on=value)
    db.commit()
    return svc.site_state(db)


# ---------- the admins ----------


class AdminIn(CamelModel):
    name: str = Field(min_length=2, max_length=120)
    email: EmailStr


def _other(db: Session, me: Admin, admin_id: str) -> Admin:
    """Another admin. Nobody disables themselves, so at least one admin always remains."""
    target = db.get(Admin, admin_id)
    if target is None:
        raise AppError("not_found", 404)
    if target.id == me.id:
        raise AppError("forbidden", 403)
    return target


@router.get("/admins")
def list_admins(db: Session = Depends(admin_db)):
    return svc.admins(db)


@router.post("/admins", status_code=201)
def add_admin(body: AdminIn, admin: Admin = Depends(current_admin), db: Session = Depends(admin_db)):
    new = admin_auth.create(db, body.name, body.email)
    link = admin_auth.invite_link(db, new)
    admin_auth.record(db, admin, "admin_add", target_id=new.id, target_label=new.name)
    db.commit()
    log.info("admin %s added admin %s", admin.id, new.id)
    return {"link": link}  # shown once: only its hash is stored


@router.post("/admins/{admin_id}/link")
def new_link(admin_id: str, admin: Admin = Depends(current_admin), db: Session = Depends(admin_db)):
    """A new password link: a lost invite, or a friend who forgot the password. The old password still works
    until the link is used."""
    target = _other(db, admin, admin_id)
    if target.disabled_at is not None:
        raise AppError("forbidden", 403)
    link = admin_auth.invite_link(db, target)
    admin_auth.record(db, admin, "admin_link", target_id=target.id, target_label=target.name)
    db.commit()
    return {"link": link}


@router.post("/admins/{admin_id}/disable")
def disable_admin(admin_id: str, admin: Admin = Depends(current_admin), db: Session = Depends(admin_db)):
    target = _other(db, admin, admin_id)
    if target.disabled_at is None:
        target.disabled_at = utcnow()
        admin_auth.revoke(db, target.id, "session", "invite")
        admin_auth.record(db, admin, "admin_disable", target_id=target.id, target_label=target.name)
        db.commit()
    return {"ok": True}


@router.post("/admins/{admin_id}/enable")
def enable_admin(admin_id: str, admin: Admin = Depends(current_admin), db: Session = Depends(admin_db)):
    target = _other(db, admin, admin_id)
    if target.disabled_at is not None:
        target.disabled_at = None
        admin_auth.record(db, admin, "admin_enable", target_id=target.id, target_label=target.name)
        db.commit()
    return {"ok": True}


# ---------- messages from the businesses to MINTA ----------


@router.get("/support")
def support_inbox(
    waiting: bool = False, page: int = Query(default=1, ge=1, le=10_000), db: Session = Depends(admin_db)
):
    return support.inbox(db, only_waiting=waiting, page=page)


@router.get("/support/waiting")
def support_waiting(db: Session = Depends(admin_db)):
    return {"count": support.waiting(db)}


@router.get("/support/{wid}")
def support_thread(wid: str, db: Session = Depends(admin_db)):
    return support.thread(db, wid)


@router.post("/support/{wid}/reply")
def support_reply(
    wid: str, body: SupportTextIn, admin: Admin = Depends(current_admin), db: Session = Depends(admin_db)
):
    return support.reply(db, admin, wid, body.text)


@router.post("/support/{wid}/done")
def support_done(wid: str, db: Session = Depends(admin_db)):
    return support.finish(db, wid)
