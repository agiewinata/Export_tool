// Which months each market buys the most, from monthly import figures on UN Comtrade.
// One call per month covers all 15 markets, so two years take 24 calls.

import type { DB } from '../db.js';
import { Cache, DAY } from '../lib/cache.js';
import { fetchMonth, comtradeMonthUrl, type MonthFigure } from '../sources/comtrade.js';
import { MARKETS } from '../data/countries.js';
import type { Product } from '../data/products.js';
import { recordStatus } from '../lib/status.js';

/** Two years: enough for every calendar month twice, and about 15 minutes on the free preview */
export const MONTHS_BACK = 24;
/** How long to wait before asking again after a load had failures */
export const RETRY_AFTER_MS = 10 * 60_000;

export interface Season {
  iso3: string;
  /** Months with figures, oldest first, as YYYY-MM */
  months: Array<{ period: string; valueUsd: number; weightKg: number | null; indonesiaUsd: number }>;
  /** Average for each calendar month, January first; null where no year has that month */
  byMonth: Array<number | null>;
  /** The three busiest calendar months (1 to 12), busiest first */
  best: number[];
  /** The three quietest calendar months */
  quiet: number[];
  /** How far the busiest month is above the monthly average, as a fraction */
  peakLift: number | null;
  latest: string | null;
  sourceUrl: string;
}

export function periods(now: Date, n = MONTHS_BACK): string[] {
  const out: string[] = [];
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
  for (let i = 0; i < n; i++) {
    out.push(`${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}`);
    d.setUTCMonth(d.getUTCMonth() - 1);
  }
  return out;
}

/** Builds one market's season from its monthly figures. Needs a full year of months to name busy months. */
export function buildSeason(iso3: string, figures: Array<[string, MonthFigure]>, sourceUrl: string): Season {
  const months = figures
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([p, f]) => ({ period: `${p.slice(0, 4)}-${p.slice(4)}`, valueUsd: f.valueUsd, weightKg: f.weightKg, indonesiaUsd: f.indonesiaUsd }));
  const sums = Array<number>(12).fill(0);
  const counts = Array<number>(12).fill(0);
  for (const m of months) {
    const i = Number(m.period.slice(5)) - 1;
    sums[i]! += m.valueUsd;
    counts[i]! += 1;
  }
  const byMonth = sums.map((s, i) => (counts[i] ? s / counts[i]! : null));
  const full = byMonth.every((v) => v !== null);
  const ranked = byMonth.map((v, i) => ({ v: v ?? 0, m: i + 1 })).sort((a, b) => b.v - a.v);
  const avg = full ? (byMonth as number[]).reduce((a, b) => a + b, 0) / 12 : 0;
  return {
    iso3,
    months,
    byMonth,
    best: full ? ranked.slice(0, 3).map((r) => r.m) : [],
    quiet: full ? ranked.slice(-3).reverse().map((r) => r.m) : [],
    peakLift: full && avg > 0 ? ranked[0]!.v / avg - 1 : null,
    latest: months.at(-1)?.period ?? null,
    sourceUrl,
  };
}

export class SeasonService {
  private cache: Cache;
  private running = new Map<string, Promise<void>>();
  private lastError = new Map<string, string>();
  /** When a load last had failures. Asking again straight away would only hammer a service that is down. */
  private failedAt = new Map<string, number>();
  private failedMonths = new Map<string, number>();

  constructor(private db: DB, private now: () => Date = () => new Date()) {
    this.cache = new Cache(db);
  }

  private key(hs: string, period: string) {
    return `comtrade-m:${hs}:${period}`;
  }

  ensure(p: Product): void {
    if (this.running.has(p.id)) return;
    if (Date.now() - (this.failedAt.get(p.id) ?? 0) < RETRY_AFTER_MS) return;
    const todo = periods(this.now()).filter((pd) => !this.cache.get(this.key(p.hs, pd))?.fresh);
    if (!todo.length) return;
    const reporters = MARKETS.map((m) => m.comtrade);
    const recent = new Set(periods(this.now(), 18));
    const job = (async () => {
      let failed = false;
      this.lastError.delete(p.id);
      this.failedMonths.delete(p.id);
      let worked = 0;
      let failures = 0;
      // Three months are asked at once (see monthQueue), newest first
      await Promise.all(todo.map(async (pd) => {
        try {
          // Three failures before any answer means UN Comtrade is down: skip the rest of this round
          const figs = await fetchMonth(reporters, p.hs, pd, () => failures >= 3 && !worked);
          if (!figs) return;
          worked++;
          const any = Object.keys(figs).length > 0;
          // Recent months fill in as countries report; older ones rarely change
          this.cache.set(this.key(p.hs, pd), figs, recent.has(pd) ? (any ? 7 : 2) * DAY : 60 * DAY);
          recordStatus(this.db, 'comtrade', true, `Last call worked (monthly, ${pd})`);
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          this.lastError.set(p.id, msg);
          recordStatus(this.db, 'comtrade', false, msg);
          failed = true;
          failures++;
          this.failedMonths.set(p.id, failures);
        }
      }));
      if (failed) this.failedAt.set(p.id, Date.now());
      else this.failedAt.delete(p.id);
    })().finally(() => this.running.delete(p.id));
    this.running.set(p.id, job);
  }

  async settle(p: Product): Promise<void> {
    await this.running.get(p.id);
  }

  list(p: Product): { seasons: Season[]; loading: boolean; done: number; total: number; error: string; failedMonths: number } {
    this.ensure(p);
    const all = periods(this.now());
    const got = all.map((pd) => [pd, this.cache.get<Record<number, MonthFigure>>(this.key(p.hs, pd))?.value] as const);
    const seasons = MARKETS.map((m) => {
      const figs = got.flatMap(([pd, v]) => (v && v[m.comtrade] ? [[pd, v[m.comtrade]!] as [string, MonthFigure]] : []));
      const latest = figs.map((f) => f[0]).sort().at(-1) ?? all[0]!;
      return buildSeason(m.iso3, figs, comtradeMonthUrl([m.comtrade], p.hs, latest, ''));
    });
    const missed = this.failedMonths.get(p.id) ?? 0;
    const err = this.lastError.get(p.id) ?? '';
    return { seasons, loading: this.running.has(p.id), done: got.filter(([, v]) => v !== undefined).length, total: all.length, error: err, failedMonths: err ? missed : 0 };
  }
}
