import { useMemo, useState, type FormEvent } from 'react';
import { api, ApiError, type Shipment, type ShipmentInput } from '../api';
import { useApp } from '../state';
import { Field } from './ui';
import { t } from '../i18n';

const EMPTY: ShipmentInput = {
  reference: '', product: 'coffee', weight_kg: 0, containers: '', buyer: '', buyer_country: 'MYS',
  from_port: 'IDBLW', to_port: 'MYPKG', value_usd: 0, incoterm: 'FOB',
  tracking_type: '', tracking_number: '', carrier_scac: '', departure_date: '', eta_date: '', step: 0, notes: '',
};

const INCOTERMS = ['EXW', 'FCA', 'FOB', 'CFR', 'CIF', 'CPT', 'CIP', 'DAP', 'DPU', 'DDP'];

export function ShipmentForm({ initial, onSaved, onDeleted, onCancel }: {
  initial?: Shipment | null;
  onSaved: (s: Shipment) => void;
  onDeleted?: (id: number) => void;
  onCancel: () => void;
}) {
  const { meta, toast } = useApp();
  const [v, setV] = useState<ShipmentInput>(() => {
    if (!initial) return { ...EMPTY, reference: nextRef() };
    const { id: _i, live: _l, live_checked_at: _c, created_at: _a, updated_at: _u, ...rest } = initial;
    return rest;
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof ShipmentInput>(k: K, val: ShipmentInput[K]) => setV((x) => ({ ...x, [k]: val }));

  const origin = useMemo(() => meta.ports.filter((p) => p.country === 'ID'), [meta.ports]);
  const dest = useMemo(() => meta.ports.filter((p) => p.country !== 'ID').sort((a, b) => a.name.localeCompare(b.name)), [meta.ports]);

  function check(): Record<string, string> {
    const e: Record<string, string> = {};
    if (!v.reference.trim()) e.reference = t('Give it a short name, like MU-0141.');
    if (!v.buyer.trim()) e.buyer = t('Who is buying this load?');
    if (!(v.weight_kg > 0)) e.weight_kg = t('Enter the net weight in kilograms.');
    if (v.from_port === v.to_port) e.to_port = t('Pick a different port from where it leaves.');
    if (v.departure_date && v.eta_date && v.eta_date < v.departure_date) e.eta_date = t('Arrival is before departure.');
    if (v.tracking_number && !v.tracking_type) e.tracking_type = t('Say what kind of number this is.');
    if (v.tracking_type && !v.tracking_number.trim()) e.tracking_number = t('Enter the number, or set the kind to None.');
    if (v.carrier_scac && !/^[A-Za-z]{2,4}$/.test(v.carrier_scac)) e.carrier_scac = 'A carrier code is 2 to 4 letters, like MAEU.';
    return e;
  }

  async function submit(ev: FormEvent) {
    ev.preventDefault();
    const e = check();
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    try {
      const body = { ...v, carrier_scac: v.carrier_scac.toUpperCase(), tracking_number: v.tracking_number.trim().toUpperCase() };
      const saved = initial
        ? await api<Shipment>(`/api/shipments/${initial.id}`, { method: 'PATCH', body })
        : await api<Shipment>('/api/shipments', { method: 'POST', body });
      toast(initial ? t('Shipment saved') : t('Shipment added'));
      onSaved(saved);
    } catch (err) {
      if (err instanceof ApiError && err.fields) setErrors(Object.fromEntries(err.fields.map((f) => [f.path, f.message])));
      toast((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!initial || !onDeleted) return;
    if (!window.confirm(t("Delete shipment {ref}? This can't be undone.", { ref: initial.reference }))) return;
    try {
      await api(`/api/shipments/${initial.id}`, { method: 'DELETE' });
      toast('Shipment deleted');
      onDeleted(initial.id);
    } catch (err) {
      toast((err as Error).message);
    }
  }

  return (
    <form className="fgrid" onSubmit={submit} noValidate>
      <Field label={t('Reference')} error={errors.reference}><input value={v.reference} onChange={(e) => set('reference', e.target.value)} maxLength={40} required autoFocus /></Field>
      <Field label={t('Product')}>
        <select value={v.product} onChange={(e) => set('product', e.target.value)}>
          {meta.products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </Field>
      <Field label={t('Buyer')} error={errors.buyer}><input value={v.buyer} onChange={(e) => set('buyer', e.target.value)} maxLength={160} required /></Field>
      <Field label={t('Buyer\'s country')}>
        <select value={v.buyer_country} onChange={(e) => set('buyer_country', e.target.value)}>
          {meta.markets.map((m) => <option key={m.iso3} value={m.iso3}>{m.name}</option>)}
        </select>
      </Field>
      <Field label={t('Net weight (kg)')} error={errors.weight_kg}><input type="number" inputMode="decimal" min={0} value={v.weight_kg || ''} onChange={(e) => set('weight_kg', Number(e.target.value))} /></Field>
      <Field label={t('Containers')} hint={t('For example 1 × 20ft')}><input value={v.containers} onChange={(e) => set('containers', e.target.value)} maxLength={200} /></Field>
      <Field label={t('Leaves from')}>
        <select value={v.from_port} onChange={(e) => set('from_port', e.target.value)}>
          {origin.map((p) => <option key={p.code} value={p.code}>{p.name}</option>)}
        </select>
      </Field>
      <Field label={t('Goes to')} error={errors.to_port}>
        <select value={v.to_port} onChange={(e) => set('to_port', e.target.value)}>
          {dest.map((p) => <option key={p.code} value={p.code}>{p.name}</option>)}
        </select>
      </Field>
      <Field label={t('Value (USD)')}><input type="number" inputMode="decimal" min={0} value={v.value_usd || ''} onChange={(e) => set('value_usd', Number(e.target.value))} /></Field>
      <Field label={t('Delivery terms')} hint={t('FOB means your price ends once it\'s on the ship')}>
        <select value={v.incoterm} onChange={(e) => set('incoterm', e.target.value)}>
          {INCOTERMS.map((t) => <option key={t}>{t}</option>)}
        </select>
      </Field>
      <Field label={t('Leaves on')} hint={t('Your planned or actual date')}><input type="date" value={v.departure_date} onChange={(e) => set('departure_date', e.target.value)} /></Field>
      <Field label={t('Arrives on')} error={errors.eta_date}><input type="date" value={v.eta_date} onChange={(e) => set('eta_date', e.target.value)} /></Field>
      <Field label={t('Where it is now')}>
        <select value={v.step} onChange={(e) => set('step', Number(e.target.value))}>
          {meta.steps.map((s, i) => <option key={s} value={i}>{t(s)}</option>)}
        </select>
      </Field>
      <div className="fsec span">
        <h3>{t('Live tracking')}</h3>
        <p className="faint">{t('Optional. With a Terminal49 key, Muara asks the carrier where this load is every 30 minutes.')}</p>
      </div>
      <Field label={t('Number type')} error={errors.tracking_type}>
        <select value={v.tracking_type} onChange={(e) => set('tracking_type', e.target.value as ShipmentInput['tracking_type'])}>
          <option value="">{t('None')}</option>
          <option value="bill_of_lading">{t('Bill of lading')}</option>
          <option value="booking_number">{t('Booking number')}</option>
          <option value="container">{t('Container number')}</option>
        </select>
      </Field>
      <Field label={t('Number')} error={errors.tracking_number}><input value={v.tracking_number} onChange={(e) => set('tracking_number', e.target.value)} maxLength={40} autoCapitalize="characters" /></Field>
      <Field label={t('Carrier code')} hint={t('Leave empty and Muara will work it out')} error={errors.carrier_scac}><input value={v.carrier_scac} onChange={(e) => set('carrier_scac', e.target.value)} maxLength={4} autoCapitalize="characters" placeholder={t('MAEU')} /></Field>
      <Field label={t('Notes')} span><textarea rows={3} value={v.notes} onChange={(e) => set('notes', e.target.value)} maxLength={2000} /></Field>
      <div className="factions span">
        {initial && onDeleted && <button type="button" className="btn s danger" onClick={remove}>{t('Delete')}</button>}
        <span className="grow" />
        <button type="button" className="btn s" onClick={onCancel}>{t('Cancel')}</button>
        <button type="submit" className="btn" disabled={busy}>{busy ? t('Saving') : initial ? t('Save shipment') : t('Add shipment')}</button>
      </div>
    </form>
  );
}

function nextRef(): string {
  const d = new Date();
  return `MU-${String(d.getFullYear()).slice(2)}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
}
