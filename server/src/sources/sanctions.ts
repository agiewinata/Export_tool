// Sanctions lists, free and public:
// - US Treasury OFAC "SDN" list, CSV files. Format: https://ofac.treasury.gov/system/files/126/dat_spec.txt
//   (comma separated, text in double quotes, empty values written as -0-, no header row)
// - UN Security Council Consolidated List, XML.
//
// Both are downloaded once a day and searched on this computer, so the names
// you check never leave the app.

import { XMLParser } from 'fast-xml-parser';
import { fetchText, SourceError } from '../lib/http.js';

export const OFAC_SDN_URL = 'https://sanctionslistservice.ofac.treas.gov/api/PublicationPreview/exports/SDN.CSV';
export const OFAC_ALT_URL = 'https://sanctionslistservice.ofac.treas.gov/api/PublicationPreview/exports/ALT.CSV';
export const UN_URL = 'https://scsanctions.un.org/resources/xml/en/consolidated.xml';

export interface ListedParty {
  list: 'OFAC' | 'UN';
  id: string;
  name: string;
  type: string;
  program: string;
  aliases: string[];
}

/** Splits CSV text into rows. Handles quoted fields, doubled quotes and CR, LF or CRLF line ends. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false;
      } else field += c;
      continue;
    }
    if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\r' || c === '\n') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
      field = '';
    } else field += c;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows;
}

const nul = (s: string | undefined) => (!s || s.trim() === '-0-' ? '' : s.trim());

export function parseOfac(sdnCsv: string, altCsv: string): ListedParty[] {
  const byId = new Map<string, ListedParty>();
  for (const r of parseCsv(sdnCsv)) {
    const id = nul(r[0]);
    const name = nul(r[1]);
    if (!id || !name || !/^\d+$/.test(id)) continue;
    byId.set(id, { list: 'OFAC', id, name, type: nul(r[2]) || 'entity', program: nul(r[3]), aliases: [] });
  }
  for (const r of parseCsv(altCsv)) {
    const p = byId.get(nul(r[0]));
    const alt = nul(r[3]);
    if (p && alt) p.aliases.push(alt);
  }
  const out = [...byId.values()];
  if (out.length < 100) throw new SourceError('OFAC', `The OFAC list came back with only ${out.length} names, so it was not used`);
  return out;
}

const asArray = <T>(v: T | T[] | undefined): T[] => (v === undefined ? [] : Array.isArray(v) ? v : [v]);
const str = (v: unknown) => (v === undefined || v === null ? '' : String(v).trim());

export function parseUn(xml: string): ListedParty[] {
  const parser = new XMLParser({ ignoreAttributes: true, parseTagValue: false, trimValues: true });
  const doc = parser.parse(xml) as Record<string, any>;
  const root = doc.CONSOLIDATED_LIST;
  if (!root) throw new SourceError('UN', 'The UN list did not have the expected layout');
  const out: ListedParty[] = [];
  const add = (r: any, type: string, aliasTag: string) => {
    const name = [r.FIRST_NAME, r.SECOND_NAME, r.THIRD_NAME, r.FOURTH_NAME].map(str).filter(Boolean).join(' ');
    if (!name) return;
    out.push({
      list: 'UN',
      id: str(r.REFERENCE_NUMBER) || str(r.DATAID),
      name,
      type,
      program: str(r.UN_LIST_TYPE),
      aliases: asArray(r[aliasTag]).map((a: any) => str(a?.ALIAS_NAME)).filter(Boolean),
    });
  };
  for (const r of asArray(root.INDIVIDUALS?.INDIVIDUAL)) add(r, 'individual', 'INDIVIDUAL_ALIAS');
  for (const r of asArray(root.ENTITIES?.ENTITY)) add(r, 'entity', 'ENTITY_ALIAS');
  if (out.length < 100) throw new SourceError('UN', `The UN list came back with only ${out.length} names, so it was not used`);
  return out;
}

export async function fetchOfac(): Promise<ListedParty[]> {
  const opts = { source: 'OFAC sanctions list', timeoutMs: 120_000, headers: { Accept: 'text/csv, */*' } };
  const [sdn, alt] = await Promise.all([fetchText(OFAC_SDN_URL, opts), fetchText(OFAC_ALT_URL, opts)]);
  if (sdn.status !== 200) throw new SourceError('OFAC', `OFAC answered ${sdn.status}`, sdn.status);
  if (alt.status !== 200) throw new SourceError('OFAC', `OFAC answered ${alt.status} for the other-names file`, alt.status);
  return parseOfac(sdn.text, alt.text);
}

export async function fetchUn(): Promise<ListedParty[]> {
  const r = await fetchText(UN_URL, { source: 'UN sanctions list', timeoutMs: 120_000, headers: { Accept: 'application/xml, text/xml' } });
  if (r.status !== 200) throw new SourceError('UN', `The UN list answered ${r.status}`, r.status);
  return parseUn(r.text);
}

// ---------- name matching ----------

/** Words that only say what kind of company it is */
const SUFFIX = new Set([
  'SDN', 'BHD', 'BERHAD', 'PTE', 'PTY', 'LTD', 'LIMITED', 'LLC', 'INC', 'INCORPORATED', 'CO', 'CORP', 'CORPORATION', 'COMPANY',
  'GMBH', 'AG', 'SA', 'SAS', 'SRL', 'BV', 'NV', 'PLC', 'JSC', 'OOO', 'PT', 'CV', 'TBK', 'KK', 'THE', 'AND', 'OF',
]);

/** Words so common in company names that sharing them says little */
const GENERIC = new Set([
  'TRADING', 'TRADE', 'INTERNATIONAL', 'GLOBAL', 'GENERAL', 'GROUP', 'IMPORT', 'EXPORT', 'IMPEX', 'INDUSTRIES', 'INDUSTRY', 'ENTERPRISE',
  'ENTERPRISES', 'HOLDING', 'HOLDINGS', 'SERVICES', 'SERVICE', 'INVESTMENT', 'INVESTMENTS', 'COMMERCIAL', 'FOOD', 'FOODS', 'COFFEE', 'AL',
]);

export function normalize(name: string): string[] {
  return name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/&/g, ' AND ')
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter((w) => w && !SUFFIX.has(w));
}

export interface SanctionHit {
  list: 'OFAC' | 'UN';
  id: string;
  name: string;
  matched: string;
  type: string;
  program: string;
  score: number;
}

/** How alike two names are, 0 to 1: shared words over all words, with an exact match scoring 1 */
export function similarity(a: string[], b: string[]): number {
  if (!a.length || !b.length) return 0;
  if (a.join(' ') === b.join(' ')) return 1;
  const A = new Set(a);
  const B = new Set(b);
  let common = 0;
  let telling = 0;
  for (const w of A) if (B.has(w)) { common++; if (!GENERIC.has(w)) telling++; }
  // A name of one word matches only exactly, and two names must share at least two telling words
  if (A.size === 1 || B.size === 1 || telling < 2) return 0;
  return common / new Set([...A, ...B]).size;
}

export class SanctionsIndex {
  private rows: Array<{ p: ListedParty; names: Array<{ text: string; words: string[] }> }>;
  constructor(parties: ListedParty[]) {
    this.rows = parties.map((p) => ({ p, names: [p.name, ...p.aliases].map((text) => ({ text, words: normalize(text) })) }));
  }
  get size() {
    return this.rows.length;
  }
  search(name: string, min = 0.6): SanctionHit[] {
    const q = normalize(name);
    const hits: SanctionHit[] = [];
    for (const { p, names } of this.rows) {
      let best = 0;
      let matched = '';
      for (const n of names) {
        const s = similarity(q, n.words);
        if (s > best) { best = s; matched = n.text; }
      }
      if (best >= min) hits.push({ list: p.list, id: p.id, name: p.name, matched, type: p.type, program: p.program, score: Math.round(best * 100) / 100 });
    }
    return hits.sort((a, b) => b.score - a.score).slice(0, 10);
  }
}
