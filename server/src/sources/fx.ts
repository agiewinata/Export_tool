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
