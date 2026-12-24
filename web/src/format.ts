export const fmt = (n: number, d = 0) => n.toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: d });

export function money(n: number, d = 0): string {
  return (n < 0 ? '−$' : '$') + fmt(Math.abs(n), d);
}

/** $1.2m, $340k */
export function moneyShort(n: number): string {
  const a = Math.abs(n);
  if (a >= 1e9) return `$${fmt(n / 1e9, 1)}bn`;
  if (a >= 1e6) return `$${fmt(n / 1e6, a >= 1e8 ? 0 : 1)}m`;
  if (a >= 1e3) return `$${fmt(n / 1e3, 0)}k`;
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
  if (kg >= 1e9) return `${fmt(kg / 1e9, 1)}m t`;
  if (kg >= 1e6) return `${fmt(kg / 1e6, kg >= 1e8 ? 0 : 1)}k t`;
  return `${fmt(kg / 1000, kg < 1e4 ? 1 : 0)} t`;
}

/** Local date from a YYYY-MM-DD or ISO string */
export function day(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso.length === 10 ? iso + 'T00:00:00' : iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
}

export function ago(ms: number | null | undefined): string {
  if (!ms) return 'never';
  const s = Math.round((Date.now() - ms) / 1000);
  if (s < 90) return 'just now';
  const m = Math.round(s / 60);
  if (m < 90) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 36) return `${h} h ago`;
  return `${Math.round(h / 24)} days ago`;
}

/** Days from today to a date, rounded */
export function daysUntil(iso: string): number | null {
  if (!iso) return null;
  const d = new Date(iso.length === 10 ? iso + 'T00:00:00' : iso);
  if (Number.isNaN(d.getTime())) return null;
  const t = new Date();
  t.setHours(0, 0, 0, 0);
  return Math.round((d.getTime() - t.getTime()) / 864e5);
}
