// Run with `npm run check:live`. Starts Muara with an empty, throwaway
// database and asks every live screen for real data, the way the web app does.
// It needs an internet connection. Add --github to also print GitHub notes.

import { openDb } from './db.js';
import { buildApp } from './app.js';
import { DemandService } from './services/demand.js';
import { ShipmentService } from './services/shipments.js';
import { TrustService } from './services/trust.js';
import { PriceService } from './services/prices.js';
import { AlertService } from './services/alerts.js';
import { fetchText } from './lib/http.js';

const github = process.argv.includes('--github');
const db = openDb(':memory:');
const demand = new DemandService(db);
const shipments = new ShipmentService(db);
const trust = new TrustService(db);
const prices = new PriceService(db);
const app = await buildApp({ db, demand, shipments, trust, prices, alerts: new AlertService(db, shipments, prices), serveWeb: false });

let failed = 0;
const lines: string[] = [];
const report = (ok: boolean, name: string, msg: string) => {
  if (!ok) failed++;
  const line = `${ok ? 'LIVE' : 'FAIL'}  ${name}: ${msg.replace(/\r?\n/g, ' ')}`;
  lines.push(line);
  console.log(line);
};
// GitHub shows these notes on the run page and through its API
const ghEscape = (s: string) => s.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
const get = async (url: string, body?: unknown) => {
  const r = await app.inject(body === undefined ? { method: 'GET', url } : { method: 'POST', url, payload: body as object });
  return { status: r.statusCode, json: r.json() as any };
};
const step = async (name: string, fn: () => Promise<string>) => {
  try {
    report(true, name, await fn());
  } catch (err) {
    report(false, name, err instanceof Error ? err.message : String(err));
  }
};
const usd = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`;

await step('Exchange rates', async () => {
  const r = await get('/api/fx');
  if (r.status !== 200) throw new Error(r.json.error);
  return `${r.json.date}: 1 USD = Rp ${Math.round(r.json.rates.IDR).toLocaleString('en-US')}, ${Object.keys(r.json.rates).length} currencies`;
});

for (const [market, name] of [['SGP', 'Singapore'], ['MYS', 'Malaysia']]) {
  await step(`Tariff, coffee to ${name}`, async () => {
    const r = await get(`/api/rules?product=coffee&market=${market}`);
    if (!r.json.tariff) throw new Error(r.json.tariffError || 'no tariff');
    return `${r.json.tariff.rate}% standard rate in ${r.json.tariff.year}, ${r.json.destination.length} papers on the list`;
  });
}

await step('Buyers, coffee in Singapore', async () => {
  const r = await get('/api/buyers?product=coffee&market=SGP');
  if (r.status !== 200) throw new Error(r.json.error);
  const withContact = r.json.buyers.filter((b: any) => b.hasContact).length;
  if (!r.json.buyers.length) throw new Error('OpenStreetMap answered with no businesses');
  return `${r.json.buyers.length} businesses, ${withContact} with contact details, for example ${r.json.buyers[0].name}`;
});

await step('World prices', async () => {
  const all: string[] = [];
  for (const p of ['coffee', 'cocoa', 'rice']) {
    const r = await get(`/api/prices?product=${p}`);
    if (r.json.errors.length) throw new Error(`${r.json.errors[0].label}: ${r.json.errors[0].message}`);
    for (const s of r.json.series) all.push(`${s.label} $${s.latestPerKg.toFixed(2)}/kg (${s.latest.date.slice(0, 7)})`);
  }
  return all.join(', ');
});

await step('Buyer check, a clean name', async () => {
  const r = await get('/api/trust', { name: 'Muara Live Check Example Trading', country: 'SGP', website: 'google.com', email: 'test@google.com' });
  if (r.status !== 200) throw new Error(r.json.error);
  const v = Object.fromEntries(r.json.checks.map((c: any) => [c.id, c.verdict]));
  const bad = r.json.checks.filter((c: any) => c.verdict === 'unknown' && c.id !== 'registry');
  if (bad.length) throw new Error(bad.map((c: any) => `${c.label}: ${c.detail}`).join('; '));
  return `OFAC ${v.ofac}, UN ${v.un}, website ${v.website}, email ${v.email}. ${r.json.checks[3].detail}`;
});

await step('Buyer check, a name on the US list', async () => {
  // AEROCARIBBEAN AIRLINES has been on the OFAC list (Cuba programme) for decades
  const r = await get('/api/trust', { name: 'Aerocaribbean Airlines', country: 'MYS' });
  const ofac = r.json.checks.find((c: any) => c.id === 'ofac');
  if (ofac.verdict !== 'fail') throw new Error(`expected a match, got "${ofac.verdict}": ${ofac.detail}`);
  return ofac.detail;
});

await step('Buyer check, Singapore register', async () => {
  const r = await get('/api/trust', { name: 'Singapore Airlines Limited', country: 'SGP' });
  const reg = r.json.checks.find((c: any) => c.id === 'registry');
  if (reg.verdict === 'unknown') throw new Error(reg.detail);
  return `${reg.verdict}: ${reg.detail}`;
});

await step('Sea route', async () => {
  const r = await get('/api/route?from=IDBLW&to=MYPKG');
  return `Belawan to Port Klang ${r.json.km} km`;
});

await step('Map tiles', async () => {
  const r = await fetchText('https://tiles.openfreemap.org/styles/positron', { source: 'OpenFreeMap' });
  if (r.status !== 200 || !r.text.includes('"layers"')) throw new Error(`OpenFreeMap answered ${r.status}`);
  return 'OpenFreeMap style loaded';
});

await step('Demand, green coffee in 15 countries', async () => {
  const started = Date.now();
  let r = await get('/api/demand?product=coffee');
  while (r.json.loading && Date.now() - started < 12 * 60_000) {
    await new Promise((res) => setTimeout(res, 5000));
    r = await get('/api/demand?product=coffee');
  }
  const ready = r.json.markets.filter((m: any) => m.state === 'ready');
  const errors = r.json.markets.filter((m: any) => m.state === 'error');
  if (!ready.length) throw new Error(errors[0]?.message ?? 'no country loaded');
  const sg = r.json.markets.find((m: any) => m.iso3 === 'SGP');
  const my = r.json.markets.find((m: any) => m.iso3 === 'MYS');
  const line = (m: any) => (m?.latest ? `${m.name} ${usd(m.latest.valueUsd)} in ${m.latest.year} (${Math.round((m.latest.indonesiaShare ?? 0) * 100)}% from Indonesia)` : `${m?.name}: ${m?.state}`);
  if (errors.length) throw new Error(`${ready.length} loaded, ${errors.length} failed: ${errors.map((m: any) => `${m.name}: ${m.message}`).join('; ')}`);
  return `${ready.length} of ${r.json.markets.length} countries loaded in ${Math.round((Date.now() - started) / 1000)} s. ${line(sg)}. ${line(my)}`;
});

await app.close();
if (github) console.log(`::${failed ? 'error' : 'notice'} title=Live check (${failed ? `${failed} failed` : 'all live'})::${ghEscape(lines.join('\n'))}`);
console.log(failed ? `\n${failed} check(s) failed` : '\nEvery live check worked');
process.exit(failed ? 1 : 0);
