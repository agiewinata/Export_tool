// Alerts: things that need you, worked out from your own shipments and
// payments and from live prices. Each alert is made once, shows in the app,
// and goes to Telegram or WhatsApp if you set them up.

import type { DB } from '../db.js';
import { recordStatus } from '../lib/status.js';
import { getPort } from '../data/ports.js';
import { niceDate } from '../lib/dates.js';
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
  link: string;
  created_at: number;
  read_at: number;
  sent: string;
}

export type NewAlert = Omit<Alert, 'created_at' | 'read_at' | 'sent'>;

interface PaymentRow { id: number; shipment_id: number | null; buyer: string; label: string; amount_usd: number; due_date: string; paid_on: string }

export function today(now = new Date()): string {
  // Dates are kept as plain days, so compare with today's date on this computer
  const d = new Date(now.getTime() - now.getTimezoneOffset() * 60_000);
  return d.toISOString().slice(0, 10);
}

export function daysBetween(a: string, b: string): number {
  return Math.round((new Date(b + 'T00:00:00Z').getTime() - new Date(a + 'T00:00:00Z').getTime()) / 864e5);
}

const usd = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`;
const nice = niceDate;
const port = (code: string) => getPort(code)?.name ?? code;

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
        if (d < 0) out.push({ key: `late:${s.id}:${eta}`, kind: 'shipment', level: 'bad', title: `${s.reference} to ${s.buyer} is running late`, detail: `It was due on ${nice(eta)}. Check with the carrier, or update the step if it has arrived.`, link });
        else if (d <= 2) out.push({ key: `arriving:${s.id}:${eta}`, kind: 'shipment', level: 'info', title: `${s.reference} arrives ${d === 0 ? 'today' : d === 1 ? 'tomorrow' : `in ${d} days`}`, detail: `Due at ${port(s.to_port)} on ${nice(eta)}. Make sure ${s.buyer} has the papers for customs.`, link });
      }
      if (live?.eta && live.originalEta && Math.abs(daysBetween(live.originalEta.slice(0, 10), live.eta.slice(0, 10))) >= 1 && s.step < 5) {
        out.push({ key: `eta-moved:${s.id}:${live.eta.slice(0, 10)}`, kind: 'shipment', level: 'warn', title: `The carrier moved ${s.reference}'s arrival`, detail: `From ${nice(live.originalEta)} to ${nice(live.eta)}. You may want to tell ${s.buyer}.`, link });
      }
      if (live?.ata && s.step <= 5) out.push({ key: `arrived:${s.id}`, kind: 'shipment', level: 'info', title: `${s.reference} has arrived`, detail: `The carrier reports arrival at ${live.podName || port(s.to_port)} on ${nice(live.ata)}.`, link });
      if (live?.state === 'failed') out.push({ key: `track-failed:${s.id}:${s.tracking_number}`, kind: 'shipment', level: 'warn', title: `Tracking for ${s.reference} did not work`, detail: live.message, link });
    }

    const pays = this.db.prepare("SELECT id, shipment_id, buyer, label, amount_usd, due_date, paid_on FROM payments WHERE paid_on = '' AND due_date != ''").all() as unknown as PaymentRow[];
    for (const p of pays) {
      const d = daysBetween(t, p.due_date);
      const what = `${p.label || 'Payment'} of ${usd(p.amount_usd)}${p.buyer ? ` from ${p.buyer}` : ''}`;
      if (d < 0) out.push({ key: `pay-late:${p.id}:${p.due_date}`, kind: 'payment', level: 'bad', title: `${what} is overdue`, detail: `It was due on ${nice(p.due_date)}.`, link: '/payments' });
      else if (d <= 3) out.push({ key: `pay-due:${p.id}:${p.due_date}`, kind: 'payment', level: 'warn', title: `${what} is due ${d === 0 ? 'today' : d === 1 ? 'tomorrow' : `in ${d} days`}`, detail: `Due on ${nice(p.due_date)}.`, link: '/payments' });
    }

    if (this.prices) {
      const r = await this.prices.forProduct();
      for (const s of r.series) {
        if (s.change1m !== null && Math.abs(s.change1m) >= 0.1) {
          const up = s.change1m > 0;
          out.push({ key: `price:${s.id}:${s.latest.date}`, kind: 'price', level: 'info', title: `${s.label} ${up ? 'rose' : 'fell'} ${Math.round(Math.abs(s.change1m) * 100)}% in a month`, detail: `World price for ${new Date(s.latest.date + 'T00:00:00Z').toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })}: $${s.latestPerKg.toFixed(2)} per kg.`, link: '/prices' });
        }
      }
    }
    return out;
  }

  /** Saves new alerts. Returns only the ones that were not there before. */
  add(alerts: NewAlert[]): NewAlert[] {
    const ins = this.db.prepare('INSERT OR IGNORE INTO alerts (key, kind, level, title, detail, link, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)');
    const fresh: NewAlert[] = [];
    for (const a of alerts) if (ins.run(a.key, a.kind, a.level, a.title, a.detail, a.link, Date.now()).changes) fresh.push(a);
    return fresh;
  }

  /** Sends alerts to every channel that is set up, at most `max` per run */
  async deliver(alerts: NewAlert[], max = 10): Promise<Array<{ channel: Channel; ok: boolean; message: string }>> {
    const results: Array<{ channel: Channel; ok: boolean; message: string }> = [];
    const mark = this.db.prepare("UPDATE alerts SET sent = trim(sent || ' ' || ?) WHERE key = ?");
    for (const c of ['telegram', 'whatsapp'] as Channel[]) {
      if (!channelReady(c)) continue;
      for (const a of alerts.slice(0, max)) {
        try {
          await send(c, `Muara: ${a.title}. ${a.detail}`);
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

  list(limit = 100): { alerts: Alert[]; unread: number } {
    const alerts = this.db.prepare('SELECT * FROM alerts ORDER BY created_at DESC, key LIMIT ?').all(limit) as unknown as Alert[];
    const unread = (this.db.prepare('SELECT COUNT(*) AS n FROM alerts WHERE read_at = 0').get() as { n: number }).n;
    return { alerts, unread };
  }

  markRead(keys?: string[]): void {
    const now = Date.now();
    if (!keys) this.db.prepare('UPDATE alerts SET read_at = ? WHERE read_at = 0').run(now);
    else for (const k of keys) this.db.prepare('UPDATE alerts SET read_at = ? WHERE key = ? AND read_at = 0').run(now, k);
  }
}
