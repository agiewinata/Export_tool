import Fastify, { type FastifyInstance } from 'fastify';
import fastifyStatic from '@fastify/static';
import { existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { config } from './config.js';
import type { DB } from './db.js';
import { Cache, DAY, HOUR } from './lib/cache.js';
import { PRODUCTS, getProduct } from './data/products.js';
import { MARKETS, getMarket } from './data/countries.js';
import { PORTS } from './data/ports.js';
import { seaRoute } from './data/sea.js';
import { INDONESIA_RULES, MARKET_RULES, RULES_REVIEWED, type RuleItem } from './data/rules.js';
import { DemandService } from './services/demand.js';
import { ShipmentService, ShipmentInput, STEPS } from './services/shipments.js';
import { runChecks } from './services/health.js';
import { fetchLatestTariff, type Tariff } from './sources/wits.js';
import { fetchBusinesses, type Business } from './sources/overpass.js';
import { fetchRates, type Rates } from './sources/fx.js';
import { readStatuses, recordStatus } from './lib/status.js';
import { TrustService } from './services/trust.js';
import { PriceService } from './services/prices.js';
import { AlertService } from './services/alerts.js';
import { registerExtra } from './routes/extra.js';
import { channelReady } from './sources/notify.js';

const DealInput = z.object({
  buyer: z.string().trim().min(1).max(160),
  buyer_country: z.string().trim().max(3).default(''),
  contact: z.string().trim().max(300).default(''),
  product: z.string().trim().min(1).max(40),
  tonnes: z.coerce.number().min(0).max(1e7).default(0),
  price_usd_kg: z.coerce.number().min(0).max(1e5).default(0),
  stage: z.coerce.number().int().min(0).max(5).default(0),
  next_step: z.string().trim().max(300).default(''),
});
const DEAL_COLS = Object.keys(DealInput.shape) as Array<keyof z.infer<typeof DealInput>>;

const idParam = z.object({ id: z.coerce.number().int().positive() });

function errMsg(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export interface AppDeps {
  db: DB;
  demand?: DemandService;
  shipments?: ShipmentService;
  trust?: TrustService;
  prices?: PriceService;
  alerts?: AlertService;
  serveWeb?: boolean;
}

export async function buildApp({ db, demand = new DemandService(db), shipments = new ShipmentService(db), trust = new TrustService(db), prices = new PriceService(db), alerts, serveWeb = true }: AppDeps): Promise<FastifyInstance> {
  alerts ??= new AlertService(db, shipments, prices);
  const app = Fastify({ logger: false, bodyLimit: 256 * 1024 });
  const cache = new Cache(db);

  // Optional password for the whole app
  if (config.appPassword) {
    const want = Buffer.from(config.appPassword);
    app.addHook('onRequest', async (req, reply) => {
      const h = req.headers.authorization ?? '';
      const m = h.match(/^Basic (.+)$/);
      const pass = m ? Buffer.from(m[1]!, 'base64').toString().split(':').slice(1).join(':') : '';
      const got = Buffer.from(pass);
      if (got.length !== want.length || !timingSafeEqual(got, want)) {
        reply.header('WWW-Authenticate', 'Basic realm="Muara", charset="UTF-8"').code(401).send('Password needed');
      }
    });
  }

  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof z.ZodError) {
      reply.code(400).send({ error: 'Some fields are missing or not valid.', fields: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) });
      return;
    }
    reply.code((err as { statusCode?: number }).statusCode ?? 500).send({ error: errMsg(err) });
  });

  app.get('/api/meta', async () => ({
    products: PRODUCTS.map(({ id, name, hs, hsLabel }) => ({ id, name, hs, hsLabel })),
    markets: MARKETS.map(({ iso3, iso2, name, port, asean }) => ({ iso3, iso2, name, port, asean })),
    ports: PORTS.map(({ code, name, country, lat, lon }) => ({ code, name, country, lat, lon })),
    steps: STEPS,
    keys: { comtrade: Boolean(config.comtradeKey), terminal49: Boolean(config.terminal49Key), fred: Boolean(config.fredKey), telegram: channelReady('telegram'), whatsapp: channelReady('whatsapp') },
    passwordProtected: Boolean(config.appPassword),
  }));

  // ---------- demand ----------
  app.get('/api/demand', async (req, reply) => {
    const { product } = z.object({ product: z.string() }).parse(req.query);
    const p = getProduct(product);
    if (!p) return reply.code(404).send({ error: 'Unknown product' });
    return { product: p.id, hs: p.hs, ...demand.list(p), source: 'UN Comtrade' };
  });

  // ---------- rules ----------
  app.get('/api/rules', async (req, reply) => {
    const q = z.object({ product: z.string(), market: z.string() }).parse(req.query);
    const p = getProduct(q.product);
    const m = getMarket(q.market);
    if (!p || !m) return reply.code(404).send({ error: 'Unknown product or market' });
    const fits = (r: RuleItem) => (!r.plantOnly || p.isPlant) && (!r.products || r.products.includes(p.id));
    const mr = MARKET_RULES[m.iso3] ?? { items: [] };
    let tariff: (Tariff & { fetchedAt: number }) | null = null;
    let tariffError = '';
    try {
      const hit = await cache.remember(`wits:${m.wits}:${p.hs}`, 30 * DAY, () => fetchLatestTariff(m.wits, p.hs, new Date().getUTCFullYear() - 1));
      tariff = hit.value ? { ...hit.value, fetchedAt: hit.fetchedAt } : null;
      recordStatus(db, 'wits', true, 'Last call worked');
      if (!hit.value) tariffError = 'WITS has no tariff for this product and country in the last 8 years.';
    } catch (err) {
      tariffError = errMsg(err);
      recordStatus(db, 'wits', false, tariffError);
    }
    return {
      product: p.id,
      market: m.iso3,
      reviewed: RULES_REVIEWED,
      exportNote: p.exportNote ?? null,
      originForm: m.originForm,
      originAgreement: m.originAgreement,
      asean: m.asean,
      tariff,
      tariffError,
      importTax: mr.importTax ?? null,
      indonesia: INDONESIA_RULES.filter(fits),
      destination: mr.items.filter(fits),
      epingUrl: 'https://epingalert.org',
    };
  });

  // ---------- buyers ----------
  app.get('/api/buyers', async (req, reply) => {
    const q = z.object({ product: z.string(), market: z.string() }).parse(req.query);
    const p = getProduct(q.product);
    const m = getMarket(q.market);
    if (!p || !m) return reply.code(404).send({ error: 'Unknown product or market' });
    try {
      const hit = await cache.remember<Business[]>(`osm:${m.iso2}:${p.id}`, 7 * DAY, () => fetchBusinesses(m.iso2, p.buyerTags));
      recordStatus(db, 'overpass', true, 'Last call worked');
      return { buyers: hit.value, fetchedAt: hit.fetchedAt, fresh: hit.fresh, source: 'OpenStreetMap contributors' };
    } catch (err) {
      recordStatus(db, 'overpass', false, errMsg(err));
      return reply.code(502).send({ error: errMsg(err) });
    }
  });

  // ---------- exchange rates ----------
  app.get('/api/fx', async (_req, reply) => {
    try {
      const hit = await cache.remember<Rates>('fx:usd', 6 * HOUR, fetchRates);
      recordStatus(db, 'fx', true, 'Last call worked');
      return { ...hit.value, fetchedAt: hit.fetchedAt, fresh: hit.fresh };
    } catch (err) {
      recordStatus(db, 'fx', false, errMsg(err));
      return reply.code(502).send({ error: errMsg(err) });
    }
  });

  // ---------- planned route ----------
  app.get('/api/route', async (req, reply) => {
    const q = z.object({ from: z.string(), to: z.string() }).parse(req.query);
    const r = seaRoute(q.from, q.to);
    if (!r) return reply.code(404).send({ error: 'Unknown port' });
    return r;
  });

  // ---------- shipments ----------
  app.get('/api/shipments', async () => ({ shipments: shipments.list() }));
  app.get('/api/shipments/:id', async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const s = shipments.get(id);
    return s ?? reply.code(404).send({ error: 'Shipment not found' });
  });
  app.post('/api/shipments', async (req, reply) => {
    const input = ShipmentInput.parse(req.body);
    const s = shipments.create(input);
    if (s.tracking_number && config.terminal49Key) void shipments.refresh(s.id);
    return reply.code(201).send(s);
  });
  app.patch('/api/shipments/:id', async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const s = shipments.update(id, ShipmentInput.partial().parse(req.body));
    return s ?? reply.code(404).send({ error: 'Shipment not found' });
  });
  app.delete('/api/shipments/:id', async (req, reply) => {
    const { id } = idParam.parse(req.params);
    return shipments.remove(id) ? { ok: true } : reply.code(404).send({ error: 'Shipment not found' });
  });
  app.post('/api/shipments/:id/refresh', async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const s = await shipments.refresh(id);
    return s ?? reply.code(404).send({ error: 'Shipment not found' });
  });

  // ---------- deals ----------
  const dealOut = (r: any) => r;
  app.get('/api/deals', async () => ({ deals: db.prepare('SELECT * FROM deals ORDER BY stage, updated_at DESC').all().map(dealOut) }));
  app.post('/api/deals', async (req, reply) => {
    const d = DealInput.parse(req.body);
    const now = Date.now();
    const res = db
      .prepare(`INSERT INTO deals (${DEAL_COLS.join(', ')}, created_at, updated_at) VALUES (${DEAL_COLS.map(() => '?').join(', ')}, ?, ?)`)
      .run(...DEAL_COLS.map((c) => d[c] as any), now, now);
    return reply.code(201).send(db.prepare('SELECT * FROM deals WHERE id = ?').get(Number(res.lastInsertRowid)));
  });
  app.patch('/api/deals/:id', async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const patch = DealInput.partial().parse(req.body);
    const keys = DEAL_COLS.filter((k) => patch[k] !== undefined);
    if (keys.length) db.prepare(`UPDATE deals SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`).run(...keys.map((k) => patch[k] as any), Date.now(), id);
    const row = db.prepare('SELECT * FROM deals WHERE id = ?').get(id);
    return row ?? reply.code(404).send({ error: 'Deal not found' });
  });
  app.delete('/api/deals/:id', async (req, reply) => {
    const { id } = idParam.parse(req.params);
    return db.prepare('DELETE FROM deals WHERE id = ?').run(id).changes ? { ok: true } : reply.code(404).send({ error: 'Deal not found' });
  });

  // ---------- checklist ticks ----------
  app.get('/api/checklist', async (req) => {
    const { prefix } = z.object({ prefix: z.string().max(80).default('') }).parse(req.query);
    const rows = db.prepare('SELECT key, done FROM checklist WHERE key LIKE ?').all(`${prefix.replace(/[%_]/g, '')}%`) as Array<{ key: string; done: number }>;
    return { ticks: Object.fromEntries(rows.map((r) => [r.key, r.done === 1])) };
  });
  app.put('/api/checklist', async (req) => {
    const { key, done } = z.object({ key: z.string().min(1).max(120), done: z.boolean() }).parse(req.body);
    db.prepare('INSERT INTO checklist (key, done, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET done = excluded.done, updated_at = excluded.updated_at').run(key, done ? 1 : 0, Date.now());
    return { ok: true };
  });

  // ---------- your company (printed on documents) ----------
  const Company = z.object({
    name: z.string().trim().max(160).default(''),
    address: z.string().trim().max(400).default(''),
    nib: z.string().trim().max(40).default(''),
    phone: z.string().trim().max(60).default(''),
    email: z.string().trim().max(160).default(''),
    paymentTerms: z.string().trim().max(300).default(''),
  });
  app.get('/api/settings/company', async () => {
    const row = db.prepare("SELECT value FROM settings WHERE key = 'company'").get() as { value: string } | undefined;
    return Company.parse(row ? JSON.parse(row.value) : {});
  });
  app.put('/api/settings/company', async (req) => {
    const c = Company.parse(req.body);
    db.prepare("INSERT INTO settings (key, value) VALUES ('company', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(JSON.stringify(c));
    return c;
  });

  // ---------- data sources ----------
  app.get('/api/sources', async () => ({
    statuses: readStatuses(db),
    keys: { comtrade: Boolean(config.comtradeKey), terminal49: Boolean(config.terminal49Key), fred: Boolean(config.fredKey), telegram: channelReady('telegram'), whatsapp: channelReady('whatsapp') },
  }));
  app.post('/api/sources/check', async () => ({ checks: await runChecks(db, { trust, prices }) }));

  registerExtra(app, { db, trust, prices, alerts });

  app.get('/api/health', async () => ({ ok: true }));

  // ---------- web app ----------
  if (serveWeb) {
    const here = dirname(fileURLToPath(import.meta.url));
    const webDist = [resolve(here, '../../web/dist'), resolve(process.cwd(), 'web/dist'), resolve(process.cwd(), '../web/dist')].find((p) => existsSync(p));
    if (webDist) {
      await app.register(fastifyStatic, { root: webDist });
      app.setNotFoundHandler((req, reply) => {
        if (req.url.startsWith('/api/')) return reply.code(404).send({ error: 'Not found' });
        return reply.sendFile('index.html');
      });
    }
  }

  return app;
}
