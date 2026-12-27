# Content Studio Overrides

> **PROJECT:** MINTA | **Route:** `/app/content`
> Read `../MASTER.md` first. Rules here override the Master only where stated. Skill-generated raw version: `../_generated/pages/content-studio.md`.

## Layout
- Brief form panel on the inline-start side (360 px), results on the other side; tabs above results (Posts, Ad Copy, Reels, Hashtags). On mobile the brief collapses to a summary bar.

## Components
- Credits cost shown on the Generate button ("توليد · 1 كريديت"), button variant `ai`.
- 3 result cards (AI output card from MASTER): inline edit, copy, regenerate, "Send to Image Studio", "Schedule". Long text truncates with "عرض المزيد".
- Reel cards (results and library): "make this video" button (`ai` variant) opens a dialog with length, optional real product and cost; the product the idea names (or the only one) is preselected, and choosing no product shows an info note that the video will be words and logo only; then a waiting note in accent-soft, a 9:16 player (click to play, never autoplay), download and "new video". A failed try keeps the last good clip visible.
- Saved library: search + filters, realistic Arabic sample posts for the demo cafe.

## Avoid
- Lorem ipsum; layout overflow from long Arabic captions or hashtags (wrap hashtags as chips).
