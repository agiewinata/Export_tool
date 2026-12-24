import type { DB } from '../db.js';
import { Cache, DAY } from '../lib/cache.js';
import { recordStatus } from '../lib/status.js';
import { fetchSeries, SERIES, summarizeSeries, type Point, type PriceSummary } from '../sources/prices.js';

export interface PriceResult {
  series: Array<PriceSummary & { fetchedAt: number; fresh: boolean }>;
  errors: Array<{ id: string; label: string; message: string }>;
}

export class PriceService {
  private cache: Cache;
  constructor(private db: DB) {
    this.cache = new Cache(db);
  }

  /** Every series for a product, or all of them */
  async forProduct(product?: string): Promise<PriceResult> {
    const list = SERIES.filter((s) => !product || s.products.includes(product));
    const out: PriceResult = { series: [], errors: [] };
    for (const s of list) {
      try {
        const hit = await this.cache.remember<Point[]>(`fred:${s.id}`, DAY, () => fetchSeries(s.id));
        out.series.push({ ...summarizeSeries(s, hit.value), fetchedAt: hit.fetchedAt, fresh: hit.fresh });
        recordStatus(this.db, 'fred', true, 'Last call worked');
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        recordStatus(this.db, 'fred', false, message);
        out.errors.push({ id: s.id, label: s.label, message });
      }
    }
    return out;
  }
}
