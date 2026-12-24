// Buyer trust check: looks a buyer up in sanctions lists and the company
// register, checks how old their website is, and looks for common scam signs.
// Each check says plainly what it found and where.

import { z } from 'zod';
import type { DB } from '../db.js';
import { Cache, DAY } from '../lib/cache.js';
import { recordStatus } from '../lib/status.js';
import { fetchOfac, fetchUn, normalize, SanctionsIndex, type ListedParty, type SanctionHit } from '../sources/sanctions.js';
import { ACRA_LETTERS, buildLetterMap, searchAcra, type AcraRecord } from '../sources/acra.js';
import { SourceError } from '../lib/http.js';
import { domainOf, lookupDomain, type DomainInfo } from '../sources/rdap.js';
import { msg as mk, render, type Msg, type Var } from '../lib/msg.js';
import { tr, type Lang } from '../data/id.js';

/** A detail line kept as English text plus its template, so it can be shown in either language */
const say = (t: string, v?: Record<string, Var>) => { const m = mk(t, v); return { detail: render(m), msg: m }; };

export const TrustInput = z.object({
  name: z.string().trim().min(2).max(160),
  country: z.string().trim().toUpperCase().regex(/^([A-Z]{3})?$/, 'Use a 3-letter country code.').default(''),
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
  msg?: Msg;
  /** When the list used for this check was downloaded */
  asOf?: number;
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
  summaryMsg?: Msg;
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
      const { index, fetchedAt } = await this.index(list);
      recordStatus(this.db, list, true, `Last download worked, ${index.size.toLocaleString('en-US')} names`);
      const hits = index.search(name);
      const exact = hits.filter((h) => h.score >= 1);
      if (exact.length) return { id: list, ...meta, asOf: fetchedAt, verdict: 'fail', hits, ...say(exact[0]!.program ? '{name} is on the list ({program}). Do not trade until a lawyer has checked this.' : '{name} is on the list. Do not trade until a lawyer has checked this.', { name: exact[0]!.name, program: exact[0]!.program }) };
      if (hits.length) return { id: list, ...meta, asOf: fetchedAt, verdict: 'warn', hits, ...say(hits.length > 1 ? '{n} similar names on the list. Compare the address and country before you go on.' : '1 similar name on the list. Compare the address and country before you go on.', { n: hits.length }) };
      return { id: list, ...meta, asOf: fetchedAt, verdict: 'pass', hits: [], ...say('No name like this among {n} listed people and companies.', { n: index.size }) };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      recordStatus(this.db, list, false, msg);
      return { id: list, ...meta, verdict: 'unknown', ...say('Could not check: {error}', { error: msg }) };
    }
  }

  private async registry(name: string, country: string): Promise<TrustCheck> {
    if (country.toUpperCase() !== 'SGP') {
      return {
        id: 'registry', label: 'Company register', verdict: 'unknown', source: '', sourceUrl: '',
        ...say("Muara can search Singapore's register for free. For this country, ask the buyer for their company registration number and look it up on the official register before you ship."),
      };
    }
    const meta = { id: 'registry' as const, label: 'Singapore company register (ACRA)', source: 'ACRA via data.gov.sg', sourceUrl: 'https://data.gov.sg/dataset/acra-information-on-corporate-entities' };
    try {
      // The letter map read on the live check; work it out again only if data.gov.sg no longer knows a dataset
      const rebuilt = this.cache.get<Record<string, string>>('acra:letters')?.value;
      let found: AcraRecord[];
      try {
        found = await searchAcra(name, rebuilt ?? ACRA_LETTERS);
      } catch (err) {
        if (!(err instanceof SourceError) || err.status !== 404) throw err;
        const map = (await this.cache.remember<Record<string, string>>('acra:letters', 30 * DAY, buildLetterMap)).value;
        found = await searchAcra(name, map);
      }
      recordStatus(this.db, 'acra', true, 'Last search worked');
      const best = found[0];
      if (!best) return { ...meta, verdict: 'warn', companies: [], ...say('No company with this name in the Singapore register. Ask for their UEN (company number), or check that the name is spelled the way they registered it.') };
      const live = /live|registered/i.test(best.status) && !/ceased|struck|terminated|dissolved|cancel/i.test(best.status);
      if (best.score >= 1 && live) return { ...meta, verdict: 'pass', companies: found, ...say(best.registered ? '{name} (UEN {uen}) is on the register as "{status}", registered {date}.' : '{name} (UEN {uen}) is on the register as "{status}".', { name: best.name, uen: best.uen, status: best.status, date: { date: best.registered } }) };
      if (best.score >= 1) return { ...meta, verdict: 'fail', companies: found, ...say('{name} (UEN {uen}) is listed as "{status}". A company in this state should not be buying.', { name: best.name, uen: best.uen, status: best.status }) };
      return { ...meta, verdict: 'warn', companies: found, ...say('No exact match. The closest is {name} ({status}). Ask for their UEN to be sure.', { name: best.name, status: best.status }) };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      recordStatus(this.db, 'acra', false, msg);
      return { ...meta, verdict: 'unknown', ...say('Could not check: {error}', { error: msg }) };
    }
  }

  private async website(site: string, email: string): Promise<TrustCheck> {
    const domain = domainOf(site) || (domainOf(email) && !FREE_MAIL.has(domainOf(email)) ? domainOf(email) : '');
    const meta = { id: 'website' as const, label: 'Website age', source: 'Domain registries (RDAP)', sourceUrl: 'https://about.rdap.org' };
    if (!domain) return { ...meta, verdict: 'warn', ...say('No website or company email to check. Real importers almost always have one.') };
    try {
      const info = await this.cache.remember<DomainInfo>(`rdap:${domain}`, 7 * DAY, () => lookupDomain(domain));
      recordStatus(this.db, 'rdap', true, 'Last lookup worked');
      const d = info.value;
      if (!d.registered) return { ...meta, verdict: 'unknown', domain: d, ...say('{domain}: {note}', { domain, note: { tr: d.note } }) };
      const y = years(d.registered);
      const when = { date: d.registered };
      if (y < 1) return { ...meta, verdict: 'warn', domain: d, ...say('{domain} was registered on {when}, less than a year ago. New websites are a common sign of fake buyers.', { domain, when }) };
      return { ...meta, verdict: 'pass', domain: d, ...say(Math.floor(y) === 1 ? '{domain} was registered on {when}, about 1 year ago.' : '{domain} was registered on {when}, about {n} years ago.', { domain, when, n: Math.floor(y) }) };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      recordStatus(this.db, 'rdap', false, msg);
      return { ...meta, verdict: 'unknown', ...say('Could not check {domain}: {error}', { domain, error: msg }) };
    }
  }

  private email(email: string, site: string): TrustCheck {
    const meta = { id: 'email' as const, label: 'Email address', source: '', sourceUrl: '' };
    const ed = domainOf(email);
    if (!email) return { ...meta, verdict: 'unknown', ...say('No email given.') };
    if (!ed || !/^[^\s@]+@[^\s@]+$/.test(email)) return { ...meta, verdict: 'warn', ...say('This does not look like a complete email address.') };
    if (FREE_MAIL.has(ed)) return { ...meta, verdict: 'warn', ...say('{domain} is a free email service. A real company usually writes from its own domain, so ask for a company email.', { domain: ed }) };
    const wd = domainOf(site);
    if (wd && wd !== ed && !ed.endsWith(`.${wd}`)) {
      const close = editDistance(wd, ed) <= 2;
      return close
        ? { ...meta, verdict: 'fail', ...say("The email domain {email} is almost the same as the website {site}, but not the same. Copying a real company's address with one or two letters changed is a common trick.", { email: ed, site: wd }) }
        : { ...meta, verdict: 'warn', ...say('The email domain {email} is different from the website {site}. Ask why.', { email: ed, site: wd }) };
    }
    return { ...meta, verdict: 'pass', ...(wd ? say('Writes from {domain}, the same domain as their website.', { domain: ed }) : say('Writes from their own domain, {domain}.', { domain: ed })) };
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
    const summaryMsg =
      verdict === 'fail' ? mk(counts('fail') > 1 ? 'Stop: {n} checks failed.' : 'Stop: 1 check failed.', { n: counts('fail') })
        : verdict === 'pass' ? mk('Every check passed.')
          : mk('{pass} of {total} checks passed. Look at the {rest} marked below before you ship.', { pass: counts('pass'), total: checks.length, rest: counts('warn') + counts('unknown') });
    const result: TrustResult = { input, verdict, summary: render(summaryMsg), summaryMsg, checks, checkedAt: Date.now() };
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

/** The same result with its words in the chosen language */
export function localizeTrust(r: TrustResult, lang: Lang): TrustResult {
  if (lang === 'en') return r;
  return {
    ...r,
    summary: r.summaryMsg ? render(r.summaryMsg, lang) : r.summary,
    checks: r.checks.map((c) => ({ ...c, label: tr(lang, c.label), detail: c.msg ? render(c.msg, lang) : c.detail })),
  };
}
