"""The numbers behind the home page ("Overview"). Everything is counted from the workspace's own rows:

- week: per day, customer messages and how many the bot handed to the owner (orders, special requests);
  the last 7 local days, today last.
- totals: this week next to the 7 days before it.
- posts: the queue as it is now, and what happened to the posts prepared in the last 30 days.
- needsYou: customer chats that wait for the owner.

Counting happens in the workspace's timezone, so "today" is the owner's today.
"""

from collections import Counter
from datetime import UTC, datetime, time, timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.automation import clock
from app.models import CustomerConversation, CustomerMessage, GeneratedImageRow, Post, Workspace
from app.services.autopilot import tz_of

DAYS = 7
FUNNEL_DAYS = 30
APPROVED = ("approved", "scheduled", "publishing", "published", "failed")  # missed = nobody approved it in time


def _count(db: Session, model, *where) -> int:
    return db.scalar(select(func.count()).select_from(model).where(*where)) or 0


def summary(db: Session, wid: str) -> dict:
    ws = db.get(Workspace, wid)
    tz = tz_of(ws)
    now = clock.now()
    today = now.astimezone(tz).date()
    first = today - timedelta(days=DAYS - 1)

    def start(day) -> datetime:
        return datetime.combine(day, time.min, tzinfo=tz).astimezone(UTC)

    since, before = start(first), start(first - timedelta(days=DAYS))
    month = start(today - timedelta(days=FUNNEL_DAYS - 1))

    m = CustomerMessage
    rows = db.execute(
        select(m.role, m.ai, m.note, m.created_at).where(m.workspace_id == wid, m.created_at >= before)
    ).all()
    got, handed = Counter(), Counter()
    replies = by_ai = previous = 0
    for role, ai, note, at in rows:
        if at < since:
            previous += role == "customer"
            continue
        day = at.astimezone(tz).date()
        if role == "customer":
            got[day] += 1
        else:
            replies += 1
            by_ai += bool(ai)
            handed[day] += note == "handover"
    days = [first + timedelta(days=i) for i in range(DAYS)]

    p = Post
    alive = (p.workspace_id == wid, p.deleted_at.is_(None))
    queue = dict(db.execute(select(p.status, func.count()).where(*alive).group_by(p.status)).all())
    prepared = db.execute(select(p.status, p.approved_at).where(*alive, p.created_at >= month)).all()
    published = (*alive, p.status == "published")
    channels = db.execute(
        select(p.platform, func.count()).where(*published, p.published_at >= month).group_by(p.platform)
    ).all()

    c = CustomerConversation
    return {
        "week": [{"date": d.isoformat(), "messages": got[d], "handed": handed[d]} for d in days],
        "totals": {
            "messages": sum(got.values()),
            "messagesBefore": previous,
            "replies": replies,
            "aiReplies": by_ai,
            "published": _count(db, p, *published, p.published_at >= since),
            "publishedBefore": _count(db, p, *published, p.published_at >= before, p.published_at < since),
            "images": _count(
                db, GeneratedImageRow, GeneratedImageRow.workspace_id == wid,
                GeneratedImageRow.deleted_at.is_(None), GeneratedImageRow.created_at >= since,
            ),
        },
        "posts": {
            "draft": queue.get("draft", 0),
            "pending": queue.get("pending_approval", 0),
            "scheduled": sum(queue.get(s, 0) for s in ("approved", "scheduled", "publishing")),
            "published": queue.get("published", 0),
            "stuck": queue.get("failed", 0) + queue.get("missed", 0),
        },
        "funnel": {
            "days": FUNNEL_DAYS,
            "prepared": len(prepared),
            "approved": sum(1 for status, at in prepared if at is not None or status in APPROVED),
            "published": sum(1 for status, _ in prepared if status == "published"),
        },
        "channels": {name: n for name, n in channels},
        "needsYou": _count(db, c, c.workspace_id == wid, c.status == "needsYou"),
    }  # fmt: skip
