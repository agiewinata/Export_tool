import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, type Deal, type DemandResponse, type ProductRow, type RegisteredResponse, type RulesResponse, type Supplier } from '../api';
import { ago, day, idr, money, moneyShort, pct, tonnes } from '../format';
import { useApp, useLoad } from '../state';
import { Banner, Dialog, Ext, Loading } from '../components/ui';
import { Icon } from '../components/Icon';
import { ProductForm } from './ProductsPage';
import { Unchecked } from '../components/Unchecked';
import { STAGES } from './DealsPage';
import { t, tn } from '../i18n';

/** One product in one place: where it sells, its rules, your deals, buyers and suppliers */
export function ProductPage() {
  const { id = '' } = useParams();
  const { meta, market, setMarket, setProduct, reloadMeta, toast } = useApp();
  const nav = useNavigate();
  const info = meta.products.find((p) => p.id === id);
  // Only your own products have notes and a Delete button that needs the counts
  const list = useLoad<{ products: ProductRow[] }>(info?.custom ? '/api/products' : null);
  const row = list.data?.products.find((p) => p.id === id);
  const [editing, setEditing] = useState(false);

  // Opening a product makes it the one the other pages show
  useEffect(() => { if (info) setProduct(info.id); }, [info, setProduct]);

  if (!info) {
    return (
      <div className="pad">
        <Banner tone="bad">{t('This product is not in Muara any more.')} <Link to="/products">{t('See all products')}</Link></Banner>
      </div>
    );
  }

  async function remove() {
    try {
      await api(`/api/products/${encodeURIComponent(id)}`, { method: 'DELETE' });
      await reloadMeta();
      setProduct('coffee');
      toast(t('{name} deleted', { name: info!.name }));
      nav('/products');
    } catch (e) {
      toast((e as Error).message);
    }
  }

  return (
    <div className="pad phub">
      <Link to="/products" className="backrow"><Icon name="left" size={16} />{t('All products')}</Link>
      <header className="phead">
        <div className="hsplate" aria-label={t('HS code {code}', { code: info.hs })}>
          <small>HS</small>
          <b>{info.hs.slice(0, 4)}<span>{info.hs.slice(4)}</span></b>
        </div>
        <div className="pt">
          <h1>{info.name}</h1>
          <p className="mute">{info.hsLabel}</p>
          <p className="pstatus">
            {info.custom
              ? <span className="pill warn">{t('Added by you')}</span>
              : <span className="pill good">{t('Checked by hand')}</span>}
            {row && row.notes && <span className="faint">{row.notes}</span>}
          </p>
        </div>
        {info.custom && (
          <div className="acts0">
            <button className="btn s" onClick={() => setEditing(true)}><Icon name="edit" size={16} />{t('Edit')}</button>
            <button className="btn s" onClick={remove} disabled={Boolean(row && row.deals + row.suppliers + row.shipments)} title={row && row.deals + row.suppliers + row.shipments ? t('Move or delete its deals, suppliers and shipments first') : undefined}><Icon name="trash" size={16} />{t('Delete')}</button>
          </div>
        )}
      </header>

      <Markets productId={id} />

      <div className="pgrid2">
        <Rules productId={id} market={market} setMarket={setMarket} />
        <Buyers productId={id} market={market} />
        <Deals productId={id} />
        <Suppliers productId={id} />
      </div>

      <Dialog open={editing} title={t('Edit {name}', { name: info.name })} onClose={() => setEditing(false)} wide>
        {row && <ProductForm initial={row} onCancel={() => setEditing(false)} onSaved={() => { setEditing(false); list.reload(); }} />}
      </Dialog>
    </div>
  );
}

/** The markets that buy the most of this product, from UN Comtrade */
function Markets({ productId }: { productId: string }) {
  const { data, error } = useLoad<DemandResponse>(`/api/demand?product=${encodeURIComponent(productId)}`, { pollMs: 4000, shouldPoll: (d) => d.loading });
  const ready = (data?.markets ?? []).filter((m) => m.state === 'ready' && m.latest).sort((a, b) => b.latest!.valueUsd - a.latest!.valueUsd);
  const total = ready.reduce((a, m) => a + m.latest!.valueUsd, 0);
  const fromIndo = ready.reduce((a, m) => a + m.latest!.indonesiaValueUsd, 0);
  const top = ready[0];
  const best = [...ready].filter((m) => (m.latest!.indonesiaShare ?? 0) > 0).sort((a, b) => (b.latest!.indonesiaShare ?? 0) - (a.latest!.indonesiaShare ?? 0))[0];
  const max = Math.max(1, ...ready.slice(0, 6).map((m) => m.latest!.valueUsd));
  const done = (data?.markets ?? []).filter((m) => m.state !== 'loading').length;
  return (
    <section className="psec markets" aria-labelledby="pm-h">
      <div className="psec-h">
        <h2 id="pm-h">{t('Where it sells')}</h2>
        <Link to="/demand" className="linkbtn">{t('All 15 markets')}<Icon name="right" size={14} /></Link>
      </div>
      {error && <Banner tone="bad">{error}</Banner>}
      {!data && !error && <Loading>{t('Asking UN Comtrade')}</Loading>}
      {data?.loading && <p className="faint">{t('Loading country {n} of {total} from UN Comtrade. The first load of a product takes a minute or two.', { n: done, total: data.markets.length })}</p>}
      {data && !data.loading && ready.length === 0 && <p className="mute">{t('None of the 15 markets has reported imports of this HS code in the last four years. Check that the code is right, or try a broader one.')}</p>}
      {ready.length > 0 && (
        <>
          <dl className="pfigs">
            <div><dt>{t('Bought by these 15 markets')}</dt><dd>{moneyShort(total)}</dd></div>
            <div><dt>{t('From Indonesia')}</dt><dd>{pct(total ? fromIndo / total : null, fromIndo / total < 0.01 ? 1 : 0)}</dd></div>
            <div><dt>{t('Biggest market')}</dt><dd>{top!.name}</dd></div>
            <div><dt>{t('Indonesia does best in')}</dt><dd>{best ? `${best.name}, ${pct(best.latest!.indonesiaShare)}` : '–'}</dd></div>
          </dl>
          <ol className="mbars">
            {ready.slice(0, 6).map((m) => (
              <li key={m.iso3}>
                <span className="mb-name">{m.name} <small className="faint">{m.latest!.year}</small></span>
                <span className="mb-bar"><i style={{ width: `${(m.latest!.valueUsd / max) * 100}%` }} /></span>
                <span className="mb-v">{moneyShort(m.latest!.valueUsd)}</span>
                <span className="mb-k faint">{m.latest!.pricePerKg ? t('{v} a kg', { v: money(m.latest!.pricePerKg, 2) }) : ''}</span>
              </li>
            ))}
          </ol>
          <p className="faint">{t('Imports each country reported to UN Comtrade for HS {hs}, newest year each. Prices are averages across all grades, at the border.', { hs: data!.hs })}</p>
        </>
      )}
    </section>
  );
}

function Rules({ productId, market, setMarket }: { productId: string; market: string; setMarket: (m: string) => void }) {
  const { meta } = useApp();
  const { data, error } = useLoad<RulesResponse>(`/api/rules?product=${encodeURIComponent(productId)}&market=${market}`);
  const m = meta.markets.find((x) => x.iso3 === market);
  return (
    <section className="psec" aria-labelledby="pr-h">
      <div className="psec-h">
        <h2 id="pr-h">{t('Rules')}</h2>
        <Link to="/rules" className="linkbtn">{t('Full checklist')}<Icon name="right" size={14} /></Link>
      </div>
      <label className="fld inline"><span>{t('Selling to')}</span>
        <select value={market} onChange={(e) => setMarket(e.target.value)}>
          {meta.markets.map((x) => <option key={x.iso3} value={x.iso3}>{x.name}</option>)}
        </select>
      </label>
      {error && <Banner tone="bad">{error}</Banner>}
      {!data && !error && <Loading />}
      {data && (
        <>
          <dl className="kv tight">
            <div><dt>{t('Import tariff in {market}', { market: m?.name ?? market })}</dt><dd>{data.tariff ? t('{rate}% standard rate, {year}', { rate: data.tariff.rate, year: data.tariff.year }) : <span className="mute">{data.tariffError || t('Not found')}</span>}</dd></div>
            <div><dt>{t('Lower rate with')}</dt><dd>{data.originFormLabel} <small className="faint">{data.originAgreement}</small></dd></div>
            <div><dt>{t('Papers')}</dt><dd>{tn(data.indonesia.length + data.destination.length, '{n} item', '{n} items')}</dd></div>
          </dl>
          {data.checked === false ? <Unchecked data={data} /> : <p className="faint">{t('Papers list checked by hand on {date}.', { date: day(data.reviewed) })}</p>}
        </>
      )}
    </section>
  );
}

function Buyers({ productId, market }: { productId: string; market: string }) {
  const sg = useLoad<RegisteredResponse>(`/api/buyers/registered?product=${encodeURIComponent(productId)}`, { pollMs: 5000, shouldPoll: (d) => d.loading });
  const traders = sg.data?.traders ?? [];
  return (
    <section className="psec" aria-labelledby="pb-h">
      <div className="psec-h">
        <h2 id="pb-h">{t('Buyers')}</h2>
        <Link to="/buyers" className="linkbtn">{t('Find buyers')}<Icon name="right" size={14} /></Link>
      </div>
      <h3>{t('Registered traders in Singapore')}</h3>
      {sg.error && <p className="late">{sg.error}</p>}
      {sg.data?.loading && !traders.length && <p className="faint">{t('Reading all 27 parts of the Singapore register. The first time takes about a minute.')}</p>}
      {sg.data && !sg.data.loading && !traders.length && <p className="mute">{t('No live company in Singapore matches this product yet.')}</p>}
      {traders.length > 0 && (
        <>
          <p className="big"><b>{traders.length}</b> {t('live companies')}</p>
          <ul className="mini">
            {traders.slice(0, 4).map((r) => <li key={r.uen || r.name}><span>{r.name}</span><small className="faint">{t('since {year}', { year: r.registered.slice(0, 4) || '–' })}</small></li>)}
          </ul>
          <p className="faint">{t('From the ACRA register, read {when}.', { when: ago(sg.data!.fetchedAt) })}</p>
        </>
      )}
      {market !== 'SGP' && <p className="faint mt">{t('For other markets, the Buyers page searches OpenStreetMap for businesses that mention this product.')}</p>}
    </section>
  );
}

function Deals({ productId }: { productId: string }) {
  const { data } = useLoad<{ deals: Deal[] }>('/api/deals');
  const mine = useMemo(() => (data?.deals ?? []).filter((d) => d.product === productId), [data, productId]);
  const open = mine.filter((d) => d.stage < 4);
  const value = open.reduce((a, d) => a + d.tonnes * 1000 * d.price_usd_kg, 0);
  return (
    <section className="psec" aria-labelledby="pd-h">
      <div className="psec-h">
        <h2 id="pd-h">{t('Deals')}</h2>
        <Link to="/deals" className="linkbtn">{t('Open Deals')}<Icon name="right" size={14} /></Link>
      </div>
      {!data && <Loading />}
      {data && mine.length === 0 && <p className="mute">{t('No deals for this product yet. Add one from Buyers or Deals.')}</p>}
      {mine.length > 0 && (
        <>
          <p className="big"><b>{open.length}</b> {t('open')}{value > 0 && <span className="faint"> {t('worth about {v}', { v: moneyShort(value) })}</span>}</p>
          <ul className="mini">
            {mine.slice(0, 5).map((d) => <li key={d.id}><span>{d.buyer}</span><small className={d.stage === 4 ? 'ok' : d.stage === 5 ? 'late' : 'faint'}>{t(STAGES[d.stage] ?? '')}</small></li>)}
          </ul>
        </>
      )}
    </section>
  );
}

function Suppliers({ productId }: { productId: string }) {
  const { data } = useLoad<{ suppliers: Supplier[] }>('/api/suppliers');
  const mine = (data?.suppliers ?? []).filter((s) => s.product === productId);
  const stock = mine.reduce((a, s) => a + s.stock_kg, 0);
  const priced = mine.filter((s) => s.price_idr_kg > 0);
  const low = priced.length ? Math.min(...priced.map((s) => s.price_idr_kg)) : 0;
  return (
    <section className="psec" aria-labelledby="ps-h">
      <div className="psec-h">
        <h2 id="ps-h">{t('Suppliers')}</h2>
        <Link to="/suppliers" className="linkbtn">{t('Open Suppliers')}<Icon name="right" size={14} /></Link>
      </div>
      {!data && <Loading />}
      {data && mine.length === 0 && <p className="mute">{t('No suppliers for this product yet. Add the farms and mills you buy from on the Suppliers page.')}</p>}
      {mine.length > 0 && (
        <>
          <p className="big"><b>{tonnes(stock)}</b> {t('available')}{low > 0 && <span className="faint"> {t('from {v} a kg', { v: idr(low) })}</span>}</p>
          <ul className="mini">
            {mine.slice(0, 5).map((s) => <li key={s.id}><span>{s.name}</span><small className="faint">{s.grade || s.location || '–'}</small></li>)}
          </ul>
        </>
      )}
    </section>
  );
}
