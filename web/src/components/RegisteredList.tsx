import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, type RegisteredResponse, type RegisteredTrader } from '../api';
import { ago, day } from '../format';
import { useApp, useLoad } from '../state';
import { Banner, Empty, Ext, Loading, SourceLine } from './ui';
import { TrustPanel } from './TrustPanel';
import { t } from '../i18n';

const title = (s: string) => s.toLowerCase().replace(/\b\p{L}/gu, (c) => c.toUpperCase());

/** Companies registered in Singapore whose main business is trading the product, from the ACRA register */
export function RegisteredList() {
  const { meta, product, toast } = useApp();
  const nav = useNavigate();
  const { data, error, reload } = useLoad<RegisteredResponse>(`/api/buyers/registered?product=${product}`, { pollMs: 5000, shouldPoll: (d) => d.loading });
  const [q, setQ] = useState('');
  const [sel, setSel] = useState<string | null>(null);
  const p = meta.products.find((x) => x.id === product)!;

  const rows = useMemo(() => {
    const w = q.trim().toLowerCase();
    return (data?.traders ?? []).filter((r) => !w || `${r.name} ${r.ownWords} ${r.address}`.toLowerCase().includes(w));
  }, [data, q]);
  const cur = rows.find((r) => r.uen === sel) ?? rows[0] ?? null;

  async function addDeal(r: RegisteredTrader) {
    try {
      await api('/api/deals', { method: 'POST', body: { buyer: r.name, buyer_country: 'SGP', contact: r.address, product, stage: 0, next_step: t('Find their email or phone') } });
      toast(t('{name} added to Deals', { name: r.name }));
    } catch (e) {
      toast((e as Error).message);
    }
  }

  if (error) return <Banner tone="bad">{t('The Singapore register did not answer:')} {error} <button className="linkbtn" onClick={reload}>{t('Try again')}</button></Banner>;
  if (!data || (data.loading && !data.traders.length)) return <Loading>{t('Reading all 27 parts of the Singapore register. The first time takes about a minute.')}</Loading>;

  return (
    <>
      {data.error && !data.traders.length && <Banner tone="bad">{data.error}</Banner>}
      {data.partsFailed > 0 && <Banner>{t('{n} of the 27 parts of the register did not answer, so some companies are missing. Muara asks again tomorrow.', { n: data.partsFailed })}</Banner>}
      <div className="filters">
        <label className="search">
          <span className="sr">{t('Search companies')}</span>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Search by name, activity or street')} />
        </label>
        <span className="faint">{t('{n} of {total}', { n: rows.length, total: data.traders.length })}</span>
      </div>
      {rows.length === 0 ? (
        <Empty title={t('No matches')}>
          {data.traders.length === 0 ? t('No live company in Singapore has {product} trading as its main registered business.', { product: p.name.toLowerCase() }) : t('Clear the search to see every company.')}
        </Empty>
      ) : (
        <div className="split wt">
          <div className="panel scroll">
            <table>
              <thead><tr><th>{t('Company')}</th><th className="hide-s">{t('What they say they do')}</th><th className="r">{t('Since')}</th></tr></thead>
              <tbody>
                {rows.slice(0, 500).map((r) => (
                  <tr key={r.uen || r.name} aria-selected={cur?.uen === r.uen} onClick={() => setSel(r.uen)}>
                    <td><button className="rb" onClick={(e) => { e.stopPropagation(); setSel(r.uen); }}>{r.name}</button></td>
                    <td className="hide-s mute">{r.ownWords ? title(r.ownWords) : '–'}</td>
                    <td className="r mute">{r.registered.slice(0, 4) || '–'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {cur && (
            <section className="panel bdet" aria-labelledby="rg-h">
              <h2 id="rg-h">{cur.name}</h2>
              <dl className="kv tight">
                <div><dt>{t('Registered business')}</dt><dd>{title(cur.activity)} <span className="faint">({cur.ssic})</span></dd></div>
                {cur.ownWords && <div><dt>{t('In their own words')}</dt><dd>{title(cur.ownWords)}</dd></div>}
                <div><dt>{t('Registered on')}</dt><dd>{day(cur.registered)}</dd></div>
                <div><dt>{t('Company number (UEN)')}</dt><dd>{cur.uen}</dd></div>
                {cur.address && <div><dt>{t('Registered address')}</dt><dd>{cur.address}</dd></div>}
              </dl>
              <p className="mute">{t('The register has no email or phone. Search the name online for their website, or write to the registered address.')}</p>
              <div className="acts">
                <button className="btn" onClick={() => addDeal(cur)}>{t('Add to Deals')}</button>
                <button className="btn s" onClick={() => nav('/deals')}>{t('Open Deals')}</button>
              </div>
              <TrustPanel key={cur.uen} name={cur.name} country="SGP" website="" email="" />
            </section>
          )}
        </div>
      )}
      <SourceLine>
        {t('Source:')} <Ext href="https://data.gov.sg/collections/2/view">{t('ACRA register on data.gov.sg')}</Ext>{t(', live companies whose main registered business is activity code {codes}, read {when} and saved for two weeks.', { codes: data.codes.join(', '), when: ago(data.fetchedAt) })}
      </SourceLine>
    </>
  );
}
