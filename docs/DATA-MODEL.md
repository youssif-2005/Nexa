# MINTA data model

All tables are planned now, even those first used in later phases, so nothing built in Phase 1 has to be torn down later. Column types are written for PostgreSQL; SQLite in dev uses the same SQLAlchemy models (JSON → `JSON`, `timestamptz` → stored as UTC).

## Rules for every table

- **Tenancy:** every business table has `workspace_id` (FK, indexed, `NOT NULL`). Only `users`, `plans`, `occasions` (the global catalog), `occasion_dates` and `auth_tokens` are global. Queries go through a `scoped(session, Model, workspace_id)` helper; a test checks that every model with `workspace_id` is only read through it.
- **Ids:** prefixed random strings (`ws_…`, `usr_…`, `pst_…`), generated in the app. Safe to show in URLs, not guessable.
- **Time:** every timestamp is UTC (`timestamptz`). Local display uses `workspaces.timezone` (default `Africa/Cairo`). "Preferred times" like `19:00` are stored as local wall-clock strings and converted with the workspace timezone when a job is planned.
- **Common columns:** `id`, `created_at`, `updated_at`. Soft delete (`deleted_at`) only where the UI has Undo: posts, saved content, images, competitors, conversations, files.
- **Money:** USD costs as `numeric(12,6)`. Credits as integers.

## Diagram (main relations)

```mermaid
erDiagram
  users ||--o{ memberships : has
  workspaces ||--o{ memberships : has
  workspaces ||--|| brand_kits : has
  workspaces ||--|| business_profiles : has
  workspaces ||--|| automation_settings : has
  workspaces ||--|| credit_accounts : has
  workspaces ||--o{ files : owns
  files ||--o| data_analyses : has
  workspaces ||--o{ posts : owns
  posts ||--o{ post_events : "audit log"
  posts ||--o{ publish_attempts : has
  workspaces ||--o{ channel_connections : has
  workspaces ||--o{ jobs : owns
  workspaces ||--o{ ai_calls : logs
  ai_calls ||--o| credit_ledger : "charged by"
  occasions ||--o{ occasion_dates : "per year"
  occasions ||--o{ occasion_prefs : "per workspace"
  workspaces ||--o{ occasion_campaigns : has
  occasion_campaigns ||--o{ posts : creates
  workspaces ||--o{ conversations : has
  conversations ||--o{ messages : has
  workspaces ||--o{ competitors : tracks
  workspaces ||--o{ notifications : gets
```

---

## 1. Identity and tenancy

### users
| Column | Type | Notes |
| --- | --- | --- |
| id | text PK | `usr_…` |
| email | citext unique | lowercased |
| password_hash | text null | Argon2; null for Google-only accounts |
| name | text | |
| phone | text null | Egyptian mobile, E.164 |
| google_sub | text null unique | if Google sign-in is added |
| locale | text | `ar` / `en` |
| email_verified_at | timestamptz null | |
| last_login_at | timestamptz null | |

### workspaces
| Column | Type | Notes |
| --- | --- | --- |
| id | text PK | `ws_…` |
| name | text | the brand name at creation |
| plan_id | text FK plans | `free` / `pro` / `business` |
| timezone | text | default `Africa/Cairo` |
| onboarding_step | int | resume point; required steps 1 and 2 |
| onboarding_completed_at | timestamptz null | |
| automation_paused | bool | **kill switch**, checked by every automation job before acting |
| created_by | text FK users | |

### memberships
`id, workspace_id, user_id null, invited_email null, role (owner|editor|viewer), status (active|invited), invited_by, created_at`. Unique (workspace_id, user_id) and (workspace_id, invited_email). A pending invite activates when that email signs up.

### auth_tokens
`id, user_id, kind (refresh|password_reset|email_verify|telegram_link), token_hash, expires_at, used_at null, created_at`. Only hashes are stored. `telegram_link` also has `workspace_id`.

---

## 2. Brand and business

### brand_kits (one per workspace)
| Column | Type | Notes |
| --- | --- | --- |
| workspace_id | text PK/FK | |
| data | JSON | exactly the CLAUDE.md shape: `brand_name, business_type, colors{primary,secondary,accent}, fonts{heading,body}, tone, language, style, logo_url` |
| source | text | `uploaded_logo` (Path A) / `ai_built` (Path B) / `manual` |
| logo_file_id | text FK files null | |
| version | int | bumped on every save |

The JSON is validated by one Pydantic model (`BrandKitSchema`) on write; every tool reads it through `get_brand_kit(workspace_id)`.

### brand_kit_versions
`id, workspace_id, version, data JSON, changed_by, created_at`: history for undo and for reproducing old generations.

### business_profiles (one per workspace)
`workspace_id PK, data JSON` with the `BusinessProfile` shape (name, type, description, city, offering, website, audience{ageRange, interests, area}, goal, monthlyBudget, competitors[]).

### onboarding_drafts
`workspace_id PK, data JSON, updated_at`: optional server copy of wizard answers (the UI keeps its own local copy too).

---

## 3. Files and data analysis

### files
| Column | Type | Notes |
| --- | --- | --- |
| id | text PK | `fil_…` |
| workspace_id | text | |
| purpose | text | `logo`, `brand_material`, `data`, `image_upload`, `generated_image` |
| original_name | text | shown to the user, never used as a path |
| storage_key | text | `ws_x/2026/12/<id>.<ext>` under `storage/` |
| mime | text | checked by magic bytes, not by extension |
| kind | text null | `xlsx` / `csv` / `docx` / `png` / `jpg` / `webp` / `svg` |
| size_bytes | int | |
| sha256 | text | dedupe and integrity |
| status | text | `uploading`, `analyzing`, `ready`, `failed` |
| fail_reason | text null | `corrupted`, `empty`, `unsupported`, `too_large` |
| uploaded_by | text FK users | |
| deleted_at | timestamptz null | `cleanup_old_files` removes the blob later |

Limits (config): logo/images 5 MB, data files 10 MB, max 50,000 rows parsed.

### data_analyses
`id, workspace_id, file_id unique, kind (sales|document|table), column_map JSON, stats JSON, insights JSON, ai_summary text null, ai_call_id null, created_at`.
`stats` holds exactly what `FileAnalysis` needs (metrics, byProduct, byMonth, byWeekday, rows, period) and is computed by pandas. Only `stats` (never raw rows) is sent to the model.

### data_questions
`id, workspace_id, file_id, question, answer JSON (AnalystAnswer + text), ai_call_id, created_at`: chat history of "chat with your data".

---

## 4. Content and images

### content_items
`id, workspace_id, kind (post|ad|reel|hashtags), brief JSON (ContentBrief), variant JSON (text, headline, cta, hook, scenes, durationSec, hashtags), saved bool, generation_id, ai_call_id, deleted_at, created_at`.
Unsaved generations are kept 30 days (for regenerate and cost tracing), then removed by `cleanup_old_files`.

### images
`id, workspace_id, source (generated|upload|occasion), request JSON null (prompt, ratio, style, useBrand), colors JSON, seed int, base_file_id (raw model image), final_file_id (with overlay), overlay JSON (text, font, position), generation_id, ai_call_id, deleted_at, created_at`.

---

## 5. Posts, publishing and audit

### posts
| Column | Type | Notes |
| --- | --- | --- |
| id | text PK | `pst_…` |
| workspace_id | text | |
| caption | text | |
| image_id | text FK images null | the only media link. An image the owner uploads for a post also becomes an `images` row (`source = upload`), so there is no separate `media_file_id` |
| platform | text | `telegram`, `facebook`, `instagram`, `whatsapp` |
| channel_connection_id | text FK null | which connected account |
| scheduled_at | timestamptz | UTC |
| status | text | `draft`, `pending_approval`, `approved`, `scheduled`, `publishing`, `published`, `failed`, `rejected`, `missed` (see AUTOMATION.md) |
| source | text | `manual`, `autopilot`, `occasion`, `assistant` |
| sensitive | bool | religious/national occasion: approval can never be skipped |
| occasion_campaign_id | text FK null | |
| approved_by | text null | user id or `telegram:<chat_id>` |
| approved_at | timestamptz null | |
| external_id | text null | e.g. Telegram `message_id` once published |
| published_at | timestamptz null | |
| publish_key | text unique | idempotency key `pub:<post_id>:<version>`: one real send per version |
| version | int | bumped on every content/time edit (an edit after approval goes back to `pending_approval` for Autopilot posts) |
| deleted_at | timestamptz null | |

Index: (workspace_id, status, scheduled_at).

### post_events (audit log)
`id, workspace_id, post_id, from_status, to_status, actor_type (user|autopilot|system|owner_telegram|worker), actor_id null, reason text null, meta JSON, created_at`. Append-only. Every status change goes through `automation/state.py`, which writes this row in the same transaction.

### publish_attempts
`id, workspace_id, post_id, job_id, attempt int, started_at, finished_at, ok bool, error_code, error_message, response JSON`. Feeds the "publishing log" on the Scheduler page.

---

## 6. Automation

### automation_settings (one per workspace)
| Column | Type | Notes |
| --- | --- | --- |
| workspace_id | PK | |
| mode | text | `manual`, `approval` (default), `auto` |
| auto_confirmed_at | timestamptz null | required before `mode = auto` is accepted |
| auto_confirmed_by | text null | |
| configured | bool | |
| posts_per_week | int | 1 to 14 |
| days | JSON int[] | 0 = Sunday |
| times | JSON text[] | local `HH:mm` |
| platforms | JSON text[] | allowed platforms |
| active_hours | JSON | `{from: "09:00", to: "23:00"}` local; nothing publishes or notifies outside it |
| approval_channel | text | `app`, `telegram`, `both` |
| approval_lead_hours | int | how long before `scheduled_at` the approval request goes out (default 24) |
| occasion_lead_days | int | 7 / 10 / 14 (the UI's `leadDays`) |
| occasion_types | JSON | which occasion types to suggest |

`workspaces.automation_paused` is the kill switch (kept on the workspace so any code path can check it cheaply).

### jobs
| Column | Type | Notes |
| --- | --- | --- |
| id | text PK | `job_…` |
| workspace_id | text null | null only for global jobs (`daily_occasions_check` fan-out, `cleanup_old_files`) |
| type | text | see AUTOMATION.md |
| payload | JSON | |
| run_at | timestamptz | due time (UTC) |
| status | text | `queued`, `running`, `succeeded`, `failed`, `dead`, `cancelled` |
| attempts | int | |
| max_attempts | int | per type (default 5) |
| last_error | text null | no secrets |
| dedupe_key | text unique null | e.g. `publish_post:pst_1:v3`, `daily_occasions_check:2026-12-20` |
| locked_by | text null | worker id |
| locked_until | timestamptz null | lease; an expired lease means the worker died and the job can be picked again |
| finished_at | timestamptz null | |

Index: (status, run_at).

### channel_connections
| Column | Type | Notes |
| --- | --- | --- |
| id | text PK | |
| workspace_id | text | |
| platform | text | `telegram` now; `facebook`, `instagram`, `whatsapp` later with no schema change |
| status | text | `connected`, `disconnected`, `error` |
| display_name | text | e.g. bot username |
| credentials_enc | bytea | Fernet-encrypted JSON (bot token); never returned by the API |
| credentials_mask | text | `7381294056:••••••••kQ9x` |
| config | JSON | Telegram: `{channel_id, channel_title, owner_chat_id, update_offset, mode: polling|webhook}` |
| consent_at | timestamptz | explicit consent before connecting (CLAUDE.md security rule) |
| connected_by | text | |

Unique (workspace_id, platform) for the MVP.

### notify_me
`workspace_id, channel, created_at` (roadmap interest, Integrations page).

---

## 7. Occasions

### occasions (global catalog, seeded)
| Column | Type | Notes |
| --- | --- | --- |
| id | text PK | stable ids matching the frontend (`o1` Mother's Day …) |
| name_key | text | i18n key, e.g. `occasions.mothersDay` |
| type | text | `religious`, `national`, `social`, `commercial`, `global`, `business` |
| business_types | JSON | list or `"all"` |
| sensitive | bool | true for religious and national |
| rule | JSON | how to compute the date: `{kind: "gregorian", month: 3, day: 21}`, `{kind: "hijri", month: 10, day: 1}`, `{kind: "orthodox_easter_offset", days: 1}`, `{kind: "nth_weekday", month: 11, weekday: 4, n: -1}`, `{kind: "fixed_list"}` |
| duration_days | int | Ramadan 30, Eid 3, others 1 |

### occasion_dates (computed per year)
`occasion_id, year, date, approximate bool, source (computed|override), PK (occasion_id, year)`. Filled by the daily job for this year and next using `hijridate` / `dateutil`. An `override` row (the officially announced date) wins over `computed`.

### occasion_prefs (per workspace)
`workspace_id, occasion_id, off_year int null, hidden bool, ignored_year int null`.

### occasion_campaigns
`id, workspace_id, occasion_id, year, status (ready|approved|ignored|expired), prepared_by (auto|owner), include_offer, offer JSON, greeting JSON {text, image_id, scheduled_at}, announcement JSON {text, scheduled_at}, ai_call_ids JSON, created_at`. Unique (workspace_id, occasion_id, year): the daily job can never create two.

---

## 8. Assistant, chatbot, inbox, competitors

### conversations
`id, workspace_id, kind (assistant|data|customer), title, channel null (telegram…), external_chat_id null, customer_name null, status (bot|needsYou|done), tags JSON, created_by, updated_at, deleted_at`.
Assistant chats and real customer chats share this table; `kind` separates them.

### messages
`id, workspace_id, conversation_id, role (user|assistant|customer|bot|owner), text, card JSON null, follow_ups JSON null, external_message_id null, ai_call_id null, created_at`. Unique (conversation_id, external_message_id) so a Telegram update processed twice is stored once.

> Built in Phase 4e as their own tables: `customer_conversations` (`channel, external_chat_id, customer_name, status, tags, owner_read_at, first_seen_at, last_message_at`) and `customer_messages` (`role customer|bot|owner, text, ai, note limit|handover|unsupported, external_message_id, ai_call_id`), because the assistant already has its own tables. `notify_requests` (`workspace_id, channel`) stores "notify me". Limits are counted from `customer_messages`, so `chatbot_usage` was not needed.

### chatbot_settings (one per workspace)
`workspace_id PK, enabled, hours, location, menu, faqs JSON [{id,q,a}], tone, fallback (handover|collect), handover_message, limits JSON`.

`limits` (defaults from config, editable later): `max_message_chars: 1000` (longer customer messages are cut before the model sees them), `per_customer_per_10min: 10`, `per_customer_per_day: 50`, `per_conversation_ai_replies_per_day: 30`, `per_workspace_ai_replies_per_day: 500`. Every chatbot reply costs real USD even at 0 credits, so these are hard limits; see AUTOMATION.md 5.4.

### chatbot_usage
`workspace_id, customer_key (telegram user id), window_start, count, PK (workspace_id, customer_key, window_start)`: counters for the limits above (also counted per conversation and per workspace per day).

### competitors
`id, workspace_id, name, link null, pasted_text text null, profile JSON (CompetitorProfile, fields may be null = "not enough info"), added_at, deleted_at`.

### competitor_analyses
`id, workspace_id, covered JSON (competitor ids), you JSON, swot JSON, recommendations JSON, ai_call_id, created_at`. The latest row is "the" analysis.

---

## 9. AI usage, credits, billing

### ai_calls (one row per model call, including failed ones)
| Column | Type | Notes |
| --- | --- | --- |
| id | text PK | |
| workspace_id | text | |
| user_id | text null | null for jobs |
| task | text | `content_post`, `chatbot_reply`, … |
| provider | text | `anthropic`, `gemini`, `imagen`, `fake` |
| model | text | exact model id |
| prompt_version | text | e.g. `content_post/v2` |
| attempt | int | position in the fallback chain |
| input_tokens / output_tokens | int | cache read/write tokens too |
| images | int | image calls |
| cost_usd | numeric | computed from `registry.yaml` prices at call time |
| latency_ms | int | |
| ok | bool | |
| error_code | text null | `timeout`, `rate_limited`, `provider_error`, `invalid_output` |
| request_id | text null | provider request id for support |
| created_at | timestamptz | |

Prompts and outputs are **not** stored here (privacy and size); the business row (content item, image, message) stores the result.

### credit_accounts (one per workspace)
`workspace_id PK, monthly_allowance int, balance int, cycle_start, cycle_end, usd_cap_month numeric, usd_spent_month numeric`.

### credit_ledger
`id, workspace_id, delta int (negative = spend), reason (generation|refund|monthly_reset|plan_change|admin), task null, ai_call_id null, generation_id null, balance_after int, created_at`. Credits are reserved before the call and refunded if the call fails (the UI promises "the credit is not counted" on failure).

### invoices (demo)
`id, workspace_id, date, plan_id, amount_egp, billing (monthly|yearly), status ('paid'), demo bool = true`.

### plans (config table, seeded from the frontend's `plans` and `planFeatureRows`)
`id, monthly_price_egp, yearly_monthly_price_egp, credits, team_limit, brand_limit, features JSON`.

---

## 10. Notifications and preferences

### notifications
`id, workspace_id, user_id null (null = all members), kind (approval|occasion|publish_failed|credits_low|missed|automation_paused), params JSON, href, read_at null, sent_telegram_at null, created_at`. Matches `AppNotification`.

### notification_prefs
`user_id, workspace_id, data JSON (NotificationPrefs), PK (user_id, workspace_id)`.

## Style learning from previous posts

### style_screenshots
`id, workspace_id, original_file_id null (deleted after confirm unless keep_original), width, height, status (uploaded|cropped|confirmed), rects JSON {artwork, caption} normalized, artwork_file_id, caption_file_id (files with purpose style_crop), ocr_text, caption (owner-corrected), keep_original, created_by, created_at, confirmed_at, deleted_at`.

`rects` may also hold `product` (the owner's product area inside the artwork).

### products
`id, workspace_id, name, description, price null (never invented), category, notes, created_by, created_at, updated_at, deleted_at (soft delete)`.

### product_photos
`id, workspace_id, product_id, original_file_id (purpose product_photo, never changed), angle, width, height, quality JSON, light JSON, cutout_status, cutout_provider, raw_mask_file_id (product_mask), cutout_file_id (product_cutout, RGBA PNG), cutout_meta JSON {confidence, flags, refine, runs}, use_original, position, created_at, deleted_at`.

### brand_kits.style_profile and brand_kit_versions.style_profile
The Style Profile JSON (see AI-LAYER.md 6b), copied into every Brand Kit version so a version can be restored. It also holds `templates[]`: one Ad Template per old ad `{id, screenshotId, artworkFileId, aspect, value {format, productSlot, background, textSlots, bands, logoSlot, frame, margins}, confidence, overallConfidence, source, warnings, locked, pinned}`.

## Admin panel (site owners)

`workspaces` also has `suspended_at timestamptz null` and `suspend_reason text null`.

### admins
`id, name, email unique, password_hash null (until the invite link is used), last_login_at null, disabled_at null, created_at`. Separate from `users`.

### admin_tokens
Sessions (12 h) and one-time password links (48 h). Only the hash of a token is stored.

### admin_actions
The change log: which admin, which action, on whom, details, when.

### site_settings
Site-wide switches: AI, publishing, new sign-ups.

Admin routes use a guarded session (`app/db/admin.py`): it raises an error for any table outside its allow list and for private columns (captions, tokens, chat names).

### support_chats (one per workspace) and support_messages
The "contact us" chat between a business and the MINTA team. `support_chats`: `workspace_id PK, status (bot|waiting|answered), waiting_since, owner_unread, last_message_at`. `support_messages`: `id, workspace_id, role (owner|bot|admin), text, note (handover) null, author_name null, created_at`. Admins may read these two tables; `customer_conversations` and `customer_messages` stay blocked.

### reel_videos
One row per try at turning a saved reel idea into a clip: `id, workspace_id, content_id -> content_items, product_id null, seconds, script (copy of title, hook, scenes), status (queued|generating|ready|failed), error_code null, provider, model null, reserve_id (held credits), file_id null -> files, created_by, created_at, finished_at null`. Admins cannot read it.
