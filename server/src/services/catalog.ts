// Products the user adds themselves. Each one needs a real HS code, checked against the HS 2022
// list from UN Comtrade, because every live source looks products up by that code.

import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import type { DB } from '../db.js';
import { Cache, DAY } from '../lib/cache.js';
import { fetchHsList, searchHs, ID_WORDS, type HsEntry, type HsMatch } from '../sources/hs.js';
import { PRODUCTS, setCustomProducts, type Product } from '../data/products.js';

/** The most products a person can add */
export const MAX_CUSTOM = 50;

// At least one letter, so a bare number like 9999 doesn't become a buyer search
const word = /^(?=.*\p{L})[\p{L}\p{N}]{3,24}$/u;

/** Words for finding buyers: letters and digits only, because they go into searches of other services */
export function cleanKeywords(list: string[]): string[] {
  const out: string[] = [];
  for (const raw of list) {
    for (const w of raw.toLowerCase().normalize('NFKC').split(/[^\p{L}\p{N}]+/u)) {
      if (!word.test(w) || out.includes(w)) continue;
      out.push(w);
      const en = ID_WORDS[w];
      if (en && !out.includes(en)) out.push(en);
    }
  }
  return out.slice(0, 4);
}

export const ProductInput = z.object({
  name: z.string().trim().min(2).max(80).regex(/^[\p{L}\p{N} ,.'()&/+-]+$/u, 'Use letters, numbers and simple punctuation only.'),
  hs: z.string().trim().regex(/^\d{6}$/, 'An HS code is 6 digits.'),
  isPlant: z.boolean().default(false),
  keywords: z.array(z.string().max(40)).max(6).default([]),
  notes: z.string().trim().max(1000).default(''),
});
export type ProductInputT = z.infer<typeof ProductInput>;

/**
 * Singapore activity codes (SSIC 2020) whose wholesalers trade goods in an HS heading or chapter.
 * A rough guide only: the traders list shows each company's own registered activity.
 */
const SSIC_BY_HS: Array<[string, string[]]> = [
  ['0901', ['46223']], ['0902', ['46223']], ['18', ['46223']], ['0904', ['46222']], ['0905', ['46222']], ['0906', ['46222']],
  ['0907', ['46222']], ['0908', ['46222']], ['0909', ['46222']], ['0910', ['46222']], ['080111', ['46224']], ['080112', ['46224']],
  ['080119', ['46224']], ['4001', ['46221']], ['1511', ['46225']], ['03', ['46302']], ['07', ['46301']], ['08', ['46301', '46309']],
  ['10', ['46303']], ['11', ['46303']], ['17', ['46303']], ['19', ['46309']], ['20', ['46309']], ['21', ['46309']],
];
export function ssicFor(hs: string): string[] {
  return SSIC_BY_HS.filter(([p]) => hs.startsWith(p)).sort((a, b) => b[0].length - a[0].length)[0]?.[1] ?? [];
}

interface Row { id: string; name: string; hs: string; hs_label: string; is_plant: number; keywords: string; notes: string; created_at: number; updated_at: number }

function toProduct(r: Row): Product {
  // Cleaned again on the way out, in case a row was ever changed outside Muara
  const keywords = r.keywords ? cleanKeywords(r.keywords.split(',')) : [];
  const re = keywords.join('|');
  return {
    id: r.id,
    name: r.name,
    hs: r.hs,
    hsLabel: r.hs_label,
    isPlant: r.is_plant === 1,
    custom: true,
    keywords,
    notes: r.notes,
    ssic: ssicFor(r.hs),
    // Businesses on OpenStreetMap tagged with one of the product's words
    buyerTags: re ? [[['shop', '^wholesale$'], ['wholesale', re]], [['shop', re]], [['craft', re]]] : [],
  };
}

export class CatalogService {
  private cache: Cache;
  private list: HsEntry[] | null = null;
  private loading: Promise<HsEntry[]> | null = null;
  private failedAt = 0;
  fetcher = fetchHsList;

  constructor(private db: DB) {
    this.cache = new Cache(db);
    this.reload();
  }

  /** Puts the saved products where the rest of Muara looks products up */
  reload(): Product[] {
    const rows = this.db.prepare('SELECT * FROM products ORDER BY created_at').all() as unknown as Row[];
    const list = rows.map(toProduct);
    setCustomProducts(list);
    return list;
  }

  /** The HS list, downloaded once and kept for 30 days. Only one download runs at a time. */
  async hsList(): Promise<HsEntry[]> {
    if (this.list) return this.list;
    const hit = this.cache.get<HsEntry[]>('hs:h6');
    if (hit?.fresh) return (this.list = hit.value);
    if (Date.now() - this.failedAt < 10 * 60_000) {
      if (hit) return (this.list = hit.value);
      throw new Error('The HS code list could not be downloaded a few minutes ago. Try again in 10 minutes.');
    }
    this.loading ??= this.fetcher()
      .then((l) => { this.cache.set('hs:h6', l, 30 * DAY); this.list = l; return l; })
      .catch((err) => { this.failedAt = Date.now(); if (hit) return (this.list = hit.value); throw err; })
      .finally(() => { this.loading = null; });
    return this.loading;
  }

  // Recent searches, so typing back and forth or many people looking up "kopi" costs nothing
  private recent = new Map<string, HsMatch[]>();

  async search(q: string): Promise<HsMatch[]> {
    const list = await this.hsList();
    const key = q.trim().toLowerCase().replace(/\s+/g, ' ');
    const hit = this.recent.get(key);
    if (hit && this.recentFor === list) { this.recent.delete(key); this.recent.set(key, hit); return hit; }
    if (this.recentFor !== list) { this.recent.clear(); this.recentFor = list; }
    const found = searchHs(list, key, 12);
    this.recent.set(key, found);
    if (this.recent.size > 300) this.recent.delete(this.recent.keys().next().value!);
    return found;
  }
  private recentFor: HsEntry[] | null = null;

  async describe(hs: string): Promise<HsMatch | null> {
    const list = await this.hsList();
    return searchHs(list, hs, 1).find((m) => m.code === hs) ?? null;
  }

  /** Every product, built-in first, with how many deals, suppliers and shipments use it */
  overview() {
    const count = (table: string) => Object.fromEntries((this.db.prepare(`SELECT product, COUNT(*) AS n FROM ${table} GROUP BY product`).all() as Array<{ product: string; n: number }>).map((r) => [r.product, r.n]));
    const deals = count('deals');
    const suppliers = count('suppliers');
    const shipments = count('shipments');
    return [...PRODUCTS, ...this.reload()].map((p) => ({
      id: p.id, name: p.name, hs: p.hs, hsLabel: p.hsLabel, isPlant: p.isPlant, custom: Boolean(p.custom), keywords: p.keywords ?? [], notes: p.notes ?? '',
      deals: deals[p.id] ?? 0, suppliers: suppliers[p.id] ?? 0, shipments: shipments[p.id] ?? 0,
    }));
  }

  async create(input: ProductInputT): Promise<Product> {
    const n = (this.db.prepare('SELECT COUNT(*) AS n FROM products').get() as { n: number }).n;
    if (n >= MAX_CUSTOM) throw new CatalogError(409, `Muara keeps at most ${MAX_CUSTOM} products of your own. Delete one first.`);
    const hit = await this.describe(input.hs);
    if (!hit) throw new CatalogError(400, 'That HS code is not in the HS 2022 list. Search for your product to find its code.');
    const id = `p-${randomBytes(5).toString('hex')}`;
    const now = Date.now();
    const keywords = cleanKeywords(input.keywords.length ? input.keywords : [input.name]);
    this.db.prepare('INSERT INTO products (id, name, hs, hs_label, is_plant, keywords, notes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, input.name, input.hs, hit.text, input.isPlant ? 1 : 0, keywords.join(','), input.notes, now, now);
    return this.reload().find((p) => p.id === id)!;
  }

  async update(id: string, change: Partial<ProductInputT>): Promise<Product> {
    const row = this.db.prepare('SELECT * FROM products WHERE id = ?').get(id) as unknown as Row | undefined;
    if (!row) throw new CatalogError(404, 'Only products you added can be changed.');
    let label = row.hs_label;
    if (change.hs && change.hs !== row.hs) {
      const hit = await this.describe(change.hs);
      if (!hit) throw new CatalogError(400, 'That HS code is not in the HS 2022 list. Search for your product to find its code.');
      label = hit.text;
    }
    const keywords = change.keywords ? cleanKeywords(change.keywords) : row.keywords.split(',').filter(Boolean);
    this.db.prepare('UPDATE products SET name = ?, hs = ?, hs_label = ?, is_plant = ?, keywords = ?, notes = ?, updated_at = ? WHERE id = ?')
      .run(change.name ?? row.name, change.hs ?? row.hs, label, change.isPlant === undefined ? row.is_plant : change.isPlant ? 1 : 0, keywords.join(','), change.notes ?? row.notes, Date.now(), id);
    return this.reload().find((p) => p.id === id)!;
  }

  remove(id: string): void {
    const row = this.db.prepare('SELECT id FROM products WHERE id = ?').get(id);
    if (!row) throw new CatalogError(404, 'Only products you added can be deleted.');
    const used = ['deals', 'suppliers', 'shipments'].reduce((a, t) => a + (this.db.prepare(`SELECT COUNT(*) AS n FROM ${t} WHERE product = ?`).get(id) as { n: number }).n, 0);
    if (used) throw new CatalogError(409, `This product is used by ${used} deals, suppliers or shipments. Move or delete those first.`);
    this.db.prepare('DELETE FROM products WHERE id = ?').run(id);
    this.reload();
  }
}

export class CatalogError extends Error {
  constructor(public statusCode: number, message: string) {
    super(message);
  }
}
