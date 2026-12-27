"""Smart Occasions (Phase 4d, decision P4D-OCCASIONS): the owner's timeline, campaigns and the daily check.

- The daily job (06:00 workspace time) looks for relevant occasions entering the lead window (1 to lead_days
  ahead; lead_days is 7, 10 or 14) and prepares one campaign per (workspace, occasion, year): a greeting post
  with a branded image, an offer idea and announcement post only where suitable, and suggested times. It is
  free for the owner (USD caps still apply). The owner can prepare one earlier for campaignCost credits.
- Religious and national occasions: respectful tone, at most a soft offer, and never published without the
  owner: the campaign waits for the owner's review, and its posts are created only when the owner approves it.
  Pharmacies never get aggressive promotions (catalog.offer_level).
- An occasion the owner ignored, switched off or hid does not come back that year (campaign row + prefs).
"""

import logging
from datetime import UTC, date, datetime, time, timedelta
from types import SimpleNamespace

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.ai.service import run_text
from app.automation import clock
from app.core.errors import AppError
from app.core.ids import new_id
from app.models import AutomationSettings, GeneratedImageRow, OccasionCampaignRow, OccasionPref, Post, Workspace
from app.occasions.catalog import ALL, BY_KEY, Dated, Occasion, dates_for, offer_level, relevant
from app.services import credits, images
from app.services.autopilot import tz_of
from app.services.brand import get_brand_kit, get_business
from app.services.notify import notify

log = logging.getLogger("nexa.occasions")

TASK = "occasion_campaign"
OWNER_PRICE = 3  # campaignCost in the frontend
FREE_REGENERATIONS = 3
LEAD_CHOICES = (7, 10, 14)
HORIZON_DAYS = 400
TRANSIENT = {"ai_unavailable", "image_quota", "image_unavailable", "network", "rate_limited"}


def _ws(db: Session, wid: str) -> Workspace:
    return db.get(Workspace, wid)


def _business_type(db: Session, wid: str) -> str:
    return (get_business(db, wid) or {}).get("type") or (get_brand_kit(db, wid) or {}).get("business_type") or "other"


def _settings(db: Session, wid: str) -> AutomationSettings:
    s = db.get(AutomationSettings, wid)
    if s is None:
        s = AutomationSettings(workspace_id=wid, days=[], times=[], platforms=["telegram"])
        db.add(s)
        db.flush()
    return s


def lead_days(db: Session, wid: str) -> int:
    return _settings(db, wid).occasion_lead_days or 14


def local_today(db: Session, wid: str) -> date:
    return clock.now().astimezone(tz_of(_ws(db, wid))).date()


def upcoming(db: Session, wid: str, today: date) -> list[Dated]:
    """The next occurrence of every occasion, from today on (this year and next)."""
    seen: dict[str, Dated] = {}
    for d in dates_for(db, [today.year, today.year + 1]):
        if today <= d.date <= today + timedelta(days=HORIZON_DAYS) and d.occasion.key not in seen:
            seen[d.occasion.key] = d
    return sorted(seen.values(), key=lambda x: x.date)


def _prefs(db: Session, wid: str) -> dict[str, OccasionPref]:
    return {p.occasion_key: p for p in db.scalars(select(OccasionPref).where(OccasionPref.workspace_id == wid))}


def _campaigns(db: Session, wid: str) -> dict[tuple[str, int], OccasionCampaignRow]:
    rows = db.scalars(select(OccasionCampaignRow).where(OccasionCampaignRow.workspace_id == wid)).all()
    return {(r.occasion_key, r.year): r for r in rows}


def _find(db: Session, wid: str, key: str) -> Dated:
    if key not in BY_KEY:
        raise AppError("not_found", 404)
    for d in upcoming(db, wid, local_today(db, wid)):
        if d.occasion.key == key:
            return d
    raise AppError("not_found", 404)


# ---------- the owner's timeline ----------


def views(db: Session, wid: str) -> list[dict]:
    today = local_today(db, wid)
    business = _business_type(db, wid)
    prefs, camps = _prefs(db, wid), _campaigns(db, wid)
    out = []
    for d in upcoming(db, wid, today):
        o = d.occasion
        pref = prefs.get(o.key)
        camp = camps.get((o.key, d.year))
        enabled = not (pref and d.year in (pref.off_years or []))
        ignored = bool(pref and d.year in (pref.ignored_years or [])) or (camp is not None and camp.status == "ignored")
        if camp is not None and camp.status == "scheduled":
            status = "scheduled"
        elif ignored:
            status = "ignored"
        elif not enabled:
            status = "off"
        elif camp is not None:
            status = "ready"
        else:
            status = "upcoming"
        start = datetime.combine(d.date - timedelta(days=20), time(0), tzinfo=UTC)
        end = datetime.combine(d.date + timedelta(days=2), time(0), tzinfo=UTC)
        posts = db.scalar(select(func.count()).select_from(Post).where(
            Post.workspace_id == wid, Post.occasion_id == o.key, Post.deleted_at.is_(None),
            Post.scheduled_at >= start, Post.scheduled_at < end))  # fmt: skip
        out.append({
            "id": o.key, "nameKey": f"occasions.{o.key}", "date": d.date.isoformat(), "type": o.type,
            "businessTypes": "all" if o.business_types == ALL else list(o.business_types),
            "sensitive": o.sensitive, "approximate": d.approximate, "daysLeft": (d.date - today).days,
            "relevant": relevant(o, business), "enabled": enabled, "hidden": bool(pref and pref.hidden),
            "status": status, "postCount": int(posts or 0),
        })  # fmt: skip
    return out


def settings_out(db: Session, wid: str) -> dict:
    return {"leadDays": lead_days(db, wid)}


def save_settings(db: Session, wid: str, body: dict) -> dict:
    lead = int(body.get("leadDays", 14))
    if lead not in LEAD_CHOICES:
        raise AppError("validation", 422, {"fields": {"leadDays": "invalid"}})
    _settings(db, wid).occasion_lead_days = lead
    db.commit()
    return settings_out(db, wid)


def set_pref(db: Session, wid: str, key: str, patch: dict) -> dict:
    d = _find(db, wid, key)
    pref = _prefs(db, wid).get(key)
    if pref is None:
        pref = OccasionPref(id=new_id("ocp"), workspace_id=wid, occasion_key=key, off_years=[], ignored_years=[])
        db.add(pref)
    if "hidden" in patch:
        pref.hidden = bool(patch["hidden"])
    for field, years in (("off", "off_years"), ("ignored", "ignored_years")):
        if field in patch:
            current = set(getattr(pref, years) or [])
            current = current | {d.year} if patch[field] else current - {d.year}
            setattr(pref, years, sorted(current))
    camp = _campaigns(db, wid).get((key, d.year))
    if camp is not None and "ignored" in patch and camp.status != "scheduled":
        camp.status = "ignored" if patch["ignored"] else "ready"
    db.commit()
    return {"ok": True}


# ---------- campaigns ----------


def _ctx(db: Session, wid: str, user_id: str | None):
    uid = user_id or _ws(db, wid).created_by
    return SimpleNamespace(wid=wid, user=SimpleNamespace(id=uid))


def _local_at(tz, day: date, hhmm: str) -> datetime:
    hh, mm = (int(x) for x in hhmm.split(":"))
    return datetime.combine(day, time(hh, mm), tzinfo=tz).astimezone(UTC)


def suggested_times(db: Session, wid: str, day: date) -> tuple[datetime, datetime]:
    """Greeting: the morning of the day (or the first preferred time). Announcement: 3 days before, evening.
    Both inside active hours, in the workspace time zone, and never in the past."""
    s, tz = _settings(db, wid), tz_of(_ws(db, wid))
    lo, hi = s.active_from or "09:00", s.active_to or "23:00"
    prefs = [t for t in sorted(s.times or []) if lo <= t <= hi]
    morning = prefs[0] if prefs else max(lo, "10:00")
    evening = prefs[-1] if prefs else min(hi, "19:00")
    soon = clock.now() + timedelta(hours=1)
    greeting = max(_local_at(tz, day, morning), soon)
    announce = max(_local_at(tz, day - timedelta(days=3), evening), soon)
    if announce >= greeting:
        announce = max(soon, greeting - timedelta(hours=12))
    return greeting, announce


def _generate(db: Session, wid: str, d: Dated, user_id: str | None) -> tuple[dict, str]:
    o: Occasion = d.occasion
    business = _business_type(db, wid)
    level = offer_level(o, business)
    brand = get_brand_kit(db, wid) or {}
    result = run_text(
        db, task=TASK, workspace_id=wid, user_id=user_id, charge=False,
        inputs={"occasion": {"name": o.name_ar, "name_ar": o.name_ar, "type": o.type, "date": d.date.isoformat(),
                             "sensitive": o.sensitive},
                "business_type": business, "offer_level": level, "brand": brand or None,
                "business": get_business(db, wid), "language": brand.get("language", "egyptian")},
    ).data  # fmt: skip
    if not result.greeting.strip():
        raise AppError("ai_unavailable", 503, {"lastError": "empty"})
    with_offer = level != "none" and bool(result.offer_title.strip() and result.announcement.strip())
    return {
        "includeOffer": with_offer,
        "offerLevel": level,
        "offer": {"title": result.offer_title.strip() if with_offer else "",
                  "details": result.offer_details.strip() if with_offer else ""},
        "greetingText": result.greeting.strip(),
        "announcementText": result.announcement.strip() if with_offer else "",
        "headline": images.match_spelling(result.headline.strip() or o.name_ar, result.greeting, o.name_ar),
    }, result.image_prompt  # fmt: skip


def build(db: Session, wid: str, d: Dated, *, prepared_by: str, user_id: str | None = None) -> OccasionCampaignRow:
    """Text + image + times for one occurrence. Owner-prepared campaigns cost OWNER_PRICE credits (refunded if
    anything fails); the daily job's are free. Committed only when everything worked."""
    credits.check_caps(db, wid)
    reserve_id = credits.reserve(db, wid, OWNER_PRICE, TASK) if prepared_by == "owner" else None
    try:
        data, image_prompt = _generate(db, wid, d, user_id)
        try:
            img = images.make_one(db, _ctx(db, wid, user_id), prompt=image_prompt, overlay_text=data["headline"],
                                  source="occasion")  # fmt: skip
        except AppError as e:
            # The owner asked now: keep the written campaign, the picture can be made later (free). The daily job
            # tries the whole campaign again later instead.
            if prepared_by != "owner" or e.code not in TRANSIENT:
                raise
            log.info("occasion %s for %s: no picture yet (%s)", d.occasion.key, wid, e.code)
            img = {"id": None}
        greeting_at, announce_at = suggested_times(db, wid, d.date)
        data.update(imageId=img["id"], imagePrompt=image_prompt,
                    greetingAt=greeting_at.isoformat(), announcementAt=announce_at.isoformat())  # fmt: skip
        row = db.scalar(select(OccasionCampaignRow).where(
            OccasionCampaignRow.workspace_id == wid, OccasionCampaignRow.occasion_key == d.occasion.key,
            OccasionCampaignRow.year == d.year))  # fmt: skip
        if row is None:
            row = OccasionCampaignRow(id=new_id("occ"), workspace_id=wid, occasion_key=d.occasion.key, year=d.year,
                                      occasion_date=d.date, prepared_by=prepared_by, data=data,
                                      created_at=clock.now())  # fmt: skip
            db.add(row)
        else:  # the owner asked again for an ignored one
            row.data, row.prepared_by, row.status, row.regenerations = data, prepared_by, "ready", 0
        db.commit()
        credits.commit(db, wid, reserve_id, None)
        return row
    except BaseException:
        db.rollback()
        credits.refund(db, wid, reserve_id)
        raise


def campaign_out(db: Session, wid: str, row: OccasionCampaignRow) -> dict:
    data = row.data or {}
    img = db.scalar(select(GeneratedImageRow).where(GeneratedImageRow.workspace_id == wid,
                                                     GeneratedImageRow.id == data.get("imageId")))  # fmt: skip
    brand = get_brand_kit(db, wid) or {}
    return {
        "occasionId": row.occasion_key,
        "preparedBy": row.prepared_by,
        "includeOffer": bool(data.get("includeOffer")),
        "offer": data.get("offer") or {"title": "", "details": ""},
        "greeting": {"text": data.get("greetingText", ""), "image": images.out(img, brand) if img else None,
                     "scheduledAt": data.get("greetingAt")},
        "announcement": {"text": data.get("announcementText", ""), "scheduledAt": data.get("announcementAt")},
    }  # fmt: skip


def get_campaign(db: Session, wid: str, key: str) -> dict | None:
    d = _find(db, wid, key)
    row = _campaigns(db, wid).get((key, d.year))
    if row is None or row.status == "ignored":
        return None
    return campaign_out(db, wid, row)


def prepare(db: Session, ctx, key: str) -> dict:
    d = _find(db, ctx.wid, key)
    row = _campaigns(db, ctx.wid).get((key, d.year))
    if row is not None and row.status in ("ready", "scheduled"):
        return campaign_out(db, ctx.wid, row)
    pref = _prefs(db, ctx.wid).get(key)
    if pref and d.year in (pref.ignored_years or []):  # asking for it again undoes "ignore"
        pref.ignored_years = [y for y in pref.ignored_years if y != d.year]
        db.commit()
    return campaign_out(db, ctx.wid, build(db, ctx.wid, d, prepared_by="owner", user_id=ctx.user.id))


def regenerate(db: Session, ctx, key: str, piece: str) -> dict:
    d = _find(db, ctx.wid, key)
    row = _campaigns(db, ctx.wid).get((key, d.year))
    if row is None or row.status != "ready":
        raise AppError("not_found", 404)
    if row.regenerations >= FREE_REGENERATIONS:
        raise AppError("limit", 429, {"freeRegenerations": FREE_REGENERATIONS})
    data = dict(row.data)
    if piece == "image":
        old = db.get(GeneratedImageRow, data["imageId"]) if data.get("imageId") else None
        prompt = ((old.request or {}).get("prompt") if old else data.get("imagePrompt")) or d.occasion.name_en
        img = images.make_one(db, ctx, prompt=prompt, overlay_text=data["headline"], source="occasion")  # fmt: skip
        data["imageId"] = img["id"]
    else:
        fresh, _ = _generate(db, ctx.wid, d, ctx.user.id)
        if piece == "offer":
            for k in ("includeOffer", "offer", "announcementText"):
                data[k] = fresh[k]
        else:
            data["greetingText"] = fresh["greetingText"]
    row.data, row.regenerations = data, row.regenerations + 1
    db.commit()
    c = campaign_out(db, ctx.wid, row)
    if piece == "offer":
        return {"offer": c["offer"], "announcement": c["announcement"], "includeOffer": c["includeOffer"]}
    if piece == "greeting":
        return {"greeting": c["greeting"]}
    return {"image": c["greeting"]["image"]}


def approve(db: Session, ctx, key: str, body: dict) -> list[dict]:
    """The owner reviewed every piece in the campaign builder: that is the approval (sensitive included).
    Creates the greeting post (with its image) and, with an offer, the announcement post."""
    from app.services import posts

    d = _find(db, ctx.wid, key)
    row = _campaigns(db, ctx.wid).get((key, d.year))
    if row is None:
        raise AppError("not_found", 404)
    if row.status == "scheduled":
        raise AppError("campaign_scheduled", 409)
    o = d.occasion
    greeting = body.get("greeting") or {}
    image_id = (greeting.get("image") or {}).get("id") or row.data.get("imageId")
    pieces = [{"caption": greeting.get("text", ""), "scheduledAt": greeting.get("scheduledAt"),
               "imageUrl": f"image:{image_id}" if image_id else None}]  # fmt: skip
    if body.get("includeOffer"):
        ann = body.get("announcement") or {}
        pieces.append({"caption": ann.get("text", ""), "scheduledAt": ann.get("scheduledAt")})
    made = []
    for platform in posts.target_platforms(db, ctx.wid):
        for p in pieces:
            made.append(posts.create(db, ctx.wid, ctx.user.id, {
                **p, "platform": platform, "source": "occasion", "sensitive": o.sensitive, "occasionId": o.key,
            }))  # fmt: skip
    row.status = "scheduled"
    db.commit()
    return made


# ---------- the daily job ----------


def daily_check(db: Session, wid: str, today: date) -> int:
    """Prepares campaigns for relevant occasions entering the lead window. Returns (made, transient failures).
    Safe to run twice: a campaign exists at most once per (workspace, occasion, year)."""
    lead = lead_days(db, wid)
    business = _business_type(db, wid)
    prefs, camps = _prefs(db, wid), _campaigns(db, wid)
    made = failed = 0
    for d in upcoming(db, wid, today):
        days_left = (d.date - today).days
        if not 1 <= days_left <= lead:
            continue
        o, pref = d.occasion, prefs.get(d.occasion.key)
        if not relevant(o, business) or (o.key, d.year) in camps:
            continue
        if pref and (pref.hidden or d.year in (pref.off_years or []) or d.year in (pref.ignored_years or [])):
            continue
        try:
            build(db, wid, d, prepared_by="auto")
        except IntegrityError:
            db.rollback()  # another run made it first
            continue
        except AppError as e:
            log.info("occasion %s for %s not prepared: %s", o.key, wid, e.code)
            if e.code in TRANSIENT:
                failed += 1  # the job tries again later today; the rest is picked up tomorrow
            continue
        made += 1
        sensitive = "\nده بوست مناسبة دينية أو وطنية، ومش هيتنشر غير بموافقتك." if o.sensitive else ""
        notify(db, wid, "occasion", {"occasion": f"occasions.{o.key}", "days": days_left}, "/app/occasions",
               dedupe_key=f"occasion:{wid}:{o.key}:{d.year}",
               telegram_text=f"🎉 حملة {o.name_ar} جاهزة للمراجعة (فاضل {days_left} يوم).{sensitive}\n"
                             "افتح MINTA > المناسبات علشان تراجعها وتوافق عليها.")  # fmt: skip
    return made, failed
