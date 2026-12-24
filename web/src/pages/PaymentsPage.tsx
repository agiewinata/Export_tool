import { useMemo, useState, type FormEvent } from 'react';
import { api, ApiError, type Payment, type PaymentInput, type Rates, type Shipment } from '../api';
import { day, daysUntil, fmt, idr, money } from '../format';
import { useApp, useLoad } from '../state';
import { Banner, Dialog, Empty, Field, Loading, PageHead } from '../components/ui';
import { Icon } from '../components/Icon';
import { k, t, tn } from '../i18n';

const METHODS = [k('Bank transfer (TT)'), k('Letter of credit'), k('Cash against documents'), k('Other')];

export function statusOf(p: Payment): { text: string; tone: string; rank: number } {
  if (p.paid_on) return { text: t('Paid {date}', { date: day(p.paid_on) }), tone: 'ok', rank: 3 };
  const d = p.due_date ? daysUntil(p.due_date) : null;
  if (d === null) return { text: t('No due date'), tone: '', rank: 2 };
  if (d < 0) return { text: tn(-d, 'Overdue {n} day', 'Overdue {n} days'), tone: 'late', rank: 0 };
  if (d === 0) return { text: t('Due today'), tone: 'late', rank: 0 };
  return { text: tn(d, 'Due in {n} day', 'Due in {n} days'), tone: d <= 3 ? 'warn' : '', rank: 1 };
}

export function PaymentsPage() {
  const { toast } = useApp();
  const { data, error, loading, setData } = useLoad<{ payments: Payment[] }>('/api/payments');
  const ships = useLoad<{ shipments: Shipment[] }>('/api/shipments');
  const fx = useLoad<Rates>('/api/fx');
  const [editing, setEditing] = useState<Payment | 'new' | null>(null);
  const rate = fx.data?.rates.IDR ?? null;
  const list = data?.payments ?? [];

  const rows = useMemo(() => [...list].sort((a, b) => statusOf(a).rank - statusOf(b).rank || (a.due_date || '9').localeCompare(b.due_date || '9')), [list]);
  const open = list.filter((p) => !p.paid_on);
  const overdue = open.filter((p) => statusOf(p).rank === 0);
  const received = list.filter((p) => p.paid_on);
  const sum = (ps: Payment[]) => ps.reduce((n, p) => n + p.amount_usd, 0);
  const shipName = (id: number | null) => ships.data?.shipments.find((s) => s.id === id)?.reference ?? '';

  async function markPaid(p: Payment) {
    const today = new Date();
    const iso = new Date(today.getTime() - today.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    try {
      const next = await api<Payment>(`/api/payments/${p.id}`, { method: 'PATCH', body: { paid_on: iso, paid_idr: rate ? Math.round(p.amount_usd * rate) : 0 } });
      setData((d) => (d ? { payments: d.payments.map((x) => (x.id === p.id ? next : x)) } : d));
      toast('Marked as paid. Edit it to put in the exact rupiah you received.');
    } catch (e) {
      toast((e as Error).message);
    }
  }

  return (
    <div className="pad">
      <PageHead title={t('Payments')} actions={<button className="btn" onClick={() => setEditing('new')}><Icon name="plus" size={16} />{t('Add payment')}</button>}>
        {t('Deposits and balances you are owed for each shipment, with their value in rupiah at today\'s rate.')}
      </PageHead>
      {error && <Banner tone="bad">{error}</Banner>}
      {loading && !data && <Loading />}
      {data && (
        <dl className="facts wide">
          <div><dt>{t('Waiting to be paid')}</dt><dd><b>{money(sum(open))}</b>{rate ? <span className="faint"> {t('about {v}', { v: idr(Math.round(sum(open) * rate)) })}</span> : null}</dd></div>
          <div><dt>{t('Overdue')}</dt><dd><b className={overdue.length ? 'late' : undefined}>{money(sum(overdue))}</b> <span className="faint">{tn(overdue.length, '{n} payment', '{n} payments')}</span></dd></div>
          <div><dt>{t('Received')}</dt><dd><b>{money(sum(received))}</b>{received.some((p) => p.paid_idr) ? <span className="faint"> {idr(received.reduce((n, p) => n + p.paid_idr, 0))}</span> : null}</dd></div>
        </dl>
      )}
      {data && list.length === 0 && <Empty title={t('No payments yet')}>{t('Add the deposit and balance for a shipment, and Muara reminds you when each one is due.')}</Empty>}
      {list.length > 0 && (
        <div className="panel scroll">
          <table className="minw">
            <thead><tr><th>{t('Payment')}</th><th>{t('Status')}</th><th className="r">{t('Amount')}</th><th className="r hide-s">{t('In rupiah')}</th><th className="hide-s">{t('Shipment')}</th><th /></tr></thead>
            <tbody>
              {rows.map((p) => {
                const st = statusOf(p);
                return (
                  <tr key={p.id} onClick={() => setEditing(p)}>
                    <td><button className="rb" onClick={(e) => { e.stopPropagation(); setEditing(p); }}>{p.label ? t(p.label) : t('Payment')}</button><small className="block faint">{p.buyer}{p.method ? `, ${t(p.method)}` : ''}</small></td>
                    <td className={`nw ${st.tone === 'ok' ? 'ok' : st.tone === 'late' ? 'late' : ''}`}>{st.text}{p.due_date && !p.paid_on ? <small className="block faint">{day(p.due_date)}</small> : null}</td>
                    <td className="r nw">{money(p.amount_usd, 2)}</td>
                    <td className="r hide-s mute nw">{p.paid_idr ? idr(p.paid_idr) : rate ? t('about {v}', { v: idr(Math.round(p.amount_usd * rate)) }) : '–'}</td>
                    <td className="hide-s mute">{shipName(p.shipment_id) || '–'}</td>
                    <td className="r">{!p.paid_on && <button className="btn s sm" onClick={(e) => { e.stopPropagation(); markPaid(p); }}>{t('Mark paid')}</button>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {fx.data && <p className="faint mt">{t('1 US dollar = Rp {rate}, European Central Bank rate for {date}.', { rate: fmt(fx.data.rates.IDR ?? 0), date: day(fx.data.date) })}</p>}
      <Dialog open={editing !== null} title={editing === 'new' ? t('Add payment') : t('Edit payment')} onClose={() => setEditing(null)}>
        <PaymentForm
          initial={editing === 'new' ? null : editing}
          shipments={ships.data?.shipments ?? []}
          rate={rate}
          onCancel={() => setEditing(null)}
          onSaved={(p) => { setData((d) => ({ payments: d ? (d.payments.some((x) => x.id === p.id) ? d.payments.map((x) => (x.id === p.id ? p : x)) : [p, ...d.payments]) : [p] })); setEditing(null); }}
          onDeleted={(id) => { setData((d) => (d ? { payments: d.payments.filter((x) => x.id !== id) } : d)); setEditing(null); }}
        />
      </Dialog>
    </div>
  );
}

function PaymentForm({ initial, shipments, rate, onSaved, onDeleted, onCancel }: {
  initial: Payment | null; shipments: Shipment[]; rate: number | null;
  onSaved: (p: Payment) => void; onDeleted: (id: number) => void; onCancel: () => void;
}) {
  const { toast } = useApp();
  const [v, setV] = useState<PaymentInput>(() => initial
    ? { shipment_id: initial.shipment_id, buyer: initial.buyer, label: initial.label, method: initial.method, amount_usd: initial.amount_usd, due_date: initial.due_date, paid_on: initial.paid_on, paid_idr: initial.paid_idr, note: initial.note }
    : { shipment_id: null, buyer: '', label: t('Deposit'), method: METHODS[0]!, amount_usd: 0, due_date: '', paid_on: '', paid_idr: 0, note: '' });
  const [err, setErr] = useState<Record<string, string>>({});
  const set = <K extends keyof PaymentInput>(k: K, x: PaymentInput[K]) => setV((y) => ({ ...y, [k]: x }));

  function pickShipment(id: number | null) {
    const s = shipments.find((x) => x.id === id);
    setV((y) => ({ ...y, shipment_id: id, buyer: s ? s.buyer : y.buyer, amount_usd: y.amount_usd || (s && y.label === t('Deposit') ? Math.round(s.value_usd * 0.3) : y.amount_usd) }));
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    const er: Record<string, string> = {};
    if (!(v.amount_usd > 0)) er.amount_usd = t('Enter the amount in US dollars.');
    setErr(er);
    if (Object.keys(er).length) return;
    try {
      const saved = initial
        ? await api<Payment>(`/api/payments/${initial.id}`, { method: 'PATCH', body: v })
        : await api<Payment>('/api/payments', { method: 'POST', body: v });
      toast(initial ? t('Payment saved') : t('Payment added'));
      onSaved(saved);
    } catch (x) {
      if (x instanceof ApiError && x.fields) setErr(Object.fromEntries(x.fields.map((f) => [f.path, f.message])));
      toast((x as Error).message);
    }
  }

  return (
    <form className="fgrid" onSubmit={submit} noValidate>
      <Field label={t('Shipment')} span>
        <select value={v.shipment_id ?? ''} onChange={(e) => pickShipment(e.target.value ? Number(e.target.value) : null)}>
          <option value="">{t('Not tied to a shipment')}</option>
          {shipments.map((s) => <option key={s.id} value={s.id}>{s.reference}, {s.buyer}</option>)}
        </select>
      </Field>
      <Field label={t('What it is')}><input value={v.label} onChange={(e) => set('label', e.target.value)} maxLength={80} placeholder={t('Deposit, balance')} /></Field>
      <Field label={t('From')}><input value={v.buyer} onChange={(e) => set('buyer', e.target.value)} maxLength={160} /></Field>
      <Field label={t('Amount (USD)')} error={err.amount_usd} hint={rate && v.amount_usd ? `About ${idr(Math.round(v.amount_usd * rate))} today` : undefined}>
        <input type="number" min={0} step="any" value={v.amount_usd || ''} onChange={(e) => set('amount_usd', Number(e.target.value))} />
      </Field>
      <Field label={t('How they pay')}>
        <select value={v.method} onChange={(e) => set('method', e.target.value)}>{METHODS.map((m) => <option key={m} value={m}>{t(m)}</option>)}</select>
      </Field>
      <Field label={t('Due on')} error={err.due_date}><input type="date" value={v.due_date} onChange={(e) => set('due_date', e.target.value)} /></Field>
      <Field label={t('Paid on')} error={err.paid_on}><input type="date" value={v.paid_on} onChange={(e) => set('paid_on', e.target.value)} /></Field>
      <Field label={t('Rupiah received')} hint={t('What reached your bank, after fees')} span><input type="number" min={0} step="any" value={v.paid_idr || ''} onChange={(e) => set('paid_idr', Number(e.target.value))} /></Field>
      <Field label={t('Note')} span><textarea rows={2} value={v.note} onChange={(e) => set('note', e.target.value)} maxLength={1000} /></Field>
      <div className="factions span">
        {initial && <button type="button" className="btn s danger" onClick={async () => {
          if (!window.confirm(t('Delete this payment?'))) return;
          try { await api(`/api/payments/${initial.id}`, { method: 'DELETE' }); onDeleted(initial.id); toast('Payment deleted'); } catch (x) { toast((x as Error).message); }
        }}>{t('Delete')}</button>}
        <span className="grow" />
        <button type="button" className="btn s" onClick={onCancel}>{t('Cancel')}</button>
        <button className="btn">{initial ? t('Save payment') : t('Add payment')}</button>
      </div>
    </form>
  );
}
