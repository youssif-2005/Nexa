# Auth Pages Overrides

> **PROJECT:** MINTA | **Route:** `/login, /signup, /forgot-password`
> Read `../MASTER.md` first. Rules here override the Master only where stated. Skill-generated raw version: `../_generated/pages/auth.md`.

## Layout
- Split layout: form on the inline-start half, brand visual (product preview + tagline) on the other half; visual hidden below 1024 px.
- Form max width 400 px, one column.

## Components
- "Continue with Google" first (fastest path), then a divider, then email fields.
- Visible labels, password show/hide toggle, strength meter with text (not color only).
- Submit shows loading then success or an error near the field. On error keep every value the user typed (password may be cleared) and mark only the failing fields.

## Avoid
- Placeholder-only inputs; no feedback after submit; resetting the form after an error.
