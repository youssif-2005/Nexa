# Home (Overview) Overrides

> **PROJECT:** MINTA | **Route:** `/app` | **Code:** `web/src/features/dashboard/`
> Read `../MASTER.md` first. Follows the "Overview" screen of the brand images; the numbers in those images are samples.

## Rule number one
Every number is counted from the account's own data (`GET /api/v1/dashboard/overview`). A channel that cannot publish yet says "Soon", it never shows a made-up number.

## Layout
- Greeting + two status pills (Autopilot, channels), then one next step with the page's only main button, then what is left to set up (gone when done).
- Wide: main area + side column. Main: flow card on the full width; under it "Ask about your business" (two rows high), the week chart, then channels and the funnel.
- Side column: four figures of the week, posts by state (donut), you next to the competitors.
- Cards follow the width of the page area (container queries), not the window. On a phone the flow becomes a vertical list.

## Components
- Flow card: 3 steps, 2 ways out, 1 result; every step opens its page. Violet glow = MINTA works on it, amber = waits for the owner, cyan glow = done.
- Week chart: all messages (`--chart-2`) and the ones handed to the owner (`--chart-1`), legend, tooltip, hidden table for screen readers.
- Posts by state use the status meaning: published cyan, scheduled blue, waiting amber, draft gray, did not go out red. Names and numbers are always written beside it.
- Empty account: each card says what will show up here and has one button to get there.

## Avoid
- Sample numbers, a second main button, more than two series in one chart.
