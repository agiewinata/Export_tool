// Run with `npm run check:sources`. Calls every live data source once and
// prints whether it works from this machine.

import { openDb } from './db.js';
import { runChecks } from './services/health.js';
import { TrustService } from './services/trust.js';
import { PriceService } from './services/prices.js';

const NAMES: Record<string, string> = {
  comtrade: 'UN Comtrade (demand)',
  wits: 'World Bank WITS (tariffs)',
  overpass: 'OpenStreetMap (buyers)',
  fx: 'Exchange rates',
  terminal49: 'Terminal49 (tracking, needs a paid key)',
  ofac: 'US sanctions list (buyer check)',
  un: 'UN sanctions list (buyer check)',
  acra: 'Singapore company register (buyer check)',
  rdap: 'Domain records (buyer check)',
  fred: 'World prices (price watch)',
  telegram: 'Telegram alerts (optional, free)',
  whatsapp: 'WhatsApp alerts (optional, paid)',
};
const OPTIONAL = new Set(['terminal49', 'telegram', 'whatsapp']);

// A throwaway database, so the check never touches your saved data
const db = openDb(':memory:');
const checks = await runChecks(db, { trust: new TrustService(db), prices: new PriceService(db) });
let failed = 0;
const lines: string[] = [];
for (const c of checks) {
  if (!c.ok && !OPTIONAL.has(c.source)) failed++;
  lines.push(`${c.ok ? 'OK  ' : OPTIONAL.has(c.source) ? 'OFF ' : 'FAIL'}  ${NAMES[c.source] ?? c.source}: ${c.message}`);
}
console.log(lines.join('\n'));
if (process.argv.includes('--github')) {
  const esc = (s: string) => s.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
  console.log(`::${failed ? 'error' : 'notice'} title=Data sources (${failed ? `${failed} failed` : 'all working'})::${esc(lines.join('\n'))}`);
}
process.exit(failed ? 1 : 0);
