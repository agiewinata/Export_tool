import type { DB } from '../db.js';
import { Cache, DAY } from '../lib/cache.js';
import { fetchImports, fetchImportsMany, fetchExports, summarize, comtradeUrl, PARTNER_NAMES, type YearSummary } from '../sources/comtrade.js';
import { INDONESIA_COMTRADE } from '../data/countries.js';
import { forecastNextYear, type Forecast } from '../lib/forecast.js';
import { MARKETS, type Market } from '../data/countries.js';
import type { Product } from '../data/products.js';
import { recordStatus } from '../lib/status.js';

/** How long to wait before asking again after a load had failures */
const RETRY_AFTER_MS = 10 * 60_000;

export interface MarketDemand {
  iso3: string;
  name: string;
  state: 'ready' | 'loading' | 'nodata' | 'error';
  message?: string;
  latest?: YearSummary & { topPartnerNames: Array<{ name: string; share: number; pricePerKg: number | null; isIndonesia: boolean }> };
  growth?: number | null;
  series?: Array<{ year: number; valueUsd: number; pricePerKg: number | null }>;
  forecast?: Forecast | null;
  sourceUrl?: string;
  fetchedAt?: number;
  /** Second source: what Indonesia's own customs say they sold to this market in the same year */
  mirror?: { year: number; indonesiaReportsUsd: number | null; marketReportsUsd: number; sourceUrl: string } | null;
}

const YEARS_BACK = 5;
/** Countries asked for in one call. About 50 rows each, under the preview's 500-row limit. */
const BATCH = 6;

export class DemandService {
  private cache: Cache;
  private running = new Map<string, Promise<void>>();
  private errors = new Map<string, string>();
  /** When a load last had failures, so polling doesn't start a new round of calls every few seconds */
  private failedAt = new Map<string, number>();

  constructor(private db: DB, private now: () => Date = () => new Date()) {
    this.cache = new Cache(db);
  }

  private yearKey(m: Market, hs: string, year: number) {
    // v2: suppliers carry their weight and price per kg
    return `comtrade2:${m.comtrade}:${hs}:${year}`;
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

  /** Indonesia's reported exports of a product to every market, for one year. Cached like the import figures. */
  private async mirror(hs: string, year: number): Promise<Record<string, number> | null> {
    const key = `comtrade-x:${INDONESIA_COMTRADE}:${hs}:${year}`;
    const hit = this.cache.get<Record<string, number>>(key);
    if (hit?.fresh) return hit.value;
    try {
      const map = await fetchExports(INDONESIA_COMTRADE, hs, year, MARKETS.map((m) => m.comtrade));
      const obj = Object.fromEntries(map);
      this.cache.set(key, obj, 14 * DAY);
      return obj;
    } catch {
      return hit?.value ?? null;
    }
  }

  private resultKey(m: Market, hs: string) {
    return `demand2:${m.iso3}:${hs}`;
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
    const mx = await this.mirror(p.hs, latest.year);
    const result: MarketDemand = {
      iso3: m.iso3,
      name: m.name,
      state: 'ready',
      latest: {
        ...latest,
        topPartnerNames: latest.topPartners.map((t) => ({ name: PARTNER_NAMES[t.code] ?? `Code ${t.code}`, share: t.share, pricePerKg: t.pricePerKg, isIndonesia: t.code === INDONESIA_COMTRADE })),
      },
      growth: prev ? latest.valueUsd / prev.valueUsd - 1 : null,
      series: series.map((s) => ({ year: s.year, valueUsd: s.valueUsd, pricePerKg: s.pricePerKg })),
      forecast: forecastNextYear(series.map((s) => ({ year: s.year, value: s.valueUsd }))),
      sourceUrl: comtradeUrl(m.comtrade, p.hs, latest.year, ''),
      fetchedAt: Date.now(),
      mirror: mx
        ? { year: latest.year, indonesiaReportsUsd: mx[String(m.comtrade)] ?? null, marketReportsUsd: latest.indonesiaValueUsd, sourceUrl: comtradeUrl(INDONESIA_COMTRADE, p.hs, latest.year, '', 'X', [m.comtrade]) }
        : null,
    };
    this.cache.set(this.resultKey(m, p.hs), result, 7 * DAY);
  }

  /**
   * Fetches the years every market will need, several countries per call, and caches each
   * country's year under the same key as a single call would. Afterwards build() finds them
   * all cached. Anything that fails here is simply fetched again, country by country, by build().
   */
  private async prefetch(todo: Market[], hs: string): Promise<void> {
    const thisYear = this.now().getUTCFullYear();
    for (let year = thisYear - 1; year >= thisYear - 1 - YEARS_BACK; year--) {
      const need = todo.filter((m) => !this.cache.get(this.yearKey(m, hs, year))?.fresh);
      for (let i = 0; i < need.length; i += BATCH) {
        const group = need.slice(i, i + BATCH);
        try {
          const many = await fetchImportsMany(group.map((m) => m.comtrade), hs, year);
          if (!many) continue; // cut off at the row limit: build() asks these one by one
          for (const m of group) {
            const rows = many.get(m.comtrade) ?? [];
            const s = summarize(rows, year);
            this.cache.set(this.yearKey(m, hs, year), s, s ? 14 * DAY : 3 * DAY);
          }
          recordStatus(this.db, 'comtrade', true, `Last call worked (${group.map((m) => m.name).join(', ')}, ${year})`);
        } catch (err) {
          recordStatus(this.db, 'comtrade', false, err instanceof Error ? err.message : String(err));
          // The service is failing: leave the rest to build(), which stops after two countries fail
          return;
        }
      }
    }
  }

  /** Starts loading every market that is not cached yet: their years in a few shared calls, then each market. */
  ensure(p: Product): void {
    if (this.running.has(p.id)) return;
    if (Date.now() - (this.failedAt.get(p.id) ?? 0) < RETRY_AFTER_MS) return;
    const todo = MARKETS.filter((m) => !this.cache.get(this.resultKey(m, p.hs))?.fresh);
    if (!todo.length) return;
    const job = (async () => {
      if (todo.length > 1) await this.prefetch(todo, p.hs);
      let failed = false;
      let inARow = 0;
      for (const m of todo) {
        // Two countries failing in a row means UN Comtrade is down or refusing: stop this round
        // and mark the rest, rather than ask for every year of every country
        if (inARow >= 2) {
          this.errors.set(`${m.iso3}:${p.hs}`, this.errors.get(`${todo[0]!.iso3}:${p.hs}`) ?? 'UN Comtrade did not answer.');
          continue;
        }
        try {
          await this.build(m, p);
          this.errors.delete(`${m.iso3}:${p.hs}`);
          inARow = 0;
        } catch (err) {
          this.errors.set(`${m.iso3}:${p.hs}`, err instanceof Error ? err.message : String(err));
          failed = true;
          inARow++;
        }
      }
      if (failed) this.failedAt.set(p.id, Date.now());
      else this.failedAt.delete(p.id);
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
