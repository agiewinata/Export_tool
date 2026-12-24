// Downloads the HS 2022 list once and prints it, trimmed and gzipped, for the phone preview and tests.
import { gzipSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';
const r = await fetch('https://comtradeapi.un.org/files/v1/app/reference/H6.json', { headers: { 'user-agent': 'Muara/1.0 (export platform; https://github.com/agiewinata/Export_tool)' } });
const j = await r.json();
const rows = j.results.filter((x) => /^(\d{2}|\d{4}|\d{6})$/.test(x.id)).map((x) => ({ id: x.id, text: x.text, parent: x.parent }));
console.log('rows', rows.length);
const gz = gzipSync(JSON.stringify({ results: rows })).toString('base64');
const lines = [];
for (let i = 0; i < gz.length; i += 6000) lines.push(`HSZ${String(i / 6000).padStart(4, '0')}:${gz.slice(i, i + 6000)}`);
writeFileSync('hs.txt', lines.join('\n') + '\n');
console.log('size', gz.length, lines.length);
