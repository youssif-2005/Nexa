# MINTA backend

FastAPI + SQLAlchemy + Alembic, managed with [uv](https://docs.astral.sh/uv/). Python 3.12.

## First run

```bash
cd backend
cp .env.example .env      # then fill JWT_SECRET and DEMO_USER_PASSWORD (see comments in the file)
uv sync --extra cutout    # --extra cutout adds the local background-removal model (rembg, about 300 MB with onnxruntime)
uv run nexa-seed          # runs migrations and creates the demo account (Kareem, "بن وحكاية", Business plan)
uv run nexa-dev           # migrations + API on http://127.0.0.1:8000 (auto reload)
```

Then start the frontend in another terminal (`cd web && npm run dev`) and open http://localhost:5173.
Vite proxies `/api` to the backend, so cookies stay same-origin.

## Commands

| Command | What |
| --- | --- |
| `uv run nexa-dev` | Apply migrations, run the API with reload |
| `uv run nexa-migrate` | Apply migrations only |
| `uv run nexa-seed` | Create the demo account (idempotent) |
| `uv run python -m app.admin_add you@example.com "Your name"` | Add the first admin of the site: prints a one-time link to choose a password. Later admins are added from `/admin/admins` |
| `uv run nexa-sample-ads [folder]` | Renders sample product ads from synthetic inputs into `samples/product_ads/` (no keys, no database) |
| `uv run nexa-ai-smoke` | One real call through the AI layer: prints the model chain, who answered, and the cost |
| `uv run pytest` | Tests (each run uses a temporary database) |
| `uv run ruff check app tests alembic` | Lint |
| `uv run alembic revision --autogenerate -m "..."` | New migration after a model change |

## Notes

- Database: SQLite file `backend/nexa.db` by default (`DATABASE_URL` to change it).
- Uploaded files go to `backend/storage/`; password reset emails are written to `backend/outbox/` (no email provider). Both are gitignored.
- API docs while running: http://127.0.0.1:8000/docs. Contract: `docs/API.md`.
- Secrets live only in `.env`. Never commit it.
- AI layer: `app/ai/` (see `docs/AI-LAYER.md`). Tests always use the fake provider, whatever `.env` holds.
- **Gemini free tier:** Google may use inputs to improve its products. Use it only with fake demo data.
