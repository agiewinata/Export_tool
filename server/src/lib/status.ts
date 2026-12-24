import type { DB } from '../db.js';

export type SourceId = 'comtrade' | 'wits' | 'overpass' | 'fx' | 'terminal49' | 'ofac' | 'un' | 'acra' | 'rdap' | 'fred' | 'telegram' | 'whatsapp';

export interface SourceStatus {
  source: SourceId;
  ok: boolean;
  message: string;
  checkedAt: number;
}

export function recordStatus(db: DB, source: SourceId, ok: boolean, message: string): void {
  db.prepare(
    'INSERT INTO source_status (source, ok, message, checked_at) VALUES (?, ?, ?, ?) ON CONFLICT(source) DO UPDATE SET ok = excluded.ok, message = excluded.message, checked_at = excluded.checked_at',
  ).run(source, ok ? 1 : 0, message.slice(0, 300), Date.now());
}

export function readStatuses(db: DB): SourceStatus[] {
  const rows = db.prepare('SELECT source, ok, message, checked_at FROM source_status').all() as Array<{
    source: SourceId;
    ok: number;
    message: string;
    checked_at: number;
  }>;
  return rows.map((r) => ({ source: r.source, ok: r.ok === 1, message: r.message, checkedAt: r.checked_at }));
}
