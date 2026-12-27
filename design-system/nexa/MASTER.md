# MINTA Design System: Master File

> **LOGIC:** before building any page, read this file, then `design-system/nexa/pages/<page>.md` if it exists. Page rules override this file only where they say so.
> **Values:** every color, font, size, radius, shadow and duration lives in `tokens.css` (source of truth) and `tokens.json` (DTCG copy). Components use tokens only, never raw hex or px values.

**Project:** MINTA (Arabic-first AI marketing SaaS for small business owners)
**Generated with:** ui-ux-pro-max 2.15.0, query "AI chatbot platform marketing SaaS", category AI/Chatbot Platform, dials Variance 4 / Motion 3 / Density 6
**Curated:** 2026-12-19, re-branded 2026-12-27. The raw tool output is kept in `_generated/` for reference.

---

## 1. Provenance: what came from the skill and what was adjusted

The look comes from the **MINTA brand sheet** (2026-12-27) on the "Clear" layout the owner chose out of six. The skill's
rules (contrast, touch size, RTL, states, motion) still apply to everything. The first plan (2026-12-19) is in git history.

| Area | Decision | Why |
| --- | --- | --- |
| Name and logo | MINTA: folded-ribbon M + drawn wordmark (A without the bar, cyan dot). `components/layout/Logo.tsx`, never retyped as text | Marketing, Intelligence, & Networked, Technology, Automation |
| Slogan | "كل تسويقك متوصّل في مكان واحد" / "All your marketing, connected." | Brand sheet |
| Theme | Dark is the default, light is one click away | The brand sheet is dark; light is our own version of it |
| Colors | Navy `#0B101A`, card `#161C2C`, inner card `#222A3C`, AI violet `#8B5CF6`, link blue `#5A80E3`, result cyan `#2CDBEF`, growth green `#3DEA7E`, text `#F4F7FF` | Brand sheet, exact in dark; light uses deeper steps of the same hues so text passes AA |
| Main button | `bg-cta` (cyan to blue) with dark text | Brand sheet; 7:1 and better |
| AI actions | `bg-ai` (violet to blue) with white text: "write", "make", the customer's own chat bubble | One color means "MINTA does this" |
| Results | Cyan border and glow for "it is out"; violet glow for "MINTA is working on it" | The flow card on the home page |
| Fonts | Space Grotesk (Latin, headings), IBM Plex Sans Arabic (Arabic), JetBrains Mono (`.metric`: big figures only) | Brand sheet |
| Charts | Dark `#8B5CF6 #2CDBEF #F5B83D #5A80E3 #3DEA7E`, light `#7C3AED #0E9DB5 #C2780C #3F66D6 #16A34A`, fixed order | Brand colors. The dark cyan, amber and green are brighter than the usual chart range: kept because they are the brand's, and every series has a legend and a table |

---

## 2. Color roles (see `tokens.css` for light and dark values)

| Role | Token | Use |
| --- | --- | --- |
| Primary | `--color-primary`, `--color-on-primary`, `--color-primary-hover` | Active nav, selected states, links (`--color-primary-text` for violet used as text) |
| Primary soft | `--color-primary-soft`, `--color-on-primary-soft` | Selected row, active tab background, highlighted chips |
| Gradients | `--gradient-cta`, `--gradient-ai`, `--gradient-bar`, `--gradient-progress`, `--aurora`, `--glow-violet`, `--glow-cyan` | Main button, AI actions, bars, progress, page background, and the two glows. Nothing else gets a gradient |
| Accent | `--color-accent`, `--color-on-accent`, `--color-accent-text`, `--color-accent-soft` | Results and AI suggestions |
| Surfaces | `--color-background`, `--color-surface`, `--color-surface-2` | Page, cards/dialogs, sunken areas and table headers |
| Text | `--color-foreground`, `--color-muted-foreground`, `--color-disabled-foreground` | Body, helper text, disabled |
| Lines | `--color-border` (decorative), `--color-border-strong` (inputs, 3:1+), `--color-ring` (focus) | |
| Status | `--color-success|warning|danger|info` + `-soft` + `--color-on-*-soft` | Post statuses, toasts, alerts. Always paired with an icon or label, never color alone |
| Charts | `--chart-1` to `--chart-5`, `--chart-grid`, `--chart-axis` | Categorical order is fixed across the product |
| Customer brand | `--brand-primary`, `--brand-secondary`, `--brand-accent`, `--brand-on-*`, `--brand-font-*` | Only inside previews of generated posts, images and ads, through the `BrandSurface` component. `--brand-on-*` (text on brand colors) is computed with `readableOn()` from `--brand-text-light` / `--brand-text-dark`, never hardcoded. If neither reaches 4.5:1, the Brand Kit page warns the customer |

**Post status mapping:** Draft = neutral, Pending approval = warning, Scheduled = info, Published = success, Failed = danger, Missed = danger-soft with a clock icon.

---

## 3. Typography

- **Latin and headings:** Space Grotesk (variable). **Arabic:** IBM Plex Sans Arabic (400 to 700), in headings too. **Figures:** JetBrains Mono through `.metric`, only for the big numbers of the overview and chart totals.
- Self-hosted through Fontsource packages, imported in `web/src/styles/index.css`. No Google Fonts CDN in the app. Readex Pro stays only as one of the customer's brand font choices.
- Scale: 12 / 14 / 16 / 18 / 20 / 24 / 30 / 36 / 48 px (`--text-xs` to `--text-5xl`). Body never below 16 px; 12 px only for captions.
- Line height: 1.7 for Arabic body, 1.3 for headings (Arabic glyphs need more room than Latin).
- No letter-spacing on Arabic text (it breaks letter joining). No italics for Arabic; use weight for emphasis.
- Numbers: Western digits, `font-variant-numeric: tabular-nums` in tables, stats and prices.

---

## 4. Layout, spacing, shape

- Spacing scale 2 / 4 / 8 / 16 / 24 / 32 / 48 / 64 / 96 px. App pages use 16 to 32; landing sections use 64 to 96.
- App shell: side menu 256 px on the inline-start side with 6 areas (`components/layout/areas.ts`), the pages of an area as tabs on top. Content max 1080 px on tool pages, 1440 px on the home page, 1200 px on the public pages.
- Breakpoints: 375, 768, 1024, 1440. Below 1024 the sidebar becomes a drawer; below 768 a bottom nav with at most 5 items.
- Radius: 12 px controls, 18 px cards, 22 px dialogs, full for pills and avatars.
- Elevation: borders first, shadows sparingly (`--shadow-sm` on cards, `--shadow-lg` on popovers, `--shadow-xl` on dialogs).
- Dashboards and tool overviews use a **bento grid** (skill style "Bento Box Grid", RTL full): 4 to 2 to 1 columns.

---

## 5. RTL rules

- Logical properties only (`margin-inline-start`, `inset-inline-end`, `text-align: start`). Never `left` / `right` in components.
- Mirror directional icons (arrows, chevrons, back, send, undo/redo order). Do NOT mirror: play/pause, checkmarks, clocks, logos, charts' time axis direction for numbers, media controls.
- Chat: user messages on the inline-end side, assistant messages on the inline-start side; typing dots animate in reading direction.
- Charts: in RTL put the Y axis on the right; time still reads oldest to newest in the reading direction. Legends start at inline-start.
- Mixed text: wrap English words, numbers, emails, URLs and code in `<bdi>` or `dir="ltr"` with `unicode-bidi: isolate`.
- Progress bars and steppers fill from inline-start.

---

## 6. Components (behavior; values come from tokens)

- **Button:** variants primary (`bg-cta`), secondary (outline, `--color-border-strong`), ghost, destructive, and `ai` (`bg-ai`, used for "Generate" actions). Heights 36 / 44 / 52 px; touch target never below 44 px. Loading state keeps width and shows a spinner plus label ("بيكتب...").
- **Input / Select / Textarea:** visible label above, helper text below, error text below the field with an icon. Border `--color-border-strong`; focus ring `--focus-ring-width` in `--color-ring`. Never placeholder-only labels. On error, keep everything the user typed.
- **Card:** `--color-surface`, 1 px `--color-border`, `--radius-lg`, padding 24 px. Hover lift only for clickable cards (shadow change, no layout shift).
- **Dialog:** `--radius-xl`, overlay `--color-surface-overlay`, focus trapped, Escape closes, max width 560 px; a destructive confirm repeats the action name on the button.
- **Toast:** bottom inline-start, auto-dismiss 5 s (errors stay), Undo action where possible.
- **Badge / status pill:** soft background + text + icon.
- **EmptyState:** icon, one-line title, one sentence, one primary button.
- **Skeleton:** matches final layout; shimmer disabled under reduced motion.
- **AI output card (signature component):** context chip ("Using: Brand Kit + your data"), streamed text, label "AI-generated, review before publishing", actions: Edit, Regenerate, Copy, Use / Schedule, thumbs up/down.
- **Stepper:** numbered, shows done / current / upcoming, Skip and Back always visible on skippable steps.

---

## 7. Motion

- Durations 100 / 150 / 200 / 300 / 400 ms; ease-out for enter, ease-in for exit (exit faster than enter).
- Hover and press: 150 to 200 ms color/shadow changes. Page enter: 12 px fade-up, 300 ms. Scroll reveal on the landing only.
- AI feedback: typing dots while waiting, token-by-token streaming, progress with steps for long jobs (image generation, file analysis). Never a bare spinner for more than 2 seconds; never a wait without a message.
- `prefers-reduced-motion`: all durations drop to 0 (done in `tokens.css`), streaming text appears in chunks without animation.

---

## 8. Icons and imagery

- **Lucide** only, 20 px in UI, 24 px in empty states, stroke 1.75. Icon-only buttons need an `aria-label` and a tooltip.
- No emojis as icons. Platform logos (Telegram, Facebook, Instagram, WhatsApp) as official SVGs, unmodified.
- Placeholder images for generated content use the customer's `--brand-*` colors, not MINTA's.

---

## 9. Accessibility (non-negotiable)

- Text contrast >= 4.5:1, UI components and focus rings >= 3:1, in BOTH themes. Pairs live in `contrast-pairs.json`; `npm run check:contrast` (in `web/`) fails on any miss, and `/styleguide` shows the live result.
- Visible focus ring on every interactive element; logical tab order that follows RTL reading order.
- Skip link to main content; landmarks (`header`, `nav`, `main`, `aside`).
- Status never shown by color alone. Forms announce errors (`aria-describedby`, `aria-invalid`), live regions for toasts and streaming answers.

---

## 10. Anti-patterns (do NOT use)

- Heavy chrome, gradients outside the four named ones, glassmorphism on data surfaces
- Slow or silent AI feedback; spinners longer than 2 s without text
- Presenting the AI as a human (it is "MINTA Assistant", with an AI label)
- Emojis as icons; mixed icon sets
- Placeholder-only inputs; clearing a form after an error
- Hover-only actions (owners use phones); layout-shifting hovers
- Raw hex, px or font names in components
- Letter-spacing or italics on Arabic text
- Auto-advancing carousels without pause

---

## 11. Pre-delivery checklist (every page)

- [ ] Read MASTER.md and the page override file
- [ ] Tokens only, no raw values; strings from translation files
- [ ] Works in AR (RTL) and EN (LTR), light and dark
- [ ] Loading, empty, error (and out-of-credits where relevant) states present
- [ ] Keyboard path works, focus visible, contrast passes
- [ ] 375 / 768 / 1024 / 1440 px, no horizontal scroll
- [ ] `prefers-reduced-motion` respected
- [ ] One primary action per screen
