import { locale, numLocale, t } from './i18n';

export const fmt = (n: number, d = 0) => n.toLocaleString(numLocale(), { maximumFractionDigits: d, minimumFractionDigits: d });

export function money(n: number, d = 0): string {
  return (n < 0 ? '−$' : '$') + fmt(Math.abs(n), d);
}

/** $1.2m, $340k */
export function moneyShort(n: number): string {
  const a = Math.abs(n);
  if (a >= 1e9) return t('${v}bn', { v: fmt(n / 1e9, 1) });
  if (a >= 1e6) return t('${v}m', { v: fmt(n / 1e6, a >= 1e8 ? 0 : 1) });
  if (a >= 1e3) return t('${v}k', { v: fmt(n / 1e3, 0) });
  return `$${fmt(n, 0)}`;
}

export const idr = (n: number) => (n < 0 ? '−' : '') + 'Rp ' + fmt(Math.abs(n));

export function pct(f: number | null | undefined, d = 0, sign = false): string {
  if (f === null || f === undefined || !Number.isFinite(f)) return '–';
  const v = f * 100;
  return `${sign && v > 0 ? '+' : ''}${fmt(v, d)}%`;
}

export function tonnes(kg: number | null | undefined): string {
  if (!kg) return '–';
  if (kg >= 1e9) return t('{v}m t', { v: fmt(kg / 1e9, 1) });
  if (kg >= 1e6) return t('{v}k t', { v: fmt(kg / 1e6, kg >= 1e8 ? 0 : 1) });
  return `${fmt(kg / 1000, kg < 1e4 ? 1 : 0)} t`;
}

/** Local date from a YYYY-MM-DD or ISO string */
export function day(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso.length === 10 ? iso + 'T00:00:00' : iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(locale(), { day: 'numeric', month: 'short', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
}

/** 24 December 2026 */
export function longDay(iso?: string | null): string {
  const d = iso ? new Date(iso.length === 10 ? iso + 'T00:00:00' : iso) : new Date();
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(locale(), { day: 'numeric', month: 'long', year: 'numeric' });
}

/** Nov 2026 */
export function monthYear(iso: string): string {
  const d = new Date(iso.length === 10 ? iso + 'T00:00:00' : iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(locale(), { month: 'short', year: 'numeric' });
}

export function ago(ms: number | null | undefined): string {
  if (!ms) return t('never');
  const s = Math.round((Date.now() - ms) / 1000);
  if (s < 90) return t('just now');
  const m = Math.round(s / 60);
  if (m < 90) return t('{n} min ago', { n: m });
  const h = Math.round(m / 60);
  if (h < 36) return t('{n} h ago', { n: h });
  return t('{n} days ago', { n: Math.round(h / 24) });
}

/** Days from today to a date, rounded */
export function daysUntil(iso: string): number | null {
  if (!iso) return null;
  const d = new Date(iso.length === 10 ? iso + 'T00:00:00' : iso);
  if (Number.isNaN(d.getTime())) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.round((d.getTime() - today.getTime()) / 864e5);
}

/** A product's name inside a sentence: built-in names read as ordinary words, your own keep the capitals you typed */
export function inSentence(p: { name: string; custom?: boolean }): string {
  return p.custom ? p.name : p.name.toLowerCase();
}
