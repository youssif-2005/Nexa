import io

import pytest
from fastapi.testclient import TestClient
from PIL import Image

H = {"X-Requested-With": "nexa"}


@pytest.fixture()
def app_env(tmp_path, monkeypatch):
    monkeypatch.setenv("ENV", "test")
    monkeypatch.setenv("DATABASE_URL", f"sqlite:///{(tmp_path / 'test.db').as_posix()}")
    monkeypatch.setenv("STORAGE_DIR", str(tmp_path / "storage"))
    monkeypatch.setenv("OUTBOX_DIR", str(tmp_path / "outbox"))
    monkeypatch.setenv("JWT_SECRET", "t" * 40)
    monkeypatch.setenv("AUTH_RATE_LIMIT_PER_MINUTE", "100")
    # Never call a real model from tests, whatever backend/.env holds.
    monkeypatch.setenv("AI_PROVIDER_OVERRIDE", "fake")
    monkeypatch.setenv("ANTHROPIC_API_KEY", "")
    monkeypatch.setenv("GEMINI_API_KEY", "")
    monkeypatch.setenv("AI_PROFILE", "dev")
    monkeypatch.setenv("AI_RETRY_BACKOFF_S", "0")
    monkeypatch.setenv("GEMINI_FALLBACK_MODEL", "")
    monkeypatch.setenv("AI_ENABLED", "true")
    monkeypatch.setenv("IMAGE_PROVIDER", "fake")  # never a real image model from tests
    monkeypatch.setenv("VIDEO_PROVIDER", "fake")
    monkeypatch.setenv("CUTOUT_PROVIDER", "basic")  # code-only cutout: no model download in tests
    from app.ai import config as aicfg
    from app.ai.providers import FakeProvider, reset_providers

    aicfg.reload()
    reset_providers()
    FakeProvider.script = {}
    from app.core import ratelimit
    from app.core.config import get_settings
    from app.db.session import reset_engine

    get_settings.cache_clear()
    reset_engine()
    ratelimit.reset()
    from app.images.providers import reset_image_providers

    reset_image_providers()
    from app.cli import migrate

    migrate()  # the real Alembic migrations, so they are tested too
    yield tmp_path
    reset_engine()
    get_settings.cache_clear()


@pytest.fixture()
def client(app_env):
    from app.main import create_app

    with TestClient(create_app(), headers=H) as c:
        yield c


@pytest.fixture()
def make_client(app_env):
    """Extra independent browsers (separate cookie jars)."""
    from app.main import create_app

    clients = []

    def _make():
        c = TestClient(create_app(), headers=H)
        clients.append(c)
        return c

    yield _make
    for c in clients:
        c.close()


def signup(c, email="owner@example.com", password="secret123", name="Owner", plan=None):
    body = {"name": name, "email": email, "password": password}
    if plan:
        body["plan"] = plan
    r = c.post("/api/v1/auth/signup", json=body)
    assert r.status_code == 201, r.text
    return r.json()


def png_bytes(color=(107, 62, 38)) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (40, 40), color).save(buf, "PNG")
    return buf.getvalue()


BRAND = {
    "brand_name": "Test Cafe",
    "business_type": "cafe",
    "colors": {"primary": "#6B3E26", "secondary": "#F3E6D8", "accent": "#C8873A"},
    "fonts": {"heading": "Readex Pro", "body": "IBM Plex Sans Arabic"},
    "tone": "youthful",
    "language": "egyptian",
    "style": "warm",
    "logo_url": "generated:badge",
}

BUSINESS = {
    "name": "Test Cafe",
    "type": "cafe",
    "description": "coffee",
    "city": "Cairo",
    "offering": "products",
    "audience": {"ageRange": [18, 30], "interests": ["coffee"], "area": "downtown"},
    "goal": "sales",
    "competitors": [],
}
