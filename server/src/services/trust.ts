// Buyer trust check: looks a buyer up in sanctions lists and the company
// register, checks how old their website is, and looks for common scam signs.
// Each check says plainly what it found and where.

import { z } from 'zod';
import type { DB } from '../db.js';
import { Cache, DAY } from '../lib/cache.js';
import { recordStatus } from '../lib/status.js';
import { fetchOfac, fetchUn, normalize, SanctionsIndex, type ListedParty, type SanctionHit } from '../sources/sanctions.js';
import { buildLetterMap, searchAcra, type AcraRecord } from '../sources/acra.js';
import { domainOf, lookupDomain, type DomainInfo } from '../sources/rdap.js';
import { niceDate } from '../lib/dates.js';

export const TrustInput = z.object({
  name: z.string().trim().min(2).max(160),
  country: z.string().trim().max(3).default(''),
  website: z.string().trim().max(300).default(''),
  email: z.string().trim().max(160).default(''),
});
export type TrustInputT = z.infer<typeof TrustInput>;

export type Verdict = 'pass' | 'warn' | 'fail' | 'unknown';

export interface TrustCheck {
  id: 'ofac' | 'un' | 'registry' | 'website' | 'email';
  label: string;
  verdict: Verdict;
  detail: string;
  source: string;
  sourceUrl: string;
  hits?: SanctionHit[];
  companies?: AcraRecord[];
  domain?: DomainInfo;
}

export interface TrustResult {
  input: TrustInputT;
  verdict: Verdict;
  summary: string;
  checks: TrustCheck[];
  checkedAt: number;
}

const FREE_MAIL = new Set([
  'gmail.com', 'googlemail.com', 'yahoo.com', 'yahoo.co.id', 'yahoo.com.sg', 'yahoo.com.my', 'ymail.com', 'hotmail.com', 'outlook.com',
  'live.com', 'msn.com', 'aol.com', 'icloud.com', 'me.com', 'proton.me', 'protonmail.com', 'gmx.com', 'mail.com', 'qq.com', '163.com',
  '126.com', 'yandex.com', 'zoho.com',
]);

/** Number of single-letter edits between two strings */
export function editDistance(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0]![j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length]![b.length]!;
}

const years = (iso: string) => (Date.now() - new Date(iso).getTime()) / (365.25 * DAY);

export function keyFor(name: string, country: string) {
  return `${normalize(name).join(' ')}|${country.toUpperCase()}`;
}

export class TrustService {
  private cache: Cache;
  private indexes = new Map<string, { at: number; index: SanctionsIndex }>();

  constructor(private db: DB) {
    this.cache = new Cache(db);
  }

  private async index(list: 'ofac' | 'un'): Promise<{ index: SanctionsIndex; fetchedAt: number; fresh: boolean }> {
    const mem = this.indexes.get(list);
    const hit = await this.cache.remember<ListedParty[]>(`sanctions:${list}`, DAY, list === 'ofac' ? fetchOfac : fetchUn);
    if (mem && mem.at === hit.fetchedAt) return { index: mem.index, fetchedAt: hit.fetchedAt, fresh: hit.fresh };
    const index = new SanctionsIndex(hit.value);
    this.indexes.set(list, { at: hit.fetchedAt, index });
    return { index, fetchedAt: hit.fetchedAt, fresh: hit.fresh };
  }

  /** Downloads (or reuses today's copy of) a list, for the Data sources check */
  async listSize(list: 'ofac' | 'un'): Promise<{ size: number; fetchedAt: number; fresh: boolean }> {
    const r = await this.index(list);
    return { size: r.index.size, fetchedAt: r.fetchedAt, fresh: r.fresh };
  }

  private async sanctions(list: 'ofac' | 'un', name: string): Promise<TrustCheck> {
    const meta = list === 'ofac'
      ? { label: 'US sanctions list (OFAC)', source: 'US Treasury OFAC', sourceUrl: 'https://sanctionslist.ofac.treas.gov/Home/static/sdn.html' }
      : { label: 'UN sanctions list', source: 'UN Security Council', sourceUrl: 'https://www.un.org/sc/suborg/en/sanctions/un-sc-consolidated-list.html' };
    try {
      const { index } = await this.index(list);
      recordStatus(this.db, list, true, `Last download worked, ${index.size.toLocaleString('en-US')} names`);
      const hits = index.search(name);
      const exact = hits.filter((h) => h.score >= 1);
      if (exact.length) return { id: list, ...meta, verdict: 'fail', hits, detail: `${exact[0]!.name} is on the list${exact[0]!.program ? ` (${exact[0]!.program})` : ''}. Do not trade until a lawyer has checked this.` };
      if (hits.length) return { id: list, ...meta, verdict: 'warn', hits, detail: `${hits.length} similar name${hits.length > 1 ? 's' : ''} on the list. Compare the address and country before you go on.` };
      return { id: list, ...meta, verdict: 'pass', hits: [], detail: `No name like this among ${index.size.toLocaleString('en-US')} listed people and companies.` };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      recordStatus(this.db, list, false, msg);
      return { id: list, ...meta, verdict: 'unknown', detail: `Could not check: ${msg}` };
    }
  }

  private async registry(name: string, country: string): Promise<TrustCheck> {
    if (country.toUpperCase() !== 'SGP') {
      return {
        id: 'registry', label: 'Company register', verdict: 'unknown', source: '', sourceUrl: '',
        detail: 'Muara can search Singapore\'s register for free. For this country, ask the buyer for their company registration number and look it up on the official register before you ship.',
      };
    }
    const meta = { id: 'registry' as const, label: 'Singapore company register (ACRA)', source: 'ACRA via data.gov.sg', sourceUrl: 'https://data.gov.sg/dataset/acra-information-on-corporate-entities' };
    try {
      const map = (await this.cache.remember<Record<string, string>>('acra:letters', 30 * DAY, buildLetterMap)).value;
      const found = await searchAcra(name, map);
      recordStatus(this.db, 'acra', true, 'Last search worked');
      const best = found[0];
      if (!best) return { ...meta, verdict: 'warn', companies: [], detail: 'No company with this name in the Singapore register. Ask for their UEN (company number), or check that the name is spelled the way they registered it.' };
      const live = /live|registered/i.test(best.status) && !/ceased|struck|terminated|dissolved|cancel/i.test(best.status);
      if (best.score >= 1 && live) return { ...meta, verdict: 'pass', companies: found, detail: `${best.name} (UEN ${best.uen}) is on the register as "${best.status}"${best.registered ? `, registered ${niceDate(best.registered)}` : ''}.` };
      if (best.score >= 1) return { ...meta, verdict: 'fail', companies: found, detail: `${best.name} (UEN ${best.uen}) is listed as "${best.status}". A company in this state should not be buying.` };
      return { ...meta, verdict: 'warn', companies: found, detail: `No exact match. The closest is ${best.name} (${best.status}). Ask for their UEN to be sure.` };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      recordStatus(this.db, 'acra', false, msg);
      return { ...meta, verdict: 'unknown', detail: `Could not check: ${msg}` };
    }
  }

  private async website(site: string, email: string): Promise<TrustCheck> {
    const domain = domainOf(site) || (domainOf(email) && !FREE_MAIL.has(domainOf(email)) ? domainOf(email) : '');
    const meta = { id: 'website' as const, label: 'Website age', source: 'Domain registries (RDAP)', sourceUrl: 'https://about.rdap.org' };
    if (!domain) return { ...meta, verdict: 'warn', detail: 'No website or company email to check. Real importers almost always have one.' };
    try {
      const info = await this.cache.remember<DomainInfo>(`rdap:${domain}`, 7 * DAY, () => lookupDomain(domain));
      recordStatus(this.db, 'rdap', true, 'Last lookup worked');
      const d = info.value;
      if (!d.registered) return { ...meta, verdict: 'unknown', domain: d, detail: `${domain}: ${d.note}` };
      const y = years(d.registered);
      const when = niceDate(d.registered);
      if (y < 1) return { ...meta, verdict: 'warn', domain: d, detail: `${domain} was registered on ${when}, less than a year ago. New websites are a common sign of fake buyers.` };
      return { ...meta, verdict: 'pass', domain: d, detail: `${domain} was registered on ${when}, about ${Math.floor(y)} year${Math.floor(y) === 1 ? '' : 's'} ago.` };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      recordStatus(this.db, 'rdap', false, msg);
      return { ...meta, verdict: 'unknown', detail: `Could not check ${domain}: ${msg}` };
    }
  }

  private email(email: string, site: string): TrustCheck {
    const meta = { id: 'email' as const, label: 'Email address', source: '', sourceUrl: '' };
    const ed = domainOf(email);
    if (!email) return { ...meta, verdict: 'unknown', detail: 'No email given.' };
    if (!ed || !/^[^\s@]+@[^\s@]+$/.test(email)) return { ...meta, verdict: 'warn', detail: 'This does not look like a complete email address.' };
    if (FREE_MAIL.has(ed)) return { ...meta, verdict: 'warn', detail: `${ed} is a free email service. A real company usually writes from its own domain, so ask for a company email.` };
    const wd = domainOf(site);
    if (wd && wd !== ed && !ed.endsWith(`.${wd}`)) {
      const close = editDistance(wd, ed) <= 2;
      return close
        ? { ...meta, verdict: 'fail', detail: `The email domain ${ed} is almost the same as the website ${wd}, but not the same. Copying a real company's address with one or two letters changed is a common trick.` }
        : { ...meta, verdict: 'warn', detail: `The email domain ${ed} is different from the website ${wd}. Ask why.` };
    }
    return { ...meta, verdict: 'pass', detail: wd ? `Writes from ${ed}, the same domain as their website.` : `Writes from their own domain, ${ed}.` };
  }

  async check(input: TrustInputT): Promise<TrustResult> {
    const [ofac, un, registry, website] = await Promise.all([
      this.sanctions('ofac', input.name),
      this.sanctions('un', input.name),
      this.registry(input.name, input.country),
      this.website(input.website, input.email),
    ]);
    const checks = [ofac, un, registry, website, this.email(input.email, input.website)];
    const verdict: Verdict = checks.some((c) => c.verdict === 'fail') ? 'fail' : checks.some((c) => c.verdict === 'warn') ? 'warn' : checks.every((c) => c.verdict === 'pass') ? 'pass' : 'warn';
    const counts = (v: Verdict) => checks.filter((c) => c.verdict === v).length;
    const summary =
      verdict === 'fail' ? `Stop: ${counts('fail')} check${counts('fail') > 1 ? 's' : ''} failed.`
        : verdict === 'pass' ? 'Every check passed.'
          : `${counts('pass')} of ${checks.length} checks passed. Look at the ${counts('warn') + counts('unknown')} marked below before you ship.`;
    const result: TrustResult = { input, verdict, summary, checks, checkedAt: Date.now() };
    this.db
      .prepare('INSERT INTO trust_checks (key, result, checked_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET result = excluded.result, checked_at = excluded.checked_at')
      .run(keyFor(input.name, input.country), JSON.stringify(result), result.checkedAt);
    return result;
  }

  saved(name: string, country: string): TrustResult | null {
    const row = this.db.prepare('SELECT result FROM trust_checks WHERE key = ?').get(keyFor(name, country)) as { result: string } | undefined;
    return row ? (JSON.parse(row.result) as TrustResult) : null;
  }

  /** Latest verdict for every buyer checked, for badges on lists */
  verdicts(): Array<{ name: string; country: string; verdict: Verdict; checkedAt: number }> {
    const rows = this.db.prepare('SELECT result FROM trust_checks ORDER BY checked_at DESC').all() as Array<{ result: string }>;
    return rows.map((r) => {
      const t = JSON.parse(r.result) as TrustResult;
      return { name: t.input.name, country: t.input.country, verdict: t.verdict, checkedAt: t.checkedAt };
    });
  }
}
