"""Job queue on the database (AUTOMATION.md section 1, decision P4A-JOBS).

- enqueue: dedupe_key is unique, so the same job is never queued twice.
- claim: atomic conditional update queued -> running with a lease (locked_until). A job whose lease expired
  while running (the worker died) is put back to queued first.
- finish: succeeded; or queued again with backoff; or dead after max_attempts (with an on_dead hook).
"""

import random
from datetime import timedelta

from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.automation import clock
from app.core.ids import new_id
from app.models import Job, Post

BACKOFF_S = [30, 120, 600, 3600, 6 * 3600]
LEASE_S = 120
MAX_ATTEMPTS = {
    "publish_post": 4,
    "mark_missed": 5,
    "autopilot_plan": 2,
    "daily_occasions_check": 3,
    "chatbot_reply": 3,
    "product_cutout": 2,
    "reel_video": 1,
}
# Slow jobs have their own worker thread, so a scheduled post never waits for them, and a longer lease.
SLOW_LEASE_S = {"reel_video": 20 * 60}


def backoff(attempts: int, jitter: bool = True) -> timedelta:
    base = BACKOFF_S[min(max(attempts, 1), len(BACKOFF_S)) - 1]
    factor = random.uniform(0.9, 1.1) if jitter else 1  # noqa: S311 (jitter, not security)
    return timedelta(seconds=base * factor)


def enqueue(db: Session, type_: str, workspace_id: str | None, payload: dict, *, run_at=None,
            dedupe_key: str | None = None) -> Job | None:  # fmt: skip
    """Add a job (not committed). Returns None when a job with the same dedupe_key exists."""
    if dedupe_key and db.scalar(select(Job.id).where(Job.dedupe_key == dedupe_key)):
        return None
    job = Job(id=new_id("job"), workspace_id=workspace_id, type=type_, payload=payload, run_at=run_at or clock.now(),
              max_attempts=MAX_ATTEMPTS.get(type_, 5), dedupe_key=dedupe_key, created_at=clock.now())  # fmt: skip
    try:
        with db.begin_nested():
            db.add(job)
            db.flush()
    except IntegrityError:  # a parallel insert won
        return None
    return job


def cancel_for_post(db: Session, post: Post) -> None:
    """Queued jobs for an old version of a post stop (they would also no-op on the version check)."""
    for key in (f"publish_post:{post.id}:v{post.version}", f"missed:{post.id}:v{post.version}"):
        db.execute(
            update(Job)
            .where(Job.dedupe_key == key, Job.status == "queued")
            .values(status="cancelled", finished_at=clock.now())
        )


def release_expired(db: Session) -> int:
    """Jobs still `running` after their lease: the worker died. Back to the queue."""
    res = db.execute(
        update(Job)
        .where(Job.status == "running", Job.locked_until < clock.now())
        .values(status="queued", locked_by=None, locked_until=None, last_error="lease_expired")
    )
    db.commit()
    return res.rowcount


def claim(db: Session, worker_id: str, limit: int = 10, slow: bool | None = None) -> list[Job]:
    """slow: True = only the slow types, False = only the others, None = every type."""
    release_expired(db)
    now = clock.now()
    due = select(Job.id, Job.type).where(Job.status == "queued", Job.run_at <= now)
    if slow is not None:
        due = due.where(Job.type.in_(SLOW_LEASE_S) if slow else Job.type.not_in(SLOW_LEASE_S))
    claimed = []
    for jid, type_ in db.execute(due.order_by(Job.run_at).limit(limit)).all():
        # Conditional update: only one worker can move a given job from queued to running.
        res = db.execute(
            update(Job)
            .where(Job.id == jid, Job.status == "queued")
            .values(
                status="running",
                locked_by=worker_id,
                locked_until=now + timedelta(seconds=SLOW_LEASE_S.get(type_, LEASE_S)),
                attempts=Job.attempts + 1,
            )  # fmt: skip
        )
        if res.rowcount == 1:
            claimed.append(jid)
    db.commit()
    return [db.get(Job, j) for j in claimed]


def succeed(db: Session, job: Job) -> None:
    job.status, job.finished_at, job.locked_by, job.locked_until = "succeeded", clock.now(), None, None
    db.commit()


def retry_or_die(db: Session, job: Job, error: str, min_delay_s: int | None = None) -> bool:
    """Returns True when the job is dead (no attempts left). min_delay_s: wait at least this long (429)."""
    job.last_error = error[:300]
    job.locked_by, job.locked_until = None, None
    if job.attempts >= job.max_attempts:
        job.status, job.finished_at = "dead", clock.now()
        db.commit()
        return True
    job.status = "queued"
    job.run_at = clock.now() + max(backoff(job.attempts), timedelta(seconds=min_delay_s or 0))
    db.commit()
    return False


def fail(db: Session, job: Job, error: str) -> None:
    """Will not succeed on retry (for example the channel is not connected)."""
    job.status, job.finished_at, job.last_error = "failed", clock.now(), error[:300]
    job.locked_by, job.locked_until = None, None
    db.commit()


def cancel(db: Session, job: Job, reason: str) -> None:
    job.status, job.finished_at, job.last_error = "cancelled", clock.now(), reason
    job.locked_by, job.locked_until = None, None
    db.commit()
