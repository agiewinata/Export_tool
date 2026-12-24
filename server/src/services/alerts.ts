// Alerts: things that need you, worked out from your own shipments and
// payments and from live prices. Each alert is made once, shows in the app,
// and goes to Telegram or WhatsApp if you set them up.

import type { DB } from '../db.js';
import { recordStatus } from '../lib/status.js';
import { getPort } from '../data/ports.js';
import { msg, render, type Msg } from '../lib/msg.js';
import type { Lang } from '../data/id.js';
import { channelReady, send, type Channel } from '../sources/notify.js';
import type { ShipmentService } from './shipments.js';
import type { PriceService } from './prices.js';

export type Level = 'bad' | 'warn' | 'info';

export interface Alert {
  key: string;
  kind: 'shipment' | 'payment' | 'price' | 'buyer';
  level: Level;
  title: string;
  detail: string;
  /** The title and detail as templates, so they can be shown in either language */
  msg?: { title: Msg; detail: Msg };
  link: string;
  created_at: number;
  read_at: number;
  sent: string;
}

export type NewAlert = Omit<Alert, 'created_at' | 'read_at' | 'sent' | 'title' | 'detail' | 'msg'> & { title: Msg; detail: Msg };

interface PaymentRow { id: number; shipment_id: number | null; buyer: string; label: string; amount_usd: number; due_date: string; paid_on: string }

export function today(now = new Date()): string {
  // Dates are kept as plain days, so compare with today's date on this computer
  const d = new Date(now.getTime() - now.getTimezoneOffset() * 60_000);
  return d.toISOString().slice(0, 10);
}

export function daysBetween(a: string, b: string): number {
  return Math.round((new Date(b + 'T00:00:00Z').getTime() - new Date(a + 'T00:00:00Z').getTime()) / 864e5);
}

const port = (code: string) => getPort(code)?.name ?? code;
const when = (d: number) => (d === 0 ? msg('today') : d === 1 ? msg('tomorrow') : msg('in {n} days', { n: d }));
const date = (iso: string) => ({ date: iso.slice(0, 10) });

export class AlertService {
  constructor(
    private db: DB,
    private shipments: ShipmentService,
    private prices?: PriceService,
    private now: () => Date = () => new Date(),
  ) {}

  /** Works out every alert that applies right now */
  async compute(): Promise<NewAlert[]> {
    const t = today(this.now());
    const out: NewAlert[] = [];
    for (const s of this.shipments.list()) {
      const live = s.live;
      const eta = (live?.ata ?? live?.eta ?? s.eta_date ?? '').slice(0, 10);
      const link = `/tracking?id=${s.id}`;
      if (s.step < 5 && eta) {
        const d = daysBetween(t, eta);
        if (d < 0) out.push({ key: `late:${s.id}:${eta}`, kind: 'shipment', level: 'bad', title: msg('{ref} to {buyer} is running late', { ref: s.reference, buyer: s.buyer }), detail: msg('It was due on {date}. Check with the carrier, or update the step if it has arrived.', { date: date(eta) }), link });
        else if (d <= 2) out.push({ key: `arriving:${s.id}:${eta}`, kind: 'shipment', level: 'info', title: msg('{ref} arrives {when}', { ref: s.reference, when: { msg: when(d) } }), detail: msg('Due at {port} on {date}. Make sure {buyer} has the papers for customs.', { port: port(s.to_port), date: date(eta), buyer: s.buyer }), link });
      }
      if (live?.eta && live.originalEta && Math.abs(daysBetween(live.originalEta.slice(0, 10), live.eta.slice(0, 10))) >= 1 && s.step < 5) {
        out.push({ key: `eta-moved:${s.id}:${live.eta.slice(0, 10)}`, kind: 'shipment', level: 'warn', title: msg("The carrier moved {ref}'s arrival", { ref: s.reference }), detail: msg('From {from} to {to}. You may want to tell {buyer}.', { from: date(live.originalEta), to: date(live.eta), buyer: s.buyer }), link });
      }
      if (live?.ata && s.step <= 5) out.push({ key: `arrived:${s.id}`, kind: 'shipment', level: 'info', title: msg('{ref} has arrived', { ref: s.reference }), detail: msg('The carrier reports arrival at {port} on {date}.', { port: live.podName || port(s.to_port), date: date(live.ata) }), link });
      if (live?.state === 'failed') out.push({ key: `track-failed:${s.id}:${s.tracking_number}`, kind: 'shipment', level: 'warn', title: msg('Tracking for {ref} did not work', { ref: s.reference }), detail: msg(live.message), link });
    }

    const pays = this.db.prepare("SELECT id, shipment_id, buyer, label, amount_usd, due_date, paid_on FROM payments WHERE paid_on = '' AND due_date != ''").all() as unknown as PaymentRow[];
    for (const p of pays) {
      const d = daysBetween(t, p.due_date);
      const v = { what: { tr: p.label || 'Payment' }, amount: Math.round(p.amount_usd), buyer: p.buyer };
      const from = p.buyer ? ' from {buyer}' : '';
      if (d < 0) out.push({ key: `pay-late:${p.id}:${p.due_date}`, kind: 'payment', level: 'bad', title: msg(`{what} of \${amount}${from} is overdue`, v), detail: msg('It was due on {date}.', { date: date(p.due_date) }), link: '/payments' });
      else if (d <= 3) out.push({ key: `pay-due:${p.id}:${p.due_date}`, kind: 'payment', level: 'warn', title: msg(`{what} of \${amount}${from} is due {when}`, { ...v, when: { msg: when(d) } }), detail: msg('Due on {date}.', { date: date(p.due_date) }), link: '/payments' });
    }

    if (this.prices) {
      const r = await this.prices.forProduct();
      for (const s of r.series) {
        if (s.change1m !== null && Math.abs(s.change1m) >= 0.1) {
          const up = s.change1m > 0;
          out.push({ key: `price:${s.id}:${s.latest.date}`, kind: 'price', level: 'info', title: msg(up ? '{label} rose {n}% in a month' : '{label} fell {n}% in a month', { label: { tr: s.label }, n: Math.round(Math.abs(s.change1m) * 100) }), detail: msg('World price for {month}: ${price} per kg.', { month: { month: s.latest.date }, price: Number(s.latestPerKg.toFixed(2)) }), link: '/prices' });
        }
      }
    }
    return out;
  }

  /** Saves new alerts. Returns only the ones that were not there before. */
  add(alerts: NewAlert[]): NewAlert[] {
    const ins = this.db.prepare('INSERT OR IGNORE INTO alerts (key, kind, level, title, detail, msg, link, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
    const fresh: NewAlert[] = [];
    for (const a of alerts) if (ins.run(a.key, a.kind, a.level, render(a.title), render(a.detail), JSON.stringify({ title: a.title, detail: a.detail }), a.link, Date.now()).changes) fresh.push(a);
    return fresh;
  }

  /** Sends alerts to every channel that is set up, at most `max` per run */
  async deliver(alerts: NewAlert[], max = 10, lang: Lang = this.lang()): Promise<Array<{ channel: Channel; ok: boolean; message: string }>> {
    const results: Array<{ channel: Channel; ok: boolean; message: string }> = [];
    const mark = this.db.prepare("UPDATE alerts SET sent = trim(sent || ' ' || ?) WHERE key = ?");
    for (const c of ['telegram', 'whatsapp'] as Channel[]) {
      if (!channelReady(c)) continue;
      for (const a of alerts.slice(0, max)) {
        try {
          await send(c, `Muara: ${render(a.title, lang)}. ${render(a.detail, lang)}`);
          mark.run(c, a.key);
          recordStatus(this.db, c, true, 'Last message sent');
          results.push({ channel: c, ok: true, message: a.key });
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          recordStatus(this.db, c, false, message);
          results.push({ channel: c, ok: false, message });
          break;
        }
      }
    }
    return results;
  }

  async run(): Promise<{ created: number; sent: number }> {
    const fresh = this.add(await this.compute());
    const r = await this.deliver(fresh);
    return { created: fresh.length, sent: r.filter((x) => x.ok).length };
  }

  /** The language the app was last used in, for alerts sent to a phone */
  lang(): Lang {
    const row = this.db.prepare("SELECT value FROM settings WHERE key = 'lang'").get() as { value: string } | undefined;
    return row?.value === 'id' ? 'id' : 'en';
  }

  list(limit = 100, lang: Lang = 'en'): { alerts: Alert[]; unread: number } {
    const rows = this.db.prepare('SELECT * FROM alerts ORDER BY created_at DESC, key LIMIT ?').all(limit) as unknown as Array<Alert & { msg: string }>;
    const alerts = rows.map(({ msg: m, ...a }) => {
      if (!m) return a;
      try {
        const x = JSON.parse(m) as { title: Msg; detail: Msg };
        return { ...a, title: render(x.title, lang), detail: render(x.detail, lang) };
      } catch {
        return a;
      }
    });
    const unread = (this.db.prepare('SELECT COUNT(*) AS n FROM alerts WHERE read_at = 0').get() as { n: number }).n;
    return { alerts, unread };
  }

  markRead(keys?: string[]): void {
    const now = Date.now();
    if (!keys) this.db.prepare('UPDATE alerts SET read_at = ? WHERE read_at = 0').run(now);
    else for (const k of keys) this.db.prepare('UPDATE alerts SET read_at = ? WHERE key = ? AND read_at = 0').run(now, k);
  }
}
