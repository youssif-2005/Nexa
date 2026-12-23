"""Facebook Page connection and publishing, against a fake Graph API (decision META-FB)."""

import json
from datetime import UTC, datetime, timedelta
from urllib.parse import parse_qs, urlparse

import httpx
import pytest
from cryptography.fernet import Fernet
from sqlalchemy import select

from app.automation import clock
from app.models import ChannelConnection, Post
from tests.conftest import signup
from tests.test_telegram import db as db  # noqa: F401  (fixture)

SECRET = "app-secret-xyz-123"
PAGE_TOKEN = "PAGE-TOKEN-abc-999"


class FakeGraph:
    def __init__(self):
        self.calls: list[tuple[str, str, dict]] = []
        self.pages = [{"id": "111", "name": "بن وحكاية", "access_token": PAGE_TOKEN, "tasks": ["CREATE_CONTENT"]}]
        self.fail_post: dict | None = None

    def handler(self, request: httpx.Request) -> httpx.Response:
        path = request.url.path.split("/", 2)[2]  # drop /v27.0/
        params = dict(request.url.params)
        body = request.content.decode("latin-1")
        self.calls.append((request.method, path, {**params, "_body": body}))
        if path == "oauth/access_token":
            if params.get("grant_type") == "fb_exchange_token":
                return httpx.Response(200, json={"access_token": "LONG-USER", "expires_in": 5184000})
            assert params["client_secret"] == SECRET and params["code"] == "good-code"
            assert params["redirect_uri"].endswith("/api/v1/integrations/facebook/callback")
            return httpx.Response(200, json={"access_token": "SHORT-USER", "expires_in": 3600})
        if path == "me/accounts":
            assert params["access_token"] == "LONG-USER"
            return httpx.Response(200, json={"data": self.pages})
        if path.endswith("/feed") or path.endswith("/photos"):
            if self.fail_post:
                return httpx.Response(400, json={"error": self.fail_post})
            assert PAGE_TOKEN in body
            if path.endswith("/photos"):
                assert 'name="source"' in body and 'name="caption"' in body
                return httpx.Response(200, json={"id": "555", "post_id": "111_555"})
            return httpx.Response(200, json={"id": "111_777"})
        return httpx.Response(404, json={"error": {"code": 803, "message": "unknown"}})


@pytest.fixture()
def fb(app_env, monkeypatch):
    monkeypatch.setenv("TELEGRAM_TOKEN_ENCRYPTION_KEY", Fernet.generate_key().decode())
    monkeypatch.setenv("META_APP_ID", "1234567890")
    monkeypatch.setenv("META_APP_SECRET", SECRET)
    monkeypatch.setenv("META_CONFIG_ID", "987654321")
    from app.core.config import get_settings
    from app.facebook import graph

    get_settings.cache_clear()
    fake = FakeGraph()
    graph.set_transport(httpx.MockTransport(fake.handler))
    yield fake
    graph.set_transport(None)


def login(client, code="good-code"):
    r = client.post("/api/v1/integrations/facebook/connect", json={"consent": True})
    assert r.status_code == 200, r.text
    url = urlparse(r.json()["url"])
    q = parse_qs(url.query)
    assert url.netloc == "www.facebook.com" and url.path == "/v27.0/dialog/oauth"
    assert q["config_id"] == ["987654321"] and q["response_type"] == ["code"] and "scope" not in q
    assert SECRET not in r.text
    return client.get("/api/v1/integrations/facebook/callback", params={"code": code, "state": q["state"][0]},
                      follow_redirects=False)  # fmt: skip


def test_not_configured_says_so(client, app_env, monkeypatch):
    for name in ("META_APP_ID", "META_APP_SECRET", "META_CONFIG_ID"):
        monkeypatch.setenv(name, "")  # whatever backend/.env holds
    from app.core.config import get_settings

    get_settings.cache_clear()
    signup(client)
    s = client.get("/api/v1/integrations/facebook").json()
    assert s["configured"] is False and s["connected"] is False
    r = client.post("/api/v1/integrations/facebook/connect", json={"consent": True})
    assert r.status_code == 503 and r.json()["error"]["code"] == "fb_not_configured"


def test_consent_is_required(client, fb):
    signup(client)
    r = client.post("/api/v1/integrations/facebook/connect", json={"consent": False})
    assert r.status_code == 422


def test_one_page_connects_and_token_stays_secret(client, fb, db):
    signup(client)
    r = login(client)
    assert r.status_code == 303 and r.headers["location"].endswith("/app/integrations?facebook=connected")
    s = client.get("/api/v1/integrations/facebook").json()
    assert s["connected"] and s["ready"] and s["page"] == {"id": "111", "name": "بن وحكاية"}
    assert PAGE_TOKEN not in json.dumps(s)
    row = db.scalar(select(ChannelConnection).where(ChannelConnection.platform == "facebook"))
    assert PAGE_TOKEN not in (row.credentials_enc or "") and row.consent_at is not None


def test_several_pages_let_the_owner_choose(client, fb):
    fb.pages.append({"id": "222", "name": "Second", "access_token": "T2", "tasks": ["CREATE_CONTENT"]})
    fb.pages.append({"id": "333", "name": "Read only", "access_token": "T3", "tasks": ["ANALYZE"]})
    signup(client)
    assert login(client).headers["location"].endswith("facebook=choose")
    s = client.get("/api/v1/integrations/facebook").json()
    assert not s["connected"] and s["choices"] == [{"id": "111", "name": "بن وحكاية"}, {"id": "222", "name": "Second"}]
    assert "T2" not in json.dumps(s)
    assert client.post("/api/v1/integrations/facebook/page", json={"pageId": "333"}).status_code == 404
    r = client.post("/api/v1/integrations/facebook/page", json={"pageId": "222"})
    assert r.status_code == 200 and r.json()["page"]["name"] == "Second"


def test_forged_or_foreign_state_is_refused(client, fb):
    signup(client)
    forged = {"code": "good-code", "state": "a.b.9999999999.n.x"}
    r = client.get("/api/v1/integrations/facebook/callback", params=forged, follow_redirects=False)
    assert r.headers["location"].endswith("facebook=fb_bad_state")
    assert not any(c[1] == "oauth/access_token" for c in fb.calls)


def test_cancelled_login(client, fb):
    signup(client)
    url = client.post("/api/v1/integrations/facebook/connect", json={"consent": True}).json()["url"]
    state = parse_qs(urlparse(url).query)["state"][0]
    r = client.get("/api/v1/integrations/facebook/callback", params={"error": "access_denied", "state": state},
                   follow_redirects=False)  # fmt: skip
    assert r.headers["location"].endswith("facebook=fb_cancelled")


def _post(db, **kw):
    from app.automation import state
    from app.core.ids import new_id
    from app.models import Workspace

    wid = db.scalar(select(Workspace.id))
    p = Post(id=new_id("pst"), workspace_id=wid, caption=kw.get("caption", "صباح الخير"), platform="facebook",
             image_ref=kw.get("image"), scheduled_at=clock.now() + timedelta(minutes=1), source="manual",
             created_at=clock.now())  # fmt: skip
    state.create(db, p, "scheduled", "user")
    db.commit()
    return p


def _run_due(db):
    from app.automation import jobs
    from app.automation.worker import run_once

    clock.set_clock(lambda: datetime.now(UTC) + timedelta(minutes=5))
    try:
        run_once(db)
    finally:
        clock.set_clock(None)
    db.expire_all()
    return jobs


def test_text_post_is_published_to_the_page(client, fb, db):
    signup(client)
    login(client)
    p = _post(db)
    _run_due(db)
    p = db.get(Post, p.id)
    assert p.status == "published" and p.external_id == "111_777"
    method, path, args = fb.calls[-1]
    assert (method, path) == ("POST", "111/feed") and "message=" in args["_body"]


def test_image_post_uploads_the_file(client, fb, db):
    signup(client)
    login(client)
    img = client.post("/api/v1/images/generate", json={"prompt": "قهوة", "ratio": "post", "style": "photo",
                                                       "useBrand": False}).json()[0]  # fmt: skip
    p = _post(db, image=f"image:{img['id']}")
    _run_due(db)
    p = db.get(Post, p.id)
    assert p.status == "published" and p.external_id == "111_555"
    assert fb.calls[-1][1] == "111/photos"


def test_expired_token_fails_without_retry(client, fb, db):
    signup(client)
    login(client)
    fb.fail_post = {"code": 190, "message": "Error validating access token"}
    p = _post(db)
    _run_due(db)
    p = db.get(Post, p.id)
    assert p.status == "failed"
    s = client.get("/api/v1/integrations/facebook").json()
    assert s["lastError"] == "invalid_token" and not s["ready"]


def test_transient_error_is_retried(client, fb, db):
    signup(client)
    login(client)
    fb.fail_post = {"code": 2, "is_transient": True, "message": "Service temporarily unavailable"}
    p = _post(db)
    _run_due(db)
    assert db.get(Post, p.id).status == "scheduled"  # back in the queue for another try


def test_disconnect_removes_the_token(client, fb, db):
    signup(client)
    login(client)
    assert client.delete("/api/v1/integrations/facebook").status_code == 200
    assert db.scalar(select(ChannelConnection).where(ChannelConnection.platform == "facebook")) is None
