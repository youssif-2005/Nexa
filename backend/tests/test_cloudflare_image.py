"""cloudflare image provider (experimental): a fake Workers AI server, no network."""

import base64
import io
import json
import logging

import httpx
import pytest
from PIL import Image
from sqlalchemy import select

from app.models import AiCall
from tests.conftest import BRAND, BUSINESS, signup

TOKEN = "cf-test-token-DO-NOT-PRINT-abcdef0123456789"
ACCOUNT = "acc0123456789abcdef"
MODEL = "@cf/black-forest-labs/flux-1-schnell"
REQ = {"prompt": "كوباية سبانش لاتيه على ترابيزة خشب", "ratio": "story", "style": "photo", "useBrand": True}


def png(w=1024, h=1024, fmt="PNG") -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (w, h), (120, 80, 40)).save(buf, fmt)
    return buf.getvalue()


def ok_json(w=1024, h=1024, **extra):
    return httpx.Response(
        200, json={"success": True, "result": {"image": base64.b64encode(png(w, h)).decode(), **extra}}
    )


def cf_error(status, message, code=5000):
    return httpx.Response(
        status, json={"success": False, "errors": [{"code": code, "message": message}], "result": None}
    )


def parse_form(request: httpx.Request) -> dict:
    """Fields of a multipart/form-data body (text parts only)."""
    boundary = request.headers["content-type"].split("boundary=", 1)[1].encode()
    fields = {}
    for part in request.content.split(b"--" + boundary):
        if b"\r\n\r\n" not in part:
            continue
        head, value = part.split(b"\r\n\r\n", 1)
        name = head.split(b'name="', 1)[1].split(b'"', 1)[0].decode()
        fields[name] = value.rsplit(b"\r\n", 1)[0].decode()
    return fields


class FakeWorkersAI:
    def __init__(self):
        self.requests: list[dict] = []
        self.plan: list = []  # httpx.Response, Exception, or "sized" (honours width/height)
        self.require_multipart = False

    def handler(self, request: httpx.Request) -> httpx.Response:
        assert request.url.path == f"/client/v4/accounts/{ACCOUNT}/ai/run/{MODEL}"
        assert request.headers["authorization"] == f"Bearer {TOKEN}"
        if request.headers.get("content-type", "").startswith("multipart/form-data"):
            body = {"_multipart": True, **parse_form(request)}
        else:
            if self.require_multipart:
                self.requests.append({"_json_refused": True})
                return cf_error(400, "This model requires multipart form data input")
            body = json.loads(request.content)
        self.requests.append(body)
        step = self.plan.pop(0) if self.plan else "sized"
        if isinstance(step, Exception):
            raise step
        if step == "sized":
            return ok_json(int(body.get("width", 1024)), int(body.get("height", 1024)))
        return step


@pytest.fixture()
def cf(app_env, monkeypatch):
    monkeypatch.setenv("IMAGE_PROVIDER", "cloudflare")
    monkeypatch.setenv("CLOUDFLARE_ACCOUNT_ID", ACCOUNT)
    monkeypatch.setenv("CLOUDFLARE_API_TOKEN", TOKEN)
    monkeypatch.setenv("CLOUDFLARE_IMAGE_MODEL", MODEL)
    from app.core.config import get_settings
    from app.images import cloudflare, providers

    get_settings.cache_clear()
    providers.reset_image_providers()
    fake = FakeWorkersAI()
    cloudflare.set_transport(httpx.MockTransport(fake.handler))
    yield fake
    cloudflare.set_transport(None)
    providers.reset_image_providers()


@pytest.fixture()
def owner(client, cf):
    signup(client)
    client.put("/api/v1/brand-kit", json=BRAND)
    client.put("/api/v1/business-profile", json=BUSINESS)
    return client


def used(c):
    return c.get("/api/v1/credits").json()["used"]


def ai_calls():
    from app.db.session import get_db

    gen = get_db()
    db = next(gen)
    rows = db.scalars(select(AiCall).where(AiCall.task == "image_ad").order_by(AiCall.created_at)).all()
    gen.close()
    return rows


def size_of(client, url):
    return Image.open(io.BytesIO(client.get(url).content)).size


@pytest.mark.parametrize(
    ("ratio", "asked", "target"),
    [("post", (1024, 1024), (1080, 1080)), ("story", (576, 1024), (1080, 1920)), ("cover", (1024, 576), (1920, 1080))],
)
def test_closest_size_then_exact_target(owner, cf, ratio, asked, target):
    imgs = owner.post("/api/v1/images/generate", json={**REQ, "ratio": ratio}).json()
    assert len(imgs) == 4 and len(cf.requests) == 4
    assert (cf.requests[0]["width"], cf.requests[0]["height"]) == asked
    assert cf.requests[0]["prompt"].endswith("no text, no letters, no words, no logos, no watermark")
    assert size_of(owner, imgs[0]["baseUrl"]) == target and size_of(owner, imgs[0]["url"]) == target


def test_binary_response_and_neurons_logged(owner, cf):
    binary = httpx.Response(
        200, content=png(1024, 1024, "JPEG"), headers={"content-type": "image/jpeg", "cf-ai-neurons": "4.8"}
    )
    cf.plan = [binary, ok_json(usage={"neurons": 5})] + ["sized"] * 2
    r = owner.post("/api/v1/images/generate", json={**REQ, "ratio": "post"})
    assert r.status_code == 200, r.text
    rows = ai_calls()
    assert [c.provider for c in rows] == ["cloudflare"] * 4 and all(c.model == MODEL for c in rows)
    assert sorted(c.neurons for c in rows if c.neurons is not None) == [4.8, 5.0]
    # estimated cost at the paid rate ($0.011 per 1,000 neurons, unverified); 0 when no neurons are reported
    assert sorted(round(c.cost_usd, 7) for c in rows) == [
        0,
        0,
        round(4.8 * 0.011 / 1000, 7),
        round(5 * 0.011 / 1000, 7),
    ]
    assert used(owner) == 2


def test_model_without_size_options_is_asked_again_and_cropped(owner, cf):
    cf.plan = [cf_error(400, "Type mismatch: additionalProperties 'width' is not allowed"), ok_json(1024, 1024)] + [
        "sized"
    ] * 3
    imgs = owner.post("/api/v1/images/generate", json=REQ).json()
    assert "width" in cf.requests[0] and "width" not in cf.requests[1]
    assert size_of(owner, imgs[0]["baseUrl"]) == (1080, 1920)  # square cropped to 9:16


@pytest.mark.parametrize(
    ("step", "code", "status"),
    [
        (cf_error(429, "Too many requests"), "image_quota", 429),
        (cf_error(400, "You have used up your daily free allocation of 10,000 neurons", 4006), "image_quota", 429),
        (cf_error(400, "NSFW content detected in the output", 3030), "image_blocked", 422),
        (cf_error(500, "Internal server error"), "image_unavailable", 503),
        (cf_error(503, "Upstream service unavailable"), "image_unavailable", 503),
        (httpx.Response(200, json={"success": True, "result": {}}), "image_unavailable", 502),
        (httpx.ConnectError("connection refused"), "image_unavailable", 503),
        (cf_error(401, "Authentication error", 10000), "image_not_configured", 503),
    ],
)
def test_failures_have_arabic_messages_and_refund(owner, cf, step, code, status):
    cf.plan = ["sized", step]
    r = owner.post("/api/v1/images/generate", json=REQ)
    assert r.status_code == status and r.json()["error"]["code"] == code
    assert r.json()["error"]["message"] and "Workers" not in r.json()["error"]["message"]
    assert used(owner) == 0 and owner.get("/api/v1/images").json() == []
    failed = [c for c in ai_calls() if not c.ok]
    assert failed and failed[0].error_code.startswith(code) and failed[0].model == MODEL


def test_not_configured_is_an_error_not_a_fake_image(client, app_env, monkeypatch):
    monkeypatch.setenv("IMAGE_PROVIDER", "cloudflare")
    monkeypatch.setenv("CLOUDFLARE_ACCOUNT_ID", "")
    monkeypatch.setenv("CLOUDFLARE_API_TOKEN", "")
    from app.core.config import get_settings
    from app.images import providers

    get_settings.cache_clear()
    providers.reset_image_providers()
    signup(client)
    r = client.post("/api/v1/images/generate", json=REQ)
    assert r.status_code == 503 and r.json()["error"]["code"] == "image_not_configured"
    assert used(client) == 0
    providers.reset_image_providers()


def test_token_never_in_logs_errors_or_repr(owner, cf, caplog):
    caplog.set_level(logging.DEBUG)
    cf.plan = [cf_error(403, f"Invalid token {TOKEN}")]
    r = owner.post("/api/v1/images/generate", json=REQ)
    assert r.json()["error"]["code"] == "image_not_configured"
    from app.core.config import get_settings
    from app.images.providers import get_image_provider

    assert TOKEN not in r.text and TOKEN not in caplog.text
    assert TOKEN not in repr(get_settings()) and TOKEN not in repr(get_image_provider())


def test_flux2_models_get_multipart_form_data(owner, cf, monkeypatch):
    monkeypatch.setenv("CLOUDFLARE_IMAGE_MODEL", "@cf/black-forest-labs/flux-2-klein-9b")
    from app.core.config import get_settings
    from app.images import providers

    get_settings.cache_clear()
    providers.reset_image_providers()
    global MODEL
    old, MODEL = MODEL, "@cf/black-forest-labs/flux-2-klein-9b"
    try:
        imgs = owner.post("/api/v1/images/generate", json={**REQ, "ratio": "cover"}).json()
    finally:
        MODEL = old
    req = cf.requests[0]
    assert req["_multipart"] and req["width"] == "1024" and req["height"] == "576"
    assert req["prompt"].endswith("no text, no letters, no words, no logos, no watermark")
    assert size_of(owner, imgs[0]["baseUrl"]) == (1920, 1080)  # base64 output, resized to the target


def test_json_refused_as_multipart_is_sent_again_as_a_form(owner, cf):
    cf.require_multipart = True
    r = owner.post("/api/v1/images/generate", json=REQ)
    assert r.status_code == 200, r.text
    assert cf.requests[0] == {"_json_refused": True} and cf.requests[1]["_multipart"]
    assert all(q.get("_multipart") for q in cf.requests[1:])  # remembered for the rest of the run
    assert len(cf.requests) == 5
