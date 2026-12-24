// Adding your own products: HS code search, saving, and each screen working for the new product
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { openDb } from '../src/db.js';
import { buildApp } from '../src/app.js';
import { setFetch } from '../src/lib/http.js';
import { getProduct, allProducts } from '../src/data/products.js';
import { parseHs, searchHs } from '../src/sources/hs.js';
import { CatalogService, cleanKeywords, ssicFor } from '../src/services/catalog.js';
import { buildQuery } from '../src/sources/overpass.js';

// A small part of the real HS 2022 list, in the shape UN Comtrade sends it
const RAW = [
  { id: 'TOTAL', text: 'Total - All H6 commodities', parent: '#' },
  { id: '09', text: '09 - Coffee, tea, mate and spices', parent: 'TOTAL' },
  { id: '0901', text: '0901 - Coffee, whether or not roasted or decaffeinated', parent: '09' },
  { id: '090111', text: '090111 - Coffee; not roasted or decaffeinated', parent: '0901' },
  { id: '090121', text: '090121 - Coffee; roasted, not decaffeinated', parent: '0901' },
  { id: '0905', text: '0905 - Vanilla', parent: '09' },
  { id: '090510', text: '090510 - Vanilla; neither crushed nor ground', parent: '0905' },
  { id: '12', text: '12 - Oil seeds and oleaginous fruits; miscellaneous grains, seeds and fruit', parent: 'TOTAL' },
  { id: '1212', text: '1212 - Locust beans, seaweeds and other algae', parent: '12' },
  { id: '121221', text: '121221 - Seaweeds and other algae; fit for human consumption', parent: '1212' },
  { id: '50', text: '50 - Filler chapter', parent: 'TOTAL' },
  ...Array.from({ length: 42 }, (_, i) => ({ id: String(5000 + i), text: `${5000 + i} - Filler heading`, parent: '50' })),
  ...Array.from({ length: 4200 }, (_, i) => ({ id: String(500000 + i), text: `${500000 + i} - Filler goods ${i}`, parent: String(5000 + Math.floor(i / 100)) })),
];
const LIST = parseHs(RAW);

let calls = 0;
beforeEach(() => {
  calls = 0;
  setFetch((async (u: string | URL) => {
    calls++;
    if (String(u).includes('H6.json')) return new Response(JSON.stringify({ results: RAW }), { status: 200 });
    return new Response('offline', { status: 503 });
  }) as typeof fetch);
});

describe('finding an HS code', () => {
  it('finds codes from English or Indonesian words, with their heading and chapter', () => {
    const kopi = searchHs(LIST, 'kopi');
    expect(kopi.map((m) => m.code)).toEqual(['090111', '090121']);
    expect(kopi[0]).toMatchObject({ heading: 'Coffee, whether or not roasted or decaffeinated', chapter: 'Coffee, tea, mate and spices' });
    expect(searchHs(LIST, 'rumput laut')[0]!.code).toBe('121221');
    expect(searchHs(LIST, 'vanili')[0]!.code).toBe('090510');
    expect(searchHs(LIST, 'roasted coffee')[0]!.code).toBe('090121');
    expect(searchHs(LIST, '0905')[0]!.code).toBe('090510');
    expect(searchHs(LIST, '09.01.11')[0]!.code).toBe('090111');
    expect(searchHs(LIST, 'xyzzy')).toEqual([]);
  });

  it('treats search text as plain words, never as a pattern', () => {
    for (const q of ['.*', '(a+)+$', '\\b', '[', 'coffee|vanilla', '<script>']) expect(() => searchHs(LIST, q)).not.toThrow();
    expect(searchHs(LIST, '.*')).toEqual([]);
  });

  it('refuses a list that looks cut short', () => {
    expect(() => parseHs(RAW.slice(0, 20))).toThrow(/incomplete/);
  });
});

describe('adding a product', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  afterEach(async () => app?.close());

  it('saves a product with a real code, and every screen knows it', async () => {
    app = await buildApp({ db: openDb(':memory:'), serveWeb: false });
    const hs = (await app.inject('/api/hs?q=vanili')).json();
    expect(hs.results[0].code).toBe('090510');
    const r = await app.inject({ method: 'POST', url: '/api/products', payload: { name: 'Vanili Papua', hs: '090510', isPlant: true } });
    expect(r.statusCode).toBe(201);
    const p = r.json();
    expect(p.id).toMatch(/^p-[0-9a-f]{10}$/);
    expect(p.hsLabel).toBe('Vanilla; neither crushed nor ground');
    expect(p.keywords).toEqual(['vanili', 'vanilla', 'papua']);
    expect(p.ssic).toEqual(['46222']);
    expect(getProduct(p.id)?.custom).toBe(true);
    const meta = (await app.inject('/api/meta')).json();
    expect(meta.products.find((x: any) => x.id === p.id)).toMatchObject({ name: 'Vanili Papua', hs: '090510', custom: true });
    // Deals and suppliers accept it
    expect((await app.inject({ method: 'POST', url: '/api/deals', payload: { buyer: 'Spice House', product: p.id } })).statusCode).toBe(201);
    expect((await app.inject({ method: 'POST', url: '/api/suppliers', payload: { name: 'Merauke farmers', product: p.id } })).statusCode).toBe(201);
    const list = (await app.inject('/api/products')).json().products;
    expect(list.find((x: any) => x.id === p.id)).toMatchObject({ deals: 1, suppliers: 1, custom: true });
    // Rules: only the rules for every product, marked as not checked by hand
    const rules = (await app.inject(`/api/rules?product=${p.id}&market=SGP`)).json();
    expect(rules.checked).toBe(false);
    expect(rules.indonesia.map((x: any) => x.key)).toContain('Business ID (NIB)');
    expect(rules.indonesia.map((x: any) => x.key)).toContain('Quarantine inspection and phytosanitary certificate');
    const coffee = (await app.inject('/api/rules?product=coffee&market=SGP')).json();
    expect(coffee.checked).toBe(true);
    // Deleting is refused while something uses it
    expect((await app.inject({ method: 'DELETE', url: `/api/products/${p.id}` })).statusCode).toBe(409);
  });

  it('refuses a code that is not in the HS list, odd names, and more than 50 products', async () => {
    app = await buildApp({ db: openDb(':memory:'), serveWeb: false });
    expect((await app.inject({ method: 'POST', url: '/api/products', payload: { name: 'Fake', hs: '999998' } })).statusCode).toBe(400);
    expect((await app.inject({ method: 'POST', url: '/api/products', payload: { name: '<img src=x onerror=1>', hs: '090111' } })).statusCode).toBe(400);
    expect((await app.inject({ method: 'POST', url: '/api/products', payload: { name: 'A', hs: '090111' } })).statusCode).toBe(400);
    expect((await app.inject({ method: 'POST', url: '/api/products', payload: { name: 'Kopi', hs: '0901' } })).statusCode).toBe(400);
    expect((await app.inject({ method: 'PATCH', url: '/api/products/coffee', payload: { name: 'x' } })).statusCode).toBe(400);
    expect((await app.inject({ method: 'DELETE', url: '/api/products/coffee' })).statusCode).toBe(400);
    const db = openDb(':memory:');
    const cat = new CatalogService(db);
    for (let i = 0; i < 50; i++) await cat.create({ name: `Kopi ${i}`, hs: '090111', isPlant: true, keywords: [], notes: '' });
    await expect(cat.create({ name: 'One more', hs: '090111', isPlant: true, keywords: [], notes: '' })).rejects.toThrow(/at most 50/);
  });

  it('downloads the HS list once, however many searches come at the same time', async () => {
    app = await buildApp({ db: openDb(':memory:'), serveWeb: false });
    await Promise.all(Array.from({ length: 20 }, () => app.inject('/api/hs?q=coffee')));
    expect(calls).toBe(1);
  });

  it('changes and deletes a product of your own', async () => {
    app = await buildApp({ db: openDb(':memory:'), serveWeb: false });
    const p = (await app.inject({ method: 'POST', url: '/api/products', payload: { name: 'Kopi Gayo', hs: '090111', isPlant: true } })).json();
    const changed = (await app.inject({ method: 'PATCH', url: `/api/products/${p.id}`, payload: { hs: '090121', notes: 'Roasted' } })).json();
    expect(changed).toMatchObject({ name: 'Kopi Gayo', hs: '090121', hsLabel: 'Coffee; roasted, not decaffeinated', notes: 'Roasted' });
    expect((await app.inject({ method: 'DELETE', url: `/api/products/${p.id}` })).statusCode).toBe(200);
    expect(allProducts().some((x) => x.id === p.id)).toBe(false);
  });
});

describe('words used to search other services', () => {
  it('keeps only plain words, so nothing can change the search itself', () => {
    expect(cleanKeywords(['Kopi "Gayo"]; out;', '.*', 'a', '(a+)+', 'kopi'])).toEqual(['kopi', 'coffee', 'gayo', 'out']);
    const q = buildQuery('SG', [[['shop', '^wholesale$'], ['wholesale', cleanKeywords(['"];(._;>;);out;'])[0] ?? 'x']]]);
    expect(q).not.toMatch(/\];\(\._/);
  });

  it('picks Singapore activity codes from the HS code, most specific first', () => {
    expect(ssicFor('090111')).toEqual(['46223']);
    expect(ssicFor('080111')).toEqual(['46224']);
    expect(ssicFor('080450')).toEqual(['46301', '46309']);
    expect(ssicFor('850440')).toEqual([]);
  });
});

describe('poisoned lists and junk words', () => {
  it('leaves out a six-digit code whose heading or chapter is not in the list', () => {
    const list = parseHs([...RAW, { id: '999999', text: '999999 - Coffee made up', parent: '9999' }, { id: '090199', text: '090199 - Coffee orphan in a real heading', parent: '0901' }]);
    expect(list.some((e) => e.code === '999999')).toBe(false);
    expect(list.some((e) => e.code === '090199')).toBe(true);
    // A second copy of a real code with other text is ignored, and chapter 99 is never offered
    const dup = parseHs([...RAW, { id: '090111', text: '090111 - <script>x</script>', parent: '0901' }, { id: '99', text: '99 - Commodities not specified' }, { id: '9999', text: '9999 - x', parent: '99' }, { id: '999999', text: '999999 - x', parent: '9999' }]);
    expect(dup.filter((e) => e.code === '090111')).toHaveLength(1);
    expect(dup.find((e) => e.code === '090111')!.text).not.toMatch(/script/);
    expect(dup.some((e) => e.code.startsWith('99'))).toBe(false);
  });
  it('never uses a bare number as a buyer search word', () => {
    expect(cleanKeywords(['9999', 'kopi 2024', 'abc123'])).toEqual(['kopi', 'coffee', 'abc123']);
  });
});

describe('bad bodies', () => {
  it('answers a broken or hostile body in plain words, in both languages', async () => {
    const app = await buildApp({ db: openDb(':memory:'), serveWeb: false });
    const r = await app.inject({ method: 'POST', url: '/api/products', headers: { 'content-type': 'application/json' }, payload: '{"name":"x","__proto__":{"a":1}}' });
    expect(r.statusCode).toBe(400);
    expect(r.json().error).toMatch(/could not read/);
    const id = await app.inject({ method: 'POST', url: '/api/products', headers: { 'content-type': 'application/json', 'x-lang': 'id' }, payload: '{"name":' });
    expect(id.json().error).toMatch(/tidak bisa membaca/);
    await app.close();
  });
});
