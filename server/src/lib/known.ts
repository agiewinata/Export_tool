// Values that must be one of Muara's own lists. Checking them on the server keeps made-up
// codes out of the database, where they would end up on maps, papers and messages.
import { z } from 'zod';
import { PRODUCTS } from '../data/products.js';
import { MARKETS } from '../data/countries.js';
import { PORTS } from '../data/ports.js';

const ids = new Set(PRODUCTS.map((p) => p.id));
const markets = new Set(MARKETS.map((m) => m.iso3));
const ports = new Set(PORTS.map((p) => p.code));

export const productId = z.string().trim().refine((v) => ids.has(v), 'Pick one of the products in the list.');
export const marketCode = z.string().trim().toUpperCase().refine((v) => markets.has(v), 'Pick one of the countries in the list.');
export const portCode = z.string().trim().toUpperCase().refine((v) => ports.has(v), 'Pick one of the ports in the list.');

/** The most rows Muara keeps in one table, so a script can't fill the disk */
export const MAX_ROWS = 20_000;

/**
 * Parses a change to a saved record. Zod 4 fills in default values even for fields that were
 * left out, which would wipe them when saving a change, so only the fields actually sent are kept.
 */
export function parseChange<S extends z.ZodObject<z.ZodRawShape>>(schema: S, body: unknown): Partial<z.infer<S>> {
  const v = schema.partial().parse(body ?? {}) as Record<string, unknown>;
  const sent = body && typeof body === 'object' ? new Set(Object.keys(body)) : new Set<string>();
  return Object.fromEntries(Object.entries(v).filter(([k]) => sent.has(k))) as Partial<z.infer<S>>;
}
