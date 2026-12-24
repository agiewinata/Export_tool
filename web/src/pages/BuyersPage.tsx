import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, type Business, type BuyersResponse } from '../api';
import { ago } from '../format';
import { useApp, useLoad } from '../state';
import { Banner, Empty, Ext, Loading, PageHead, SourceLine } from '../components/ui';
import { TrustPanel } from '../components/TrustPanel';

function initials(name: string): string {
  const w = name.replace(/[^\p{L}\p{N} ]/gu, '').trim().split(/\s+/);
  return ((w[0]?.[0] ?? '') + (w[1]?.[0] ?? '')).toUpperCase() || '?';
}

function csv(rows: Business[]): string {
  const q = (s: string) => `"${s.replace(/"/g, '""')}"`;
  const head = ['Name', 'Kind', 'City', 'Address', 'Phone', 'Email', 'Website', 'OpenStreetMap'];
  return [head, ...rows.map((b) => [b.name, b.kind, b.city, b.address, b.phone, b.email, b.website, b.osmUrl])].map((r) => r.map(q).join(',')).join('\r\n');
}

export function BuyersPage() {
  const { meta, product, market, toast } = useApp();
  const nav = useNavigate();
  const { data, error, loading, reload } = useLoad<BuyersResponse>(`/api/buyers?product=${product}&market=${market}`);
  const [q, setQ] = useState('');
  const [onlyContact, setOnlyContact] = useState(true);
  const [sel, setSel] = useState<string | null>(null);
  const p = meta.products.find((x) => x.id === product)!;
  const m = meta.markets.find((x) => x.iso3 === market)!;

  const rows = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (data?.buyers ?? []).filter((b) => (!onlyContact || b.hasContact) && (!t || `${b.name} ${b.city} ${b.kind}`.toLowerCase().includes(t)));
  }, [data, q, onlyContact]);
  const cur = rows.find((b) => b.id === sel) ?? rows[0] ?? null;

  async function addDeal(b: Business) {
    try {
      await api('/api/deals', {
        method: 'POST',
        body: { buyer: b.name, buyer_country: market, contact: [b.email, b.phone, b.website].filter(Boolean).join(' · '), product, stage: 0, next_step: 'Send first message' },
      });
      toast(`${b.name} added to Deals`);
    } catch (e) {
      toast((e as Error).message);
    }
  }

  function download() {
    const blob = new Blob(['\ufeff' + csv(rows)], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `buyers-${product}-${m.iso2.toLowerCase()}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  return (
    <div className="pad">
      <PageHead title={`${p.name} businesses in ${m.name}`} actions={rows.length > 0 && <button className="btn s" onClick={download}>Download list</button>}>
        Roasters, wholesalers, importers and shops listed on OpenStreetMap, with whatever contact details they have published. These are business listings, so check each one before you send samples.
      </PageHead>
      {error && <Banner tone="bad">OpenStreetMap did not answer: {error} <button className="linkbtn" onClick={reload}>Try again</button></Banner>}
      {loading && !data && <Loading>Searching OpenStreetMap. Big countries can take up to a minute.</Loading>}
      {data && (
        <>
          <div className="filters">
            <label className="search">
              <span className="sr">Search businesses</span>
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name or city" />
            </label>
            <label className="tick">
              <input type="checkbox" checked={onlyContact} onChange={(e) => setOnlyContact(e.target.checked)} />
              Only ones with contact details
            </label>
            <span className="faint">{rows.length} of {data.buyers.length}</span>
          </div>
          {rows.length === 0 ? (
            <Empty title="No matches">
              {data.buyers.length === 0
                ? `OpenStreetMap has no ${p.name.toLowerCase()} businesses tagged in ${m.name} yet. Try another market, or look at the Demand page for where Indonesia already sells.`
                : 'Clear the search or show businesses without contact details.'}
            </Empty>
          ) : (
            <div className="split wt">
              <div className="panel scroll">
                <table>
                  <thead><tr><th>Name</th><th>Kind</th><th className="hide-s">City</th><th>Contact</th></tr></thead>
                  <tbody>
                    {rows.slice(0, 400).map((b) => (
                      <tr key={b.id} aria-selected={cur?.id === b.id} onClick={() => setSel(b.id)}>
                        <td><button className="rb" onClick={(e) => { e.stopPropagation(); setSel(b.id); }}>{b.name}</button></td>
                        <td className="mute">{b.kind}</td>
                        <td className="hide-s mute">{b.city || '–'}</td>
                        <td className="mute">{[b.email && 'Email', b.phone && 'Phone', b.website && 'Web'].filter(Boolean).join(', ') || '–'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {cur && (
                <section className="panel bdet" aria-labelledby="bd-h">
                  <div className="co">
                    <span className="mono" aria-hidden="true">{initials(cur.name)}</span>
                    <div><h2 id="bd-h">{cur.name}</h2><p className="mute">{cur.kind}{cur.city ? `, ${cur.city}` : ''}</p></div>
                  </div>
                  <div className="contact">
                    {cur.address && <p>{cur.address}</p>}
                    {cur.email && <a href={`mailto:${cur.email}`}>{cur.email}</a>}
                    {cur.phone && <a href={`tel:${cur.phone.replace(/[^+\d]/g, '')}`}>{cur.phone}</a>}
                    {cur.website && <Ext href={cur.website}>{cur.website.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')}</Ext>}
                    {!cur.hasContact && <p className="mute">No contact details published. Search the name online, or visit if you're in {m.name}.</p>}
                  </div>
                  <div className="acts">
                    <button className="btn" onClick={() => addDeal(cur)}>Add to Deals</button>
                    <button className="btn s" onClick={() => nav('/deals')}>Open Deals</button>
                  </div>
                  <p className="faint mt"><Ext href={cur.osmUrl}>See this listing on OpenStreetMap</Ext></p>
                  <TrustPanel key={cur.id} name={cur.name} country={market} website={cur.website} email={cur.email} />
                </section>
              )}
            </div>
          )}
          <SourceLine>
            Data © <Ext href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</Ext>, searched {ago(data.fetchedAt)} and saved for a week. Only businesses that chose to publish details are shown.
          </SourceLine>
        </>
      )}
    </div>
  );
}
