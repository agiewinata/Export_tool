// OpenStreetMap, through the Overpass API: businesses that roast, trade or
// sell the product, with the contact details they publish (phone, email,
// website). Free, no key. Business listings only.
// Docs: https://wiki.openstreetmap.org/wiki/Overpass_API

import { fetchJson, SourceError } from '../lib/http.js';

// The main OpenStreetMap search server, then public copies of it run by others, tried in turn when one is busy
export const OVERPASS_ENDPOINTS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];

export interface OsmElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

export interface Business {
  id: string;
  name: string;
  kind: string;
  city: string;
  address: string;
  phone: string;
  email: string;
  website: string;
  lat: number | null;
  lon: number | null;
  osmUrl: string;
  hasContact: boolean;
}

const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/"/g, '\\"');

export function buildQuery(iso2: string, filters: Array<Array<[string, string]>>, limit = 400): string {
  const parts = filters
    .map((f) => `  nwr${f.map(([k, v]) => `["${esc(k)}"~"${esc(v)}",i]`).join('')}["name"](area.a);`)
    .join('\n');
  return `[out:json][timeout:90];\narea["ISO3166-1"="${esc(iso2)}"][admin_level=2]->.a;\n(\n${parts}\n);\nout center tags ${limit};`;
}

const KIND: Array<[string, string, string]> = [
  ['craft', 'coffee_roaster', 'Coffee roaster'],
  ['shop', 'coffee_roasting', 'Coffee roaster'],
  ['shop', 'coffee', 'Coffee bean seller'],
  ['shop', 'spices', 'Spice seller'],
  ['shop', 'chocolate', 'Chocolate maker or seller'],
  ['craft', 'confectionery', 'Confectionery maker'],
  ['craft', 'bakery', 'Bakery'],
  ['shop', 'dried_fruit', 'Dried fruit seller'],
  ['shop', 'rice', 'Rice seller'],
];

function kindOf(tags: Record<string, string>): string {
  for (const [k, v, label] of KIND) if (tags[k] === v) return label;
  if (tags.shop === 'wholesale') return tags.wholesale ? `Wholesaler (${tags.wholesale.replace(/_/g, ' ').replace(/;/g, ', ')})` : 'Wholesaler';
  return 'Business';
}

const clean = (s: string | undefined) => (s ?? '').trim();

export function toBusiness(el: OsmElement): Business | null {
  const t = el.tags ?? {};
  const name = clean(t.name || t['name:en']);
  if (!name) return null;
  const lat = el.lat ?? el.center?.lat ?? null;
  const lon = el.lon ?? el.center?.lon ?? null;
  const street = [clean(t['addr:housenumber']), clean(t['addr:street'])].filter(Boolean).join(' ');
  const city = clean(t['addr:city'] || t['addr:suburb'] || t['addr:district'] || t['addr:province'] || t['addr:state']);
  const address = [street, city, clean(t['addr:postcode'])].filter(Boolean).join(', ');
  const phone = clean(t.phone || t['contact:phone'] || t['contact:mobile']).split(';')[0]!.trim();
  const email = clean(t.email || t['contact:email']).split(';')[0]!.trim();
  let website = clean(t.website || t['contact:website'] || t.url).split(';')[0]!.trim();
  if (website && !/^https?:\/\//i.test(website)) website = `https://${website}`;
  if (website && !/^https?:\/\/[^\s]+\.[^\s]+/i.test(website)) website = '';
  return {
    id: `${el.type}/${el.id}`,
    name,
    kind: kindOf(t),
    city,
    address,
    phone,
    email,
    website,
    lat,
    lon,
    osmUrl: `https://www.openstreetmap.org/${el.type}/${el.id}`,
    hasContact: Boolean(phone || email || website),
  };
}

export function parseOverpass(json: { elements?: OsmElement[] } | null): Business[] {
  const seen = new Set<string>();
  const out: Business[] = [];
  for (const el of json?.elements ?? []) {
    const b = toBusiness(el);
    if (!b) continue;
    const dedupe = `${b.name.toLowerCase()}|${b.city.toLowerCase()}`;
    if (seen.has(dedupe)) continue;
    seen.add(dedupe);
    out.push(b);
  }
  // Businesses that publish a way to contact them come first
  return out.sort((a, b) => Number(b.hasContact) - Number(a.hasContact) || a.name.localeCompare(b.name));
}

export async function fetchBusinesses(iso2: string, filters: Array<Array<[string, string]>>): Promise<Business[]> {
  const body = 'data=' + encodeURIComponent(buildQuery(iso2, filters));
  let lastErr: unknown;
  for (const endpoint of OVERPASS_ENDPOINTS) {
    try {
      const { status, json } = await fetchJson<{ elements?: OsmElement[]; remark?: string }>(endpoint, {
        source: 'OpenStreetMap',
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body,
        // Big countries take up to about a minute. A busy server gets one more try, then the next server is asked
        timeoutMs: 90_000,
        retries: 1,
        retryWaitMs: 8000,
      });
      if (status === 200 && json?.elements) return parseOverpass(json);
      lastErr = new SourceError('OpenStreetMap', `Overpass answered ${status}${json?.remark ? ': ' + json.remark : ''}`, status);
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr instanceof Error ? lastErr : new SourceError('OpenStreetMap', 'Overpass could not be reached');
}
