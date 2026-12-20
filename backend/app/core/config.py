"""App settings. Every value can be set in backend/.env (see .env.example)."""

from functools import lru_cache
from pathlib import Path

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=BACKEND_DIR / ".env", env_file_encoding="utf-8", extra="ignore")

    env: str = "development"  # development | test | production
    database_url: str = f"sqlite:///{(BACKEND_DIR / 'nexa.db').as_posix()}"

    # Auth. jwt_secret MUST be set in .env (any long random string).
    jwt_secret: str = Field(default="", repr=False)
    access_ttl_minutes: int = 15
    refresh_ttl_days: int = 30
    reset_ttl_minutes: int = 30
    cookie_secure: bool = False
    auth_rate_limit_per_minute: int = 5

    # Where the browser app lives (CORS + links in reset emails).
    frontend_url: str = "http://localhost:5173"
    cors_origins: list[str] = ["http://localhost:5173", "http://127.0.0.1:5173"]

    # Files
    storage_dir: Path = BACKEND_DIR / "storage"
    outbox_dir: Path = BACKEND_DIR / "outbox"
    max_image_mb: int = 5
    max_data_file_mb: int = 10

    # Plans (decision C10): switch off to let every plan use every feature.
    plan_limits_enforced: bool = True

    # Providers (later phases). fake = no external calls.
    image_provider: str = "fake"
    ai_provider_override: str = ""

    # Demo account (seed). The password is read from .env, never hardcoded.
    demo_user_email: str = "kareem@benwhekaya.example"
    demo_user_password: str = Field(default="", repr=False)

    @field_validator("jwt_secret")
    @classmethod
    def _secret_long_enough(cls, v: str) -> str:
        if v and len(v) < 32:
            raise ValueError("JWT_SECRET must be at least 32 characters")
        return v

    @property
    def is_production(self) -> bool:
        return self.env == "production"


@lru_cache
def get_settings() -> Settings:
    s = Settings()
    if not s.jwt_secret:
        if s.is_production:
            raise RuntimeError("JWT_SECRET is not set")
        # Dev/test convenience: a per-process secret (sessions end when the server restarts).
        import secrets

        s.jwt_secret = secrets.token_urlsafe(48)
    return s
