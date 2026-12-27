// Verifies WCAG AA for every pair in design-system/nexa/contrast-pairs.json,
// in both the light and dark themes of tokens.css, and for the text on every stop of the brand gradients. Exits 1 on any failure.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const dir = new URL('../../design-system/nexa/', import.meta.url);
const base = readFileSync(fileURLToPath(new URL('tokens.css', dir)), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const { pairs } = JSON.parse(readFileSync(fileURLToPath(new URL('contrast-pairs.json', dir)), 'utf8'));

const block = (selector, css = base) => {
  const start = css.indexOf(selector);
  if (start < 0) return {};
  const open = css.indexOf('{', start);
  const body = css.slice(open + 1, css.indexOf('}', open));
  return Object.fromEntries([...body.matchAll(/--([\w-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
};
const themes = { light: block('[data-theme="light"]'), dark: block('[data-theme="dark"] {') };
const shared = block('\n:root {');
const gradientPairs = [['on-cta', 'gradient-cta'], ['on-ai', 'gradient-ai']].flatMap(([fg, g]) => [...shared[g].matchAll(/#[0-9A-F]{6}/gi)].map(([bg]) => ({ fg: shared[`color-${fg}`], bg, min: 4.5, name: `${fg} on ${g} ${bg}` })));

const lum = (hex) => {
  const h = hex.replace('#', '');
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = parseInt(h.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => {
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
};
const value = (theme, name) => (name?.startsWith('#') ? name : theme[`color-${name}`] ?? theme[name]);

let failures = 0;
for (const [mode, theme] of Object.entries(themes)) {
  console.log(`\n${mode.toUpperCase()}`);
  for (const { fg, bg, min, name } of [...pairs, ...gradientPairs]) {
    const a = value(theme, fg);
    const b = value(theme, bg);
    if (!a?.startsWith('#') || !b?.startsWith('#')) {
      console.log(`  ?    ${fg} on ${bg}: missing or not a hex value`);
      failures++;
      continue;
    }
    const r = ratio(a, b);
    const ok = r >= min;
    if (!ok) failures++;
    console.log(`  ${ok ? 'pass' : 'FAIL'} ${r.toFixed(2).padStart(5)}:1 (min ${min})  ${name ?? `${fg} on ${bg}`}`);
  }
}
console.log(failures ? `\n${failures} pair(s) fail AA.` : '\nAll pairs pass AA in both themes.');
process.exit(failures ? 1 : 0);
