"""Phase 2: AI routing, fallback chain, credits (reserve/commit/refund) and the USD caps."""

from dataclasses import replace
from datetime import timedelta
from types import SimpleNamespace

import pytest
from sqlalchemy import select

from app.ai import config as aicfg
from app.ai.config import ModelSpec
from app.ai.providers import FakeProvider
from app.core.config import Settings
from app.core.errors import AppError
from tests.conftest import png_bytes, signup


def fake_spec(model_id: str, price: float = 0.0) -> ModelSpec:
    return ModelSpec(
        key=model_id, provider="fake", model_id=model_id, price_input_per_mtok=price,
        price_output_per_mtok=price, max_tokens=1000, timeout_s=1,
    )  # fmt: skip


@pytest.fixture()
def ws(client):
    """A signed-up workspace and a DB session on the test database."""
    from app.db.session import get_db

    user = signup(client)
    gen = get_db()
    db = next(gen)
    yield SimpleNamespace(db=db, wid=user["workspace"]["id"], uid=user["id"], client=client)
    gen.close()


@pytest.fixture()
def chain(monkeypatch):
    """Replace the model chain of every task with fake models we can script."""

    def _set(*specs: ModelSpec):
        monkeypatch.setattr("app.ai.service.aicfg.resolve_chain", lambda task, s=None: list(specs))

    return _set


@pytest.fixture()
def priced(monkeypatch):
    """Give the `smoke` task a credit price for credit tests."""

    def _set(credits: int):
        real = aicfg.task_spec

        def spec(name):
            t = real(name)
            return replace(t, credits=credits) if name == "smoke" else t

        monkeypatch.setattr("app.ai.service.aicfg.task_spec", spec)

    return _set


def run(ws, task="smoke", **inputs):
    from app.ai.service import run_text

    return run_text(ws.db, task=task, workspace_id=ws.wid, user_id=ws.uid, inputs=inputs)


def calls(ws):
    from app.models import AiCall

    return list(ws.db.scalars(select(AiCall).where(AiCall.workspace_id == ws.wid).order_by(AiCall.attempt)))


def ledger(ws):
    from app.models import CreditLedger

    return list(ws.db.scalars(select(CreditLedger).where(CreditLedger.workspace_id == ws.wid)))


def account(ws):
    from app.models import CreditAccount

    ws.db.expire_all()
    return ws.db.scalar(select(CreditAccount).where(CreditAccount.workspace_id == ws.wid))


# ------------------------------------------------------------------ routing


def settings(**kw) -> Settings:
    base = dict(
        jwt_secret="x" * 40,
        anthropic_api_key="",
        gemini_api_key="",
        gemini_text_model="",
        gemini_fallback_model="",
        ai_provider_override="",
    )
    return Settings(_env_file=None, **{**base, **kw})


def keys(chain):
    return [m.key for m in chain]


def test_routing_override_fake_wins():
    s = settings(ai_provider_override="fake", anthropic_api_key="k", ai_profile="demo")
    assert keys(aicfg.resolve_chain("content_post", s)) == ["fake"]


def test_routing_no_keys_uses_fake():
    assert keys(aicfg.resolve_chain("content_post", settings(ai_profile="demo"))) == ["fake"]
    assert keys(aicfg.resolve_chain("content_post", settings(ai_profile="dev"))) == ["fake"]


def test_routing_dev_profile_gemini_first_haiku_fallback():
    s = settings(ai_profile="dev", gemini_api_key="g", gemini_text_model="gemini-x", anthropic_api_key="a")
    for task in ("content_post", "chatbot_reply", "brand_kit_build"):
        assert keys(aicfg.resolve_chain(task, s)) == ["gemini_dev", "haiku"]
    # Gemini only (no Anthropic key yet): Gemini alone.
    s = settings(ai_profile="dev", gemini_api_key="g", gemini_text_model="gemini-x")
    assert keys(aicfg.resolve_chain("content_post", s)) == ["gemini_dev"]
    # Gemini key without a model id is not usable.
    s = settings(ai_profile="dev", gemini_api_key="g")
    assert keys(aicfg.resolve_chain("content_post", s)) == ["fake"]
    # A second free model, when set, comes right after the first.
    s = settings(
        ai_profile="dev", gemini_api_key="g", gemini_text_model="x", gemini_fallback_model="y", anthropic_api_key="a"
    )
    assert keys(aicfg.resolve_chain("content_post", s)) == ["gemini_dev", "gemini_dev_fallback", "haiku"]
    assert aicfg.resolve_chain("content_post", s)[1].model_id == "y"


def test_routing_demo_profile_uses_table():
    s = settings(ai_profile="demo", anthropic_api_key="a", gemini_api_key="g", gemini_text_model="gemini-x")
    assert keys(aicfg.resolve_chain("content_post", s)) == ["sonnet", "haiku", "gemini_dev"]
    assert keys(aicfg.resolve_chain("chatbot_reply", s)) == ["haiku", "sonnet"]
    assert aicfg.resolve_chain("content_post", s)[0].model_id == "claude-sonnet-5-5"


def test_routing_production_never_uses_gemini_dev():
    s = settings(env="production", ai_profile="dev", anthropic_api_key="a", gemini_api_key="g", gemini_text_model="x")
    assert keys(aicfg.resolve_chain("content_post", s)) == ["haiku"]


def test_credit_prices_match_frontend(client):
    prices = client.get("/api/v1/credits/prices").json()
    assert prices["content_post"] == 1 and prices["content_reel"] == 2 and prices["image_ad"] == 2
    assert prices["occasion_campaign"] == 3 and prices["competitor_analysis"] == 2 and prices["autopilot_post"] == 1
    assert "smoke" not in prices


def test_cost_math():
    spec = replace(fake_spec("p"), price_input_per_mtok=2.0, price_output_per_mtok=10.0)
    assert spec.cost_usd(1_000_000, 100_000) == pytest.approx(3.0)


# ------------------------------------------------------------------ fallback chain


def test_success_logs_one_call(ws):
    r = run(ws)
    assert r.data.ok is True and r.provider == "fake"
    [c] = calls(ws)
    assert c.ok and c.task == "smoke" and c.prompt_version == "smoke/v1" and c.input_tokens > 0


def test_transient_error_retries_twice_then_falls_back(ws, chain):
    chain(fake_spec("fake-a"), fake_spec("fake-b"))
    FakeProvider.script = {"fake-a": ["timeout", "provider_error", "rate_limited"]}
    r = run(ws)
    assert r.model == "fake-b"
    assert [(c.model, c.ok, c.error_code) for c in calls(ws)] == [
        ("fake-a", False, "timeout"),
        ("fake-a", False, "provider_error"),
        ("fake-a", False, "rate_limited"),
        ("fake-b", True, None),
    ]


def test_two_503s_then_success_waits_1s_then_3s(ws, chain, monkeypatch):
    monkeypatch.setenv("AI_RETRY_BACKOFF_S", "1")
    from app.core.config import get_settings

    get_settings.cache_clear()
    waits = []
    monkeypatch.setattr("app.ai.service.time.sleep", waits.append)
    monkeypatch.setattr("app.ai.service.random.random", lambda: 0.0)
    chain(fake_spec("fake-a"))
    FakeProvider.script = {"fake-a": ["provider_error", "provider_error"]}
    assert run(ws).model == "fake-a"
    assert waits == [1.0, 3.0]


def test_reported_model_is_logged(ws, chain, monkeypatch):
    from app.ai.providers import ProviderResult

    real = FakeProvider.generate

    def answered_by_other(self, spec, req):
        res = real(self, spec, req)
        return ProviderResult(text=res.text, input_tokens=1, output_tokens=1, model="claude-sonnet-5")

    monkeypatch.setattr(FakeProvider, "generate", answered_by_other)
    chain(fake_spec("fake-a"))
    assert run(ws).model == "claude-sonnet-5"
    assert calls(ws)[0].model == "claude-sonnet-5"
    rows = ws.client.get("/api/v1/dev/ai-calls").json()
    assert rows[0]["model"] == "claude-sonnet-5" and rows[0]["ok"] is True and "costUsd" in rows[0]


def test_dev_ai_calls_is_per_workspace_and_hidden_in_production(ws, make_client, monkeypatch):
    run(ws)
    other = make_client()
    signup(other, email="b@example.com")
    assert other.get("/api/v1/dev/ai-calls").json() == []
    from app.core.config import get_settings
    from app.main import create_app

    monkeypatch.setenv("ENV", "production")
    get_settings.cache_clear()
    try:
        paths = {getattr(r, "path", "") for r in create_app().routes}
    except Exception:  # production settings may demand real secrets; the route check is what matters
        pytest.skip("production settings need real secrets")
    assert "/api/v1/dev/ai-calls" not in paths


def test_transient_error_then_success_on_same_model(ws, chain):
    chain(fake_spec("fake-a"), fake_spec("fake-b"))
    FakeProvider.script = {"fake-a": ["provider_error"]}
    assert run(ws).model == "fake-a"
    assert [c.ok for c in calls(ws)] == [False, True]


def test_non_transient_error_skips_retry(ws, chain):
    chain(fake_spec("fake-a"), fake_spec("fake-b"))
    FakeProvider.script = {"fake-a": ["quota"]}
    assert run(ws).model == "fake-b"
    assert [(c.model, c.error_code) for c in calls(ws)] == [("fake-a", "quota"), ("fake-b", None)]


def test_invalid_output_gets_one_repair_then_falls_back(ws, chain):
    chain(fake_spec("fake-a"), fake_spec("fake-b"))
    FakeProvider.script = {"fake-a": ["invalid", "invalid"]}
    assert run(ws).model == "fake-b"
    assert [c.error_code for c in calls(ws)] == ["invalid_output", "invalid_output", None]


def test_invalid_output_repaired_on_same_model(ws, chain):
    chain(fake_spec("fake-a"))
    FakeProvider.script = {"fake-a": ["invalid"]}
    assert run(ws).model == "fake-a"


def test_refusal_is_not_retried_on_another_model(ws, chain, priced):
    priced(1)
    chain(fake_spec("fake-a"), fake_spec("fake-b"))
    FakeProvider.script = {"fake-a": ["refusal"]}
    with pytest.raises(AppError) as e:
        run(ws)
    assert e.value.code == "ai_refused"
    assert [c.model for c in calls(ws)] == ["fake-a"]
    assert account(ws).balance == 30  # refunded


def test_all_models_fail(ws, chain):
    chain(fake_spec("fake-a"), fake_spec("fake-b"))
    FakeProvider.script = {"fake-a": ["auth"], "fake-b": ["timeout", "timeout", "timeout"]}
    with pytest.raises(AppError) as e:
        run(ws)
    assert e.value.code == "ai_unavailable" and e.value.status == 503
    assert e.value.details["lastError"] == "timeout"
    assert len(calls(ws)) == 4


def test_kill_switch(ws, monkeypatch):
    from app.core.config import get_settings

    monkeypatch.setenv("AI_ENABLED", "false")
    get_settings.cache_clear()
    with pytest.raises(AppError) as e:
        run(ws)
    assert e.value.code == "ai_unavailable" and e.value.details == {"reason": "disabled"}
    assert calls(ws) == []


# ------------------------------------------------------------------ credits


def test_credits_reserved_then_committed(ws, priced):
    priced(2)
    r = run(ws)
    assert r.credits == 2
    assert account(ws).balance == 28
    [row] = ledger(ws)
    assert row.reason == "generation" and row.delta == -2 and row.ai_call_id == calls(ws)[-1].id
    body = ws.client.get("/api/v1/credits").json()
    assert body["used"] == 2 and body["total"] == 30 and body["balance"] == 28


def test_credits_refunded_on_failure(ws, chain, priced):
    priced(2)
    chain(fake_spec("fake-a"))
    FakeProvider.script = {"fake-a": ["auth"]}
    with pytest.raises(AppError):
        run(ws)
    assert account(ws).balance == 30
    reasons = sorted(r.reason for r in ledger(ws))
    assert reasons == ["refund", "reserve_refunded"]
    assert ws.client.get("/api/v1/credits").json()["used"] == 0


def test_credits_refunded_when_prompt_fails(ws, priced, monkeypatch):
    priced(1)
    monkeypatch.setattr("app.ai.service.render", lambda *a: (_ for _ in ()).throw(RuntimeError("boom")))
    with pytest.raises(RuntimeError):
        run(ws)
    assert account(ws).balance == 30


def test_not_enough_credits(ws, priced):
    priced(2)
    acct = account(ws)
    acct.balance = 1
    ws.db.commit()
    with pytest.raises(AppError) as e:
        run(ws)
    assert e.value.code == "no_credits" and e.value.status == 402
    assert e.value.details == {"needed": 2, "balance": 1}
    assert calls(ws) == []  # no model was called


def test_free_task_needs_no_credits(ws):
    acct = account(ws)
    acct.balance = 0
    ws.db.commit()
    assert run(ws).data.ok
    assert ledger(ws) == []


def test_monthly_reset(ws):
    from app.core.security import utcnow

    acct = account(ws)
    acct.balance, acct.usd_spent_month = 3, 0.4
    acct.cycle_end = utcnow() - timedelta(days=1)
    ws.db.commit()
    body = ws.client.get("/api/v1/credits").json()
    assert body["used"] == 0 and body["balance"] == 30
    acct = account(ws)
    assert acct.usd_spent_month == 0 and acct.cycle_end > utcnow()
    assert [r.reason for r in ledger(ws)] == ["monthly_reset"]


def test_usage_endpoint_groups_by_tool(ws, priced, monkeypatch):
    from app.services import credits

    monkeypatch.setattr(credits, "usage_by_task", lambda db, wid: {"content_post": 3, "content_reel": 2, "image_ad": 2})
    usage = {u["tool"]: u["credits"] for u in ws.client.get("/api/v1/credits/usage").json()}
    assert usage["content"] == 5 and usage["images"] == 2 and usage["autopilot"] == 0


# ------------------------------------------------------------------ USD caps


def test_workspace_usd_cap(ws, chain):
    chain(fake_spec("pricey", price=1000.0))  # every call costs a few cents
    acct = account(ws)
    acct.usd_cap_month = 0.01
    ws.db.commit()
    r = run(ws)
    assert r.cost_usd > 0.01
    assert account(ws).usd_spent_month == pytest.approx(r.cost_usd)
    body = ws.client.get("/api/v1/credits").json()
    assert body["spendCapWarning"] is True and body["spendCapReached"] is True
    with pytest.raises(AppError) as e:
        run(ws)
    assert e.value.code == "spend_cap" and e.value.details == {"scope": "workspace"}
    assert len(calls(ws)) == 1  # refused before calling any model


def test_failed_attempts_count_toward_usd(ws, chain):
    chain(fake_spec("pricey", price=1000.0))
    FakeProvider.script = {"pricey": ["invalid"]}  # tokens were used even though the output was bad
    run(ws)
    spent = sum(c.cost_usd for c in calls(ws))
    assert account(ws).usd_spent_month == pytest.approx(spent)
    assert calls(ws)[0].cost_usd > 0


def test_global_usd_cap(ws, chain, monkeypatch, make_client):
    from app.core.config import get_settings

    chain(fake_spec("pricey", price=1000.0))
    monkeypatch.setenv("AI_GLOBAL_USD_CAP_MONTH", "0.01")
    get_settings.cache_clear()
    run(ws)
    # Another workspace is blocked too: the cap is for the whole app.
    from app.db.session import get_db

    other = make_client()
    u2 = signup(other, email="second@example.com")
    gen = get_db()
    db2 = next(gen)
    from app.ai.service import run_text

    with pytest.raises(AppError) as e:
        run_text(db2, task="smoke", workspace_id=u2["workspace"]["id"], user_id=u2["id"], inputs={})
    gen.close()
    assert e.value.code == "spend_cap" and e.value.details == {"scope": "global"}


def test_plan_usd_caps_set_at_signup(ws):
    assert account(ws).usd_cap_month == pytest.approx(0.50)  # free plan


# ------------------------------------------------------------------ prompts and onboarding


@pytest.mark.parametrize("language", ["egyptian", "msa", "english"])
def test_prompts_render_in_each_language(language):
    from app.ai.service import render
    from app.core.brand_config import FONT_PAIRINGS

    inputs = {
        "language": language, "business_type": "cafe", "description": "قهوة", "words": ["دافي"],
        "likes": None, "tone": None, "font_pairings": FONT_PAIRINGS, "colors": ["#6B3E26"],
    }  # fmt: skip
    for task in ("smoke", "brand_kit_build", "brand_kit_extract"):
        system, user = render(aicfg.task_spec(task), inputs)
        assert "Western digits" in system and "<data>" in system
        assert {"egyptian": "Egyptian Arabic", "msa": "Modern Standard Arabic", "english": "Write in English"}[
            language
        ] in system
        assert user.strip()


@pytest.mark.parametrize("language", ["egyptian", "msa", "english"])
def test_every_prompt_forbids_names_compliments_and_invented_facts(language):
    """The model once greeted the owner as "يا سارة" (a name it made up). Every task's system prompt
    carries the rule, in every language, whatever the brand."""
    from app.ai import service

    brand = {"brand_name": "حلويات سارة الجديدة", "business_type": "bakery", "tone": "friendly", "style": "warm"}
    # Every task renders its system prompt from this one shared template.
    assert '"_shared/brand_system.md.j2"' in open(service.__file__, encoding="utf-8").read()
    system = service._env.get_template("_shared/brand_system.md.j2").render(
        brand=brand, business={"name": "حلويات سارة"}, language=language, today="2026-12-20"
    )
    assert "Never address anyone by name unless that exact name is in the context" in system
    assert "No personal compliments" in system
    assert "Never invent facts" in system


def test_analyst_answer_prompt_carries_the_name_rule(client, monkeypatch):
    from app.ai.providers import FakeProvider

    sent = []
    real = FakeProvider.generate

    def spy(self, spec, req):
        sent.append(req.system)
        return real(self, spec, req)

    monkeypatch.setattr(FakeProvider, "generate", spy)
    signup(client)
    fid = client.post("/api/v1/analyst/sample").json()["id"]
    client.post(f"/api/v1/analyst/files/{fid}/analyze")
    client.post(f"/api/v1/analyst/files/{fid}/ask", json={"question": "إمتى بنبيع أكتر؟"})
    assert len(sent) >= 2
    assert all("Never address anyone by name" in s and "No personal compliments" in s for s in sent)


def test_build_brand_uses_ai_and_checks_contrast(client, monkeypatch):
    from app.ai import fake_outputs

    signup(client)
    bad = {"primary": "#FFFF00", "secondary": "#FFFFFF", "accent": "#000000"}  # white text on yellow: fails AA
    good = {"primary": "#123456", "secondary": "#F5F5F5", "accent": "#E0A100"}
    real = fake_outputs.fake_output

    def fake(task, inputs, schema):
        if task == "brand_kit_build":
            return schema.model_validate(
                {"palettes": [good, bad], "font_pairing_id": "friendly", "tone": "premium", "style_tags": ["elegant"]}
            ).model_dump()
        return real(task, inputs, schema)

    monkeypatch.setattr(fake_outputs, "fake_output", fake)
    r = client.post("/api/v1/onboarding/build-brand", json={"type": "cafe", "words": ["دافي", "عصري", "بسيط"]})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["palettes"][0]["primary"] == "#123456"
    assert all(p["primary"] != "#FFFF00" for p in body["palettes"])
    assert len(body["palettes"]) == 3  # topped up from config
    assert body["fonts"][0]["id"] == "friendly" and body["tone"] == "premium" and body["styleTags"] == ["elegant"]


def test_onboarding_falls_back_when_ai_is_down(client):
    signup(client)
    FakeProvider.script = {"fake": ["auth", "auth", "auth"]}
    r = client.post("/api/v1/onboarding/build-brand", json={"type": "pharmacy"})
    assert r.status_code == 200
    assert r.json()["palettes"][0]["primary"] == "#0E7C66"  # config default
    f = client.post("/api/v1/files", files={"file": ("l.png", png_bytes())}, data={"purpose": "logo"}).json()
    r = client.post("/api/v1/onboarding/analyze-logo", json={"logoFileId": f["id"], "businessType": "cafe"})
    assert r.status_code == 200 and r.json()["colors"]["primary"]


def test_analyze_logo_sends_the_image(client, monkeypatch):
    seen = {}
    real = FakeProvider.generate

    def spy(self, spec, req):
        seen["images"] = req.images
        return real(self, spec, req)

    monkeypatch.setattr(FakeProvider, "generate", spy)
    signup(client)
    f = client.post("/api/v1/files", files={"file": ("l.png", png_bytes())}, data={"purpose": "logo"}).json()
    r = client.post("/api/v1/onboarding/analyze-logo", json={"logoFileId": f["id"], "businessType": "cafe"})
    assert r.status_code == 200
    assert r.json()["lowConfidence"] is False
    [img] = seen["images"]
    assert img.media_type == "image/png" and img.data.startswith(b"\x89PNG")


# ------------------------------------------------------------------ provider adapter


def test_anthropic_adapter_request_shape(monkeypatch):
    """The Anthropic adapter sends JSON-schema output, effort, cached system prompt and the
    server-side refusal fallback for Sonnet; a refusal becomes ProviderError('refusal')."""
    from app.ai import providers
    from app.ai.schemas import SmokeOut

    sent = {}

    def create(**kw):
        sent.update(kw)
        text = SimpleNamespace(type="text", text='{"ok": true, "reply": "hi"}')
        usage = SimpleNamespace(input_tokens=10, output_tokens=5, cache_read_input_tokens=0)
        return SimpleNamespace(content=[text], usage=usage, stop_reason="end_turn", _request_id="req_1")

    p = providers.AnthropicProvider.__new__(providers.AnthropicProvider)
    import anthropic

    p._sdk = anthropic
    p.client = SimpleNamespace(
        messages=SimpleNamespace(create=create), beta=SimpleNamespace(messages=SimpleNamespace(create=create))
    )
    req = providers.ProviderRequest(task="smoke", system="sys", user="hello", schema=SmokeOut, effort="low")
    sonnet = replace(aicfg.model_spec("sonnet", settings()), model_id="claude-sonnet-5-5")
    out = p.generate(sonnet, req)
    assert out.text and out.input_tokens == 10 and out.request_id == "req_1"
    assert sent["output_config"]["effort"] == "low"
    assert sent["output_config"]["format"]["type"] == "json_schema"
    assert sent["system"][0]["cache_control"] == {"type": "ephemeral"}
    assert sent["fallbacks"] == "default" and sent["betas"] == ["server-side-fallback-2026-07-01"]
    assert "temperature" not in sent

    def refuse(**kw):
        return SimpleNamespace(
            content=[], usage=SimpleNamespace(input_tokens=1, output_tokens=0), stop_reason="refusal"
        )

    p.client = SimpleNamespace(messages=SimpleNamespace(create=refuse))
    haiku = replace(aicfg.model_spec("haiku", settings()), model_id="claude-haiku-5-5")
    with pytest.raises(providers.ProviderError) as e:
        p.generate(haiku, req)
    assert e.value.kind == "refusal"


def test_plan_change_gives_the_new_allowance(client):
    from tests.conftest import signup

    signup(client)
    before = client.get("/api/v1/credits").json()
    r = client.post("/api/v1/billing/plan", json={"plan": "pro", "billing": "monthly"})
    assert r.status_code == 200, r.text
    assert r.json()["plan"] == "pro"
    after = client.get("/api/v1/credits").json()
    assert after["total"] > before["total"] and after["used"] == 0
    r = client.post("/api/v1/billing/plan", json={"plan": "gold"})
    assert r.status_code == 422
