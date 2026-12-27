# Scheduler and Autopilot Overrides

> **PROJECT:** MINTA | **Route:** `/app/scheduler`
> Read `../MASTER.md` first. Rules here override the Master only where stated. Skill-generated raw version: `../_generated/pages/scheduler.md`.

## Layout
- Header with view switch (Calendar / Queue) and "New post" (primary). Autopilot panel as a prominent card at the top (collapsible once configured); approval inbox as a tab with a count badge.

## Spacing / density
- High density for calendar and queue (7/10).

## Components
- Calendar: month and week, week starts Saturday in Arabic (Egypt), Sunday-to-Saturday order mirrors in RTL. Post chips show platform icon, time, status pill.
- Autopilot modes as 3 selectable cards (Manual, With approval = default + "موصى به", Fully automatic). Choosing Fully automatic opens a confirm dialog that states the risk in plain words.
- Fixed note: religious and national occasion posts always need approval.
- Publishing log: timeline list with status icons.

## Avoid
- Status by color only; long captions breaking calendar cells (truncate with tooltip/expand).
