# Image Studio Overrides

> **PROJECT:** MINTA | **Route:** `/app/images`
> Read `../MASTER.md` first. Rules here override the Master only where stated. Skill-generated raw version: `../_generated/pages/image-studio.md`.

## Layout
- Prompt and options on top (or inline-start panel on wide screens), results grid below; library as a second tab.

## Components
- "Use my Brand Kit" switch on by default, with a small row showing the brand swatches and logo that will be applied.
- Aspect ratio selector as visual chips (post 1:1, story 9:16, cover 16:9).
- Generation progress card per image (staged text + skeleton in the right ratio, so the grid does not jump).
- Images: responsive (`max-width: 100%`), lazy loaded, WebP placeholders, alt text from the prompt.

## Avoid
- Full-size images in the grid; fixed-width images that overflow on mobile.
