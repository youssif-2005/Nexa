"""gemini_image provider (experimental): mocked Gemini API, no network."""

import io
import logging

import pytest
from google.genai import errors, types
from PIL import Image
from sqlalchemy import select

from app.models import AiCall, CreditAccount
from tests.conftest import BRAND, BUSINESS, signup

KEY = "AIzaTEST-image-key-do-not-print-0123456789"
REQ = {"prompt": "كوباية سبانش لاتيه على ترابيزة خشب", "ratio": "story", "style": "photo", "useBrand": True}


def png(w=768, h=1344, color=(120, 80, 40)) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (w, h), color).save(buf, "PNG")
    return buf.getvalue()


def image_response(data: bytes) -> types.GenerateContentResponse:
    part = types.Part(inline_data=types.Blob(data=data, mime_type="image/png"))
    return types.GenerateContentResponse(
        candidates=[types.Candidate(content=types.Content(role="model", parts=[part]), finish_reason="STOP")],
        model_version="gemini-test-image-001",
    )


class FakeGemini:
    def __init__(self):
        self.calls: list[dict] = []
        self.plan: list = []  # each: a response, or an exception to raise

    def __call__(self, prompt, ratio):
        self.calls.append({"prompt": prompt, "ratio": ratio})
        step = self.plan.pop(0) if self.plan else image_response(png())
        if isinstance(step, Exception):
            raise step
        return step


@pytest.fixture()
def gem(app_env, monkeypatch):
    monkeypatch.setenv("IMAGE_PROVIDER", "gemini_image")
    monkeypatch.setenv("GEMINI_IMAGE_API_KEY", KEY)
    monkeypatch.setenv("GEMINI_IMAGE_MODEL", "gemini-3.1-flash-lite-image")
    from app.core.config import get_settings
    from app.images import providers
    from app.images.gemini import GeminiImageProvider

    get_settings.cache_clear()
    providers.reset_image_providers()
    fake = FakeGemini()
    monkeypatch.setattr(GeminiImageProvider, "_call", lambda self, prompt, ratio: fake(prompt, ratio))
    yield fake
    providers.reset_image_providers()


@pytest.fixture()
def owner(client, gem):
    signup(client)
    client.put("/api/v1/brand-kit", json=BRAND)
    client.put("/api/v1/business-profile", json=BUSINESS)
    return client


def used(c):
    return c.get("/api/v1/credits").json()["used"]


def calls(app_env):
    from app.db.session import get_db

    gen = get_db()
    db = next(gen)
    rows = db.scalars(select(AiCall).where(AiCall.task == "image_ad")).all()
    gen.close()
    return rows


def test_generates_crops_to_ratio_and_logs(owner, gem, app_env):
    r = owner.post("/api/v1/images/generate", json=REQ)
    assert r.status_code == 200, r.text
    imgs = r.json()
    assert len(imgs) == 4 and len(gem.calls) == 4
    assert all(c["ratio"] == "9:16" for c in gem.calls)
    assert all(c["prompt"].endswith("no text, no letters, no words, no logos, no watermark") for c in gem.calls)
    base = Image.open(io.BytesIO(owner.get(imgs[0]["baseUrl"]).content))
    final = Image.open(io.BytesIO(owner.get(imgs[0]["url"]).content))
    assert base.size == (1080, 1920) and final.size == (1080, 1920)  # 768x1344 cropped/scaled exactly
    assert used(owner) == 2
    rows = calls(app_env)
    assert len(rows) == 4 and all(c.ok and c.provider == "gemini_image" for c in rows)
    assert rows[0].model == "gemini-test-image-001" and rows[0].cost_usd == pytest.approx(0.067)  # verified price


def test_cover_and_post_ratios(owner, gem):
    for ratio, asked, size in (("post", "1:1", (1080, 1080)), ("cover", "16:9", (1920, 1080))):
        gem.calls.clear()
        gem.plan = [image_response(png(1024, 1024))] * 4  # the model ignored the ratio: crop in code
        imgs = owner.post("/api/v1/images/generate", json={**REQ, "ratio": ratio}).json()
        assert gem.calls[0]["ratio"] == asked
        assert Image.open(io.BytesIO(owner.get(imgs[0]["baseUrl"]).content)).size == size


def test_model_without_aspect_setting_is_asked_again_and_cropped(owner, gem):
    bad = errors.ClientError(400, {"error": {"code": 400, "message": "Aspect ratio is not supported for this model"}})
    gem.plan = [bad, image_response(png(1024, 1024))] + [image_response(png())] * 3
    r = owner.post("/api/v1/images/generate", json=REQ)
    assert r.status_code == 200, r.text
    assert gem.calls[0]["ratio"] == "9:16" and gem.calls[1]["ratio"] is None


def _cand(parts, finish):
    return types.GenerateContentResponse(
        candidates=[types.Candidate(content=types.Content(parts=parts), finish_reason=finish)]
    )


BLOCKED = types.GenerateContentResponse(
    prompt_feedback=types.GenerateContentResponsePromptFeedback(block_reason="SAFETY")
)
QUOTA = errors.ClientError(
    429, {"error": {"code": 429, "message": "Resource exhausted", "status": "RESOURCE_EXHAUSTED"}}
)
OVERLOADED = errors.ServerError(503, {"error": {"code": 503, "message": "The model is overloaded"}})


@pytest.mark.parametrize(
    ("step", "code", "status"),
    [
        (BLOCKED, "image_blocked", 422),
        (_cand([], "IMAGE_SAFETY"), "image_blocked", 422),
        (QUOTA, "image_quota", 429),
        (OVERLOADED, "image_unavailable", 503),
        (_cand([types.Part(text="sorry")], "STOP"), "image_unavailable", 502),
    ],
)
def test_failures_have_arabic_messages_and_refund(owner, gem, app_env, step, code, status):
    gem.plan = [image_response(png()), step]  # the second image of the run fails
    r = owner.post("/api/v1/images/generate", json=REQ)
    assert r.status_code == status and r.json()["error"]["code"] == code
    assert "الكريديت ما اتحسبش" in r.json()["error"]["message"]
    assert used(owner) == 0  # refunded
    assert owner.get("/api/v1/images").json() == []  # nothing half-made is kept
    failed = [c for c in calls(app_env) if not c.ok]
    assert failed and failed[0].error_code.startswith(code) and failed[0].model == "gemini-3.1-flash-lite-image"


def test_not_configured_is_an_error_not_a_fake_image(client, app_env, monkeypatch):
    monkeypatch.setenv("IMAGE_PROVIDER", "gemini_image")
    monkeypatch.setenv("GEMINI_IMAGE_API_KEY", "")
    monkeypatch.setenv("GEMINI_IMAGE_MODEL", "gemini-3.1-flash-lite-image")
    from app.core.config import get_settings
    from app.images import providers

    get_settings.cache_clear()
    providers.reset_image_providers()
    signup(client)
    r = client.post("/api/v1/images/generate", json=REQ)
    assert r.status_code == 503 and r.json()["error"]["code"] == "image_not_configured"
    assert used(client) == 0
    providers.reset_image_providers()


def test_usd_cap_stops_before_calling_the_model(owner, gem, app_env):
    from app.db.session import get_db

    gen = get_db()
    db = next(gen)
    acct = db.scalar(select(CreditAccount))
    acct.usd_cap_month, acct.usd_spent_month = 0.01, 0.02
    db.commit()
    gen.close()
    r = owner.post("/api/v1/images/generate", json=REQ)
    assert r.status_code == 402 and r.json()["error"]["code"] == "spend_cap"
    assert gem.calls == []


def test_key_never_in_logs_or_errors(owner, gem, caplog):
    caplog.set_level(logging.DEBUG)
    gem.plan = [errors.ClientError(403, {"error": {"code": 403, "message": f"API key not valid: {KEY}"}})]
    r = owner.post("/api/v1/images/generate", json=REQ)
    assert r.json()["error"]["code"] == "image_not_configured"
    assert KEY not in r.text and KEY not in caplog.text
    from app.core.config import get_settings

    assert KEY not in repr(get_settings())
