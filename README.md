# MINTA

Arabic-first marketing platform for small businesses (graduation project). Project context: `CLAUDE.md`.

| Folder | What |
| --- | --- |
| `web/` | Frontend (Vite + React + TypeScript). See `web/README.md` |
| `backend/` | API (FastAPI + SQLite). See `backend/README.md` |
| `design-system/nexa/` | Design tokens and rules |
| `docs/` | Audit, API contract, data model, AI layer, automation, decisions |

## Run it locally

Needs Node 20+ and [uv](https://docs.astral.sh/uv/) (it installs Python 3.12 for you).

Terminal 1 (backend):

```bash
cd backend
cp .env.example .env   # PowerShell: Copy-Item .env.example .env ; then fill JWT_SECRET and DEMO_USER_PASSWORD
uv run nexa-seed       # first time only: creates the demo account
uv run nexa-dev        # http://127.0.0.1:8000
```

Terminal 2 (frontend):

```bash
cd web
npm install
npm run dev            # http://localhost:5173
```

Sign up with any email, or log in as the demo cafe owner (`DEMO_USER_EMAIL` / `DEMO_USER_PASSWORD` from `backend/.env`).
"Forgot password" links are written to `backend/outbox/`.

## AI (Phase 2)

The AI layer works with no keys at all: `AI_PROVIDER_OVERRIDE=fake` (the default in `.env.example`) answers every task with fixed sample outputs. To use real models, set `AI_PROVIDER_OVERRIDE=` (empty) and add keys in `backend/.env`:

- `AI_PROFILE=dev`: Gemini free tier first (`GEMINI_API_KEY` + `GEMINI_TEXT_MODEL`), Claude Haiku as fallback.
- `AI_PROFILE=demo`: Claude Sonnet / Haiku per task (`ANTHROPIC_API_KEY`), see `backend/app/ai/routing.yaml`.

> **Warning:** the Gemini free tier may use your inputs to improve Google's products. Use it only with fake demo data (the demo cafe and test accounts), never with a real customer's data.

Check which model answers and what it costs: `cd backend && uv run nexa-ai-smoke`. Every call is logged in the `ai_calls` table with its USD cost; each workspace has a monthly USD cap by plan and the whole app has `AI_GLOBAL_USD_CAP_MONTH`. `AI_ENABLED=false` switches all AI off.

## What is real and what is still mocked (Phase 3c)

Real (backend + database): sign up, login, logout, session refresh, forgot/reset password, onboarding (both paths, logo upload and color extraction, AI style/tone and palettes), Brand Kit and business profile, file uploads, plans and pricing data, credits balance and usage (the header counter and Settings usage), Content Studio (posts, ads, reels, hashtag sets, regenerate one card, saved library, hashtag suggestions in the post editor, topic ideas), Image Studio (runs of 4 in 3 ratios, the Arabic/English text and logo drawn on the image in code with the brand font, regenerate one image, edit the text for free, library), Data Analyst (upload xlsx/csv/docx, safe parsing, sales/table/document analysis computed in code, a short model summary, questions answered from computed numbers, sample sheet), Competitors (pasted text only, no scraping; profile fields stay empty when the text does not say; SWOT and steps only from what was given, with a "not much information" note), MINTA Assistant (chat history; answers from the Brand Kit, business profile, the computed analyst stats and the competitor profiles; every number checked against that data; says when the data is missing), the dashboard's data card, best-seller suggestion and post counts, and the Scheduler queue (posts, approve/reject/undo, edit, move, reschedule, retry, pause switch) with a job worker that publishes at the right time (`uv run nexa-worker`, or inside `uv run nexa-dev`). Telegram (Phase 4b): connect a bot (token checked with Telegram and stored encrypted, only its mask is shown), pick the channel (the bot must be an admin with Post Messages), link the owner's own chat with a one-time code, a "test connection" message, and publishing text and photo posts to the channel. In dev the worker reads Telegram updates by long polling; production uses the webhook route (`TELEGRAM_MODE=webhook`, `PUBLIC_BASE_URL`). The picture under the text is a marked placeholder by default (`IMAGE_PROVIDER=fake`). **Experimental:** `IMAGE_PROVIDER=gemini_image` (with `GEMINI_IMAGE_API_KEY` and `GEMINI_IMAGE_MODEL`) makes the picture with the Google Gemini API. Use demo prompts only: on the free tier Google may use the inputs to improve its products. **Experimental:** `IMAGE_PROVIDER=cloudflare` (with `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_IMAGE_MODEL`) uses Cloudflare Workers AI. Demo prompts only: its free-tier terms may change. Try one real image from the configured provider with `uv run nexa-ai-smoke --image`.

Still mocked in the browser (marked `MOCK` in `web/src/api/client.ts`): the dashboard's messages, Autopilot weekly plans and best time, occasions, chatbot, integrations, notifications, change password. These move to the backend in Phases 3d to 5. Credits spent by a still-mocked tool are added to the real counter only for the current page load.

## Checks

```bash
cd backend && uv run pytest
cd web && npm run check
```
