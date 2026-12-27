"""Job handlers. Each one re-reads the post and acts only if the job still applies (same version, right state)."""

import logging

from sqlalchemy.orm import Session

from app.automation import clock, state
from app.automation.channels import ChannelError, adapter_for
from app.core.ids import new_id
from app.models import Job, Post, PublishAttempt, Workspace
from app.services import site

log = logging.getLogger("nexa.worker")


class Retry(Exception):
    """Try the job again later (backoff, or later still if the platform asked us to wait)."""

    def __init__(self, code: str, after_s: int | None = None):
        super().__init__(code)
        self.after_s = after_s


class Permanent(Exception):
    """Do not try again."""


def _post(db: Session, job: Job) -> Post | None:
    post = db.get(Post, job.payload.get("post_id"))
    if post is None or post.workspace_id != job.workspace_id or post.deleted_at:
        return None
    if post.version != job.payload.get("version"):
        return None  # edited since: a newer job exists for the new version
    return post


def publish_post(db: Session, job: Job) -> None:
    post = _post(db, job)
    if post is None:
        return
    if post.status == "publishing" and not post.external_id:
        # A previous run took it and then died before saving the result. It may or may not have been sent:
        # never send again automatically (a duplicate on a real page is worse than a missed post).
        state.move(db, post, "failed", "worker", reason="unknown_outcome")
        db.commit()
        log.warning("post %s: unknown outcome after a crash, marked failed", post.id)
        return
    if post.status != "scheduled":
        return
    ws = db.get(Workspace, post.workspace_id)
    stop = (
        "paused" if ws.automation_paused
        else "suspended" if ws.suspended_at
        else None if site.enabled(db, "publishing_enabled")
        else "site_paused"
    )  # fmt: skip
    if stop:
        # Kill switches: nothing is published. Its time has come, so it becomes missed (the owner reschedules).
        state.move(db, post, "missed", "system", reason=stop)
        db.commit()
        return
    # Claim the post: scheduled -> publishing, only if nobody else did (conditional update on status + version).
    if not state.move(db, post, "publishing", "worker", job.id):
        return
    attempt = PublishAttempt(id=new_id("pat"), workspace_id=post.workspace_id, post_id=post.id, job_id=job.id,
                             attempt=job.attempts, started_at=clock.now())  # fmt: skip
    db.add(attempt)
    db.commit()  # the claim is saved BEFORE sending: a crash after this point is seen as "publishing"
    try:
        result = adapter_for(post.platform).publish(db, post)
    except ChannelError as e:
        attempt.ok, attempt.error_code, attempt.finished_at = False, e.code, clock.now()
        if e.retryable and job.attempts < job.max_attempts:
            state.move(db, post, "scheduled", "worker", reason=f"retry:{e.code}", version=job.payload["version"])
            db.commit()
            raise Retry(e.code, e.retry_after) from e
        state.move(db, post, "failed", "worker", reason=e.code)
        db.commit()
        raise Permanent(e.code) from e
    post.external_id = result.external_id
    attempt.ok, attempt.external_id, attempt.finished_at = True, result.external_id, clock.now()
    state.move(db, post, "published", "worker", job.id)
    db.commit()


def mark_missed(db: Session, job: Job) -> None:
    post = _post(db, job)
    if post is None or post.status != "pending_approval":
        return
    state.move(db, post, "missed", "system", reason="not_approved_in_time")
    db.commit()


def notify_owner(db: Session, job: Job) -> None:
    """Sends the approval request with signed buttons to the linked owner chat (Phase 4c)."""
    from app.telegram import service as tg
    from app.telegram.api import TelegramError
    from app.telegram.approvals import send_request

    post = _post(db, job)
    if post is None or post.status != "pending_approval" or post.scheduled_at <= clock.now():
        return
    conn = tg.get_conn(db, post.workspace_id)
    if conn is None or conn.status != "connected" or not conn.owner_chat_id or conn.last_error == "invalid_token":
        return  # nobody to ask on Telegram: the approval waits in the MINTA app
    try:
        send_request(db, conn, post, tg.bot_for(conn))
    except TelegramError as e:
        if e.code in ("network", "server", "rate_limited"):
            raise Retry(f"tg_{e.code}", e.retry_after) from None
        if e.code in ("blocked", "forbidden", "chat_not_found"):
            conn.owner_chat_id = conn.owner_name = None  # the owner blocked the bot: link again from MINTA
            db.commit()
        log.info("post %s: approval request not sent (%s)", post.id, e.code)


def daily_occasions_check(db: Session, job: Job) -> None:
    from datetime import date

    from app.services.occasions import daily_check

    _made, failed = daily_check(db, job.workspace_id, date.fromisoformat(job.payload["date"]))
    if failed:
        raise Retry("occasion_provider_busy", 1800)  # made campaigns are skipped on the next try


def autopilot_plan(db: Session, job: Job) -> None:
    """The weekly plan. A stopped run (credits, caps, paused) is recorded and the owner told; not retried."""
    from app.core.errors import AppError
    from app.services.autopilot import plan_week

    try:
        plan_week(db, job.workspace_id, job.payload["week"], trigger="weekly")
    except AppError as e:
        log.info("autopilot plan %s for %s: %s", job.payload["week"], job.workspace_id, e.code)


def chatbot_reply(db: Session, job: Job) -> None:
    """Answers one customer message from the owner's info, or hands the chat to the owner (Phase 4e)."""
    from app.services import chatbot

    p = job.payload
    err = chatbot.reply_job(db, p.get("conversation_id"), p.get("message_id"), job.workspace_id)
    if err:
        raise Retry(f"tg_{err}")


def product_cutout(db: Session, job: Job) -> None:
    """Removes the background of one product photo (local model or code), then refines the edges."""
    from app.services import products

    products.run_cutout(db, job.payload.get("photo_id"), job.workspace_id)


def reel_video(db: Session, job: Job) -> None:
    """Makes the clip for one reel idea (slow: it runs on its own worker thread)."""
    from app.services import videos

    videos.make(db, job.payload["video_id"], job.workspace_id)


HANDLERS = {
    "reel_video": reel_video,
    "product_cutout": product_cutout,
    "chatbot_reply": chatbot_reply,
    "publish_post": publish_post,
    "mark_missed": mark_missed,
    "notify_owner": notify_owner,
    "daily_occasions_check": daily_occasions_check,
    "autopilot_plan": autopilot_plan,
}
