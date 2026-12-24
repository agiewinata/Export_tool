import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { summarize, comtradeUrl } from '../src/sources/comtrade.js';
import { parseWits, witsUrl } from '../src/sources/wits.js';
import { parseOverpass, buildQuery } from '../src/sources/overpass.js';
import { parseRates } from '../src/sources/fx.js';
import { parseShipment, parseVessel } from '../src/sources/terminal49.js';
import { forecastNextYear } from '../src/lib/forecast.js';
import { seaRoute, NODES } from '../src/data/sea.js';
import { PORTS } from '../src/data/ports.js';
import { MARKETS } from '../src/data/countries.js';
import { PRODUCTS } from '../src/data/products.js';

const fx = (name: string) => readFileSync(resolve(__dirname, 'fixtures', name), 'utf8');

describe('UN Comtrade', () => {
  it('reads the real Singapore 2023 green coffee answer', () => {
    const s = summarize(JSON.parse(fx('comtrade-sgp-090111-2023.json')).data, 2023)!;
    expect(s.valueUsd).toBeCloseTo(40998902.561, 2);
    expect(s.weightKg).toBe(9741663);
    expect(s.pricePerKg).toBeCloseTo(4.2086, 3);
    expect(s.indonesiaValueUsd).toBe(0); // the world-only answer has no partner rows
  });

  it('reads the real Malaysia 2023 answer, where the world weight is empty', () => {
    const s = summarize(JSON.parse(fx('comtrade-mys-090111-2023.json')).data, 2023)!;
    expect(s.valueUsd).toBeCloseTo(249649354.633, 2);
    expect(s.indonesiaValueUsd).toBeCloseTo(65920649.621, 2);
    expect(s.indonesiaShare).toBeCloseTo(0.264, 3);
    expect(s.topPartners[0]).toMatchObject({ code: 360 });
    expect(s.topPartners.map((t) => t.code).slice(0, 3)).toEqual([360, 704, 76]);
    // Price comes from the partners that report weight: about $3.4 per kg
    expect(s.pricePerKg).toBeGreaterThan(3);
    expect(s.pricePerKg).toBeLessThan(4);
  });

  it('returns null when there is no world total', () => {
    expect(summarize([], 2024)).toBeNull();
  });

  it('builds preview and keyed URLs', () => {
    expect(comtradeUrl(702, '090111', 2023, '')).toBe(
      'https://comtradeapi.un.org/public/v1/preview/C/A/HS?reporterCode=702&period=2023&cmdCode=090111&flowCode=M',
    );
    expect(comtradeUrl(702, '090111', 2023, 'k')).toContain('/data/v1/get/C/A/HS?');
  });
});

describe('World Bank WITS', () => {
  it('reads the real Malaysia 2020 tariff answer', () => {
    const t = parseWits(fx('wits-mys-090111-2020.xml'), 'u')!;
    expect(t).toMatchObject({ year: 2020, rate: 0, min: 0, max: 0, type: 'MFN', lines: 2 });
  });
  it('treats an error answer as no data', () => {
    expect(parseWits('<wits:error>NoRecordsFound</wits:error>', 'u')).toBeNull();
    expect(parseWits('', 'u')).toBeNull();
  });
  it('builds the URL in the documented order', () => {
    expect(witsUrl('458', '090111', 2020)).toBe(
      'https://wits.worldbank.org/API/V1/SDMX/V21/datasource/TRN/reporter/458/partner/000/product/090111/year/2020/datatype/reported',
    );
  });
});

describe('OpenStreetMap buyers', () => {
  it('keeps named businesses, adds https to websites, drops duplicates and puts contactable ones first', () => {
    const list = parseOverpass(JSON.parse(fx('overpass-sample.json')));
    expect(list.map((b) => b.name)).toEqual(['Example Roasters', 'Sample Coffee Supply', 'Bean Corner']);
    expect(list[0]).toMatchObject({ kind: 'Coffee roaster', phone: '+65 6000 0000', website: 'https://example-roasters.sg', city: 'Singapore', osmUrl: 'https://www.openstreetmap.org/node/101' });
    expect(list[1]).toMatchObject({ kind: 'Wholesaler (coffee, tea)', email: 'sales@sample-coffee.example', lat: 1.31 });
    expect(list[2]!.hasContact).toBe(false);
  });
  it('builds a query for every product tag set', () => {
    for (const p of PRODUCTS) {
      const q = buildQuery('SG', p.buyerTags);
      expect(q).toContain('area["ISO3166-1"="SG"][admin_level=2]->.a;');
      expect(q.match(/nwr\[/g)?.length).toBe(p.buyerTags.length);
      expect(q).toContain('out center tags');
    }
  });
});

describe('Exchange rates', () => {
  it('reads the real Frankfurter answer', () => {
    const r = parseRates(JSON.parse(fx('fx-latest.json')));
    expect(r).toEqual({ date: '2026-12-23', base: 'USD', rates: { USD: 1, IDR: 18426, MYR: 4.17, SGD: 1.3012 } });
  });
  it('rejects an answer without the rupiah', () => {
    expect(() => parseRates({ base: 'USD', date: 'x', rates: {} })).toThrow();
  });
});

describe('Terminal49', () => {
  it('reads a shipment in the documented shape', () => {
    const s = parseShipment(JSON.parse(fx('t49-shipment.json')));
    expect(s).toMatchObject({
      carrier: 'Mediterranean Shipping Company',
      vesselName: 'MSC ANISHA R.',
      vesselImo: '9227297',
      polCode: 'IDTPP',
      podCode: 'SGSIN',
      atd: '2024-06-11T22:00:00Z',
      eta: '2024-06-14T06:00:00Z',
      ata: null,
      containers: [{ number: 'MSCU1234567', status: 'on_ship' }],
    });
  });
  it('reads a vessel position', () => {
    expect(parseVessel(JSON.parse(fx('t49-vessel.json')))).toEqual({ lat: 2.1, lon: 104.6, speedKnots: 14.2, heading: 315, at: '2024-06-12T10:00:00Z' });
    expect(parseVessel({ data: { attributes: { latitude: null, longitude: null } } })).toBeNull();
  });
});

describe('Forecast', () => {
  it('follows a steady 10% growth', () => {
    const f = forecastNextYear([2019, 2020, 2021, 2022, 2023].map((y, i) => ({ year: y, value: 100 * 1.1 ** i })))!;
    expect(f.year).toBe(2024);
    expect(f.value).toBeCloseTo(100 * 1.1 ** 5, 6);
    expect(f.trendGrowth).toBeCloseTo(0.1, 6);
    expect(f.low).toBeLessThanOrEqual(f.value);
    expect(f.high).toBeGreaterThanOrEqual(f.value);
  });
  it('needs at least two years', () => {
    expect(forecastNextYear([{ year: 2023, value: 5 }])).toBeNull();
  });
  it('gives a wider range for bumpy data', () => {
    const smooth = forecastNextYear([1, 2, 3, 4].map((i) => ({ year: 2019 + i, value: 100 + i })))!;
    const bumpy = forecastNextYear([100, 140, 90, 150].map((v, i) => ({ year: 2020 + i, value: v })))!;
    expect((bumpy.high - bumpy.low) / bumpy.value).toBeGreaterThan((smooth.high - smooth.low) / smooth.value);
  });
});

describe('Sea routes', () => {
  const indo = PORTS.filter((p) => p.country === 'ID');
  it('connects every Indonesian port to every market port', () => {
    for (const a of indo) {
      for (const m of MARKETS) {
        const r = seaRoute(a.code, m.port);
        expect(r, `${a.code} to ${m.port}`).not.toBeNull();
        expect(r!.km).toBeGreaterThan(0);
      }
    }
  });
  it('every port joins a known sea point', () => {
    for (const p of PORTS) expect(NODES[p.node], p.code).toBeDefined();
  });
  it('gives sensible distances', () => {
    const sg = seaRoute('IDTPP', 'SGSIN')!.km;
    expect(sg).toBeGreaterThan(850);
    expect(sg).toBeLessThan(1300);
    const tokyo = seaRoute('IDSUB', 'JPTYO')!.km;
    expect(tokyo).toBeGreaterThan(5000);
    expect(tokyo).toBeLessThan(7500);
  });
  it('keeps longitudes continuous across the Pacific', () => {
    const r = seaRoute('IDTPP', 'USLAX')!;
    for (let i = 1; i < r.points.length; i++) expect(Math.abs(r.points[i]![0] - r.points[i - 1]![0])).toBeLessThan(180);
  });
});
