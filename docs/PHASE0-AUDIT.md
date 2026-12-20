# Phase 0: Frontend audit, stack and open points

Date: 2026-12-20. Scope: read-only audit of `web/` plus the backend plan. Companion docs: [API.md](API.md), [DATA-MODEL.md](DATA-MODEL.md), [AI-LAYER.md](AI-LAYER.md), [AUTOMATION.md](AUTOMATION.md).

---

## 1. Where the frontend uses mock data

All screens go through one client, `web/src/api/client.ts` (the `api` object), wrapped by React Query hooks in `web/src/api/hooks.ts`. Types live in `web/src/api/types.ts` ("the real backend must return these shapes"). The good news: the seam is already clean.

| Place | What is mocked | Notes |
| --- | --- | --- |
| `api/client.ts` | Everything: a fake "database" in `localStorage` key `nexa-mock-db`, plus in-memory lists (`postsMem`, `filesMem`, `savedMem`, `imagesMem`, `creditsSpent`) | Replaced function by function with `fetch` calls |
| `api/mock/data.ts` | Demo user Kareem, Brand Kit, Business Profile, credits, notifications, posts, autopilot, sales rows, files, plans, plan features, palettes, fonts, dashboard trends, monthly/weekday points, document findings, usage, team, invoices | Demo content moves to the backend seed script (Phase 5). `plans`, `planFeatureRows`, `fontPairings`, `typePalettes`, `styleTagIds` are product config, not fake data: they move to backend config |
| `api/mock/content.ts` | Template-based captions, ads, reels, hashtags; `topicIdeas`; `toTag()` | Replaced by the AI layer. `toTag()` is imported directly by `features/content/ResultCard.tsx`, the only component that imports from `mock/` (move it to `lib/`) |
| `api/mock/images.ts` | Style palettes, prompt ideas, demo images (no URL, drawn in the browser from `seed` + colors by `ImageArt.tsx`) | Real images return `url`; `ImageArt` must prefer `url` when present |
| `api/mock/occasions.ts` | 21 occasions with **hardcoded 2027 dates**, campaign text templates | Replaced by the occasions engine (rules + `hijridate`) and the AI layer |
| `api/mock/competitors.ts` | Competitor profiles invented from the name; SWOT and recommendations built from templates | Replaced by the AI layer working on text the owner pastes |
| `api/mock/assistant.ts` | Keyword intent detection, reply templates, follow-ups, demo questions | Replaced by the AI layer (structured output for cards) |
| `api/mock/chatbot.ts` | Demo chatbot settings, keyword bot replies, import from business, demo inbox | Bot replies come from Haiku; inbox is real for Telegram |
| `stores/session.ts` | Session = `userId` + `onboardingComplete` persisted in `localStorage` | Becomes "cookie session + `GET /auth/me`" |
| `features/onboarding/store.ts` | Wizard progress (answers) in local storage | Can stay client-side (draft); the final save goes to the API. Optional: `PUT /onboarding/draft` |
| `features/analyst/AnalystPage.tsx` | Calls `api.analyst.process(id, onStatus)` that fakes upload/analyze timings | Real: upload returns at once, then the client polls `GET /files/{id}` until `ready`/`failed` |
| `features/auth/*`, `pages/onboarding` | Temporary "demo account" buttons (README "Mock auth") | Removed when auth is real |

### Hardcoded values that are fake metrics today (must go before the demo)

- `demoDashboard.trends` and `newMessages` (dashboard stat cards).
- `bestTime` (Thursday 19:00) presented as "your audience's best time". There is no real engagement data from Telegram, so the backend returns a **default per business type, labeled as a suggestion**, until real data exists.
- `demoUsage` (credit usage history) and `demoInvoices`.
- Competitor `postsPerWeek` / `priceLevel` invented from the name.

---

## 2. Every API function the frontend expects

Signatures as used by the screens today. "Endpoint" points to [API.md](API.md). `ok` means `{ ok: true }`.

### auth
| Function | Input | Output | Endpoint |
| --- | --- | --- | --- |
| `signIn` | email, password | `User` | `POST /auth/login` |
| `signUp` | `SignUpInput` {name, email, password, phone?, plan?} | `User` | `POST /auth/signup` |
| `signInWithGoogle` | none | `User` | `GET /auth/google/start` (see open point O8) |
| `requestPasswordReset` | email | `{sent: true}` | `POST /auth/password/forgot` |
| `resetPassword` | token, password | `ok` | `POST /auth/password/reset` |
| `me` | none | `User` | `GET /auth/me` |
| (new) `signOut` | none | `ok` | `POST /auth/logout` |

### brand / onboarding
| Function | Input | Output | Endpoint |
| --- | --- | --- | --- |
| `brand.get` | none | `BrandKit` | `GET /brand-kit` |
| `brand.business` | none | `BusinessProfile` | `GET /business-profile` |
| `brand.save` | `BrandKit` | `BrandKit` | `PUT /brand-kit` |
| `onboarding.analyzeLogo` | logo (data URL today), businessType | `LogoAnalysis` | `POST /onboarding/analyze-logo` (file id) |
| `onboarding.buildBrand` | {type, tone?} | `BrandProposal` | `POST /onboarding/build-brand` |
| `onboarding.connectTelegram` | token | `{botName}` | `POST /integrations/telegram` |
| `onboarding.uploadFile` | `File` | `UploadedFile` | `POST /files` |
| `onboarding.complete` | brand, business, setup | `ok` | `POST /onboarding/complete` |
| `onboarding.options` | none | {styleTags, fonts} | `GET /config/brand-options` |
| `onboarding.palettes` | businessType | `BrandColors[]` | `GET /config/palettes?type=` |

### plans / credits / account / team / billing / notifications
| Function | Input | Output | Endpoint |
| --- | --- | --- | --- |
| `plans.list` / `plans.features` | none | `Plan[]` / `PlanFeatureRow[]` | `GET /plans`, `GET /plans/features` (public) |
| `credits.get` | none | `Credits` | `GET /credits` |
| `credits.usage` | none | `CreditUsage[]` | `GET /credits/usage` |
| `account.updateProfile` | {name, phone} | `User` | `PATCH /account` |
| `account.changePassword` | (no args today) | `ok` | `POST /account/password` {current, new} |
| `account.notificationPrefs` / `save…` | `NotificationPrefs` | same | `GET/PUT /account/notification-prefs` |
| `team.list` / `invite` / `setRole` / `remove` / `restore` / `limit` | email, role, id | `TeamMember[]`, `TeamMember`, `ok`, `number` | `/team…` |
| `billing.invoices` | none | `Invoice[]` | `GET /billing/invoices` |
| `billing.changePlan` | plan, monthly/yearly | `User` | `POST /billing/demo-checkout` (fake, clearly marked) |
| `notifications.list` | none | `AppNotification[]` | `GET /notifications` (+ `POST /notifications/read`) |

### posts / autopilot / dashboard
| Function | Input | Output | Endpoint |
| --- | --- | --- | --- |
| `posts.list` | none | `ScheduledPost[]` | `GET /posts` |
| `posts.create` | caption, scheduledAt, imageUrl?, platform, draft? | `ScheduledPost` | `POST /posts` |
| `posts.update` | id, patch | `ok` | `PATCH /posts/{id}` |
| `posts.updateCaption` | id, caption | `ok` | `PATCH /posts/{id}` |
| `posts.approve` / `approveMany` | id / ids | `ok` | `POST /posts/{id}/approve`, `POST /posts/approve` |
| `posts.reject` / `restore` | id / post | `ok` | `POST /posts/{id}/reject`, `POST /posts/{id}/restore` |
| `posts.reschedule` | id | `{scheduledAt}` | `POST /posts/{id}/reschedule` |
| `posts.retry` | id | `ok` | `POST /posts/{id}/retry` |
| `posts.move` | id, -1/1 | `ok` | `POST /posts/{id}/move` |
| `posts.schedule` | caption, scheduledAt, imageUrl? | `ScheduledPost` | `POST /posts` (status scheduled) |
| `autopilot.get` / `update` | `AutopilotSettings` | same | `GET/PUT /automation/settings` |
| `autopilot.bestTime` | none | `BestTime` | `GET /automation/best-time` |
| `autopilot.telegram` | none | boolean | derived from `GET /integrations/telegram` |
| `autopilot.generatePlan` | none | `ScheduledPost[]` | `POST /automation/generate-plan` (async job) |
| `dashboard.summary` | none | `DashboardSummary` | `GET /dashboard` |

### occasions
| Function | Input | Output | Endpoint |
| --- | --- | --- | --- |
| `occasions.list` | none | `OccasionView[]` | `GET /occasions` |
| `occasions.settings` / `updateSettings` | {leadDays} | same | `GET/PUT /occasions/settings` |
| `occasions.setPref` | id, {off?, hidden?, ignored?} | `ok` | `PATCH /occasions/{id}/pref` |
| `occasions.campaign` | id | `OccasionCampaign \| null` | `GET /occasions/{id}/campaign` |
| `occasions.prepare` | id | `OccasionCampaign` | `POST /occasions/{id}/campaign` |
| `occasions.regenerate` | id, piece | partial campaign | `POST /occasions/{id}/campaign/regenerate` |
| `occasions.approve` | `OccasionCampaign` | `ScheduledPost[]` | `POST /occasions/{id}/campaign/approve` |

### analyst / data
| Function | Input | Output | Endpoint |
| --- | --- | --- | --- |
| `analyst.files` | none | `UploadedFile[]` | `GET /files?purpose=data` |
| `analyst.add` + `analyst.process` | `File`, then id + status callback | `UploadedFile`, statuses | `POST /files` then poll `GET /files/{id}` |
| `analyst.remove` | id | `ok` | `DELETE /files/{id}` |
| `analyst.addSample` | none | `UploadedFile` | `POST /files/sample` |
| `analyst.analysis` | fileId | `FileAnalysis` | `GET /files/{id}/analysis` |
| `analyst.ask` | fileId, question | `AnalystAnswer` | `POST /files/{id}/ask` |
| `data.files` / `data.sales` / `data.chat` | none | demo rows for `/styleguide` only | stay local (style guide fixtures, not product data) |

### content / images
| Function | Input | Output | Endpoint |
| --- | --- | --- | --- |
| `content.generate` | `ContentBrief` | `ContentVariant[3]` | `POST /content/generate` |
| `content.regenerate` | brief, replaceId, onScreen[] | `ContentVariant` | `POST /content/regenerate` |
| `content.suggestHashtags` | text | `string[]` | `POST /content/hashtags` |
| `content.saved` / `save` / `update` / `remove` / `restore` | variant, brief, id | `SavedContent` etc. | `/content/saved…` |
| `content.ideas` | none | `string[]` | `GET /content/ideas` |
| `content.canSchedule` | none | boolean | derived from Telegram status |
| `images.list` / `ideas` | none | `GeneratedImage[]`, `string[]` | `GET /images`, `GET /images/ideas` |
| `images.generate` | `ImageRequest` | `GeneratedImage[4]` | `POST /images/generate` |
| `images.regenerate` | id | `GeneratedImage` | `POST /images/{id}/regenerate` |
| `images.remove` / `restore` | id / image | `ok` | `DELETE /images/{id}`, `POST /images/{id}/restore` |

### competitors / assistant / telegram / chatbot / inbox
| Function | Input | Output | Endpoint |
| --- | --- | --- | --- |
| `competitors.list` / `analysis` | none | `Competitor[]`, `CompetitorAnalysis \| null` | `GET /competitors`, `GET /competitors/analysis` |
| `competitors.add` / `remove` / `restore` | name or link (+ pasted text) / id | `Competitor`, `ok` | `/competitors…` |
| `competitors.refresh` | none | `CompetitorAnalysis` | `POST /competitors/analysis` |
| `assistant.conversations` / `conversation` | id | summaries / `Conversation` | `GET /assistant/conversations[/{id}]` |
| `assistant.send` | conversationId \| null, text | {conversationId, user, reply} | `POST /assistant/messages` |
| `assistant.regenerate` | conversationId, messageId | `ChatMessage` | `POST /assistant/messages/{id}/regenerate` |
| `assistant.remove` / `restore` | id / conversation | `{removed}`, `ok` | `DELETE …`, `POST …/restore` |
| `telegram.get` / `connect` / `disconnect` | token | `TelegramConnection` | `GET/POST/DELETE /integrations/telegram` |
| `chatbot.get` / `save` / `importInfo` / `test` | settings, question | `ChatbotSettings`, partial, `BotAnswer` | `/chatbot…` |
| `inbox.list` / `notifyList` / `notifyMe` | channel | `InboxConversation[]`, `string[]`, `ok` | `GET /inbox`, `/integrations/notify-me` |

Error contract the screens already handle (`ApiError.code`): `network`, `no_credits`, `not_connected`, `invalid_credentials`, `email_taken`, `invalid_token`, `duplicate`, `limit`, `unknown`. The backend keeps these codes (and adds a few, see API.md).

---

## 3. Proposed stack

I kept the suggested default. No strong reason to change it; small additions below.

| Area | Choice | Why |
| --- | --- | --- |
| Language / framework | **Python 3.12 + FastAPI** | pandas and python-docx for the analyst; typed request/response with Pydantic v2; auto OpenAPI docs at `/docs` |
| Package manager | **uv** (already installed) | One lock file, fast, `uv run` |
| DB | **SQLite** (dev) → **PostgreSQL** (prod / docker) | Same SQLAlchemy models; JSON columns work on both |
| ORM / migrations | **SQLAlchemy 2.0 + Alembic** | Boring and well documented |
| Auth | **JWT in an httpOnly cookie** (short access token + refresh token), passwords hashed with **Argon2** (`pwdlib`) | The SPA never touches tokens (no `localStorage` tokens, safer against XSS). Vite proxies `/api` to the backend so cookies are same-origin |
| Rate limiting | `slowapi` on auth routes | Simple decorator |
| Jobs | **Own small DB-backed worker** (one table, one loop) instead of APScheduler | The prompt asks for a `jobs` table with attempts, backoff, idempotency and workspace scope. APScheduler's job store does not give us that shape, and we would end up writing it anyway. Recurring jobs (daily occasions check, monthly reset) are inserted by the same worker with a dedupe key per day/month, so there is no second scheduler |
| Files | Local disk `backend/storage/` behind a `Storage` interface (S3-compatible later) | No cloud account needed |
| AI | `anthropic` SDK (Sonnet 5.5, Haiku 5.5), `google-genai` (Gemini dev fallback, Imagen option) behind our own provider interface | See AI-LAYER.md |
| Image text | **Pillow** + bundled TTF of the brand fonts (IBM Plex Sans Arabic, Readex Pro: OFL licensed) + `arabic-reshaper` + `python-bidi` | Correct Arabic shaping on Windows and Linux without native `libraqm` |
| Hijri | **`hijridate`** (maintained successor of `hijri-converter`, Umm al-Qura) | Never hardcode a year |
| Sham Ennessim | `python-dateutil` `easter(EASTER_ORTHODOX)` + 1 day | Moves every year |
| Secrets at rest | Telegram bot tokens encrypted with **Fernet** (`cryptography`), key from `.env` | Token is never returned to the frontend, only its mask |
| Tests / lint | `pytest`, `ruff`, `mypy` (light) | Phase 5 |
| Run locally | `docker compose up` (Postgres + api + worker + web) **or** `npm run dev` in `web/` and `uv run nexa-dev` in `backend/` (api + worker, SQLite) | Both documented in the README |

Folder layout (new `backend/` next to `web/`):

```
backend/
  pyproject.toml  uv.lock  alembic.ini  .env.example
  alembic/versions/
  app/
    main.py                 # FastAPI app, CORS, error handlers, routers
    core/                   # settings (pydantic-settings), security, errors, rate limit, time (UTC/Cairo)
    db/                     # engine, session, base, tenant-scoped query helper
    models/                 # SQLAlchemy models (one file per area)
    schemas/                # Pydantic models = the shapes in web/src/api/types.ts
    api/routes/             # auth, workspace, brand, files, analyst, content, images, posts,
                            # automation, occasions, competitors, assistant, integrations, chatbot,
                            # inbox, credits, billing, notifications, config, dashboard, telegram_webhook
    services/               # business logic per area (routes stay thin)
    ai/
      registry.yaml         # models: provider, id, purpose, prices, max_tokens, timeout
      routing.yaml          # task -> model, fallback chain, credit price
      client.py             # text(task, ...), image(task, ...)  (the only entry point)
      providers/            # anthropic.py, gemini.py, image_*.py, fake.py (tests)
      prompts/<task>/v1.md  # versioned templates (Jinja2), take brand_kit, language, tone
      overlay.py            # Arabic text on images with the brand font
    automation/
      worker.py             # picks due jobs, retries with backoff
      jobs/                 # one handler per job type
      state.py              # post state machine + audit log
      channels/             # base.py (adapter interface), telegram.py, instagram.py, facebook.py, whatsapp.py (stubs)
    occasions/              # rules, Hijri/Easter computation, yearly instance builder
    seed/                   # demo cafe (Phase 5), occasion catalog
  assets/fonts/             # TTF files for image overlay
  storage/                  # uploaded files (gitignored)
  tests/
```

---

## 4. Conflicts and unclear points

Each has my proposed default. Items marked **(you decide)** change scope or need something from you.

**C1. Post states.** The prompt lists `draft → pending_approval → approved → scheduled → publishing → published | failed | rejected`, but CLAUDE.md and the frontend also need **`missed`** (not approved before its time: never published). The frontend uses `pending` instead of `pending_approval` and has no `approved`, `publishing`, `rejected`.
Default: the backend keeps the full machine **plus `missed`**. The API maps for the current UI: `pending_approval → pending`, `approved` and `publishing → scheduled`, and rejected posts are hidden from `GET /posts` (the UI's undo calls `restore`). No frontend rewrite needed.

**C2. Data Analyst shape.** The frontend's analysis types are sales-specific (`product`, `units`, `revenue`, `month`, weekday orders). Real spreadsheets have any columns.
Default: detect columns in code (name heuristics in Arabic and English, then a cheap Haiku call to map columns if unsure). If a sheet is not sales-like, return a new `kind: 'table'` with generic stats (needs one small new view in `AnalysisView.tsx`). Stats are always computed by pandas; only the summary goes to the model.

**C3. Answers are templates today.** `AnalystAnswer` has only `intent + params`, and the screen writes the sentence. A real model writes free text.
Default: add `text?: string` to `AnalystAnswer`; the screen shows `text` when present and keeps the chart `attachment`. Small frontend change in the API layer and one component.

**C4. Images are drawn in the browser.** `GeneratedImage` has no real picture; `ImageArt.tsx` draws a placeholder from `seed`.
Default: backend fills `url` (the image with the text overlay already burned in); `ImageArt` shows `url` when present. Small change.

**C5. Telegram needs more than a token.** To publish, the bot must be an admin of the owner's channel (we need the channel `@username` or id). To send approval buttons, the owner must start a chat with the bot so we know their `chat_id`. The frontend only has a token field.
Default: Integrations gets two extra fields/steps: "channel username" and "open this link to link your Telegram" (deep link `t.me/<bot>?start=<one-time code>`). One bot per workspace does all three roles (publish, chatbot, owner approvals), as the frontend already assumes.

**C6. Receiving Telegram updates locally.** Webhooks need a public HTTPS URL, which a laptop does not have.
Default: the worker uses **long polling (`getUpdates`)** per connected bot in dev; the webhook route exists for a deployed server. Switch by env var.

**C7. Competitors.** The frontend "reads the public page" from a name or link and invents numbers (posts per week, price level). The prompt says the owner pastes competitor posts or text. We will not scrape Facebook/Instagram.
Default: the add dialog gets a "paste their posts or menu" text box; the model fills the profile from that text, and fields it cannot know show "not enough info" instead of a made-up number. Small frontend change.

**C8. Google sign-in and forgot password (you decide).** The demo scenario says "signs up with Google", but Phase 1 lists only email/password. Forgot password needs an email sender.
Default: email/password in Phase 1. Reset email: in dev the link is written to a local `outbox/` folder (not to logs); a real provider (for example Resend or Gmail SMTP) only if you want it. Google OAuth in Phase 5 if time allows, otherwise the Google button is hidden. Needs a Google Cloud OAuth client from you if we do it.

**C9. Credits vs money.** The frontend prices per action (post 1, reel 2, image run of 4 = 2, campaign 3, competitor analysis 2, Autopilot 1 per post) and plans give 30/400/1500 credits. The prompt adds a hard monthly **spending cap**.
Default: keep the frontend credit prices exactly (in `routing.yaml`), log the real USD cost of every call, and add a per-workspace monthly USD cap plus a global cap for the whole app (protects your student budget). The free automatic occasion campaign (frontend says "free inside the reminder window") costs 0 credits but still counts toward the USD cap.

**C10. Plan limits.** `planFeatureRows` says Free has no images, Autopilot, competitors or chatbot. Should the backend enforce that? (you decide)
Default: enforce it server-side (error code `plan_required`), since the UI already shows the upgrade prompt.

**C11. Multi-tenancy vs the UI.** Business plan says "3 brands", and Settings has a team with roles, but the UI has no workspace switcher.
Default: the data model supports many workspaces per user and many members per workspace (`owner/editor/viewer`). The MVP auto-creates one workspace at sign-up and uses it; no switcher UI. Team invites create a pending membership that activates when that email signs up (no invite email unless C8 adds a sender).

**C12. Inbox.** CLAUDE.md says Inbox is a mockup, but Phase 4 makes the Telegram chatbot real, and the dashboard counts "new messages".
Default: store real Telegram conversations (needed for chatbot context and the stat anyway) and show them in the inbox; other channels stay "coming soon". Owner reply from the inbox is out of scope unless you want it.

**C13. Best time to post.** No real engagement data exists (the Bot API gives no per-post reach for channels).
Default: a sensible default per business type, labeled "suggested" in the API (`source: 'default'`), never shown as measured data.

**C14. Hijri accuracy.** `hijridate` follows Umm al-Qura; Egypt announces Ramadan and Eid by moon sighting (Dar Al-Ifta), so a date can move by a day.
Default: compute with `hijridate`, mark religious dates `approximate`, and allow a manual override row per year (admin seed) when the official date is announced.

**C15. Approval of occasion posts.** Rule: religious/national always need approval. The frontend treats "approve the whole campaign in the builder" as that approval.
Default: that counts as the owner's approval (logged in the audit log with `actor = user`). Autopilot-generated sensitive posts can never skip `pending_approval`, even in fully automatic mode.

**C16. Fonts in the Brand Kit.** The Brand Kit stores font names from a fixed list (`fontPairings`). The image overlay needs the TTF files.
Default: only the listed self-hosted fonts are allowed; their TTF files are bundled in `backend/assets/fonts/`.

**C17. Model choice.** The prompt says "Sonnet / Haiku" without a version. Current models: Claude Sonnet 5.5 (`claude-sonnet-5-5`, $2 / $10 per million input/output tokens) and Claude Haiku 5.5 (`claude-haiku-5-5`, $0.10 / $0.50). I put those in the registry. The Claude API has no free tier (minimum top-up $5).

**C18. Image provider (you decide).** Claude does not generate images. Options: Google Imagen 4 Fast via the Gemini API (about $0.02 per image, needs billing turned on in Google AI Studio), or FLUX schnell on fal.ai / Replicate (third-party roundups quote under $0.01). Default: Imagen 4 Fast (one Google key for both the dev fallback and images), switchable by env var.

**C19. Gemini model id.** Google's free tier list changes often and the public docs no longer publish exact limits. Default: `GEMINI_TEXT_MODEL` is an env var you fill from AI Studio (a Flash or Flash-Lite model); I will not hardcode one.

**C20. Deadline.** The prompt says about 6 weeks; CLAUDE.md says more than 1.5 months. Same thing, fine. Judging criteria still unknown (CLAUDE.md section 11).

---

## 5. What I need from you before or during Phase 1

1. A yes/no on the defaults above, mainly C8, C10, C18.
2. Nothing else for Phase 1 (it uses no paid API).
3. For Phase 2: an Anthropic API key (Console, min $5 credit) and, if C18 stays Imagen, a Google AI Studio key with billing. For Phase 4: a test Telegram bot token from @BotFather and a test channel.
