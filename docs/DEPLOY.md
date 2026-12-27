# Hosting MINTA (the friends' trial)

One Railway service, built from the `Dockerfile` in the repo root: the API serves the built frontend and runs the job
worker in the same process (`nexa-serve`). The SQLite database and the uploads live on a volume mounted at `/data`.

## Settings on Railway

1. New project from the GitHub repo, branch `main`. The `Dockerfile` is found by itself.
2. Add a volume to the service, mount path `/data`. Without it, every deploy deletes the accounts and pictures.
3. Variables (Raw Editor): run `uv run --no-sync python scripts/railway_vars.py` in `backend/`. It writes `railway.local`
   in the repo root (git-ignored) from `backend/.env`, with new signing and encryption keys. Paste it, then delete it.
4. Settings > Networking > Generate Domain, then deploy again so the app knows its address.
5. Keep one replica, and keep serverless (sleep) off: the worker has to be awake to publish on time.

## What differs from a local run

- Text AI uses the Gemini free tier (`AI_FREE_TIER_IN_PRODUCTION=true`): testers must not enter real customers' data.
- Product cutout is `basic` (plain backgrounds): the AI cutout models need more memory than the trial server has.
- Reel videos use ffmpeg (installed in the image).
- No email provider: password reset links are only written to `/data/outbox`.
- Facebook is not set up there: the Meta app is in development mode. To turn it on, add the `META_*` variables and
  register `https://<domain>/api/v1/integrations/facebook/callback` in the Meta app.
- A Telegram bot can be read by one running copy of MINTA only: use a different bot locally and online.
