"""The home page's numbers: counted from the workspace's own rows, in the owner's timezone."""

from datetime import UTC, datetime, timedelta

from sqlalchemy import select

from app.automation import clock
from app.models import CustomerConversation, CustomerMessage, Post, Workspace
from tests.conftest import signup
from tests.test_telegram import db as db  # noqa: F401  (fixture)

# 23:30 UTC is already the next day (the 28th) in Cairo.
NOW = datetime(2026, 12, 27, 23, 30, tzinfo=UTC)
URL = "/api/v1/dashboard/overview"


def add_chat(db, wid, cid, status="bot"):
    db.add(CustomerConversation(id=cid, workspace_id=wid, external_chat_id=cid, status=status))
    db.flush()


def add_message(db, wid, cid, n, role, at, ai=False, note=None):
    db.add(
        CustomerMessage(
            id=f"{cid}_{n}", workspace_id=wid, conversation_id=cid, role=role, text="x", ai=ai, note=note, created_at=at
        )
    )


def add_post(db, wid, pid, status, created, **extra):
    db.add(Post(id=pid, workspace_id=wid, caption="x", scheduled_at=NOW, status=status, created_at=created, **extra))


def test_a_new_account_is_all_zeros(client):
    signup(client)
    d = client.get(URL).json()
    assert len(d["week"]) == 7 and all(x["messages"] == x["handed"] == 0 for x in d["week"])
    assert set(d["totals"].values()) == {0} and set(d["posts"].values()) == {0}
    assert d["funnel"] == {"days": 30, "prepared": 0, "approved": 0, "published": 0}
    assert d["channels"] == {} and d["needsYou"] == 0


def test_numbers_come_from_the_rows_and_the_local_day(client, make_client, db):  # noqa: F811
    signup(client)
    wid = db.scalar(select(Workspace.id))
    other = make_client()
    signup(other, email="other@example.com")
    foreign = db.scalar(select(Workspace.id).where(Workspace.id != wid))
    clock.set_clock(lambda: NOW)
    try:
        add_chat(db, wid, "a", status="needsYou")
        add_message(db, wid, "a", 1, "customer", NOW - timedelta(minutes=10))
        add_message(db, wid, "a", 2, "bot", NOW - timedelta(minutes=9), ai=True)
        add_message(db, wid, "a", 3, "bot", NOW - timedelta(minutes=8), note="handover")  # a fixed sentence
        add_message(db, wid, "a", 4, "customer", NOW - timedelta(hours=3))  # 22:30 in Cairo: the day before
        add_message(db, wid, "a", 5, "customer", NOW - timedelta(days=8))  # the week before
        add_chat(db, foreign, "b")
        add_message(db, foreign, "b", 1, "customer", NOW - timedelta(minutes=10))

        add_post(
            db, wid, "p1", "published", NOW - timedelta(days=2), published_at=NOW - timedelta(days=1), approved_at=NOW
        )
        add_post(db, wid, "p2", "pending_approval", NOW - timedelta(days=1))
        add_post(db, wid, "p3", "scheduled", NOW - timedelta(days=1))
        add_post(db, wid, "p4", "missed", NOW - timedelta(days=1))
        add_post(db, wid, "p5", "published", NOW - timedelta(days=60), published_at=NOW - timedelta(days=9))
        add_post(db, wid, "p6", "draft", NOW, deleted_at=NOW)
        add_post(db, foreign, "p7", "published", NOW, published_at=NOW)
        db.commit()
        d = client.get(URL).json()
    finally:
        clock.set_clock(None)

    assert d["week"][-1] == {"date": "2026-12-28", "messages": 1, "handed": 1}
    assert d["week"][-2] == {"date": "2026-12-27", "messages": 1, "handed": 0}
    t = d["totals"]
    assert (t["messages"], t["messagesBefore"], t["replies"], t["aiReplies"]) == (2, 1, 2, 1)
    assert (t["published"], t["publishedBefore"]) == (1, 1)
    assert d["posts"] == {"draft": 0, "pending": 1, "scheduled": 1, "published": 2, "stuck": 1}
    assert d["funnel"] == {"days": 30, "prepared": 4, "approved": 2, "published": 1}
    assert d["channels"] == {"telegram": 2} and d["needsYou"] == 1


def test_the_numbers_need_an_account(client):
    assert client.get(URL).status_code == 401
