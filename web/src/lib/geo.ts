/** Map tiles: OpenFreeMap's positron style */
export const MAP_STYLE = 'https://tiles.openfreemap.org/styles/positron';

import type { Shipment } from '../api';
import { daysUntil } from '../format';

export type LonLat = [number, number];

const R = 6371;
const rad = (d: number) => (d * Math.PI) / 180;

export function km(a: LonLat, b: LonLat): number {
  const dLat = rad(b[1] - a[1]);
  const dLon = rad(b[0] - a[0]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Point at fraction f (0..1) of the way along a line, by distance */
export function along(points: LonLat[], f: number): LonLat {
  if (points.length === 0) return [0, 0];
  if (points.length === 1 || f <= 0) return points[0]!;
  const seg: number[] = [];
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    const d = km(points[i - 1]!, points[i]!);
    seg.push(d);
    total += d;
  }
  if (f >= 1 || total === 0) return points[points.length - 1]!;
  let target = total * f;
  for (let i = 0; i < seg.length; i++) {
    const d = seg[i]!;
    if (target <= d) {
      const a = points[i]!;
      const b = points[i + 1]!;
      const t = d === 0 ? 0 : target / d;
      return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    }
    target -= d;
  }
  return points[points.length - 1]!;
}

/** The part of a line up to fraction f, for drawing the trail behind a ship */
export function upTo(points: LonLat[], f: number): LonLat[] {
  if (points.length < 2) return points;
  const end = along(points, f);
  let total = 0;
  const seg: number[] = [];
  for (let i = 1; i < points.length; i++) { const d = km(points[i - 1]!, points[i]!); seg.push(d); total += d; }
  let target = total * Math.max(0, Math.min(1, f));
  const out: LonLat[] = [points[0]!];
  for (let i = 0; i < seg.length; i++) {
    if (target <= seg[i]!) break;
    target -= seg[i]!;
    out.push(points[i + 1]!);
  }
  out.push(end);
  return out;
}

/**
 * How far along the voyage a shipment is, from 0 to 1.
 * Uses the carrier's actual dates when live tracking has them, otherwise your own dates and step.
 */
export function voyageFraction(s: Shipment, route?: LonLat[]): number {
  if (s.live?.position && !s.live.ata && route && route.length > 1) return nearestFraction(route, [s.live.position.lon, s.live.position.lat]);
  const arrived = Boolean(s.live?.ata) || s.step >= 5;
  if (arrived) return 1;
  const left = Boolean(s.live?.atd) || s.step >= 4;
  if (!left) return 0;
  const dep = s.live?.atd ?? s.departure_date;
  const eta = s.live?.eta ?? s.eta_date;
  if (!dep || !eta) return 0.5;
  const a = new Date(dep.length === 10 ? dep + 'T00:00:00' : dep).getTime();
  const b = new Date(eta.length === 10 ? eta + 'T00:00:00' : eta).getTime();
  if (!(b > a)) return 0.5;
  return Math.max(0.02, Math.min(0.98, (Date.now() - a) / (b - a)));
}

export function isLate(s: Shipment): boolean {
  if (s.step >= 5) return false;
  const eta = s.live?.eta ?? s.eta_date;
  if (!eta) return false;
  const d = daysUntil(eta.slice(0, 10));
  if (d !== null && d < 0) return true;
  // Carrier pushed the arrival back by more than a day
  if (s.live?.eta && s.live.originalEta) return new Date(s.live.eta).getTime() - new Date(s.live.originalEta).getTime() > 864e5;
  return false;
}

/** Fraction along a line of the point nearest to `p` (for a ship's real position) */
export function nearestFraction(points: LonLat[], p: LonLat): number {
  let best = 0;
  let bestD = Infinity;
  const N = 400;
  for (let i = 0; i <= N; i++) {
    const q = along(points, i / N);
    // A ship east of the date line can sit on the other copy of the world
    const d = Math.min(km(q, p), km(q, [p[0] + 360, p[1]]), km(q, [p[0] - 360, p[1]]));
    if (d < bestD) { bestD = d; best = i / N; }
  }
  return best;
}
