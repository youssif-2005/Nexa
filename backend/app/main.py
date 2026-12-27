import logging
import uuid
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware

from app.api.routes import (
    account,
    admin,
    analyst,
    assistant,
    auth,
    brand,
    chatbot,
    competitors,
    content,
    credits,
    dev,
    facebook,
    files,
    images,
    occasions,
    onboarding,
    posts,
    products,
    public,
    style,
    support,
    telegram,
    videos,
)
from app.core.config import get_settings
from app.core.errors import install_error_handlers

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")


@asynccontextmanager
async def lifespan(app: FastAPI):
    stop = None
    if get_settings().worker_in_api:  # local dev only: one command runs the API and the job worker
        from app.automation.worker import start_in_thread

        stop = start_in_thread()
    yield
    if stop:
        stop.set()


class _RedactOAuth(logging.Filter):
    """The Facebook callback carries a one-time login code in its query: keep it out of the access log."""

    def filter(self, record: logging.LogRecord) -> bool:
        args = record.args
        if isinstance(args, tuple) and len(args) >= 3 and isinstance(args[2], str) and "/facebook/callback" in args[2]:
            record.args = (*args[:2], args[2].split("?", 1)[0] + "?<redacted>", *args[3:])
        return True


logging.getLogger("uvicorn.access").addFilter(_RedactOAuth())


def create_app() -> FastAPI:
    s = get_settings()
    app = FastAPI(
        lifespan=lifespan,
        title="MINTA API",
        version="0.1.0",
        docs_url=None if s.is_production else "/docs",
        openapi_url=None if s.is_production else "/openapi.json",
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=s.cors_origins,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
        allow_headers=["Content-Type", "X-Requested-With", "X-Workspace-Id", "Accept-Language"],
    )

    @app.middleware("http")
    async def request_id(request: Request, call_next):
        request.state.request_id = f"req_{uuid.uuid4().hex[:12]}"
        response = await call_next(request)
        response.headers["X-Request-Id"] = request.state.request_id
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("Referrer-Policy", "same-origin")
        return response

    free_tier_on = not s.is_production or s.ai_free_tier_in_production
    if s.gemini_api_key and s.ai_provider_override != "fake" and free_tier_on:
        logging.getLogger("nexa.ai").warning(
            "Gemini free tier is on: Google may use these inputs to improve its products. "
            "Use only fake demo data with it."
        )

    install_error_handlers(app)
    for r in (
        public.router,
        auth.router,
        account.router,
        brand.router,
        onboarding.router,
        files.router,
        credits.router,
        content.router,
        images.router,
        videos.router,
        analyst.router,
        competitors.router,
        assistant.router,
        posts.router,
        telegram.router,
        occasions.router,
        facebook.router,
        chatbot.router,
        support.router,
        style.router,
        products.router,
        admin.public,
        admin.router,
    ):
        app.include_router(r, prefix="/api/v1")
    if not s.is_production:
        app.include_router(dev.router, prefix="/api/v1")  # /api/v1/dev/ai-calls
    if s.web_dir:
        from app.web import mount_web

        mount_web(app, s.web_dir)  # last: it answers every address the API does not
    return app


app = create_app()
