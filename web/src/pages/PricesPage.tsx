import { useApp, useLoad } from '../state';
import type { PricesResponse, PriceSummary, Rates } from '../api';
import { ago, fmt, money, pct } from '../format';
import { Banner, Empty, Ext, Loading, PageHead, SourceLine } from '../components/ui';

const month = (iso: string) => new Date(iso + 'T00:00:00').toLocaleDateString('en-GB', { month: 'short', year: 'numeric' });

export function PricesPage() {
  const { meta, product } = useApp();
  const { data, error, loading } = useLoad<PricesResponse>(`/api/prices?product=${product}`);
  const fx = useLoad<Rates>('/api/fx');
  const p = meta.products.find((x) => x.id === product)!;
  const idr = fx.data?.rates.IDR;

  return (
    <div className="pad">
      <PageHead title={`World prices for ${p.name.toLowerCase()}`}>
        The benchmark prices traders quote against, from the IMF, updated once a month. Use them to see whether your offer is high or low.
      </PageHead>
      {error && <Banner tone="bad">{error}</Banner>}
      {loading && !data && <Loading>Getting prices</Loading>}
      {data?.errors.map((e) => <Banner key={e.id} tone="bad">{e.label}: {e.message}</Banner>)}
      {data && data.series.length === 0 && data.errors.length === 0 && (
        <Empty title={`No world benchmark for ${p.name.toLowerCase()}`}>The IMF publishes monthly benchmarks for coffee, cocoa and rice. For {p.name.toLowerCase()}, the average import price on the Demand page is the best guide.</Empty>
      )}
      <div className="pgrid">
        {data?.series.map((s) => <PriceCard key={s.id} s={s} idr={idr} />)}
      </div>
      <SourceLine>
        Source: International Monetary Fund, Primary Commodity Prices, through <Ext href="https://fred.stlouisfed.org">FRED</Ext>. These are monthly averages of world benchmark prices, not daily market prices. Rupiah at the latest European Central Bank rate.
      </SourceLine>
    </div>
  );
}

function PriceCard({ s, idr }: { s: PriceSummary; idr?: number }) {
  const h = s.history;
  const W = 420, H = 150, pad = 6;
  const lo = Math.min(...h.map((x) => x.perKg));
  const hi = Math.max(...h.map((x) => x.perKg));
  const x = (i: number) => pad + (i / Math.max(1, h.length - 1)) * (W - pad * 2);
  const y = (v: number) => 20 + (1 - (v - lo) / (hi - lo || 1)) * (H - 20 - 22);
  const line = h.map((pt, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(pt.perKg).toFixed(1)}`).join(' ');
  return (
    <section className="panel pp" aria-labelledby={`pc-${s.id}`}>
      <h2 id={`pc-${s.id}`}>{s.label}</h2>
      <p className="faint">{s.note}</p>
      <div className="figs">
        <div><p className="num">{money(s.latestPerKg, 2)}</p><span>per kg, {month(s.latest.date)}</span></div>
        <div><p className={`num${(s.change1m ?? 0) < 0 ? ' late' : (s.change1m ?? 0) > 0 ? ' ok' : ''}`}>{pct(s.change1m, 1, true)}</p><span>from the month before</span></div>
        <div><p className="num">{pct(s.change12m, 0, true)}</p><span>from a year before</span></div>
      </div>
      {h.length > 1 && (
        <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${s.label} per kg over the last ${h.length} months, from ${money(h[0]!.perKg, 2)} to ${money(s.latestPerKg, 2)}`}>
          <path d={line} fill="none" stroke="var(--acc)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
          <circle cx={x(h.length - 1)} cy={y(s.latestPerKg)} r="3.5" fill="var(--acc)" />
          <text x={pad} y={H - 2} fontSize="11" fill="var(--ink3)">{month(h[0]!.date)}</text>
          <text x={W - pad} y={H - 2} fontSize="11" fill="var(--ink3)" textAnchor="end">{month(s.latest.date)}</text>
          <text x={pad} y={12} fontSize="11" fill="var(--ink3)">High {money(hi, 2)}</text>
        </svg>
      )}
      <p className="faint">
        {fmt(s.latest.value, 2)} {s.unitLabel}{idr ? `, about Rp ${fmt(s.latestPerKg * idr)} per kg` : ''}. Checked {ago(s.fetchedAt)}{s.fresh ? '' : ', the last good copy'}. <Ext href={s.sourceUrl}>See it on FRED</Ext>
      </p>
    </section>
  );
}
