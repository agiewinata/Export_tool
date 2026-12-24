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

await step('Exchange rates, second source', async () => {
  const r = await get('/api/fx');
  const c = r.json.check;
  if (!c || c.error) throw new Error(c?.error ?? 'no second source');
  const gap = (c.gap * 100).toFixed(2);
  if (c.gap > 0.02) throw new Error(`${c.source} gives Rp ${Math.round(c.idr)}, ${gap}% away from the ECB rate`);
  return `${c.source} ${c.date}: Rp ${Math.round(c.idr).toLocaleString('en-US')}, ${gap}% from the ECB rate`;
});

await step('Bahasa Indonesia answers', async () => {
  const r = await app.inject({ url: '/api/rules?product=coffee&market=SGP', headers: { 'x-lang': 'id' } });
  const j = r.json() as any;
  if (j.indonesia[0].title !== 'Nomor Induk Berusaha (NIB)') throw new Error(`got "${j.indonesia[0].title}"`);
  return `${j.indonesia[0].title}; ${j.destination[0].title}`;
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
  const r = await get('/api/trust', { name: 'Muara Live Check Example Trading', country: 'MYS', website: 'google.com', email: 'test@google.com' });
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
  const letters = db.prepare("SELECT value FROM cache WHERE key = 'acra:letters'").get() as { value: string } | undefined;
  if (letters) console.log(`ACRA letter map: ${letters.value}`);
  if (reg.verdict !== 'pass') throw new Error(`${reg.verdict}: ${reg.detail}`);
  return `${reg.verdict}: ${reg.detail}${letters ? ` Letter map was rebuilt: ${letters.value}` : ''}`;
});

await step('Buyer check, Singapore register, a name typed without its ending', async () => {
  // DBS BANK LTD. is live; an older business also called DBS BANK is terminated. The live one must win.
  const r = await get('/api/trust', { name: 'DBS Bank', country: 'SGP' });
  const reg = r.json.checks.find((c: any) => c.id === 'registry');
  if (reg.verdict !== 'pass') throw new Error(`${reg.verdict}: ${reg.detail}`);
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
  const mirror = (m: any) => (m?.mirror ? `${m.name}: market says ${usd(m.mirror.marketReportsUsd)}, Indonesia says ${m.mirror.indonesiaReportsUsd === null ? 'nothing' : usd(m.mirror.indonesiaReportsUsd)}` : `${m?.name}: no mirror`);
  return `${ready.length} of ${r.json.markets.length} countries loaded in ${Math.round((Date.now() - started) / 1000)} s. ${line(sg)}. ${line(my)}. Cross-check, ${mirror(sg)}; ${mirror(my)}`;
});

await step('Supplier prices, green coffee in Malaysia', async () => {
  const r = await get('/api/demand?product=coffee');
  const my = r.json.markets.find((m: any) => m.iso3 === 'MYS');
  const sup = my?.latest?.topPartnerNames ?? [];
  const priced = sup.filter((x: any) => typeof x.pricePerKg === 'number');
  if (!priced.length) throw new Error('no supplier has a price per kg');
  const indo = my.latest.indonesiaPricePerKg;
  return `${priced.length} of ${sup.length} suppliers priced: ${priced.slice(0, 4).map((x: any) => `${x.name} $${x.pricePerKg.toFixed(2)}/kg`).join(', ')}. Indonesia $${indo?.toFixed(2) ?? 'none'}/kg (${my.latest.year})`;
});

await step('Busiest months, green coffee', async () => {
  const started = Date.now();
  let r = await get('/api/seasons?product=coffee');
  while (r.json.loading && Date.now() - started < 12 * 60_000) {
    await new Promise((res) => setTimeout(res, 5000));
    r = await get('/api/seasons?product=coffee');
  }
  if (r.json.error && !r.json.seasons.some((s: any) => s.months.length)) throw new Error(r.json.error);
  const withMonths = r.json.seasons.filter((s: any) => s.months.length);
  if (!withMonths.length) throw new Error('no country has monthly figures');
  const mon = (n: number) => new Date(Date.UTC(2024, n - 1, 15)).toLocaleDateString('en-GB', { month: 'short' });
  const one = (iso: string) => {
    const s = r.json.seasons.find((x: any) => x.iso3 === iso);
    return s?.months.length ? `${iso} ${s.months.length} months to ${s.latest}, busiest ${s.best.map(mon).join(', ') || 'not a full year'}` : `${iso} no monthly figures`;
  };
  return `${r.json.done} of ${r.json.total} months read in ${Math.round((Date.now() - started) / 1000)} s, ${withMonths.length} countries with figures. ${one('MYS')}. ${one('SGP')}${r.json.error ? `. Last error: ${r.json.error}` : ''}`;
});

await step('Registered traders in Singapore, coffee', async () => {
  const started = Date.now();
  let r = await get('/api/buyers/registered?product=coffee');
  while (r.json.loading && Date.now() - started < 6 * 60_000) {
    await new Promise((res) => setTimeout(res, 5000));
    r = await get('/api/buyers/registered?product=coffee');
  }
  if (!r.json.traders.length) throw new Error(r.json.error || 'no company found');
  const ex = r.json.traders.slice(0, 3).map((x: any) => `${x.name} (UEN ${x.uen}, since ${x.registered.slice(0, 4)})`).join(', ');
  const odd = r.json.traders.filter((x: any) => x.ssic !== '46223').length;
  if (odd) throw new Error(`${odd} companies came back with another activity code`);
  return `${r.json.traders.length} live companies with activity 46223, ${r.json.partsRead} of 27 parts read${r.json.partsFailed ? `, ${r.json.partsFailed} failed` : ''} in ${Math.round((Date.now() - started) / 1000)} s. For example ${ex}`;
});

await step('HS code list, search in English and Bahasa Indonesia', async () => {
  const started = Date.now();
  const r = await get('/api/hs?q=kopi');
  if (r.status !== 200) throw new Error(r.json.error ?? `answered ${r.status}`);
  const kopi = r.json.results ?? [];
  if (kopi[0]?.code !== '090111') throw new Error(`"kopi" found ${kopi[0]?.code ?? 'nothing'} first`);
  const checks: Array<[string, string]> = [['vanili', '090510'], ['udang beku', '0306'], ['rumput laut', '1212'], ['minyak kelapa', '1513']];
  const got: string[] = [];
  for (const [q, want] of checks) {
    const x = (await get(`/api/hs?q=${encodeURIComponent(q)}`)).json.results ?? [];
    if (!x[0]?.code?.startsWith(want)) throw new Error(`"${q}" found ${x[0]?.code ?? 'nothing'} first, expected ${want}`);
    got.push(`${q} ${x[0].code}`);
  }
  return `downloaded and searched in ${Math.round((Date.now() - started) / 1000)} s. kopi ${kopi[0].code} (${kopi[0].text}), ${got.join(', ')}`;
});

await step('Your own product: vanilla, demand and rules', async () => {
  const add = await get('/api/products', { name: 'Vanili Papua', hs: '090510', isPlant: true, keywords: ['vanili'] });
  if (add.status !== 201) throw new Error(add.json.error ?? `answered ${add.status}`);
  const id = (add.json.product ?? add.json).id;
  const started = Date.now();
  let r = await get(`/api/demand?product=${id}`);
  while (r.json.loading && Date.now() - started < 12 * 60_000) {
    await new Promise((res) => setTimeout(res, 5000));
    r = await get(`/api/demand?product=${id}`);
  }
  const ready = r.json.markets.filter((m: any) => m.state === 'ready' && m.latest);
  if (!ready.length) throw new Error('no country has figures for HS 090510');
  const top = [...ready].sort((a: any, b: any) => b.latest.valueUsd - a.latest.valueUsd)[0];
  const rules = await get(`/api/rules?product=${id}&market=SGP`);
  if (rules.json.checked !== false) throw new Error('rules for an own product were not marked as not checked by hand');
  return `${ready.length} of ${r.json.markets.length} countries have figures for HS 090510; biggest ${top.name} ${usd(top.latest.valueUsd)} in ${top.latest.year}. Rules marked not checked by hand, tariff in Singapore ${rules.json.tariff ? `${rules.json.tariff.rate}% (${rules.json.tariff.year})` : rules.json.tariffError || 'not given'}`;
});

await app.close();
if (github) console.log(`::${failed ? 'error' : 'notice'} title=Live check (${failed ? `${failed} failed` : 'all live'})::${ghEscape(lines.join('\n'))}`);
console.log(failed ? `\n${failed} check(s) failed` : '\nEvery live check worked');
process.exit(failed ? 1 : 0);
