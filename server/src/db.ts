import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export type DB = DatabaseSync;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS cache (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  fetched_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS source_status (
  source TEXT PRIMARY KEY,
  ok INTEGER NOT NULL,
  message TEXT NOT NULL,
  checked_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS shipments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  reference TEXT NOT NULL,
  product TEXT NOT NULL,
  weight_kg REAL NOT NULL,
  containers TEXT NOT NULL DEFAULT '',
  buyer TEXT NOT NULL,
  buyer_country TEXT NOT NULL,
  from_port TEXT NOT NULL,
  to_port TEXT NOT NULL,
  value_usd REAL NOT NULL DEFAULT 0,
  incoterm TEXT NOT NULL DEFAULT 'FOB',
  tracking_type TEXT NOT NULL DEFAULT '',
  tracking_number TEXT NOT NULL DEFAULT '',
  carrier_scac TEXT NOT NULL DEFAULT '',
  departure_date TEXT NOT NULL DEFAULT '',
  eta_date TEXT NOT NULL DEFAULT '',
  step INTEGER NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '',
  t49_request_id TEXT NOT NULL DEFAULT '',
  t49_shipment_id TEXT NOT NULL DEFAULT '',
  live TEXT NOT NULL DEFAULT '{}',
  live_checked_at INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS deals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  buyer TEXT NOT NULL,
  buyer_country TEXT NOT NULL DEFAULT '',
  contact TEXT NOT NULL DEFAULT '',
  product TEXT NOT NULL,
  tonnes REAL NOT NULL DEFAULT 0,
  price_usd_kg REAL NOT NULL DEFAULT 0,
  stage INTEGER NOT NULL DEFAULT 0,
  next_step TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS checklist (
  key TEXT PRIMARY KEY,
  done INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  shipment_id INTEGER REFERENCES shipments(id) ON DELETE CASCADE,
  buyer TEXT NOT NULL DEFAULT '',
  label TEXT NOT NULL DEFAULT '',
  method TEXT NOT NULL DEFAULT '',
  amount_usd REAL NOT NULL,
  due_date TEXT NOT NULL DEFAULT '',
  paid_on TEXT NOT NULL DEFAULT '',
  paid_idr REAL NOT NULL DEFAULT 0,
  note TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS suppliers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  location TEXT NOT NULL DEFAULT '',
  product TEXT NOT NULL,
  grade TEXT NOT NULL DEFAULT '',
  stock_kg REAL NOT NULL DEFAULT 0,
  price_idr_kg REAL NOT NULL DEFAULT 0,
  contact TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS alerts (
  key TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  level TEXT NOT NULL,
  title TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  msg TEXT NOT NULL DEFAULT '',
  link TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  read_at INTEGER NOT NULL DEFAULT 0,
  sent TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS trust_checks (
  key TEXT PRIMARY KEY,
  result TEXT NOT NULL,
  checked_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  hs TEXT NOT NULL,
  hs_label TEXT NOT NULL,
  is_plant INTEGER NOT NULL DEFAULT 0,
  keywords TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`;

export function openDb(path: string): DB {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA);
  // Columns added after the first release
  const has = (table: string, col: string) => (db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).some((c) => c.name === col);
  if (!has('alerts', 'msg')) db.exec("ALTER TABLE alerts ADD COLUMN msg TEXT NOT NULL DEFAULT ''");
  return db;
}
