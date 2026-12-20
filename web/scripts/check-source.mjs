// Guards the "tokens and translation files only" rule:
//  - no raw hex / rgb() colors in app code (mock customer data is exempt),
//  - no Arabic-Indic digits (the product uses Western digits),
//  - every Arabic translation file (ar*.json) has an English twin with the same keys.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const files = [];
const walk = (dir) => readdirSync(dir).forEach((f) => {
  const p = join(dir, f);
  statSync(p).isDirectory() ? walk(p) : /\.(tsx?|css|json)$/.test(p) && files.push(p);
});
walk('src');

const problems = [];
const colorRe = /#[0-9a-fA-F]{3,8}\b|rgba?\(/;
const allowColor = (p, line) => p.includes(join('api', 'mock')) || /href="#|#main|#sg-|cmd-|SAMPLES|'#000000'/.test(line);
for (const p of files) {
  readFileSync(p, 'utf8').split('\n').forEach((line, i) => {
    if (/\.(tsx?|css)$/.test(p) && colorRe.test(line) && !allowColor(p, line)) problems.push(`${p}:${i + 1} raw color: ${line.trim()}`);
    if (/[\u0660-\u0669\u06F0-\u06F9]/.test(line)) problems.push(`${p}:${i + 1} Arabic-Indic digit: ${line.trim()}`);
  });
}

const keys = (o, pre = '') => Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' ? keys(v, `${pre}${k}.`) : [`${pre}${k}`]));
const dir = 'src/i18n/locales';
const load = (f) => new Set(keys(JSON.parse(readFileSync(join(dir, f), 'utf8'))));
for (const arFile of readdirSync(dir).filter((f) => /^ar(\..+)?\.json$/.test(f))) {
  const enFile = arFile.replace(/^ar/, 'en');
  const ar = load(arFile);
  let en;
  try { en = load(enFile); } catch { problems.push(`missing file: ${enFile}`); continue; }
  [...ar].filter((k) => !en.has(k)).forEach((k) => problems.push(`missing in ${enFile}: ${k}`));
  [...en].filter((k) => !ar.has(k)).forEach((k) => problems.push(`missing in ${arFile}: ${k}`));
}

problems.forEach((p) => console.log(p));
console.log(problems.length ? `\n${problems.length} problem(s).` : 'Source check passed: tokens only, Western digits, translation keys match.');
process.exit(problems.length ? 1 : 0);
