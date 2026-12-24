// When a website's domain was first registered, from the public RDAP system.
// rdap.org sends each request on to the registry that runs that domain ending.
// Docs: https://about.rdap.org (about 10 requests in 10 seconds allowed)

import { fetchJson, SourceError } from '../lib/http.js';

export interface DomainInfo {
  domain: string;
  registered: string | null;
  expires: string | null;
  /** Shown when the registry for this ending publishes no dates */
  note: string;
}

/** example.com from "https://www.example.com/shop" or "sales@example.com" */
export function domainOf(input: string): string {
  let s = input.trim().toLowerCase();
  if (!s) return '';
  if (s.includes('@') && !s.includes('/')) s = s.split('@').pop()!;
  s = s.replace(/^[a-z]+:\/\//, '').split(/[/?#:]/)[0]!.replace(/^www\./, '');
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(s) ? s : '';
}

export function parseRdap(domain: string, json: unknown): DomainInfo {
  const j = json as { objectClassName?: string; events?: Array<{ eventAction?: string; eventDate?: string }> } | null;
  if (!j || j.objectClassName !== 'domain') throw new SourceError('RDAP', 'Unexpected answer from the domain registry');
  const ev = (a: string) => j.events?.find((e) => e.eventAction === a)?.eventDate ?? null;
  const registered = ev('registration');
  return {
    domain,
    registered,
    expires: ev('expiration'),
    note: registered ? '' : 'The registry for this domain does not publish when it was registered.',
  };
}

export async function lookupDomain(domain: string): Promise<DomainInfo> {
  const { status, json } = await fetchJson(`https://rdap.org/domain/${encodeURIComponent(domain)}`, {
    source: 'Domain records',
    headers: { Accept: 'application/rdap+json, application/json' },
    timeoutMs: 20_000,
  });
  if (status === 404) return { domain, registered: null, expires: null, note: 'No domain registry answers for this ending, or the domain does not exist.' };
  if (status !== 200) throw new SourceError('RDAP', `The domain registry answered ${status}`, status);
  return parseRdap(domain, json);
}
