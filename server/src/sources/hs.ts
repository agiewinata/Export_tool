// The Harmonized System (HS 2022) list of product codes, from UN Comtrade's reference files.
// Every live source in Muara needs a product's 6-digit code, so this lets people find theirs.
// File: https://comtradeapi.un.org/files/v1/app/reference/H6.json (about 1.7 MB, 5,613 six-digit codes)

import { fetchJson, SourceError } from '../lib/http.js';

export const HS_URL = 'https://comtradeapi.un.org/files/v1/app/reference/H6.json';

export interface HsEntry {
  code: string;
  text: string;
  parent: string;
}

/** Downloads and trims the list to chapters (2 digits), headings (4) and codes (6) */
export async function fetchHsList(): Promise<HsEntry[]> {
  const { status, json } = await fetchJson<{ results?: Array<{ id?: unknown; text?: unknown; parent?: unknown }> }>(HS_URL, { source: 'UN Comtrade', timeoutMs: 60_000, retries: 2, retryWaitMs: 4000 });
  if (status !== 200 || !Array.isArray(json?.results)) throw new SourceError('UN Comtrade', `The HS code list answered ${status}`, status);
  return parseHs(json!.results);
}

export function parseHs(rows: Array<{ id?: unknown; text?: unknown; parent?: unknown }>): HsEntry[] {
  const out: HsEntry[] = [];
  const seen = new Set<string>();
  for (const r of rows.slice(0, 20_000)) {
    const code = String(r.id ?? '');
    if (!/^(\d{2}|\d{4}|\d{6})$/.test(code)) continue;
    // "090111 - Coffee; not roasted or decaffeinated" -> "Coffee; not roasted or decaffeinated"
    const text = String(r.text ?? '').replace(/^\s*\d+\s*-\s*/, '').replace(/\s+/g, ' ').trim().slice(0, 400);
    // Chapter 99 is "commodities not specified", which no one can export under; a repeated code is a bad download
    if (!text || code.startsWith('99') || seen.has(code)) continue;
    seen.add(code);
    out.push({ code, text, parent: String(r.parent ?? '').slice(0, 6) });
  }
  // A code only counts if its heading and chapter are in the list too, so a made-up code added to a bad download is left out
  const have = new Set(out.map((e) => e.code));
  const kept = out.filter((e) => e.code.length === 2 || (have.has(e.code.slice(0, 2)) && (e.code.length === 4 || have.has(e.code.slice(0, 4)))));
  if (kept.filter((e) => e.code.length === 6).length < 4000) throw new SourceError('UN Comtrade', 'The HS code list looks incomplete');
  return kept;
}

/** Common Indonesian product words and the English words the HS list uses */
export const ID_WORDS: Record<string, string> = {
  kopi: 'coffee', teh: 'tea', kakao: 'cocoa', coklat: 'cocoa', cokelat: 'cocoa', beras: 'rice', padi: 'rice', gabah: 'rice',
  mangga: 'mango', manggis: 'mangosteen', pisang: 'bananas', nanas: 'pineapples', durian: 'durians', salak: 'fruit', alpukat: 'avocados',
  pepaya: 'papaws', jeruk: 'citrus', kelapa: 'coconut', kopra: 'copra', sawit: 'palm', minyak: 'oil', gula: 'sugar', aren: 'sugar',
  lada: 'pepper', merica: 'pepper', cengkeh: 'cloves', pala: 'nutmeg', 'kayu manis': 'cinnamon', kayumanis: 'cinnamon', vanili: 'vanilla',
  jahe: 'ginger', kunyit: 'turmeric', kapulaga: 'cardamoms', cabai: 'chillies', cabe: 'chillies', bawang: 'onions', kemiri: 'nuts',
  kacang: 'nuts', beku: 'frozen', kaleng: 'preserved', kalengan: 'preserved', olahan: 'prepared', tempurung: 'shells', iris: 'sliced', potong: 'cut', mentah: 'raw', sangrai: 'roasted', organik: 'organic', mete: 'cashew', 'kacang mete': 'cashew', singkong: 'cassava', ubi: 'potatoes', jagung: 'maize', kedelai: 'soya',
  tepung: 'flour', udang: 'shrimps', ikan: 'fish', tuna: 'tuna', cumi: 'squid', kepiting: 'crabs', rumput: 'seaweeds', 'rumput laut': 'seaweeds',
  karet: 'rubber', kayu: 'wood', rotan: 'rattan', bambu: 'bamboo', arang: 'charcoal', madu: 'honey', sarang: 'nests', walet: 'nests',
  gaharu: 'agarwood', tembakau: 'tobacco', kain: 'fabrics', batik: 'fabrics', kerajinan: 'handicraft', mebel: 'furniture', furnitur: 'furniture',
  sepatu: 'footwear', pakaian: 'apparel', kertas: 'paper', sabun: 'soap', kering: 'dried', segar: 'fresh', bubuk: 'powder', biji: 'beans',
  sayur: 'vegetables', sayuran: 'vegetables', buah: 'fruit', daging: 'meat', ayam: 'poultry', telur: 'eggs', susu: 'milk', keju: 'cheese',
};

const words = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N} ]+/gu, ' ').split(/\s+/).filter((w) => w.length > 1).slice(0, 8);

export interface HsMatch {
  code: string;
  text: string;
  heading: string;
  chapter: string;
  score: number;
}

/** The six-digit codes whose description best matches what was typed, in English or common Indonesian words */
interface IndexRow { m: HsMatch; own: string; lead: string; heading: string; chapter: string; all: string }
// Built once for each downloaded list, so a search only compares text instead of rebuilding 5,613 rows every time
const indexes = new WeakMap<HsEntry[], IndexRow[]>();
function indexOf(list: HsEntry[]): IndexRow[] {
  let rows = indexes.get(list);
  if (rows) return rows;
  const byCode = new Map(list.map((e) => [e.code, e]));
  rows = list.filter((e) => e.code.length === 6).map((e) => {
    const heading = byCode.get(e.code.slice(0, 4))?.text ?? '';
    const chapter = byCode.get(e.code.slice(0, 2))?.text ?? '';
    const own = e.text.toLowerCase();
    return { m: Object.freeze({ code: e.code, text: e.text, heading, chapter, score: 0 }), own, lead: own.split(';')[0]!, heading: heading.toLowerCase(), chapter: chapter.toLowerCase(), all: `${own}|${heading.toLowerCase()}|${chapter.toLowerCase()}` };
  });
  indexes.set(list, rows);
  return rows;
}

/** The six-digit codes whose description best matches what was typed, in English or common Indonesian words */
export function searchHs(list: HsEntry[], query: string, limit = 20): HsMatch[] {
  const q = query.trim().slice(0, 80);
  const leaf = indexOf(list);
  const digits = q.replace(/[\s.]/g, '');
  if (/^\d{2,6}$/.test(digits)) return leaf.filter((r) => r.m.code.startsWith(digits)).slice(0, limit).map((r) => ({ ...r.m }));
  const lower = q.toLowerCase();
  // Two-word Indonesian phrases first, then single words
  let terms = words(lower);
  for (const [k, v] of Object.entries(ID_WORDS)) if (k.includes(' ') && lower.includes(k)) terms = [...terms.filter((t) => !k.split(' ').includes(t)), v];
  terms = [...new Set(terms.map((t) => ID_WORDS[t] ?? t))];
  if (!terms.length) return [];
  const scored: Array<HsMatch & { hits: number }> = [];
  const need = Math.max(1, Math.ceil(terms.length / 2));
  const res = terms.filter((t) => t.replace(/[^\p{L}\p{N}]/gu, '')).map((t) => {
    const w = t.replace(/[^\p{L}\p{N}]/gu, '');
    return { w, word: new RegExp(`\\b${w}`, 'u'), start: new RegExp(`^${w}(?![-\\p{L}])`, 'u'), negated: new RegExp(`\\b(not|nor|excluding|other than) ${w}`, 'u') };
  });
  if (!res.length) return [];
  for (const row of leaf) {
    // A plain text check first skips almost every row before the slower word checks
    if (!res.some((r) => row.all.includes(r.w))) continue;
    const { own, lead, heading, chapter } = row;
    let score = 0;
    let hits = 0;
    let close = false;
    for (const r of res) {
      // "not roasted" is the opposite of what was asked for; the part before the first ";" names the goods
      if (r.word.test(own)) { score += r.negated.test(own) ? 1 : r.start.test(own) ? 8 : r.word.test(lead) ? 5 : 3; hits++; close = true; }
      else if (r.word.test(heading)) { score += 2; hits++; close = true; }
      else if (r.word.test(chapter)) { score += 0.5; hits++; }
    }
    // A word only in the chapter title (like "coffee" in "Coffee, tea, mate and spices") is not enough,
    // and a word Muara doesn't know, like a brand or a place, shouldn't hide everything else
    if (close && hits >= need) scored.push({ ...row.m, score, hits });
  }
  scored.sort((a, b) => b.hits - a.hits || b.score - a.score || a.code.localeCompare(b.code));
  return scored.slice(0, limit).map(({ hits: _h, ...m }) => m);
}
