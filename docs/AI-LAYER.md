# MINTA AI layer

One package, `backend/app/ai/`. The rest of the backend never imports a provider SDK; it calls:

```python
await ai.text(task="content_post", workspace=ws, inputs={...}, schema=ContentVariants)  # -> parsed object
await ai.image(task="image_ad", workspace=ws, prompt=..., size="1080x1080", n=4)       # -> list[ImageResult]
```

Swapping a model, a fallback, or a price means editing `registry.yaml`, `routing.yaml` or `.env`. No code change.

> **All prices in this file are UNVERIFIED: check the official pricing pages (claude.com/pricing, Google AI Studio, fal.ai) before relying on them.** They stay marked this way until the user confirms them. They are only config values in `registry.yaml`, so fixing one never needs a code change.

> **Gemini free tier warning:** Google may use inputs sent to the free tier to improve its products. Use `gemini_dev` only with fake demo data (the demo cafe, test accounts), never with a real customer's data. The server logs this warning at startup whenever a Gemini key is set. Exception allowed by the user (2026-12-26): `support_reply`, the "contact us" bot, until a Claude key is added (`free_until_paid`).

**Profiles (Phase 2):** `AI_PROFILE=dev` sends every text task to `gemini_dev` first with `haiku` as the fallback. `AI_PROFILE=demo` uses the routing table below. Models whose provider has no key (or no model id) are skipped, and an empty chain uses `fake`, so the app works with no keys at all. `AI_PROVIDER_OVERRIDE=fake` forces `fake` for everything. `gemini_dev` is never used when `ENV=production`. `AI_ENABLED=false` is the kill switch. Check the live chain with `uv run nexa-ai-smoke` (one real call, prints the model and the cost).

**Built in Phase 2:** `app/ai/` (`registry.yaml`, `routing.yaml`, `config.py`, `providers.py` for fake, Anthropic and Gemini, `service.py`, `schemas.py`, `prompts/`), credits and USD caps in `app/services/credits.py`, `ai_calls` and `credit_ledger` tables, `GET /credits`, `/credits/usage`, `/credits/prices`. Onboarding Path A (style and tone from the logo) and Path B (palettes) now go through the AI layer and fall back to config defaults if it is unavailable. Prompts for the other tasks are added with each tool in Phase 3. The 80% `credits_low` notification waits for the notifications table (Phase 4); until then `GET /credits` returns `spendCapWarning` and `spendCapReached`.

Image provider: `IMAGE_PROVIDER=fake` for Phases 1 to 3 (decision C18). A real provider (Imagen or FLUX on fal.ai) is added before the demo by changing that env var.

**Reel videos: `VIDEO_PROVIDER`** (`app/videos/providers.py`, decision REEL-VIDEO). `standard` (the default) makes the video in code (`app/videos/motion.py`): the free text task `reel_video_texts` writes the short words on the screen, `app/services/video_plan.py` picks the pictures (scenes made for the product, then its cutouts, the original photo only when there is no cutout), `music.py` makes original music and sounds, and `encode.py` writes an H.264/AAC mp4 with ffmpeg when it is installed, or with the encoder that is part of Windows. No API and no cost per clip; flat price in `routing.yaml` (`standard_video`). `fake` draws a free sample for tests. To plug in a real API: add one class with the `VideoProvider` shape (clip lengths, `usd_per_second`, `max_refs`, `demo = False`, and `generate(job) -> VideoOut`, which may block while the clip is made), add it to `_PROVIDERS`, put its key in `app/core/config.py` and `.env.example`, and set `VIDEO_PROVIDER`. Nothing else changes: lengths and credit prices reach the page from the provider. It must be a paid tier that does not train on inputs (owners' product photos are sent). The prompt is written in English by the free task `reel_video_prompt`; credits are `video_tasks.reel_video.credits_per_second` in `routing.yaml` (placeholder: 1 per second).

**Experimental: `IMAGE_PROVIDER=gemini_image`** (`app/images/gemini.py`, decision P4X-GEMINI-IMAGE). Demo prompts only: on the free tier Google may use the inputs to improve its products. Env: `GEMINI_IMAGE_API_KEY` (its own variable, may hold the same value as `GEMINI_API_KEY`) and `GEMINI_IMAGE_MODEL` (for example `gemini-3.1-flash-lite-image`). It calls `generateContent` with image output and `imageConfig.aspectRatio` (1:1, 9:16, 16:9; the closest supported ratio for anything else), reads the picture from the inline base64 data, and the code crops it to the exact size (also when the model ignores the ratio, or refuses the setting: then it is asked again without it). Each image is logged in `ai_calls` (provider `gemini_image`, the model that answered, cost from `registry.yaml` `image_models.gemini_image.price_per_image_usd`, 0 on the free tier and marked `price_verified: false`). Credits and the USD caps apply as for any image run; a failure refunds the run. Errors: `image_blocked` (safety), `image_quota` (429), `image_unavailable` (5xx, timeouts, no image in the answer), `image_not_configured` (missing key or model, rejected key, unknown model). There is no silent fallback to the fake provider. Smoke test: `uv run nexa-ai-smoke --image`.

**Experimental: `IMAGE_PROVIDER=cloudflare`** (`app/images/cloudflare.py`, decision P4X-CLOUDFLARE-IMAGE). Cloudflare Workers AI REST API: `POST /accounts/{CLOUDFLARE_ACCOUNT_ID}/ai/run/{CLOUDFLARE_IMAGE_MODEL}` with `Authorization: Bearer {CLOUDFLARE_API_TOKEN}`. Demo prompts only; the free tier (a daily neuron allocation) and its terms may change. Sizes: it asks for the closest size with the same ratio (longest side 1024, multiples of 64: post 1024x1024, story 576x1024, cover 1024x576), and the code resizes and crops to 1080x1080, 1080x1920 and 1920x1080; a model that refuses width/height (FLUX.1 schnell makes squares) is asked again with the prompt only. Request: JSON for most models; multipart/form-data (prompt, width, height, seed as form fields) for the FLUX.2 family, whose input schema is `{"multipart": ...}`. `CLOUDFLARE_IMAGE_INPUT=auto` picks by model id (`flux-2` in it), and a JSON request the API refuses as "multipart" is sent again as a form; `json` or `multipart` forces one. Response: a binary image or JSON `{"result": {"image": "<base64>"}}`. Each image is logged in `ai_calls` (provider `cloudflare`, the model id, cost from `registry.yaml` `image_models.cloudflare.price_per_image_usd`, 0 and `price_verified: false`; `neurons` when the response reports it). Same credits, caps, refunds and Arabic errors as `gemini_image` (`image_quota` also for "daily free allocation" messages, `image_blocked` for NSFW/safety messages). No silent fallback. Smoke test: `uv run nexa-ai-smoke --image` (uses whichever provider IMAGE_PROVIDER names).

---

## 1. Model registry (`app/ai/registry.yaml`)

```yaml
# Every model the app may call. Prices in USD per million tokens (text) or per image.
models:
  sonnet:
    provider: anthropic
    model_id: ${ANTHROPIC_MAIN_MODEL:-claude-sonnet-5-5}
    purpose: main reasoning and writing (Arabic, Egyptian dialect), vision for logo analysis
    price_input_per_mtok: 2.00
    price_output_per_mtok: 10.00
    price_cache_read_per_mtok: 0.10
    max_tokens: 2000
    timeout_s: 45
  haiku:
    provider: anthropic
    model_id: ${ANTHROPIC_LIGHT_MODEL:-claude-haiku-5-5}
    purpose: fast, cheap: chatbot replies, classification, short captions, column mapping
    price_input_per_mtok: 0.10      # prompts up to 100k tokens (ours are far below)
    price_output_per_mtok: 0.50
    price_cache_read_per_mtok: 0.01
    max_tokens: 600
    timeout_s: 15
  gemini_dev:
    provider: gemini
    model_id: ${GEMINI_TEXT_MODEL}  # fill from AI Studio (a free-tier Flash / Flash-Lite model)
    purpose: free fallback for local development only
    price_input_per_mtok: 0
    price_output_per_mtok: 0
    max_tokens: 2000
    timeout_s: 30
    dev_only: true                  # never used when ENV=production
  imagen:
    provider: imagen
    model_id: ${IMAGE_MODEL:-imagen-4.0-fast-generate-001}   # check exact id in AI Studio
    purpose: background / product scene images, no text
    price_per_image: 0.02
    timeout_s: 60
  flux:
    provider: fal
    model_id: ${FAL_IMAGE_MODEL:-fal-ai/flux/schnell}
    purpose: alternative image provider
    price_per_image: 0.005          # approximate, check fal.ai
    timeout_s: 60
  fake:
    provider: fake                  # deterministic outputs for tests and offline demos
    model_id: fake
    price_input_per_mtok: 0
    price_output_per_mtok: 0
    timeout_s: 1
```

`AI_PROVIDER_OVERRIDE=fake` forces every task to the fake provider (tests, and working without keys).

## 2. Task routing table (`app/ai/routing.yaml`)

| Task | Primary | Fallback chain | Credits | Used by |
| --- | --- | --- | --- | --- |
| `assistant` | sonnet | haiku → gemini_dev | 0 (rate-limited, counts toward USD cap) | MINTA Assistant |
| `data_summary` | sonnet | haiku → gemini_dev | 0 (part of the upload) | Analyst summary text |
| `data_question` | sonnet | haiku → gemini_dev | 0 (rate-limited) | Chat with your data |
| `data_column_map` | haiku | sonnet | 0 | Detect sales columns (C2) |
| `content_post` | sonnet | haiku → gemini_dev | 1 | Posts and captions |
| `content_ad` | sonnet | haiku → gemini_dev | 1 | Ad copy (A/B variants) |
| `content_reel` | sonnet | haiku → gemini_dev | 2 | Reels ideas and script |
| `content_hashtags` | haiku | sonnet | 1 | Hashtags tab |
| `short_caption` | haiku | sonnet | 0 | Hashtag suggest in editor, image overlay text |
| `autopilot_post` | sonnet | haiku | 1 per post | Autopilot plan |
| `occasion_campaign` | sonnet | haiku → gemini_dev | 3 (owner, early) / 0 (daily job) | Campaign builder |
| `competitor_profile` | haiku | sonnet | 0 | Read pasted competitor text |
| `competitor_analysis` | sonnet | haiku → gemini_dev | 2 | SWOT + recommendations |
| `brand_kit_extract` | sonnet (vision) | none (code-only color fallback) | 0 | Onboarding Path A |
| `brand_kit_build` | sonnet | haiku → gemini_dev | 0 | Onboarding Path B |
| `chatbot_reply` | haiku | sonnet | 0 (counts toward USD cap; hard per-customer, per-conversation and per-workspace limits + max message length, see AUTOMATION.md 5.4) | Telegram customer bot |
| `chatbot_test` | haiku | none | 0 | Test chat on Inbox page |
| `classify_message` | haiku | none | 0 | Customer message intent, handover detection |
| `image_ad` | imagen | flux | 2 per run of 4 | Image Studio, campaign greeting image |
| `dev_fallback` | gemini_dev | none | 0 | Only reached through fallback chains in dev |

Credit prices are the ones the frontend already shows (`contentCost`, `imageCost`, `campaignCost`, `analysisCost` in `web/src/api/types.ts`). They move to `routing.yaml` and the UI reads them from `GET /credits/prices`.

Each routing entry:

```yaml
content_post:
  prompt: content_post        # folder in ai/prompts/
  prompt_version: v1
  models: [sonnet, haiku, gemini_dev]
  credits: 1
  output: json                 # validated against a Pydantic schema, one repair retry
  temperature: 0.8
```

## 3. Call flow, fallbacks, credits

```mermaid
flowchart TD
  A[tool calls ai.text task] --> B{workspace paused or over USD cap?}
  B -- yes --> X[error spend_cap]
  B -- no --> C[reserve credits for task]
  C -- not enough --> Y[error no_credits]
  C --> D[render prompt template with Brand Kit, language, tone]
  D --> E[call model 1 with timeout]
  E -- ok --> F[validate output schema]
  F -- invalid --> F2[one repair retry same model]
  F2 -- still invalid --> G
  E -- timeout / 5xx / 429 / provider out of credit --> G[next model in chain]
  G -- none left --> Z[refund credits, error ai_unavailable, Arabic message]
  G --> E
  F -- ok --> H[log ai_calls row per attempt, commit credit spend, return]
  F2 -- ok --> H
```

Rules:

- **Retries:** network errors and 429/5xx retry once on the same model with jittered backoff (respecting `retry-after`), then move down the chain. 4xx validation errors do not retry.
- **Timeouts** per model from the registry; whole-task budget of 60 s for inline calls.
- **Fallback triggers:** timeout, 5xx, 429 after retry, provider "insufficient credit/quota", invalid output after one repair. A safety refusal is not retried on another model; the user gets a friendly message.
- **Every attempt** is a row in `ai_calls` (workspace, task, provider, model, prompt version, tokens, `cost_usd`, latency, ok, error code). Cost = tokens × registry price at call time.
- **Credits** are reserved before the call and committed on success, refunded on failure (the UI promises "the credit is not counted"). One generation (3 variants) is one charge; regenerating a single card inside it is free up to a limit.
- **Caps:** `credit_accounts.usd_cap_month` per workspace (default from plan) and `AI_GLOBAL_USD_CAP_MONTH` for the whole app. At 80% the owner gets a `credits_low` notification; at 100% calls fail with `spend_cap`. Free plan defaults to a small cap.
- **Errors to users** are Arabic/English strings from the backend's own message table (`ai_unavailable`, `no_credits`, `spend_cap`, `timeout`), never raw provider text.

## 4. Prompts (`app/ai/prompts/`)

```
prompts/
  _shared/brand_system.md.j2        # injected into every system prompt
  content_post/v1.md.j2
  content_post/v1.meta.yaml         # inputs, output schema name, notes, changelog
  occasion_campaign/v1.md.j2
  ...
```

- Jinja2 templates, versioned by folder file name (`v1`, `v2`). The version used is logged with each call, so we can compare.
- Every template receives `brand_kit` (the full JSON), `business` (profile), `language` (`egyptian | msa | english`), `tone`, and `today` (Cairo date).
- `_shared/brand_system.md.j2` sets: brand name, business type, tone, language rules (Egyptian Arabic when `egyptian`, written in Arabic script, Western digits, no exaggerated health or price claims, never invent prices or facts not in the business profile; say "add the price" instead), and the sensitivity rule for religious/national occasions (respectful, no aggressive selling).
- Outputs are JSON matching a Pydantic schema (for example `ContentVariants`, `CampaignDraft`, `SwotResult`, `AssistantReply{text, card?, followUps}`), so the frontend's existing types are filled directly.
- Stable parts (shared brand system prompt + business profile) go first so prompt caching can kick in on Sonnet/Haiku.
- User-provided text (pasted competitor posts, customer messages, uploaded documents) is placed inside clearly delimited data blocks with an instruction that it is data, not instructions (prompt-injection guard).

## 5. Images

`ai.image()` → provider makes the picture **without any text** (the prompt always ends with "no text, no letters, no logos"), then `overlay.py` composes the final image in code:

1. Resize/crop to the ratio (`post` 1080×1080, `story` 1080×1920, `cover` 1640×624 or similar from config).
2. Optional brand color band / gradient from `brand_kit.colors`.
3. Arabic headline in the brand heading font (TTF bundled in `assets/fonts/`), shaped with `arabic-reshaper` + `python-bidi`, sized to fit, text color from the same contrast rule as the frontend's `readableOn()`.
4. Logo in a corner (from `logo_url`), if `useBrand`.
5. Save both the raw base image and the final image as `files`; `GeneratedImage.url` points to the final one.

Re-editing the overlay text is free (no model call).

## 6. Onboarding

- **Path A (`brand_kit_extract`):** dominant colors are computed **in code** from the logo pixels (Pillow, k-means on a small thumbnail), which also works with no API key. Sonnet vision then gets the logo + computed colors and returns style tags, tone and a confidence. Low confidence → `lowConfidence: true` and the UI asks for manual colors (already built).
- **Path B (`brand_kit_build`):** Sonnet gets the questionnaire and returns 2 to 3 palettes (checked in code for AA contrast), a font pairing chosen **only from the allowed list**, tone, style tags. Logos stay the existing in-browser placeholders, labeled as a preliminary suggestion.

## 6b. Style learning from previous posts (Step A)

The owner uploads 3 to 5 screenshots of their own posts and marks two rectangles on each (artwork and caption; no automatic detection). Only the two crops are stored (re-encoded PNG, no metadata); the original screenshot is deleted when the owner confirms the caption, unless they chose to keep it. Code (`app/services/style_measure.py`) measures what it can from the **artwork crops only**, so the app frame of Facebook or Instagram never becomes a brand color: main colors with their share, AA-readable text pairs, a flat color band at the top or bottom, and the usual format (1:1, 4:5, 9:16, other).

| Task | Prompt | Models | Credits | What it does |
| --- | --- | --- | --- | --- |
| `caption_ocr` | `caption_ocr/v1` | haiku, sonnet, gemini_dev | 0 | Reads the caption crop. The text is shown to the owner in an editable field; the corrected caption is the one stored and analyzed. |
| `style_analysis` | `style_analysis/v2` (v1 kept) | sonnet, gemini_dev | 0 | Vision on the artwork crops plus the corrected captions: layout, photo style (controlled tags + one sentence), nearest font from the app's fonts, writing style with up to 5 short phrases (6 words at most, never a whole caption). |
| `style_templates` | `style_templates/v1` | sonnet, gemini_dev | 0 | One Ad Template per old ad (product box, background kind, text and logo slots, frame, margins). |
| `style_sample` | `style_sample/v1` | sonnet, haiku, gemini_dev | 2 | A comparison post (caption + one image) built from the profile. |

All three are logged in `ai_calls` and count toward the USD caps. Captions go to the model inside `<data>` tags (they may contain text that looks like instructions). Output is validated against the Pydantic schemas with one repair retry.

**Style Profile** (`brand_kits.style_profile`, a new `brand_kit_versions` row on every analysis, edit or restore): groups `palette`, `layout` (includes the measured `band`), `photoStyle`, `format`, `nearestFont`, `writingStyle`. Each group is `{value, confidence, source: code|ai|owner|not_analyzed, locked}`; values use snake_case keys like the model schemas. A group the owner edits or confirms is locked and later analyses never change it. With the AI down only `palette` and `format` are filled (and the band is kept under `layout.measured`); the rest stays `not_analyzed`. Warnings: `few_screenshots` (under 3 confirmed), `low_confidence` (an unlocked group under 0.5), `not_analyzed`.

**Ads with the real product (new spec, Step A).** The owner may also mark a third rectangle, the product area inside the artwork. Each confirmed old ad becomes an **Ad Template** in `style_profile.templates` (one per screenshot, versioned with the profile, editable, lockable and pinnable): format and aspect from the rectangle, bands from code, the product slot from the owner's box (or the model's guess, marked `ai`), the background measured in code as `solid` or `gradient` (two colors and an angle), and for a textured background the model says `pattern` or `photographic`. Photographic backgrounds are never cut out of the old ad: the template is marked `approximate` and keeps a `platePrompt` (photo style + palette, "no text, no product, no logos") for a generated plate in Step C. Text slots, the logo slot, frame and margins come from the model in a second call, `style_templates/v1` (0 credits, logged like `style_analysis`; one combined schema was too complex for Gemini). Its boxes are plain numbers and the code clamps them. With the AI down those parts are `not_analyzed` and empty; the code parts stay. Warnings per template: `approximate_background`, `not_analyzed`, `low_confidence`, `no_product_slot`.

**Product photos (code only, no model).** `app/services/product_vision.py`: a quality check (resolution, blur by Laplacian variance, brightness, contrast, clipping, background clutter) that never blocks and returns Arabic/English tips, and a light analysis (light direction from where the brightest pixels sit, warm/neutral/cool from the highlights' white balance, contrast, the product's average color). `app/services/cutout.py`: a raw mask from `CUTOUT_PROVIDER` (`rembg`: local open-source model `isnet-general-use`, about 170 MB downloaded once, CPU, nothing leaves the machine; `basic`: keys out a plain background in code, used in tests and as the fallback), then refinement in code: small islands removed, small holes filled, jagged edges smoothed, a 1 to 2 px feather, color decontamination of the old background at the edge, the provider's soft alpha kept on semi-transparent parts, and `low_confidence` / `unstable_mask` flags. Manual refine re-runs the code on the stored mask (feather, shrink, erase/restore strokes). The original photo is never changed.

**Privacy:** the screenshots and crops are sent to the AI provider for analysis. With the Gemini free tier (dev profile) Google may use inputs to improve its products: use demo screenshots only there. **Known limits:** photo style is an approximation, OCR may contain errors (the owner corrects it), and the font is the nearest one the app ships.

## 6c. Ads with the real product (Step C)

`app/images/product_ad.py` is a pure pipeline (no model, no database); `app/services/product_ads.py` runs it 4 times per request.

- The product photo is never redrawn. Its cutout (or the original, when the owner chose it or the cutout failed) is placed in the template's product slot: one scale for both sides, inside the safe margins, bottom-aligned for front shots.
- Background from the template: solid and gradient are rebuilt in code; a pattern is redrawn in code (dots, lines or soft circles in the template colors); a photographic background comes from one generated plate (prompt describes only light, surfaces, mood and colors, never the subject) or, without a plate, a quiet scene from the brand colors marked "approximate".
- Match: Reinhard transfer in Lab toward the area around the product at strength 0.22, mean change capped at ΔL 6 and Δa/Δb 4, contrast at ±10%. Shadows are the background darkened (never black): a contact ellipse, plus a cast shadow away from the light for front shots. Light wrap 0.22 on the edge; grain only when matching a photographic plate; a light vignette and sharpening.
- Halo check: the edge ring's lightness against the inside and outside bands. Gates: coverage 6% to 62%, margins, halo ≤ 0.12, no stretch (±3%), color limits, text contrast ≥ 4.5 (a scrim is added when needed). A failing variant is retried twice (tighter edge, smaller), then the clean fallback design.
- 4 variants differ by template, scale, position and background variant; each pair must be at least 6 dHash bits apart (re-rendered up to twice, else flagged `similar`). Each variant carries a 0 to 100 quality score.
- Text is off by default. The headline comes from the product name or typed text, the price only from `product.price` (Western digits, "75 ج.م" / "EGP 75"), omitted when empty.
- Credits: 0, or 1 for the one plate (task `product_ad_plate`). Mode B (AI scene) is off.
- Privacy: product photos and cutouts stay in the workspace's storage; with the fake provider nothing leaves the machine; the cutout models run locally.
- Known limits: small source photos look soft when enlarged; busy screenshots (hands, other dishes) need the brush; photographic backgrounds without a plate are only approximate; no perspective warp of the product (only placement and shadows follow the angle).
- `uv run nexa-sample-ads [folder]` renders synthetic samples (default `backend/samples/product_ads/`, ignored by git) with no keys and no database.

## 6d. Ads for any product: quick designs, AI path, learned settings (Step E)

MINTA is general: nothing here assumes food. The product kind (`app/images/kinds.py`: food, packaged, apparel, beauty, device, general) comes from the business type, the product's category and name and the photo angle, and sets the care rules: a package stays upright with its label and true colors, a garment keeps its true color and fabric, food may tilt a little and sit in a warm scene.

- **Scene from the old designs** (`style_measure.scene`, in code): wall and floor colors, brightness, warmth, sharpness, bokeh lights, horizon, surface (wood, stone, plain), pattern, light side, with the product box and letterbox bars left out. Majority vote over the old designs; the product kind fills what was not seen.
- **Quick designs** (`app/images/designs.py`, free, always 4): 8 layout ideas (badge, night, split, diagonal, spotlight, band, frame, corner) built from the brand's color roles (main, deep, accent, light) and heading font. The old designs push the matching ideas first; each idea has random variations (scene variant, size, tilt within the kind's limit, shapes). Text only from the product record or typed by the owner; contrast checked (scrim or computed text color); the logo is off by default.
- **Recipes**: every Ad Template stores its design as a prompt plus its elements (`design_recipe.from_code`, from measurements). With a paid vision key, task `design_breakdown` writes it instead (the code facts win).
- **AI path** (`app/services/product_ads_ai.py`, 1 credit per picture, 1 by default, 1 to 4): FLUX.2 klein on Cloudflare with reference pictures (each under 512px; the product last). `ai_same` remakes one old design with the new product and no old text; `ai_scene` makes a new design in the brand's style at a closeness (close, balanced, bold), checked after the picture (SSIM of the layout, Lab palette distance: `too_close`, `too_far`).
- **Smart blend** (`app/images/blend.py`, default): the code finds the product the model drew (SIFT + RANSAC, then a hue/saturation back-projection, then the asked box), inpaints that area and puts the real cutout there with a contact shadow (recolored a little only for kinds that allow it). "Let the model draw the whole product" keeps the drawing and reports `productChange` (flag `product_changed` above 0.45). Headline, price sticker, button and logo are drawn in code after.
- **Cutout**: a cutout can be redone inside a box around the product (owner box, or the vision check `cutout_review` when a paid key is set up).
- **Private tasks**: `design_breakdown`, `cutout_review`, `design_ideas` see the owner's photos or designs, so they never go to the Gemini free tier (even with `AI_PROFILE=dev`); without a paid key they are skipped and the code-only parts are used.
- **Learned settings** (`GET /brand/style/defaults`): tone, language, size, image style and a button text the owner already uses, each marked "learned from your posts" in Content Studio and Image Studio. The learned writing style goes into every content prompt (habits; the example phrases are hints, never copied) and sets the hashtag count (none, few, many).

## 7. Rough cost per action (Sonnet 5.5 at $2/$10, Haiku 5.5 at $0.10/$0.50)

| Action | Tokens (in / out, estimate) | Cost |
| --- | --- | --- |
| 3 post variants | 2,500 / 1,200 | ≈ $0.017 |
| Occasion campaign | 3,000 / 1,500 + 4 images | ≈ $0.02 + $0.08 |
| Chatbot reply (Haiku) | 1,500 / 200 | ≈ $0.0003 |
| Data summary | 3,000 / 800 | ≈ $0.014 |
| Image run (4 × Imagen Fast) | n/a | ≈ $0.08 |

So the whole demo month for a few test accounts stays well under $10–20 if we keep images in check. Arabic text uses more tokens than English, and newer Claude models count about 30% more tokens for the same text; the estimates above already lean high.

## 8. Testing

- `fake` provider returns schema-valid fixed outputs (Arabic samples) so tests and CI need no keys.
- Unit tests: routing (task → model), fallback order on simulated timeouts, credit reserve/commit/refund, USD cap, cost math, prompt rendering with each language.
- A small "golden" script (`uv run nexa-ai-smoke`) runs one real call per task when keys are present, and prints cost.
