"""Phase 4b: Telegram connection, channel check, owner linking, publishing, updates (fake Telegram server)."""

import json
import logging
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from cryptography.fernet import Fernet
from sqlalchemy import select

from app.automation import clock
from app.automation.worker import run_once
from app.models import ChannelConnection, Job, Post
from tests.conftest import signup

TOKEN = "7012345678:AAH" + "x" * 30 + "Zq9w"
OTHER_TOKEN = "7099999999:AAH" + "y" * 30 + "Pp1k"
BOT_ID = 7012345678
OWNER_CHAT = 555001
T0 = datetime(2026, 12, 21, 10, 0, tzinfo=UTC)


class FakeTelegram:
    """Just enough of the Bot API. Requests are recorded without their URL token (we assert on that too)."""

    def __init__(self):
        self.bots = {
            TOKEN: {"id": BOT_ID, "is_bot": True, "first_name": "Sara Bot", "username": "sara_test_bot"},
            OTHER_TOKEN: {"id": 7099999999, "is_bot": True, "first_name": "Other", "username": "other_bot"},
        }
        self.chats = {
            "@sara_channel": {"id": -1001234567890, "type": "channel", "title": "حلويات سارة"},
            "-1001234567890": {"id": -1001234567890, "type": "channel", "title": "حلويات سارة"},
            "@sara_group": {"id": -1002222, "type": "supergroup", "title": "جروب"},
        }
        self.admin = {-1001234567890: {"status": "administrator", "can_post_messages": True}}
        self.sent: list[dict] = []
        self.updates: list[dict] = []
        self.next_error: dict | None = None  # one-shot error for the next send
        self.calls: list[str] = []
        self.msg_id = 100

    def _err(self, code, description, **params):
        body = {"ok": False, "error_code": code, "description": description}
        if params:
            body["parameters"] = params
        return httpx.Response(code, json=body)

    def handler(self, request: httpx.Request) -> httpx.Response:
        _, rest = request.url.path.split("/bot", 1)
        token, method = rest.split("/", 1)
        self.calls.append(method)
        if token not in self.bots:
            return self._err(401, "Unauthorized")
        bot = self.bots[token]
        if request.headers.get("content-type", "").startswith("multipart/"):
            params = {"_multipart": True}
            body = request.content.decode("latin-1")
            for key in ("chat_id", "caption"):
                marker = f'name="{key}"\r\n\r\n'
                if marker in body:
                    params[key] = body.split(marker, 1)[1].split("\r\n--", 1)[0].encode("latin-1").decode()
        else:
            params = json.loads(request.content or b"{}")
        if method == "getMe":
            return httpx.Response(200, json={"ok": True, "result": bot})
        if method in ("deleteWebhook", "setWebhook"):
            return httpx.Response(200, json={"ok": True, "result": True})
        if method == "getChat":
            chat = self.chats.get(str(params["chat_id"]))
            return (
                httpx.Response(200, json={"ok": True, "result": chat})
                if chat
                else self._err(400, "Bad Request: chat not found")
            )
        if method == "getChatMember":
            m = self.admin.get(int(params["chat_id"]))
            if m is None:
                return self._err(400, "Bad Request: member list is inaccessible")
            return httpx.Response(200, json={"ok": True, "result": {"user": {"id": BOT_ID}, **m}})
        if method == "getUpdates":
            offset = params.get("offset", 0)
            return httpx.Response(
                200, json={"ok": True, "result": [u for u in self.updates if u["update_id"] >= offset]}
            )
        if method in ("sendMessage", "sendPhoto"):
            if self.next_error:
                e, self.next_error = self.next_error, None
                return self._err(e["code"], e["description"], **e.get("params", {}))
            chat_id = int(params["chat_id"])
            if chat_id < 0 and self.admin.get(chat_id, {}).get("status") != "administrator":
                return self._err(403, "Forbidden: bot is not a member of the channel chat")
            text = params.get("text") or params.get("caption") or ""
            limit = 1024 if method == "sendPhoto" else 4096
            if len(text.encode("utf-16-le")) // 2 > limit:
                return self._err(400, "Bad Request: message is too long")
            self.msg_id += 1
            self.sent.append({"method": method, "chat_id": chat_id, "text": text, "multipart": "_multipart" in params})
            return httpx.Response(200, json={"ok": True, "result": {"message_id": self.msg_id}})
        return self._err(400, "Bad Request: method not found")


class Clock:
    def __init__(self):
        self.t = T0

    def __call__(self):
        return self.t

    def advance(self, **kw):
        self.t += timedelta(**kw)


@pytest.fixture()
def tg(app_env, monkeypatch):
    monkeypatch.setenv("TELEGRAM_TOKEN_ENCRYPTION_KEY", Fernet.generate_key().decode())
    monkeypatch.setenv("TELEGRAM_MODE", "polling")
    from app.core.config import get_settings
    from app.telegram import api

    get_settings.cache_clear()
    fake = FakeTelegram()
    api.set_transport(httpx.MockTransport(fake.handler))
    yield fake
    api.set_transport(None)


@pytest.fixture()
def now():
    c = Clock()
    clock.set_clock(c)
    yield c
    clock.set_clock(None)


@pytest.fixture()
def db(app_env):
    from app.db.session import get_db

    gen = get_db()
    session = next(gen)
    yield session
    gen.close()


def connect(c, token=TOKEN, consent=True):
    return c.post("/api/v1/integrations/telegram", json={"token": token, "consent": consent})


def owner_update(fake, uid, text, chat_id=OWNER_CHAT):
    fake.updates.append(
        {
            "update_id": uid,
            "message": {
                "message_id": uid,
                "chat": {"id": chat_id, "type": "private"},
                "from": {"id": chat_id, "first_name": "سارة"},
                "text": text,
            },
        }
    )


def poll(db):
    from app.telegram.service import poll_once

    return poll_once(db)


def full_setup(client, tg, db):
    signup(client)
    assert connect(client).status_code == 200
    assert (
        client.post("/api/v1/integrations/telegram/channel", json={"channel": "t.me/sara_channel"}).status_code == 200
    )
    code = client.post("/api/v1/integrations/telegram/link-code").json()["code"]
    owner_update(tg, 1, f"/start {code}")
    poll(db)


# ---------- connect ----------


def test_connect_validates_with_getme_and_returns_only_the_mask(client, tg, db):
    signup(client)
    r = connect(client, consent=False)
    assert r.status_code == 422 and r.json()["error"]["code"] == "consent_required"
    r = connect(client)
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["connected"] and body["botName"] == "sara_test_bot" and body["tokenMasked"] == "7012345678:••••Zq9w"
    assert TOKEN not in r.text and "x" * 10 not in r.text
    conn = db.scalar(select(ChannelConnection))
    assert conn.credentials_enc and TOKEN not in conn.credentials_enc  # encrypted at rest
    assert conn.consent_at is not None and conn.consent_by
    assert "getMe" in tg.calls
    assert TOKEN not in client.get("/api/v1/integrations/telegram").text


def test_invalid_token(client, tg):
    signup(client)
    r = connect(client, token="123:short")
    assert r.status_code == 422 and r.json()["error"]["code"] == "tg_invalid_token"
    assert "getMe" not in tg.calls  # bad format never leaves the server
    bad = "7000000001:AAH" + "z" * 30 + "abcd"
    r = connect(client, token=bad)
    assert r.status_code == 422 and r.json()["error"]["code"] == "tg_invalid_token"
    assert bad not in r.text and "BotFather" in r.json()["error"]["message"]


def test_same_bot_cannot_serve_two_workspaces(client, make_client, tg):
    signup(client)
    assert connect(client).status_code == 200
    other = make_client()
    signup(other, email="b@example.com")
    r = connect(other)
    assert r.status_code == 409 and r.json()["error"]["code"] == "tg_bot_in_use"


# ---------- channel ----------


@pytest.mark.parametrize(
    ("ref", "code"),
    [("@nope_channel", "tg_chat_not_found"), ("@sara_group", "tg_not_channel"), ("not a channel!", "tg_bad_channel")],
)
def test_channel_errors(client, tg, ref, code):
    signup(client)
    connect(client)
    r = client.post("/api/v1/integrations/telegram/channel", json={"channel": ref})
    assert r.status_code == 422 and r.json()["error"]["code"] == code
    assert r.json()["error"]["message"]  # a clear Arabic message for each failure


def test_bot_not_admin_then_fixed(client, tg):
    signup(client)
    connect(client)
    tg.admin[-1001234567890] = {"status": "member"}
    r = client.post("/api/v1/integrations/telegram/channel", json={"channel": "@sara_channel"})
    assert r.status_code == 422 and r.json()["error"]["code"] == "tg_not_admin"
    tg.admin[-1001234567890] = {"status": "administrator", "can_post_messages": False}
    r = client.post("/api/v1/integrations/telegram/channel", json={"channel": "@sara_channel"})
    assert r.json()["error"]["code"] == "tg_cannot_post"
    tg.admin[-1001234567890] = {"status": "administrator", "can_post_messages": True}
    r = client.post("/api/v1/integrations/telegram/channel", json={"channel": "https://t.me/sara_channel"})
    assert r.status_code == 200 and r.json()["channel"] == {"ref": "@sara_channel", "title": "حلويات سارة", "ok": True}
    assert r.json()["ready"] is True


def test_private_channel_is_detected_from_my_chat_member(client, tg, db):
    signup(client)
    connect(client)
    tg.updates.append(
        {
            "update_id": 10,
            "my_chat_member": {
                "chat": {"id": -1001234567890, "type": "channel", "title": "حلويات سارة"},
                "new_chat_member": {"user": {"id": BOT_ID}, "status": "administrator", "can_post_messages": True},
            },
        }
    )
    poll(db)
    assert client.get("/api/v1/integrations/telegram").json()["detectedChannel"]["id"] == "-1001234567890"
    r = client.post("/api/v1/integrations/telegram/channel", json={"channel": "-1001234567890"})
    assert r.status_code == 200 and r.json()["channel"]["ok"]


# ---------- owner linking and updates ----------


def test_owner_linking_one_time_code(client, tg, db, now):
    signup(client)
    connect(client)
    r = client.post("/api/v1/integrations/telegram/link-code").json()
    assert r["deepLink"] == f"https://t.me/sara_test_bot?start={r['code']}"
    owner_update(tg, 1, "/start WRONGCODE", chat_id=999)  # a stranger guessing
    owner_update(tg, 2, f"/start {r['code']}")
    poll(db)
    st = client.get("/api/v1/integrations/telegram").json()
    assert st["ownerLinked"] and st["ownerName"] == "سارة"
    assert [m["chat_id"] for m in tg.sent] == [999, OWNER_CHAT]  # "wrong code", then "linked"
    # The code is single use.
    owner_update(tg, 3, f"/start {r['code']}", chat_id=999)
    poll(db)
    assert db.scalar(select(ChannelConnection)).owner_chat_id == str(OWNER_CHAT)
    # And it expires.
    code2 = client.post("/api/v1/integrations/telegram/link-code").json()["code"]
    now.advance(minutes=16)
    owner_update(tg, 4, f"/start {code2}", chat_id=777)
    poll(db)
    db.expire_all()
    assert db.scalar(select(ChannelConnection)).owner_chat_id == str(OWNER_CHAT)


def test_duplicate_update_id_is_handled_once(client, tg, db):
    signup(client)
    connect(client)
    code = client.post("/api/v1/integrations/telegram/link-code").json()["code"]
    owner_update(tg, 5, f"/start {code}")
    assert poll(db) == 1
    conn = db.scalar(select(ChannelConnection))
    assert conn.update_offset == 6
    conn.update_offset = 0  # Telegram delivers the same update again (offset lost, or webhook retry)
    db.commit()
    assert poll(db) == 0
    assert len(tg.sent) == 1  # one "linked" reply, not two


def test_webhook_needs_the_secret(client, tg, db):
    signup(client)
    connect(client)
    conn = db.scalar(select(ChannelConnection))
    code = client.post("/api/v1/integrations/telegram/link-code").json()["code"]
    update = {
        "update_id": 50,
        "message": {
            "message_id": 1,
            "chat": {"id": OWNER_CHAT, "type": "private"},
            "from": {"first_name": "سارة"},
            "text": f"/start {code}",
        },
    }
    url = f"/api/v1/telegram/webhook/{conn.id}"
    assert client.post(url, json=update).status_code == 404
    assert client.post(url, json=update, headers={"X-Telegram-Bot-Api-Secret-Token": "wrong"}).status_code == 404
    ok = {"X-Telegram-Bot-Api-Secret-Token": conn.webhook_secret}
    assert client.post(url, json=update, headers=ok).status_code == 200
    assert client.post(url, json=update, headers=ok).status_code == 200  # duplicate delivery
    assert len(tg.sent) == 1
    db.expire_all()
    assert db.scalar(select(ChannelConnection)).owner_chat_id == str(OWNER_CHAT)


def test_test_connection_sends_a_message_to_the_owner(client, tg, db):
    signup(client)
    connect(client)
    r = client.post("/api/v1/integrations/telegram/test")
    assert r.status_code == 409 and r.json()["error"]["code"] == "tg_owner_not_linked"
    code = client.post("/api/v1/integrations/telegram/link-code").json()["code"]
    owner_update(tg, 1, f"/start {code}")
    poll(db)
    client.post("/api/v1/integrations/telegram/channel", json={"channel": "@sara_channel"})
    tg.sent.clear()
    r = client.post("/api/v1/integrations/telegram/test")
    assert r.status_code == 200, r.text
    assert r.json()["test"] == {"bot": True, "owner": True, "channel": "ok"}
    assert tg.sent[0]["chat_id"] == OWNER_CHAT and "MINTA" in tg.sent[0]["text"] and "حلويات سارة" in tg.sent[0]["text"]


# ---------- publishing ----------


def _post(client, caption="عرض النهارده: كنافة بالمانجا", minutes=5, image=None):
    body = {"caption": caption, "scheduledAt": (clock.now() + timedelta(minutes=minutes)).isoformat()}
    if image:
        body["imageUrl"] = image
    r = client.post("/api/v1/posts", json=body)
    assert r.status_code == 201, r.text[:300]
    return r.json()["id"]


def test_publishes_text_to_the_channel(client, tg, db, now):
    full_setup(client, tg, db)
    tg.sent.clear()
    pid = _post(client)
    now.advance(minutes=6)
    run_once(db)
    post = db.get(Post, pid)
    assert post.status == "published" and post.external_id == "-1001234567890:102"
    assert tg.sent == [
        {"method": "sendMessage", "chat_id": -1001234567890, "text": "عرض النهارده: كنافة بالمانجا", "multipart": False}
    ]


def test_publishes_a_generated_photo(client, tg, db, now):
    full_setup(client, tg, db)
    img = client.post(
        "/api/v1/images/generate", json={"prompt": "كنافة", "ratio": "post", "style": "photo", "useBrand": False}
    )
    assert img.status_code == 200, img.text
    image_id = img.json()[0]["id"]
    tg.sent.clear()
    pid = _post(client, caption="كنافة طازة", image=f"image:{image_id}")
    now.advance(minutes=6)
    run_once(db)
    assert db.get(Post, pid).status == "published"
    assert tg.sent[0]["method"] == "sendPhoto" and tg.sent[0]["multipart"] and tg.sent[0]["text"] == "كنافة طازة"


def test_caption_limit(client, tg, db, now):
    full_setup(client, tg, db)
    long_caption = "ك" * 1100
    img = client.post(
        "/api/v1/images/generate", json={"prompt": "كنافة", "ratio": "post", "style": "photo", "useBrand": False}
    ).json()[0]["id"]
    r = client.post(
        "/api/v1/posts",
        json={
            "caption": long_caption,
            "imageUrl": f"image:{img}",
            "scheduledAt": (now() + timedelta(minutes=5)).isoformat(),
        },
    )
    assert r.status_code == 422 and r.json()["error"]["code"] == "caption_too_long"
    _post(client, caption=long_caption)  # fine as a text post (4096)
    # A post saved before the rule (or edited elsewhere) is still refused at send time, without retries.
    pid = _post(client, caption="قصير")
    db.get(Post, pid).caption = "ك" * 5000
    db.commit()
    now.advance(minutes=6)
    run_once(db)
    post = db.get(Post, pid)
    assert post.status == "failed" and post.fail_reason == "too_long"


def test_rate_limit_waits_for_retry_after(client, tg, db, now):
    full_setup(client, tg, db)
    pid = _post(client)
    tg.next_error = {"code": 429, "description": "Too Many Requests: retry after 120", "params": {"retry_after": 120}}
    now.advance(minutes=6)
    run_once(db)
    post = db.get(Post, pid)
    assert post.status == "scheduled"
    job = db.scalar(select(Job).where(Job.type == "publish_post"))
    assert job.status == "queued" and (job.run_at - now()) >= timedelta(seconds=120)
    now.advance(seconds=60)
    run_once(db)
    assert db.get(Post, pid).status == "scheduled"  # not before Telegram's retry_after
    now.advance(seconds=70)
    run_once(db)
    db.expire_all()
    assert db.get(Post, pid).status == "published"
    assert sum(1 for m in tg.sent if m["chat_id"] == -1001234567890) == 1


def test_bot_removed_from_channel(client, tg, db, now):
    full_setup(client, tg, db)
    pid = _post(client)
    tg.admin.pop(-1001234567890)  # the owner removed the bot from the channel
    now.advance(minutes=6)
    run_once(db)
    post = db.get(Post, pid)
    assert post.status == "failed" and post.fail_reason == "bot_removed"
    st = client.get("/api/v1/integrations/telegram").json()
    assert st["ready"] is False and st["lastError"] == "bot_removed" and st["channel"]["ok"] is False
    # Telegram also tells us through my_chat_member.
    tg.admin[-1001234567890] = {"status": "administrator", "can_post_messages": True}
    assert client.post("/api/v1/integrations/telegram/channel", json={"channel": "@sara_channel"}).json()["ready"]
    tg.updates.append(
        {
            "update_id": 20,
            "my_chat_member": {
                "chat": {"id": -1001234567890, "type": "channel"},
                "new_chat_member": {"user": {"id": BOT_ID}, "status": "left"},
            },
        }
    )
    poll(db)
    assert client.get("/api/v1/integrations/telegram").json()["lastError"] == "bot_removed"


def test_timeout_after_sending_is_not_resent(client, tg, db, now):
    full_setup(client, tg, db)
    pid = _post(client)
    original = tg.handler

    def read_timeout(request):
        if request.url.path.endswith("/sendMessage"):
            original(request)  # Telegram got it...
            raise httpx.ReadTimeout("timed out", request=request)  # ...but the answer never came back
        return original(request)

    from app.telegram import api

    api.set_transport(httpx.MockTransport(read_timeout))
    now.advance(minutes=6)
    run_once(db)
    post = db.get(Post, pid)
    assert post.status == "failed" and post.fail_reason == "unknown_outcome"
    now.advance(hours=7)
    run_once(db)
    assert sum(1 for m in tg.sent if m["chat_id"] == -1001234567890) == 1


def test_disconnect_forgets_the_token(client, tg, db, now):
    full_setup(client, tg, db)
    assert client.delete("/api/v1/integrations/telegram").json() == {"ok": True}
    assert db.scalar(select(ChannelConnection)) is None
    assert client.get("/api/v1/integrations/telegram").json() == {"connected": False}
    pid = _post(client)
    now.advance(minutes=6)
    run_once(db)
    assert db.get(Post, pid).fail_reason == "not_connected"


def test_token_never_in_logs_errors_or_responses(client, tg, db, now, caplog):
    caplog.set_level(logging.DEBUG)
    full_setup(client, tg, db)
    texts = [client.get("/api/v1/integrations/telegram").text, client.post("/api/v1/integrations/telegram/test").text]
    pid = _post(client)
    tg.next_error = {"code": 500, "description": "Internal Server Error"}
    now.advance(minutes=6)
    run_once(db)
    from app.telegram import api

    def boom(request):
        raise httpx.ConnectError("connection refused", request=request)  # httpx puts the URL in some errors

    api.set_transport(httpx.MockTransport(boom))
    texts.append(client.post("/api/v1/integrations/telegram/test").text)
    texts.append(connect(client, token=OTHER_TOKEN).text)
    now.advance(hours=1)
    run_once(db)
    poll(db)
    jobs_errors = [j.last_error or "" for j in db.scalars(select(Job)).all()]
    everything = "\n".join(texts + jobs_errors + [caplog.text])
    for secret in (TOKEN, OTHER_TOKEN, TOKEN.split(":")[1], OTHER_TOKEN.split(":")[1]):
        assert secret not in everything
    assert "telegram" in caplog.text or caplog.records  # the logs were captured
    assert db.get(Post, pid).status in {"scheduled", "published"}
