import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { openDb } from '../src/db.js';
import { buildApp } from '../src/app.js';
import { DemandService } from '../src/services/demand.js';
import { ShipmentService } from '../src/services/shipments.js';
import { setFetch } from '../src/lib/http.js';
import { config } from '../src/config.js';
import { getProduct } from '../src/data/products.js';
import { previewQueue } from '../src/sources/comtrade.js';

previewQueue.gapMs = 0;

const fx = (name: string) => readFileSync(resolve(__dirname, 'fixtures', name), 'utf8');
const calls: string[] = [];

/** Answers like the real services do, from recorded responses */
function fakeNetwork(url: string, init?: RequestInit): Response {
  calls.push(`${init?.method ?? 'GET'} ${url}`);
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  if (url.includes('comtradeapi.un.org')) {
    const u = new URL(url);
    const period = Number(u.searchParams.get('period'));
    const base = JSON.parse(fx('comtrade-mys-090111-2023.json'));
    // Like the real service: several reporters in one call come back as one list
    const one = (reporter: string): any[] => {
      if (reporter === '458' && period <= 2023 && period >= 2019) {
        const scale = 1 + (period - 2019) * 0.08;
        return base.data.map((r: any) => ({ ...r, period: String(period), refYear: period, primaryValue: r.primaryValue * scale }));
      }
      if (reporter === '702' && period === 2023) return JSON.parse(fx('comtrade-sgp-090111-2023.json')).data;
      return [];
    };
    const data = (u.searchParams.get('reporterCode') ?? '').split(',').flatMap(one);
    return json({ count: data.length, data, error: '' });
  }
  if (url.includes('wits.worldbank.org')) {
    if (url.includes('/year/2020/')) return new Response(fx('wits-mys-090111-2020.xml'), { status: 200 });
    return new Response('not found', { status: 404 });
  }
  if (url.includes('overpass')) return new Response(fx('overpass-sample.json'), { status: 200 });
  if (url.includes('frankfurter')) return new Response(fx('fx-latest.json'), { status: 200 });
  if (url.includes('api.terminal49.com')) {
    if (url.endsWith('/tracking_requests') && init?.method === 'POST') return json({ data: { id: 'tr1', type: 'tracking_request', attributes: { status: 'pending' } } }, 201);
    if (url.includes('/tracking_requests/tr1')) return json({ data: { id: 'tr1', attributes: { status: 'created' }, relationships: { tracked_object: { data: { id: 'sh1', type: 'shipment' } } } } });
    if (url.includes('/shipments/sh1')) return new Response(fx('t49-shipment.json'), { status: 200 });
    if (url.includes('/vessels/9227297')) return new Response(fx('t49-vessel.json'), { status: 200 });
    return json({ errors: [{ title: 'Not found' }] }, 404);
  }
  return new Response('unexpected', { status: 500 });
}

let app: Awaited<ReturnType<typeof buildApp>>;
let demand: DemandService;
let shipments: ShipmentService;

beforeEach(async () => {
  calls.length = 0;
  setFetch(async (input, init) => fakeNetwork(String(input), init));
  const db = openDb(':memory:');
  demand = new DemandService(db, () => new Date('2026-12-24T00:00:00Z'));
  shipments = new ShipmentService(db);
  app = await buildApp({ db, demand, shipments, serveWeb: false });
});
afterEach(async () => {
  config.terminal49Key = '';
  config.appPassword = '';
  await app.close();
});

describe('API', () => {
  it('lists products, markets and ports', async () => {
    const r = await app.inject('/api/meta');
    expect(r.statusCode).toBe(200);
    const j = r.json();
    expect(j.products.map((p: any) => p.id)).toContain('coffee');
    expect(j.markets.length).toBeGreaterThan(10);
    expect(j.steps).toHaveLength(9);
  });

  it('loads demand in the background and returns finished figures', async () => {
    const first = (await app.inject('/api/demand?product=coffee')).json();
    expect(first.loading).toBe(true);
    await demand.settle(getProduct('coffee')!);
    const j = (await app.inject('/api/demand?product=coffee')).json();
    expect(j.loading).toBe(false);
    const my = j.markets.find((m: any) => m.iso3 === 'MYS');
    expect(my.state).toBe('ready');
    expect(my.latest.year).toBe(2023);
    expect(my.series.map((s: any) => s.year)).toEqual([2019, 2020, 2021, 2022, 2023]);
    expect(my.growth).toBeCloseTo(1.32 / 1.24 - 1, 6);
    expect(my.latest.topPartnerNames[0]).toEqual({ name: 'Indonesia', share: expect.any(Number), pricePerKg: expect.any(Number), isIndonesia: true });
    expect(my.forecast.year).toBe(2024);
    const sg = j.markets.find((m: any) => m.iso3 === 'SGP');
    expect(sg.state).toBe('ready');
    expect(sg.series).toHaveLength(1);
    const jp = j.markets.find((m: any) => m.iso3 === 'JPN');
    expect(jp.state).toBe('nodata');
    // Several countries per call: about 20 calls for 15 countries and 6 years, not about 90
    const imports = calls.filter((c) => c.includes('comtradeapi') && c.includes('flowCode=M'));
    expect(imports.some((c) => /reporterCode=\d+(%2C|,)\d+/.test(c))).toBe(true);
    expect(imports.length).toBeLessThan(30);
  }, 60_000);

  it('compresses larger answers for browsers that accept it', async () => {
    const { gunzipSync, brotliDecompressSync } = await import('node:zlib');
    const plain = await app.inject('/api/meta');
    const gz = await app.inject({ url: '/api/meta', headers: { 'accept-encoding': 'gzip' } });
    expect(gz.headers['content-encoding']).toBe('gzip');
    expect(gunzipSync(gz.rawPayload).toString()).toBe(plain.body);
    const br = await app.inject({ url: '/api/meta', headers: { 'accept-encoding': 'gzip, deflate, br' } });
    expect(br.headers['content-encoding']).toBe('br');
    expect(brotliDecompressSync(br.rawPayload).toString()).toBe(plain.body);
    expect(br.rawPayload.length).toBeLessThan(plain.body.length / 3);
  });

  it('returns rules with the live tariff', async () => {
    const j = (await app.inject('/api/rules?product=coffee&market=MYS')).json();
    expect(j.tariff).toMatchObject({ year: 2020, rate: 0 });
    expect(j.originForm).toBe('Form D');
    expect(j.indonesia.length).toBeGreaterThan(3);
    expect(j.destination.length).toBeGreaterThan(0);
    // Asked from the newest year back, so earlier years were tried first
    expect(calls.filter((c) => c.includes('wits')).length).toBeGreaterThan(1);
  });

  it('answers in Bahasa Indonesia when the app asks for it, and keeps checklist keys the same', async () => {
    const en = (await app.inject('/api/rules?product=coffee&market=MYS')).json();
    const id = (await app.inject({ url: '/api/rules?product=coffee&market=MYS', headers: { 'x-lang': 'id' } })).json();
    expect(id.indonesia[0].title).toBe('Nomor Induk Berusaha (NIB)');
    expect(id.indonesia.map((r: any) => r.key)).toEqual(en.indonesia.map((r: any) => r.key));
    expect(id.originForm).toBe('Form D');
    expect(id.originAgreementEn).toBe('ASEAN Trade in Goods Agreement');
    const meta = (await app.inject({ url: '/api/meta', headers: { 'x-lang': 'id' } })).json();
    expect(meta.products.find((p: any) => p.id === 'coffee')).toMatchObject({ name: 'Kopi hijau (green bean)', nameEn: 'Green coffee' });
    expect(meta.markets.find((m: any) => m.iso3 === 'SGP')).toMatchObject({ name: 'Singapura', nameEn: 'Singapore' });
  });

  it('only shows the EU deforestation item for coffee and cocoa', async () => {
    const coffee = (await app.inject('/api/rules?product=coffee&market=DEU')).json();
    const rice = (await app.inject('/api/rules?product=rice&market=DEU')).json();
    expect(coffee.destination.some((r: any) => /deforestation/i.test(r.title))).toBe(true);
    expect(rice.destination.some((r: any) => /deforestation/i.test(r.title))).toBe(false);
  });

  it('finds buyers and caches them', async () => {
    const j = (await app.inject('/api/buyers?product=coffee&market=SGP')).json();
    expect(j.buyers).toHaveLength(3);
    await app.inject('/api/buyers?product=coffee&market=SGP');
    expect(calls.filter((c) => c.includes('overpass')).length).toBe(1);
  });

  it('returns exchange rates', async () => {
    const j = (await app.inject('/api/fx')).json();
    expect(j.rates.IDR).toBe(18426);
  });

  it('plans a sea route', async () => {
    const j = (await app.inject('/api/route?from=IDTPP&to=SGSIN')).json();
    expect(j.points.length).toBeGreaterThan(3);
    expect((await app.inject('/api/route?from=XXXXX&to=SGSIN')).statusCode).toBe(404);
  });

  it('creates, edits and deletes a shipment', async () => {
    const body = { reference: 'MU-1', product: 'coffee', weight_kg: 19200, buyer: 'Test Buyer', buyer_country: 'SGP', from_port: 'IDTPP', to_port: 'SGSIN', value_usd: 90000 };
    const c = await app.inject({ method: 'POST', url: '/api/shipments', payload: body });
    expect(c.statusCode).toBe(201);
    const id = c.json().id;
    const p = await app.inject({ method: 'PATCH', url: `/api/shipments/${id}`, payload: { step: 3 } });
    expect(p.json().step).toBe(3);
    expect((await app.inject('/api/shipments')).json().shipments).toHaveLength(1);
    expect((await app.inject({ method: 'DELETE', url: `/api/shipments/${id}` })).statusCode).toBe(200);
    expect((await app.inject(`/api/shipments/${id}`)).statusCode).toBe(404);
  });

  it('rejects a shipment with missing fields', async () => {
    const r = await app.inject({ method: 'POST', url: '/api/shipments', payload: { reference: '' } });
    expect(r.statusCode).toBe(400);
    expect(r.json().fields.length).toBeGreaterThan(0);
  });

  it('tracks a shipment through Terminal49 when a key is set', async () => {
    config.terminal49Key = 'test-key';
    const body = { reference: 'MU-2', product: 'coffee', weight_kg: 19200, buyer: 'B', buyer_country: 'SGP', from_port: 'IDTPP', to_port: 'SGSIN', tracking_type: 'bill_of_lading', tracking_number: 'MEDUF5399896' };
    const c = (await app.inject({ method: 'POST', url: '/api/shipments', payload: body })).json();
    const r = (await app.inject({ method: 'POST', url: `/api/shipments/${c.id}/refresh` })).json();
    expect(r.live.state).toBe('tracking');
    expect(r.live.vesselName).toBe('MSC ANISHA R.');
    expect(r.live.position).toMatchObject({ lat: 2.1, lon: 104.6 });
    expect(r.step).toBe(4); // departed, not yet arrived
    expect(r.eta_date).toBe('2024-06-14');
    expect(calls.some((x) => x.startsWith('POST https://api.terminal49.com/v2/tracking_requests'))).toBe(true);

    // A later check that fails keeps what the last good check found, and says it failed
    setFetch(async (input, init) => (String(input).includes('terminal49') ? new Response('{"errors":[{"title":"Unauthorized"}]}', { status: 401 }) : fakeNetwork(String(input), init)));
    const again = (await app.inject({ method: 'POST', url: `/api/shipments/${c.id}/refresh` })).json();
    expect(again.live.state).toBe('tracking');
    expect(again.live.vesselName).toBe('MSC ANISHA R.');
    expect(again.live.lastError).toBeTruthy();
  });

  it('keeps deals', async () => {
    const c = await app.inject({ method: 'POST', url: '/api/deals', payload: { buyer: 'Example Roasters', product: 'coffee', tonnes: 19.2, price_usd_kg: 5.1 } });
    expect(c.statusCode).toBe(201);
    const id = c.json().id;
    expect((await app.inject({ method: 'PATCH', url: `/api/deals/${id}`, payload: { stage: 2 } })).json().stage).toBe(2);
    expect((await app.inject('/api/deals')).json().deals).toHaveLength(1);
  });

  it('remembers checklist ticks', async () => {
    await app.inject({ method: 'PUT', url: '/api/checklist', payload: { key: 'id-coffee-MYS-0', done: true } });
    expect((await app.inject('/api/checklist?prefix=id-coffee-MYS')).json().ticks).toEqual({ 'id-coffee-MYS-0': true });
  });

  it('saves the company details printed on documents', async () => {
    expect((await app.inject('/api/settings/company')).json().name).toBe('');
    await app.inject({ method: 'PUT', url: '/api/settings/company', payload: { name: 'Example Exports', address: 'Jakarta' } });
    expect((await app.inject('/api/settings/company')).json()).toMatchObject({ name: 'Example Exports', address: 'Jakarta', nib: '' });
  });

  it('asks for the password when one is set', async () => {
    config.appPassword = 'secret';
    const db = openDb(':memory:');
    const locked = await buildApp({ db, serveWeb: false });
    expect((await locked.inject('/api/meta')).statusCode).toBe(401);
    const ok = await locked.inject({ url: '/api/meta', headers: { authorization: 'Basic ' + Buffer.from('any:secret').toString('base64') } });
    expect(ok.statusCode).toBe(200);
    await locked.close();
  });
});
