// A plain trend forecast: fit a straight line to the logarithm of yearly
// values (so growth is a steady percentage), then project one year ahead with
// a range based on how far the past years strayed from the line.

export interface Point {
  year: number;
  value: number;
}

export interface Forecast {
  year: number;
  value: number;
  low: number;
  high: number;
  /** Average yearly growth the trend implies, as a fraction */
  trendGrowth: number;
  method: string;
}

export function forecastNextYear(points: Point[]): Forecast | null {
  const pts = points.filter((p) => p.value > 0).sort((a, b) => a.year - b.year);
  if (pts.length < 2) return null;
  const last = pts[pts.length - 1]!;
  const next = last.year + 1;

  if (pts.length === 2) {
    const g = pts[1]!.value / pts[0]!.value - 1;
    const value = last.value * (1 + g);
    const spread = Math.abs(value - last.value);
    return { year: next, value, low: Math.max(0, value - spread), high: value + spread, trendGrowth: g, method: 'Growth of the last year repeated' };
  }

  const xs = pts.map((p) => p.year);
  const ys = pts.map((p) => Math.log(p.value));
  const n = pts.length;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let sxx = 0;
  let sxy = 0;
  for (let i = 0; i < n; i++) {
    sxx += (xs[i]! - mx) ** 2;
    sxy += (xs[i]! - mx) * (ys[i]! - my);
  }
  const slope = sxx ? sxy / sxx : 0;
  const intercept = my - slope * mx;
  let sse = 0;
  for (let i = 0; i < n; i++) sse += (ys[i]! - (intercept + slope * xs[i]!)) ** 2;
  const se = Math.sqrt(sse / Math.max(1, n - 2)) * Math.sqrt(1 + 1 / n + (next - mx) ** 2 / (sxx || 1));
  const pred = intercept + slope * next;
  const z = 1.645; // about a 90% range
  return {
    year: next,
    value: Math.exp(pred),
    low: Math.exp(pred - z * se),
    high: Math.exp(pred + z * se),
    trendGrowth: Math.exp(slope) - 1,
    method: `Trend of the last ${n} years`,
  };
}
