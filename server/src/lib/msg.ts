// Messages the server writes for people (alerts, buyer checks) are kept as an
// English template plus values, so they can be shown in English or Bahasa
// Indonesia. {name} in the template is filled from the values.

import { ID, type Lang } from '../data/id.js';

export type Var = string | number | { date: string } | { month: string } | { tr: string } | { msg: Msg };
export interface Msg { t: string; v?: Record<string, Var> }

export const msg = (t: string, v?: Record<string, Var>): Msg => (v ? { t, v } : { t });

const LOCALE: Record<Lang, string> = { en: 'en-GB', id: 'id-ID' };
const NUM: Record<Lang, string> = { en: 'en-US', id: 'id-ID' };

function fmtVar(v: Var, lang: Lang): string {
  if (typeof v === 'number') return v.toLocaleString(NUM[lang]);
  if (typeof v === 'string') return v;
  if ('tr' in v) return lang === 'id' ? (ID[v.tr] ?? v.tr) : v.tr;
  if ('msg' in v) return render(v.msg, lang);
  const iso = 'date' in v ? v.date : v.month;
  const d = new Date(iso.length === 10 ? iso + 'T00:00:00Z' : iso);
  if (Number.isNaN(d.getTime())) return iso;
  return 'date' in v
    ? d.toLocaleDateString(LOCALE[lang], { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
    : d.toLocaleDateString(LOCALE[lang], { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

export function render(m: Msg, lang: Lang = 'en'): string {
  const text = lang === 'id' ? (ID[m.t] ?? m.t) : m.t;
  return text.replace(/\{(\w+)\}/g, (_: string, k: string) => (m.v && k in m.v ? fmtVar(m.v[k]!, lang) : `{${k}}`));
}
