"""What site admins see and change: the businesses that subscribed, their plans and usage, and the site itself.

Reads across all workspaces on purpose, so it runs only on `admin_db`, the session that refuses tables holding
the businesses' own customers, conversations, files or content (app/db/admin.py).
"""

from collections import Counter
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy import ColumnElement, case, func, or_, select
from sqlalchemy.orm import Session, load_only

from app.core.config import get_settings
from app.core.errors import AppError
from app.core.plans import PLANS
from app.core.security import utcnow
from app.models import (
    Admin,
    AdminAction,
    AdminToken,
    AiCall,
    AuthToken,
    ChannelConnection,
    CreditAccount,
    CreditLedger,
    GeneratedImageRow,
    Job,
    Post,
    Product,
    User,
    Workspace,
)
from app.services import credits, site

PAGE = 25
SITE_TZ = ZoneInfo("Africa/Cairo")
# Reserved test domains (RFC 2606): the seed demo and automated checks, never a real subscriber.
TEST_SUFFIXES = ("@example.com", "@example.net", "@example.org", ".example", ".test")


def _is_test(email: str | None) -> bool:
    return bool(email) and (email.endswith(TEST_SUFFIXES) or email == get_settings().demo_user_email.lower())


def _test_clause() -> ColumnElement[bool]:
    email = func.coalesce(User.email, "")
    return or_(*(email.like(f"%{s}") for s in TEST_SUFFIXES), email == get_settings().demo_user_email.lower())


def _workspaces():
    """Every workspace with the contact details of the account that opened it."""
    contact = load_only(User.name, User.email, User.phone, raiseload=True)
    return select(Workspace, User).outerjoin(User, User.id == Workspace.created_by).options(contact)


def _last_active(db: Session, ids: list[str] | None = None) -> dict[str, datetime]:
    """Last sign-in or silent session refresh per workspace (a refresh happens every few minutes of use)."""
    q = select(AuthToken.workspace_id, func.max(AuthToken.created_at)).where(
        AuthToken.kind == "refresh", AuthToken.workspace_id.is_not(None)
    )
    if ids is not None:
        q = q.where(AuthToken.workspace_id.in_(ids))
    return {wid: at for wid, at in db.execute(q.group_by(AuthToken.workspace_id))}


# ---------- overview ----------


def overview(db: Session, days: int) -> dict:
    now = utcnow()
    since = now - timedelta(days=days)
    real = db.execute(_workspaces().where(~_test_clause())).all()
    active = _last_active(db)
    plans = Counter(w.plan_id for w, _ in real)
    today = now.astimezone(SITE_TZ).date()
    per_day = Counter(w.created_at.astimezone(SITE_TZ).date() for w, _ in real)
    ids = [w.id for w, _ in real]
    return {
        "days": days,
        "customers": len(real),
        "newCustomers": sum(w.created_at >= since for w, _ in real),
        "activeCustomers": sum(1 for w, _ in real if (at := active.get(w.id)) and at >= since),
        "onboarded": sum(w.onboarding_completed_at is not None for w, _ in real),
        "suspended": sum(w.suspended_at is not None for w, _ in real),
        "testAccounts": db.scalar(select(func.count(Workspace.id))) - len(real),
        "plans": [{"plan": p["id"], "count": plans[p["id"]]} for p in PLANS],
        "signups": [
            {"date": d.isoformat(), "count": per_day[d]}
            for d in (today - timedelta(days=i) for i in range(days - 1, -1, -1))
        ],
        "postsPublished": db.scalar(
            select(func.count(Post.id)).where(Post.published_at >= since, Post.workspace_id.in_(ids))
        ),
        "imagesMade": db.scalar(
            select(func.count(GeneratedImageRow.id)).where(
                GeneratedImageRow.created_at >= since,
                GeneratedImageRow.workspace_id.in_(ids),
                GeneratedImageRow.source != "upload",
            )
        ),
        "aiCostMonthUsd": credits.global_spent_this_month(db),
        "aiCapMonthUsd": get_settings().ai_global_usd_cap_month,
        "problems": _problem_count(db, since),
    }


# ---------- customers ----------


def _row(ws: Workspace, user: User | None, acct: CreditAccount | None, last: datetime | None) -> dict:
    fresh = acct is not None and acct.cycle_end <= utcnow()  # its cycle ended; it renews on the next use
    total = acct.monthly_allowance if acct else 0
    return {
        "id": ws.id,
        "business": ws.name,
        "ownerName": user.name if user else None,
        "ownerEmail": user.email if user else None,
        "plan": ws.plan_id,
        "createdAt": ws.created_at,
        "lastActiveAt": last,
        "onboarded": ws.onboarding_completed_at is not None,
        "suspended": ws.suspended_at is not None,
        "test": _is_test(user.email if user else None),
        "creditsLeft": total if fresh else (acct.balance if acct else 0),
        "creditsTotal": total,
        "aiCostUsd": 0 if fresh or acct is None else float(acct.usd_spent_month or 0),
    }


def customers(db: Session, *, q: str, plan: str | None, status: str | None, page: int) -> dict:
    where = []
    if q.strip():
        like = "%" + q.strip().lower().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
        where.append(
            or_(*(func.lower(c).like(like, escape="\\") for c in (Workspace.name, User.name, User.email, User.phone)))
        )
    if plan:
        where.append(Workspace.plan_id == plan)
    if status == "suspended":
        where.append(Workspace.suspended_at.is_not(None))
    elif status == "active":
        where.append(Workspace.suspended_at.is_(None))
    # Test accounts have their own filter, so they never mix with real subscribers.
    where.append(_test_clause() if status == "test" else ~_test_clause())
    total = db.scalar(select(func.count(Workspace.id)).outerjoin(User, User.id == Workspace.created_by).where(*where))
    rows = db.execute(
        _workspaces().where(*where).order_by(Workspace.created_at.desc()).limit(PAGE).offset((page - 1) * PAGE)
    ).all()
    ids = [w.id for w, _ in rows]
    accts = {a.workspace_id: a for a in db.scalars(select(CreditAccount).where(CreditAccount.workspace_id.in_(ids)))}
    last = _last_active(db, ids)
    return {
        "items": [_row(w, u, accts.get(w.id), last.get(w.id)) for w, u in rows],
        "total": total,
        "page": page,
        "pageSize": PAGE,
    }


def get_workspace(db: Session, wid: str) -> tuple[Workspace, User | None]:
    row = db.execute(_workspaces().where(Workspace.id == wid)).first()
    if row is None:
        raise AppError("not_found", 404)
    return row[0], row[1]


def customer(db: Session, wid: str) -> dict:
    ws, user = get_workspace(db, wid)
    acct = db.scalar(select(CreditAccount).where(CreditAccount.workspace_id == wid))
    posts = dict(
        db.execute(
            select(Post.status, func.count(Post.id))
            .where(Post.workspace_id == wid, Post.deleted_at.is_(None))
            .group_by(Post.status)
        ).all()
    )
    return {
        **_row(ws, user, acct, _last_active(db, [wid]).get(wid)),
        "ownerPhone": user.phone if user else None,
        "suspendedAt": ws.suspended_at,
        "suspendReason": ws.suspend_reason,
        "creditsRenewAt": acct.cycle_end if acct else None,
        "aiCapUsd": float(acct.usd_cap_month or 0) if acct else 0,
        "postsPublished": posts.get("published", 0),
        "postsWaiting": posts.get("scheduled", 0) + posts.get("pending_approval", 0) + posts.get("approved", 0),
        "postsFailed": posts.get("failed", 0),
        "images": db.scalar(
            select(func.count(GeneratedImageRow.id)).where(
                GeneratedImageRow.workspace_id == wid, GeneratedImageRow.deleted_at.is_(None)
            )
        ),
        "products": db.scalar(
            select(func.count(Product.id)).where(Product.workspace_id == wid, Product.deleted_at.is_(None))
        ),
        "channels": list(
            db.scalars(
                select(ChannelConnection.platform)
                .where(ChannelConnection.workspace_id == wid, ChannelConnection.status == "connected")
                .order_by(ChannelConnection.platform)
            )
        ),
        "actions": actions(db, target_id=wid, limit=10),
    }


# ---------- AI usage ----------


def ai_usage(db: Session, days: int) -> dict:
    """Real model attempts only (the offline fake provider is left out). Test accounts count: they cost money too."""
    since = utcnow() - timedelta(days=days)
    where = (AiCall.created_at >= since, AiCall.provider != "fake")
    calls = func.count(AiCall.id)
    failed = func.sum(case((AiCall.ok.is_(True), 0), else_=1))
    cost = func.coalesce(func.sum(AiCall.cost_usd), 0)

    def group(*cols):
        return db.execute(select(*cols, calls, failed, cost).where(*where).group_by(*cols).order_by(calls.desc())).all()

    models = [
        {"provider": p, "model": m, "calls": n, "failed": int(f or 0), "costUsd": float(c)}
        for p, m, n, f, c in group(AiCall.provider, AiCall.model)
    ]
    return {
        "days": days,
        "calls": sum(m["calls"] for m in models),
        "failed": sum(m["failed"] for m in models),
        "costUsd": sum(m["costUsd"] for m in models),
        "creditsUsed": int(
            db.scalar(
                select(func.coalesce(func.sum(-CreditLedger.delta), 0)).where(
                    CreditLedger.reason == "generation", CreditLedger.created_at >= since
                )
            )
        ),
        "costMonthUsd": credits.global_spent_this_month(db),
        "capMonthUsd": get_settings().ai_global_usd_cap_month,
        "tasks": [
            {"task": t, "calls": n, "failed": int(f or 0), "costUsd": float(c)} for t, n, f, c in group(AiCall.task)
        ],
        "models": models,
    }


# ---------- problems ----------

_BAD_JOBS = ("failed", "dead")


def _problem_filters(since: datetime):
    """A post that failed also leaves a failed publish job: only the post is counted."""
    return (
        (Job.status.in_(_BAD_JOBS), Job.finished_at >= since, Job.type != "publish_post"),
        (Post.status == "failed", Post.updated_at >= since, Post.deleted_at.is_(None)),
    )


def _problem_count(db: Session, since: datetime) -> int:
    jobs, posts = _problem_filters(since)
    return db.scalar(select(func.count(Job.id)).where(*jobs)) + db.scalar(select(func.count(Post.id)).where(*posts))


def problems(db: Session, days: int, limit: int = 100) -> dict:
    since = utcnow() - timedelta(days=days)
    jobs, posts = _problem_filters(since)
    items = [
        {"id": i, "kind": "job", "what": t, "error": e, "at": at, "workspaceId": wid, "business": name}
        for i, t, e, at, wid, name in db.execute(
            select(Job.id, Job.type, Job.last_error, Job.finished_at, Workspace.id, Workspace.name)
            .outerjoin(Workspace, Workspace.id == Job.workspace_id)
            .where(*jobs)
            .order_by(Job.finished_at.desc())
            .limit(limit)
        )
    ] + [
        {"id": i, "kind": "post", "what": pf, "error": e, "at": at, "workspaceId": wid, "business": name}
        for i, pf, e, at, wid, name in db.execute(
            select(Post.id, Post.platform, Post.fail_reason, Post.updated_at, Workspace.id, Workspace.name)
            .join(Workspace, Workspace.id == Post.workspace_id)
            .where(*posts)
            .order_by(Post.updated_at.desc())
            .limit(limit)
        )
    ]
    items.sort(key=lambda x: x["at"], reverse=True)
    ai = db.execute(
        select(AiCall.provider, AiCall.model, AiCall.error_code, func.count(AiCall.id), func.max(AiCall.created_at))
        .where(AiCall.ok.is_(False), AiCall.created_at >= since)
        .group_by(AiCall.provider, AiCall.model, AiCall.error_code)
        .order_by(func.count(AiCall.id).desc())
    ).all()
    return {
        "days": days,
        "total": _problem_count(db, since),
        "items": items[:limit],
        "ai": [{"provider": p, "model": m, "error": e, "count": n, "lastAt": at} for p, m, e, n, at in ai],
    }


# ---------- site, admins, log ----------


def site_state(db: Session) -> dict:
    s = site.all_settings(db)
    return {
        "aiEnabled": s["ai_enabled"],
        "signupsOpen": s["signups_open"],
        "publishingEnabled": s["publishing_enabled"],
        "aiLockedByServer": not get_settings().ai_enabled,  # AI_ENABLED=false in .env wins over the switch
    }


def admins(db: Session) -> list[dict]:
    pending = set(
        db.scalars(
            select(AdminToken.admin_id).where(
                AdminToken.kind == "invite", AdminToken.used_at.is_(None), AdminToken.expires_at > utcnow()
            )
        )
    )
    return [
        {
            "id": a.id,
            "name": a.name,
            "email": a.email,
            "status": "disabled" if a.disabled_at else "active" if a.password_hash else "invited",
            "linkPending": a.id in pending,
            "lastLoginAt": a.last_login_at,
            "createdAt": a.created_at,
        }
        for a in db.scalars(select(Admin).order_by(Admin.created_at))
    ]


def actions(db: Session, *, target_id: str | None = None, limit: int = 100) -> list[dict]:
    q = select(AdminAction).order_by(AdminAction.created_at.desc()).limit(limit)
    if target_id:
        q = q.where(AdminAction.target_id == target_id)
    return [
        {
            "id": a.id,
            "admin": a.admin_name,
            "action": a.action,
            "target": a.target_label,
            "details": a.details,
            "at": a.created_at,
        }
        for a in db.scalars(q)
    ]
