"""Commands: `uv run nexa-dev`, `uv run nexa-migrate`, `uv run nexa-seed`."""

from pathlib import Path

from app.core.config import BACKEND_DIR


def migrate() -> None:
    from alembic import command
    from alembic.config import Config

    command.upgrade(Config(str(Path(BACKEND_DIR) / "alembic.ini")), "head")


def dev() -> None:
    """Migrate, then run the API with auto-reload on http://localhost:8000."""
    import uvicorn

    migrate()
    uvicorn.run("app.main:app", host="127.0.0.1", port=8000, reload=True, reload_dirs=[str(Path(BACKEND_DIR) / "app")])


def seed() -> None:
    migrate()
    from app.seed.demo import seed_demo

    print(seed_demo())
