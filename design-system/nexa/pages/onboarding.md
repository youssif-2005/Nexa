# Onboarding Wizard Overrides

> **PROJECT:** MINTA | **Route:** `/onboarding`
> Read `../MASTER.md` first. Rules here override the Master only where stated. Skill-generated raw version: `../_generated/pages/onboarding.md`.

## Layout
- Focused full-screen wizard without the app sidebar: top progress stepper, centered content column (max 640 px; 960 px for the Brand Kit review screen), sticky footer with Back / Skip / Next.

## Spacing / density
- Low density. One question group per screen.

## Components
- Stepper shows which steps are required. Skip is visible on skippable steps only.
- Path A / Path B choice as two large selectable cards with an illustration each.
- AI analysis step: staged progress messages ("بنقرا اللوجو...", "بنستخرج الألوان...", "بنحدد الأسلوب...") with the accent color; never a bare spinner.
- Brand Kit review: editable color swatches (color picker + hex input), tone as selectable chips, live mini preview of a post using `--brand-*` tokens.

## Motion
- Step change: 200 ms fade/slide in the reading direction (mirrored in RTL), none under reduced motion.

## Avoid
- A forced linear tour; losing answers on refresh; hard offset shadows or brutalist effects (the raw skill output suggested them; they do not fit MINTA).
