import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, type Company, type Shipment } from '../api';
import { fmt, money } from '../format';

import { useApp, useLoad } from '../state';
import { Banner, Dialog, Empty, Field, Loading, PageHead } from '../components/ui';
import { portName } from '../components/ShipmentDetail';
import { Icon } from '../components/Icon';

type Doc = 'invoice' | 'packing';

const longDate = (iso?: string) => {
  const d = iso ? new Date(iso + 'T00:00:00') : new Date();
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
};

export function DocsPage() {
  const { meta, toast } = useApp();
  const ships = useLoad<{ shipments: Shipment[] }>('/api/shipments');
  const company = useLoad<Company>('/api/settings/company');
  const [id, setId] = useState<number | null>(null);
  const [doc, setDoc] = useState<Doc>('invoice');
  const [editCo, setEditCo] = useState(false);
  const [bags, setBags] = useState({ kgPerBag: 60, tarePerBag: 0.5 });

  const list = ships.data?.shipments ?? [];
  useEffect(() => { if (id === null && list[0]) setId(list[0].id); }, [list, id]);
  const s = list.find((x) => x.id === id) ?? null;
  const co = company.data;
  const p = s ? meta.products.find((x) => x.id === s.product) : null;
  const buyerCountry = s ? meta.markets.find((x) => x.iso3 === s.buyer_country)?.name ?? s.buyer_country : '';

  const nBags = s && bags.kgPerBag > 0 ? Math.ceil(s.weight_kg / bags.kgPerBag) : 0;
  const gross = s ? s.weight_kg + nBags * bags.tarePerBag : 0;
  const unit = s && s.weight_kg ? s.value_usd / s.weight_kg : 0;

  return (
    <div className="pad">
      <PageHead title="Documents" actions={<button className="btn s" onClick={() => setEditCo(true)}>Your company details</button>}>
        A commercial invoice and packing list filled from your shipment. Print them or save as PDF from the print window. Check every figure before you sign.
      </PageHead>
      {(ships.loading || company.loading) && <Loading />}
      {ships.data && list.length === 0 && (
        <Empty title="Add a shipment first">The documents are filled from a shipment. <Link to="/tracking?new=1">Add one</Link></Empty>
      )}
      {co && !co.name && list.length > 0 && <Banner tone="warn">Add your company name and address so they print on the documents. <button className="linkbtn" onClick={() => setEditCo(true)}>Add them</button></Banner>}
      {s && co && p && (
        <div className="split docs">
          <div className="noprint">
            <section className="panel">
              <div className="ph"><h2>Make a document</h2></div>
              <div className="form">
                <Field label="Shipment" span>
                  <select value={id ?? ''} onChange={(e) => setId(Number(e.target.value))}>
                    {list.map((x) => <option key={x.id} value={x.id}>{x.reference}, {x.buyer}</option>)}
                  </select>
                </Field>
                <Field label="Document" span>
                  <select value={doc} onChange={(e) => setDoc(e.target.value as Doc)}>
                    <option value="invoice">Commercial invoice</option>
                    <option value="packing">Packing list</option>
                  </select>
                </Field>
                {doc === 'packing' && (
                  <>
                    <Field label="Kg per bag"><input type="number" min={1} value={bags.kgPerBag} onChange={(e) => setBags((b) => ({ ...b, kgPerBag: Number(e.target.value) }))} /></Field>
                    <Field label="Empty bag weight (kg)"><input type="number" min={0} step="any" value={bags.tarePerBag} onChange={(e) => setBags((b) => ({ ...b, tarePerBag: Number(e.target.value) }))} /></Field>
                  </>
                )}
              </div>
              <div className="pp acts" style={{ marginTop: 0 }}>
                <button className="btn" onClick={() => window.print()}><Icon name="print" size={16} />Print or save PDF</button>
              </div>
            </section>
            {!s.value_usd && doc === 'invoice' && <Banner tone="warn">This shipment has no value yet, so the invoice shows zero. Add the value in Tracking.</Banner>}
          </div>

          <article className="paper" aria-label={doc === 'invoice' ? 'Commercial invoice' : 'Packing list'}>
            <div className="phead">
              <div>
                <b className="pco">{co.name || 'Your company name'}</b>
                <small>{co.address || 'Your address'}</small>
                {co.nib && <small>NIB {co.nib}</small>}
                {(co.phone || co.email) && <small>{[co.phone, co.email].filter(Boolean).join(', ')}</small>}
              </div>
              <h3>{doc === 'invoice' ? 'COMMERCIAL INVOICE' : 'PACKING LIST'}</h3>
            </div>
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
                      <td>{p.name}<br /><small>{p.hsLabel}. HS {p.hs}, origin Indonesia</small></td>
                      <td className="r">{fmt(s.weight_kg)} kg</td>
                      <td className="r">${unit.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 3 })}/kg</td>
                      <td className="r">{money(s.value_usd, 2)}</td>
                    </tr>
                  </tbody>
                </table>
                <div className="tot"><span>Total {s.incoterm} {s.incoterm === 'FOB' || s.incoterm === 'FCA' ? portName(s.from_port, meta.ports) : portName(s.to_port, meta.ports)}</span><span>USD {fmt(s.value_usd, 2)}</span></div>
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
                      <td>{p.name}, HS {p.hs}<br /><small>{fmt(bags.kgPerBag)} kg bags</small></td>
                      <td className="r">{fmt(nBags)} bags</td>
                      <td className="r">{fmt(s.weight_kg, 1)} kg</td>
                      <td className="r">{fmt(gross, 1)} kg</td>
                    </tr>
                  </tbody>
                </table>
                <div className="tot"><span>Total</span><span>{fmt(nBags)} bags, {fmt(gross, 1)} kg gross</span></div>
              </>
            )}
            <div className="sign"><small>Signed for {co.name || 'the seller'}</small><span /></div>
          </article>
        </div>
      )}
      <Dialog open={editCo} title="Your company details" onClose={() => setEditCo(false)}>
        {co && (
          <CompanyForm initial={co} onCancel={() => setEditCo(false)} onSaved={(c) => { company.setData(c); setEditCo(false); toast('Company details saved'); }} />
        )}
      </Dialog>
    </div>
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
      <Field label="Company name" span><input value={v.name} onChange={set('name')} maxLength={160} /></Field>
      <Field label="Address" span><textarea rows={2} value={v.address} onChange={set('address')} maxLength={400} /></Field>
      <Field label="NIB" hint="Business ID from OSS"><input value={v.nib} onChange={set('nib')} maxLength={40} /></Field>
      <Field label="Phone"><input value={v.phone} onChange={set('phone')} maxLength={60} /></Field>
      <Field label="Email" span><input type="email" value={v.email} onChange={set('email')} maxLength={160} /></Field>
      <Field label="Payment terms" hint="For example 30% deposit, 70% against copy of bill of lading" span><input value={v.paymentTerms} onChange={set('paymentTerms')} maxLength={300} /></Field>
      <div className="factions span"><span className="grow" /><button type="button" className="btn s" onClick={onCancel}>Cancel</button><button className="btn" disabled={busy}>Save details</button></div>
    </form>
  );
}
