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

    # Hosting (docs/DEPLOY.md). web_dir: the built frontend, served by the API itself (one address, one service).
    web_dir: Path | None = None
    # The header where the host's proxy puts the visitor's real IP (Railway: x-real-ip). Empty = the socket address.
    # Set it only behind a proxy that always overwrites the header, or visitors could fake it.
    client_ip_header: str = ""

    # Files
    storage_dir: Path = BACKEND_DIR / "storage"
    outbox_dir: Path = BACKEND_DIR / "outbox"
    max_image_mb: int = 5
    style_screenshot_max_mb: int = 8  # phone screenshots are bigger than logos
    product_photo_max_mb: int = 15  # phone camera photos
    # Product cutout: "rembg" (local open-source model, install with `uv sync --extra cutout`) or "basic"
    # (code only: works for a product on a plain background; used in tests and when rembg is missing).
    cutout_provider: str = "rembg"
    cutout_model: str = "auto"  # auto: every downloaded model in AUTO_MODELS, the best mask wins
    # Product ads: Mode B (an AI scene around the product) is experimental, off unless a provider can edit images.
    product_ads_mode_b: bool = True  # the AI modes (ai_same, ai_scene); need a provider that takes references
    max_data_file_mb: int = 10
    # Data Analyst safety caps (decision P3C-CAPS): anything above fails with a clear reason.
    data_max_rows: int = 50_000
    data_max_columns: int = 60
    data_max_sheets: int = 20
    data_max_uncompressed_mb: int = 80
    data_max_zip_ratio: int = 200  # uncompressed / compressed, per entry over 1 MB
    data_max_zip_entries: int = 5_000
    data_parse_timeout_s: float = 15.0
    doc_max_chars: int = 200_000
    # Competitors (decision P3D-PASTE): pasted text only, never fetched.
    competitor_paste_max_chars: int = 6_000
    max_competitors: int = 5
    # Assistant (decision P3D-ASSIST-LIMITS)
    assistant_message_max_chars: int = 1_000
    assistant_history_messages: int = 10  # earlier messages sent to the model with each question
    assistant_history_chars: int = 600  # each earlier message is cut to this length
    assistant_max_messages: int = 200  # per conversation; then start a new chat
    assistant_per_minute: int = 15
    # Automation (Phase 4)
    worker_in_api: bool = False  # nexa-dev sets WORKER_IN_API=1 so the worker runs inside the dev server
    # Telegram (Phase 4b). The key encrypts bot tokens at rest (Fernet, 32 url-safe base64 bytes).
    telegram_token_encryption_key: str = ""
    telegram_api_base: str = "https://api.telegram.org"
    telegram_mode: str = "polling"  # polling (dev, the worker calls getUpdates) | webhook (production)
    public_base_url: str = ""  # https URL of this API, needed for webhook mode
    # Facebook Page publishing (Meta app with Facebook Login for Business). The secret never leaves the server;
    # page tokens are stored encrypted with telegram_token_encryption_key.
    meta_app_id: str = ""
    meta_app_secret: str = Field(default="", repr=False)
    meta_config_id: str = ""
    meta_graph_version: str = "v27.0"
    meta_graph_base: str = "https://graph.facebook.com"
    meta_dialog_base: str = "https://www.facebook.com"

    # Plans (decision C10): switch off to let every plan use every feature.
    plan_limits_enforced: bool = True

    # Image provider (decision C18): fake | gemini_image | cloudflare (the last two experimental).
    image_provider: str = "fake"
    # gemini_image: its own key (may hold the same value as GEMINI_API_KEY) and model id. Never logged.
    gemini_image_api_key: str = Field(default="", repr=False)
    gemini_image_model: str = ""
    gemini_image_timeout_s: float = 90.0
    # cloudflare: Workers AI REST API (experimental). The token is never logged or returned.
    cloudflare_account_id: str = ""
    cloudflare_api_token: str = Field(default="", repr=False)
    cloudflare_image_model: str = ""  # e.g. @cf/black-forest-labs/flux-1-schnell
    # auto = multipart for FLUX.2 models (their schema says so), JSON for the others; or force json | multipart.
    cloudflare_image_input: str = "auto"
    cloudflare_image_timeout_s: float = 90.0
    cloudflare_api_base: str = "https://api.cloudflare.com/client/v4"

    # Reel videos: standard = made in code from the business's own pictures; fake = a marked sample (tests).
    # A paid video model is one more class in app/videos/providers.py.
    video_provider: str = "standard"

    # AI layer (docs/AI-LAYER.md). Keys live only here (from .env) and are never logged or returned.
    anthropic_api_key: str = Field(default="", repr=False)
    gemini_api_key: str = Field(default="", repr=False)
    anthropic_main_model: str = "claude-sonnet-5-5"
    anthropic_light_model: str = "claude-haiku-5-5"
    gemini_text_model: str = ""  # a free-tier model id from Google AI Studio (decision C19)
    gemini_fallback_model: str = ""  # a second free-tier model, tried when the first is overloaded
    # dev = every text task goes to gemini_dev first, haiku as fallback; demo = the routing table.
    ai_profile: str = "dev"
    # "fake" forces every task to the fake provider (tests, working with no keys).
    ai_provider_override: str = ""
    # The Gemini free tier is off when ENV=production, because Google may use its inputs. true = allow it there too:
    # only for the friends' trial (decision DEPLOY-GEMINI), never with real customers' data.
    ai_free_tier_in_production: bool = False
    ai_enabled: bool = True  # kill switch: false = every AI call fails fast, nothing is spent
    ai_global_usd_cap_month: float = 10.0  # whole app, all workspaces
    ai_retry_backoff_s: float = 1.0  # unit for the retry delays below (0 = no waiting, used by tests)
    ai_retry_delays: str = "1,3"  # seconds before each retry of the same model on a transient error

    # Demo account (seed). The password is read from .env, never hardcoded.
    demo_user_email: str = "kareem@benwhekaya.example"
    demo_user_password: str = Field(default="", repr=False)

    @field_validator("jwt_secret")
    @classmethod
    def _secret_long_enough(cls, v: str) -> str:
        if v and len(v) < 32:
            raise ValueError("JWT_SECRET must be at least 32 characters")
        return v

    @field_validator("ai_profile")
    @classmethod
    def _profile(cls, v: str) -> str:
        if v not in ("dev", "demo"):
            raise ValueError("AI_PROFILE must be dev or demo")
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
