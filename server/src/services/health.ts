// Checks every live source with one small real request, so the Data sources
// page (and `npm run check:sources`) can say exactly what works.

import type { DB } from '../db.js';
import { config } from '../config.js';
import { fetchImports, summarize } from '../sources/comtrade.js';
import { fetchTariffYear } from '../sources/wits.js';
import { fetchText } from '../lib/http.js';
import { fetchRates } from '../sources/fx.js';
import { checkKey } from '../sources/terminal49.js';
import { recordStatus, type SourceId } from '../lib/status.js';

export interface Check {
  source: SourceId;
  ok: boolean;
  message: string;
}

async function attempt(source: SourceId, fn: () => Promise<string>): Promise<Check> {
  try {
    return { source, ok: true, message: await fn() };
  } catch (err) {
    return { source, ok: false, message: err instanceof Error ? err.message : String(err) };
  }
}

export async function runChecks(db: DB | null): Promise<Check[]> {
  const checks = await Promise.all([
    attempt('comtrade', async () => {
      const s = summarize(await fetchImports(702, '090111', 2023), 2023);
      if (!s) throw new Error('UN Comtrade answered but sent no figures for the test request');
      return `${config.comtradeKey ? 'Using your key.' : 'Using the free public preview.'} Test call: Singapore bought $${Math.round(s.valueUsd / 1e6)}m of green coffee in 2023.`;
    }),
    attempt('wits', async () => {
      const t = await fetchTariffYear('458', '090111', 2020);
      if (!t) throw new Error('WITS answered but sent no tariff for the test request');
      return `Test call: Malaysia's tariff on green coffee in 2020 was ${t.rate}%.`;
    }),
    attempt('overpass', async () => {
      const { status, text } = await fetchText('https://overpass-api.de/api/status', { source: 'OpenStreetMap', retries: 0 });
      if (status !== 200) throw new Error(`Overpass answered ${status}`);
      return /slots? available|Rate limit/i.test(text) ? 'Overpass is up.' : 'Overpass answered.';
    }),
    attempt('fx', async () => {
      const r = await fetchRates();
      return `Rates from ${r.date}: 1 USD = Rp ${Math.round(r.rates.IDR!).toLocaleString('en-US')}.`;
    }),
    attempt('terminal49', async () => {
      const r = await checkKey();
      if (!r.ok) throw new Error(r.message);
      return r.message;
    }),
  ]);
  if (db) for (const c of checks) recordStatus(db, c.source, c.ok, c.message);
  return checks;
}
