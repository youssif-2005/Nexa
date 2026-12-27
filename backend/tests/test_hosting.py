import pytest
from fastapi.testclient import TestClient

from app.ai import config as aicfg
from app.core.config import Settings, get_settings


@pytest.fixture()
def hosted(app_env, monkeypatch):
    dist = app_env / "dist"
    (dist / "assets").mkdir(parents=True)
    (dist / "index.html").write_text("<html>app</html>")
    (dist / "assets" / "a-1.js").write_text("let a = 1")
    (app_env / "secret.txt").write_text("secret")
    monkeypatch.setenv("WEB_DIR", str(dist))
    monkeypatch.setenv("ENV", "production")
    monkeypatch.setenv("CLIENT_IP_HEADER", "x-real-ip")
    monkeypatch.setenv("AUTH_RATE_LIMIT_PER_MINUTE", "2")
    get_settings.cache_clear()
    from app.main import create_app

    with TestClient(create_app(), headers={"X-Requested-With": "nexa"}) as c:
        yield c


def test_serves_the_frontend_and_the_api(hosted):
    for page in ("/", "/app/create", "/login"):
        r = hosted.get(page)
        assert r.status_code == 200 and "app" in r.text and r.headers["cache-control"] == "no-cache"
    r = hosted.get("/assets/a-1.js")
    assert "javascript" in r.headers["content-type"] and "immutable" in r.headers["cache-control"]
    assert hosted.get("/api/v1/health").json()["ok"] is True


def test_unknown_api_and_assets_are_404_and_files_outside_stay_private(hosted):
    for path in ("/api/v1/nothing", "/api/v1/dev/ai-calls", "/assets/old.js"):
        assert hosted.get(path).status_code == 404
        assert "app" not in hosted.get(path).text
    assert "secret" not in hosted.get("/%2e%2e/secret.txt").text


def test_rate_limit_counts_each_visitor_alone(hosted):
    def login(ip):
        return hosted.post(
            "/api/v1/auth/login", json={"email": "a@b.co", "password": "wrong-pass"}, headers={"x-real-ip": ip}
        ).status_code

    assert [login("1.1.1.1") for _ in range(3)] == [401, 401, 429]
    assert login("2.2.2.2") == 401


def test_free_tier_in_production_only_when_allowed():
    base = {"env": "production", "ai_profile": "dev", "gemini_api_key": "g", "gemini_text_model": "x",
            "gemini_fallback_model": "", "anthropic_api_key": "", "ai_provider_override": ""}  # fmt: skip
    off = Settings(_env_file=None, **base)
    on = Settings(_env_file=None, **base, ai_free_tier_in_production=True)
    assert [m.key for m in aicfg.resolve_chain("content_post", off)] == ["fake"]
    assert [m.key for m in aicfg.resolve_chain("content_post", on)] == ["gemini_dev"]
    # The owner's product photos never go to the free tier, whatever the setting.
    assert [m.key for m in aicfg.resolve_chain("design_breakdown", on)] == ["fake"]


def test_serve_turns_on_the_worker_and_the_public_address(app_env, monkeypatch):
    import uvicorn

    from app.cli import serve

    # setenv then delenv: whatever serve() sets is removed again after the test.
    for name in ("WORKER_IN_API", "FRONTEND_URL"):
        monkeypatch.setenv(name, "x")
        monkeypatch.delenv(name)
    monkeypatch.setenv("RAILWAY_PUBLIC_DOMAIN", "minta.example")
    get_settings.cache_clear()
    monkeypatch.setattr(uvicorn, "run", lambda *a, **k: None)
    serve()
    s = get_settings()
    assert s.worker_in_api is True and s.frontend_url == "https://minta.example"
