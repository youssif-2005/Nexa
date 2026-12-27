"""Commands: `uv run nexa-dev`, `nexa-worker`, `nexa-migrate`, `nexa-seed`, `nexa-ai-smoke` (all with `uv run`)."""

from pathlib import Path

from app.core.config import BACKEND_DIR


def migrate() -> None:
    from alembic import command
    from alembic.config import Config

    command.upgrade(Config(str(Path(BACKEND_DIR) / "alembic.ini")), "head")


def dev() -> None:
    """Migrate, then run the API with auto-reload on http://localhost:8000."""
    import os

    import uvicorn

    migrate()
    os.environ.setdefault("WORKER_IN_API", "1")  # the job worker runs in the dev server (one process)
    uvicorn.run("app.main:app", host="127.0.0.1", port=8000, reload=True, reload_dirs=[str(Path(BACKEND_DIR) / "app")])


def serve() -> None:
    """The hosted site (Dockerfile): migrate, then one process with the API, the job worker and the built frontend.

    One process on purpose: SQLite, the rate limiter and the worker all expect it.
    """
    import logging
    import os

    import uvicorn

    domain = os.environ.get("RAILWAY_PUBLIC_DOMAIN")
    if domain:  # links in messages and the login callbacks point to the public address
        os.environ.setdefault("FRONTEND_URL", f"https://{domain}")
    os.environ.setdefault("WORKER_IN_API", "1")  # before migrate(): the settings are read once per process
    migrate()
    logging.getLogger().setLevel(logging.INFO)  # alembic.ini turns it down to warnings
    uvicorn.run("app.main:app", host="0.0.0.0", port=int(os.environ.get("PORT", "8080")))  # noqa: S104


def worker() -> None:
    """Run the job worker (publishing, missed posts). One process is enough for the MVP."""
    import logging

    from app.automation.worker import loop

    logging.basicConfig(level=logging.INFO)
    migrate()
    loop()


def seed() -> None:
    migrate()
    from app.seed.demo import seed_demo

    print(seed_demo())


def _image_smoke(s) -> None:
    """`nexa-ai-smoke --image`: one real picture from the configured IMAGE_PROVIDER (gemini_image or cloudflare),
    with a fixed demo prompt (no user data). Saves it under STORAGE_DIR/smoke/ and prints the model that answered.
    Never prints a key or token, only whether it is set.
    """
    from PIL import Image

    from app.core.errors import AppError
    from app.images.providers import NO_TEXT_SUFFIX, ImageJob, get_image_provider

    print(f"IMAGE_PROVIDER={s.image_provider}")
    if s.image_provider == "gemini_image":
        print(f"GEMINI_IMAGE_MODEL={s.gemini_image_model or '-'}")
        print("GEMINI_IMAGE_API_KEY is", "set" if s.gemini_image_api_key else "EMPTY")
    elif s.image_provider == "cloudflare":
        print(f"CLOUDFLARE_IMAGE_MODEL={s.cloudflare_image_model or '-'}")
        print("CLOUDFLARE_ACCOUNT_ID is", "set" if s.cloudflare_account_id else "EMPTY")
        print("CLOUDFLARE_API_TOKEN is", "set" if s.cloudflare_api_token else "EMPTY")
    else:
        print(
            "Set IMAGE_PROVIDER=gemini_image or IMAGE_PROVIDER=cloudflare in backend/.env (fake makes no real image)."
        )
        return
    prompt = f"A cup of iced latte on a wooden cafe table, soft morning light. Style: photo. {NO_TEXT_SUFFIX}"
    job = ImageJob(prompt=prompt, style="photo", width=1080, height=1920, seed=1, colors={})
    try:
        out = get_image_provider().generate(job)
    except AppError as e:
        print(f"failed: {e.code} {e.details}")
        return
    folder = s.storage_dir / "smoke"
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / f"{s.image_provider}_smoke.png"
    path.write_bytes(out.png)
    w, h = Image.open(path).size
    neurons = f" neurons={out.neurons:g}" if out.neurons is not None else ""
    print(f"ok: provider={s.image_provider} model={out.model} cost_usd={out.cost_usd:.4f}{neurons} "
          f"raw_size={w}x{h} (asked 9:16; the app crops to 1080x1920)")  # fmt: skip
    print(f"saved: {path.resolve()}")


def ai_smoke() -> None:
    """One real `smoke` call through the whole AI layer (routing, fallback, logging, caps).

    Uses the demo workspace (run `uv run nexa-seed` first). Prints which model answered and the cost.
    Never prints keys.
    """
    import sys

    sys.stdout.reconfigure(encoding="utf-8", errors="replace")  # Arabic replies on Windows consoles
    migrate()
    from sqlalchemy import select

    from app.ai.config import resolve_chain
    from app.ai.service import run_text
    from app.core.config import get_settings
    from app.core.errors import AppError
    from app.db.session import get_db
    from app.models import User
    from app.services.accounts import first_membership

    s = get_settings()
    if "--image" in sys.argv:
        _image_smoke(s)
        return
    print(f"AI_PROFILE={s.ai_profile} AI_PROVIDER_OVERRIDE={s.ai_provider_override or '-'}")
    print("chain:", " -> ".join(f"{m.key}({m.model_id})" for m in resolve_chain("smoke", s)))
    gen = get_db()
    db = next(gen)
    try:
        user = db.scalar(select(User).where(User.email == s.demo_user_email.lower()))
        if user is None:
            print("No demo account. Run `uv run nexa-seed` first.")
            return
        m = first_membership(db, user.id)
        try:
            r = run_text(db, task="smoke", workspace_id=m.workspace_id, user_id=user.id, inputs={})
        except AppError as e:
            print(f"failed: {e.code} {e.details}")
            return
        print(f"ok: provider={r.provider} model={r.model} cost_usd={r.cost_usd:.6f}")
        print("reply:", r.data.reply)
    finally:
        gen.close()


def sample_ads() -> None:
    """Renders sample product ads into a folder, with synthetic inputs only (no keys, no database, no network).

    Usage: uv run nexa-sample-ads [folder]   (default: samples/product_ads)
    """
    import sys

    from app.images import samples

    folder = sys.argv[1] if len(sys.argv) > 1 else "samples/product_ads"
    for path in samples.render_all(folder):
        print(path)
