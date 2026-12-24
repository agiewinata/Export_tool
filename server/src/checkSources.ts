// Run with `npm run check:sources`. Calls every live data source once and
// prints whether it works from this machine.

import { runChecks } from './services/health.js';

const NAMES: Record<string, string> = {
  comtrade: 'UN Comtrade (demand)',
  wits: 'World Bank WITS (tariffs)',
  overpass: 'OpenStreetMap (buyers)',
  fx: 'Exchange rates',
  terminal49: 'Terminal49 (tracking)',
};

const checks = await runChecks(null);
let failed = 0;
for (const c of checks) {
  if (!c.ok && c.source !== 'terminal49') failed++;
  console.log(`${c.ok ? 'OK  ' : 'FAIL'}  ${NAMES[c.source]}: ${c.message}`);
}
process.exit(failed ? 1 : 0);
