// Routes for the buyer trust check, world prices, payments, suppliers and alerts.

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { DB } from '../db.js';
import { TrustInput, TrustService, localizeTrust } from '../services/trust.js';
import { langOf, tr } from '../data/id.js';
import { msg } from '../lib/msg.js';
import type { PriceService } from '../services/prices.js';
import type { AlertService } from '../services/alerts.js';
import { channelReady, send, type Channel } from '../sources/notify.js';
import { recordStatus } from '../lib/status.js';
import { MAX_ROWS, parseChange, productId } from '../lib/known.js';

const idParam = z.object({ id: z.coerce.number().int().positive() });
const day = z.string().trim().regex(/^(\d{4}-\d{2}-\d{2})?$/, 'Use a date like 2027-01-31');

export const PaymentInput = z.object({
  shipment_id: z.coerce.number().int().positive().nullable().default(null),
  buyer: z.string().trim().max(160).default(''),
  label: z.string().trim().max(80).default(''),
  method: z.string().trim().max(40).default(''),
  amount_usd: z.coerce.number().positive().max(1e10),
  due_date: day.default(''),
  paid_on: day.default(''),
  paid_idr: z.coerce.number().min(0).max(1e15).default(0),
  note: z.string().trim().max(1000).default(''),
});

export const SupplierInput = z.object({
  name: z.string().trim().min(1).max(160),
  location: z.string().trim().max(160).default(''),
  product: productId,
  grade: z.string().trim().max(120).default(''),
  stock_kg: z.coerce.number().min(0).max(1e10).default(0),
  price_idr_kg: z.coerce.number().min(0).max(1e9).default(0),
  contact: z.string().trim().max(300).default(''),
  notes: z.string().trim().max(2000).default(''),
});

/** Plain create, read, update and delete for a simple table */
function crud(app: FastifyInstance, db: DB, path: string, table: string, schema: z.ZodObject<z.ZodRawShape>, order: string, label: string) {
  const cols = Object.keys(schema.shape);
  const one = (id: number) => db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id);
  app.get(`/api/${path}`, async () => ({ [path]: db.prepare(`SELECT * FROM ${table} ORDER BY ${order}`).all() }));
  app.post(`/api/${path}`, async (req, reply) => {
    const v = schema.parse(req.body) as Record<string, unknown>;
    if ((db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n >= MAX_ROWS) {
      return reply.code(409).send({ error: `Muara keeps at most ${MAX_ROWS.toLocaleString('en-US')} ${path}. Delete old ones first.` });
    }
    const now = Date.now();
    try {
      const r = db.prepare(`INSERT INTO ${table} (${cols.join(', ')}, created_at, updated_at) VALUES (${cols.map(() => '?').join(', ')}, ?, ?)`).run(...cols.map((c) => v[c] as any), now, now);
      return reply.code(201).send(one(Number(r.lastInsertRowid)));
    } catch (err) {
      if (/FOREIGN KEY/i.test(String(err))) return reply.code(400).send({ error: 'That shipment no longer exists.' });
      throw err;
    }
  });
  app.patch(`/api/${path}/:id`, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const v = parseChange(schema, req.body) as Record<string, unknown>;
    const keys = cols.filter((k) => v[k] !== undefined);
    try {
      if (keys.length) db.prepare(`UPDATE ${table} SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`).run(...keys.map((k) => v[k] as any), Date.now(), id);
    } catch (err) {
      if (/FOREIGN KEY/i.test(String(err))) return reply.code(400).send({ error: 'That shipment no longer exists.' });
      throw err;
    }
    return one(id) ?? reply.code(404).send({ error: `${label} not found` });
  });
  app.delete(`/api/${path}/:id`, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    return db.prepare(`DELETE FROM ${table} WHERE id = ?`).run(id).changes ? { ok: true } : reply.code(404).send({ error: `${label} not found` });
  });
}

export function registerExtra(app: FastifyInstance, deps: { db: DB; trust: TrustService; prices: PriceService; alerts: AlertService }) {
  const { db, trust, prices, alerts } = deps;

  // ---------- buyer trust check ----------
  app.post('/api/trust', async (req) => {
    const result = await trust.check(TrustInput.parse(req.body));
    if (result.verdict === 'fail') {
      alerts.add([{ key: `trust:${result.input.name}:${result.checkedAt}`, kind: 'buyer', level: 'bad', title: msg('{name} failed the buyer check', { name: result.input.name }), detail: result.summaryMsg ?? msg(result.summary), link: '/buyers' }]);
    }
    return localizeTrust(result, langOf(req.headers['x-lang']));
  });
  app.get('/api/trust', async (req) => {
    const q = z.object({ name: z.string().default(''), country: z.string().default('') }).parse(req.query);
    if (!q.name) return { verdicts: trust.verdicts() };
    const saved = trust.saved(q.name, q.country);
    return { result: saved ? localizeTrust(saved, langOf(req.headers['x-lang'])) : null };
  });

  // ---------- world prices ----------
  app.get('/api/prices', async (req) => {
    const { product } = z.object({ product: z.string().optional() }).parse(req.query);
    return prices.forProduct(product || undefined);
  });

  // ---------- payments and suppliers ----------
  crud(app, db, 'payments', 'payments', PaymentInput, "paid_on != '', due_date = '', due_date, id", 'Payment');
  crud(app, db, 'suppliers', 'suppliers', SupplierInput, 'product, name', 'Supplier');

  // ---------- alerts ----------
  app.get('/api/alerts', async (req) => ({
    ...alerts.list(100, langOf(req.headers['x-lang'])),
    channels: { telegram: channelReady('telegram'), whatsapp: channelReady('whatsapp') },
  }));
  app.post('/api/alerts/run', async () => alerts.run());
  app.post('/api/alerts/read', async (req) => {
    const { keys } = z.object({ keys: z.array(z.string().max(200)).max(500).optional() }).parse(req.body ?? {});
    alerts.markRead(keys);
    return { ok: true };
  });
  app.post('/api/alerts/test', async (req, reply) => {
    const { channel } = z.object({ channel: z.enum(['telegram', 'whatsapp']) }).parse(req.body);
    const lang = langOf(req.headers['x-lang']);
    if (!channelReady(channel)) return reply.code(400).send({ error: tr(lang, `${channel === 'telegram' ? 'Telegram' : 'WhatsApp'} is not set up yet. Add its details to .env and restart Muara.`) });
    try {
      await send(channel as Channel, tr(lang, 'Muara: this is a test alert. Alerts about late shipments and payments will arrive here.'));
      recordStatus(db, channel as Channel, true, 'Test message sent');
      return { ok: true };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      recordStatus(db, channel as Channel, false, message);
      return reply.code(502).send({ error: message });
    }
  });
}
