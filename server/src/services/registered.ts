// Companies registered in Singapore whose main business is trading a product, from the ACRA register.
// Reading the whole register takes 27 calls, so it runs in the background and is kept for 14 days.

import type { DB } from '../db.js';
import { Cache, DAY } from '../lib/cache.js';
import { fetchRegisteredTraders, type RegisteredTrader } from '../sources/acra.js';
import type { Product } from '../data/products.js';
import { recordStatus } from '../lib/status.js';
import { RETRY_AFTER_MS } from './seasons.js';

export interface RegisteredList {
  traders: RegisteredTrader[];
  codes: string[];
  partsRead: number;
  partsFailed: number;
}

export class RegisteredService {
  private cache: Cache;
  private running = new Map<string, Promise<void>>();
  private lastError = new Map<string, string>();
  /** When the last read failed. Asking again straight away would only hammer a service that is down. */
  private failedAt = new Map<string, number>();

  constructor(private db: DB, private fetcher = fetchRegisteredTraders) {
    this.cache = new Cache(db);
  }

  private key(p: Product) {
    return `acra-ssic:${p.ssic.join(',')}${p.custom ? `|${p.keywords?.[0] ?? ''}` : ''}`;
  }

  ensure(p: Product): void {
    if (this.running.has(p.id) || this.cache.get(this.key(p))?.fresh) return;
    if (Date.now() - (this.failedAt.get(p.id) ?? 0) < RETRY_AFTER_MS) return;
    const job = (async () => {
      try {
        if (!p.ssic.length && !(p.custom && p.keywords?.length)) {
          this.cache.set(this.key(p), { traders: [], codes: [], partsRead: 0, partsFailed: 0 } satisfies RegisteredList, 14 * DAY);
          return;
        }
        const r = await this.fetcher(p.ssic, p.custom ? p.keywords?.[0] ?? '' : '');
        // A partial read is kept for a day only, so the missing parts are asked again soon
        this.cache.set(this.key(p), { ...r, codes: p.ssic } satisfies RegisteredList, r.partsFailed ? 1 * DAY : 14 * DAY);
        recordStatus(this.db, 'acra', true, `Read the register for ${p.name}`);
        this.lastError.delete(p.id);
        this.failedAt.delete(p.id);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        this.lastError.set(p.id, msg);
        this.failedAt.set(p.id, Date.now());
        recordStatus(this.db, 'acra', false, msg);
      }
    })().finally(() => this.running.delete(p.id));
    this.running.set(p.id, job);
  }

  async settle(p: Product): Promise<void> {
    await this.running.get(p.id);
  }

  get(p: Product): { list: RegisteredList | null; fetchedAt: number | null; loading: boolean; error: string } {
    this.ensure(p);
    const hit = this.cache.get<RegisteredList>(this.key(p));
    return { list: hit?.value ?? null, fetchedAt: hit?.fetchedAt ?? null, loading: this.running.has(p.id), error: this.lastError.get(p.id) ?? '' };
  }
}
