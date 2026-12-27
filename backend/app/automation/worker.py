"""The worker loop: `uv run nexa-worker` (also started inside `uv run nexa-dev` for local work)."""

import logging
import os
import socket
import threading
import time

from sqlalchemy.orm import Session

from app.automation import jobs
from app.automation.handlers import HANDLERS, Permanent, Retry
from app.core.config import get_settings
from app.models import Job, Post, Workspace

log = logging.getLogger("nexa.worker")
# These only close posts whose time has come (as missed); nothing is sent or generated.
RUNS_WHEN_SUSPENDED = {"publish_post", "mark_missed"}
WORKER_ID = f"{socket.gethostname()}:{os.getpid()}"


def _on_dead(db: Session, job: Job) -> None:
    if job.type == "publish_post":
        from app.automation import state

        post = db.get(Post, job.payload.get("post_id"))
        if post and post.status in {"scheduled", "publishing"} and post.version == job.payload.get("version"):
            state.move(db, post, "failed", "worker", reason="gave_up")
            db.commit()


def run_job(db: Session, job: Job) -> None:
    db.expire_all()
    handler = HANDLERS.get(job.type)
    if handler is None:
        jobs.fail(db, job, "unknown_type")
        return
    ws = db.get(Workspace, job.workspace_id) if job.workspace_id else None
    if ws is not None and ws.suspended_at and job.type not in RUNS_WHEN_SUSPENDED:
        jobs.cancel(db, job, "suspended")
        return
    try:
        handler(db, job)
    except Retry as e:
        if jobs.retry_or_die(db, job, str(e), e.after_s):
            _on_dead(db, job)
        return
    except Permanent as e:
        jobs.fail(db, job, str(e))
        return
    except Exception as e:  # a bug or an outage: retry with backoff, never crash the loop
        db.rollback()
        log.exception("job %s (%s) failed", job.id, job.type)
        if jobs.retry_or_die(db, job, type(e).__name__):
            _on_dead(db, job)
        return
    jobs.succeed(db, job)


def run_once(db: Session, worker_id: str = WORKER_ID, limit: int = 10, slow: bool | None = None) -> int:
    """Claim and run the due jobs once. Returns how many ran."""
    db.expire_all()  # always act on what is in the database now, never on objects read earlier
    claimed = jobs.claim(db, worker_id, limit, slow)
    for job in claimed:
        run_job(db, job)
    return len(claimed)


def _slow_loop(stop: threading.Event | None, interval_s: float) -> None:
    """Videos take minutes: they run here, one at a time, while the main loop keeps publishing on time."""
    from app.db.session import get_db

    while not (stop and stop.is_set()):
        gen = get_db()
        try:
            run_once(next(gen), limit=1, slow=True)
        except Exception:
            log.exception("slow worker loop error")
        finally:
            gen.close()
        time.sleep(interval_s)


def loop(stop: threading.Event | None = None, interval_s: float = 2.0) -> None:
    from app.db.session import get_db

    log.info("worker %s started", WORKER_ID)
    threading.Thread(target=_slow_loop, args=(stop, interval_s), daemon=True, name="nexa-worker-slow").start()
    while not (stop and stop.is_set()):
        gen = get_db()
        db = next(gen)
        try:
            from app.automation.scheduler import tick

            tick(db)  # daily occasions check and weekly Autopilot plans (once a minute)
        except Exception:
            db.rollback()
            log.exception("scheduler tick error")
        try:
            run_once(db, slow=False)
        except Exception:
            log.exception("worker loop error")
        try:
            if get_settings().telegram_mode == "polling":
                from app.telegram.service import poll_once

                poll_once(db)  # dev: long polling (production uses the webhook route)
        except Exception:
            db.rollback()
            log.exception("telegram polling error")
        finally:
            gen.close()
        time.sleep(interval_s)


def start_in_thread() -> threading.Event:
    stop = threading.Event()
    threading.Thread(target=loop, args=(stop,), daemon=True, name="nexa-worker").start()
    return stop
