// World benchmark prices from the IMF's Primary Commodity Prices, through FRED
// (Federal Reserve Bank of St. Louis). Monthly, free.
// Without a key: https://fred.stlouisfed.org/graph/fredgraph.csv?id=SERIES
// With a free FRED key: https://api.stlouisfed.org/fred/series/observations?series_id=SERIES&api_key=KEY&file_type=json

import { config } from '../config.js';
import { fetchJson, fetchText, SourceError } from '../lib/http.js';
import { parseCsv } from './sanctions.js';

export interface PriceSeries {
  id: string;
  label: string;
  unit: 'cents_per_lb' | 'usd_per_tonne';
  products: string[];
  note: string;
}

/** Checked on fred.stlouisfed.org: titles, units and monthly frequency */
export const SERIES: PriceSeries[] = [
  { id: 'PCOFFOTMUSDM', label: 'Arabica coffee (other mild)', unit: 'cents_per_lb', products: ['coffee'], note: 'Washed arabica from Central and South America, the benchmark for most specialty and Indonesian arabica.' },
  { id: 'PCOFFROBUSDM', label: 'Robusta coffee', unit: 'cents_per_lb', products: ['coffee'], note: 'The benchmark for robusta, most of what Indonesia grows.' },
  { id: 'PCOCOUSDM', label: 'Cocoa beans', unit: 'usd_per_tonne', products: ['cocoa'], note: 'International Cocoa Organization daily price, monthly average.' },
  { id: 'PRICENPQUSDM', label: 'Rice, Thai 5% broken', unit: 'usd_per_tonne', products: ['rice'], note: 'Thai white rice, the most quoted export rice price in Asia.' },
];

export interface Point { date: string; value: number }

/** USD per kg, so prices compare with your own offer */
export function perKg(value: number, unit: PriceSeries['unit']): number {
  return unit === 'cents_per_lb' ? (value / 100) * 2.20462262 : value / 1000;
}

/** First column date, second column value; FRED writes a missing month as "." */
export function parseFredCsv(text: string): Point[] {
  const rows = parseCsv(text);
  const out: Point[] = [];
  for (const r of rows) {
    const date = (r[0] ?? '').trim();
    const v = Number((r[1] ?? '').trim());
    if (/^\d{4}-\d{2}-\d{2}$/.test(date) && (r[1] ?? '').trim() !== '.' && Number.isFinite(v)) out.push({ date, value: v });
  }
  if (!out.length) throw new SourceError('FRED', 'FRED sent no prices');
  return out;
}

export function parseFredJson(json: unknown): Point[] {
  const j = json as { observations?: Array<{ date?: string; value?: string }> } | null;
  if (!j || !Array.isArray(j.observations)) throw new SourceError('FRED', 'Unexpected answer from FRED');
  const out = j.observations
    .filter((o) => o.date && o.value !== undefined && o.value !== '.' && Number.isFinite(Number(o.value)))
    .map((o) => ({ date: o.date!, value: Number(o.value) }));
  if (!out.length) throw new SourceError('FRED', 'FRED sent no prices');
  return out;
}

export function fredUrl(id: string, key = config.fredKey): string {
  return key
    ? `https://api.stlouisfed.org/fred/series/observations?series_id=${id}&api_key=${key}&file_type=json&observation_start=2015-01-01`
    : `https://fred.stlouisfed.org/graph/fredgraph.csv?id=${id}`;
}

export async function fetchSeries(id: string): Promise<Point[]> {
  if (config.fredKey) {
    const { status, json } = await fetchJson(fredUrl(id), { source: 'FRED' });
    if (status !== 200) throw new SourceError('FRED', `FRED answered ${status}`, status);
    return parseFredJson(json);
  }
  const { status, text } = await fetchText(fredUrl(id), { source: 'FRED', headers: { Accept: 'text/csv, */*' } });
  if (status !== 200) throw new SourceError('FRED', `FRED answered ${status}`, status);
  return parseFredCsv(text);
}

export interface PriceSummary {
  id: string;
  label: string;
  note: string;
  unitLabel: string;
  latest: Point;
  latestPerKg: number;
  change1m: number | null;
  change12m: number | null;
  history: Array<Point & { perKg: number }>;
  sourceUrl: string;
}

export function summarizeSeries(s: PriceSeries, points: Point[]): PriceSummary {
  const pts = [...points].sort((a, b) => a.date.localeCompare(b.date));
  const latest = pts[pts.length - 1]!;
  const back = (months: number) => {
    const d = new Date(latest.date + 'T00:00:00Z');
    d.setUTCMonth(d.getUTCMonth() - months);
    const want = d.toISOString().slice(0, 10);
    return pts.find((p) => p.date === want) ?? null;
  };
  const ch = (p: Point | null) => (p && p.value ? latest.value / p.value - 1 : null);
  return {
    id: s.id,
    label: s.label,
    note: s.note,
    unitLabel: s.unit === 'cents_per_lb' ? 'US cents per pound' : 'US dollars per tonne',
    latest,
    latestPerKg: perKg(latest.value, s.unit),
    change1m: ch(back(1)),
    change12m: ch(back(12)),
    history: pts.slice(-36).map((p) => ({ ...p, perKg: perKg(p.value, s.unit) })),
    sourceUrl: `https://fred.stlouisfed.org/series/${s.id}`,
  };
}
