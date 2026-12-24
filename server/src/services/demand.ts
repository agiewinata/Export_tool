import type { DB } from '../db.js';
import { Cache, DAY } from '../lib/cache.js';
import { fetchImports, summarize, comtradeUrl, PARTNER_NAMES, type YearSummary } from '../sources/comtrade.js';
import { forecastNextYear, type Forecast } from '../lib/forecast.js';
import { MARKETS, type Market } from '../data/countries.js';
import type { Product } from '../data/products.js';
import { recordStatus } from '../lib/status.js';

export interface MarketDemand {
  iso3: string;
  name: string;
  state: 'ready' | 'loading' | 'nodata' | 'error';
  message?: string;
  latest?: YearSummary & { topPartnerNames: Array<{ name: string; share: number }> };
  growth?: number | null;
  series?: Array<{ year: number; valueUsd: number; pricePerKg: number | null }>;
  forecast?: Forecast | null;
  sourceUrl?: string;
  fetchedAt?: number;
}

const YEARS_BACK = 5;

export class DemandService {
  private cache: Cache;
  private running = new Map<string, Promise<void>>();
  private errors = new Map<string, string>();

  constructor(private db: DB, private now: () => Date = () => new Date()) {
    this.cache = new Cache(db);
  }

  private yearKey(m: Market, hs: string, year: number) {
    return `comtrade:${m.comtrade}:${hs}:${year}`;
  }

  /** One year, cached. Years with data are kept 14 days, empty years 3 days. */
  private async year(m: Market, hs: string, year: number): Promise<YearSummary | null> {
    const key = this.yearKey(m, hs, year);
    const hit = this.cache.get<YearSummary | null>(key);
    if (hit?.fresh) return hit.value;
    try {
      const records = await fetchImports(m.comtrade, hs, year);
      const s = summarize(records, year);
      this.cache.set(key, s, s ? 14 * DAY : 3 * DAY);
      recordStatus(this.db, 'comtrade', true, `Last call worked (${m.name}, ${year})`);
      return s;
    } catch (err) {
      recordStatus(this.db, 'comtrade', false, err instanceof Error ? err.message : String(err));
      if (hit) return hit.value;
      throw err;
    }
  }

  private resultKey(m: Market, hs: string) {
    return `demand:${m.iso3}:${hs}`;
  }

  private async build(m: Market, p: Product): Promise<void> {
    const thisYear = this.now().getUTCFullYear();
    let latest: YearSummary | null = null;
    // Find the newest year this country has reported
    for (let y = thisYear - 1; y >= thisYear - 4 && !latest; y--) latest = await this.year(m, p.hs, y);
    if (!latest) {
      this.cache.set(this.resultKey(m, p.hs), { state: 'nodata' }, 3 * DAY);
      return;
    }
    const series: YearSummary[] = [latest];
    for (let y = latest.year - 1; y > latest.year - YEARS_BACK; y--) {
      const s = await this.year(m, p.hs, y);
      if (s) series.unshift(s);
    }
    const prev = series.find((s) => s.year === latest!.year - 1);
    const result: MarketDemand = {
      iso3: m.iso3,
      name: m.name,
      state: 'ready',
      latest: {
        ...latest,
        topPartnerNames: latest.topPartners.map((t) => ({ name: PARTNER_NAMES[t.code] ?? `Code ${t.code}`, share: t.share })),
      },
      growth: prev ? latest.valueUsd / prev.valueUsd - 1 : null,
      series: series.map((s) => ({ year: s.year, valueUsd: s.valueUsd, pricePerKg: s.pricePerKg })),
      forecast: forecastNextYear(series.map((s) => ({ year: s.year, value: s.valueUsd }))),
      sourceUrl: comtradeUrl(m.comtrade, p.hs, latest.year, ''),
      fetchedAt: Date.now(),
    };
    this.cache.set(this.resultKey(m, p.hs), result, 7 * DAY);
  }

  /** Starts loading every market that is not cached yet, one after another. */
  ensure(p: Product): void {
    if (this.running.has(p.id)) return;
    const todo = MARKETS.filter((m) => !this.cache.get(this.resultKey(m, p.hs))?.fresh);
    if (!todo.length) return;
    const job = (async () => {
      for (const m of todo) {
        try {
          await this.build(m, p);
          this.errors.delete(`${m.iso3}:${p.hs}`);
        } catch (err) {
          this.errors.set(`${m.iso3}:${p.hs}`, err instanceof Error ? err.message : String(err));
        }
      }
    })().finally(() => this.running.delete(p.id));
    this.running.set(p.id, job);
  }

  /** Waits for the current load to finish (used by tests and the source check) */
  async settle(p: Product): Promise<void> {
    await this.running.get(p.id);
  }

  list(p: Product): { markets: MarketDemand[]; loading: boolean } {
    this.ensure(p);
    const loading = this.running.has(p.id);
    const markets = MARKETS.map((m): MarketDemand => {
      const hit = this.cache.get<MarketDemand | { state: 'nodata' }>(this.resultKey(m, p.hs));
      if (hit?.value && hit.value.state === 'ready') return { ...(hit.value as MarketDemand), iso3: m.iso3, name: m.name };
      if (hit?.value?.state === 'nodata') return { iso3: m.iso3, name: m.name, state: 'nodata', message: 'UN Comtrade has no recent figures for this country and product.' };
      const err = this.errors.get(`${m.iso3}:${p.hs}`);
      if (err && !loading) return { iso3: m.iso3, name: m.name, state: 'error', message: err };
      return { iso3: m.iso3, name: m.name, state: 'loading' };
    });
    return { markets, loading };
  }
}
