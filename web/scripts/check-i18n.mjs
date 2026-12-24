// Lists every English text passed to t() or tn() that has no Bahasa Indonesia line in src/id.ts.
// Run: npm run check:i18n --workspace web   (add --list to print every key)
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const src = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
const files = [];
(function walk(d) {
  for (const f of readdirSync(d)) {
    const p = join(d, f);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(tsx?|ts)$/.test(f) && f !== 'id.ts') files.push(p);
  }
})(src);

const str = String.raw`'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"`;
const unq = (m, a, b) => (a ?? b).replace(/\\(['"\\])/g, '$1');
const keys = new Set();
for (const f of files) {
  const s = readFileSync(f, 'utf8');
  for (const m of s.matchAll(new RegExp(String.raw`\b[tk]\(\s*(?:${str})`, 'g'))) keys.add(unq(m, m[1], m[2]));
  for (const m of s.matchAll(new RegExp(String.raw`\btn\([^,]+,\s*(?:${str})\s*,\s*(?:${str})`, 'g'))) {
    keys.add(unq(m, m[1], m[2]));
    keys.add(unq(m, m[3], m[4]));
  }
}
const idSrc = readFileSync(join(src, 'id.ts'), 'utf8');
const have = new Set();
for (const m of idSrc.matchAll(new RegExp(String.raw`^\s*(?:${str}|([A-Za-z_$][\w$]*))\s*:`, 'gm'))) have.add((m[1] ?? m[2] ?? m[3]).replace(/\\(['"\\])/g, '$1'));
const missing = [...keys].filter((k) => !have.has(k)).sort();
if (process.argv.includes('--list')) console.log(JSON.stringify([...keys].sort(), null, 1));
if (process.argv.includes('--missing')) console.log(JSON.stringify(missing, null, 1));
console.log(`${keys.size} texts, ${missing.length} without Bahasa Indonesia`);
if (missing.length && !process.argv.includes('--missing')) {
  for (const k of missing.slice(0, 50)) console.log('  ' + k);
  process.exit(1);
}
