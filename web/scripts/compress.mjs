// After the build, saves a gzip and a brotli copy of each text file, so the server can send
// the smaller copy without compressing on every request.
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, gzipSync, constants } from 'node:zlib';

const dist = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist');
let before = 0;
let after = 0;
(function walk(d) {
  for (const f of readdirSync(d)) {
    const p = join(d, f);
    if (statSync(p).isDirectory()) { walk(p); continue; }
    if (!/\.(js|css|html|svg|json|txt)$/.test(f)) continue;
    const buf = readFileSync(p);
    if (buf.length < 1024) continue;
    const br = brotliCompressSync(buf, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } });
    writeFileSync(p + '.br', br);
    writeFileSync(p + '.gz', gzipSync(buf, { level: 9 }));
    before += buf.length;
    after += br.length;
  }
})(dist);
console.log(`Compressed copies saved: ${Math.round(before / 1024)} kB of files become ${Math.round(after / 1024)} kB over the network`);
