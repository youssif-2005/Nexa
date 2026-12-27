# Admin Panel Overrides

> **PROJECT:** MINTA | **Route:** `/admin` (the people who run MINTA, not customers)
> Read `../MASTER.md` first. Rules here override the Master only where stated.

## Layout
- Its own shell (no assistant, credits or notifications): sidebar on the inline-start side from 1024 px, a drawer below it. The top bar always shows the "Admin" badge so nobody mistakes it for a business account.
- Density 7/10: stat tiles 4 > 2 columns, tables inside cards that scroll sideways on phones.

## Components
- Lists are tables with the shared `Table`; the business name is the link to its page. Filters live in the URL.
- Actions that change a business sit together on its page. Suspend and disable always ask for confirmation, with the action name on the button; plan and credits show what will change first.
- Site switches: label, one sentence on what happens when it is off, and a confirmation before turning anything off.
- Raw ids (job types, model names, error codes) are in the mono font when there is no translated name.

## Content rules
- Only real numbers. Test accounts are left out of the counts and have their own filter. AI cost is labeled as an estimate.
- Never show anything about a business's own customers, conversations, files or content. The page says so.

## Messages
- The inbox opens on chats waiting for a reply, longest wait first; the sidebar shows how many. Bot messages use the accent tint, a person's messages the primary color.
- The bot's state is always written above the chat, with one button to bring it back. The business sees "MINTA team"; admins see which admin wrote.
