# MINTA Assistant Overrides

> **PROJECT:** MINTA | **Route:** `/app/assistant + floating panel`
> Read `../MASTER.md` first. Rules here override the Master only where stated. Skill-generated raw version: `../_generated/pages/assistant.md`.

## Layout
- Full page: conversation history list (inline-start, 280 px) + centered chat column (max 760 px). Floating panel: 420 px drawer on the inline-end side, full screen on mobile.

## Spacing / density
- Low density, focus on the conversation.

## Components
- Context chip at the top: "بيستخدم: الهوية + بياناتك".
- Suggested prompts as chips on an empty chat.
- Typing indicator (3-dot pulse), streamed answers, action cards (drafted post, campaign plan, chart) with buttons ("أضف للجدولة", "افتح في استوديو الصور").
- Every answer: copy, regenerate, thumbs up/down; label as AI.

## Avoid
- Presenting the assistant as a human (no human name or human photo); static answers with no next action.
