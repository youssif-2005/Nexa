# Pricing Page Overrides

> **PROJECT:** MINTA | **Route:** `/pricing`
> Read `../MASTER.md` first. Rules here override the Master only where stated. Skill-generated raw version: `../_generated/pages/pricing.md`.

## Layout
- Sections: headline > monthly/yearly toggle > 3 plan cards > comparison table > credits explainer > FAQ > final CTA.

## Color
- All plan cards use the same surface and border; the recommended plan (Pro) gets a `--color-primary` border and a "الأكثر اختياراً" badge. No per-plan colors.

## Components
- Each card: name, placeholder price (clearly marked as demo), one-line fit ("مناسب لـ..."), credits per month, 5 key features, one CTA.
- Comparison table: sticky first column, check/cross icons with text for screen readers.
- Prices with `Intl.NumberFormat` in EGP, tabular numbers.
