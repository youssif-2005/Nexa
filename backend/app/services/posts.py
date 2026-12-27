"""Posts API (Phase 4a): the Scheduler queue on real data. Status changes go through app.automation.state."""

from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.automation import clock, jobs, state
from app.core.errors import AppError
from app.core.ids import new_id
from app.db.scoped import get_scoped, scoped
from app.models import AutomationSettings, Post, PostEvent, Workspace
from app.telegram.service import check_caption

# Server status -> what the current UI shows (AUTOMATION.md section 3, "Mapping to the current UI").
UI_STATUS = {"pending_approval": "pending", "approved": "scheduled", "publishing": "scheduled"}
FROM_UI = {"pending": "pending_approval", "draft": "draft", "scheduled": "scheduled"}
QUEUE = {"draft", "pending_approval", "scheduled", "approved"}
LOCKED = {"publishing", "published"}


def _iso(d: datetime) -> str:
    return (d if d.tzinfo else d.replace(tzinfo=UTC)).isoformat()


def out(p: Post) -> dict:
    o = {
        "id": p.id,
        "caption": p.caption,
        "platform": p.platform,
        "scheduledAt": _iso(p.scheduled_at),
        "status": UI_STATUS.get(p.status, p.status),
        "source": p.source,
        "sensitive": p.sensitive,
        "version": p.version,
    }
    if p.image_ref:
        o["imageUrl"] = p.image_ref
    if p.occasion_id:
        o["occasionId"] = p.occasion_id
    if p.fail_reason and p.status in {"failed", "missed"}:
        o["failReason"] = p.fail_reason
    if p.published_at:
        o["publishedAt"] = _iso(p.published_at)
    return o


def _get(db: Session, wid: str, pid: str) -> Post:
    p = get_scoped(db, Post, wid, pid)
    if p.deleted_at:
        raise AppError("not_found", 404)
    return p


def _parse_time(value: str) -> datetime:
    try:
        d = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError as e:
        raise AppError("validation", 422, {"fields": {"scheduledAt": "invalid"}}) from e
    if d.tzinfo is None:
        raise AppError("validation", 422, {"fields": {"scheduledAt": "invalid"}})
    return d.astimezone(UTC)


def _future(d: datetime) -> datetime:
    if d < clock.now() - timedelta(minutes=1):
        raise AppError("validation", 422, {"fields": {"scheduledAt": "past"}})
    return d


def _check_image(image: str | None) -> str | None:
    if not image:
        return None
    if image.startswith("image:") or image.startswith("https://"):
        return image[:300]
    raise AppError("validation", 422, {"fields": {"imageUrl": "invalid"}})


PUBLISHABLE = ("telegram", "facebook")


def target_platforms(db: Session, wid: str) -> list[str]:
    """Where Autopilot and occasion campaigns publish: the platforms ticked in the Autopilot settings that MINTA
    can publish to (Telegram, Facebook Page), Telegram when none is ticked."""
    s = db.get(AutomationSettings, wid)
    chosen = [p for p in PUBLISHABLE if s is not None and p in (s.platforms or [])]
    return chosen or ["telegram"]


def list_posts(db: Session, wid: str) -> list[dict]:
    q = scoped(Post, wid).where(Post.deleted_at.is_(None), Post.status != "rejected")
    return [out(p) for p in db.scalars(q.order_by(Post.scheduled_at))]


def create(db: Session, wid: str, uid: str, body: dict) -> dict:
    caption = (body.get("caption") or "").strip()
    if not caption:
        raise AppError("validation", 422, {"fields": {"caption": "required"}})
    status = "draft" if body.get("draft") else "scheduled"
    at = _parse_time(body["scheduledAt"])
    if status == "scheduled":
        _future(at)
    image = _check_image(body.get("imageUrl"))
    if (body.get("platform") or "telegram") == "telegram":
        check_caption(caption, bool(image))
    p = Post(id=new_id("pst"), workspace_id=wid, caption=caption, image_ref=image,
             platform=body.get("platform") or "telegram", scheduled_at=at, source=body.get("source") or "manual",
             sensitive=bool(body.get("sensitive")), occasion_id=body.get("occasionId"), created_by=uid,
             created_at=clock.now())  # fmt: skip
    # The owner wrote or reviewed this content: owner-made posts go straight to the queue (actor user).
    state.create(db, p, status, "user", uid)
    db.commit()
    return out(p)


def update(db: Session, wid: str, uid: str, pid: str, body: dict) -> dict:
    p = _get(db, wid, pid)
    if p.status in LOCKED:
        raise AppError("conflict", 409, {"reason": "already_published"})
    changed = False
    if body.get("caption") is not None:
        caption = body["caption"].strip()
        if not caption:
            raise AppError("validation", 422, {"fields": {"caption": "required"}})
        changed |= caption != p.caption
        p.caption = caption
    if "imageUrl" in body:
        image = _check_image(body.get("imageUrl"))
        changed |= image != p.image_ref
        p.image_ref = image
    if body.get("platform"):
        changed |= body["platform"] != p.platform
        p.platform = body["platform"]
    if changed and p.platform == "telegram":
        check_caption(p.caption, bool(p.image_ref))
    if body.get("scheduledAt"):
        at = _parse_time(body["scheduledAt"])
        if at != p.scheduled_at:
            p.scheduled_at = _future(at)
            changed = True
    target = FROM_UI.get(body.get("status") or "")
    if p.status in {"missed", "failed"} and target is None:
        target = "scheduled"  # a missed or failed post moved to a new time goes back into the queue
    if target == "scheduled" and p.status != "scheduled":
        _future(p.scheduled_at)  # checked before anything changes
    if changed:
        state.bump(db, p, "user", uid)
    if target and target != p.status and not (target == "scheduled" and p.status == "approved"):
        if p.status == "pending_approval" and target == "scheduled":
            state.move(db, p, "approved", "user", uid)  # the owner scheduling a waiting post approves it
        if not state.move(db, p, target, "user", uid):
            raise AppError("conflict", 409, {"reason": "changed"})
    db.commit()
    return out(p)


def approve(db: Session, wid: str, uid: str, pid: str) -> dict:
    p = _get(db, wid, pid)
    if p.status != "pending_approval":
        raise AppError("conflict", 409, {"reason": "not_pending"})
    state.move(db, p, "approved", "user", uid)
    state.move(db, p, "scheduled", "user", uid)
    db.commit()
    return out(p)


def approve_many(db: Session, wid: str, uid: str, ids: list[str]) -> list[dict]:
    done = []
    for pid in ids[:100]:
        p = db.scalar(scoped(Post, wid).where(Post.id == pid, Post.deleted_at.is_(None)))
        if p and p.status == "pending_approval":
            state.move(db, p, "approved", "user", uid)
            state.move(db, p, "scheduled", "user", uid)
            done.append(out(p))
    db.commit()
    return done


def reject(db: Session, wid: str, uid: str, pid: str) -> dict:
    """Waiting posts are rejected; any other queue post is removed (soft). Both can be undone."""
    p = _get(db, wid, pid)
    if p.status in LOCKED:
        raise AppError("conflict", 409, {"reason": "already_published"})
    if p.status == "pending_approval":
        state.move(db, p, "rejected", "user", uid)
    else:
        jobs.cancel_for_post(db, p)
        p.deleted_at = clock.now()
        db.add(PostEvent(id=new_id("pev"), workspace_id=wid, post_id=p.id, from_status=p.status, to_status=p.status,
                         actor_type="user", actor_id=uid, reason="removed", version=p.version,
                         created_at=clock.now()))  # fmt: skip
    db.commit()
    return {"ok": True}


def restore(db: Session, wid: str, uid: str, pid: str) -> dict:
    p = get_scoped(db, Post, wid, pid)
    if p.deleted_at:
        p.deleted_at = None
        state.bump(db, p, "user", uid, reason="restored")  # new version, so its job is queued again
    elif p.status == "rejected":
        state.move(db, p, "pending_approval", "user", uid, reason="restored")
    db.commit()
    return out(p)


def _settings(db: Session, wid: str) -> AutomationSettings:
    s = db.get(AutomationSettings, wid)
    if s is None:
        s = AutomationSettings(workspace_id=wid, days=[], times=[], platforms=["telegram"])
        db.add(s)
        db.flush()
    return s


def next_slot(db: Session, wid: str) -> datetime:
    """The next preferred day and time (workspace timezone) at least 30 minutes from now."""
    s = _settings(db, wid)
    tz = ZoneInfo(db.get(Workspace, wid).timezone or "Africa/Cairo")
    days = set(s.days or range(7))
    times = sorted(s.times or ["19:00"])
    start = clock.now() + timedelta(minutes=30)
    local = start.astimezone(tz)
    for offset in range(15):
        d = (local + timedelta(days=offset)).date()
        if (d.weekday() + 1) % 7 not in days:  # 0 = Sunday
            continue
        for t in times:
            hh, mm = (int(x) for x in t.split(":"))
            at = datetime(d.year, d.month, d.day, hh, mm, tzinfo=tz).astimezone(UTC)
            if at >= start:
                return at
    return start


def reschedule(db: Session, wid: str, uid: str, pid: str) -> dict:
    p = _get(db, wid, pid)
    if p.status not in {"missed", "failed"}:
        raise AppError("conflict", 409, {"reason": "not_missed"})
    p.scheduled_at = next_slot(db, wid)
    state.bump(db, p, "user", uid, reason="rescheduled")
    state.move(db, p, "scheduled", "user", uid)  # the owner's action is the approval
    db.commit()
    return {"scheduledAt": _iso(p.scheduled_at), "post": out(p)}


def retry(db: Session, wid: str, uid: str, pid: str) -> dict:
    p = _get(db, wid, pid)
    if p.status != "failed":
        raise AppError("conflict", 409, {"reason": "not_failed"})
    if db.get(Workspace, wid).automation_paused:
        raise AppError("paused", 409)
    p.scheduled_at = clock.now()
    state.bump(db, p, "user", uid, reason="retry")
    state.move(db, p, "scheduled", "user", uid)
    db.commit()
    return out(p)


def move_in_queue(db: Session, wid: str, uid: str, pid: str, direction: int) -> dict:
    """Swap times with the neighbour in the queue (earlier or later)."""
    queue = list(db.scalars(scoped(Post, wid).where(Post.deleted_at.is_(None), Post.status.in_(QUEUE))
                            .order_by(Post.scheduled_at, Post.id)))  # fmt: skip
    i = next((k for k, x in enumerate(queue) if x.id == pid), None)
    if i is None:
        raise AppError("not_found", 404)
    j = i + (1 if direction > 0 else -1)
    if 0 <= j < len(queue):
        a, b = queue[i], queue[j]
        a.scheduled_at, b.scheduled_at = b.scheduled_at, a.scheduled_at
        state.bump(db, a, "user", uid, reason="moved")
        state.bump(db, b, "user", uid, reason="moved")
    db.commit()
    return {"ok": True}


def events(db: Session, wid: str, pid: str) -> list[dict]:
    _get(db, wid, pid)
    q = scoped(PostEvent, wid).where(PostEvent.post_id == pid).order_by(PostEvent.created_at, PostEvent.id)
    return [{"from": e.from_status, "to": e.to_status, "actor": e.actor_type, "reason": e.reason, "version": e.version,
             "at": _iso(e.created_at)} for e in db.scalars(q)]  # fmt: skip


# ---------- Automation settings (kill switch now; modes in Phase 4d) ----------


def settings_out(db: Session, wid: str) -> dict:
    s = _settings(db, wid)
    return {"mode": s.mode, "paused": bool(db.get(Workspace, wid).automation_paused), "configured": s.configured,
            "postsPerWeek": s.posts_per_week, "days": s.days or [], "times": s.times or [],
            "platforms": s.platforms or ["telegram"], "activeFrom": s.active_from or "09:00",
            "activeTo": s.active_to or "23:00",
            "autoConfirmedAt": s.auto_confirmed_at.isoformat() if s.auto_confirmed_at else None}  # fmt: skip


def save_settings(db: Session, wid: str, body: dict) -> dict:
    s = _settings(db, wid)
    mode = body.get("mode", s.mode)
    if mode not in {"manual", "approval", "auto"}:
        raise AppError("validation", 422, {"fields": {"mode": "invalid"}})
    if mode == "auto" and s.mode != "auto":
        # Fully automatic publishes without asking: only with the owner's explicit confirmation, kept with its time.
        if body.get("autoConfirmed") is not True:
            raise AppError("auto_confirm_required", 422)
        s.auto_confirmed_at = clock.now()
    elif mode != "auto":
        s.auto_confirmed_at = None  # leaving auto: a later switch back needs a new confirmation
    s.mode = mode
    for key, col in (("activeFrom", "active_from"), ("activeTo", "active_to")):
        if key in body:
            if not _hhmm(body[key]):
                raise AppError("validation", 422, {"fields": {key: "invalid"}})
            setattr(s, col, body[key])
    if (s.active_from or "09:00") >= (s.active_to or "23:00"):
        raise AppError("validation", 422, {"fields": {"activeTo": "before_start"}})
    s.configured = bool(body.get("configured", s.configured))
    s.posts_per_week = max(1, min(14, int(body.get("postsPerWeek", s.posts_per_week))))
    s.days = sorted({int(d) for d in body.get("days", s.days) if 0 <= int(d) <= 6})
    s.times = sorted({t for t in body.get("times", s.times) if _hhmm(t)})
    s.platforms = [p for p in body.get("platforms", s.platforms) if p in PUBLISHABLE]
    if "paused" in body:
        db.get(Workspace, wid).automation_paused = bool(body["paused"])
    db.commit()
    return settings_out(db, wid)


def _hhmm(t) -> bool:
    try:
        hh, mm = str(t).split(":")
        return 0 <= int(hh) <= 23 and 0 <= int(mm) <= 59 and len(mm) == 2
    except ValueError:
        return False


def counts(db: Session, wid: str) -> dict:
    """Dashboard numbers from the real queue."""
    rows = db.execute(
        select(Post.status).where(Post.workspace_id == wid, Post.deleted_at.is_(None))
    ).scalars().all()  # fmt: skip
    return {"scheduledPosts": sum(1 for s in rows if s in {"scheduled", "approved", "publishing"}),
            "pendingApprovals": sum(1 for s in rows if s == "pending_approval")}  # fmt: skip
