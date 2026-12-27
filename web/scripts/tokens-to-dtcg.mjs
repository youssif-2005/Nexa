// Regenerates design-system/nexa/tokens.json (W3C DTCG) from tokens.css,
// which stays the single source of truth. Run after editing tokens.css.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const dir = new URL('../../design-system/nexa/', import.meta.url);
const css = readFileSync(fileURLToPath(new URL('tokens.css', dir)), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const block = (marker) => {
  const start = css.indexOf(marker);
  const open = css.indexOf('{', start);
  const body = css.slice(open + 1, css.indexOf('}', open));
  return Object.fromEntries([...body.matchAll(/--([\w-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
};
const type = (k, v) =>
  /^(#|rgb)/.test(v) ? 'color'
  : /^(shadow|glow)/.test(k) ? 'shadow'
  : /^(gradient|aurora)/.test(k) ? 'gradient'
  : k.startsWith('font-') ? 'fontFamily'
  : k.startsWith('weight') ? 'fontWeight'
  : k.startsWith('duration') ? 'duration'
  : k.startsWith('ease') ? 'cubicBezier'
  : /^(leading|z-)/.test(k) ? 'number'
  : v.startsWith('var(') ? undefined
  : 'dimension';
const tokens = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, { $value: v, ...(type(k, v) && { $type: type(k, v) }) }]));

const out = {
  $schema: 'https://design-tokens.org/schema.json',
  $description: 'MINTA design tokens (DTCG). Generated from tokens.css, which is the source of truth. Theme-dependent tokens are under light and dark.',
  light: tokens(block('[data-theme="light"]')),
  dark: tokens(block('[data-theme="dark"] {')),
  global: tokens(block('\n:root {')),
};
writeFileSync(fileURLToPath(new URL('tokens.json', dir)), JSON.stringify(out, null, 2) + '\n');
console.log(`tokens.json: ${Object.keys(out.light).length} light, ${Object.keys(out.dark).length} dark, ${Object.keys(out.global).length} global`);
