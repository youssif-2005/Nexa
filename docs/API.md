# MINTA backend API

Base URL: `/api/v1`. In dev, Vite proxies `/api` to `http://localhost:8000`, so the browser sees one origin and cookies just work. Interactive docs: `http://localhost:8000/docs` (FastAPI OpenAPI).

Response bodies use the **exact shapes in `web/src/api/types.ts`** (camelCase in JSON, done by Pydantic aliases), so `client.ts` only swaps its function bodies for `fetch`. The "Phase" column says when an endpoint becomes real; every endpoint is designed now.

## Conventions

**Auth.** `POST /auth/login` sets two httpOnly, `SameSite=Lax` cookies: `nexa_access` (JWT, 15 min) and `nexa_refresh` (opaque, 30 days, rotated on use, stored hashed). `Secure` in production. The client calls `POST /auth/refresh` once on a 401 and retries. Unsafe methods also need header `X-Requested-With: nexa` (simple CSRF guard on top of SameSite).

**Workspace scope.** Every route under "app" acts on the caller's **current workspace**: the JWT carries `wid`; optional header `X-Workspace-Id` switches between workspaces the user is a member of (checked on every request). There is no route that takes a workspace id from the body. Roles: `viewer` read-only, `editor` everything except billing/team/integrations, `owner` everything.

**Errors.** Always:
```json
{ "error": { "code": "no_credits", "message": "رصيدك خلص...", "details": {}, "requestId": "req_..." } }
```
`message` is in the caller's language (`Accept-Language: ar|en`). Codes (frontend `ApiError.code` plus new ones):

| Code | HTTP | Meaning |
| --- | --- | --- |
| `validation` | 422 | `details.fields` = `{field: code}` |
| `unauthenticated` | 401 | no/expired session |
| `forbidden` | 403 | role or workspace not allowed |
| `not_found` | 404 | also used for another workspace's ids (never 403, so ids cannot be probed) |
| `invalid_credentials` | 401 | login |
| `email_taken` | 409 | signup |
| `duplicate` | 409 | team invite, competitor |
| `limit` | 409 | plan or list limit (competitors 5, team) |
| `plan_required` | 402 | feature not in the plan (open point C10) |
| `no_credits` | 402 | credits ran out; `details: {needed, balance}` |
| `spend_cap` | 402 | monthly USD cap reached |
| `not_connected` | 409 | Telegram not connected |
| `invalid_token` | 400 | Telegram token rejected by `getMe` |
| `invalid_state` | 409 | post state change not allowed (e.g. approve a published post) |
| `file_too_large` / `file_type` | 413 / 415 | upload limits |
| `rate_limited` | 429 | `Retry-After` header |
| `ai_unavailable` | 503 | all models in the fallback chain failed; credits refunded |
| `unknown` | 500 | |

**Async work.** Long AI tasks run inline with a timeout when they finish in seconds (content, chat). Slow ones (Autopilot plan, file analysis, image runs if slow) return `202 { jobId }` and the client polls `GET /jobs/{id}` (status + result). The UI's existing progress states stay the same.

**Pagination.** Lists that can grow take `?cursor=&limit=` and return `{ items, nextCursor }`. For the MVP the client asks for one big page so current types stay arrays; `client.ts` unwraps `items`.

**Rate limits.** Auth: 5/min per IP on login, signup, forgot. AI routes: 20/min per workspace. Global default: 120/min per user.

---

## Public

| Method | Path | Body / query | Returns | Phase |
| --- | --- | --- | --- | --- |
| GET | `/health` | | `{ok, db, worker}` | 1 |
| GET | `/plans` | | `Plan[]` | 1 |
| GET | `/plans/features` | | `PlanFeatureRow[]` | 1 |
| GET | `/config/brand-options` | | `{styleTags, fonts: FontPairing[]}` | 1 |
| GET | `/config/palettes?type=cafe` | | `BrandColors[]` | 1 |

## Auth and account

| Method | Path | Body | Returns | Phase |
| --- | --- | --- | --- | --- |
| POST | `/auth/signup` | `{name, email, password, phone?, plan?}` | `User` + cookies; creates user, workspace, owner membership, brand placeholders, credit account | 1 |
| POST | `/auth/login` | `{email, password}` | `User` + cookies | 1 |
| POST | `/auth/logout` | | `ok`, revokes refresh token | 1 |
| POST | `/auth/refresh` | (cookie) | `ok` + new cookies | 1 |
| GET | `/auth/me` | | `User & {workspace: {id, name, role, onboardingStep, onboardingComplete}}` | 1 |
| POST | `/auth/password/forgot` | `{email}` | `{sent: true}` always (no account probing) | 1 |
| POST | `/auth/password/reset` | `{token, password}` | `ok` | 1 |
| GET | `/auth/google/start` / `/auth/google/callback` | | redirect | 5 (open point C8) |
| PATCH | `/account` | `{name?, phone?, locale?}` | `User` | 1 |
| POST | `/account/password` | `{current, next}` | `ok` | 1 |
| GET / PUT | `/account/notification-prefs` | `NotificationPrefs` | `NotificationPrefs` | 4 |
| DELETE | `/account` | `{password, confirm: "DELETE"}` | `ok`: deletes the user, every workspace they own (posts, files on disk, Brand Kit, conversations, AI logs) and revokes Telegram connections | 5 |
| GET | `/account/export` | | JSON of the user's data (optional, with the delete action) | 5 |

Password rules match `web/src/lib/password.ts` (min 8, strength check).

## Workspace and team

| Method | Path | Body | Returns | Phase |
| --- | --- | --- | --- | --- |
| GET | `/workspaces` | | `[{id, name, role}]` | 1 |
| PATCH | `/workspace` | `{name?, timezone?}` | workspace | 1 |
| GET | `/team` | | `TeamMember[]` (owner first) | 1 |
| POST | `/team` | `{email, role}` | `TeamMember` (status `invited`) | 1 |
| PATCH | `/team/{id}` | `{role}` | `ok` | 1 |
| DELETE | `/team/{id}` | | `ok` | 1 |
| POST | `/team/{id}/restore` | | `ok` | 1 |
| GET | `/team/limit` | | `number` | 1 |

## Onboarding and Brand Kit

| Method | Path | Body | Returns | Phase |
| --- | --- | --- | --- | --- |
| GET / PUT | `/onboarding/draft` | wizard answers JSON | same | 1 |
| POST | `/onboarding/analyze-logo` | `{logoFileId, businessType}` | `LogoAnalysis` (Phase 1: colors from pixels in code; Phase 2: + vision model for style/tone) | 1 → 2 |
| POST | `/onboarding/build-brand` | `{businessType, description, words[3], likedBrands?, tone?, language}` | `BrandProposal` (Phase 1: config defaults; Phase 2: model) | 1 → 2 |
| POST | `/onboarding/complete` | `{brand: BrandKit, business: BusinessProfile}` | `ok` | 1 |
| GET | `/brand-kit` | | `BrandKit` | 1 |
| PUT | `/brand-kit` | `BrandKit` | `BrandKit` (version +1) | 1 |
| GET | `/brand-kit/versions` | | `[{version, createdAt, changedBy}]` | 1 |
| GET / PUT | `/business-profile` | `BusinessProfile` | `BusinessProfile` | 1 |

## Files

| Method | Path | Body | Returns | Phase |
| --- | --- | --- | --- | --- |
| POST | `/files` | multipart `file`, `purpose` (`logo`, `brand_material`, `data`, `image_upload`) | `UploadedFile` (`status: analyzing` for data files, `ready` for images) | 1 |
| GET | `/files?purpose=data` | | `UploadedFile[]` | 1 |
| GET | `/files/{id}` | | `UploadedFile` (poll for status) | 1 |
| GET | `/files/{id}/content` | | the bytes (auth checked; images get cache headers) | 1 |
| DELETE | `/files/{id}` | | `ok` (soft delete) | 1 |
| POST | `/files/sample` | | `UploadedFile` (copies the bundled sample sales sheet) | 3 |

Validation: allowed types by **magic bytes** (`png`, `jpg`, `webp`, sanitized `svg`, `xlsx`, `csv`, `docx`), size limits from config, file name never used as a path.

## Data Analyst (Phase 3c, built)

| Method | Path | Body | Returns |
| --- | --- | --- | --- |
| GET | `/analyst/files` | | `UploadedFile[]` (data files; `failReason` says why a file failed) |
| POST | `/analyst/files` | multipart `file` | `UploadedFile` with status `analyzing`; refused files: `data_file` error with `details.reason` |
| POST | `/analyst/sample` | | the bundled sample sales sheet as a new file |
| POST | `/analyst/files/{id}/analyze` | | `UploadedFile` (`ready`, or `failed` + `failReason`); 10/min |
| GET | `/analyst/files/{id}/analysis` | | `FileAnalysis` (`kind: sales / table / document`, `summaryText`, `table`, `findings`, `skippedRows`) |
| POST | `/analyst/files/{id}/ask` | `{question}` | `AnalystAnswer` (`intent`, `params`, `attachment`, `text`); 20/min, 0 credits |

Fail reasons: `corrupted, empty, macros, too_big, too_many_rows, too_many_columns, too_many_sheets, timeout, unsupported`. Not built yet: saved Q&A history and report export (the export button stays a demo toast).

## Content Studio (Phase 3)

| Method | Path | Body | Returns |
| --- | --- | --- | --- |
| POST | `/content/generate` | `ContentBrief` | `ContentVariant[3]` (charges `contentCost[kind]`) |
| POST | `/content/regenerate` | `{variantId}` | `ContentVariant` (no credits, same generation, max 6 per generation, then `429 limit`) |
| POST | `/content/hashtags/suggest` | `{text}` | `string[]` (free, 20/min per workspace) |
| GET | `/content/ideas` | | `string[3]` (AI, free, cached 12 h; config ideas if the AI is down) |
| GET | `/content/saved` | | `SavedContent[]` |
| POST | `/content/saved` | `{variant, brief}` | `SavedContent` |
| PATCH | `/content/saved/{id}` | partial variant | `SavedContent` |
| DELETE | `/content/saved/{id}` | | `ok` |
| POST | `/content/saved/{id}/restore` | | `SavedContent` (delete is a soft delete so undo works) |

## Image Studio (Phase 3)

| Method | Path | Body | Returns |
| --- | --- | --- | --- |
| POST | `/images/generate` | `ImageRequest` + `{overlayText?}` | `GeneratedImage[4]` with `url` (final, JPEG) and `baseUrl` (no text, PNG); charges 2 credits, refunded if the run fails |
| POST | `/images/{id}/regenerate` | | `GeneratedImage` (new picture, same text; free, max 3 per image, then `429 limit`) |
| PATCH | `/images/{id}/overlay` | `{text (≤80, may be empty), position: top\|center\|bottom}` | `GeneratedImage` (redraws the text on the saved base picture; no model call, free) |
| GET | `/images` | | `GeneratedImage[]` |
| GET | `/images/ideas` | | `string[]` (by business type, no AI) |
| DELETE | `/images/{id}` · POST `/images/{id}/restore` | | `ok` / `GeneratedImage` (soft delete) |

## Posts and Scheduler (Phase 4a, built)

| Method | Path | Body | Returns |
| --- | --- | --- | --- |
| GET | `/posts` | | `ScheduledPost[]` + `version, failReason?, publishedAt?` (UI statuses: `pending_approval` → `pending`, `approved`/`publishing` → `scheduled`, rejected and removed hidden) |
| POST | `/posts` | `{caption, scheduledAt, imageUrl?, platform, draft?, source?, sensitive?, occasionId?}` | `ScheduledPost` (owner-written: `scheduled` unless `draft`; time must be in the future) |
| PATCH | `/posts/{id}` | `{caption?, scheduledAt?, imageUrl?, platform?, status?: draft \| pending \| scheduled}` | `ScheduledPost` (content or time change bumps `version`; published posts give `conflict`) |
| POST | `/posts/{id}/approve` · `/posts/approve {ids[]}` | | `ScheduledPost` / list of approved |
| POST | `/posts/{id}/reject` | | `ok` (waiting post → rejected; any other queue post → removed) |
| POST | `/posts/{id}/restore` | | `ScheduledPost` (undo of reject or remove) |
| POST | `/posts/{id}/reschedule` | | `{scheduledAt, post}` (missed or failed → next preferred day/time, approved by this click) |
| POST | `/posts/{id}/retry` | | `ScheduledPost` (failed → scheduled now; `paused` while the kill switch is on) |
| POST | `/posts/{id}/move` | `{direction: -1 \| 1}` | `ok` (swaps time with the neighbour) |
| GET | `/posts/{id}/events` | | audit log `[{from, to, actor, reason, version, at}]` |

## Automation (Phase 4a: settings and kill switch; plans, modes and best time in 4d)

| Method | Path | Body | Returns |
| --- | --- | --- | --- |
| GET | `/automation` | | `AutopilotSettings` (`paused` is `workspaces.automation_paused`) |
| PUT | `/automation` | any of `{mode, paused, configured, postsPerWeek, days, times, platforms}` | same |

## Occasions and Autopilot plans (Phase 4d, built)

| Method | Path | Body | Returns |
| --- | --- | --- | --- |
| GET | `/occasions` | | `OccasionView[]`: the next occurrence of every catalog occasion (this year and next), with `approximate` for Hijri dates not yet confirmed |
| GET / PUT | `/occasions/settings` | `{leadDays: 7\|10\|14}` | same |
| PUT | `/occasions/{id}/pref` | `{off?, hidden?, ignored?}` (off and ignored apply to this occurrence's year) | `ok` |
| GET | `/occasions/{id}/campaign` | | `OccasionCampaign \| null` (null when not prepared or ignored) |
| POST | `/occasions/{id}/prepare` | | `OccasionCampaign` (owner prepares early: 3 credits, refunded on failure; returns the existing one if ready) |
| POST | `/occasions/{id}/regenerate` | `{piece: offer\|greeting\|image}` | the changed piece (free, 3 per campaign, then 429 `limit`) |
| POST | `/occasions/{id}/approve` | `OccasionCampaign` (edited) | `ScheduledPost[]` 201; 409 `campaign_scheduled` the second time |
| POST | `/automation/plan` | | `ScheduledPost[]` 201 for next ISO week; 402 `no_credits`, 409 `already_planned` / `paused` / `autopilot_not_configured` |
| PUT | `/automation` | adds `autoConfirmed` (required when switching to `auto`, else 422 `auto_confirm_required`), `activeFrom`, `activeTo` | settings with `autoConfirmedAt`, `activeFrom`, `activeTo` |
| GET | `/notifications` | | `AppNotification[]` (latest 50) |
| POST | `/notifications/read` | `{ids?}` (none = all) | `ok` |

## Competitors (Phase 3d-1, built)

| Method | Path | Body | Returns |
| --- | --- | --- | --- |
| GET | `/competitors` | | `Competitor[]` (first visit seeds the names from onboarding, empty profiles) |
| POST | `/competitors` | `{name, link?, pastedText?}` | `Competitor` (profile read from the pasted text only; null fields = not enough info; the link is never fetched) |
| PATCH | `/competitors/{id}` | `{pastedText}` | `Competitor` (profile read again; empty text clears it) |
| DELETE | `/competitors/{id}` · POST `/competitors/{id}/restore` | | `ok` |
| GET | `/competitors/analysis` | | `CompetitorAnalysis \| null` |
| POST | `/competitors/analysis` | | `CompetitorAnalysis` + `limitedData`, `note` (charges `analysisCost` = 2, refunded on failure) |

Pasted text max 6,000 characters per competitor (`validation` with `fields.pastedText = too_long`), 5 competitors, reading pasted text is 0 credits and 10/min.

## Assistant and dashboard data (Phase 3d-2, built)

| Method | Path | Body | Returns |
| --- | --- | --- | --- |
| GET | `/assistant/conversations` | | `ConversationSummary[]` (latest 50) |
| GET | `/assistant/conversations/{id}` | | `Conversation` |
| POST | `/assistant/messages` | `{conversationId \| null, text}` | `{conversationId, user, reply}`; reply `{text, card?, followUps}` |
| POST | `/assistant/conversations/{id}/messages/{mid}/regenerate` | | `ChatMessage` |
| DELETE | `/assistant/conversations/{id}` · POST `…/restore` | | the removed `Conversation` / summary |
| GET | `/dashboard/overview` | | `{week: [{date, messages, handed}] x7, totals: {messages, messagesBefore, replies, aiReplies, published, publishedBefore, images}, posts: {draft, pending, scheduled, published, stuck}, funnel: {days: 30, prepared, approved, published}, channels: {telegram?, facebook?}, needsYou}`: the home page's numbers, counted in the workspace's timezone |
| GET | `/dashboard/data` | | `{insight: DataInsight \| null, topProduct, setup: {dataFile, competitors}}` |

0 credits, but counts toward the USD caps (`spend_cap` 402). 15 questions/min per workspace (`rate_limited`). Text max 1,000 characters (`validation`), 200 messages per chat (`limit`, `reason: conversation_full`). Chart cards are `{kind: "chart", source: sales_by_product | sales_by_month | sales_by_weekday, data}`, filled by the server from the analysis.

## Facebook Page (META-FB, built)

| Method | Path | Body | Returns |
| --- | --- | --- | --- |
| GET | `/integrations/facebook` | | `{configured, connected, ready, page: {id, name} \| null, choices, lastError, connectedAt, redirectUri}` (never a token) |
| POST | `/integrations/facebook/connect` | `{consent: true}` | `{url}`: Facebook login with `config_id` and signed `state`; 503 `fb_not_configured` without the Meta app details |
| GET | `/integrations/facebook/callback` | `code`, `state` (from Meta) | 303 to `/app/integrations?facebook=connected\|choose\|fb_cancelled\|fb_bad_state\|fb_no_pages\|fb_login_failed` |
| POST | `/integrations/facebook/page` | `{pageId}` | connection (when several Pages were granted) |
| DELETE | `/integrations/facebook` | | `ok` (the encrypted Page token is deleted) |

Register `{FRONTEND_URL}/api/v1/integrations/facebook/callback` under Facebook Login for Business > Settings > Valid OAuth Redirect URIs.

## Telegram (Phase 4b, built)

| Method | Path | Body | Returns |
| --- | --- | --- | --- |
| GET | `/integrations/telegram` | | `TelegramConnection`: `{connected, botName, botTitle, tokenMasked, connectedAt, channel: {ref, title, ok}?, detectedChannel?, ownerLinked, ownerName, lastError, ready}` (never the token) |
| POST | `/integrations/telegram` | `{token, consent: true}` | `TelegramConnection` (format check, `getMe`, token encrypted with Fernet, mask only). Errors: `consent_required`, `tg_invalid_token`, `tg_bot_in_use`, `tg_network`, `tg_rate_limited` |
| POST | `/integrations/telegram/channel` | `{channel}` (`@name`, `t.me/name` or `-100…` id) | `TelegramConnection`. Errors: `tg_bad_channel`, `tg_chat_not_found`, `tg_not_channel`, `tg_not_admin`, `tg_cannot_post` |
| POST | `/integrations/telegram/link-code` | | `{code, deepLink: "https://t.me/<bot>?start=<code>", expiresAt}` (8 chars, hashed, 15 min, single use) |
| POST | `/integrations/telegram/test` | | `TelegramConnection & {test: {bot, owner, channel}}` and a test message in the owner's chat. Errors: `tg_owner_not_linked`, `tg_owner_blocked` |
| DELETE | `/integrations/telegram` | | `ok` (the row and the encrypted token are deleted) |
| POST | `/telegram/webhook/{connectionId}` | Telegram update | `ok` (production, `TELEGRAM_MODE=webhook`; needs `X-Telegram-Bot-Api-Secret-Token`, anything else is 404). Dev uses long polling in the worker. |

## Chatbot and inbox (Phase 4e)

| Method | Path | Body | Returns |
| --- | --- | --- | --- |
| GET / POST | `/integrations/notify-me` | `{channel}` | `string[]` / `ok` |
| GET / PUT | `/chatbot` | `ChatbotSettings` | same |
| POST | `/chatbot/import?lang=ar\|en` | | `Partial<ChatbotSettings>`: city from the business profile, prices from the latest sales file |
| POST | `/chatbot/test` | `{question, settings}` | `BotAnswer` (Haiku, 0 credits, 10 per minute) |
| GET | `/inbox` | | `InboxConversation[]` (real Telegram conversations, latest 30 messages each) |
| GET | `/inbox/{id}` | | `InboxConversation` (marks it read) |
| POST | `/inbox/{id}/reply` | `{text}` | `InboxConversation` (the owner's reply is sent by the bot on Telegram) |
| POST | `/inbox/{id}/status` | `{status: bot\|needsYou\|done}` | `InboxConversation` (needsYou keeps the bot quiet in that chat) |

Built in Phase 4e. Customer messages reach the bot through the same Telegram updates as owner approvals; the linked owner chat is never treated as a customer. `/dashboard/data` also returns `newMessages` (customer messages not opened yet).

## Credits, billing, notifications, dashboard

| Method | Path | Body | Returns | Phase |
| --- | --- | --- | --- | --- |
| GET | `/credits` | | `Credits` (`{used, total, renewsAt}`) plus `balance`, `spendCapWarning`, `spendCapReached` | 2 |
| GET | `/credits/usage` | | `CreditUsage[]` by tool, this cycle | 2 |
| GET | `/credits/prices` | | `{task: credits}` (from routing.yaml, so the UI shows real costs) | 2 |
| GET | `/billing/invoices` | | `Invoice[]` | 5 |
| POST | `/billing/demo-checkout` | `{plan, billing}` | `User` (**fake checkout, no payment**, invoice marked demo) | 5 |
| GET | `/notifications` | | `AppNotification[]` | 1 (empty) → 4 |
| POST | `/notifications/read` | `{ids[] \| all}` | `ok` | 4 |
| GET | `/dashboard` | | `DashboardSummary` (real counts only; trends omitted until there are 2 weeks of data) | 1 (partial) → 4 |

## Admin / dev only (disabled when `ENV=production`)

| Method | Path | Purpose |
| --- | --- | --- |
| POST | `/dev/run-job` | `{type, payload}` run a job now (demo and testing) |
| POST | `/dev/time-travel` | not planned: tests use a fake clock instead |
| GET | `/dev/ai-calls` | last AI calls with cost (no prompts) |

## Telegram owner approval (Phase 4c, built)

No new HTTP routes: it runs on the bot's updates (polling in dev, `POST /telegram/webhook/{conn_id}` in production).
- Waiting posts are sent to the owner chat with signed buttons (approve, reject) and an edit link to `/app/scheduler?tab=approvals&post=<id>`; the web app opens that post in the editor.
- Owner commands in the bot's private chat: `/status`, `/pause`, `/resume` (the `paused` flag of `GET/PUT /autopilot`).
- Details and the security rules: `docs/AUTOMATION.md` section 5.3.

## Style learning from previous posts (Step A)

All workspace-scoped, same error format. Values inside the profile use snake_case keys (like the AI schemas).

| Method | Path | Body | Returns |
| --- | --- | --- | --- |
| GET | `/brand/style` | | `{profile \| null, screenshots[], confirmedCount, minScreenshots, maxScreenshots, warnings[]}` |
| POST | `/brand/style/screenshots` | multipart `file` (png/jpg/webp by magic bytes, 8 MB, 300 px min side, 40 MP max, sides at most 4:1), `keep_original` | screenshot (`201`); max 5 (`style_too_many`) |
| GET | `/brand/style/screenshots` | | screenshots |
| DELETE | `/brand/style/screenshots/{id}` | | `ok` (removes the original and both crops) |
| POST | `/brand/style/screenshots/{id}/crops` | `{artwork: {x,y,w,h}, caption: {x,y,w,h}}` normalized 0..1 | screenshot with `artworkUrl`, `captionImageUrl` (`style_rect_invalid`: outside, too_small, ratio, overlap) |
| POST | `/brand/style/screenshots/{id}/ocr` | | `{text, readable, confidence, aiUnavailable}` (0 credits, 10 per minute) |
| PUT | `/brand/style/screenshots/{id}/caption` | `{caption, keepOriginal?}` | screenshot, status `confirmed`; the original is deleted unless kept |
| POST | `/brand/style/analyze` | | same as GET, with the new profile (0 credits) |
| PATCH | `/brand/style` | `{edits: {group: value}, confirm: [group], unlock: [group]}` | same as GET (edits and confirmations lock the group) |
| GET | `/brand/style/versions` | | `[{version, createdAt, change, screenshotCount}]` |
| POST | `/brand/style/versions/{version}/restore` | | same as GET |
| POST | `/brand/style/sample` | | `{caption, headline, image, imageError, references[], credits}` (2 credits) |
| PATCH | `/brand/style/templates/{id}` | `{edits?: partial template value, confirm?, unlock?, pinned?}` | same as GET (edits lock the template; `style_template_not_found`) |

The crops body also takes an optional `product: {x,y,w,h}` (inside the artwork; reasons outside, too_small, ratio, whole_artwork).

### Products (real products and their photos)

| Method | Path | Body | Returns |
| --- | --- | --- | --- |
| GET | `/products` | | products with `photos[]` (not deleted) |
| POST | `/products` | `{name, description?, price?, category?, notes?}` | product (`201`) |
| GET/PUT | `/products/{id}` | same as POST | product |
| DELETE | `/products/{id}` | | `ok` (soft delete) |
| POST | `/products/{id}/restore` | | product (Undo) |
| POST | `/products/{id}/photos` | multipart `file` (png/jpg/webp, 15 MB, 300 px min side), `angle` top/front/side/detail/packaged/other | photo (`201`), `cutoutStatus: pending`; max 6 (`product_too_many_photos`) |
| PATCH | `/products/photos/{id}` | `{angle?, useOriginal?}` | photo |
| DELETE / POST restore | `/products/photos/{id}`, `/products/photos/{id}/restore` | | `ok` / photo |
| POST | `/products/photos/{id}/refine` | `{feather 0..4, shrink -4..4, strokes: [{mode erase|restore, radius, points[[x,y]]}]}` | photo (no model call) |
| POST | `/products/{id}/ads` | `{photoId?, format? 1:1/4:5/9:16, templateIds? (max 4), text: {headline, headlineText?, price, tagline, taglineText?, cta, ctaText?} all off by default, mode real_photo/ai_same/ai_scene, style template/quick (code path), logo (default false), count 1-4 (AI path, default 1), closeness close/balanced/bold, redrawProduct}` | Code path: `{variants (4), credits 0 or 1 (plate), photoId, kind?, warnings}`; AI path: `{variants (count), credits (1 each, failed pictures refunded), photoId, kind, warnings (picture_failed)}`, each variant `source "ai_product"` with `quality{located, flags (product_changed, product_position_guessed, too_close, too_far), productChange?, closenessCheck?}`; AI path off or provider without references → `409 product_ads_mode_b_unavailable`; no photo → `422 product_no_photos` |
| POST | `/products/photos/{id}/cutout` | `{box?: {x, y, w, h} 0..1}` | Cuts again in the background; with a box the model looks only inside it (flag `boxed`) |
| GET | `/brand/style/defaults` | | `{content: {tone?, language?, length?, emoji?, hashtags?, cta?}, image: {format?, ratio?, style?, cta?, logoPosition?}, learned: ["content.tone", ...], hasProfile}` |

A photo has `originalUrl`, `cutoutUrl`, `cutoutStatus pending|ready|failed`, `cutoutProvider`, `cutoutConfidence`, `cutoutFlags`, `refine`, `useOriginal`, `quality {flags, tips, metrics}` (tips follow `Accept-Language`) and `light`.

## Admin panel (site owners, built)

Base path `/admin`. Own httpOnly cookie `nexa_admin` (path `/api/v1/admin`, `SameSite=Strict`); a customer session never works here. No route returns a business's customers, conversations, files or content.

| Method and path | What |
| --- | --- |
| `POST /admin/login`, `/admin/logout`, `GET /admin/me` | Session |
| `POST /admin/invite/accept` `{token, password}` | Use a one-time link |
| `POST /admin/password` `{current, next}` | Change own password |
| `GET /admin/overview`, `/admin/ai`, `/admin/problems` `?days=7\|30\|90` | Counts, AI usage and estimated cost, failures |
| `GET /admin/customers` `?q&plan&status&page` | Businesses; `status` = `active`, `suspended`, `test` |
| `GET /admin/customers/{id}` | One business: owner, plan, usage, admin changes |
| `POST /admin/customers/{id}/plan`, `/credits`, `/suspend`, `/reactivate` | Manage it |
| `GET`, `PATCH /admin/site` | Switches: `aiEnabled`, `publishingEnabled`, `signupsOpen` |
| `GET`, `POST /admin/admins`, `POST /admin/admins/{id}/link`, `/disable`, `/enable` | Admin accounts |
| `GET /admin/actions` | Change log |

New error codes: `workspace_suspended` (403), `signups_closed` (403), `admin_exists` (409).

## Contact us (support chat, built)

A chat is `{status: bot|waiting|answered, messages: [{id, from: owner|bot|admin, text, at, note, author}]}`. The owner never sees which admin wrote.

| Method and path | What |
| --- | --- |
| `GET /support` | The business's chat (marks replies as read) |
| `POST /support/messages` `{text}` (max 1000) | Send; returns the chat with the bot's answer or the handover |
| `POST /support/person`, `/support/bot` | Ask for a person, go back to the bot |
| `GET /admin/support` `?waiting&page`, `/admin/support/waiting` | Admin inbox, count waiting |
| `GET /admin/support/{workspace_id}`, `POST .../reply` `{text}`, `POST .../done` | Read, reply, bring the bot back |

## Reel videos (built: standard videos made in code; a paid AI model can be added)

A video is `{id, contentId, status: queued|generating|ready|failed, seconds, productId, demo, error, url, createdAt}`. It belongs to a saved reel idea, so the frontend saves the idea first.

| Method and path | What |
| --- | --- |
| `GET /videos` | All the business's videos, newest first (polled while one is being made) |
| `GET /videos/options` | `{demo, standard, lengths: [{seconds, credits}]}` of the connected provider (`standard`: made from the product's own pictures, flat price) |
| `POST /videos` `{contentId, seconds, productId?}` | Starts one in the background (202); credits are held and returned on failure |

New error codes: `video_busy` (409), `video_not_configured` (503), `video_unavailable` (503), `video_blocked` (422).
