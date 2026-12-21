"""Post state machine (decision P4A-STATE). The ONLY code that changes posts.status.

Every change writes a post_events row in the same transaction. Guards:
- only the transitions in ALLOWED are possible;
- a sensitive post (religious or national occasion) reaches `scheduled` or `approved` only through the
  owner (actor user or owner_telegram), never from autopilot, system or the worker;
- `version` must match when the caller says which version it acted on (stale buttons, old jobs).
"""

from sqlalchemy import update
from sqlalchemy.orm import Session

from app.automation import clock
from app.core.errors import AppError
from app.core.ids import new_id
from app.models import Post, PostEvent

STATUSES = {"draft", "pending_approval", "approved", "scheduled", "publishing", "published", "failed",
            "rejected", "missed"}  # fmt: skip
ALLOWED: dict[str | None, set[str]] = {
    None: {"draft", "pending_approval", "scheduled"},
    "draft": {"pending_approval", "scheduled"},
    "pending_approval": {"approved", "rejected", "missed", "draft"},
    "approved": {"scheduled"},
    "rejected": {"pending_approval"},
    "missed": {"scheduled", "pending_approval"},
    "scheduled": {"publishing", "missed", "pending_approval", "draft"},
    "publishing": {"published", "failed", "scheduled"},
    "failed": {"scheduled"},
    "published": set(),
}
OWNER = {"user", "owner_telegram"}
ACTORS = OWNER | {"autopilot", "system", "worker"}


class TransitionError(AppError):
    def __init__(self, reason: str, details: dict | None = None):
        super().__init__("conflict", 409, {"reason": reason, **(details or {})})


def check(post: Post | None, to: str, actor: str) -> None:
    if actor not in ACTORS or to not in STATUSES:
        raise TransitionError("bad_transition")
    frm = post.status if post else None
    if to not in ALLOWED.get(frm, set()):
        raise TransitionError("bad_transition", {"from": frm, "to": to})
    sensitive = bool(post and post.sensitive)
    if sensitive and to in {"approved", "scheduled"} and actor not in OWNER:
        raise TransitionError("needs_owner_approval")


def _event(db: Session, post: Post, frm: str | None, to: str, actor: str, actor_id: str | None, reason: str | None):
    db.add(PostEvent(id=new_id("pev"), workspace_id=post.workspace_id, post_id=post.id, from_status=frm, to_status=to,
                     actor_type=actor, actor_id=actor_id, reason=reason, version=post.version,
                     created_at=clock.now()))  # fmt: skip


def create(db: Session, post: Post, status: str, actor: str, actor_id: str | None = None, reason: str | None = None):
    """A new post enters the machine (not committed)."""
    if post.sensitive and status == "scheduled" and actor not in OWNER:
        raise TransitionError("needs_owner_approval")
    check(None, status, actor)
    post.status = status
    db.add(post)
    db.flush()
    _event(db, post, None, status, actor, actor_id, reason)
    _after(db, post)


def move(
    db: Session,
    post: Post,
    to: str,
    actor: str,
    actor_id: str | None = None,
    reason: str | None = None,
    *,
    version: int | None = None,
) -> bool:
    """Change status with a conditional update (status and version unchanged since read). Not committed.

    Returns False when another process changed the post first (nothing done).
    """
    if version is not None and version != post.version:
        raise TransitionError("stale_version", {"current": post.version})
    check(post, to, actor)
    frm = post.status
    values: dict = {"status": to}
    if to == "approved":
        values.update(approved_by=f"{actor}:{actor_id}" if actor_id else actor, approved_at=clock.now())
    if to == "published":
        values["published_at"] = clock.now()
    if to in {"failed", "missed"}:
        values["fail_reason"] = reason
    elif to in {"scheduled", "pending_approval"}:
        values["fail_reason"] = None
    res = db.execute(
        update(Post)
        .where(Post.id == post.id, Post.status == frm, Post.version == post.version)
        .values(**values)
        .execution_options(synchronize_session=False)
    )
    if res.rowcount != 1:
        db.rollback()
        return False
    for k, v in values.items():
        setattr(post, k, v)
    _event(db, post, frm, to, actor, actor_id, reason)
    _after(db, post)
    return True


def bump(db: Session, post: Post, actor: str, actor_id: str | None = None, reason: str = "edited") -> None:
    """Content or time changed: new version, so old jobs and old approval buttons no longer apply."""
    from app.automation import jobs

    jobs.cancel_for_post(db, post)
    post.version += 1
    _event(db, post, post.status, post.status, actor, actor_id, reason)
    _after(db, post)


def _after(db: Session, post: Post) -> None:
    """Jobs that follow from the new state (dedupe keys make repeats harmless)."""
    from app.automation import jobs

    if post.status == "scheduled":
        jobs.enqueue(db, "publish_post", post.workspace_id, {"post_id": post.id, "version": post.version},
                     run_at=post.scheduled_at, dedupe_key=f"publish_post:{post.id}:v{post.version}")  # fmt: skip
    elif post.status == "pending_approval":
        jobs.enqueue(db, "mark_missed", post.workspace_id, {"post_id": post.id, "version": post.version},
                     run_at=post.scheduled_at, dedupe_key=f"missed:{post.id}:v{post.version}")  # fmt: skip
        # Ask the owner on Telegram (the handler does nothing when no owner chat is linked).
        jobs.enqueue(db, "notify_owner", post.workspace_id, {"post_id": post.id, "version": post.version},
                     dedupe_key=f"notify:{post.id}:v{post.version}")  # fmt: skip
