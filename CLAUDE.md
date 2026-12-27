# MINTA: Project Context (read this first, every session)

This file is the single source of truth for the MINTA project. It was written from a long planning session. Follow it. If something here conflicts with a later instruction from the user, the user wins, and you should suggest updating this file.

> The product was called NEXA until 2026-12-27. The repo and folder names, `design-system/nexa/`, the `nexa-*` commands, cookies, storage keys and the database keep the old name on purpose: do not rename them.

> The team is Egyptian and works in Arabic. The product is Arabic-first (Egyptian dialect, RTL) with English as a second language. Talk to the user in Arabic (Egyptian, simple) unless they write in English. Keep code, comments and commit messages in English.

---

## 1. What we are building

**MINTA** is a startup-style SaaS platform (monthly subscription) that gives any business owner all their marketing tools in one place, powered by **ready-made AI models** (no model training, because of the short timeline).

This is a **graduation project and a college challenge** (field: AI / data). There are more than 1.5 months until the deadline (exact date and judging criteria are still unknown).

**Problem:** business owners juggle separate tools for data analysis, ad design, customer messaging and competitor tracking. It wastes time and is hard to keep organized.

**Solution:** one platform that learns the brand (logo, colors, tone) once and uses it in every tool.

**Target customers:** startups and new brands, e-shop owners, small and medium businesses, service companies, restaurants, cafes, pharmacies. Mostly non-technical owners.

**Slogan:** "كل تسويقك متوصّل في مكان واحد" / "All your marketing, connected." Secondary: "خلّي تسويقك أذكى". The name stands for Marketing, Intelligence, & Networked, Technology, Automation.

**Competitive edge:** everything in one platform on one Brand Kit; Arabic and Egyptian-dialect support; Autopilot publishing with owner approval; a smart occasions calendar that prepares seasonal campaigns; templates per business type.

---

## 2. User journey

1. Landing page (brief of the project, **Login** and **Sign up** buttons)
2. Sign up / Login
3. Onboarding (collect business info, build the Brand Kit)
4. Dashboard, with all marketing tools available
5. Daily use: analyze data, create content and images, schedule posts
6. Automation: Autopilot and the Smart Occasions Calendar

---

## 3. Onboarding and Brand Kit (key decision)

Ask: **"Do you already have a visual identity (logo and colors)?"**

- **Path A: Yes.** The customer uploads the logo and any materials (product photos, old posts). An AI model **infers** colors, style and tone. A review screen shows "this is what we understood, change anything?", then the Brand Kit is saved and all later designs are based on it.
- **Path B: No.** A short questionnaire (business description, 3 words describing the brand, brands they like, preferred tone). An AI model **builds the brand**: 2 to 3 logo options, color palette, fonts, tone of voice. The customer picks and tweaks. AI-made logos are labeled as a preliminary suggestion.

Onboarding is 4 steps: business (name, type, description, city, what it sells), identity (path A or B), audience and main goal (skippable), done. Competitors, connected accounts and data files are added later from their own pages; the home page lists what is left to set up.

**Brand Kit shape** (one structured JSON that every tool reads from):

```json
{
  "brand_name": "",
  "business_type": "",
  "colors": { "primary": "", "secondary": "", "accent": "" },
  "fonts": { "heading": "", "body": "" },
  "tone": "friendly | formal | youthful | premium",
  "language": "egyptian | msa | english",
  "style": "",
  "logo_url": ""
}
```

---

## 4. Tools inside the platform

| Tool | What it does | Scope |
| --- | --- | --- |
| AI Data Analyst | Upload Excel/Word/CSV; summaries, charts, insights; chat with the data; export report | MVP |
| Post and Caption Generator | Posts/captions in Arabic and Egyptian dialect using the Brand Kit | MVP |
| Image Studio | Branded ad images from the Brand Kit; image library | MVP |
| Ad Copy Writer | Ad texts for Facebook/Instagram with several variants | MVP |
| Reels Ideas | Short-video ideas and script | MVP (simple) |
| Content Calendar | Monthly content plan suggested by AI | MVP |
| Scheduler + Best time + Hashtags | Schedule and publish posts | MVP |
| Competitor Analysis + SWOT | Compare with competitors, AI SWOT | MVP (simplified) |
| Auto-Reply Chatbot | Answers customers from business info (Telegram) | MVP |
| MINTA Assistant | Global chat that knows the Brand Kit and data and connects the tools; returns action cards | MVP |
| Social Analytics, Unified Inbox, Mini CRM, Sales Forecast, Video Generator, Review Reply Assistant | Roadmap, shown as "coming soon" or polished mockups | Roadmap |

Extra ideas: **Workflows / ready campaigns** (pick a goal, the platform runs analysis, ideas, caption, image, scheduling in one chain) and a **Credits system** (each plan includes monthly generations). Plans: Free, Pro, Business (prices and numbers are placeholders; payment is a demo UI).

---

## 5. Autopilot (automatic publishing)

Three modes, chosen by the customer:

- **Manual:** MINTA generates, the customer publishes.
- **With approval (DEFAULT):** MINTA generates and schedules, sends a notification, the customer approves or edits with one click.
- **Fully automatic:** MINTA generates and publishes at the scheduled time. Requires an explicit confirmation by the customer.

Why approval is the default: the AI can get a price or a fact wrong, and a wrong post on a real business page is costly (human-in-the-loop).

If the owner does not approve a post before its scheduled time, it is NOT published: it becomes "Missed", the owner is notified and can reschedule.

Features: weekly/monthly plan generated automatically; a queue of upcoming posts (reorder/delete); pause button; publishing log; platform selection.

---

## 6. Smart Occasions Calendar

MINTA knows upcoming occasions and prepares a full campaign **7 to 14 days before** each one: an offer/discount idea, a greeting post with a branded image, an announcement post for the offer, and suggested timing. The customer approves, edits or ignores; then it is scheduled and published according to the chosen automation mode.

Occasion types: religious (Ramadan, Eid al-Fitr, Eid al-Adha, Hijri New Year, Mawlid), national (official holidays in Egypt), social (Mother's Day, Valentine's Day, Women's Day, Teacher's Day), commercial (White Friday, back to school, seasonal offers), global (New Year, Christmas if relevant), and business-specific (for example International Coffee Day for cafes, Pharmacist Day for pharmacies).

Messages adapt to the business type (for example a restaurant in Ramadan gets iftar/suhoor offers, a pharmacy gets health tips without exaggerated promotions).

**Sensitivity rule:** religious and national occasions ALWAYS require approval, even if the customer enabled fully automatic mode, and greetings stay respectful and non-aggressive. The customer can disable any occasion.

Technical notes: an occasions table (name, date, type, relevant business types); Hijri dates change every year, so update yearly or use a Hijri conversion library; a daily background job checks upcoming occasions and triggers campaign generation.

---

## 7. Architecture (planned)

Frontend web app (Landing, Dashboard, tools) calls **one Backend API**, which talks to: a database (users, Brand Kit, occasions, post queue, uploaded files), ready-made AI model APIs (text and data analysis, image generation), and a background **Scheduler** (Autopilot, scheduled publishing, daily occasions check). Publishing goes through the **Telegram Bot API first**; Meta (Facebook/Instagram) and WhatsApp are roadmap.

Technical principles:

- Brand Kit is stored as JSON and read by every tool.
- Work is in prompt design and API integration, not model training.
- Security: protect customer data; explicit consent before connecting any social account.

---

## 8. MVP scope (what we actually implement in the time we have)

- **Pages:** Landing, Pricing, Auth (with forgot password), Onboarding, Dashboard, Brand Kit, Integrations, Settings and Billing, Contact us (`/app/support`: MINTA's own bot, then the team), 404
- **Admin panel** (`/admin`, for the site owners only): businesses, AI usage, failures, messages from "Contact us", site switches, admins, change log. Admins never see a business's own customers, conversations or content (enforced in `backend/app/db/admin.py`)
- **Tools:** Data Analyst, Content Studio, Image Studio, Scheduler with Autopilot, Occasions Calendar, simplified Competitor Analysis, MINTA Assistant, Telegram chatbot
- **Publishing:** Telegram, in both "with approval" and "fully automatic" modes
- **Payment:** demo UI only
- **Everything else:** shown as roadmap/mockup, not built

---

## 9. Frontend requirements (summary)

Full details are in `docs/NEXA-Frontend-Prompt.md`. Key points:

- Very professional, clean, well-organized UI/UX; the top goal is to make life easy for a non-technical business owner (one primary action per screen, guided flows, progressive disclosure, everything AI-made is reviewable before going live).
- **Design system:** the MINTA brand sheet (2026-12-27: navy, violet, blue, cyan and green; Space Grotesk, IBM Plex Sans Arabic, JetBrains Mono for figures) on rules from the ui-ux-pro-max skill, persisted in `design-system/nexa/` (`MASTER.md`, `pages/<page>.md` overrides, `tokens.css`, `tokens.json`, `preview.html`). Always read `MASTER.md` and the page file before building any page, and use the skill for all UI/UX decisions. Colors exist only as design tokens, so the product can be re-themed in one place. Dark (default) and light mode.
- **Layout ("Clear", the version the owner chose out of six):** a side menu with 6 areas (home, content, publishing, products, customers, analysis; brand, accounts and settings sit behind the account button) and the pages of an area as tabs. The home page is the "Overview": one next step, then the business on one screen, with real numbers only. A post is made on one page, `/app/create`, always idea, text, picture, time.
- Arabic-first with full RTL, English ready from day one through i18n (AR/EN); logical CSS properties; Western digits and EGP formatting via `Intl`; responsive; accessible (WCAG AA).
- Stack (default, pending team confirmation): Vite + React + TypeScript + React Router, Tailwind, Radix/shadcn-style components, Lucide icons, react-i18next, TanStack Query, Zustand, React Hook Form + Zod, Recharts. Feature-based folders, a reusable design system, typed mock data, and an API client layer (mock now, real backend later).
- Demo brand for mock data: a fictional cafe, **"بن وحكاية" (Ben w Hekaya)**, owned by "Kareem".
- Build **one section at a time**, in the order defined in `docs/NEXA-Frontend-Prompt.md` (Foundation, Landing and Pricing, Auth, Onboarding, Dashboard, Data Analyst, Content Studio, Image Studio, Scheduler and Autopilot, Occasions, Competitors, Assistant, Chatbot and Inbox, Brand Kit, Integrations, Settings and Billing, final polish).

---

### Where the code lives

- `web/`: the frontend app (Vite + React + TS). See `web/README.md` for commands. Run `npm run check` before reporting a section (AA contrast in both themes, no raw colors, Western digits only, AR/EN keys match, type check).
- `design-system/nexa/`: tokens and design rules (source of truth for every visual value).
- Text on customer-brand colors is always computed (`readableOn()` in `web/src/lib/color.ts`); customer colors only appear inside `BrandSurface` previews.
- Fonts are self-hosted (Fontsource); no Google Fonts CDN in the app.
- Western digits (0 to 9) everywhere, through `web/src/lib/format.ts`.
- `backend/`: the API and job worker (Python 3.12 + FastAPI + uv). See `backend/README.md` (or the root `README.md`) for commands. Run `uv run pytest` before reporting a phase.
- Menu areas: `web/src/components/layout/areas.ts`. Home page: `web/src/features/dashboard/`, numbers from `GET /api/v1/dashboard/overview`. New post: `web/src/features/compose/`.
- `docs/`: `PHASE0-AUDIT.md` (frontend audit, conflicts C1 to C20), `API.md`, `DATA-MODEL.md`, `AI-LAYER.md`, `AUTOMATION.md`, and `DECISIONS.md` (one line per decision: add a line for every new decision).

---

## 9b. Backend and real data phase (started 2026-12-20)

Phases: 0 audit and plan (done), 1 foundation (auth, workspaces, Brand Kit, uploads, onboarding + Brand Kit page on the real API), 2 AI layer and credits, 3 core tools, 4 scheduler, Autopilot, occasions, Telegram, 5 billing placeholder, privacy page, delete-account action, seed, tests, security, demo. One phase at a time; run it, verify, commit, report in simple Egyptian Arabic, then stop until the user says go.

Key decisions (full list in `docs/DECISIONS.md`):

- Do not rewrite the frontend. Only `web/src/api/client.ts` changes, plus the allowed small changes C3 (analyst answer text), C4 (real image URL), C7 (competitor paste box), and what the user asks for. Anything still mocked is clearly marked.
- Secrets only in `.env` (`.env.example` committed). Never log keys or send them to the frontend. Telegram bot tokens are encrypted at rest.
- Every table is scoped by `workspace_id`. Times stored in UTC, shown in the workspace timezone (default `Africa/Cairo`).
- Email/password auth only; the Google button is hidden; password reset links are written to `backend/outbox/` (no email provider).
- Plan limits are enforced server-side behind `PLAN_LIMITS_ENFORCED`. The demo account is on the Business plan.
- Text models: Claude Sonnet 5.5 (main) and Claude Haiku 5.5 (light), via a config registry and task routing table. Gemini free tier only as a dev fallback. `AI_PROFILE=dev` sends text tasks to Gemini first (Haiku fallback), `demo` uses the routing table, no keys = fake provider; Gemini free tier only with fake demo data (Google may use the inputs). Image provider is `fake` for Phases 1 to 3, switched by `IMAGE_PROVIDER`. AI prices are unverified until the user confirms them.
- Post states: `draft, pending_approval, approved, scheduled, publishing, published, failed, rejected, missed`. Religious and national occasion posts always need the owner's approval.
- The Telegram chatbot has hard rate limits and a max message length (it costs money even at 0 credits).
- Priority if time runs short: auth/onboarding/brand kit, content + images, scheduler + Telegram publish + owner approval, occasions; then analyst and assistant; chatbot/inbox, competitors, billing last.

---

## 10. Demo scenario (the end-to-end story for the final presentation)

A cafe owner signs up (email and password; Google sign-in was dropped on 2026-12-20); uploads an existing logo and the AI infers colors and tone; uploads a sales spreadsheet and asks what sells best; generates a caption and an ad image for a new drink; adds two competitors and reads the SWOT; connects Telegram and turns on Autopilot in "with approval" mode; receives a Mother's Day campaign suggestion (offer, greeting post, announcement post), edits and approves it; sets up the chatbot to answer questions about opening hours.

---

## 11. Open decisions (ask the user, do not assume silently)

- Which real image provider to use before the demo (Imagen or FLUX on fal.ai)
- Confirmation of the AI prices in `docs/AI-LAYER.md`
- Deliverable: a working demo, a written report, or both
- Team size and each member's specialty
- Challenge judging criteria and the exact deadline

**Decided (2026-12-20):** backend stack and the Phase 0 plan (see section 9b and `docs/DECISIONS.md`).

**Decided (2026-12-27):** the name MINTA and its identity, version 1 of the layout, dark as the default theme, the Overview home page (lines MINTA, VERSION-1, DARK-DEFAULT, OVERVIEW and FONTS-2 in `docs/DECISIONS.md`).

**Decided (2026-12-19):** Arabic-first with English from day one; colors and fonts are chosen by the agent through the ui-ux-pro-max design system (`design-system/nexa/`), with both light and dark mode. The colors, fonts and default theme of that day were replaced on 2026-12-27.

---

## 12. How to work in this repo

1. Before coding anything non-trivial, give a short plan (3 to 6 lines), then build.
2. Build one section at a time and stop for the user's review. Do not start the next section on your own.
3. Never hardcode colors or user-facing strings; use tokens and translation files.
4. Do not add features outside this document without asking.
5. Keep the mock data layer behind an API client so the backend can replace it later.
6. After each section, report briefly: what was built, routes, main components, assumptions, suggested improvements.
7. If this file is out of date after a decision, propose an update to it.
