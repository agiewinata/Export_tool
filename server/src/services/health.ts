// Checks every live source with one small real request, so the Data sources
// page (and `npm run check:sources`) can say exactly what works.

import type { DB } from '../db.js';
import { config } from '../config.js';
import { fetchImports, summarize } from '../sources/comtrade.js';
import { fetchTariffYear } from '../sources/wits.js';
import { fetchText } from '../lib/http.js';
import { fetchCheck, fetchRates, rateGap } from '../sources/fx.js';
import { OVERPASS_ENDPOINTS } from '../sources/overpass.js';
import { checkKey } from '../sources/terminal49.js';
import { recordStatus, type SourceId } from '../lib/status.js';
import { fetchJson } from '../lib/http.js';
import { lookupDomain } from '../sources/rdap.js';
import { ACRA_DATASETS } from '../sources/acra.js';
import { channelReady } from '../sources/notify.js';
import type { TrustService } from './trust.js';
import type { PriceService } from './prices.js';

export interface Check {
  source: SourceId;
  ok: boolean;
  message: string;
}

async function attempt(source: SourceId, fn: () => Promise<string>): Promise<Check> {
  try {
    return { source, ok: true, message: await fn() };
  } catch (err) {
    return { source, ok: false, message: err instanceof Error ? err.message : String(err) };
  }
}

export async function runChecks(db: DB | null, svc: { trust?: TrustService; prices?: PriceService } = {}): Promise<Check[]> {
  const checks = await Promise.all([
    attempt('comtrade', async () => {
      const s = summarize(await fetchImports(702, '090111', 2023), 2023);
      if (!s) throw new Error('UN Comtrade answered but sent no figures for the test request');
      return `${config.comtradeKey ? 'Using your key.' : 'Using the free public preview.'} Test call: Singapore bought $${Math.round(s.valueUsd / 1e6)}m of green coffee in 2023.`;
    }),
    attempt('wits', async () => {
      const t = await fetchTariffYear('458', '090111', 2020);
      if (!t) throw new Error('WITS answered but sent no tariff for the test request');
      return `Test call: Malaysia's tariff on green coffee in 2020 was ${t.rate}%.`;
    }),
    attempt('overpass', async () => {
      // The buyer finder tries each public Overpass server in turn, so one of them answering is enough
      const tried: string[] = [];
      for (const url of OVERPASS_ENDPOINTS) {
        const host = new URL(url).host;
        try {
          const { status, text } = await fetchText(url.replace(/interpreter$/, 'status'), { source: 'OpenStreetMap', retries: 0, timeoutMs: 15_000 });
          if (status === 200) return `${host} is up${/slots? available/i.test(text) ? ' and has free slots' : ''}.`;
          tried.push(`${host} answered ${status}`);
        } catch (err) {
          tried.push(`${host}: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
      throw new Error(`No Overpass server answered (${tried.join('; ')})`);
    }),
    attempt('fx', async () => {
      const r = await fetchRates();
      const first = `Rates from ${r.date}: 1 USD = Rp ${Math.round(r.rates.IDR!).toLocaleString('en-US')}.`;
      try {
        const c = await fetchCheck();
        return `${first} ${c.source} gives Rp ${Math.round(c.idr).toLocaleString('en-US')}, ${(rateGap(r.rates.IDR!, c.idr) * 100).toFixed(1)}% apart.`;
      } catch (err) {
        return `${first} The second source for cross-checking did not answer: ${err instanceof Error ? err.message : String(err)}`;
      }
    }),
    attempt('terminal49', async () => {
      const r = await checkKey();
      if (!r.ok) throw new Error(r.message);
      return r.message;
    }),
    ...(svc.trust
      ? (['ofac', 'un'] as const).map((l) =>
          attempt(l, async () => {
            const r = await svc.trust!.listSize(l);
            return `${r.size.toLocaleString('en-US')} names${r.fresh ? '' : " (the last good copy, because today's download failed)"}.`;
          }),
        )
      : []),
    attempt('acra', async () => {
      const { status, json } = await fetchJson<{ success?: boolean; result?: { records?: unknown[] } }>(
        `https://data.gov.sg/api/action/datastore_search?resource_id=${ACRA_DATASETS[0]}&limit=1`,
        { source: 'Singapore company register', retries: 0 },
      );
      if (status !== 200 || json?.success !== true || !json.result?.records?.length) throw new Error(`data.gov.sg answered ${status}`);
      return 'The Singapore register answered.';
    }),
    attempt('rdap', async () => {
      const d = await lookupDomain('google.com');
      if (!d.registered) throw new Error('The domain registry sent no dates');
      return `Test lookup: google.com registered ${d.registered.slice(0, 10)}.`;
    }),
    ...(svc.prices
      ? [
          attempt('fred', async () => {
            const r = await svc.prices!.forProduct('coffee');
            if (!r.series.length) throw new Error(r.errors[0]?.message ?? 'No prices');
            const a = r.series[0]!;
            return `${a.label}: $${a.latestPerKg.toFixed(2)} per kg in ${a.latest.date.slice(0, 7)}.`;
          }),
        ]
      : []),
    attempt('telegram', async () => {
      if (!channelReady('telegram')) throw new Error('Not set up. It is free: see the setup guide.');
      const { json } = await fetchJson<{ ok?: boolean; result?: { username?: string }; description?: string }>(
        `https://api.telegram.org/bot${config.telegramBotToken}/getMe`,
        { source: 'Telegram', retries: 0 },
      );
      if (!json?.ok) throw new Error(json?.description ?? 'Telegram did not accept the bot token');
      return `Bot @${json.result?.username ?? ''} is ready.`;
    }),
    attempt('whatsapp', async () => {
      if (!channelReady('whatsapp')) throw new Error('Not set up. Meta charges per message: see the setup guide.');
      const { status, json } = await fetchJson<{ display_phone_number?: string; error?: { message?: string } }>(
        `https://graph.facebook.com/v21.0/${config.whatsappPhoneId}`,
        { source: 'WhatsApp', retries: 0, headers: { Authorization: `Bearer ${config.whatsappToken}` } },
      );
      if (status !== 200) throw new Error(json?.error?.message ?? `Meta answered ${status}`);
      return `Sending from ${json?.display_phone_number ?? 'your WhatsApp number'}.`;
    }),
  ]);
  if (db) for (const c of checks) recordStatus(db, c.source, c.ok, c.message);
  return checks;
}
