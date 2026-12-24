// Round 3 features: supplier prices, busiest months, and companies registered in Singapore
import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { openDb } from '../src/db.js';
import { buildApp } from '../src/app.js';
import { setFetch } from '../src/lib/http.js';
import { getProduct } from '../src/data/products.js';
import { summarize, monthFigures, previewQueue, monthQueue, type ComtradeRecord } from '../src/sources/comtrade.js';
import { ParallelQueue } from '../src/lib/http.js';
import { DemandService } from '../src/services/demand.js';
import { acraQueue, fetchRegisteredTraders, ACRA_DATASETS } from '../src/sources/acra.js';
import { buildSeason, periods, SeasonService } from '../src/services/seasons.js';
import { RegisteredService } from '../src/services/registered.js';

previewQueue.gapMs = 0;
monthQueue.gapMs = 0;
acraQueue.gapMs = 0;
const fx = (name: string) => readFileSync(resolve(__dirname, 'fixtures', name), 'utf8');

describe('supplier prices', () => {
  it('gives each big supplier its share and price per kg, and Indonesia its own price', () => {
    const recs = JSON.parse(fx('comtrade-mys-090111-2023.json')).data as ComtradeRecord[];
    const s = summarize(recs, 2023)!;
    expect(s.topPartners.length).toBeGreaterThan(2);
    expect(s.topPartners.length).toBeLessThanOrEqual(8);
    for (const p of s.topPartners) {
      const raw = recs.find((r) => r.partnerCode === p.code && (r.partner2Code ?? 0) === 0 && (r.motCode ?? 0) === 0 && (r.customsCode ?? 'C00') === 'C00')!;
      if (p.pricePerKg !== null) expect(p.pricePerKg).toBeCloseTo(raw.primaryValue! / raw.netWgt!, 6);
    }
    const indo = recs.find((r) => r.partnerCode === 360 && (r.partner2Code ?? 0) === 0 && (r.motCode ?? 0) === 0 && (r.customsCode ?? 'C00') === 'C00');
    if (indo?.netWgt) expect(s.indonesiaPricePerKg).toBeCloseTo(indo.primaryValue! / indo.netWgt, 6);
  });

  it('gives no price for a tiny lot or a missing weight', () => {
    const base = { period: '2023', cmdCode: '090111', flowCode: 'M', partner2Code: 0, motCode: 0, customsCode: 'C00' };
    const s = summarize([
      { ...base, reporterCode: 702, partnerCode: 0, primaryValue: 1_000_000, netWgt: 200_000 },
      { ...base, reporterCode: 702, partnerCode: 76, primaryValue: 900_000, netWgt: 180_000 },
      { ...base, reporterCode: 702, partnerCode: 360, primaryValue: 2_000, netWgt: 100 },
      { ...base, reporterCode: 702, partnerCode: 704, primaryValue: 98_000, netWgt: null },
    ] as ComtradeRecord[], 2023)!;
    expect(s.topPartners.find((p) => p.code === 76)!.pricePerKg).toBeCloseTo(5, 6);
    expect(s.topPartners.find((p) => p.code === 704)!.pricePerKg).toBeNull();
    expect(s.indonesiaPricePerKg).toBeNull();
  });
});

describe('busiest months', () => {
  it('counts back month by month from last month', () => {
    const p = periods(new Date('2026-12-24T00:00:00Z'), 14);
    expect(p[0]).toBe('202611');
    expect(p[11]).toBe('202512');
    expect(p[13]).toBe('202510');
  });

  it('keeps only whole rows for the month asked, and drops countries with no world total', () => {
    const base = { cmdCode: '090111', flowCode: 'M', partner2Code: 0, motCode: 0, customsCode: 'C00', period: '202512' };
    const f = monthFigures([
      { ...base, reporterCode: 458, partnerCode: 0, primaryValue: 47_031_197, netWgt: 7_876_780 },
      { ...base, reporterCode: 458, partnerCode: 360, primaryValue: 11_745_337, netWgt: 2_636_693 },
      { ...base, reporterCode: 458, partnerCode: 0, motCode: 2100, primaryValue: 5, netWgt: 1 },
      { ...base, reporterCode: 702, partnerCode: 360, primaryValue: 1_846_580, netWgt: 418_069 },
      { ...base, period: '202511', reporterCode: 764, partnerCode: 0, primaryValue: 9, netWgt: 9 },
    ] as ComtradeRecord[], '090111', '202512');
    expect(f).toEqual({ 458: { valueUsd: 47_031_197, weightKg: 7_876_780, indonesiaUsd: 11_745_337 } });
  });

  it('names the three busiest and quietest months once a full year is there', () => {
    const figs: Array<[string, { valueUsd: number; weightKg: number | null; indonesiaUsd: number }]> = [];
    for (const y of [2024, 2025]) for (let m = 1; m <= 12; m++) figs.push([`${y}${String(m).padStart(2, '0')}`, { valueUsd: m === 10 ? 300 : m === 11 ? 250 : m === 3 ? 200 : m === 6 ? 10 : m === 7 ? 20 : m === 8 ? 30 : 100, weightKg: null, indonesiaUsd: 0 }]);
    const s = buildSeason('MYS', figs, 'u');
    expect(s.best).toEqual([10, 11, 3]);
    expect(s.quiet).toEqual([6, 7, 8]);
    expect(s.latest).toBe('2025-12');
    expect(s.peakLift!).toBeGreaterThan(1);
    const half = buildSeason('SGP', figs.slice(0, 7), 'u');
    expect(half.best).toEqual([]);
  });

  it('asks one month per call for all markets, and builds each market from the answers', async () => {
    const urls: string[] = [];
    setFetch((async (u: string | URL) => {
      urls.push(String(u));
      const url = new URL(String(u));
      const period = url.searchParams.get('period')!;
      const m = Number(period.slice(4));
      const data = [
        { reporterCode: 458, partnerCode: 0, period, cmdCode: '090111', flowCode: 'M', partner2Code: 0, motCode: 0, customsCode: 'C00', primaryValue: m === 10 ? 900 : 100, netWgt: 10 },
        { reporterCode: 458, partnerCode: 360, period, cmdCode: '090111', flowCode: 'M', partner2Code: 0, motCode: 0, customsCode: 'C00', primaryValue: 25, netWgt: 3 },
      ];
      return new Response(JSON.stringify({ count: 2, data }), { status: 200 });
    }) as typeof fetch);
    const s = new SeasonService(openDb(':memory:'), () => new Date('2026-12-24T00:00:00Z'));
    const p = getProduct('coffee')!;
    s.list(p);
    await s.settle(p);
    expect(urls).toHaveLength(24);
    expect(new URL(urls[0]!).pathname).toContain('/C/M/HS');
    expect(new URL(urls[0]!).searchParams.get('reporterCode')!.split(',')).toHaveLength(15);
    const r = s.list(p);
    expect(r.loading).toBe(false);
    expect(r.done).toBe(24);
    const mys = r.seasons.find((x) => x.iso3 === 'MYS')!;
    expect(mys.best[0]).toBe(10);
    expect(mys.months).toHaveLength(24);
    expect(mys.months[0]!.indonesiaUsd).toBe(25);
    expect(r.seasons.find((x) => x.iso3 === 'SGP')!.months).toHaveLength(0);
  });
});

describe('companies registered in Singapore', () => {
  const row = (name: string, uen: string, code: string, status = 'Live Company') => ({
    uen, entity_name: name, entity_status_description: status, entity_type_description: 'Local Company', registration_incorporation_date: '2015-03-02',
    block: '10', street_name: 'ANSON ROAD', level_no: '12', unit_no: '03', building_name: 'INTERNATIONAL PLAZA', postal_code: '079903',
    primary_ssic_code: code, primary_ssic_description: 'WHOLESALE OF COFFEE, COCOA AND TEA', primary_user_described_activity: 'IMPORT OF GREEN COFFEE BEANS',
  });

  it('reads every part of the register with the activity and live filters, and lists each company once', async () => {
    const urls: string[] = [];
    let n = 0;
    setFetch((async (u: string | URL) => {
      urls.push(String(u));
      n++;
      const records = n === 1 ? [row('KOPI TRADERS PTE. LTD.', '201500001A', '46223'), row('KOPI TRADERS PTE. LTD.', '201500001A', '46223')] : n === 2 ? [row('ARABICA HOUSE PTE. LTD.', '201800002B', '46223')] : [];
      return new Response(JSON.stringify({ success: true, result: { records, total: records.length } }), { status: 200 });
    }) as typeof fetch);
    const r = await fetchRegisteredTraders(['46223']);
    expect(urls).toHaveLength(ACRA_DATASETS.length);
    const f = JSON.parse(new URL(urls[0]!).searchParams.get('filters')!);
    expect(f).toEqual({ primary_ssic_code: ['46223'], entity_status_description: ['Live', 'Live Company'] });
    expect(r.traders.map((t) => t.name)).toEqual(['ARABICA HOUSE PTE. LTD.', 'KOPI TRADERS PTE. LTD.']);
    expect(r.traders[1]).toMatchObject({ uen: '201500001A', address: '10 ANSON ROAD, #12-03 INTERNATIONAL PLAZA, Singapore 079903', ownWords: 'IMPORT OF GREEN COFFEE BEANS', ssic: '46223' });
    expect(r.partsRead).toBe(ACRA_DATASETS.length);
  });

  it('keeps going when some parts of the register fail, and says so', async () => {
    let n = 0;
    setFetch((async () => {
      n++;
      if (n % 2) return new Response('refused', { status: 403 });
      return new Response(JSON.stringify({ success: true, result: { records: [row(`CO ${n}`, `U${n}`, '46223')] } }), { status: 200 });
    }) as typeof fetch);
    const r = await fetchRegisteredTraders(['46223']);
    expect(r.partsFailed).toBeGreaterThan(0);
    expect(r.partsRead + r.partsFailed).toBe(ACRA_DATASETS.length);
    expect(r.traders.length).toBe(r.partsRead);
  });

  it('serves the list from the app once it has loaded', async () => {
    const fake = async () => ({ traders: [{ uen: 'U1', name: 'KOPI TRADERS PTE. LTD.', type: 'Local Company', registered: '2015-03-02', address: 'x', postalCode: '079903', ssic: '46223', activity: 'a', ownWords: 'b' }], partsRead: 27, partsFailed: 0 });
    const db = openDb(':memory:');
    const registered = new RegisteredService(db, fake);
    const app = await buildApp({ db, registered, serveWeb: false });
    const first = (await app.inject('/api/buyers/registered?product=coffee')).json();
    expect(first.codes).toEqual(['46223']);
    await registered.settle(getProduct('coffee')!);
    const r = (await app.inject('/api/buyers/registered?product=coffee')).json();
    expect(r.loading).toBe(false);
    expect(r.traders).toHaveLength(1);
    expect(r.partsRead).toBe(27);
    expect((await app.inject('/api/buyers/registered?product=gold')).statusCode).toBe(404);
    await app.close();
  });
});

beforeEach(() => setFetch((async () => new Response('offline', { status: 503 })) as typeof fetch));

describe('speed and safety of the new features', () => {
  it('runs up to three slow monthly questions at once, never more', async () => {
    const q = new ParallelQueue(0, 3);
    let now = 0;
    let peak = 0;
    await Promise.all(Array.from({ length: 10 }, () => q.run(async () => { now++; peak = Math.max(peak, now); await new Promise((r) => setTimeout(r, 20)); now--; })));
    expect(peak).toBe(3);
  });

  it('spaces out the starts', async () => {
    const q = new ParallelQueue(40, 5);
    const starts: number[] = [];
    await Promise.all(Array.from({ length: 4 }, () => q.run(async () => { starts.push(Date.now()); })));
    for (let i = 1; i < starts.length; i++) expect(starts[i]! - starts[i - 1]!).toBeGreaterThanOrEqual(35);
  });

  it('does not ask again every few seconds while a source is failing', async () => {
    let calls = 0;
    setFetch((async () => { calls++; return new Response('refused', { status: 403 }); }) as typeof fetch);
    const db = openDb(':memory:');
    const p = getProduct('coffee')!;
    const seasons = new SeasonService(db, () => new Date('2026-12-24T00:00:00Z'));
    seasons.list(p);
    await seasons.settle(p);
    const after = calls;
    expect(after).toBeLessThanOrEqual(6);
    for (let i = 0; i < 5; i++) { seasons.list(p); await seasons.settle(p); }
    expect(calls).toBe(after);
    expect(seasons.list(p).error).toMatch(/Comtrade/);

    calls = 0;
    const reg = new RegisteredService(db);
    reg.get(p);
    await reg.settle(p);
    const regAfter = calls;
    for (let i = 0; i < 5; i++) { reg.get(p); await reg.settle(p); }
    expect(calls).toBe(regAfter);

    calls = 0;
    const demand = new DemandService(db, () => new Date('2026-12-24T00:00:00Z'));
    demand.list(p);
    await demand.settle(p);
    const demandAfter = calls;
    for (let i = 0; i < 5; i++) { demand.list(p); await demand.settle(p); }
    expect(calls).toBe(demandAfter);
  });

  it('ignores numbers from outside that make no sense', () => {
    const base = { cmdCode: '090111', flowCode: 'M', partner2Code: 0, motCode: 0, customsCode: 'C00', period: '202512' };
    const f = monthFigures([
      { ...base, reporterCode: 458, partnerCode: 0, primaryValue: 'abc' as any, netWgt: 1 },
      { ...base, reporterCode: 702, partnerCode: 0, primaryValue: -5, netWgt: 1 },
      { ...base, reporterCode: 764, partnerCode: 0, primaryValue: 1e20, netWgt: 1 },
      { ...base, reporterCode: '<b>' as any, partnerCode: 0, primaryValue: 100, netWgt: 1 },
      { ...base, reporterCode: 704, partnerCode: 0, primaryValue: 100, netWgt: 'x' as any },
    ] as ComtradeRecord[], '090111', '202512');
    expect(f).toEqual({ 704: { valueUsd: 100, weightKg: null, indonesiaUsd: 0 } });
  });

  it('keeps register entries to a sensible size and count', async () => {
    const huge = 'A'.repeat(1000);
    let part = 0;
    setFetch((async () => {
      part++;
      const records = Array.from({ length: 2100 }, (_, i) => ({ uen: `${String(part).padStart(3, "0")}${String(i).padStart(5, "0")}X`, entity_name: huge, primary_user_described_activity: huge, street_name: huge, primary_ssic_code: '46223', registration_incorporation_date: '<script>' }));
      return new Response(JSON.stringify({ success: true, result: { records } }), { status: 200 });
    }) as typeof fetch);
    const r = await fetchRegisteredTraders(['46223']);
    expect(r.traders.length).toBe(5000);
    for (const t of r.traders.slice(0, 50)) {
      expect(t.name.length).toBeLessThanOrEqual(200);
      expect(t.ownWords.length).toBeLessThanOrEqual(300);
      expect(t.address.length).toBeLessThanOrEqual(400);
      expect(t.registered).toBe('');
    }
  });

  it('refuses odd product names quickly', async () => {
    const app = await buildApp({ db: openDb(':memory:'), serveWeb: false });
    for (const q of ['__proto__', 'constructor', 'x'.repeat(5000), '../../etc/passwd']) {
      for (const path of ['/api/seasons', '/api/buyers/registered']) {
        const r = await app.inject(`${path}?product=${encodeURIComponent(q)}`);
        expect([400, 404]).toContain(r.statusCode);
      }
    }
    await app.close();
  });
});

describe('the Singapore register when it is down', () => {
  it('stops after three parts fail in a row instead of asking all 27', async () => {
    let calls = 0;
    setFetch((async () => { calls++; return new Response('refused', { status: 403 }); }) as typeof fetch);
    await expect(fetchRegisteredTraders(['46223'])).rejects.toThrow(/could not be read/);
    expect(calls).toBe(3);
  });
});

describe('demand when UN Comtrade is down', () => {
  it('stops after a few failed calls instead of asking for every country and year', async () => {
    let calls = 0;
    setFetch((async () => { calls++; return new Response('refused', { status: 403 }); }) as typeof fetch);
    const demand = new DemandService(openDb(':memory:'), () => new Date('2026-12-24T00:00:00Z'));
    const p = getProduct('coffee')!;
    demand.list(p);
    await demand.settle(p);
    expect(calls).toBeLessThanOrEqual(4);
    const r = demand.list(p);
    expect(r.markets.every((m) => m.state === 'error')).toBe(true);
  });
});
