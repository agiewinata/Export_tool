import { render } from '../src/lib/msg.js';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { openDb } from '../src/db.js';
import { buildApp } from '../src/app.js';
import { config } from '../src/config.js';
import { setFetch } from '../src/lib/http.js';
import { parseCsv, parseOfac, parseUn, normalize, similarity, SanctionsIndex } from '../src/sources/sanctions.js';
import { toRecord, datasetFor, acraQueue, ACRA_DATASETS } from '../src/sources/acra.js';
import { domainOf, parseRdap } from '../src/sources/rdap.js';
import { parseFredCsv, parseFredJson, perKg, summarizeSeries, SERIES, fredUrl } from '../src/sources/prices.js';
import { whatsappBody } from '../src/sources/notify.js';
import { editDistance } from '../src/services/trust.js';
import { AlertService, daysBetween, today } from '../src/services/alerts.js';
import { ShipmentService, ShipmentInput } from '../src/services/shipments.js';

acraQueue.gapMs = 0;
const fx = (name: string) => readFileSync(resolve(__dirname, 'fixtures', name), 'utf8');

// ---- Lists built to the published formats ----
// OFAC: comma separated, text in double quotes, -0- for empty, CR line ends, no header
// (https://ofac.treasury.gov/system/files/126/dat_spec.txt)
const filler = (n: number) => Array.from({ length: n }, (_, i) => `${90000 + i},"FILLER ENTITY NUMBER ${i}",-0- ,"SDGT",-0- ,-0- ,-0- ,-0- ,-0- ,-0- ,-0- ,-0- `);
const OFAC_SDN = [
  `36,"AEROCARIBBEAN AIRLINES",-0- ,"CUBA",-0- ,-0- ,-0- ,-0- ,-0- ,-0- ,-0- ,-0- `,
  `173,"ANGLO-CARIBBEAN CO., LTD.",-0- ,"CUBA",-0- ,-0- ,-0- ,-0- ,-0- ,-0- ,-0- ,"Remarks with ""quotes"", and a comma."`,
  `5000,"DOE, John","individual","SDNTK","Director",-0- ,-0- ,-0- ,-0- ,-0- ,-0- ,-0- `,
  ...filler(120),
].join('\r') + '\r';
const OFAC_ALT = [`36,12,"aka","AERO-CARIBBEAN",-0- `, `173,57,"fka","ANGLO CARIBBEAN TRADING",-0- `].join('\r') + '\r';

// UN: CONSOLIDATED_LIST > INDIVIDUALS/INDIVIDUAL and ENTITIES/ENTITY, names in FIRST_NAME..FOURTH_NAME,
// other names in INDIVIDUAL_ALIAS/ENTITY_ALIAS > ALIAS_NAME
const unXml = (extra = 120) => `<?xml version="1.0" encoding="UTF-8"?>
<CONSOLIDATED_LIST dateGenerated="2026-12-23T00:00:00Z">
  <INDIVIDUALS>
    <INDIVIDUAL><DATAID>1</DATAID><FIRST_NAME>JOHN</FIRST_NAME><SECOND_NAME>EXAMPLE</SECOND_NAME><THIRD_NAME>SMITH</THIRD_NAME><UN_LIST_TYPE>Al-Qaida</UN_LIST_TYPE><REFERENCE_NUMBER>QDi.001</REFERENCE_NUMBER>
      <INDIVIDUAL_ALIAS><QUALITY>Good</QUALITY><ALIAS_NAME>JOHNNY SMITH</ALIAS_NAME></INDIVIDUAL_ALIAS>
      <INDIVIDUAL_ALIAS><QUALITY>Low</QUALITY><ALIAS_NAME/></INDIVIDUAL_ALIAS>
    </INDIVIDUAL>
  </INDIVIDUALS>
  <ENTITIES>
    <ENTITY><DATAID>2</DATAID><FIRST_NAME>BLUE OCEAN SHIPPING COMPANY</FIRST_NAME><UN_LIST_TYPE>DPRK</UN_LIST_TYPE><REFERENCE_NUMBER>KPe.001</REFERENCE_NUMBER>
      <ENTITY_ALIAS><QUALITY>a.k.a.</QUALITY><ALIAS_NAME>BLUE OCEAN MARINE</ALIAS_NAME></ENTITY_ALIAS>
    </ENTITY>
    ${Array.from({ length: extra }, (_, i) => `<ENTITY><DATAID>${100 + i}</DATAID><FIRST_NAME>FILLER ORGANISATION ${i}</FIRST_NAME><UN_LIST_TYPE>X</UN_LIST_TYPE><REFERENCE_NUMBER>X.${i}</REFERENCE_NUMBER></ENTITY>`).join('\n')}
  </ENTITIES>
</CONSOLIDATED_LIST>`;

describe('sanctions lists', () => {
  it('reads CSV with quotes, doubled quotes, commas and CR line ends', () => {
    const rows = parseCsv('1,"a, b","say ""hi"""\r2,-0- ,x\r\n3,"multi\nline",z');
    expect(rows).toEqual([['1', 'a, b', 'say "hi"'], ['2', '-0- ', 'x'], ['3', 'multi\nline', 'z']]);
  });

  it('reads the OFAC list and its other names', () => {
    const list = parseOfac(OFAC_SDN, OFAC_ALT);
    expect(list).toHaveLength(123);
    const anglo = list.find((p) => p.id === '173')!;
    expect(anglo).toMatchObject({ name: 'ANGLO-CARIBBEAN CO., LTD.', type: 'entity', program: 'CUBA', aliases: ['ANGLO CARIBBEAN TRADING'] });
    expect(list.find((p) => p.id === '5000')!.type).toBe('individual');
  });

  it('refuses a list that came back nearly empty, instead of saying everyone is clear', () => {
    expect(() => parseOfac('36,"ONE",-0- ,"X"\r', '')).toThrow(/only 1 names/);
    expect(() => parseUn(unXml(0))).toThrow(/only 2 names/);
    expect(() => parseUn('<OTHER/>')).toThrow(/expected layout/);
  });

  it('reads the UN list, people and companies, with other names', () => {
    const list = parseUn(unXml());
    const john = list.find((p) => p.id === 'QDi.001')!;
    expect(john).toMatchObject({ name: 'JOHN EXAMPLE SMITH', type: 'individual', program: 'Al-Qaida', aliases: ['JOHNNY SMITH'] });
    expect(list.find((p) => p.id === 'KPe.001')!.aliases).toEqual(['BLUE OCEAN MARINE']);
  });

  it('drops company endings and punctuation when comparing names', () => {
    expect(normalize('Anglo-Caribbean Co., Ltd.')).toEqual(['ANGLO', 'CARIBBEAN']);
    expect(normalize('Kopi Hartamas Sdn. Bhd.')).toEqual(['KOPI', 'HARTAMAS']);
    expect(normalize('Café & Co')).toEqual(['CAFE']);
  });

  it('only matches names that share telling words', () => {
    expect(similarity(normalize('Global Trading Co'), normalize('Al Global Trading'))).toBe(0);
    expect(similarity(normalize('Kopi'), normalize('Kopi Hartamas'))).toBe(0);
    expect(similarity(normalize('Blue Ocean Shipping'), normalize('BLUE OCEAN SHIPPING COMPANY'))).toBe(1);
  });

  it('finds exact names, other names and close names, and nothing for a clean name', () => {
    const idx = new SanctionsIndex([...parseOfac(OFAC_SDN, OFAC_ALT), ...parseUn(unXml())]);
    expect(idx.search('Anglo Caribbean Company Limited')[0]).toMatchObject({ id: '173', score: 1 });
    expect(idx.search('Aero-Caribbean')[0]).toMatchObject({ id: '36', score: 1, matched: 'AERO-CARIBBEAN' });
    expect(idx.search('Blue Ocean Shipping Pte Ltd')[0]).toMatchObject({ list: 'UN', score: 1 });
    expect(idx.search('Blue Ocean Shipping Logistics')[0]!.score).toBeLessThan(1);
    expect(idx.search('Tiong Bahru Roasters')).toEqual([]);
  });
});

describe('Singapore company register', () => {
  const rows = JSON.parse(fx('acra-search.json')).result.records;
  it('turns a register row into plain fields, leaving out "na"', () => {
    const r = toRecord(rows[1], normalize('Wah Seong Coffee Trading'));
    expect(r).toMatchObject({ uen: '201912345K', status: 'Live Company', registered: '2019-04-02', activity: 'WHOLESALE OF COFFEE, TEA AND COCOA' });
    expect(r.address).toBe('10 EXAMPLE STREET, #03-12, Singapore 123456');
    expect(toRecord(rows[0], ['X']).address).toBe('5 KUNG CHONG ROAD, SRS BUILDING, Singapore 159142');
  });
  it('picks the dataset by the first letter', () => {
    const map = { W: 'dW', '#': 'dNum' };
    expect(datasetFor('wah seong', map)).toBe('dW');
    expect(datasetFor('7-Eleven', map)).toBe('dNum');
    expect(datasetFor('Apple', map)).toBeNull();
    expect(ACRA_DATASETS).toHaveLength(27);
  });
});

describe('domain records', () => {
  it('finds the domain in a web address or email', () => {
    expect(domainOf('https://www.Example-Roasters.sg/shop?x=1')).toBe('example-roasters.sg');
    expect(domainOf('sales@kopi.com.my')).toBe('kopi.com.my');
    expect(domainOf('not a site')).toBe('');
  });
  it('reads the registration date from a real RDAP answer', () => {
    const d = parseRdap('google.com', JSON.parse(fx('rdap-google.json')));
    expect(d.registered).toBe('1997-09-15T04:00:00Z');
    expect(d.expires).toBe('2028-09-14T04:00:00Z');
  });
  it('counts letter changes, to spot copied addresses', () => {
    expect(editDistance('kopihartamas.com', 'kopihartamass.com')).toBe(1);
    expect(editDistance('abc', 'abc')).toBe(0);
  });
});

describe('world prices', () => {
  it('reads the FRED download, skipping missing months', () => {
    const pts = parseFredCsv(fx('fred-arabica.csv'));
    expect(pts).toHaveLength(5);
    expect(pts[4]).toEqual({ date: '2026-11-01', value: 319.7128571429 });
  });
  it('reads the FRED API answer', () => {
    const pts = parseFredJson({ observations: [{ date: '2026-10-01', value: '335.1' }, { date: '2026-11-01', value: '.' }] });
    expect(pts).toEqual([{ date: '2026-10-01', value: 335.1 }]);
  });
  it('turns cents per pound and dollars per tonne into dollars per kg', () => {
    expect(perKg(319.71, 'cents_per_lb')).toBeCloseTo(7.048, 3);
    expect(perKg(438.52, 'usd_per_tonne')).toBeCloseTo(0.4385, 4);
  });
  it('works out the change from last month', () => {
    const s = summarizeSeries(SERIES[0]!, parseFredCsv(fx('fred-arabica.csv')));
    expect(s.latest.date).toBe('2026-11-01');
    expect(s.change1m).toBeCloseTo(319.71285714 / 335.14272727 - 1, 6);
    expect(s.change12m).toBeNull();
    expect(s.sourceUrl).toBe('https://fred.stlouisfed.org/series/PCOFFOTMUSDM');
  });
  it('uses the keyless download unless a key is set', () => {
    expect(fredUrl('PCOCOUSDM', '')).toBe('https://fred.stlouisfed.org/graph/fredgraph.csv?id=PCOCOUSDM');
    expect(fredUrl('PCOCOUSDM', 'k')).toContain('api.stlouisfed.org/fred/series/observations?series_id=PCOCOUSDM&api_key=k&file_type=json');
  });
});

describe('alerts', () => {
  it('compares plain dates', () => {
    expect(daysBetween('2026-12-24', '2026-12-26')).toBe(2);
    expect(daysBetween('2026-12-24', '2026-12-20')).toBe(-4);
    expect(today(new Date('2026-12-24T10:00:00'))).toBe('2026-12-24');
  });

  it('flags late and arriving shipments and due payments, once each', async () => {
    const db = openDb(':memory:');
    const ships = new ShipmentService(db);
    const base = { product: 'coffee', weight_kg: 1000, buyer: 'B', buyer_country: 'SGP', from_port: 'IDTPP', to_port: 'SGSIN', step: 4 };
    ships.create(ShipmentInput.parse({ ...base, reference: 'LATE', eta_date: '2026-12-20' }));
    ships.create(ShipmentInput.parse({ ...base, reference: 'SOON', eta_date: '2026-12-25' }));
    ships.create(ShipmentInput.parse({ ...base, reference: 'DONE', eta_date: '2026-12-01', step: 8 }));
    const now = Date.now();
    db.prepare("INSERT INTO payments (buyer, label, amount_usd, due_date, paid_on, created_at, updated_at) VALUES ('B','Balance',70000,'2026-12-22','',?,?), ('B','Deposit',30000,'2026-12-26','',?,?), ('B','Old',1,'2026-01-01','2026-01-01',?,?)").run(now, now, now, now, now, now);
    const svc = new AlertService(db, ships, undefined, () => new Date('2026-12-24T09:00:00'));
    const a = await svc.compute();
    const keys = a.map((x) => x.key.split(':')[0] + ':' + render(x.title).split(' ')[0]);
    expect(keys).toEqual(expect.arrayContaining(['late:LATE', 'arriving:SOON', 'pay-late:Balance', 'pay-due:Deposit']));
    expect(a.some((x) => render(x.title).includes('DONE') || render(x.title).includes('Old'))).toBe(false);
    expect(svc.add(a)).toHaveLength(4);
    // The same alerts read in Bahasa Indonesia, with Indonesian dates and numbers
    const en = svc.list(100, 'en').alerts.map((x) => `${x.title}. ${x.detail}`);
    const id = svc.list(100, 'id').alerts.map((x) => `${x.title}. ${x.detail}`);
    expect(en).toContain('LATE to B is running late. It was due on 20 Dec 2026. Check with the carrier, or update the step if it has arrived.');
    expect(id).toContain('LATE ke B terlambat. Seharusnya tiba pada 20 Des 2026. Tanyakan ke pelayaran, atau ubah tahapnya jika sudah tiba.');
    expect(id).toContain('Pelunasan sebesar $70.000 dari B sudah lewat jatuh tempo. Jatuh tempo pada 22 Des 2026.');
    expect(id).toContain('SOON tiba besok. Tiba di Singapore pada 25 Des 2026. Pastikan B sudah punya dokumen untuk bea cukai.');
    expect(svc.add(await svc.compute())).toHaveLength(0); // nothing new the second time
    expect(svc.list().unread).toBe(4);
    svc.markRead();
    expect(svc.list().unread).toBe(0);
  });
});

describe('WhatsApp message', () => {
  it('sends the alert as the one value of an approved template', () => {
    config.whatsappTo = '+62 812-0000-0000';
    config.whatsappTemplate = 'muara_alert';
    config.whatsappLang = 'id';
    const b = whatsappBody('Hello   there');
    expect(b).toMatchObject({ messaging_product: 'whatsapp', to: '6281200000000', type: 'template', template: { name: 'muara_alert', language: { code: 'id' } } });
    expect(b.template.components[0]!.parameters[0]).toEqual({ type: 'text', text: 'Hello there' });
    config.whatsappTo = config.whatsappTemplate = '';
  });
});

// ---------- the API, with the network replaced by recorded answers ----------

const calls: string[] = [];
function fakeNet(url: string, init?: RequestInit): Response {
  calls.push(`${init?.method ?? 'GET'} ${url}`);
  const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'content-type': 'application/json' } });
  if (url.endsWith('/SDN.CSV')) return new Response(OFAC_SDN);
  if (url.endsWith('/ALT.CSV')) return new Response(OFAC_ALT);
  if (url.includes('scsanctions.un.org')) return new Response(unXml());
  if (url.includes('data.gov.sg')) {
    const u = new URL(url);
    if (!u.searchParams.get('q')) {
      // Layout check: make each dataset answer with names of one letter
      const i = ACRA_DATASETS.indexOf(u.searchParams.get('resource_id')!);
      const letter = i < 26 ? String.fromCharCode(65 + i) : '1';
      return json({ success: true, result: { records: [{ entity_name: `${letter}AAA` }, { entity_name: `${letter}BBB` }] } });
    }
    return new Response(fx('acra-search.json'));
  }
  if (url.includes('rdap.org/domain/wahseongcoffee.sg')) return json({ objectClassName: 'domain', events: [{ eventAction: 'registration', eventDate: '2012-03-01T00:00:00Z' }] });
  if (url.includes('rdap.org/domain/brandnew.com')) return json({ objectClassName: 'domain', events: [{ eventAction: 'registration', eventDate: new Date(Date.now() - 30 * 864e5).toISOString() }] });
  if (url.includes('rdap.org')) return json({}, 404);
  if (url.includes('fredgraph.csv')) return new Response(fx('fred-arabica.csv').replace(/PCOFFOTMUSDM/, new URL(url).searchParams.get('id')!));
  if (url.includes('api.telegram.org')) return json({ ok: true, result: { message_id: 1 } });
  return new Response('offline', { status: 503 });
}

let app: Awaited<ReturnType<typeof buildApp>>;
beforeEach(async () => {
  calls.length = 0;
  setFetch(async (i, init) => fakeNet(String(i), init));
  app = await buildApp({ db: openDb(':memory:'), serveWeb: false });
});
afterEach(async () => {
  config.telegramBotToken = config.telegramChatId = '';
  await app.close();
});

describe('API: buyer trust check', () => {
  it('passes a registered Singapore company with its own website and email', async () => {
    const r = (await app.inject({ method: 'POST', url: '/api/trust', payload: { name: 'Wah Seong Coffee Trading Pte Ltd', country: 'SGP', website: 'wahseongcoffee.sg', email: 'buy@wahseongcoffee.sg' } })).json();
    const v = Object.fromEntries(r.checks.map((c: any) => [c.id, c.verdict]));
    expect(v).toEqual({ ofac: 'pass', un: 'pass', registry: 'pass', website: 'pass', email: 'pass' });
    expect(r.verdict).toBe('pass');
    expect(r.checks.find((c: any) => c.id === 'registry').detail).toContain('201912345K');
    // Saved, so the buyer list can show it
    const saved = (await app.inject('/api/trust?name=Wah%20Seong%20Coffee%20Trading%20Pte%20Ltd&country=SGP')).json();
    expect(saved.result.verdict).toBe('pass');
    expect((await app.inject('/api/trust')).json().verdicts).toMatchObject([{ name: 'Wah Seong Coffee Trading Pte Ltd', country: 'SGP', verdict: 'pass' }]);
  });

  it('stops on a sanctioned name and makes an alert', async () => {
    const r = (await app.inject({ method: 'POST', url: '/api/trust', payload: { name: 'Anglo-Caribbean Co Ltd', country: 'MYS' } })).json();
    expect(r.verdict).toBe('fail');
    expect(r.checks[0]).toMatchObject({ id: 'ofac', verdict: 'fail' });
    expect(r.checks.find((c: any) => c.id === 'registry').verdict).toBe('unknown');
    const al = (await app.inject('/api/alerts')).json();
    expect(al.alerts[0]).toMatchObject({ kind: 'buyer', level: 'bad' });
  });

  it('warns on a free email, a new website, and a copied address', async () => {
    const a = (await app.inject({ method: 'POST', url: '/api/trust', payload: { name: 'Tiong Bahru Roasters', country: 'MYS', website: 'brandnew.com', email: 'boss@gmail.com' } })).json();
    expect(a.checks.find((c: any) => c.id === 'website').verdict).toBe('warn');
    expect(a.checks.find((c: any) => c.id === 'email').verdict).toBe('warn');
    const b = (await app.inject({ method: 'POST', url: '/api/trust', payload: { name: 'Tiong Bahru Roasters', website: 'tiongbahru.com', email: 'sales@tiongbahru.co' } })).json();
    expect(b.checks.find((c: any) => c.id === 'email').verdict).toBe('fail');
  });

  it('flags a register entry that has closed', async () => {
    const r = (await app.inject({ method: 'POST', url: '/api/trust', payload: { name: 'Wah Seong Press', country: 'SGP' } })).json();
    expect(r.checks.find((c: any) => c.id === 'registry')).toMatchObject({ verdict: 'fail' });
  });

  it('says "could not check" when a list cannot be downloaded, never "clear"', async () => {
    setFetch(async (i, init) => (String(i).includes('ofac') ? new Response('down', { status: 503 }) : fakeNet(String(i), init)));
    const r = (await app.inject({ method: 'POST', url: '/api/trust', payload: { name: 'Someone New', country: 'SGP' } })).json();
    expect(r.checks[0]).toMatchObject({ id: 'ofac', verdict: 'unknown' });
    expect(r.verdict).not.toBe('pass');
  });
});

describe('API: prices, payments, suppliers, alerts', () => {
  it('serves world prices per kg for a product', async () => {
    const r = (await app.inject('/api/prices?product=coffee')).json();
    expect(r.series.map((s: any) => s.id)).toEqual(['PCOFFOTMUSDM', 'PCOFFROBUSDM']);
    expect(r.series[0].latestPerKg).toBeCloseTo(7.048, 2);
    expect((await app.inject('/api/prices?product=mango')).json().series).toEqual([]);
  });

  it('keeps payments and rejects one for a shipment that does not exist', async () => {
    const ok = await app.inject({ method: 'POST', url: '/api/payments', payload: { buyer: 'B', label: 'Deposit', amount_usd: 30000, due_date: '2027-01-05' } });
    expect(ok.statusCode).toBe(201);
    const id = ok.json().id;
    expect((await app.inject({ method: 'PATCH', url: `/api/payments/${id}`, payload: { paid_on: '2027-01-04', paid_idr: 552780000 } })).json()).toMatchObject({ paid_on: '2027-01-04', paid_idr: 552780000 });
    expect((await app.inject({ method: 'POST', url: '/api/payments', payload: { shipment_id: 999, amount_usd: 1 } })).statusCode).toBe(400);
    expect((await app.inject({ method: 'POST', url: '/api/payments', payload: { amount_usd: 1, due_date: '5 Jan' } })).statusCode).toBe(400);
    expect((await app.inject({ method: 'DELETE', url: `/api/payments/${id}` })).json()).toEqual({ ok: true });
  });

  it('keeps suppliers', async () => {
    const r = await app.inject({ method: 'POST', url: '/api/suppliers', payload: { name: 'Gayo Farmers Co-op', product: 'coffee', grade: 'Grade 1, 14% moisture', stock_kg: 12000, price_idr_kg: 95000 } });
    expect(r.statusCode).toBe(201);
    expect((await app.inject('/api/suppliers')).json().suppliers[0]).toMatchObject({ name: 'Gayo Farmers Co-op', stock_kg: 12000 });
  });

  it('runs alerts, sends new ones to Telegram once, and sends a test message', async () => {
    config.telegramBotToken = 'T';
    config.telegramChatId = '42';
    await app.inject({ method: 'POST', url: '/api/payments', payload: { buyer: 'B', label: 'Balance', amount_usd: 70000, due_date: '2020-01-01' } });
    const first = (await app.inject({ method: 'POST', url: '/api/alerts/run' })).json();
    expect(first.created).toBeGreaterThanOrEqual(1);
    expect(first.sent).toBe(first.created);
    expect(calls.filter((c) => c.includes('api.telegram.org/botT/sendMessage'))).toHaveLength(first.sent);
    const again = (await app.inject({ method: 'POST', url: '/api/alerts/run' })).json();
    expect(again).toEqual({ created: 0, sent: 0 });
    expect((await app.inject({ method: 'POST', url: '/api/alerts/test', payload: { channel: 'telegram' } })).json()).toEqual({ ok: true });
    expect((await app.inject({ method: 'POST', url: '/api/alerts/test', payload: { channel: 'whatsapp' } })).statusCode).toBe(400);
    const list = (await app.inject('/api/alerts')).json();
    expect(list.channels).toEqual({ telegram: true, whatsapp: false });
    expect(list.alerts.find((a: any) => a.kind === 'payment').sent).toBe('telegram');
  });
});

describe('accuracy cross-checks', () => {
  it('reads the second exchange rate source and measures the gap', async () => {
    const { parseCheck, rateGap } = await import('../src/sources/fx.js');
    const c = parseCheck({ result: 'success', base_code: 'USD', time_last_update_utc: 'Wed, 23 Dec 2026 00:02:31 +0000', rates: { USD: 1, IDR: 18400 } });
    expect(c).toMatchObject({ source: 'ExchangeRate-API', date: '2026-12-23', idr: 18400 });
    expect(rateGap(18426, 18400)).toBeCloseTo(0.0014, 3);
    expect(() => parseCheck({ result: 'error' })).toThrow();
  });

  it("reads Indonesia's own export figures by partner, skipping breakdown rows", async () => {
    const { fetchExports } = await import('../src/sources/comtrade.js');
    const { setFetch } = await import('../src/lib/http.js');
    let asked = '';
    setFetch((async (url: string) => {
      asked = String(url);
      return new Response(JSON.stringify({ data: [
        { reporterCode: 360, partnerCode: 702, partner2Code: 0, motCode: 0, customsCode: 'C00', period: '2025', cmdCode: '090111', flowCode: 'X', primaryValue: 21000000, netWgt: 4000000 },
        { reporterCode: 360, partnerCode: 702, partner2Code: 0, motCode: 2100, customsCode: 'C00', period: '2025', cmdCode: '090111', flowCode: 'X', primaryValue: 20000000, netWgt: 3900000 },
        { reporterCode: 360, partnerCode: 458, partner2Code: 0, motCode: 0, customsCode: 'C00', period: '2025', cmdCode: '090111', flowCode: 'X', primaryValue: 125000000, netWgt: 30000000 },
        { reporterCode: 360, partnerCode: 458, partner2Code: 0, motCode: 0, customsCode: 'C00', period: '2025', cmdCode: '090111', flowCode: 'M', primaryValue: 9, netWgt: 1 },
      ] }), { status: 200 });
    }) as typeof fetch);
    const m = await fetchExports(360, '090111', 2025, [702, 458]);
    expect(asked).toContain('flowCode=X');
    expect(asked).toContain('partnerCode=702,458');
    expect(m.get(702)).toBe(21000000);
    expect(m.get(458)).toBe(125000000);
    setFetch((...a) => fetch(...a));
  });

  it('writes the same message in English and Bahasa Indonesia, with local dates and numbers', async () => {
    const { msg, render } = await import('../src/lib/msg.js');
    const m = msg('No name like this among {n} listed people and companies.', { n: 19635 });
    expect(render(m, 'en')).toBe('No name like this among 19,635 listed people and companies.');
    expect(render(m, 'id')).toBe('Tidak ada nama seperti ini di antara 19.635 orang dan perusahaan yang terdaftar.');
    const d = msg('It was due on {date}.', { date: { date: '2026-08-17' } });
    expect(render(d, 'en')).toBe('It was due on 17 Aug 2026.');
    expect(render(d, 'id')).toBe('Jatuh tempo pada 17 Agu 2026.');
  });
});

describe('Singapore register lookup', () => {
  it('asks for the exact registered name first, with the usual endings', async () => {
    const { exactNames, searchAcra, ACRA_LETTERS } = await import('../src/sources/acra.js');
    expect(exactNames('Singapore Airlines Limited')).toEqual(expect.arrayContaining(['SINGAPORE AIRLINES LIMITED', 'SINGAPORE AIRLINES', 'SINGAPORE AIRLINES PTE. LTD.']));
    expect(exactNames('Example Roasters Pte. Ltd.')).toContain('EXAMPLE ROASTERS PTE LTD');
    expect(exactNames('DBS Bank')).toContain('DBS BANK LTD.');
    const { setFetch } = await import('../src/lib/http.js');
    const asked: string[] = [];
    setFetch((async (url: string) => {
      asked.push(decodeURIComponent(String(url)));
      return new Response(JSON.stringify({ success: true, result: { records: [{ uen: '197200078R', entity_name: 'SINGAPORE AIRLINES LIMITED', entity_status_description: 'Live Company', entity_type_description: 'Local Company', registration_incorporation_date: '1972-01-28' }] } }));
    }) as typeof fetch);
    const r = await searchAcra('Singapore Airlines Limited', ACRA_LETTERS);
    expect(asked).toHaveLength(1); // found by exact name, no text search needed
    expect(asked[0]).toContain(`resource_id=${ACRA_LETTERS.S}`);
    expect(asked[0]).toContain('"entity_name":["SINGAPORE AIRLINES LIMITED"');
    expect(r[0]).toMatchObject({ uen: '197200078R', score: 1 });
    setFetch((...a) => fetch(...a));
  });

  it('prefers a live company over a closed one with the same name', async () => {
    const { searchAcra, ACRA_LETTERS } = await import('../src/sources/acra.js');
    const { setFetch } = await import('../src/lib/http.js');
    setFetch((async () => new Response(JSON.stringify({ success: true, result: { records: [
      { uen: '49413400C', entity_name: 'DBS BANK', entity_status_description: 'Terminated' },
      { uen: '196800306E', entity_name: 'DBS BANK LTD.', entity_status_description: 'Live Company' },
    ] } }))) as typeof fetch);
    const r = await searchAcra('DBS Bank', ACRA_LETTERS);
    expect(r[0]).toMatchObject({ uen: '196800306E', status: 'Live Company' });
    setFetch((...a) => fetch(...a));
  });
});

describe('Comtrade in batches', () => {
  it('splits a shared answer by country, and gives up on an answer cut off at the row limit', async () => {
    const { fetchImportsMany } = await import('../src/sources/comtrade.js');
    const { setFetch } = await import('../src/lib/http.js');
    const row = (reporterCode: number, partnerCode: number) => ({ reporterCode, partnerCode, partner2Code: 0, motCode: 0, customsCode: 'C00', period: '2025', cmdCode: '090111', flowCode: 'M', primaryValue: 100, netWgt: 10 });
    setFetch((async () => new Response(JSON.stringify({ count: 3, data: [row(702, 0), row(702, 360), row(458, 0)] }))) as typeof fetch);
    const m = await fetchImportsMany([702, 458, 392], '090111', 2025);
    expect(m!.get(702)).toHaveLength(2);
    expect(m!.get(458)).toHaveLength(1);
    expect(m!.get(392)).toEqual([]);
    setFetch((async () => new Response(JSON.stringify({ count: 500, data: Array.from({ length: 500 }, (_, i) => row(702, i)) }))) as typeof fetch);
    expect(await fetchImportsMany([702, 458], '090111', 2025)).toBeNull();
    setFetch((...a) => fetch(...a));
  });
});
