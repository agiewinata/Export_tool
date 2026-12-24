// UN Comtrade: official import statistics reported by each country's customs.
// Free public preview needs no key; a free key raises the limits.
// Docs: https://comtradedeveloper.un.org

import { config } from '../config.js';
import { fetchJson, ParallelQueue, Queue, SourceError } from '../lib/http.js';

export interface ComtradeRecord {
  reporterCode: number;
  partnerCode: number;
  partner2Code?: number;
  period: string;
  refYear?: number;
  cmdCode: string;
  flowCode: string;
  customsCode?: string;
  motCode?: number;
  primaryValue: number | null;
  cifvalue?: number | null;
  netWgt: number | null;
  qty?: number | null;
  qtyUnitCode?: number | null;
  isAggregate?: boolean | null;
}

interface ComtradeResponse {
  count?: number;
  data?: ComtradeRecord[];
  error?: string;
}

export interface YearSummary {
  year: number;
  valueUsd: number;
  weightKg: number | null;
  pricePerKg: number | null;
  indonesiaValueUsd: number;
  indonesiaShare: number | null;
  topPartners: Array<{ code: number; valueUsd: number; share: number; weightKg: number | null; pricePerKg: number | null }>;
  /** Indonesia's average price per kg in this market, when the weight was reported */
  indonesiaPricePerKg: number | null;
  indonesiaWeightKg: number | null;
}

// The public preview allows about one call a second. Keep well under that.
export const previewQueue = new Queue(1200);
export const keyQueue = new Queue(250);
/**
 * Monthly questions take 13 to 58 seconds to answer, so two run at once, starting no more than one every 2 seconds.
 * Three at once got about half the months refused on 24 Dec 2026.
 */
export const monthQueue = new ParallelQueue(2000, 2);

export function comtradeUrl(reporter: number | number[], hs: string, year: number, key = config.comtradeKey, flow: 'M' | 'X' = 'M', partners?: number[]): string {
  const q = `reporterCode=${Array.isArray(reporter) ? reporter.join(',') : reporter}&period=${year}&cmdCode=${hs}&flowCode=${flow}${partners?.length ? `&partnerCode=${partners.join(',')}` : ''}`;
  return key
    ? `https://comtradeapi.un.org/data/v1/get/C/A/HS?${q}`
    : `https://comtradeapi.un.org/public/v1/preview/C/A/HS?${q}`;
}

/** All import records (every partner) for one reporter, product and year. Empty array when the year has no data yet. */
export async function fetchImports(reporter: number, hs: string, year: number): Promise<ComtradeRecord[]> {
  return fetchFlow(reporter, hs, year, 'M');
}

/** The most rows the free preview returns in one answer. A full answer means some rows were cut off. */
export const PREVIEW_ROW_LIMIT = 500;

/**
 * Import records for several reporters in one call, grouped by reporter. Saves most of the
 * waiting on the free preview, which allows about one call a second. Returns null when the
 * answer was cut off at the row limit, so the caller can ask country by country instead.
 */
export async function fetchImportsMany(reporters: number[], hs: string, year: number): Promise<Map<number, ComtradeRecord[]> | null> {
  const { rows, count } = await fetchFlowRaw(reporters, hs, year, 'M');
  if (rows.length >= PREVIEW_ROW_LIMIT || (count !== undefined && count > rows.length)) return null;
  const out = new Map<number, ComtradeRecord[]>(reporters.map((r) => [r, []]));
  let placed = 0;
  for (const r of rows) {
    const list = out.get(Number(r.reporterCode));
    if (list) { list.push(r); placed++; }
  }
  // Rows that belong to none of the countries asked for mean the answer is not what Muara expects:
  // ask country by country rather than record "no figures" for everyone
  if (rows.length && !placed) return null;
  return out;
}

/**
 * What a country's own customs say it exported to each partner. Used as a second
 * source next to each market's import figures (a "mirror" check).
 */
export async function fetchExports(reporter: number, hs: string, year: number, partners: number[]): Promise<Map<number, number>> {
  const rows = (await fetchFlow(reporter, hs, year, 'X', partners)).filter(isTotalRow);
  const out = new Map<number, number>();
  for (const r of rows) if (r.partnerCode !== 0 && (r.primaryValue ?? 0) > 0) out.set(r.partnerCode, (out.get(r.partnerCode) ?? 0) + (r.primaryValue ?? 0));
  return out;
}

async function fetchFlow(reporter: number, hs: string, year: number, flow: 'M' | 'X', partners?: number[]): Promise<ComtradeRecord[]> {
  return (await fetchFlowRaw(reporter, hs, year, flow, partners)).rows;
}

async function fetchFlowRaw(reporter: number | number[], hs: string, year: number, flow: 'M' | 'X', partners?: number[]): Promise<{ rows: ComtradeRecord[]; count?: number }> {
  const key = config.comtradeKey;
  const url = comtradeUrl(reporter, hs, year, key, flow, partners);
  const queue = key ? keyQueue : previewQueue;
  const { status, json, text } = await queue.run(() =>
    fetchJson<ComtradeResponse>(url, {
      source: 'UN Comtrade',
      headers: key ? { 'Ocp-Apim-Subscription-Key': key } : {},
      retries: 2,
    }),
  );
  if (status === 401 || status === 403) throw new SourceError('UN Comtrade', 'The Comtrade key was refused. Check COMTRADE_KEY.', status);
  if (status === 429) throw new SourceError('UN Comtrade', 'UN Comtrade is limiting requests right now. Try again in a few minutes.', status);
  // Comtrade answers 400/404 for periods it has no data for
  if (status === 400 || status === 404) return { rows: [] };
  if (status !== 200 || !json) throw new SourceError('UN Comtrade', `UN Comtrade answered ${status}: ${text.slice(0, 120)}`, status);
  if (json.error) throw new SourceError('UN Comtrade', `UN Comtrade error: ${json.error}`);
  const data = json.data ?? [];
  return { rows: data.filter((r) => r.flowCode === flow && String(r.cmdCode) === hs), count: typeof json.count === 'number' ? Math.max(json.count, data.length) : undefined };
}

const isTotalRow = (r: ComtradeRecord) =>
  (r.partner2Code ?? 0) === 0 && (r.motCode ?? 0) === 0 && (r.customsCode ?? 'C00') === 'C00';

/** Turns raw records into the figures Muara shows. Returns null if there is no world total. */
export function summarize(records: ComtradeRecord[], year: number): YearSummary | null {
  const rows = records.filter(isTotalRow);
  const world = rows.find((r) => r.partnerCode === 0);
  const partners = rows.filter((r) => r.partnerCode !== 0);
  const value = world ? (world.primaryValue ?? world.cifvalue ?? null) : null;
  if (value === null || !(value > 0)) return null;

  let weight = world?.netWgt && world.netWgt > 0 ? world.netWgt : null;
  if (!weight && world?.qtyUnitCode === 8 && world.qty && world.qty > 0) weight = world.qty;
  let pricePerKg = weight ? value / weight : null;
  if (!weight) {
    // Some countries leave the world weight empty. Use the partners that report both.
    let v = 0;
    let w = 0;
    for (const p of partners) {
      if (p.netWgt && p.netWgt > 0 && p.primaryValue && p.primaryValue > 0) {
        v += p.primaryValue;
        w += p.netWgt;
      }
    }
    if (w > 0 && v / value > 0.5) {
      pricePerKg = v / w;
      weight = value / pricePerKg;
    }
  }

  const indoRows = partners.filter((p) => p.partnerCode === 360);
  const indo = indoRows.reduce((a, p) => a + (p.primaryValue ?? 0), 0);
  const indoKg = indoRows.reduce((a, p) => a + (p.netWgt && p.netWgt > 0 ? p.netWgt : 0), 0);
  // Price per kg for a supplier only when its weight was reported; tiny lots give odd prices, so they get none
  const perKg = (v: number, kg: number | null | undefined) => (kg && kg >= 1000 && v > 0 && Number.isFinite(v / kg) ? v / kg : null);
  const top = partners
    .filter((p) => (p.primaryValue ?? 0) > 0)
    .sort((a, b) => (b.primaryValue ?? 0) - (a.primaryValue ?? 0))
    .slice(0, 8)
    .map((p) => ({
      code: p.partnerCode,
      valueUsd: p.primaryValue ?? 0,
      share: (p.primaryValue ?? 0) / value,
      weightKg: p.netWgt && p.netWgt > 0 ? Math.round(p.netWgt) : null,
      pricePerKg: perKg(p.primaryValue ?? 0, p.netWgt),
    }));

  return {
    year,
    valueUsd: value,
    weightKg: weight ? Math.round(weight) : null,
    pricePerKg,
    indonesiaValueUsd: indo,
    indonesiaShare: indo / value,
    topPartners: top,
    indonesiaPricePerKg: perKg(indo, indoKg),
    indonesiaWeightKg: indoKg > 0 ? Math.round(indoKg) : null,
  };
}

/** Names for the partner codes that show up most, so the app can say who a market buys from */
export const PARTNER_NAMES: Record<number, string> = {
  4: 'Afghanistan', 32: 'Argentina', 36: 'Australia', 50: 'Bangladesh', 56: 'Belgium', 68: 'Bolivia', 76: 'Brazil', 84: 'Belize',
  104: 'Myanmar', 108: 'Burundi', 116: 'Cambodia', 120: 'Cameroon', 124: 'Canada', 144: 'Sri Lanka', 152: 'Chile', 156: 'China',
  170: 'Colombia', 180: 'DR Congo', 188: 'Costa Rica', 192: 'Cuba', 214: 'Dominican Republic', 218: 'Ecuador', 222: 'El Salvador',
  231: 'Ethiopia', 251: 'France', 276: 'Germany', 288: 'Ghana', 320: 'Guatemala', 332: 'Haiti', 340: 'Honduras', 344: 'Hong Kong',
  348: 'Hungary', 356: 'India', 360: 'Indonesia', 380: 'Italy', 384: "Côte d'Ivoire", 388: 'Jamaica', 392: 'Japan', 404: 'Kenya',
  410: 'South Korea', 418: 'Laos', 458: 'Malaysia', 484: 'Mexico', 490: 'Taiwan', 504: 'Morocco', 508: 'Mozambique', 524: 'Nepal',
  528: 'Netherlands', 554: 'New Zealand', 558: 'Nicaragua', 566: 'Nigeria', 579: 'Norway', 586: 'Pakistan', 591: 'Panama',
  598: 'Papua New Guinea', 600: 'Paraguay', 604: 'Peru', 608: 'Philippines', 616: 'Poland', 620: 'Portugal', 646: 'Rwanda',
  682: 'Saudi Arabia', 699: 'India', 702: 'Singapore', 704: 'Vietnam', 710: 'South Africa', 724: 'Spain', 752: 'Sweden',
  756: 'Switzerland', 757: 'Switzerland', 764: 'Thailand', 784: 'United Arab Emirates', 792: 'Türkiye', 800: 'Uganda',
  818: 'Egypt', 826: 'United Kingdom', 834: 'Tanzania', 840: 'United States', 842: 'United States', 858: 'Uruguay',
  862: 'Venezuela', 887: 'Yemen', 894: 'Zambia',
};

/** Monthly figures: the free preview allows one month per call, but many countries in that call */
export function comtradeMonthUrl(reporters: number[], hs: string, period: string, key = config.comtradeKey, partners: number[] = [0, 360]): string {
  const q = `reporterCode=${reporters.join(',')}&period=${period}&cmdCode=${hs}&flowCode=M&partnerCode=${partners.join(',')}`;
  return key ? `https://comtradeapi.un.org/data/v1/get/C/M/HS?${q}` : `https://comtradeapi.un.org/public/v1/preview/C/M/HS?${q}`;
}

export interface MonthFigure {
  valueUsd: number;
  weightKg: number | null;
  indonesiaUsd: number;
}

/** One month's imports for several countries, from the world and from Indonesia. Countries that haven't reported the month are left out. */
/** `skip` is asked when the call is about to start; when it says yes, nothing is sent and null comes back */
export async function fetchMonth(reporters: number[], hs: string, period: string, skip?: () => boolean): Promise<Record<number, MonthFigure> | null> {
  const key = config.comtradeKey;
  const url = comtradeMonthUrl(reporters, hs, period, key);
  // Monthly questions are slow on the free preview: 13 to 58 seconds each when measured on 24 Dec 2026
  const res = await monthQueue.run(async () => {
    if (skip?.()) return null;
    return fetchJson<ComtradeResponse>(url, { source: 'UN Comtrade', headers: key ? { 'Ocp-Apim-Subscription-Key': key } : {}, timeoutMs: 90_000, retries: 3, retryWaitMs: 8000 });
  });
  if (!res) return null;
  const { status, json, text } = res;
  if (status === 401 || status === 403) throw new SourceError('UN Comtrade', 'The Comtrade key was refused. Check COMTRADE_KEY.', status);
  if (status === 429) throw new SourceError('UN Comtrade', 'UN Comtrade is limiting requests right now. Try again in a few minutes.', status);
  if (status === 400 || status === 404) return {};
  if (status !== 200 || !json) throw new SourceError('UN Comtrade', `UN Comtrade answered ${status}: ${text.slice(0, 120)}`, status);
  if (json.error) throw new SourceError('UN Comtrade', `UN Comtrade error: ${json.error}`);
  return monthFigures(json.data ?? [], hs, period);
}

export function monthFigures(rows: ComtradeRecord[], hs: string, period: string): Record<number, MonthFigure> {
  const out: Record<number, MonthFigure> = {};
  for (const r of rows.slice(0, 2000)) {
    if (r.flowCode !== 'M' || String(r.cmdCode) !== hs || String(r.period) !== period || !isTotalRow(r)) continue;
    // Numbers from outside are checked before use: anything that isn't a sensible amount is dropped
    const v = Number(r.primaryValue ?? r.cifvalue ?? 0);
    const kg = Number(r.netWgt);
    const rep = Number(r.reporterCode);
    if (!Number.isFinite(v) || v < 0 || v > 1e13 || !Number.isInteger(rep)) continue;
    const f = (out[rep] ??= { valueUsd: 0, weightKg: null, indonesiaUsd: 0 });
    if (Number(r.partnerCode) === 0) {
      f.valueUsd = v;
      f.weightKg = Number.isFinite(kg) && kg > 0 ? Math.round(kg) : null;
    } else if (Number(r.partnerCode) === 360) f.indonesiaUsd = v;
  }
  // A country that only reported its Indonesia row has no world total for the month: leave it out
  for (const k of Object.keys(out)) if (!(out[Number(k)]!.valueUsd > 0)) delete out[Number(k)];
  return out;
}
