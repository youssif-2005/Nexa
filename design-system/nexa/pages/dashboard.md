# Dashboard Overrides

> **PROJECT:** NEXA | **Route:** `/app`
> Read `../MASTER.md` first. Rules here override the Master only where stated. Skill-generated raw version: `../_generated/pages/dashboard.md`.

## Layout
- Bento grid inside the app shell: row 1 = 4 stat cards; row 2 = pending approvals (wide) + upcoming occasion; row 3 = latest data insight (chart) + NEXA suggestions; quick actions as a compact row under the greeting.
- 4 > 2 > 1 columns at 1440 / 1024 / 768.

## Spacing / density
- Medium-high density (7/10): card padding `--space-lg`, gaps `--space-md`.

## Color
- Neutral cards; status pills for approvals; the occasion card may use `--color-primary-soft`.

## Components
- Stat card: label, big tabular number, small trend with icon and text.
- Approval item: thumbnail, caption preview (2 lines, expandable), platform, time, Approve (primary) / Edit / Reject.
- New account: a "complete your setup" checklist replaces empty widgets, each with one action.

## Avoid
- Marketing-style sections or sales CTAs (the raw skill output suggested a corporate landing structure here; ignore it).
