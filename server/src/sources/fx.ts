// Exchange rates from the European Central Bank, through Frankfurter.
// Free, no key, updated every working day.
// Docs: https://frankfurter.dev

import { fetchJson, SourceError } from '../lib/http.js';

export interface Rates {
  date: string;
  base: 'USD';
  rates: Record<string, number>;
}

export const FX_URL = 'https://api.frankfurter.dev/v1/latest?base=USD';

export function parseRates(json: unknown): Rates {
  const j = json as { base?: string; date?: string; rates?: Record<string, number> } | null;
  if (!j || j.base !== 'USD' || !j.date || !j.rates || typeof j.rates.IDR !== 'number') {
    throw new SourceError('Exchange rates', 'Unexpected answer from the exchange rate service');
  }
  return { date: j.date, base: 'USD', rates: { USD: 1, ...j.rates } };
}

export async function fetchRates(): Promise<Rates> {
  const { status, json } = await fetchJson(FX_URL, { source: 'Exchange rates' });
  if (status !== 200) throw new SourceError('Exchange rates', `Exchange rate service answered ${status}`, status);
  return parseRates(json);
}

// A second, independent source used only to cross-check the rupiah rate.
// ExchangeRate-API's free open feed: no key, updated once a day, and it asks to be credited.
// Docs: https://www.exchangerate-api.com/docs/free
export const FX_CHECK_URL = 'https://open.er-api.com/v6/latest/USD';

export interface RateCheck {
  source: string;
  sourceUrl: string;
  date: string;
  idr: number;
}

export function parseCheck(json: unknown): RateCheck {
  const j = json as { result?: string; base_code?: string; time_last_update_utc?: string; rates?: Record<string, number> } | null;
  if (!j || j.result !== 'success' || j.base_code !== 'USD' || typeof j.rates?.IDR !== 'number') {
    throw new SourceError('Exchange rates', 'Unexpected answer from the second exchange rate service');
  }
  const d = new Date(j.time_last_update_utc ?? '');
  return { source: 'ExchangeRate-API', sourceUrl: 'https://www.exchangerate-api.com', date: Number.isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 10), idr: j.rates.IDR };
}

export async function fetchCheck(): Promise<RateCheck> {
  const { status, json } = await fetchJson(FX_CHECK_URL, { source: 'Exchange rates' });
  if (status !== 200) throw new SourceError('Exchange rates', `The second exchange rate service answered ${status}`, status);
  return parseCheck(json);
}

/** How far apart the two rupiah rates are, as a fraction of the first */
export const rateGap = (a: number, b: number) => Math.abs(a - b) / a;
