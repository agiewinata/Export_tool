import { useMemo, useState, type FormEvent } from 'react';
import { api, type Supplier, type SupplierInput } from '../api';
import { ago, idr, tonnes } from '../format';
import { useApp, useLoad } from '../state';
import { Banner, Dialog, Empty, Field, Loading, PageHead } from '../components/ui';
import { Icon } from '../components/Icon';
import { t } from '../i18n';

export function SuppliersPage() {
  const { meta } = useApp();
  const { data, error, loading, setData } = useLoad<{ suppliers: Supplier[] }>('/api/suppliers');
  const [editing, setEditing] = useState<Supplier | 'new' | null>(null);
  const [filter, setFilter] = useState('');
  const list = data?.suppliers ?? [];
  const rows = filter ? list.filter((s) => s.product === filter) : list;
  const byProduct = useMemo(() => {
    const m = new Map<string, number>();
    for (const s of list) m.set(s.product, (m.get(s.product) ?? 0) + s.stock_kg);
    return [...m.entries()];
  }, [list]);
  const pname = (id: string) => meta.products.find((p) => p.id === id)?.name ?? id;

  return (
    <div className="pad">
      <PageHead title={t('Suppliers')} actions={<button className="btn" onClick={() => setEditing('new')}><Icon name="plus" size={16} />{t('Add supplier')}</button>}>
        {t('Farms, mills and traders you buy from, with their grade, how much they have and their price. The Landed cost page can use a supplier\'s price as your cost.')}
      </PageHead>
      {error && <Banner tone="bad">{error}</Banner>}
      {loading && !data && <Loading />}
      {byProduct.length > 0 && (
        <dl className="facts wide">
          {byProduct.slice(0, 3).map(([p, kg]) => <div key={p}><dt>{t('{product} available', { product: pname(p) })}</dt><dd><b>{tonnes(kg)}</b></dd></div>)}
        </dl>
      )}
      {data && list.length === 0 && <Empty title={t('No suppliers yet')}>{t('Add the farms and mills you buy from, including your family\'s rice mill.')}</Empty>}
      {list.length > 0 && (
        <>
          <div className="filters">
            <label className="fld inline"><span>{t('Product')}</span>
              <select value={filter} onChange={(e) => setFilter(e.target.value)}>
                <option value="">{t('All products')}</option>
                {meta.products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
          </div>
          <div className="panel scroll">
            <table className="minw">
              <thead><tr><th>{t('Supplier')}</th><th>{t('Product and grade')}</th><th className="r">{t('Stock')}</th><th className="r">{t('Price per kg')}</th><th className="hide-s">{t('Updated')}</th></tr></thead>
              <tbody>
                {rows.map((s) => (
                  <tr key={s.id} onClick={() => setEditing(s)}>
                    <td><button className="rb" onClick={(e) => { e.stopPropagation(); setEditing(s); }}>{s.name}</button><small className="block faint">{s.location}</small></td>
                    <td>{pname(s.product)}<small className="block faint">{s.grade || '–'}</small></td>
                    <td className="r nw">{tonnes(s.stock_kg)}</td>
                    <td className="r nw">{s.price_idr_kg ? idr(s.price_idr_kg) : '–'}</td>
                    <td className="hide-s faint">{ago(s.updated_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      <Dialog open={editing !== null} title={editing === 'new' ? t('Add supplier') : t('Edit supplier')} onClose={() => setEditing(null)}>
        <SupplierForm
          initial={editing === 'new' ? null : editing}
          onCancel={() => setEditing(null)}
          onSaved={(s) => { setData((d) => ({ suppliers: d ? (d.suppliers.some((x) => x.id === s.id) ? d.suppliers.map((x) => (x.id === s.id ? s : x)) : [...d.suppliers, s]) : [s] })); setEditing(null); }}
          onDeleted={(id) => { setData((d) => (d ? { suppliers: d.suppliers.filter((x) => x.id !== id) } : d)); setEditing(null); }}
        />
      </Dialog>
    </div>
  );
}

function SupplierForm({ initial, onSaved, onDeleted, onCancel }: { initial: Supplier | null; onSaved: (s: Supplier) => void; onDeleted: (id: number) => void; onCancel: () => void }) {
  const { meta, toast } = useApp();
  const [v, setV] = useState<SupplierInput>(() => initial
    ? { name: initial.name, location: initial.location, product: initial.product, grade: initial.grade, stock_kg: initial.stock_kg, price_idr_kg: initial.price_idr_kg, contact: initial.contact, notes: initial.notes }
    : { name: '', location: '', product: 'coffee', grade: '', stock_kg: 0, price_idr_kg: 0, contact: '', notes: '' });
  const [err, setErr] = useState('');
  const set = <K extends keyof SupplierInput>(k: K, x: SupplierInput[K]) => setV((y) => ({ ...y, [k]: x }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!v.name.trim()) { setErr(t('What is the supplier called?')); return; }
    try {
      const saved = initial ? await api<Supplier>(`/api/suppliers/${initial.id}`, { method: 'PATCH', body: v }) : await api<Supplier>('/api/suppliers', { method: 'POST', body: v });
      toast(initial ? t('Supplier saved') : t('Supplier added'));
      onSaved(saved);
    } catch (x) {
      toast((x as Error).message);
    }
  }

  return (
    <form className="fgrid" onSubmit={submit} noValidate>
      <Field label={t('Name')} error={err}><input value={v.name} onChange={(e) => { set('name', e.target.value); setErr(''); }} maxLength={160} autoFocus /></Field>
      <Field label={t('Where they are')}><input value={v.location} onChange={(e) => set('location', e.target.value)} maxLength={160} placeholder={t('Takengon, Aceh')} /></Field>
      <Field label={t('Product')}>
        <select value={v.product} onChange={(e) => set('product', e.target.value)}>{meta.products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
      </Field>
      <Field label={t('Grade')} hint={t('For example Grade 1, 12% moisture')}><input value={v.grade} onChange={(e) => set('grade', e.target.value)} maxLength={120} /></Field>
      <Field label={t('Stock (kg)')}><input type="number" min={0} step="any" value={v.stock_kg || ''} onChange={(e) => set('stock_kg', Number(e.target.value))} /></Field>
      <Field label={t('Price per kg (Rp)')} hint={v.price_idr_kg ? idr(v.price_idr_kg) : undefined}><input type="number" min={0} step="any" value={v.price_idr_kg || ''} onChange={(e) => set('price_idr_kg', Number(e.target.value))} /></Field>
      <Field label={t('Contact')} span><input value={v.contact} onChange={(e) => set('contact', e.target.value)} maxLength={300} /></Field>
      <Field label={t('Notes')} span><textarea rows={2} value={v.notes} onChange={(e) => set('notes', e.target.value)} maxLength={2000} /></Field>
      <div className="factions span">
        {initial && <button type="button" className="btn s danger" onClick={async () => {
          if (!window.confirm(`Delete ${initial.name}?`)) return;
          try { await api(`/api/suppliers/${initial.id}`, { method: 'DELETE' }); onDeleted(initial.id); toast('Supplier deleted'); } catch (x) { toast((x as Error).message); }
        }}>{t('Delete')}</button>}
        <span className="grow" />
        <button type="button" className="btn s" onClick={onCancel}>{t('Cancel')}</button>
        <button className="btn">{initial ? t('Save supplier') : t('Add supplier')}</button>
      </div>
    </form>
  );
}

