# MINTA web (frontend)

Arabic-first React app. Section 1 (Foundation and Design System) is built; later sections replace the placeholder pages.

## Commands

```bash
npm install
npm run dev          # http://localhost:5173 (open /styleguide)
npm run build        # type check + production build
npm run check        # AA contrast (both themes) + source rules + type check
npm run tokens:json  # regenerate design-system/nexa/tokens.json after editing tokens.css
```

## Where things live

| Path | What |
| --- | --- |
| `../design-system/nexa/tokens.css` | The only place colors, fonts, sizes, motion are defined (light + dark) |
| `../design-system/nexa/contrast-pairs.json` | Token pairs that must pass AA; used by the check script and `/styleguide` |
| `src/styles/index.css` | Self-hosted fonts, Tailwind wired to the tokens (Tailwind's default colors are removed) |
| `src/i18n/locales/{ar,en}.json` | All interface text |
| `src/lib/format.ts` | Numbers, money (EGP), dates, Hijri dates, always with Western digits |
| `src/lib/color.ts` + `components/ui/BrandSurface.tsx` | Customer brand colors, scoped to previews, with computed readable text |
| `src/api/` | Typed models, mock data (Ben w Hekaya cafe), API client, React Query hooks. Swap `client.ts` for the real backend |
| `src/components/ui/` | Design-system components |
| `src/components/layout/` | App shell: sidebar, top bar, notifications, command palette (Ctrl+K), mobile drawer and bottom nav, assistant button and panel |
| `src/app/` | Router, route guards, providers |
| `src/features/styleguide/` | `/styleguide` living style guide |

## Mock auth (until Section 3)

`/login` and `/signup` show a temporary "Sign in with a demo account" button and `/onboarding` a "Mark setup as finished" button, so the route guards can be tested. Clear site data to sign out, or use the account menu.
