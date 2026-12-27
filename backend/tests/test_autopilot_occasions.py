"""Phase 4d: Autopilot weekly plans and Smart Occasions, driven by the injectable clock."""

from datetime import UTC, date, datetime, timedelta
from zoneinfo import ZoneInfo

import pytest
from sqlalchemy import func, select

from app.automation import clock, state
from app.models import (
    AutopilotRun,
    CreditAccount,
    Job,
    Notification,
    OccasionCampaignRow,
    OccasionOverride,
    Post,
    PostEvent,
    Workspace,
)
from app.occasions.catalog import BY_KEY, dates_for, hijri_in_year, offer_level, orthodox_easter
from tests.conftest import BRAND, BUSINESS, signup
from tests.test_telegram import db as db  # noqa: F401  (fixture)

CAIRO = ZoneInfo("Africa/Cairo")


class Clock:
    def __init__(self, t: datetime):
        self.t = t

    def __call__(self):
        return self.t

    def set(self, *args, hour=10):
        self.t = datetime(*args, hour, 0, tzinfo=CAIRO).astimezone(UTC)


@pytest.fixture()
def now():
    c = Clock(datetime(2026, 12, 21, 8, 0, tzinfo=UTC))
    clock.set_clock(c)
    yield c
    clock.set_clock(None)


def setup_owner(client, business=None, **autopilot):
    signup(client)
    client.put("/api/v1/brand-kit", json=BRAND)
    client.put("/api/v1/business-profile", json={**BUSINESS, **(business or {})})
    body = {"configured": True, "days": [0, 1, 2, 3, 4, 5, 6], "times": ["10:00", "19:00"], "postsPerWeek": 3,
            **autopilot}  # fmt: skip
    r = client.put("/api/v1/automation", json=body)
    assert r.status_code == 200, r.text
    return r.json()


def wid(db):
    return db.scalar(select(Workspace.id))


def balance(db):
    db.expire_all()
    return db.scalar(select(CreditAccount.balance))


def posts(db):
    db.expire_all()
    return db.scalars(select(Post).where(Post.deleted_at.is_(None)).order_by(Post.scheduled_at)).all()


# ---------- dates ----------


def test_orthodox_easter_and_sham_ennessim():
    assert orthodox_easter(2026) == date(2026, 4, 12)
    assert orthodox_easter(2027) == date(2027, 5, 2)
    sham = {d.year: d.date for d in dates_for(None, [2026, 2027]) if d.occasion.key == "shamNessim"}
    assert sham == {2026: date(2026, 4, 13), 2027: date(2027, 5, 3)}


def test_hijri_dates_and_edge_years():
    assert hijri_in_year(2027, 9, 1) == [date(2027, 2, 8)]  # Ramadan 1448
    assert hijri_in_year(2026, 10, 1) == [date(2026, 3, 20)]  # Eid al-Fitr 1447
    # The Hijri year is ~11 days shorter: 2030 holds two Ramadans (1451 and 1452).
    assert hijri_in_year(2030, 9, 1) == [date(2030, 1, 5), date(2030, 12, 26)]
    twice = [d for d in dates_for(None, [2030]) if d.occasion.key == "ramadan"]
    assert [d.year for d in twice] == [2030, 20301] and all(d.approximate for d in twice)
    assert all(len(hijri_in_year(y, 12, 10)) >= 1 for y in range(2026, 2060) if y not in (2030, 2063))


def test_override_replaces_an_approximate_date(db, app_env):
    from app.db.session import get_db

    gen = get_db()
    s = next(gen)
    s.add(OccasionOverride(occasion_key="eidFitr", year=2027, on_date=date(2027, 3, 10), note="dar al-ifta"))
    s.commit()
    eid = [d for d in dates_for(s, [2027]) if d.occasion.key == "eidFitr"]
    gen.close()
    assert len(eid) == 1 and eid[0].date == date(2027, 3, 10) and not eid[0].approximate


def test_offer_rules_by_business_type():
    assert offer_level(BY_KEY["mothersDay"], "cafe") == "normal"
    assert offer_level(BY_KEY["mothersDay"], "pharmacy") == "soft"
    assert offer_level(BY_KEY["ramadan"], "cafe") == "soft"
    assert offer_level(BY_KEY["ramadan"], "pharmacy") == "none"
    assert offer_level(BY_KEY["oct6"], "cafe") == "none"
    assert all(BY_KEY[k].sensitive for k in ("ramadan", "eidAdha", "copticChristmas", "jan25", "oct6", "shamNessim"))
    assert not BY_KEY["mothersDay"].sensitive


# ---------- occasions: daily job ----------


def test_year_rollover_prepares_january_campaigns(client, db, now):
    setup_owner(client)
    now.set(2026, 12, 28, hour=6)
    start = balance(db)
    from app.services.occasions import daily_check

    assert daily_check(db, wid(db), date(2026, 12, 28)) == (2, 0)  # New Year (4 days) and Coptic Christmas (10 days)
    rows = {r.occasion_key: r for r in db.scalars(select(OccasionCampaignRow))}
    assert set(rows) == {"newYear", "copticChristmas"} and rows["newYear"].year == 2027
    c = client.get("/api/v1/occasions/copticChristmas/campaign").json()
    assert c["greeting"]["text"] and c["greeting"]["image"]["url"]
    assert not c["includeOffer"] and c["announcement"]["text"] == ""  # religious: no offer
    greet = datetime.fromisoformat(c["greeting"]["scheduledAt"]).astimezone(CAIRO)
    assert greet.date() == date(2027, 1, 7) and greet.strftime("%H:%M") == "10:00"
    views = {v["id"]: v for v in client.get("/api/v1/occasions").json()}
    assert views["newYear"]["date"] == "2027-01-01" and views["newYear"]["daysLeft"] == 4
    assert views["newYear"]["status"] == "ready" and views["ramadan"]["approximate"]
    assert balance(db) == start  # the daily job is free for the owner


def test_daily_job_twice_makes_one_campaign_and_one_notification(client, db, now):
    setup_owner(client)
    now.set(2026, 12, 28, hour=7)
    from app.automation.scheduler import tick
    from app.automation.worker import run_once

    assert tick(db, force=True) == 1
    assert tick(db, force=True) == 0  # same local day: already queued
    run_once(db)
    from app.services.occasions import daily_check

    assert daily_check(db, wid(db), date(2026, 12, 28)) == (0, 0)
    assert db.scalar(select(func.count()).select_from(OccasionCampaignRow)) == 2
    kinds = [n.kind for n in db.scalars(select(Notification))]
    assert kinds.count("occasion") == 2
    assert {n["kind"] for n in client.get("/api/v1/notifications").json()} == {"occasion"}


def test_daily_job_waits_for_six_local(client, db, now):
    setup_owner(client)
    now.set(2026, 12, 28, hour=5)
    from app.automation.scheduler import tick

    assert tick(db, force=True) == 0
    assert db.scalar(select(func.count()).select_from(Job).where(Job.type == "daily_occasions_check")) == 0


def test_no_campaign_before_there_is_a_brand_kit(client, db, now):
    signup(client)  # still in onboarding: nothing to write or draw with yet
    now.set(2026, 12, 28, hour=7)
    from app.automation.scheduler import tick

    assert tick(db, force=True) == 0
    client.put("/api/v1/brand-kit", json=BRAND)
    assert tick(db, force=True) == 1  # the same day, as soon as the brand is ready


def test_ignored_occasion_does_not_come_back(client, db, now):
    setup_owner(client)
    now.set(2026, 12, 28)
    from app.services.occasions import daily_check

    daily_check(db, wid(db), date(2026, 12, 28))
    assert client.put("/api/v1/occasions/newYear/pref", json={"ignored": True}).status_code == 200
    assert client.get("/api/v1/occasions/newYear/campaign").json() is None
    now.set(2026, 12, 29)
    assert daily_check(db, wid(db), date(2026, 12, 29)) == (0, 0)
    views = {v["id"]: v for v in client.get("/api/v1/occasions").json()}
    assert views["newYear"]["status"] == "ignored"
    # switched off (not ignored) before its window: never prepared either
    client.put("/api/v1/occasions/jan25/pref", json={"off": True})
    now.set(2027, 1, 15)
    assert daily_check(db, wid(db), date(2027, 1, 15)) == (0, 0)
    assert {r.occasion_key for r in db.scalars(select(OccasionCampaignRow))} == {"newYear", "copticChristmas"}


def test_irrelevant_and_hidden_occasions_are_skipped(client, db, now):
    setup_owner(client, business={"type": "pharmacy"})
    now.set(2027, 9, 20)
    from app.services.occasions import daily_check

    daily_check(db, wid(db), date(2027, 9, 20))
    keys = {r.occasion_key for r in db.scalars(select(OccasionCampaignRow))}
    assert "pharmacistDay" in keys and "coffeeDay" not in keys  # coffee day is for cafes


def test_owner_approves_a_sensitive_campaign(client, db, now):
    setup_owner(client)
    now.set(2026, 12, 28)
    from app.services.occasions import daily_check

    daily_check(db, wid(db), date(2026, 12, 28))
    c = client.get("/api/v1/occasions/copticChristmas/campaign").json()
    r = client.post("/api/v1/occasions/copticChristmas/approve", json=c)
    assert r.status_code == 201, r.text
    [p] = posts(db)
    assert p.sensitive and p.status == "scheduled" and p.occasion_id == "copticChristmas"
    ev = db.scalars(select(PostEvent).where(PostEvent.post_id == p.id)).all()
    assert [e.actor_type for e in ev] == ["user"]  # the owner's review in the builder is the approval
    assert client.post("/api/v1/occasions/copticChristmas/approve", json=c).status_code == 409


def test_prepare_early_costs_credits_and_refunds_on_failure(client, db, now, monkeypatch):
    setup_owner(client)
    now.set(2027, 2, 1)
    start = balance(db)
    r = client.post("/api/v1/occasions/mothersDay/prepare")
    assert r.status_code == 200 and r.json()["includeOffer"] and r.json()["offer"]["title"]
    assert balance(db) == start - 3
    from app.images.providers import FakeImageProvider

    monkeypatch.setattr(FakeImageProvider, "generate", lambda *a: (_ for _ in ()).throw(RuntimeError("down")))
    with pytest.raises(RuntimeError):
        client.post("/api/v1/occasions/womensDay/prepare")
    assert balance(db) == start - 3


def test_campaign_text_is_kept_when_the_picture_must_wait(client, db, now, monkeypatch):
    setup_owner(client)
    now.set(2027, 2, 1)
    from app.core.errors import AppError
    from app.images.providers import FakeImageProvider

    real = FakeImageProvider.generate
    monkeypatch.setattr(
        FakeImageProvider, "generate", lambda *a, **k: (_ for _ in ()).throw(AppError("image_quota", 429))
    )
    c = client.post("/api/v1/occasions/mothersDay/prepare").json()
    assert c["greeting"]["text"] and c["greeting"]["image"] is None
    monkeypatch.setattr(FakeImageProvider, "generate", real)
    r = client.post("/api/v1/occasions/mothersDay/regenerate", json={"piece": "image"})
    assert r.status_code == 200, r.text
    assert client.get("/api/v1/occasions/mothersDay/campaign").json()["greeting"]["image"]["url"]


# ---------- Autopilot ----------


def test_plan_respects_timezone_and_dst(client, db, now):
    setup_owner(client, postsPerWeek=7, times=["19:00"])
    now.set(2027, 4, 22)  # Thursday before the week Egypt moves its clocks (Friday Apr 30, 2027)
    r = client.post("/api/v1/automation/plan")
    assert r.status_code == 201, r.text
    made = posts(db)
    assert len(made) == 7
    local = [p.scheduled_at.astimezone(CAIRO) for p in made]
    assert all(t.strftime("%H:%M") == "19:00" for t in local)
    offsets = {t.utcoffset() for t in local}
    assert offsets == {timedelta(hours=2), timedelta(hours=3)}  # both sides of the change
    assert [t.date() for t in local] == [date(2027, 4, 26) + timedelta(days=i) for i in range(7)]


def test_modes_set_the_status_and_sensitive_always_waits(client, db, now):
    setup_owner(client, postsPerWeek=7, times=["19:00"])
    assert client.put("/api/v1/automation", json={"mode": "auto"}).json()["error"]["code"] == "auto_confirm_required"
    s = client.put("/api/v1/automation", json={"mode": "auto", "autoConfirmed": True}).json()
    assert s["mode"] == "auto" and s["autoConfirmedAt"]
    now.set(2027, 9, 30)  # next week holds October 6 (national)
    client.post("/api/v1/automation/plan")
    by_day = {p.scheduled_at.astimezone(CAIRO).date(): p for p in posts(db)}
    oct6 = by_day[date(2027, 10, 6)]
    assert oct6.sensitive and oct6.status == "pending_approval" and oct6.occasion_id == "oct6"
    assert {p.status for d, p in by_day.items() if d != date(2027, 10, 6)} == {"scheduled"}
    # the autopilot can never schedule it by itself
    with pytest.raises(state.TransitionError):
        state.move(db, oct6, "approved", "autopilot")


def test_manual_mode_makes_drafts_and_approval_mode_waits(client, db, now):
    setup_owner(client, mode="manual")
    now.set(2027, 1, 14)
    client.post("/api/v1/automation/plan")
    assert {p.status for p in posts(db)} == {"draft"}
    client.put("/api/v1/automation", json={"mode": "approval"})
    now.set(2027, 1, 21)
    client.post("/api/v1/automation/plan")
    assert sorted(p.status for p in posts(db)).count("pending_approval") == 3


def test_never_plans_the_same_week_twice(client, db, now):
    setup_owner(client)
    now.set(2027, 1, 14, hour=7)  # Thursday 07:00 Cairo
    from app.automation.scheduler import tick
    from app.automation.worker import run_once

    tick(db, force=True)
    tick(db, force=True)
    run_once(db)
    assert len(posts(db)) == 3
    r = client.post("/api/v1/automation/plan")
    assert r.status_code == 409 and r.json()["error"]["code"] == "already_planned"
    tick(db, force=True)
    run_once(db)
    assert len(posts(db)) == 3 and db.scalar(select(func.count()).select_from(AutopilotRun)) == 1


def test_credits_running_out_stops_cleanly(client, db, now):
    setup_owner(client, postsPerWeek=5)
    acct = db.scalar(select(CreditAccount))
    acct.balance = 2
    db.commit()
    now.set(2027, 1, 14)
    r = client.post("/api/v1/automation/plan")
    assert r.status_code == 402 and r.json()["error"]["code"] == "no_credits"
    assert posts(db) == [] and balance(db) == 2
    run = db.scalar(select(AutopilotRun))
    assert run.status == "stopped" and run.reason == "no_credits"
    assert [n.kind for n in db.scalars(select(Notification))] == ["autopilot_stopped"]
    # after topping up, the button can plan that week
    acct = db.scalar(select(CreditAccount))
    acct.balance = 100
    db.commit()
    assert client.post("/api/v1/automation/plan").status_code == 201 and len(posts(db)) == 5


def test_ai_failure_mid_plan_leaves_nothing(client, db, now, monkeypatch):
    setup_owner(client, postsPerWeek=4)
    from app.ai import fake_outputs

    monkeypatch.setitem(fake_outputs.FAKE_CONTENT, "autopilot_post",
                        lambda inputs: {"posts": [{"text": "واحد بس", "topic": "x"}]})  # fmt: skip
    now.set(2027, 1, 14)
    before = balance(db)
    r = client.post("/api/v1/automation/plan")
    assert r.status_code == 503
    assert posts(db) == [] and balance(db) == before


def test_plan_passes_recent_posts_to_avoid_repeats(client, db, now, monkeypatch):
    setup_owner(client)
    seen = {}
    from app.ai import fake_outputs

    real = fake_outputs.FAKE_CONTENT["autopilot_post"]
    monkeypatch.setitem(fake_outputs.FAKE_CONTENT, "autopilot_post", lambda inputs: seen.update(inputs) or real(inputs))
    now.set(2027, 1, 14)
    client.post("/api/v1/automation/plan")
    now.set(2027, 1, 21)
    client.post("/api/v1/automation/plan")
    assert len(seen["recent"]) == 3 and all("نص تجريبي" in r for r in seen["recent"])


def test_paused_automation_plans_nothing(client, db, now):
    setup_owner(client)
    client.put("/api/v1/automation", json={"paused": True})
    now.set(2027, 1, 14, hour=7)
    from app.automation.scheduler import tick

    tick(db, force=True)
    assert db.scalar(select(func.count()).select_from(Job).where(Job.type == "autopilot_plan")) == 0
    r = client.post("/api/v1/automation/plan")
    assert r.status_code == 409 and r.json()["error"]["code"] == "paused"
    assert posts(db) == []


def test_active_hours_filter_times(client, db, now):
    setup_owner(client, times=["07:00", "12:00", "23:30"], postsPerWeek=7, activeFrom="09:00", activeTo="22:00")
    now.set(2027, 1, 14)
    client.post("/api/v1/automation/plan")
    assert {p.scheduled_at.astimezone(CAIRO).strftime("%H:%M") for p in posts(db)} == {"12:00"}
    r = client.put("/api/v1/automation", json={"activeFrom": "22:00", "activeTo": "08:00"})
    assert r.status_code == 422


def test_busy_image_provider_retries_later_the_same_day(client, db, now, monkeypatch):
    setup_owner(client)
    now.set(2026, 12, 28, hour=7)
    from app.automation.scheduler import tick
    from app.automation.worker import run_once
    from app.core.errors import AppError
    from app.images.providers import FakeImageProvider

    real = FakeImageProvider.generate
    monkeypatch.setattr(
        FakeImageProvider, "generate", lambda *a, **k: (_ for _ in ()).throw(AppError("image_quota", 429))
    )
    tick(db, force=True)
    run_once(db)
    db.expire_all()
    job = db.scalar(select(Job).where(Job.type == "daily_occasions_check"))
    assert job.status == "queued" and job.attempts == 1
    assert db.scalar(select(func.count()).select_from(OccasionCampaignRow)) == 0
    monkeypatch.setattr(FakeImageProvider, "generate", real)
    now.t += timedelta(hours=1)
    run_once(db)
    assert db.scalar(select(func.count()).select_from(OccasionCampaignRow)) == 2
