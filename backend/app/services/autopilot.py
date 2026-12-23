"""Autopilot weekly planner (Phase 4d, decision P4D-AUTOPILOT).

- Plans the slots of one ISO week from the settings: preferred days (0 = Sunday) and times, posts per week,
  active hours, all in the workspace time zone (zoneinfo, so DST is handled; never a fixed UTC offset).
- One model call writes every post of the plan (task autopilot_post), with the recent posts' topics so the
  plan does not repeat itself. Credits: 1 per post, all reserved before the call and refunded if anything
  fails, so a run is all or nothing (no half plans). The USD caps are checked first.
- Status by mode: manual -> draft, approval -> pending_approval, auto (with a stored confirmation) ->
  scheduled. Sensitive posts (a religious or national occasion that day) are always pending_approval.
- Never twice for the same week: autopilot_runs is unique on (workspace, ISO week). A stopped run (no credits,
  caps, AI down) can be retried with the "Generate plan" button; the weekly job does not retry it.
- The kill switch (paused) stops planning, and the owner is told why when a run stops.
"""

import logging
from datetime import UTC, date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.ai import config as aicfg
from app.ai.service import run_text
from app.automation import clock, state
from app.core.errors import AppError
from app.core.ids import new_id
from app.models import AutomationSettings, AutopilotRun, Post, Workspace
from app.occasions.catalog import dates_for, relevant
from app.services import credits
from app.services.brand import get_brand_kit, get_business
from app.services.notify import notify
from app.services.posts import target_platforms

log = logging.getLogger("nexa.autopilot")

TASK = "autopilot_post"
DEFAULT_TIMES = ["10:00", "13:00", "19:00"]
RECENT = 20
DAY_NAMES = ["الاتنين", "التلات", "الأربع", "الخميس", "الجمعة", "السبت", "الحد"]  # Monday first (date.weekday)


def tz_of(ws: Workspace) -> ZoneInfo:
    try:
        return ZoneInfo(ws.timezone or "Africa/Cairo")
    except Exception:  # noqa: BLE001
        return ZoneInfo("Africa/Cairo")


def iso_week(d: date) -> str:
    y, w, _ = d.isocalendar()
    return f"{y}-W{w:02d}"


def week_monday(week: str) -> date:
    y, w = week.split("-W")
    return date.fromisocalendar(int(y), int(w), 1)


def next_week(local_today: date) -> str:
    return iso_week(local_today + timedelta(days=7))


def _hm(value: str) -> time:
    hh, mm = (int(x) for x in value.split(":"))
    return time(hh, mm)


def slots(settings: AutomationSettings, tz: ZoneInfo, week: str, now: datetime) -> list[datetime]:
    """The UTC times of the week's posts: preferred days x times inside active hours, spread evenly over the
    week, posts_per_week of them, none in the past."""
    days = set(settings.days or range(7))  # 0 = Sunday, like the frontend
    lo, hi = _hm(settings.active_from or "09:00"), _hm(settings.active_to or "23:00")
    times = [t for t in sorted(settings.times or DEFAULT_TIMES) if lo <= _hm(t) <= hi] or [
        t for t in DEFAULT_TIMES if lo <= _hm(t) <= hi
    ]
    monday = week_monday(week)
    candidates: list[datetime] = []
    for i in range(7):
        d = monday + timedelta(days=i)
        if (d.weekday() + 1) % 7 not in days:
            continue
        for t in times:
            local = datetime.combine(d, _hm(t), tzinfo=tz)
            at = local.astimezone(UTC)
            if at.astimezone(tz).time() != _hm(t):
                continue  # the clock skips this time on a DST change day
            if at > now + timedelta(minutes=30):
                candidates.append(at)
    n = min(max(1, settings.posts_per_week or 3), len(candidates))
    if n == 0:
        return []
    if n == len(candidates):
        return candidates
    # Spread evenly: pick indexes at equal steps through the candidates.
    step = len(candidates) / n
    return [candidates[int(i * step)] for i in range(n)]


def _status_for(settings: AutomationSettings, sensitive: bool) -> str:
    if sensitive:
        return "pending_approval"
    if settings.mode == "manual":
        return "draft"
    if settings.mode == "auto" and settings.auto_confirmed_at is not None:
        return "scheduled"
    return "pending_approval"


def _recent(db: Session, wid: str) -> list[str]:
    rows = db.scalars(
        select(Post).where(Post.workspace_id == wid, Post.deleted_at.is_(None))
        .order_by(Post.created_at.desc()).limit(RECENT)
    ).all()  # fmt: skip
    return [" ".join(p.caption.split())[:120] for p in rows]


def _occasions_by_day(db: Session, ws: Workspace, days: list[date]) -> dict[date, object]:
    business = (get_business(db, ws.id) or {}).get("type") or (get_brand_kit(db, ws.id) or {}).get("business_type")
    found = {}
    for d in dates_for(db, sorted({x.year for x in days})):
        if d.date in days and relevant(d.occasion, business):
            found[d.date] = d.occasion
    return found


def _stop(db: Session, run: AutopilotRun, reason: str, week: str) -> None:
    run.status, run.reason = "stopped", reason
    db.commit()
    msg = {
        "no_credits": "⏸️ خطة الأسبوع الجاي ماتعملتش: الكريديت مش كفاية. "
        "زوّد الباقة أو استنى التجديد، وبعدين دوس \"اعمل خطة\".",
        "spend_cap": "⏸️ خطة الأسبوع الجاي ماتعملتش: وصلنا لحد الصرف الشهري.",
        "paused": "⏸️ خطة الأسبوع الجاي ماتعملتش لأن النشر التلقائي واقف.",
    }.get(reason, "⏸️ خطة الأسبوع الجاي ماتعملتش بسبب مشكلة مؤقتة. جرّب \"اعمل خطة\" بعد شوية.")  # fmt: skip
    notify(db, run.workspace_id, "autopilot_stopped", {"reason": reason}, "/app/scheduler",
           dedupe_key=f"autopilot_stopped:{run.workspace_id}:{week}", telegram_text=msg)  # fmt: skip


def plan_week(db: Session, wid: str, week: str, *, trigger: str = "weekly", user_id: str | None = None) -> list[Post]:
    """Plans one ISO week. Raises AppError for the owner's button; the weekly job records a stopped run."""
    ws = db.get(Workspace, wid)
    settings = db.get(AutomationSettings, wid)
    if settings is None or not settings.configured:
        raise AppError("autopilot_not_configured", 409)
    run = db.scalar(select(AutopilotRun).where(AutopilotRun.workspace_id == wid, AutopilotRun.iso_week == week))
    if run is not None and run.status == "done":
        raise AppError("already_planned", 409, {"week": week})
    if run is None:
        run = AutopilotRun(id=new_id("apr"), workspace_id=wid, iso_week=week, status="running", trigger=trigger,
                           created_at=clock.now())  # fmt: skip
        try:
            with db.begin_nested():
                db.add(run)
        except IntegrityError:  # another worker took this week first
            raise AppError("already_planned", 409, {"week": week}) from None
        db.commit()
    else:
        run.status, run.reason, run.trigger = "running", None, trigger
        db.commit()

    if ws.automation_paused:
        _stop(db, run, "paused", week)
        raise AppError("paused", 409)

    tz = tz_of(ws)
    times = slots(settings, tz, week, clock.now())
    if not times:
        run.status, run.reason = "done", "no_slots"
        db.commit()
        return []
    local_days = [t.astimezone(tz).date() for t in times]
    occ = _occasions_by_day(db, ws, local_days)

    price = aicfg.task_spec(TASK).credits * len(times)
    try:
        credits.check_caps(db, wid)
        reserve_id = credits.reserve(db, wid, price, TASK)
    except AppError as e:
        _stop(db, run, e.code if e.code in ("no_credits", "spend_cap") else "error", week)
        raise
    try:
        slot_info = [
            {"day": DAY_NAMES[t.astimezone(tz).weekday()], "time": t.astimezone(tz).strftime("%H:%M"),
             "occasion": occ[d].name_ar if d in occ else None}
            for t, d in zip(times, local_days, strict=True)
        ]  # fmt: skip
        brand = get_brand_kit(db, wid) or {}
        result = run_text(
            db, task=TASK, workspace_id=wid, user_id=user_id, charge=False,
            inputs={"slots": slot_info, "recent": _recent(db, wid), "platform": " + ".join(target_platforms(db, wid)),
                    "brand": brand or None, "business": get_business(db, wid),
                    "language": brand.get("language", "egyptian")},
        )  # fmt: skip
        texts = [p.text.strip() for p in result.data.posts if p.text.strip()]
        topics = [p.topic.strip().lower() for p in result.data.posts]
        if len(texts) != len(times) or len(set(texts)) != len(texts) or len(set(topics)) != len(topics):
            raise AppError("ai_unavailable", 503, {"lastError": "plan_incomplete"})
        made: list[Post] = []
        targets = target_platforms(db, wid)  # the same post goes to every chosen platform (charged once)
        for at, d, text in zip(times, local_days, texts, strict=True):
            sensitive = d in occ and occ[d].sensitive
            for platform in targets:
                p = Post(id=new_id("pst"), workspace_id=wid, caption=text[:4000], platform=platform, scheduled_at=at,
                         source="autopilot", sensitive=sensitive, occasion_id=occ[d].key if d in occ else None,
                         created_by=user_id, created_at=clock.now())  # fmt: skip
                state.create(db, p, _status_for(settings, sensitive), "autopilot", reason=f"plan:{week}")
                made.append(p)
        run.status, run.posts = "done", len(made)
        db.commit()  # the whole plan at once
        credits.commit(db, wid, reserve_id, None)
    except BaseException as e:
        db.rollback()
        credits.refund(db, wid, reserve_id)
        code = e.code if isinstance(e, AppError) else "error"
        _stop(db, db.merge(run), code if code in ("no_credits", "spend_cap") else "error", week)
        raise
    waiting = sum(1 for p in made if p.status == "pending_approval")
    if waiting:
        notify(db, wid, "approval", {"count": waiting}, "/app/scheduler?tab=approvals",
               dedupe_key=f"autopilot_plan:{wid}:{week}")  # fmt: skip
    log.info("autopilot planned %d posts for %s (%s)", len(made), wid, week)
    return made


def weekly_due(db: Session, ws: Workspace, now: datetime) -> str | None:
    """The week the weekly job should plan now, or None. From Thursday 06:00 (local) it plans next week."""
    settings = db.get(AutomationSettings, ws.id)
    if settings is None or not settings.configured or ws.automation_paused:
        return None
    local = now.astimezone(tz_of(ws))
    if local.weekday() < 3 or local.hour < 6:  # Monday 0 .. Thursday 3
        return None
    week = next_week(local.date())
    if db.scalar(select(AutopilotRun.id).where(AutopilotRun.workspace_id == ws.id, AutopilotRun.iso_week == week)):
        return None
    return week
