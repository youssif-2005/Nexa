from datetime import timedelta

from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.deps import Ctx, csrf_guard, current_ctx
from app.core.config import get_settings
from app.core.errors import AppError
from app.core.ids import new_id
from app.core.ratelimit import auth_limit
from app.core.security import (
    REFRESH_COOKIE,
    clear_auth_cookies,
    create_access_token,
    hash_password,
    hash_token,
    new_opaque_token,
    set_auth_cookies,
    utcnow,
    verify_password,
)
from app.db.session import get_db
from app.models import AuthToken, User, Workspace
from app.schemas import ForgotIn, LoginIn, ResetIn, SignUpIn, UserOut
from app.services import outbox, site
from app.services.accounts import create_account, first_membership, start_session, user_out

router = APIRouter(prefix="/auth", tags=["auth"], dependencies=[Depends(csrf_guard)])


@router.post("/signup", response_model=UserOut, status_code=201, dependencies=[Depends(auth_limit("signup"))])
def signup(body: SignUpIn, response: Response, db: Session = Depends(get_db)):
    if not site.enabled(db, "signups_open"):
        raise AppError("signups_closed", 403)
    email = body.email.lower()
    if db.scalar(select(User.id).where(User.email == email)):
        raise AppError("email_taken", 409)
    # Plan from the pricing page; there is no real payment (demo).
    user, ws = create_account(
        db,
        name=body.name,
        email=email,
        password_hash=hash_password(body.password),
        phone=body.phone,
        plan=body.plan or "free",
    )
    start_session(db, response, user, ws.id)
    try:
        db.commit()
    except IntegrityError as e:  # two signups with the same email at once
        db.rollback()
        raise AppError("email_taken", 409) from e
    return user_out(user, ws, "owner")


@router.post("/login", response_model=UserOut, dependencies=[Depends(auth_limit("login"))])
def login(body: LoginIn, response: Response, db: Session = Depends(get_db)):
    user = db.scalar(select(User).where(User.email == body.email.lower()))
    if not verify_password(body.password, user.password_hash if user else None) or user is None:
        raise AppError("invalid_credentials", 401)
    m = first_membership(db, user.id)
    if m is None:
        raise AppError("forbidden", 403)
    ws = db.get(Workspace, m.workspace_id)
    assert ws is not None
    site.require_active(ws)
    start_session(db, response, user, ws.id)
    db.commit()
    return user_out(user, ws, m.role)


@router.post("/logout")
def logout(request: Request, response: Response, db: Session = Depends(get_db)):
    token = request.cookies.get(REFRESH_COOKIE)
    if token:
        db.execute(
            update(AuthToken)
            .where(AuthToken.token_hash == hash_token(token), AuthToken.used_at.is_(None))
            .values(used_at=utcnow())
        )
        db.commit()
    clear_auth_cookies(response)
    return {"ok": True}


@router.post("/refresh")
def refresh(request: Request, response: Response, db: Session = Depends(get_db)):
    """Rotates the refresh token. A refresh token can be used once."""
    token = request.cookies.get(REFRESH_COOKIE)
    row = db.scalar(
        select(AuthToken).where(AuthToken.token_hash == hash_token(token or ""), AuthToken.kind == "refresh")
    )
    if row is None or row.used_at is not None or row.expires_at <= utcnow():
        clear_auth_cookies(response)
        raise AppError("unauthenticated", 401)
    row.used_at = utcnow()
    new_refresh = new_opaque_token()
    db.add(
        AuthToken(
            id=new_id("tok"),
            user_id=row.user_id,
            kind="refresh",
            token_hash=hash_token(new_refresh),
            workspace_id=row.workspace_id,
            created_at=utcnow(),
            expires_at=row.expires_at,
        )
    )
    db.commit()
    set_auth_cookies(response, create_access_token(row.user_id, row.workspace_id), new_refresh)
    return {"ok": True}


@router.get("/me", response_model=UserOut)
def me(ctx: Ctx = Depends(current_ctx)):
    return user_out(ctx.user, ctx.workspace, ctx.role)


@router.post("/password/forgot", dependencies=[Depends(auth_limit("forgot"))])
def forgot(body: ForgotIn, db: Session = Depends(get_db)):
    """Always answers the same, so nobody can check which emails have accounts."""
    s = get_settings()
    user = db.scalar(select(User).where(User.email == body.email.lower()))
    if user:
        token = new_opaque_token()
        db.add(
            AuthToken(
                id=new_id("tok"),
                user_id=user.id,
                kind="password_reset",
                token_hash=hash_token(token),
                created_at=utcnow(),
                expires_at=utcnow() + timedelta(minutes=s.reset_ttl_minutes),
            )
        )
        db.commit()
        link = f"{s.frontend_url}/forgot-password?token={token}"
        ar = (
            f"أهلاً {user.name}،\n\nعشان تغيّر الباسورد افتح اللينك ده (صالح {s.reset_ttl_minutes} دقيقة):\n"
            f"{link}\n\nلو مش إنت اللي طلبت، تجاهل الرسالة."
        )
        en = f"Hi {user.name},\n\nTo set a new password, open this link (valid {s.reset_ttl_minutes} minutes):\n{link}"
        outbox.send(user.email, "MINTA: استرجاع الباسورد / Reset your password", f"{ar}\n\n---\n\n{en}")
    return {"sent": True}


@router.post("/password/reset", dependencies=[Depends(auth_limit("reset"))])
def reset(body: ResetIn, db: Session = Depends(get_db)):
    row = db.scalar(
        select(AuthToken).where(AuthToken.token_hash == hash_token(body.token), AuthToken.kind == "password_reset")
    )
    if row is None or row.used_at is not None or row.expires_at <= utcnow():
        raise AppError("invalid_token", 400)
    user = db.get(User, row.user_id)
    assert user is not None
    user.password_hash = hash_password(body.password)
    row.used_at = utcnow()
    # A new password ends every other session.
    db.execute(
        update(AuthToken)
        .where(AuthToken.user_id == user.id, AuthToken.kind == "refresh", AuthToken.used_at.is_(None))
        .values(used_at=utcnow())
    )
    db.commit()
    return {"ok": True}
