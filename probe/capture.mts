// Captures what Muara's screens show, with real data from the live sources, for a phone preview.
// Ordinary data requests only, the same ones the app makes. The example shipments, deals and
// payments are made up, as in the demo. Prints the result gzipped in the log.
import { gzipSync } from 'node:zlib';
const { openDb } = await import('../server/src/db.ts');
const { buildApp } = await import('../server/src/app.ts');
const { DemandService } = await import('../server/src/services/demand.ts');
const { ShipmentService } = await import('../server/src/services/shipments.ts');
const db = openDb(':memory:');
const shipments = new ShipmentService(db);
const demand = new DemandService(db);
const d = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const seed = [
  { reference: 'MU-0141', product: 'coffee', weight_kg: 19200, containers: '1 × 20ft', buyer: 'Kopi Hartamas Sdn Bhd', buyer_country: 'MYS', from_port: 'IDBLW', to_port: 'MYPKG', value_usd: 99840, incoterm: 'FOB', departure_date: d(-1), eta_date: d(2), step: 4 },
  { reference: 'MU-0139', product: 'coffee', weight_kg: 18000, containers: '1 × 20ft', buyer: 'Tiong Bahru Roasters', buyer_country: 'SGP', from_port: 'IDTPP', to_port: 'SGSIN', value_usd: 97200, incoterm: 'FOB', departure_date: d(-3), eta_date: d(-1), step: 4, },
  { reference: 'MU-0137', product: 'mango', weight_kg: 12000, containers: '1 × 40ft reefer', buyer: 'Osaka Fruit Trading', buyer_country: 'JPN', from_port: 'IDSUB', to_port: 'JPOSA', value_usd: 64000, incoterm: 'CIF', departure_date: d(-6), eta_date: d(8), step: 4 },
  { reference: 'MU-0142', product: 'pepper', weight_kg: 15000, containers: '1 × 20ft', buyer: 'Hamburg Spice GmbH', buyer_country: 'DEU', from_port: 'IDTPP', to_port: 'DEHAM', value_usd: 98000, incoterm: 'FOB', departure_date: d(5), eta_date: d(36), step: 2 },
  { reference: 'MU-0128', product: 'rice', weight_kg: 25000, containers: '1 × 20ft', buyer: 'Gulf Grains LLC', buyer_country: 'ARE', from_port: 'IDSRG', to_port: 'AEJEA', value_usd: 21000, incoterm: 'FOB', departure_date: d(-30), eta_date: d(-12), step: 7 },
];
const { ShipmentInput } = await import('../server/src/services/shipments.ts');
for (const s of seed) shipments.create(ShipmentInput.parse(s));
const ins = db.prepare('INSERT INTO deals (buyer,buyer_country,contact,product,tonnes,price_usd_kg,stage,next_step,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)');
const now = Date.now();
[['Common Man Coffee', 'SGP', 'hello@example.com', 'coffee', 6, 5.6, 0, 'Send first message'], ['Kopi Hartamas Sdn Bhd', 'MYS', '', 'coffee', 19, 5.2, 4, ''], ['Yokohama Beans', 'JPN', '', 'coffee', 12, 6.1, 2, 'Follow up on cupping scores'], ['Bangkok Roast Co', 'THA', '', 'coffee', 8, 5.0, 1, 'Call on Monday'], ['Seoul Origin', 'KOR', '', 'coffee', 10, 5.9, 3, 'Agree price for 2 containers']].forEach((r) => ins.run(...r, now, now));
const nowp = Date.now();
const insP = db.prepare('INSERT INTO payments (shipment_id,buyer,label,method,amount_usd,due_date,paid_on,paid_idr,note,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)');
insP.run(1, 'Kopi Hartamas Sdn Bhd', 'Deposit', 'Bank transfer (TT)', 29952, d(-20), d(-19), 551800000, '', nowp, nowp);
insP.run(1, 'Kopi Hartamas Sdn Bhd', 'Balance', 'Bank transfer (TT)', 69888, d(2), '', 0, '', nowp, nowp);
insP.run(2, 'Tiong Bahru Roasters', 'Balance', 'Letter of credit', 68040, d(-3), '', 0, '', nowp, nowp);
const insS = db.prepare('INSERT INTO suppliers (name,location,product,grade,stock_kg,price_idr_kg,contact,notes,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)');
insS.run('Gayo Highland Co-op', 'Takengon, Aceh', 'coffee', 'Arabica Grade 1, 12% moisture', 24000, 98000, '', '', nowp, nowp);
insS.run('Lampung Robusta Traders', 'Bandar Lampung', 'coffee', 'Robusta EK-1', 40000, 62000, '', '', nowp, nowp);
insS.run('Family rice mill', 'Indramayu', 'rice', 'Medium grain, 5% broken', 60000, 11500, '', '', nowp, nowp);
db.prepare("INSERT INTO settings (key,value) VALUES ('company', ?)").run(JSON.stringify({ name: 'Example Ekspor Nusantara', address: 'Jl. Contoh No. 1, Jakarta 12345', nib: '1234567890123', phone: '+62 21 000 0000', email: 'sales@example.com', paymentTerms: '30% deposit, 70% against copy of bill of lading' }));

const app = await buildApp({ db, demand, shipments, serveWeb: false });
const snap: Record<string, { status: number; body: unknown }> = {};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function take(url: string, method = 'GET', payload?: object, langs = ['en', 'id']) {
  for (const lang of langs) {
    const r = await app.inject({ method: method as any, url, payload, headers: { 'x-lang': lang } });
    let body: unknown = null; try { body = r.json(); } catch { body = r.body; }
    snap[`${lang} ${method} ${url}`] = { status: r.statusCode, body };
  }
}
async function settle(url: string, key: string, maxMs: number) {
  const t = Date.now();
  while (Date.now() - t < maxMs) {
    const r = await app.inject({ url });
    if (!(r.json() as any)[key]) return Math.round((Date.now() - t) / 1000);
    await sleep(5000);
  }
  return -1;
}
const MARKETS = ['SGP','MYS','THA','VNM','PHL','JPN','KOR','CHN','AUS','IND','ARE','SAU','USA','DEU','NLD'];
const products = ['coffee', 'rice', 'mango'];
for (const p of products) console.log('demand', p, await settle(`/api/demand?product=${p}`, 'loading', 6 * 60_000));
for (const p of products) console.log('seasons', p, await settle(`/api/seasons?product=${p}`, 'loading', 6 * 60_000));
for (const p of products) console.log('registered', p, await settle(`/api/buyers/registered?product=${p}`, 'loading', 4 * 60_000));
for (const u of ['/api/meta', '/api/fx', '/api/sources', '/api/alerts', '/api/shipments', '/api/deals', '/api/payments', '/api/suppliers', '/api/settings/company', '/api/checklist', '/api/trust']) await take(u);
for (const p of products) {
  await take(`/api/demand?product=${p}`);
  await take(`/api/seasons?product=${p}`);
  await take(`/api/buyers/registered?product=${p}`);
  await take(`/api/prices?product=${p}`);
  for (const m of MARKETS) await take(`/api/rules?product=${p}&market=${m}`);
  for (const m of ['SGP', 'MYS']) await take(`/api/buyers?product=${p}&market=${m}`, 'GET', undefined, ['en']);
  console.log('took', p);
}
for (const s of shipments.list()) await take(`/api/route?from=${s.from_port}&to=${s.to_port}`, 'GET', undefined, ['en']);
const deals = (await app.inject({ url: '/api/deals' })).json() as any;
for (const d of deals.deals) {
  const r = await app.inject({ method: 'POST', url: '/api/trust', payload: { name: d.buyer, country: d.buyer_country } });
  console.log('trust', d.buyer, r.statusCode);
}
await take('/api/trust');
for (const d of deals.deals) await take(`/api/trust?name=${encodeURIComponent(d.buyer)}&country=${d.buyer_country}`);
await take(`/api/sources`);
const gz = gzipSync(JSON.stringify({ capturedAt: new Date().toISOString(), snap })).toString('base64');
console.log('SNAPSIZE', gz.length, Object.keys(snap).length);
const { writeFileSync } = await import('node:fs');
const lines: string[] = [];
for (let i = 0; i < gz.length; i += 6000) lines.push(`SNAP${String(i / 6000).padStart(4, '0')}:${gz.slice(i, i + 6000)}`);
writeFileSync('snap.txt', lines.join('\n') + '\n');
await app.close();
process.exit(0);
