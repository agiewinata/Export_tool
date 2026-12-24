import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, type RuleItem, type RulesResponse } from '../api';
import { ago, day, fmt } from '../format';
import { useApp, useLoad } from '../state';
import { Banner, Ext, Loading, PageHead, SourceLine } from '../components/ui';

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** Ticks saved on the server, so they stay when you come back on another device */
export function useChecklist(prefix: string) {
  const { toast } = useApp();
  const [ticks, setTicks] = useState<Record<string, boolean>>({});
  useEffect(() => {
    let alive = true;
    api<{ ticks: Record<string, boolean> }>(`/api/checklist?prefix=${encodeURIComponent(prefix)}`).then((r) => alive && setTicks(r.ticks), () => {});
    return () => { alive = false; };
  }, [prefix]);
  const toggle = (key: string, done: boolean) => {
    setTicks((t) => ({ ...t, [key]: done }));
    api('/api/checklist', { method: 'PUT', body: { key, done } }).catch((e) => {
      setTicks((t) => ({ ...t, [key]: !done }));
      toast((e as Error).message);
    });
  };
  return { ticks, toggle };
}

export function RulesPage() {
  const { meta, product, market } = useApp();
  const nav = useNavigate();
  const { data, error, loading } = useLoad<RulesResponse>(`/api/rules?product=${product}&market=${market}`);
  const p = meta.products.find((x) => x.id === product)!;
  const m = meta.markets.find((x) => x.iso3 === market)!;
  const out = useChecklist(`${product}:IDN:`);
  const inn = useChecklist(`${product}:${market}:`);

  const all = data ? [...data.indonesia.map((r) => out.ticks[`${product}:IDN:${slug(r.title)}`]), ...data.destination.map((r) => inn.ticks[`${product}:${market}:${slug(r.title)}`])] : [];
  const doneCount = all.filter(Boolean).length;

  return (
    <div className="pad">
      <PageHead title={`Selling ${p.name.toLowerCase()} to ${m.name}`} actions={<button className="btn s" onClick={() => nav('/costs')}>Work out landed cost</button>}>
        The import tariff comes live from the World Bank. The papers list is checked by hand against each agency's own site, and every item links to the agency that has the final word.
      </PageHead>
      {error && <Banner tone="bad">{error}</Banner>}
      {loading && !data && <Loading>Checking the tariff with the World Bank</Loading>}
      {data && (
        <>
          <dl className="facts wide">
            <div>
              <dt>Import tariff in {m.name}</dt>
              {data.tariff ? (
                <dd>
                  <b>{fmt(data.tariff.rate, data.tariff.rate % 1 ? 2 : 0)}%</b> standard rate, {data.tariff.year}
                  {data.tariff.max !== null && data.tariff.min !== null && data.tariff.max !== data.tariff.min && <span className="faint"> ({fmt(data.tariff.min, 1)}% to {fmt(data.tariff.max, 1)}% across {data.tariff.lines} product lines)</span>}
                </dd>
              ) : (
                <dd className="mute">{data.tariffError || 'Not available'}</dd>
              )}
            </div>
            <div>
              <dt>Lower rate with</dt>
              <dd><b>{data.originForm}</b> <span className="faint">{data.originAgreement}</span></dd>
            </div>
            <div>
              <dt>Tax at import</dt>
              <dd>{data.importTax ? <><b>{data.importTax.rate}</b> {data.importTax.label}</> : <span className="mute">Check with the buyer's customs broker</span>}</dd>
            </div>
          </dl>
          {data.tariff && (
            <p className="faint" style={{ marginTop: -14, marginBottom: 20 }}>
              The standard rate is what countries charge any member of the World Trade Organization. With a {data.originForm} certificate from Indonesia the rate can be lower, often zero{data.asean ? ' inside ASEAN' : ''}. Your buyer's broker confirms the final rate. Checked {ago(data.tariff.fetchedAt)}, <Ext href={data.tariff.url}>see the World Bank figure</Ext>.
            </p>
          )}
          {data.exportNote && <Banner tone="warn">{data.exportNote}</Banner>}

          <div className="progline">
            <span className="mbar"><i style={{ width: `${all.length ? (doneCount / all.length) * 100 : 0}%` }} /></span>
            <span className="faint">{doneCount} of {all.length} ready</span>
          </div>

          <div className="two">
            <Checklist title="Before it leaves Indonesia" items={data.indonesia} prefix={`${product}:IDN:`} state={out} />
            <Checklist title={`Before ${m.name} lets it in`} items={data.destination} prefix={`${product}:${market}:`} state={inn} />
          </div>

          <section className="panel mt2">
            <div className="ph"><h2>Rule changes</h2></div>
            <p className="pp">
              Countries tell the World Trade Organization before they change food safety or product rules. ePing collects these notices. Sign up there with your product and markets to get an email when {m.name} plans a change.
            </p>
            <div className="pp acts" style={{ marginTop: 0 }}><a className="btn s" href={data.epingUrl} target="_blank" rel="noreferrer noopener">Open ePing</a></div>
          </section>
          <SourceLine>
            Tariff from <Ext href="https://wits.worldbank.org">World Bank WITS</Ext> (UNCTAD TRAINS data). Papers list checked on {day(data.reviewed)}. Rules change, so open each agency link before you ship.
          </SourceLine>
        </>
      )}
    </div>
  );
}

function Checklist({ title, items, prefix, state }: { title: string; items: RuleItem[]; prefix: string; state: ReturnType<typeof useChecklist> }) {
  const done = items.filter((r) => state.ticks[prefix + slug(r.title)]).length;
  return (
    <section className="panel">
      <div className="ph"><h2>{title}</h2><span className="faint">{done} of {items.length}</span></div>
      <ul className="ck">
        {items.map((r) => {
          const key = prefix + slug(r.title);
          return (
            <li key={key}>
              <label>
                <input type="checkbox" checked={Boolean(state.ticks[key])} onChange={(e) => state.toggle(key, e.target.checked)} />
                <span>
                  <b>{r.title}</b>
                  <small>{r.detail}</small>
                  {r.link && <small><Ext href={r.link.url}>{r.link.label}</Ext></small>}
                </span>
                <em>{r.who === 'you' ? 'You' : 'Buyer'}</em>
              </label>
            </li>
          );
        })}
      </ul>
    </section>
  );
}


