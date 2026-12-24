import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, type Company, type Deal, type RulesResponse, type Shipment, type Verdict } from '../api';
import { fmt, money } from '../format';
import { useApp, useLoad } from '../state';
import { Banner, Dialog, Empty, Field, Loading, PageHead } from '../components/ui';
import { portName } from '../components/ShipmentDetail';
import { Icon } from '../components/Icon';
import { k, t } from '../i18n';

type Doc = 'invoice' | 'packing' | 'coo' | 'proforma';
const DOCS: Array<[Doc, string, string]> = [
  ['proforma', k('Proforma invoice'), k('Your offer to a buyer, from a deal, before anything ships')],
  ['invoice', k('Commercial invoice'), k('From a shipment')],
  ['packing', k('Packing list'), k('From a shipment')],
  ['coo', k('Certificate of origin worksheet'), k('What to type into e-SKA for a shipment')],
];
const INCOTERMS = ['FOB', 'CFR', 'CIF', 'EXW', 'FCA', 'DAP'];

const longDate = (iso?: string) => {
  const d = iso ? new Date(iso.length === 10 ? iso + 'T00:00:00' : iso) : new Date();
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
};
// Papers stay in English with English number style, because foreign buyers read them
const fmtEn = (n: number, d = 0) => n.toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: d });
const moneyEn = (n: number, d = 0) => (n < 0 ? '−$' : '$') + fmtEn(Math.abs(n), d);
const usd = (n: number, d = 2) => `USD ${fmtEn(n, d)}`;
const unitPrice = (n: number) => `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 3 })}/kg`;

export function DocsPage() {
  const { meta, toast } = useApp();
  const ships = useLoad<{ shipments: Shipment[] }>('/api/shipments');
  const deals = useLoad<{ deals: Deal[] }>('/api/deals');
  const company = useLoad<Company>('/api/settings/company');
  const [doc, setDoc] = useState<Doc>('invoice');
  const [sid, setSid] = useState<number | null>(null);
  const [did, setDid] = useState<number | null>(null);
  const [editCo, setEditCo] = useState(false);
  const [bags, setBags] = useState({ kgPerBag: 60, tarePerBag: 0.5 });
  const [offer, setOffer] = useState({ incoterm: 'FOB', port: 'IDTPP', validDays: 14, shipBy: '' });

  const shipList = ships.data?.shipments ?? [];
  const dealList = (deals.data?.deals ?? []).filter((d) => d.stage < 5);
  useEffect(() => { if (sid === null && shipList[0]) setSid(shipList[0].id); }, [shipList, sid]);
  useEffect(() => { if (did === null && dealList[0]) setDid(dealList[0].id); }, [dealList, did]);
  const s = shipList.find((x) => x.id === sid) ?? null;
  const d = dealList.find((x) => x.id === did) ?? null;
  const co = company.data;
  const usesDeal = doc === 'proforma';
  const rules = useLoad<RulesResponse>(doc === 'coo' && s ? `/api/rules?product=${s.product}&market=${s.buyer_country}` : null);
  const trust = useLoad<{ verdicts: Array<{ name: string; country: string; verdict: Verdict }> }>('/api/trust');
  const buyerName = usesDeal ? d?.buyer : s?.buyer;
  const buyerCountry = usesDeal ? d?.buyer_country : s?.buyer_country;
  const verdict = trust.data?.verdicts.find((v) => v.name.trim().toLowerCase() === (buyerName ?? '').trim().toLowerCase() && v.country === buyerCountry)?.verdict;

  const ready = co && (usesDeal ? d : s);
  const loadingAny = ships.loading || deals.loading || company.loading;

  return (
    <div className="pad">
      <PageHead title={t('Documents')} actions={<button className="btn s" onClick={() => setEditCo(true)}>{t('Your company details')}</button>}>
        {t('Papers filled in from your deals and shipments. Print them or save as PDF from the print window. Check every figure before you sign or send.')}
      </PageHead>
      {loadingAny && !ready && <Loading />}
      {co && !co.name && <Banner tone="warn">{t('Add your company name and address so they print on the documents.')} <button className="linkbtn" onClick={() => setEditCo(true)}>{t('Add them')}</button></Banner>}
      <div className="split docs">
        <div className="noprint">
          <section className="panel">
            <div className="ph"><h2>{t('Make a document')}</h2></div>
            <div className="form">
              <Field label={t('Document')} span>
                <select value={doc} onChange={(e) => setDoc(e.target.value as Doc)}>
                  {DOCS.map(([k, l]) => <option key={k} value={k}>{t(l)}</option>)}
                </select>
              </Field>
              <p className="faint span" style={{ gridColumn: '1/-1', marginTop: 4 }}>{t(DOCS.find((x) => x[0] === doc)![2])}.</p>
              {usesDeal ? (
                <>
                  <Field label={t('Deal')} span>
                    <select value={did ?? ''} onChange={(e) => setDid(Number(e.target.value))} disabled={!dealList.length}>
                      {dealList.map((x) => <option key={x.id} value={x.id}>{x.buyer}, {fmt(x.tonnes, 1)} t</option>)}
                    </select>
                  </Field>
                  <Field label={t('Delivery terms')}>
                    <select value={offer.incoterm} onChange={(e) => setOffer((o) => ({ ...o, incoterm: e.target.value }))}>{INCOTERMS.map((t) => <option key={t}>{t}</option>)}</select>
                  </Field>
                  <Field label={t('Price valid for (days)')}><input type="number" min={1} max={90} value={offer.validDays} onChange={(e) => setOffer((o) => ({ ...o, validDays: Number(e.target.value) || 14 }))} /></Field>
                  <Field label={t('Ships by')} hint={t('Leave empty to print As agreed')}><input value={offer.shipBy} onChange={(e) => setOffer((o) => ({ ...o, shipBy: e.target.value }))} maxLength={80} placeholder={t('March 2027')} /></Field>
                  <Field label={t('Port of loading')}>
                    <select value={offer.port} onChange={(e) => setOffer((o) => ({ ...o, port: e.target.value }))}>
                      {meta.ports.filter((p) => p.country === 'ID').map((p) => <option key={p.code} value={p.code}>{p.name}</option>)}
                    </select>
                  </Field>
                </>
              ) : (
                <Field label={t('Shipment')} span>
                  <select value={sid ?? ''} onChange={(e) => setSid(Number(e.target.value))} disabled={!shipList.length}>
                    {shipList.map((x) => <option key={x.id} value={x.id}>{x.reference}, {x.buyer}</option>)}
                  </select>
                </Field>
              )}
              {doc === 'packing' && (
                <>
                  <Field label={t('Kg per bag')}><input type="number" min={1} value={bags.kgPerBag} onChange={(e) => setBags((b) => ({ ...b, kgPerBag: Number(e.target.value) }))} /></Field>
                  <Field label={t('Empty bag weight (kg)')}><input type="number" min={0} step="any" value={bags.tarePerBag} onChange={(e) => setBags((b) => ({ ...b, tarePerBag: Number(e.target.value) }))} /></Field>
                </>
              )}
            </div>
            <div className="pp acts" style={{ marginTop: 0 }}>
              <button className="btn" onClick={() => window.print()} disabled={!ready}><Icon name="print" size={16} />{t('Print or save PDF')}</button>
            </div>
          </section>
          {usesDeal && deals.data && !dealList.length && <Empty title={t('No open deals')}>{t('A proforma invoice is made from a deal.')} <Link to="/deals">{t('Add one on Deals')}</Link></Empty>}
          {!usesDeal && ships.data && !shipList.length && <Empty title={t('No shipments yet')}>{t('This document is made from a shipment.')} <Link to="/tracking?new=1">{t('Add one')}</Link></Empty>}
          {doc === 'invoice' && s && !s.value_usd && <Banner tone="warn">{t('This shipment has no value yet, so the invoice shows zero. Add the value in Tracking.')}</Banner>}
          {usesDeal && d && !(d.tonnes && d.price_usd_kg) && <Banner tone="warn">{t('This deal has no tonnes or price yet. Add them on Deals.')}</Banner>}
          {verdict === 'fail' && <Banner tone="bad">{t('{buyer} failed the buyer check. Look at the check on Deals or Buyers before you send anything.', { buyer: buyerName ?? '' })}</Banner>}
          {!verdict && buyerName && <p className="faint">{t('{buyer} has not had a buyer check yet. You can run one from Deals or Buyers.', { buyer: buyerName })}</p>}
        </div>
        {co && usesDeal && d && <Proforma co={co} d={d} offer={offer} />}
        {co && !usesDeal && s && doc !== 'coo' && <ShipmentDoc co={co} s={s} doc={doc} bags={bags} />}
        {co && doc === 'coo' && s && <CooSheet co={co} s={s} rules={rules.data} />}
      </div>
      <Dialog open={editCo} title={t('Your company details')} onClose={() => setEditCo(false)}>
        {co && <CompanyForm initial={co} onCancel={() => setEditCo(false)} onSaved={(c) => { company.setData(c); setEditCo(false); toast(t('Company details saved')); }} />}
      </Dialog>
    </div>
  );
}

function Letterhead({ co, title }: { co: Company; title: string }) {
  return (
    <div className="phead">
      <div>
        <b className="pco">{co.name || 'Your company name'}</b>
        <small>{co.address || 'Your address'}</small>
        {co.nib && <small>NIB {co.nib}</small>}
        {(co.phone || co.email) && <small>{[co.phone, co.email].filter(Boolean).join(', ')}</small>}
      </div>
      <h3>{title}</h3>
    </div>
  );
}

function Proforma({ co, d, offer }: { co: Company; d: Deal; offer: { incoterm: string; port: string; validDays: number; shipBy: string } }) {
  const { meta } = useApp();
  const p = meta.products.find((x) => x.id === d.product);
  const kg = d.tonnes * 1000;
  const total = kg * d.price_usd_kg;
  const country = meta.markets.find((m) => m.iso3 === d.buyer_country)?.nameEn ?? d.buyer_country;
  const valid = new Date(Date.now() + offer.validDays * 864e5).toISOString().slice(0, 10);
  const now = new Date();
  const no = `PI-${String(now.getFullYear()).slice(2)}${String(now.getMonth() + 1).padStart(2, '0')}-${String(d.id).padStart(3, '0')}`;
  const place = offer.incoterm === 'FOB' || offer.incoterm === 'FCA' || offer.incoterm === 'EXW' ? `${portName(offer.port, meta.ports)}, Indonesia` : `port in ${country}`;
  return (
    <article className="paper" aria-label="Proforma invoice">
      <Letterhead co={co} title="PROFORMA INVOICE" />
      <div className="grid">
        <div><small>Buyer</small><b>{d.buyer}</b><br />{country}{d.contact && <><br /><small>{d.contact}</small></>}</div>
        <div><small>Proforma number</small><b>{no}</b><br /><small>Date</small>{longDate()}</div>
        <div><small>Port of loading</small>{portName(offer.port, meta.ports)}, Indonesia</div>
        <div><small>Price valid until</small>{longDate(valid)}</div>
      </div>
      <table>
        <thead><tr><th>Description</th><th className="r">Quantity</th><th className="r">Unit price</th><th className="r">Amount</th></tr></thead>
        <tbody>
          <tr>
            <td>{p?.nameEn ?? d.product}<br /><small>{p ? `${p.hsLabelEn}. HS ${p.hs}, origin Indonesia` : 'Origin Indonesia'}</small></td>
            <td className="r">{fmtEn(kg)} kg</td>
            <td className="r">{unitPrice(d.price_usd_kg)}</td>
            <td className="r">{moneyEn(total, 2)}</td>
          </tr>
        </tbody>
      </table>
      <div className="tot"><span>Total {offer.incoterm} {place}</span><span>{usd(total)}</span></div>
      <div className="grid">
        <div><small>Payment terms</small>{co.paymentTerms || 'As agreed'}</div>
        <div><small>Shipment</small>{offer.shipBy || 'As agreed'}</div>
      </div>
      <p className="pnote">This is an offer, not a demand for payment. Prices and quantities are confirmed in the sales contract.</p>
      <div className="sign"><small>Signed for {co.name || 'the seller'}</small><span /></div>
    </article>
  );
}

function ShipmentDoc({ co, s, doc, bags }: { co: Company; s: Shipment; doc: 'invoice' | 'packing'; bags: { kgPerBag: number; tarePerBag: number } }) {
  const { meta } = useApp();
  const p = meta.products.find((x) => x.id === s.product);
  const buyerCountry = meta.markets.find((x) => x.iso3 === s.buyer_country)?.nameEn ?? s.buyer_country;
  const nBags = bags.kgPerBag > 0 ? Math.ceil(s.weight_kg / bags.kgPerBag) : 0;
  const gross = s.weight_kg + nBags * bags.tarePerBag;
  const unit = s.weight_kg ? s.value_usd / s.weight_kg : 0;
  return (
    <article className="paper" aria-label={doc === 'invoice' ? 'Commercial invoice' : 'Packing list'}>
      <Letterhead co={co} title={doc === 'invoice' ? 'COMMERCIAL INVOICE' : 'PACKING LIST'} />
      <div className="grid">
        <div><small>Buyer</small><b>{s.buyer}</b><br />{buyerCountry}</div>
        <div><small>{doc === 'invoice' ? 'Invoice number' : 'Reference'}</small><b>{s.reference}</b><br /><small>Date</small>{longDate()}</div>
        <div><small>From</small>{portName(s.from_port, meta.ports)}, Indonesia</div>
        <div><small>To</small>{portName(s.to_port, meta.ports)}, {buyerCountry}</div>
        {s.live?.vesselName && <div><small>Vessel</small>{s.live.vesselName}{s.live.voyage ? `, voyage ${s.live.voyage}` : ''}</div>}
        {s.tracking_type === 'bill_of_lading' && s.tracking_number && <div><small>Bill of lading</small>{s.tracking_number}</div>}
        {s.containers && <div><small>Containers</small>{s.containers}</div>}
        <div><small>Departure</small>{s.departure_date ? longDate(s.departure_date) : 'To be confirmed'}</div>
      </div>
      {doc === 'invoice' ? (
        <>
          <table>
            <thead><tr><th>Description</th><th className="r">Quantity</th><th className="r">Unit price</th><th className="r">Amount</th></tr></thead>
            <tbody>
              <tr>
                <td>{p?.nameEn ?? s.product}<br /><small>{p ? `${p.hsLabelEn}. HS ${p.hs}, origin Indonesia` : 'Origin Indonesia'}</small></td>
                <td className="r">{fmtEn(s.weight_kg)} kg</td>
                <td className="r">{unitPrice(unit)}</td>
                <td className="r">{moneyEn(s.value_usd, 2)}</td>
              </tr>
            </tbody>
          </table>
          <div className="tot"><span>Total {s.incoterm} {s.incoterm === 'FOB' || s.incoterm === 'FCA' ? portName(s.from_port, meta.ports) : portName(s.to_port, meta.ports)}</span><span>{usd(s.value_usd)}</span></div>
          <div className="grid">
            <div><small>Country of origin</small>Indonesia</div>
            <div><small>Payment terms</small>{co.paymentTerms || 'As agreed'}</div>
          </div>
        </>
      ) : (
        <>
          <table>
            <thead><tr><th>Goods</th><th className="r">Packages</th><th className="r">Net weight</th><th className="r">Gross weight</th></tr></thead>
            <tbody>
              <tr>
                <td>{p?.nameEn ?? s.product}, HS {p?.hs}<br /><small>{fmtEn(bags.kgPerBag)} kg bags</small></td>
                <td className="r">{fmtEn(nBags)} bags</td>
                <td className="r">{fmtEn(s.weight_kg, 1)} kg</td>
                <td className="r">{fmtEn(gross, 1)} kg</td>
              </tr>
            </tbody>
          </table>
          <div className="tot"><span>Total</span><span>{fmtEn(nBags)} bags, {fmtEn(gross, 1)} kg gross</span></div>
        </>
      )}
      <div className="sign"><small>Signed for {co.name || 'the seller'}</small><span /></div>
    </article>
  );
}

function CooSheet({ co, s, rules }: { co: Company; s: Shipment; rules: RulesResponse | null }) {
  const { meta } = useApp();
  const p = meta.products.find((x) => x.id === s.product);
  const country = meta.markets.find((x) => x.iso3 === s.buyer_country)?.nameEn ?? s.buyer_country;
  const f = rules?.originForm ?? 'the certificate of origin';
  const form = /^form /i.test(f) ? f : `the ${f.charAt(0).toLowerCase()}${f.slice(1)}`;
  const desc = p ? (p.hsLabelEn.toLowerCase().startsWith(p.nameEn.toLowerCase()) ? p.hsLabelEn : `${p.nameEn}, ${p.hsLabelEn.charAt(0).toLowerCase()}${p.hsLabelEn.slice(1)}`) : s.product;
  const rows: Array<[string, string]> = [
    ['Exporter', [co.name || 'Your company name', co.address].filter(Boolean).join(', ')],
    ['Exporter business ID (NIB)', co.nib || 'Add it under Your company details'],
    ['Consignee (buyer)', `${s.buyer}, ${country}`],
    ['Means of transport and route', `By sea from ${portName(s.from_port, meta.ports)} to ${portName(s.to_port, meta.ports)}${s.live?.vesselName ? `, vessel ${s.live.vesselName}${s.live.voyage ? ` voyage ${s.live.voyage}` : ''}` : ''}`],
    ['Departure date', s.departure_date ? longDate(s.departure_date) : 'Not set yet'],
    ['Marks, packages and description', `${s.containers ? `${s.containers}, ` : ''}${desc}`],
    ['HS code', p?.hs ?? ''],
    ['Origin criterion', 'Usually "WO" (wholly obtained) for crops grown and harvested in Indonesia. Confirm the right code in e-SKA'],
    ['Weight', `${fmtEn(s.weight_kg)} kg net`],
    ['FOB value', s.value_usd ? usd(s.value_usd) + (s.incoterm !== 'FOB' ? ` (your invoice is ${s.incoterm}, so work out the FOB part)` : '') : 'Add the value in Tracking'],
    ['Invoice number and date', `${s.reference}, ${longDate()}`],
    ['Importing country', country],
  ];
  return (
    <article className="paper" aria-label="Certificate of origin worksheet">
      <Letterhead co={co} title="ORIGIN WORKSHEET" />
      <p className="pnote" style={{ marginTop: 16 }}>
        This is a worksheet, not a certificate. The Ministry of Trade issues {form} through e-SKA ({rules?.originAgreementEn ?? 'the trade agreement for this market'}). Type these details into your application, then check each one against your invoice and bill of lading.
      </p>
      <table className="kvtable">
        <tbody>{rows.map(([k, v]) => <tr key={k}><th>{k}</th><td>{v}</td></tr>)}</tbody>
      </table>
    </article>
  );
}

function CompanyForm({ initial, onSaved, onCancel }: { initial: Company; onSaved: (c: Company) => void; onCancel: () => void }) {
  const { toast } = useApp();
  const [v, setV] = useState(initial);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof Company) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setV((x) => ({ ...x, [k]: e.target.value }));
  return (
    <form className="fgrid" onSubmit={async (e) => {
      e.preventDefault();
      setBusy(true);
      try { onSaved(await api<Company>('/api/settings/company', { method: 'PUT', body: v })); } catch (err) { toast((err as Error).message); } finally { setBusy(false); }
    }}>
      <Field label={t('Company name')} span><input value={v.name} onChange={set('name')} maxLength={160} /></Field>
      <Field label={t('Address')} span><textarea rows={2} value={v.address} onChange={set('address')} maxLength={400} /></Field>
      <Field label={t('NIB')} hint={t('Business ID from OSS')}><input value={v.nib} onChange={set('nib')} maxLength={40} /></Field>
      <Field label={t('Phone')}><input value={v.phone} onChange={set('phone')} maxLength={60} /></Field>
      <Field label={t('Email')} span><input type="email" value={v.email} onChange={set('email')} maxLength={160} /></Field>
      <Field label={t('Payment terms')} hint={t('For example 30% deposit, 70% against copy of bill of lading')} span><input value={v.paymentTerms} onChange={set('paymentTerms')} maxLength={300} /></Field>
      <div className="factions span"><span className="grow" /><button type="button" className="btn s" onClick={onCancel}>{t('Cancel')}</button><button className="btn" disabled={busy}>{t('Save details')}</button></div>
    </form>
  );
}
