import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { DemandResponse, MarketDemand } from '../api';
import { ago, money, moneyShort, pct, tonnes } from '../format';
import { useApp, useLoad } from '../state';
import { Banner, Ext, Loading, PageHead, SourceLine } from '../components/ui';

type SortKey = 'value' | 'growth' | 'price' | 'share';

export function DemandPage() {
  const { meta, product, setMarket } = useApp();
  const nav = useNavigate();
  const { data, error } = useLoad<DemandResponse>(`/api/demand?product=${product}`, { pollMs: 4000, shouldPoll: (d) => d.loading });
  const [sort, setSort] = useState<SortKey>('value');
  const [sel, setSel] = useState<string | null>(null);
  const p = meta.products.find((x) => x.id === product)!;

  const rows = useMemo(() => {
    const ms = data?.markets ?? [];
    const val = (m: MarketDemand): number => {
      if (m.state !== 'ready' || !m.latest) return -Infinity;
      if (sort === 'value') return m.latest.valueUsd;
      if (sort === 'growth') return m.growth ?? -Infinity;
      if (sort === 'price') return m.latest.pricePerKg ?? -Infinity;
      return m.latest.indonesiaShare ?? -Infinity;
    };
    return [...ms].sort((a, b) => val(b) - val(a));
  }, [data, sort]);

  const ready = rows.filter((m) => m.state === 'ready');
  const max = Math.max(1, ...ready.map((m) => m.latest!.valueUsd));
  const cur = rows.find((m) => m.iso3 === sel) ?? ready[0] ?? null;
  const done = (data?.markets ?? []).filter((m) => m.state !== 'loading').length;
  const total = data?.markets.length ?? 0;

  const sortBtn = (k: SortKey, label: string) => (
    <th className="r" aria-sort={sort === k ? 'descending' : 'none'}>
      <button className={`thb${sort === k ? ' on' : ''}`} onClick={() => setSort(k)}>{label}</button>
    </th>
  );

  return (
    <div className="pad">
      <PageHead title={`Who buys ${p.name.toLowerCase()}`}>
        How much each country imports of HS {p.hs} ({p.hsLabel}), from UN Comtrade's official trade figures. Countries report once a year, so the newest year is usually last year or the year before.
      </PageHead>
      {error && <Banner tone="bad">{error}</Banner>}
      {!data && !error && <Loading>Asking UN Comtrade</Loading>}
      {data?.loading && (
        <Banner>Loading country {done} of {total} from UN Comtrade. The free service allows about one request a second, so the first load of a product takes a minute or two. After that it's saved.</Banner>
      )}
      {data && (
        <div className="split wt">
          <div className="panel scroll">
            <table>
              <thead>
                <tr>
                  <th>Country</th>
                  {sortBtn('value', 'Imports a year')}
                  {sortBtn('growth', 'Change')}
                  {sortBtn('price', 'Price per kg')}
                  {sortBtn('share', 'From Indonesia')}
                  <th className="hide-s">Trend</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((m) => (
                  <tr key={m.iso3} aria-selected={cur?.iso3 === m.iso3} onClick={() => m.state === 'ready' && setSel(m.iso3)}>
                    <td className="nw">
                      <button className="rb" onClick={(e) => { e.stopPropagation(); if (m.state === 'ready') setSel(m.iso3); }} disabled={m.state !== 'ready'}>{m.name}</button>
                      {m.state === 'ready' && m.latest && <span className="faint"> {m.latest.year}</span>}
                    </td>
                    {m.state === 'ready' && m.latest ? (
                      <>
                        <td className="r">
                          <div className="vbar"><span>{moneyShort(m.latest.valueUsd)}</span><span className="mbar"><i style={{ width: `${(m.latest.valueUsd / max) * 100}%` }} /></span></div>
                        </td>
                        <td className={`r${(m.growth ?? 0) < 0 ? ' late' : (m.growth ?? 0) > 0 ? ' ok' : ''}`}>{pct(m.growth, 0, true)}</td>
                        <td className="r">{m.latest.pricePerKg ? money(m.latest.pricePerKg, 2) : '–'}</td>
                        <td className="r">{pct(m.latest.indonesiaShare, m.latest.indonesiaShare && m.latest.indonesiaShare < 0.01 ? 1 : 0)}</td>
                        <td className="hide-s"><Spark series={m.series ?? []} /></td>
                      </>
                    ) : (
                      <td colSpan={5} className="mute">{m.state === 'loading' ? 'Loading' : m.message}</td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {cur && cur.latest ? (
            <MarketCard m={cur} onRules={() => { setMarket(cur.iso3); nav('/rules'); }} onBuyers={() => { setMarket(cur.iso3); nav('/buyers'); }} />
          ) : (
            <div className="panel side mute">{data.loading ? 'The first country shows here as soon as it loads.' : 'No country has figures for this product yet.'}</div>
          )}
        </div>
      )}
      <SourceLine>
        Source: <Ext href="https://comtradeplus.un.org">UN Comtrade</Ext>, imports reported by each country (all suppliers). Change compares the newest year with the one before. Price per kg is value divided by reported weight, so it is an average across all grades.
      </SourceLine>
    </div>
  );
}

function MarketCard({ m, onRules, onBuyers }: { m: MarketDemand; onRules: () => void; onBuyers: () => void }) {
  const l = m.latest!;
  const f = m.forecast;
  return (
    <section className="panel side" aria-labelledby="mc-h">
      <h2 id="mc-h">{m.name}</h2>
      <p className="mute">Imports in {l.year}, all suppliers</p>
      <div className="figs">
        <div><p className="num">{moneyShort(l.valueUsd)}</p><span>Bought in {l.year}</span></div>
        <div><p className="num">{tonnes(l.weightKg)}</p><span>Weight</span></div>
        <div><p className="num">{pct(l.indonesiaShare, l.indonesiaShare && l.indonesiaShare < 0.01 ? 1 : 0)}</p><span>From Indonesia</span></div>
      </div>
      <Chart series={m.series ?? []} forecast={f ?? null} />
      {f ? (
        <p className="mute">
          If the trend holds, about <b className="ink">{moneyShort(f.value)}</b> in {f.year}, likely between {moneyShort(f.low)} and {moneyShort(f.high)}. This is a straight-line trend from {(m.series ?? []).length} years, not a promise.
        </p>
      ) : (
        <p className="mute">Not enough years to show a trend.</p>
      )}
      <h3 className="mt">Biggest suppliers</h3>
      <ul className="checks">
        {l.topPartnerNames.map((t) => (
          <li key={t.name}><span>{t.name}</span><b>{pct(t.share)}</b></li>
        ))}
      </ul>
      <div className="acts">
        <button className="btn" onClick={onRules}>Rules for {m.name}</button>
        <button className="btn s" onClick={onBuyers}>Find buyers</button>
      </div>
      {m.sourceUrl && <p className="faint mt">Checked {ago(m.fetchedAt)}. <Ext href="https://comtradeplus.un.org/TradeFlow">Open UN Comtrade</Ext></p>}
    </section>
  );
}

function Spark({ series }: { series: Array<{ year: number; valueUsd: number }> }) {
  if (series.length < 2) return <span className="faint">–</span>;
  const vs = series.map((s) => s.valueUsd);
  const lo = Math.min(...vs);
  const hi = Math.max(...vs);
  const pts = series.map((s, i) => `${(i / (series.length - 1)) * 92 + 2},${22 - ((s.valueUsd - lo) / (hi - lo || 1)) * 18}`).join(' ');
  return (
    <svg className="spark" viewBox="0 0 96 24" role="img" aria-label={`From ${moneyShort(vs[0]!)} in ${series[0]!.year} to ${moneyShort(vs[vs.length - 1]!)} in ${series[series.length - 1]!.year}`}>
      <polyline points={pts} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

function Chart({ series, forecast }: { series: Array<{ year: number; valueUsd: number }>; forecast: { year: number; value: number; low: number; high: number } | null }) {
  if (series.length === 0) return null;
  const W = 420;
  const H = 200;
  const pad = { l: 8, r: 8, t: 14, b: 26 };
  const cols = [...series.map((s) => ({ year: s.year, v: s.valueUsd, f: false })), ...(forecast ? [{ year: forecast.year, v: forecast.value, f: true }] : [])];
  const top = Math.max(...cols.map((c) => c.v), forecast?.high ?? 0) * 1.08 || 1;
  const bw = (W - pad.l - pad.r) / cols.length;
  const y = (v: number) => pad.t + (H - pad.t - pad.b) * (1 - v / top);
  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Imports by year${forecast ? `, with a trend estimate for ${forecast.year}` : ''}`}>
      <line x1={pad.l} x2={W - pad.r} y1={H - pad.b} y2={H - pad.b} stroke="var(--line2)" />
      {cols.map((c, i) => {
        const x = pad.l + i * bw + bw * 0.18;
        const w = bw * 0.64;
        return (
          <g key={c.year}>
            <rect x={x} y={y(c.v)} width={w} height={H - pad.b - y(c.v)} rx={3}
              fill={c.f ? 'none' : i === series.length - 1 ? 'var(--acc)' : 'var(--s3)'}
              stroke={c.f ? 'var(--acc)' : 'none'} strokeDasharray={c.f ? '3 3' : undefined} strokeWidth={1.5} />
            {c.f && forecast && (
              <line x1={x + w / 2} x2={x + w / 2} y1={y(forecast.high)} y2={y(Math.max(0, forecast.low))} stroke="var(--acc)" strokeWidth={1.5} />
            )}
            <text x={x + w / 2} y={H - 8} textAnchor="middle" fontSize="12" fill="var(--ink2)">{c.f ? `${c.year}*` : c.year}</text>
            <text x={x + w / 2} y={y(c.f && forecast ? forecast.high : c.v) - 5} textAnchor="middle" fontSize="11" fill="var(--ink2)">{moneyShort(c.v)}</text>
          </g>
        );
      })}
    </svg>
  );
}
