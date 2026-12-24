import { readFileSync } from 'node:fs';
import Fastify, { type FastifyInstance } from 'fastify';
import fastifyStatic from '@fastify/static';
import { existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, gzipSync, constants as zlibConstants } from 'node:zlib';
import { z } from 'zod';
import { config } from './config.js';
import { registerSecurity } from './lib/security.js';
import { MAX_ROWS, marketCode, parseChange, productId } from './lib/known.js';
import { SourceError } from './lib/http.js';
import type { DB } from './db.js';
import { Cache, DAY, HOUR } from './lib/cache.js';
import { allProducts, getProduct } from './data/products.js';
import { CatalogService, ProductInput } from './services/catalog.js';
import { MARKETS, getMarket } from './data/countries.js';
import { PORTS } from './data/ports.js';
import { seaRoute } from './data/sea.js';
import { INDONESIA_RULES, MARKET_RULES, RULES_REVIEWED, type RuleItem } from './data/rules.js';
import { tr, langOf } from './data/id.js';
import { DemandService } from './services/demand.js';
import { SeasonService } from './services/seasons.js';
import { RegisteredService } from './services/registered.js';
import { ShipmentService, ShipmentInput, STEPS } from './services/shipments.js';
import { runChecks } from './services/health.js';
import { fetchLatestTariff, type Tariff } from './sources/wits.js';
import { fetchCheck, rateGap, type RateCheck } from './sources/fx.js';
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
  buyer_country: z.union([z.literal(''), marketCode]).default(''),
  contact: z.string().trim().max(300).default(''),
  product: productId,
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
  seasons?: SeasonService;
  registered?: RegisteredService;
  catalog?: CatalogService;
  serveWeb?: boolean;
}

export async function buildApp({ db, demand = new DemandService(db), shipments = new ShipmentService(db), trust = new TrustService(db), prices = new PriceService(db), alerts, seasons = new SeasonService(db), registered = new RegisteredService(db), catalog = new CatalogService(db), serveWeb = true }: AppDeps): Promise<FastifyInstance> {
  alerts ??= new AlertService(db, shipments, prices);
  // HTTPS when a certificate is given in .env (TLS_CERT and TLS_KEY), so the password can't be read on the way
  const https = config.tlsCert && config.tlsKey ? { key: readFileSync(config.tlsKey), cert: readFileSync(config.tlsCert) } : null;
  const app = Fastify({ logger: false, bodyLimit: 256 * 1024, trustProxy: config.trustProxy, ...(https ? { https } : {}) }) as unknown as FastifyInstance;
  const cache = new Cache(db);
  const tooMany = (table: 'shipments' | 'deals') => (db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n >= MAX_ROWS;

  // Compress larger API answers (demand, buyers, alerts) so they load faster on a phone connection
  app.addHook('onSend', async (req, reply, payload) => {
    if (!req.url.startsWith('/api/') || typeof payload !== 'string' || payload.length < 1400 || reply.getHeader('content-encoding')) return payload;
    const accept = String(req.headers['accept-encoding'] ?? '');
    const enc = /\bbr\b/.test(accept) ? 'br' : /\bgzip\b/.test(accept) ? 'gzip' : '';
    if (!enc) return payload;
    reply.header('Content-Encoding', enc);
    reply.header('Vary', 'Accept-Encoding');
    reply.removeHeader('content-length');
    return enc === 'br' ? brotliCompressSync(payload, { params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 5 } }) : gzipSync(payload, { level: 6 });
  });

  // Host check, cross-site check, password, limits and browser protection headers (see SECURITY.md)
  registerSecurity(app, { password: config.appPassword, allowedHosts: config.allowedHosts });

  app.setErrorHandler((err, req, reply) => {
    const lang = langOf(req.headers['x-lang']);
    if (err instanceof z.ZodError) {
      reply.code(400).send({ error: tr(lang, 'Some fields are missing or not valid.'), fields: err.issues.map((i) => ({ path: i.path.join('.'), message: tr(lang, i.message) })) });
      return;
    }
    const code = (err as { statusCode?: number }).statusCode ?? 500;
    // Messages from Muara's own checks and from Fastify (4xx) are meant for people. Anything else
    // is an inside error: log it, and don't show its details, which can describe the database.
    if (code >= 500 && !(err instanceof SourceError)) {
      console.error(err);
      reply.code(500).send({ error: tr(lang, 'Something went wrong on the server. Try again, and check the server log if it keeps happening.') });
      return;
    }
    // Fastify's own wording for a bad body is written for programmers
    const fc = (err as { code?: string }).code;
    const plain = fc === 'FST_ERR_CTP_INVALID_JSON_BODY' || fc === 'FST_ERR_CTP_EMPTY_JSON_BODY' || err instanceof SyntaxError ? 'Muara could not read what was sent. Reload the page and try again.'
      : fc === 'FST_ERR_CTP_BODY_TOO_LARGE' ? 'That is too much to send at once.'
      : fc === 'FST_ERR_CTP_INVALID_MEDIA_TYPE' ? 'Muara only accepts forms sent from its own pages.'
      : null;
    reply.code(code).send({ error: tr(lang, plain ?? errMsg(err)) });
  });

  // Remember the language the app is used in, so alerts sent to a phone use it too
  let savedLang = (db.prepare("SELECT value FROM settings WHERE key = 'lang'").get() as { value: string } | undefined)?.value ?? '';
  app.addHook('onRequest', async (req) => {
    const h = req.headers['x-lang'];
    if (typeof h !== 'string' || !req.url.startsWith('/api/')) return;
    const l = langOf(h);
    if (l !== savedLang) {
      db.prepare("INSERT INTO settings (key, value) VALUES ('lang', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(l);
      savedLang = l;
    }
  });

  app.get('/api/meta', async (req) => {
    const lang = langOf(req.headers['x-lang']);
    return {
    products: allProducts().map(({ id, name, hs, hsLabel, custom }) => ({ id, name: custom ? name : tr(lang, name), nameEn: name, hs, hsLabel: custom ? hsLabel : tr(lang, hsLabel), hsLabelEn: hsLabel, custom: Boolean(custom) })),
    markets: MARKETS.map(({ iso3, iso2, name, port, asean }) => ({ iso3, iso2, name: tr(lang, name), nameEn: name, port, asean })),
    ports: PORTS.map(({ code, name, country, lat, lon }) => ({ code, name, country, lat, lon })),
    steps: STEPS,
    keys: { comtrade: Boolean(config.comtradeKey), terminal49: Boolean(config.terminal49Key), fred: Boolean(config.fredKey), telegram: channelReady('telegram'), whatsapp: channelReady('whatsapp') },
    passwordProtected: Boolean(config.appPassword),
    };
  });

  // ---------- demand ----------
  app.get('/api/demand', async (req, reply) => {
    const { product } = z.object({ product: z.string() }).parse(req.query);
    const p = getProduct(product);
    const lang = langOf(req.headers['x-lang']);
    if (!p) return reply.code(404).send({ error: tr(lang, 'Unknown product') });
    const list = demand.list(p);
    const markets = lang === 'en' ? list.markets : list.markets.map((m) => ({
      ...m,
      name: tr(lang, m.name),
      message: m.message ? tr(lang, m.message) : m.message,
      latest: m.latest ? { ...m.latest, topPartnerNames: m.latest.topPartnerNames.map((t) => ({ ...t, name: tr(lang, t.name) })) } : m.latest,
    }));
    return { product: p.id, hs: p.hs, ...list, markets, source: 'UN Comtrade' };
  });

  // ---------- products, including the ones you add ----------
  app.get('/api/products', async () => ({ products: catalog.overview(), max: 50 }));
  app.get('/api/hs', async (req) => {
    const { q } = z.object({ q: z.string().trim().min(2).max(80) }).parse(req.query);
    return { results: await catalog.search(q), source: 'HS 2022, UN Comtrade reference list' };
  });
  app.post('/api/products', async (req, reply) => reply.code(201).send(await catalog.create(ProductInput.parse(req.body))));
  app.patch('/api/products/:pid', async (req) => {
    const { pid } = z.object({ pid: z.string().regex(/^p-[0-9a-f]{10}$/) }).parse(req.params);
    return catalog.update(pid, parseChange(ProductInput, req.body));
  });
  app.delete('/api/products/:pid', async (req) => {
    const { pid } = z.object({ pid: z.string().regex(/^p-[0-9a-f]{10}$/) }).parse(req.params);
    catalog.remove(pid);
    return { ok: true };
  });

  // ---------- busiest months for each market ----------
  app.get('/api/seasons', async (req, reply) => {
    const { product } = z.object({ product: z.string().max(40) }).parse(req.query);
    const p = getProduct(product);
    const lang = langOf(req.headers['x-lang']);
    if (!p) return reply.code(404).send({ error: tr(lang, 'Unknown product') });
    const r = seasons.list(p);
    return { product: p.id, hs: p.hs, ...r, error: r.error ? tr(lang, r.error) : '', source: 'UN Comtrade, monthly imports' };
  });

  // ---------- companies registered in Singapore to trade the product ----------
  app.get('/api/buyers/registered', async (req, reply) => {
    const { product } = z.object({ product: z.string().max(40) }).parse(req.query);
    const p = getProduct(product);
    const lang = langOf(req.headers['x-lang']);
    if (!p) return reply.code(404).send({ error: tr(lang, 'Unknown product') });
    const r = registered.get(p);
    return {
      product: p.id,
      codes: p.ssic,
      traders: r.list?.traders ?? [],
      partsRead: r.list?.partsRead ?? 0,
      partsFailed: r.list?.partsFailed ?? 0,
      fetchedAt: r.fetchedAt,
      loading: r.loading,
      error: r.error ? tr(lang, r.error) : '',
      source: 'ACRA, through data.gov.sg',
    };
  });

  // ---------- rules ----------
  app.get('/api/rules', async (req, reply) => {
    const q = z.object({ product: z.string(), market: z.string() }).parse(req.query);
    const p = getProduct(q.product);
    const m = getMarket(q.market);
    const lang = langOf(req.headers['x-lang']);
    if (!p || !m) return reply.code(404).send({ error: tr(lang, 'Unknown product or market') });
    const say = (r: RuleItem) => ({ ...r, key: r.title, title: tr(lang, r.title), detail: tr(lang, r.detail), link: r.link ? { ...r.link, label: tr(lang, r.link.label) } : undefined });
    // A product the user added gets only the rules that apply to every product; none of its own were checked by hand
    const fits = (r: RuleItem) => (!r.plantOnly || p.isPlant) && (!r.products || (!p.custom && r.products.includes(p.id)));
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
      exportNote: p.exportNote ? tr(lang, p.exportNote) : null,
      originForm: m.originForm,
      originFormLabel: tr(lang, m.originForm),
      originAgreement: tr(lang, m.originAgreement),
      originAgreementEn: m.originAgreement,
      asean: m.asean,
      tariff,
      tariffError: tariffError ? tr(lang, tariffError) : '',
      importTax: mr.importTax ? { ...mr.importTax, label: tr(lang, mr.importTax.label), link: { ...mr.importTax.link, label: tr(lang, mr.importTax.link.label) } } : null,
      indonesia: INDONESIA_RULES.filter(fits).map(say),
      destination: mr.items.filter(fits).map(say),
      epingUrl: 'https://epingalert.org',
      checked: !p.custom,
      custom: Boolean(p.custom),
      hs: p.hs,
      hsLabel: p.hsLabel,
    };
  });

  // ---------- buyers ----------
  app.get('/api/buyers', async (req, reply) => {
    const q = z.object({ product: z.string(), market: z.string() }).parse(req.query);
    const p = getProduct(q.product);
    const m = getMarket(q.market);
    if (!p || !m) return reply.code(404).send({ error: 'Unknown product or market' });
    // A product added without words to search for has nothing to ask OpenStreetMap
    if (!p.buyerTags.length) return { buyers: [], fetchedAt: Date.now(), fresh: true, source: 'OpenStreetMap contributors' };
    try {
      const hit = await cache.remember<Business[]>(`osm:${m.iso2}:${p.id}${p.custom ? `:${(p.keywords ?? []).join(',')}` : ''}`, 7 * DAY, () => fetchBusinesses(m.iso2, p.buyerTags));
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
      // Cross-check the rupiah against a second source. If it can't be reached, say so rather than hide it.
      let check: (RateCheck & { gap: number; fetchedAt: number }) | { error: string } | null = null;
      try {
        const c = await cache.remember<RateCheck>('fx:check', 6 * HOUR, fetchCheck);
        check = { ...c.value, gap: rateGap(hit.value.rates.IDR!, c.value.idr), fetchedAt: c.fetchedAt };
      } catch (err) {
        check = { error: errMsg(err) };
      }
      return { ...hit.value, fetchedAt: hit.fetchedAt, fresh: hit.fresh, check };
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
    if (tooMany('shipments')) return reply.code(409).send({ error: `Muara keeps at most ${MAX_ROWS.toLocaleString('en-US')} shipments. Delete old ones first.` });
    const s = shipments.create(input);
    if (s.tracking_number && config.terminal49Key) void shipments.refresh(s.id);
    return reply.code(201).send(s);
  });
  app.patch('/api/shipments/:id', async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const s = shipments.update(id, parseChange(ShipmentInput, req.body));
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
    if (tooMany('deals')) return reply.code(409).send({ error: `Muara keeps at most ${MAX_ROWS.toLocaleString('en-US')} deals. Delete old ones first.` });
    const now = Date.now();
    const res = db
      .prepare(`INSERT INTO deals (${DEAL_COLS.join(', ')}, created_at, updated_at) VALUES (${DEAL_COLS.map(() => '?').join(', ')}, ?, ?)`)
      .run(...DEAL_COLS.map((c) => d[c] as any), now, now);
    return reply.code(201).send(db.prepare('SELECT * FROM deals WHERE id = ?').get(Number(res.lastInsertRowid)));
  });
  app.patch('/api/deals/:id', async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const patch = parseChange(DealInput, req.body);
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
  app.put('/api/checklist', async (req, reply) => {
    const { key, done } = z.object({ key: z.string().min(1).max(120).regex(/^[a-z0-9:-]+$/i, 'Not a checklist item.'), done: z.boolean() }).parse(req.body);
    const exists = db.prepare('SELECT 1 FROM checklist WHERE key = ?').get(key);
    if (!exists && (db.prepare('SELECT COUNT(*) AS n FROM checklist').get() as { n: number }).n >= MAX_ROWS) return reply.code(409).send({ error: 'Too many checklist ticks saved.' });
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
      await app.register(fastifyStatic, {
        root: webDist,
        // Send the smaller .br or .gz copy made at build time when the browser accepts it
        preCompressed: true,
        cacheControl: false,
        // File names under /assets change with every build, so browsers can keep them for a year.
        // The page itself is checked each time, so an update shows at once.
        setHeaders: (res, path) => {
          res.header('Cache-Control', /[\\/]assets[\\/]/.test(path) ? 'public, max-age=31536000, immutable' : 'no-cache');
        },
      });
      app.setNotFoundHandler((req, reply) => {
        if (req.url.startsWith('/api/')) return reply.code(404).send({ error: 'Not found' });
        reply.header('Cache-Control', 'no-cache');
        return reply.sendFile('index.html');
      });
    }
  }

  return app;
}
