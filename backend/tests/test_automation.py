"""Phase 4a: jobs and worker, post state machine, idempotent publishing, Scheduler API."""

from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import select

from app.automation import channels, clock, jobs, state
from app.automation.channels import ChannelError, PublishResult
from app.automation.worker import run_once
from app.core.errors import AppError
from app.models import Job, Post, PostEvent, PublishAttempt, Workspace
from tests.conftest import signup

T0 = datetime(2026, 12, 21, 10, 0, tzinfo=UTC)


class Clock:
    def __init__(self):
        self.t = T0

    def __call__(self):
        return self.t

    def advance(self, **kw):
        self.t += timedelta(**kw)


class Crash(BaseException):
    """Stands in for the worker process dying (not caught by the worker's error handling)."""


class FakeChannel:
    platform = "telegram"

    def __init__(self):
        self.sent: list[str] = []
        self.plan: list[str] = []  # "ok", "retry", "fatal", "crash_after_send"

    def publish(self, db, post):
        step = self.plan.pop(0) if self.plan else "ok"
        if step == "retry":
            raise ChannelError("network")
        if step == "fatal":
            raise ChannelError("chat_not_found", retryable=False)
        self.sent.append(post.id)
        if step == "crash_after_send":
            raise Crash
        return PublishResult(external_id=f"msg{len(self.sent)}")


@pytest.fixture()
def now():
    c = Clock()
    clock.set_clock(c)
    yield c
    clock.set_clock(None)


@pytest.fixture()
def channel():
    ch = FakeChannel()
    channels.set_adapter("telegram", ch)
    yield ch
    channels.set_adapter("telegram", None)


@pytest.fixture()
def ws(client, now):
    from app.db.session import get_db

    user = signup(client)
    gen = get_db()
    db = next(gen)

    class W:
        pass

    w = W()
    w.db, w.wid, w.uid, w.client = db, user["workspace"]["id"], user["id"], client
    yield w
    gen.close()


def new_post(ws, status="scheduled", actor="user", minutes=60, sensitive=False, source="manual"):
    p = Post(id=f"pst_{len(ws.db.scalars(select(Post)).all())}x", workspace_id=ws.wid, caption="بوست تجريبي",
             platform="telegram", scheduled_at=clock.now() + timedelta(minutes=minutes), source=source,
             sensitive=sensitive)  # fmt: skip
    state.create(ws.db, p, status, actor, ws.uid if actor == "user" else None)
    ws.db.commit()
    return p


def events(ws, post):
    ws.db.expire_all()
    rows = ws.db.scalars(select(PostEvent).where(PostEvent.post_id == post.id).order_by(PostEvent.created_at))
    return [(e.from_status, e.to_status, e.actor_type) for e in rows if e.from_status != e.to_status]


def reload(ws, post):
    ws.db.expire_all()
    return ws.db.get(Post, post.id)


def run_all(ws):
    while run_once(ws.db):
        pass


# ------------------------------------------------------------------ publishing


def test_publishes_once_at_its_time_with_an_audit_trail(ws, now, channel):
    p = new_post(ws, minutes=60)
    run_all(ws)
    assert channel.sent == [] and reload(ws, p).status == "scheduled"  # not due yet
    now.advance(minutes=61)
    run_all(ws)
    p = reload(ws, p)
    assert p.status == "published" and p.external_id == "msg1" and channel.sent == [p.id]
    assert events(ws, p) == [(None, "scheduled", "user"), ("scheduled", "publishing", "worker"),
                             ("publishing", "published", "worker")]  # fmt: skip
    now.advance(hours=5)
    run_all(ws)
    assert channel.sent == [p.id]  # nothing runs twice


def test_no_double_publish_when_the_same_job_runs_again(ws, now, channel):
    from app.automation.handlers import publish_post

    p = new_post(ws, minutes=1)
    now.advance(minutes=2)
    job = ws.db.scalar(select(Job).where(Job.type == "publish_post"))
    job.attempts = 1
    publish_post(ws.db, job)
    publish_post(ws.db, job)  # a second run of the same job (or a duplicate worker)
    assert channel.sent == [p.id]
    # Dedupe: the same version cannot be queued twice.
    assert jobs.enqueue(ws.db, "publish_post", ws.wid, {"post_id": p.id, "version": 1},
                        dedupe_key=f"publish_post:{p.id}:v1") is None  # fmt: skip


def test_two_workers_never_claim_the_same_job(ws, now):
    new_post(ws, minutes=1)
    now.advance(minutes=2)
    first = jobs.claim(ws.db, "w1")
    second = jobs.claim(ws.db, "w2")
    assert len(first) == 1 and second == []


def test_crash_between_send_and_save_is_never_resent(ws, now, channel):
    p = new_post(ws, minutes=1)
    now.advance(minutes=2)
    channel.plan = ["crash_after_send"]
    with pytest.raises(Crash):
        run_once(ws.db)
    ws.db.rollback()
    assert reload(ws, p).status == "publishing" and reload(ws, p).external_id is None
    run_all(ws)  # the lease has not expired: nobody touches it
    assert reload(ws, p).status == "publishing"
    now.advance(minutes=5)  # lease expired: the job is picked again
    run_all(ws)
    p = reload(ws, p)
    assert p.status == "failed" and p.fail_reason == "unknown_outcome"
    assert channel.sent == [p.id]  # sent once, never again


def test_retries_with_backoff_then_publishes(ws, now, channel):
    p = new_post(ws, minutes=1)
    channel.plan = ["retry", "retry"]
    now.advance(minutes=2)
    run_all(ws)
    assert reload(ws, p).status == "scheduled"
    job = ws.db.scalar(select(Job).where(Job.type == "publish_post"))
    assert job.status == "queued" and job.run_at >= now.t + timedelta(seconds=25)  # 30 s backoff
    now.advance(seconds=40)
    run_all(ws)
    now.advance(minutes=3)  # second backoff is 2 minutes
    run_all(ws)
    p = reload(ws, p)
    assert p.status == "published" and channel.sent == [p.id]
    attempts = ws.db.scalars(select(PublishAttempt).where(PublishAttempt.post_id == p.id)).all()
    assert [a.ok for a in attempts] == [False, False, True]


def test_gives_up_after_max_attempts(ws, now, channel):
    p = new_post(ws, minutes=1)
    channel.plan = ["retry"] * 10
    now.advance(minutes=2)
    for _ in range(6):
        run_all(ws)
        now.advance(hours=7)
    p = reload(ws, p)
    assert p.status == "failed" and p.fail_reason == "network" and channel.sent == []
    assert ws.db.scalar(select(Job.status).where(Job.type == "publish_post")) == "failed"


def test_not_connected_fails_without_retries(ws, now):
    p = new_post(ws, minutes=1)
    now.advance(minutes=2)
    run_all(ws)  # no adapter registered: Telegram arrives in Phase 4b
    p = reload(ws, p)
    assert p.status == "failed" and p.fail_reason == "not_connected"
    assert ws.db.scalar(select(Job.attempts).where(Job.type == "publish_post")) == 1


def test_pending_posts_become_missed_and_are_not_published(ws, now, channel):
    p = new_post(ws, status="pending_approval", actor="autopilot", source="autopilot", minutes=30)
    now.advance(minutes=31)
    run_all(ws)
    p = reload(ws, p)
    assert p.status == "missed" and p.fail_reason == "not_approved_in_time" and channel.sent == []


def test_paused_automation_publishes_nothing(ws, now, channel):
    p = new_post(ws, minutes=10)
    ws.db.get(Workspace, ws.wid).automation_paused = True
    ws.db.commit()
    now.advance(minutes=11)
    run_all(ws)
    p = reload(ws, p)
    assert p.status == "missed" and p.fail_reason == "paused" and channel.sent == []


def test_edit_bumps_version_and_only_the_new_version_publishes(ws, now, channel):
    p = new_post(ws, minutes=10)
    r = ws.client.patch(f"/api/v1/posts/{p.id}", json={"caption": "نص جديد"})
    assert r.status_code == 200 and r.json()["version"] == 2
    old = ws.db.scalar(select(Job).where(Job.dedupe_key == f"publish_post:{p.id}:v1"))
    assert old.status == "cancelled"
    now.advance(minutes=11)
    run_all(ws)
    assert channel.sent == [p.id] and reload(ws, p).caption == "نص جديد"
    assert ws.client.patch(f"/api/v1/posts/{p.id}", json={"caption": "تاني"}).status_code == 409  # published


# ------------------------------------------------------------------ state machine guards


def test_sensitive_posts_never_skip_owner_approval(ws, now):
    p = Post(id="pst_s", workspace_id=ws.wid, caption="رمضان كريم", platform="telegram",
             scheduled_at=clock.now() + timedelta(days=1), sensitive=True, source="occasion")  # fmt: skip
    with pytest.raises(AppError) as e:
        state.create(ws.db, p, "scheduled", "autopilot")
    assert e.value.details["reason"] == "needs_owner_approval"
    ws.db.rollback()
    p = new_post(ws, status="pending_approval", actor="autopilot", sensitive=True, source="occasion")
    for actor in ("autopilot", "system", "worker"):
        with pytest.raises(AppError):
            state.move(ws.db, p, "approved", actor)
    assert ws.client.post(f"/api/v1/posts/{p.id}/approve").json()["status"] == "scheduled"  # the owner can


def test_illegal_transitions_and_stale_versions_are_refused(ws, now):
    p = new_post(ws, minutes=10)
    with pytest.raises(AppError):
        state.move(ws.db, p, "published", "user")  # scheduled -> published skips publishing
    with pytest.raises(AppError) as e:
        state.move(ws.db, p, "draft", "user", version=p.version - 1)
    assert e.value.details["reason"] == "stale_version"


# ------------------------------------------------------------------ API


def at(minutes):
    return (clock.now() + timedelta(minutes=minutes)).isoformat()


def test_scheduler_api_flow(ws, now):
    c = ws.client
    r = c.post("/api/v1/posts", json={"caption": "عرض الجمعة", "scheduledAt": at(120)})
    assert r.status_code == 201 and r.json()["status"] == "scheduled"
    draft = c.post("/api/v1/posts", json={"caption": "مسودة", "scheduledAt": at(200), "draft": True}).json()
    assert draft["status"] == "draft"
    assert c.post("/api/v1/posts", json={"caption": "قديم", "scheduledAt": at(-60)}).status_code == 422
    waiting = new_post(ws, status="pending_approval", actor="autopilot", source="autopilot", minutes=300)
    statuses = {p["id"]: p["status"] for p in c.get("/api/v1/posts").json()}
    assert statuses[waiting.id] == "pending"  # the UI name for pending_approval

    assert c.post(f"/api/v1/posts/{waiting.id}/reject").json() == {"ok": True}
    assert waiting.id not in {p["id"] for p in c.get("/api/v1/posts").json()}
    assert c.post(f"/api/v1/posts/{waiting.id}/restore").json()["status"] == "pending"
    assert c.post("/api/v1/posts/approve", json={"ids": [waiting.id]}).json()[0]["status"] == "scheduled"

    c.post(f"/api/v1/posts/{draft['id']}/reject")  # removing a non-waiting post is a soft delete
    assert draft["id"] not in {p["id"] for p in c.get("/api/v1/posts").json()}
    assert c.post(f"/api/v1/posts/{draft['id']}/restore").json()["status"] == "draft"

    first = c.get("/api/v1/posts").json()[0]
    c.post(f"/api/v1/posts/{first['id']}/move", json={"direction": 1})
    assert c.get("/api/v1/posts").json()[0]["id"] != first["id"]


def test_missed_and_failed_posts_come_back(ws, now):
    c = ws.client
    p = new_post(ws, status="pending_approval", actor="autopilot", minutes=5)
    now.advance(minutes=6)
    run_all(ws)
    r = c.post(f"/api/v1/posts/{p.id}/reschedule").json()
    assert r["post"]["status"] == "scheduled" and r["scheduledAt"] > now.t.isoformat()

    f = new_post(ws, minutes=1)
    now.advance(minutes=2)
    run_all(ws)  # no channel: failed
    assert reload(ws, f).status == "failed"
    c.put("/api/v1/automation", json={"paused": True})
    assert c.post(f"/api/v1/posts/{f.id}/retry").json()["error"]["code"] == "paused"
    c.put("/api/v1/automation", json={"paused": False})
    assert c.post(f"/api/v1/posts/{f.id}/retry").json()["status"] == "scheduled"


def test_automation_settings_and_kill_switch(ws):
    c = ws.client
    s = c.get("/api/v1/automation").json()
    assert s["mode"] == "approval" and s["paused"] is False
    s = c.put("/api/v1/automation", json={"paused": True, "days": [4, 4, 9], "times": ["19:00", "25:00"]}).json()
    assert s["paused"] is True and s["days"] == [4] and s["times"] == ["19:00"]
    ws.db.expire_all()
    assert ws.db.get(Workspace, ws.wid).automation_paused is True


def test_posts_are_workspace_scoped(ws, make_client):
    p = new_post(ws, minutes=60)
    other = make_client()
    signup(other, email="other@example.com")
    assert other.get("/api/v1/posts").json() == []
    for path in ("approve", "reject", "restore", "reschedule", "retry"):
        assert other.post(f"/api/v1/posts/{p.id}/{path}").status_code == 404
    assert other.patch(f"/api/v1/posts/{p.id}", json={"caption": "x"}).status_code == 404
    assert other.get(f"/api/v1/posts/{p.id}/events").status_code == 404


def test_dashboard_counts_come_from_the_queue(ws, now):
    new_post(ws, minutes=60)
    new_post(ws, status="pending_approval", actor="autopilot", minutes=90)
    assert ws.client.get("/api/v1/dashboard/data").json()["posts"] == {"scheduledPosts": 1, "pendingApprovals": 1}
