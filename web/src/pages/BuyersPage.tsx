import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, type Business, type BuyersResponse } from '../api';
import { ago } from '../format';
import { useApp, useLoad } from '../state';
import { Banner, Empty, Ext, Loading, PageHead, SourceLine } from '../components/ui';
import { TrustPanel } from '../components/TrustPanel';
import { RegisteredList } from '../components/RegisteredList';
import { t } from '../i18n';

function initials(name: string): string {
  const w = name.replace(/[^\p{L}\p{N} ]/gu, '').trim().split(/\s+/);
  return ((w[0]?.[0] ?? '') + (w[1]?.[0] ?? '')).toUpperCase() || '?';
}

function csv(rows: Business[]): string {
  // A cell that starts with = + - @ would run as a formula in Excel or Sheets, so it gets a ' in front
  const q = (s: string) => `"${(/^[=+\-@\t\r]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`;
  const head = ['Name', 'Kind', 'City', 'Address', 'Phone', 'Email', 'Website', 'OpenStreetMap'];
  return [head, ...rows.map((b) => [b.name, b.kind, b.city, b.address, b.phone, b.email, b.website, b.osmUrl])].map((r) => r.map(q).join(',')).join('\r\n');
}

export function BuyersPage() {
  const { meta, product, market, toast } = useApp();
  const nav = useNavigate();
  const [view, setView] = useState<'map' | 'register'>('map');
  const reg = market === 'SGP' && view === 'register';
  const { data, error, loading, reload } = useLoad<BuyersResponse>(reg ? null : `/api/buyers?product=${product}&market=${market}`);
  const [q, setQ] = useState('');
  const [onlyContact, setOnlyContact] = useState(true);
  const [sel, setSel] = useState<string | null>(null);
  const p = meta.products.find((x) => x.id === product)!;
  const m = meta.markets.find((x) => x.iso3 === market)!;

  const rows = useMemo(() => {
    const w = q.trim().toLowerCase();
    return (data?.buyers ?? []).filter((b) => (!onlyContact || b.hasContact) && (!w || `${b.name} ${b.city} ${b.kind} ${t(b.kind)}`.toLowerCase().includes(w)));
  }, [data, q, onlyContact]);
  const cur = rows.find((b) => b.id === sel) ?? rows[0] ?? null;

  async function addDeal(b: Business) {
    try {
      await api('/api/deals', {
        method: 'POST',
        body: { buyer: b.name, buyer_country: market, contact: [b.email, b.phone, b.website].filter(Boolean).join(' · '), product, stage: 0, next_step: t('Send first message') },
      });
      toast(t('{name} added to Deals', { name: b.name }));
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
      <PageHead title={t('{product} businesses in {market}', { product: p.name, market: m.name })} actions={!reg && rows.length > 0 && <button className="btn s" onClick={download}>{t('Download list')}</button>}>
        {reg
          ? t('Companies in the Singapore company register whose main registered business is trading {product}. Every one is a live company, but the register has no email or phone, so look each one up before you write.', { product: p.name.toLowerCase() })
          : t('Roasters, wholesalers, importers and shops listed on OpenStreetMap, with whatever contact details they have published. These are business listings, so check each one before you send samples.')}
      </PageHead>
      {market === 'SGP' && (
        <div className="tabs wfit" role="group" aria-label={t('Where the list comes from')}>
          <button aria-pressed={!reg} onClick={() => setView('map')}>{t('Businesses on the map')}</button>
          <button aria-pressed={reg} onClick={() => setView('register')}>{t('Registered traders')}</button>
        </div>
      )}
      {reg && <RegisteredList />}
      {!reg && error && <Banner tone="bad">{t('OpenStreetMap did not answer:')} {error} <button className="linkbtn" onClick={reload}>{t('Try again')}</button></Banner>}
      {!reg && loading && !data && <Loading>{t('Searching OpenStreetMap. Big countries can take up to a minute.')}</Loading>}
      {!reg && data && (
        <>
          <div className="filters">
            <label className="search">
              <span className="sr">{t('Search businesses')}</span>
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Search by name or city')} />
            </label>
            <label className="tick">
              <input type="checkbox" checked={onlyContact} onChange={(e) => setOnlyContact(e.target.checked)} />
              {t('Only ones with contact details')}
            </label>
            <span className="faint">{t('{n} of {total}', { n: rows.length, total: data.buyers.length })}</span>
          </div>
          {rows.length === 0 ? (
            <Empty title={t('No matches')}>
              {data.buyers.length === 0
                ? t('OpenStreetMap has no {product} businesses tagged in {market} yet. Try another market, or look at the Demand page for where Indonesia already sells.', { product: p.name.toLowerCase(), market: m.name })
                : t('Clear the search or show businesses without contact details.')}
            </Empty>
          ) : (
            <div className="split wt">
              <div className="panel scroll">
                <table>
                  <thead><tr><th>{t('Name')}</th><th>{t('Kind')}</th><th className="hide-s">{t('City')}</th><th>{t('Contact')}</th></tr></thead>
                  <tbody>
                    {rows.slice(0, 400).map((b) => (
                      <tr key={b.id} aria-selected={cur?.id === b.id} onClick={() => setSel(b.id)}>
                        <td><button className="rb" onClick={(e) => { e.stopPropagation(); setSel(b.id); }}>{b.name}</button></td>
                        <td className="mute">{t(b.kind)}</td>
                        <td className="hide-s mute">{b.city || '–'}</td>
                        <td className="mute">{[b.email && t('Email'), b.phone && t('Phone'), b.website && t('Web')].filter(Boolean).join(', ') || '–'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {cur && (
                <section className="panel bdet" aria-labelledby="bd-h">
                  <div className="co">
                    <span className="mono" aria-hidden="true">{initials(cur.name)}</span>
                    <div><h2 id="bd-h">{cur.name}</h2><p className="mute">{t(cur.kind)}{cur.city ? `, ${cur.city}` : ''}</p></div>
                  </div>
                  <div className="contact">
                    {cur.address && <p>{cur.address}</p>}
                    {cur.email && <a href={`mailto:${cur.email}`}>{cur.email}</a>}
                    {cur.phone && <a href={`tel:${cur.phone.replace(/[^+\d]/g, '')}`}>{cur.phone}</a>}
                    {cur.website && <Ext href={cur.website}>{cur.website.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')}</Ext>}
                    {!cur.hasContact && <p className="mute">{t("No contact details published. Search the name online, or visit if you're in {market}.", { market: m.name })}</p>}
                  </div>
                  <div className="acts">
                    <button className="btn" onClick={() => addDeal(cur)}>{t('Add to Deals')}</button>
                    <button className="btn s" onClick={() => nav('/deals')}>{t('Open Deals')}</button>
                  </div>
                  <p className="faint mt"><Ext href={cur.osmUrl}>{t('See this listing on OpenStreetMap')}</Ext></p>
                  <TrustPanel key={cur.id} name={cur.name} country={market} website={cur.website} email={cur.email} />
                </section>
              )}
            </div>
          )}
          <SourceLine>
            {t('Data ©')} <Ext href="https://www.openstreetmap.org/copyright">{t('OpenStreetMap contributors')}</Ext>{t(', searched {when} and saved for a week. Only businesses that chose to publish details are shown.', { when: ago(data.fetchedAt) })}
          </SourceLine>
        </>
      )}
    </div>
  );
}
