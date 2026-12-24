// World Bank WITS (TRAINS database): import tariffs each country applies,
// by 6-digit HS code. Free, no key.
// Docs: https://wits.worldbank.org/witsapiintro.aspx

import { XMLParser } from 'fast-xml-parser';
import { fetchText, SourceError } from '../lib/http.js';

export interface Tariff {
  year: number;
  /** Simple average rate in percent */
  rate: number;
  min: number | null;
  max: number | null;
  type: string;
  lines: number | null;
  url: string;
}

export function witsUrl(reporter: string, hs: string, year: number, partner = '000'): string {
  return `https://wits.worldbank.org/API/V1/SDMX/V21/datasource/TRN/reporter/${reporter}/partner/${partner}/product/${hs}/year/${year}/datatype/reported`;
}

const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '', removeNSPrefix: true });

const toNum = (v: unknown): number | null => {
  const n = Number(v);
  return v === undefined || v === '' || !Number.isFinite(n) ? null : n;
};

/** Parses a WITS TRAINS response. Returns null when it holds no observation. */
export function parseWits(xml: string, url: string): Tariff | null {
  if (!xml || /NoRecordsFound|wits:error|<error/i.test(xml)) return null;
  let doc: any;
  try {
    doc = parser.parse(xml);
  } catch {
    return null;
  }
  const ds = doc?.StructureSpecificData?.DataSet;
  const seriesList = ds ? (Array.isArray(ds.Series) ? ds.Series : ds.Series ? [ds.Series] : []) : [];
  for (const s of seriesList) {
    const obsList = Array.isArray(s.Obs) ? s.Obs : s.Obs ? [s.Obs] : [];
    const obs = obsList.sort((a: any, b: any) => Number(b.TIME_PERIOD) - Number(a.TIME_PERIOD))[0];
    if (!obs) continue;
    const rate = toNum(obs.OBS_VALUE);
    const year = toNum(obs.TIME_PERIOD);
    if (rate === null || year === null) continue;
    return {
      year,
      rate,
      min: toNum(obs.MIN_RATE),
      max: toNum(obs.MAX_RATE),
      type: String(obs.TARIFFTYPE ?? 'MFN'),
      lines: toNum(obs.TOTALNOOFLINES),
      url,
    };
  }
  return null;
}

/** Most-favoured-nation tariff for one year, or null if WITS has none for that year */
export async function fetchTariffYear(reporter: string, hs: string, year: number): Promise<Tariff | null> {
  const url = witsUrl(reporter, hs, year);
  const { status, text } = await fetchText(url, { source: 'World Bank WITS', timeoutMs: 40_000, retries: 2, retryWaitMs: 3000 });
  if (status === 404 || status === 400) return null;
  if (status !== 200) throw new SourceError('World Bank WITS', `WITS answered ${status}`, status);
  return parseWits(text, url);
}

/** Latest year WITS has a tariff for, looking back up to `lookback` years */
export async function fetchLatestTariff(reporter: string, hs: string, fromYear: number, lookback = 8): Promise<Tariff | null> {
  for (let y = fromYear; y > fromYear - lookback; y--) {
    const t = await fetchTariffYear(reporter, hs, y);
    if (t) return t;
  }
  return null;
}
