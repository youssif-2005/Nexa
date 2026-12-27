# MINTA automation engine

One generic job system drives everything that happens "later": publishing, Autopilot, occasions, Telegram approvals, chatbot replies, monthly resets and cleanup. Code lives in `backend/app/automation/`.

---

## 1. The worker

A single process (`uv run nexa-worker`, or the `worker` service in docker compose) loops every 2 seconds:

1. **Claim** up to N due jobs atomically:
   `UPDATE jobs SET status='running', locked_by=:me, locked_until=now()+lease, attempts=attempts+1 WHERE id IN (SELECT id FROM jobs WHERE status='queued' AND run_at<=now() ORDER BY run_at LIMIT N [FOR UPDATE SKIP LOCKED on Postgres]) RETURNING *`.
   Jobs whose lease expired while `running` (worker crashed) are put back to `queued`.
2. **Run** the handler for `type` with a timeout.
3. **Finish:** `succeeded`, or on error `queued` again with `run_at = now() + backoff(attempts)` (30 s, 2 min, 10 min, 1 h, 6 h, with jitter), or `dead` after `max_attempts` (owner notified if it was a publish).
4. **Recurring jobs:** each loop also inserts the next `daily_occasions_check` (06:00 Cairo), `monthly_credit_reset` and `cleanup_old_files` with a `dedupe_key` such as `daily_occasions_check:2026-12-21`. The unique key makes double inserts impossible, so there is no second scheduler.
5. **Telegram polling (dev):** a loop per connected bot calls `getUpdates` with the stored offset and enqueues work (C6 in PHASE0-AUDIT.md).

### Idempotency (never double-post)

- `publish_post` jobs have `dedupe_key = publish_post:<post_id>:v<version>`: one job per post version.
- Before sending, the handler moves the post `scheduled → publishing` with a conditional update (`WHERE status='scheduled' AND version=:v`). If 0 rows change, another run already took it: stop.
- After a successful send the post stores `external_id` (Telegram `message_id`) and becomes `published` in the same transaction. If the worker crashes between "Telegram accepted" and "DB saved", the retry sees status `publishing` with no `external_id`; it does **not** resend automatically, it marks the post `failed` with reason `unknown_outcome` and asks the owner to check (a duplicate post on a real page is worse than a missed one).
- Incoming Telegram updates are deduped by `update_id` (stored offset) and by `(conversation_id, external_message_id)`.

### Kill switch

`workspaces.automation_paused = true` (Scheduler "Pause" toggle, or `/pause` from the owner's Telegram):

- Every handler checks it first and stops without acting (`publish_post` leaves the post `scheduled`; when its time passes while paused, it becomes `missed`).
- Queued generation jobs for that workspace are cancelled; manual "Publish now" still needs the switch off.
- The customer chatbot keeps answering (it is not publishing), unless the chatbot toggle is off.

---

## 2. Job types

| Type | Scope | Trigger | What it does | Idempotency |
| --- | --- | --- | --- | --- |
| `publish_post` | workspace | at `scheduled_at` when a post becomes `scheduled` | Publishes through the channel adapter; records `publish_attempts` | `publish_post:<post>:v<version>` + conditional status update |
| `generate_scheduled_content` | workspace | weekly (Autopilot on), or "Generate plan" button | Plans next week's slots (settings, Cairo time), writes posts with `autopilot_post`, sets status by mode | `autopilot:<ws>:<iso-week>` |
| `send_owner_approval_request` (built as `notify_owner`, Phase 4c) | workspace | when a post enters `pending_approval` (sent at once in 4c; lead hours and active hours come later) | Sends the post with Approve / Edit / Reject buttons to the owner on Telegram and creates an in-app notification | `approval:<post>:v<version>` |
| `mark_missed` | workspace | at `scheduled_at` for posts still `pending_approval` | Moves them to `missed`, notifies the owner | `missed:<post>:v<version>` |
| `daily_occasions_check` | global | daily 06:00 Cairo | Recomputes this/next year's occasion dates; for each workspace, for each enabled relevant occasion entering its lead window, enqueues `prepare_occasion_campaign` | `daily_occasions_check:<date>` |
| `prepare_occasion_campaign` | workspace | from the daily check, or owner request | Generates offer idea, greeting post + image, announcement post, suggested times; saves `occasion_campaigns`; notifies the owner | unique (workspace, occasion, year) |
| `chatbot_reply` | workspace | incoming customer message on Telegram | Classifies (Haiku), answers from business info + Brand Kit, or hands over to the owner | `(conversation, external_message_id)` |
| `refresh_competitor_input` | workspace | owner edits pasted text, or weekly reminder | Re-reads pasted text into the profile (`competitor_profile`) | `competitor:<id>:<text-hash>` |
| `monthly_credit_reset` | workspace | at `cycle_end` | Resets balance to the plan allowance, new cycle, ledger row | `credit_reset:<ws>:<yyyy-mm>` |
| `cleanup_old_files` | global | daily 03:00 | Deletes blobs of soft-deleted files after 30 days, unsaved generations after 30 days, finished jobs after 60 days | `cleanup:<date>` |
| `notify_owner` | workspace | any of the above | One place that sends in-app + Telegram notifications, respecting prefs and active hours | `notify:<kind>:<ref>` |

---

## 3. Post state machine

```mermaid
stateDiagram-v2
  [*] --> draft: owner saves draft / Autopilot in Manual mode
  [*] --> pending_approval: Autopilot "with approval" / any sensitive post
  [*] --> scheduled: owner schedules own post / Autopilot fully automatic (non-sensitive)
  draft --> pending_approval: submit for approval
  draft --> scheduled: owner schedules
  pending_approval --> approved: owner approves (app or Telegram)
  approved --> scheduled: has a future time (same transaction)
  pending_approval --> rejected: owner rejects
  pending_approval --> missed: time passed without approval
  rejected --> pending_approval: restore (undo)
  missed --> scheduled: reschedule (owner action = approval)
  scheduled --> publishing: worker claims at time (not paused)
  scheduled --> missed: time passed while automation paused
  scheduled --> pending_approval: Autopilot post edited by someone other than the owner
  publishing --> published: channel accepted
  publishing --> failed: channel error after retries / unknown outcome
  failed --> scheduled: retry
  published --> [*]
```

Guards (in `automation/state.py`, the only code allowed to change `posts.status`):

- `sensitive = true` posts can only reach `scheduled` through an owner approval (`actor_type = user | owner_telegram`), never from `autopilot` or `system`, whatever the mode.
- `mode = auto` is only accepted when `auto_confirmed_at` is set.
- Editing caption, image or time bumps `version` (cancels the old `publish_post` job by dedupe key, enqueues a new one).
- Every transition writes a `post_events` row: who (`user`, `autopilot`, `system`, `owner_telegram`, `worker`), from, to, reason.

**Mapping to the current UI** (`PostStatus` in `web/src/api/types.ts`): `pending_approval → pending`, `approved` and `publishing → scheduled`, `rejected` hidden (the UI deletes with undo). `draft`, `scheduled`, `published`, `failed`, `missed` stay as they are.

---

## 4. Channel adapters

Facebook Pages are real since decision META-FB (`app/facebook/service.py` `FacebookAdapter`): text to `/{page}/feed`, image upload to `/{page}/photos`. Meta transient errors and network failures before sending are retried; error 190 (expired or revoked token) marks the connection and stops; a timeout after sending is `unknown_outcome` (never resent).

```python
class ChannelAdapter(Protocol):
    platform: str
    async def validate(self, credentials: dict) -> ConnectionInfo           # e.g. Telegram getMe
    async def publish(self, post: PostToPublish) -> PublishResult            # external_id or error
    async def send_message(self, to: str, text: str, buttons: list[Button] | None = None) -> str
    async def receive(self, raw_update: dict) -> list[InboundEvent]          # normalize webhook/poll updates
```

- `telegram.py` implemented first (Bot API over HTTPS with `httpx`; `sendMessage`, `sendPhoto`, `getUpdates`, `answerCallbackQuery`, `editMessageReplyMarkup`).
- `facebook.py`, `instagram.py`, `whatsapp.py` are stubs raising `ChannelNotAvailable`; the UI shows "coming soon". Adding one later = one adapter + config, no schema change (`channel_connections.platform`, `posts.platform` are plain text).
- `InboundEvent` kinds: `customer_message`, `owner_callback` (button press), `owner_command` (`/start <code>`, `/pause`, `/resume`, `/status`), `bot_removed`.

---

## 5. Flows

### 5.1 Autopilot "with approval" (default)

```mermaid
sequenceDiagram
  participant W as Worker
  participant AI as AI layer
  participant DB as Database
  participant TG as Telegram (owner)
  participant CH as Telegram channel
  W->>DB: generate_scheduled_content (weekly)
  W->>AI: autopilot_post x postsPerWeek (Brand Kit, Cairo slots)
  AI-->>W: captions
  W->>DB: posts status=pending_approval, credits spent
  W->>TG: send_owner_approval_request (Approve / Edit / Reject)
  alt owner approves in time
    TG-->>W: callback approve
    W->>DB: pending_approval -> approved -> scheduled (actor owner_telegram)
    W->>DB: enqueue publish_post at scheduled_at
    W->>CH: publish at time
    W->>DB: published + external_id
  else owner rejects
    W->>DB: rejected
  else no answer by scheduled_at
    W->>DB: missed, notify owner (reschedule with one click)
  end
```

Manual mode: same generation, posts saved as `draft`, no approval request. Fully automatic: posts go straight to `scheduled` **except sensitive ones**, which follow the approval path above.

### 5.2 Smart occasions

```mermaid
flowchart LR
  A[daily_occasions_check 06:00 Cairo] --> B[compute dates: gregorian rules, hijridate for Hijri, Orthodox Easter for Sham Ennessim, overrides win]
  B --> C{for each workspace and occasion: relevant to business type, enabled, not hidden, days left within leadDays 7-14, no campaign yet?}
  C -- yes --> D[prepare_occasion_campaign]
  D --> E[AI: offer idea if suitable, greeting post, announcement post, times]
  E --> F[image_ad without text + Arabic overlay in code]
  F --> G[save occasion_campaigns status=ready, notify owner in app + Telegram]
  G --> H{owner reviews in Campaign builder}
  H -- approve --> I[posts created scheduled, actor=user, sensitive kept]
  H -- ignore --> J[ignored this year]
  H -- nothing --> K[expires the day after the occasion]
```

- Business-type adaptation lives in the prompt (restaurant in Ramadan → iftar/suhoor offers; pharmacy → health tips, no aggressive promotions).
- Religious and national occasions: greeting text respectful, discount optional and soft; approval is always required even in fully automatic mode (the builder's "Approve and schedule" is that approval).
- Daily-job campaigns cost 0 credits (as the UI promises), but count toward the USD cap.

### 5.2b As built (Phase 4d)

- `app/automation/scheduler.py` `tick()` runs in the worker loop once a minute. Per workspace, in its own time zone: `daily_occasions_check` once per local day from 06:00 (dedupe `occasions:<ws>:<date>`), and from Thursday 06:00 `autopilot_plan` for next ISO week (dedupe `autopilot:<ws>:<week>`, skipped when paused, not configured, or the week already has a run).
- Autopilot (`services/autopilot.py`): slots = preferred days x times inside active hours (default 09:00-23:00), spread evenly, `posts_per_week` of them, built with zoneinfo (DST-safe; a time skipped by a clock change is dropped). One `autopilot_post` call writes the whole week with the last 20 captions passed in to avoid repeats; it must return one distinct post per slot. Credits: 1 per post, reserved together and refunded on any failure, so a run is all or nothing. `autopilot_runs` (unique workspace + ISO week) records done or stopped (no_credits, spend_cap, paused, error); a stopped run notifies the owner (in app and Telegram) and can be retried with the "Generate plan" button. Status: manual draft, approval pending_approval, auto scheduled only with `auto_confirmed_at` (set when the owner sends `autoConfirmed: true`, cleared when leaving auto); a slot on a relevant religious or national occasion day is sensitive and always pending_approval.
- Occasions (`app/occasions/catalog.py`, `services/occasions.py`): rules gregorian, hijri (hijridate, Umm al-Qura; 0 to 2 per Gregorian year, a second one keyed `year*10+1`), Orthodox Easter + 1 (Sham Ennessim), nth weekday (White Friday, back to school). `occasion_overrides` (key, year, date) replaces a computed date and clears "approximate". Offer level per occasion (none, soft, normal), lowered one step for pharmacies. One `occasion_campaigns` row per (workspace, occasion, year); `occasion_prefs` keeps hidden, off years and ignored years, so an ignored or switched-off occasion never comes back that year. The campaign is greeting + branded image + (where suitable) offer and announcement, with suggested times in the workspace time zone (greeting on the day at the first preferred time, announcement three days before in the evening). Its posts are created only when the owner approves it in the builder.

### 5.3 Telegram owner approval and linking

```mermaid
sequenceDiagram
  participant O as Owner
  participant APP as MINTA web
  participant API as Backend
  participant BOT as Owner's bot
  O->>APP: paste bot token (+ consent)
  APP->>API: POST /integrations/telegram
  API->>BOT: getMe (validate), encrypt + store token
  O->>APP: "Link my Telegram"
  APP->>API: POST /integrations/telegram/link-owner
  API-->>APP: t.me/<bot>?start=<one-time code>
  O->>BOT: /start <code>
  BOT->>API: update (poll or webhook)
  API->>API: code valid? save owner_chat_id
  Note over API,BOT: later, for each pending post
  API->>BOT: sendPhoto/sendMessage + inline buttons [Approve][Edit][Reject]
  O->>BOT: taps Approve
  BOT->>API: callback_query (post id, version, signed)
  API->>API: check chat_id == owner_chat_id, version current, state allows
  API->>BOT: answerCallbackQuery + edit message ("Approved ✓, publishes Thu 7:00 PM")
```

**Built in Phase 4c** (`app/telegram/approvals.py`, decision P4C-APPROVAL):
- When a post enters `pending_approval`, `state.py` enqueues `notify_owner` (`notify:<post>:v<version>`). It sends one text message to the linked owner chat: the time (workspace time zone, Western digits), a caption preview, an image note, a line for sensitive occasion posts, and buttons [✅ موافقة] [❌ رفض] and [✏️ تعديل في MINTA] (a URL to `/app/scheduler?tab=approvals&post=<id>`, which opens that post in the editor). If Telegram refuses the URL button (localhost in dev), the link goes into the text instead. No owner linked: nothing is sent, the approval waits in the app.
- Callback data: `a|<post_id>|<version>|<sig>` or `r|...`, `sig` = first 20 hex chars of HMAC-SHA256 over `<connection id>|<action>|<post id>|<version>`, with a key derived from `TELEGRAM_TOKEN_ENCRYPTION_KEY` (survives restarts, never leaves the server). About 45 bytes, under Telegram's 64.
- A tap acts only if: the tap comes from the linked owner chat (both `from.id` and the message chat), the signature matches (constant-time compare), the post belongs to the connection's workspace, the version is current, the post is still `pending_approval`, and its time has not passed (then it becomes `missed`). Otherwise the owner gets a clear Arabic answer (invalid button, old version, already approved/rejected/published, removed, time passed) and the message is edited to say so. Duplicate update_ids are skipped (4b), a second tap finds the post already handled, and the conditional update in `state.move` covers a race with the web app.
- Approve = `approved` then `scheduled`, reject = `rejected`, both through `state.move` with actor `owner_telegram` and the owner chat id; sensitive posts accept only owner actors (user or owner_telegram).
- Owner commands in the private chat (also set as the bot's menu with `setMyCommands`): `/status` (publishing on or paused, waiting approvals, scheduled count, next post, last published), `/pause` and `/resume` (the same kill switch as the app, `workspaces.automation_paused`). Other chats get "for the linked owner only".

**Setup page (Phase 4, Integrations):** a step-by-step Arabic guide with one card per step and a done mark: (1) open @BotFather, send `/newbot`, copy the token; (2) paste the token here (consent checkbox); (3) create a Telegram channel; (4) add the bot to the channel as an admin with "post messages"; (5) type the channel username here; (6) press "Link my Telegram" and send `/start` to the bot. A clear **Test connection** button then checks all of it at once (token valid, bot is channel admin, owner linked) and sends a test message to the owner, showing which step failed in plain words.

### 5.4 Customer chatbot

```mermaid
flowchart LR
  A[customer writes to the bot] --> B[receive: dedupe by update_id]
  B --> C[store message in conversation kind=customer, cut to max_message_chars]
  C --> L{within limits? per customer 10 per 10 min and 50 per day, per conversation 30 AI replies per day, per workspace 500 per day}
  L -- no --> M[one fixed reply: the owner will answer soon, no AI call, notify owner once]
  L -- yes --> D[chatbot_reply job]
  D --> E[classify_message Haiku: question / order / complaint / other]
  E --> F{answerable from hours, location, menu, FAQs?}
  F -- yes --> G[chatbot_reply Haiku with Brand Kit tone] --> H[send reply, store]
  F -- no --> I[fallback: handover message or ask for phone, status needsYou, notify owner]
```

**Built in Phase 4e** (`app/services/chatbot.py`, decision P4E-CHATBOT):
- One model call per message (`chatbot_reply`, Haiku, 0 credits, logged in `ai_calls`): the schema returns `intent`, `answered`, `source` and `reply`, so there is no separate `classify_message` call. The prompt gets the owner's info, the last 8 messages (300 chars each) and the new message, each inside `<data>` tags.
- Not answered (orders, bookings, complaints, anything not in the info), or the AI is down: the fixed handover message (or "leave your phone" for `collect`), status `needsYou`, one notification a day per chat (`message`, also sent to the owner's Telegram). While a chat is `needsYou` the bot stays quiet; the owner replies from the inbox and marks it done.
- Limits are counted from the stored messages (no counter table): more than 10 customer messages in 10 minutes or 50 in 24 hours, 30 AI replies per chat or 500 per workspace in 24 hours -> one fixed "the owner will reply" message (once a day), no model call, `needsYou`.
- Bot off: messages are still stored and the owner is notified; nothing is sent. Photos, voice and files: one fixed reply ("I can read text only"), then the owner.
- The linked owner chat gets a hint instead of bot answers (test from the chatbot page or another account).

---

## 6. Time and active hours

- All `run_at` and `scheduled_at` values are UTC. Slots like "Thursday 19:00" are computed in the workspace timezone (`zoneinfo`, default `Africa/Cairo`, which has daylight saving time again since 2023, so never use a fixed +2/+3 offset).
- Approval requests and notifications respect `active_hours`; a request that would fall at night is sent at the start of the next active window (as long as that is before `scheduled_at`, otherwise immediately).
- Tests use an injectable clock, so "time passing" (missed posts, lead windows, month reset) is tested without waiting.
