# Landing Page Overrides

> **PROJECT:** MINTA | **Route:** `/`
> Read `../MASTER.md` first. Rules here override the Master only where stated. Skill-generated raw version: `../_generated/pages/landing.md`.

## Layout
- Pattern: Product Demo + Features (from the skill). Full-width sections, content max 1200 px, section padding `--space-3xl` to `--space-4xl`.
- Order follows `docs/NEXA-Frontend-Prompt.md` Section 2. The hero product visual is a real-looking dashboard mockup built from app components (no video needed; if a demo video is added it needs captions, a visible play/pause and no autoplay under reduced motion).

## Spacing / density
- Low density (spacious). One idea per section, short Arabic headlines.

## Color
- Neutral surfaces; violet only on the primary CTA ("ابدأ مجاناً") and key highlights. The Autopilot and Occasions spotlight may use a `--color-primary-soft` band to stand out. No per-segment color tests.

## Typography
- Hero headline `--text-5xl` (mobile `--text-3xl`), `--font-heading`, weight 700. Supporting paragraph `--text-lg`.

## Components
- Feature cards in a bento grid (8 tools). Sticky navbar with Login (ghost) and Sign up (primary).
- Scroll reveal: 12 px fade-up, 350 ms, once per element, off under reduced motion.

## Avoid
- Presenting the AI as a human; fake testimonials or fake client logos (this is a graduation project; use "who it is for" instead of social proof).
