import type { DB } from '../db.js';

export interface Cached<T> {
  value: T;
  fetchedAt: number;
  fresh: boolean;
}

export class Cache {
  constructor(private db: DB) {}

  get<T>(key: string): Cached<T> | null {
    const row = this.db.prepare('SELECT value, fetched_at, expires_at FROM cache WHERE key = ?').get(key) as
      | { value: string; fetched_at: number; expires_at: number }
      | undefined;
    if (!row) return null;
    return { value: JSON.parse(row.value) as T, fetchedAt: row.fetched_at, fresh: row.expires_at > Date.now() };
  }

  set<T>(key: string, value: T, ttlMs: number): void {
    const now = Date.now();
    this.db
      .prepare('INSERT INTO cache (key, value, fetched_at, expires_at) VALUES (?, ?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, fetched_at = excluded.fetched_at, expires_at = excluded.expires_at')
      .run(key, JSON.stringify(value), now, now + ttlMs);
  }

  /**
   * Return a fresh cached value, or fetch a new one. If the fetch fails and an
   * old value exists, the old value is returned (marked not fresh) so the app
   * keeps working on the last good data.
   */
  async remember<T>(key: string, ttlMs: number, fetcher: () => Promise<T>): Promise<Cached<T>> {
    const hit = this.get<T>(key);
    if (hit?.fresh) return hit;
    try {
      const value = await fetcher();
      this.set(key, value, ttlMs);
      return { value, fetchedAt: Date.now(), fresh: true };
    } catch (err) {
      if (hit) return { ...hit, fresh: false };
      throw err;
    }
  }
}

export const HOUR = 3_600_000;
export const DAY = 24 * HOUR;
