"""The admin panel: separate accounts, what admins can do, and what they must never see."""

import json

import pytest
from sqlalchemy import select

from tests.conftest import BRAND, BUSINESS, H, signup
from tests.test_content import BRIEF

A = "/api/v1/admin"
PW = "adminpass1"


@pytest.fixture()
def db(client):
    from app.db.session import get_db

    gen = get_db()
    yield next(gen)
    gen.close()


def _link_token(link: str) -> str:
    assert "/admin/invite#" in link
    return link.split("#", 1)[1]


def _admin(db, c, email="boss@nexa.example", name="Boss"):
    from app.services import admin_auth

    a = admin_auth.create(db, name, email)
    link = admin_auth.invite_link(db, a)
    db.commit()
    r = c.post(f"{A}/invite/accept", json={"token": _link_token(link), "password": PW})
    assert r.status_code == 200, r.text
    return a


@pytest.fixture()
def boss(db, make_client):
    c = make_client()
    _admin(db, c)
    return c


def _customer(c, email, name="Real Cafe", plan=None):
    signup(c, email=email, plan=plan)
    c.put("/api/v1/brand-kit", json={**BRAND, "brand_name": name})
    c.put("/api/v1/business-profile", json={**BUSINESS, "name": name})
    return c.get("/api/v1/auth/me").json()["workspace"]["id"]


def _admin_routes(app):
    out = []
    for path, ops in app.openapi()["paths"].items():
        if path.startswith(A):
            out += [(m.upper(), path) for m in ops]
    return out


OPEN = {f"{A}/login", f"{A}/logout", f"{A}/invite/accept"}


def test_every_route_needs_an_admin_session(client, make_client):
    from app.main import create_app

    signup(client, email="owner@cafe.com")  # a signed-in business owner is still nobody here
    routes = _admin_routes(create_app())
    assert len(routes) > 15
    for c in (client, make_client()):
        for method, path in routes:
            if path not in OPEN:
                r = c.request(method, path.replace("{wid}", "ws_x").replace("{admin_id}", "adm_x"), json={})
                assert r.status_code == 401, (method, path, r.status_code)


def test_admin_session_does_not_open_the_customer_api(boss):
    for path in ("/auth/me", "/brand-kit", "/inbox", "/posts"):
        assert boss.get(f"/api/v1{path}").status_code in (401, 404)


def test_customer_password_does_not_open_the_panel(client, boss, make_client):
    signup(client, email="boss@nexa.example", password="customer1")  # same email as an admin
    c = make_client()
    r = c.post(f"{A}/login", json={"email": "boss@nexa.example", "password": "customer1"})
    assert r.status_code == 401
    assert c.post(f"{A}/login", json={"email": "boss@nexa.example", "password": PW}).status_code == 200


def test_csrf_header_is_required(boss):
    r = boss.patch(f"{A}/site", json={"aiEnabled": False}, headers={"X-Requested-With": ""})
    assert r.status_code == 403


def test_invite_link_works_once(boss, make_client):
    link = boss.post(f"{A}/admins", json={"name": "Friend", "email": "friend@nexa.example"}).json()["link"]
    assert boss.post(f"{A}/admins", json={"name": "Friend", "email": "Friend@nexa.example"}).status_code == 409
    friend, other = make_client(), make_client()
    body = {"token": _link_token(link), "password": PW}
    assert friend.post(f"{A}/invite/accept", json={**body, "password": "short"}).status_code == 422
    assert friend.post(f"{A}/invite/accept", json=body).status_code == 200
    assert friend.get(f"{A}/me").json()["name"] == "Friend"
    assert other.post(f"{A}/invite/accept", json=body).status_code == 400


def test_new_link_replaces_the_old_one(boss, make_client):
    first = boss.post(f"{A}/admins", json={"name": "Friend", "email": "friend@nexa.example"}).json()["link"]
    fid = next(a["id"] for a in boss.get(f"{A}/admins").json() if a["name"] == "Friend")
    second = boss.post(f"{A}/admins/{fid}/link").json()["link"]
    c = make_client()
    assert c.post(f"{A}/invite/accept", json={"token": _link_token(first), "password": PW}).status_code == 400
    assert c.post(f"{A}/invite/accept", json={"token": _link_token(second), "password": PW}).status_code == 200


def test_disabled_admin_is_out_at_once_and_nobody_disables_themselves(db, boss, make_client):
    friend = make_client()
    f = _admin(db, friend, "friend@nexa.example", "Friend")
    me = boss.get(f"{A}/me").json()["id"]
    assert boss.post(f"{A}/admins/{me}/disable").status_code == 403
    assert boss.post(f"{A}/admins/{f.id}/disable").status_code == 200
    assert friend.get(f"{A}/me").status_code == 401
    assert friend.post(f"{A}/login", json={"email": "friend@nexa.example", "password": PW}).status_code == 401
    assert boss.post(f"{A}/admins/{f.id}/enable").status_code == 200
    assert friend.post(f"{A}/login", json={"email": "friend@nexa.example", "password": PW}).status_code == 200


def test_password_change_and_logout(boss, make_client):
    second = make_client()
    second.post(f"{A}/login", json={"email": "boss@nexa.example", "password": PW})
    assert boss.post(f"{A}/password", json={"current": "wrong", "next": "newpass12"}).status_code == 400
    assert boss.post(f"{A}/password", json={"current": PW, "next": "newpass12"}).status_code == 200
    assert boss.get(f"{A}/me").status_code == 200
    assert second.get(f"{A}/me").status_code == 401
    boss.post(f"{A}/logout")
    assert boss.get(f"{A}/me").status_code == 401


def test_overview_and_customers_count_only_real_accounts(boss, client, make_client):
    _customer(client, "owner@cafe.com", plan="pro")
    _customer(make_client(), "demo@example.com", "Demo")
    o = boss.get(f"{A}/overview?days=7").json()
    assert (o["customers"], o["newCustomers"], o["activeCustomers"], o["testAccounts"]) == (1, 1, 1, 1)
    assert len(o["signups"]) == 7 and o["signups"][-1]["count"] == 1
    assert {p["plan"]: p["count"] for p in o["plans"]} == {"free": 0, "pro": 1, "business": 0}
    assert boss.get(f"{A}/overview?days=5").status_code == 422
    rows = boss.get(f"{A}/customers").json()
    assert rows["total"] == 1 and rows["items"][0]["ownerEmail"] == "owner@cafe.com"
    assert boss.get(f"{A}/customers?q=CAFE.com").json()["total"] == 1
    assert boss.get(f"{A}/customers?q=%25").json()["total"] == 0  # % is a character, not a wildcard
    assert boss.get(f"{A}/customers?plan=free").json()["total"] == 0
    assert boss.get(f"{A}/customers?status=test").json()["items"][0]["test"] is True


def test_plan_and_credits(boss, client):
    wid = _customer(client, "owner@cafe.com")
    r = boss.post(f"{A}/customers/{wid}/plan", json={"plan": "pro"}).json()
    assert (r["plan"], r["creditsLeft"]) == ("pro", 400)
    assert client.get("/api/v1/auth/me").json()["plan"] == "pro"
    assert boss.post(f"{A}/customers/{wid}/credits", json={"amount": 50}).json()["creditsLeft"] == 450
    assert client.get("/api/v1/credits").json()["balance"] == 450
    assert boss.post(f"{A}/customers/{wid}/credits", json={"amount": -9999}).json()["creditsLeft"] == 0
    assert boss.post(f"{A}/customers/{wid}/credits", json={"amount": 0}).status_code == 422
    assert boss.post(f"{A}/customers/ws_nope/credits", json={"amount": 5}).status_code == 404
    log = boss.get(f"{A}/customers/{wid}").json()["actions"]
    assert [a["action"] for a in log] == ["credits", "credits", "plan"]
    assert log[0]["admin"] == "Boss" and log[0]["details"]["balance"] == 0


def _generate(c):
    return c.post("/api/v1/content/generate", json={**BRIEF, "kind": "post"})


def _due_post(db, wid):
    from app.automation import clock, jobs, state
    from app.core.ids import new_id
    from app.models import Post

    p = Post(id=new_id("pst"), workspace_id=wid, caption="hello", platform="telegram", scheduled_at=clock.now(),
             version=1)  # fmt: skip
    state.create(db, p, "scheduled", "user")
    jobs.enqueue(db, "publish_post", wid, {"post_id": p.id, "version": 1}, dedupe_key=f"t:{p.id}")
    db.commit()
    return p


def test_suspended_workspace_is_closed_and_stops_working(db, boss, client, make_client):
    from app.automation import jobs
    from app.automation.worker import run_once
    from app.core.errors import AppError
    from app.models import Job
    from app.services import credits

    wid = _customer(client, "owner@cafe.com")
    post = _due_post(db, wid)
    daily = jobs.enqueue(db, "daily_occasions_check", wid, {"date": "2026-12-26"})
    db.commit()
    r = boss.post(f"{A}/customers/{wid}/suspend", json={"reason": "did not pay"})
    assert r.json()["suspended"] is True and r.json()["suspendReason"] == "did not pay"
    r = client.get("/api/v1/auth/me")
    assert r.status_code == 403 and r.json()["error"]["code"] == "workspace_suspended"
    assert "did not pay" not in r.text
    r = make_client().post("/api/v1/auth/login", json={"email": "owner@cafe.com", "password": "secret123"})
    assert r.status_code == 403 and r.json()["error"]["code"] == "workspace_suspended"
    with pytest.raises(AppError, match="workspace_suspended"):
        credits.check_caps(db, wid)
    run_once(db)
    db.expire_all()
    assert post.status == "missed" and db.get(Job, daily.id).status == "cancelled"
    boss.post(f"{A}/customers/{wid}/reactivate")
    assert client.get("/api/v1/auth/me").status_code == 200


def test_site_switches(db, boss, client, make_client):
    from app.automation.worker import run_once

    wid = _customer(client, "owner@cafe.com")
    off = {"aiEnabled": False, "signupsOpen": False, "publishingEnabled": False}
    r = boss.patch(f"{A}/site", json=off).json()
    assert {k: r[k] for k in off} == off
    r = _generate(client)
    assert r.status_code == 503, r.text
    assert client.get("/api/v1/credits").json()["used"] == 0
    r = make_client().post("/api/v1/auth/signup", json={"name": "New", "email": "n@cafe.com", "password": "secret123"})
    assert r.status_code == 403 and r.json()["error"]["code"] == "signups_closed"
    post = _due_post(db, wid)
    run_once(db)
    db.expire_all()
    assert post.status == "missed"
    boss.patch(f"{A}/site", json={k: True for k in off})
    assert _generate(client).status_code == 200
    signup(make_client(), email="n@cafe.com")
    assert len(boss.get(f"{A}/actions").json()) == 7  # password set + 3 off + 3 on


def test_admins_never_see_a_business_customer(db, boss, client):
    """A customer's name and words, the owner's post text and the job payload are in the database, and no
    admin route returns them."""
    from app.automation import clock
    from app.core.ids import new_id
    from app.main import create_app
    from app.models import CustomerConversation, CustomerMessage, Job

    wid = _customer(client, "owner@cafe.com")
    conv = CustomerConversation(id=new_id("cnv"), workspace_id=wid, channel="telegram", external_chat_id="SECRETCHAT",
                                customer_name="SECRETNAME", status="bot", tags=[], first_seen_at=clock.now(),
                                last_message_at=clock.now())  # fmt: skip
    db.add(conv)
    db.flush()
    db.add(CustomerMessage(id=new_id("cms"), workspace_id=wid, conversation_id=conv.id, role="customer",
                           text="SECRETWORDS", created_at=clock.now()))  # fmt: skip
    db.add(Job(id=new_id("job"), workspace_id=wid, type="chatbot_reply", payload={"x": "SECRETPAYLOAD"},
               run_at=clock.now(), status="dead", last_error="tg_network", finished_at=clock.now()))  # fmt: skip
    post = _due_post(db, wid)
    post.caption, post.status = "SECRETCAPTION", "failed"
    db.commit()
    seen = 0
    for method, path in _admin_routes(create_app()):
        if method == "GET":
            r = boss.get(path.replace("{wid}", wid))
            assert r.status_code == 200, (path, r.text)
            assert "SECRET" not in r.text, path
            seen += 1
    assert seen >= 9
    problems = boss.get(f"{A}/problems").json()
    assert problems["total"] == 2 and {p["kind"] for p in problems["items"]} == {"job", "post"}
    assert "conversation" not in json.dumps(boss.get(f"{A}/customers/{wid}").json())


def test_admin_database_session_refuses_private_tables(client):
    from sqlalchemy import text

    from app.db.admin import PrivateDataError, admin_db
    from app.db.session import get_db
    from app.models import CustomerConversation, CustomerMessage, File, Post, Workspace

    gen = get_db()
    db = admin_db(next(gen))
    try:
        db.scalars(select(Workspace)).all()
        db.execute(select(Post.id, Post.status)).all()
        for stmt in (
            select(CustomerConversation), select(CustomerMessage.id), select(File.id), select(Post),
            select(Workspace.id).join(CustomerConversation, CustomerConversation.workspace_id == Workspace.id),
            text("select customer_name from customer_conversations"),
        ):  # fmt: skip
            with pytest.raises(PrivateDataError):
                db.execute(stmt)
        with pytest.raises(PrivateDataError):
            db.get(CustomerConversation, "x")
    finally:
        gen.close()


def test_ai_usage_leaves_out_the_fake_provider(db, boss, client):
    from app.core.ids import new_id
    from app.models import AiCall

    wid = _customer(client, "owner@cafe.com")
    base = {"workspace_id": wid, "task": "content_post", "prompt_version": "v1", "attempt": 1}
    db.add_all([
        AiCall(id=new_id("aic"), provider="fake", model="f", ok=True, **base),
        AiCall(id=new_id("aic"), provider="gemini", model="g", ok=True, cost_usd=0.25, **base),
        AiCall(id=new_id("aic"), provider="gemini", model="g", ok=False, error_code="timeout", **base),
    ])  # fmt: skip
    db.commit()
    u = boss.get(f"{A}/ai").json()
    assert (u["calls"], u["failed"], u["costUsd"]) == (2, 1, 0.25)
    assert u["tasks"] == [{"task": "content_post", "calls": 2, "failed": 1, "costUsd": 0.25}]


def test_cli_prints_a_working_link(client, make_client, monkeypatch, capsys):
    from app.admin_add import main as admin_add

    monkeypatch.setattr("sys.argv", ["nexa-admin-add", "First@nexa.example", "First"])
    admin_add()
    link = next(line for line in capsys.readouterr().out.splitlines() if "/admin/invite#" in line)
    c = make_client()
    assert c.post(f"{A}/invite/accept", json={"token": _link_token(link), "password": PW}, headers=H).status_code == 200
    assert c.get(f"{A}/me").json()["email"] == "first@nexa.example"
