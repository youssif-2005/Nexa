# AI Data Analyst Overrides

> **PROJECT:** MINTA | **Route:** `/app/analyst`
> Read `../MASTER.md` first. Rules here override the Master only where stated. Skill-generated raw version: `../_generated/pages/analyst.md`.

## Layout
- Three areas: file library (inline-start, 280 px, collapsible), main analysis (summary, metrics, charts, insights), chat panel (inline-end, 380 px; becomes a tab below 1280 px).

## Spacing / density
- High density for data, but summaries in plain sentences first, numbers second.

## Components
- Charts follow MASTER chart rules: tooltips, legends, `--chart-*` order, RTL axis. Chart cards have "explain this chart" (asks the Assistant).
- Chat answers stream token by token, can embed small charts and tables, end with thumbs up/down and Regenerate.
- File states: uploading (progress), analyzing (staged messages), ready, failed (reason + retry), unsupported type.

## Avoid
- Spinners longer than 2 s without text; presenting the AI as a human; tables without a text summary.
