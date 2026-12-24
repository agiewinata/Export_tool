import { useState } from 'react';
import { api, type Deal, type DealInput } from '../api';
import { fmt, moneyShort } from '../format';
import { useApp, useLoad } from '../state';
import { Banner, Dialog, Field, Loading, PageHead } from '../components/ui';
import { Icon } from '../components/Icon';
import { TrustPanel, VerdictPill } from '../components/TrustPanel';
import type { Verdict } from '../api';
import { k, t } from '../i18n';

const mailOf = (s: string) => s.match(/[^\s@·,;]+@[^\s@·,;]+\.[a-z]{2,}/i)?.[0] ?? '';
const siteOf = (s: string) => s.replace(mailOf(s), '').match(/(https?:\/\/)?([a-z0-9-]+\.)+[a-z]{2,}(\/[^\s·,;]*)?/i)?.[0] ?? '';

export const STAGES = [k('Found'), k('Contacted'), k('Samples sent'), k('Negotiating'), k('Won'), k('Lost')];

const value = (d: Deal | DealInput) => d.tonnes * 1000 * d.price_usd_kg;

export function DealsPage() {
  const { meta, toast } = useApp();
  const { data, error, loading, setData } = useLoad<{ deals: Deal[] }>('/api/deals');
  const trust = useLoad<{ verdicts: Array<{ name: string; country: string; verdict: Verdict }> }>('/api/trust');
  const verdictOf = (d: Deal) => trust.data?.verdicts.find((v) => v.name.trim().toLowerCase() === d.buyer.trim().toLowerCase() && v.country === d.buyer_country)?.verdict;
  const [editing, setEditing] = useState<Deal | 'new' | null>(null);
  const deals = data?.deals ?? [];
  const open = deals.filter((d) => d.stage < 4);

  const put = (d: Deal) => setData((x) => (x ? { deals: x.deals.some((y) => y.id === d.id) ? x.deals.map((y) => (y.id === d.id ? d : y)) : [d, ...x.deals] } : { deals: [d] }));

  async function move(d: Deal, stage: number) {
    put({ ...d, stage });
    try {
      put(await api<Deal>(`/api/deals/${d.id}`, { method: 'PATCH', body: { stage } }));
    } catch (e) {
      put(d);
      toast((e as Error).message);
    }
  }

  return (
    <div className="pad">
      <PageHead title={t('Deals')} actions={<button className="btn" onClick={() => setEditing('new')}><Icon name="plus" size={16} />{t('Add deal')}</button>}>
        {t('{n} open, worth about {value}. Buyers you add from the Buyers page land in Found.', { n: open.length, value: moneyShort(open.reduce((n, d) => n + value(d), 0)) })}
      </PageHead>
      {error && <Banner tone="bad">{error}</Banner>}
      {loading && !data && <Loading />}
      {data && (
        <div className="kanban">
          {STAGES.map((label, stage) => {
            const col = deals.filter((d) => d.stage === stage);
            return (
              <section className="col" key={label} aria-labelledby={`st${stage}`}>
                <h3 id={`st${stage}`}>{t(label)} <span>{col.length}</span></h3>
                {col.length === 0 && <p className="faint colempty">{t('None')}</p>}
                {col.map((d) => (
                  <article className="deal" key={d.id}>
                    <button className="dealname" onClick={() => setEditing(d)}>{d.buyer}</button>
                    {verdictOf(d) && <span className="dealtrust"><VerdictPill v={verdictOf(d)!}>{verdictOf(d) === 'pass' ? t('Buyer check passed') : verdictOf(d) === 'fail' ? t('Buyer check failed') : t('Buyer check: look again')}</VerdictPill></span>}
                    <p>{meta.products.find((p) => p.id === d.product)?.name ?? d.product}{d.buyer_country ? `, ${meta.markets.find((m) => m.iso3 === d.buyer_country)?.name ?? d.buyer_country}` : ''}</p>
                    {d.next_step && <p className="nx">{t('Next:')} {d.next_step}</p>}
                    <div className="mv">
                      <button onClick={() => move(d, stage - 1)} disabled={stage === 0} aria-label={t('Move {buyer} back to {stage}', { buyer: d.buyer, stage: t(STAGES[stage - 1] ?? '') })}><Icon name="left" size={16} /></button>
                      <span className="v">{d.tonnes ? `${fmt(d.tonnes, 1)} t` : ''}{d.tonnes && d.price_usd_kg ? `, ${moneyShort(value(d))}` : ''}</span>
                      <button onClick={() => move(d, stage + 1)} disabled={stage === STAGES.length - 1} aria-label={t('Move {buyer} on to {stage}', { buyer: d.buyer, stage: t(STAGES[stage + 1] ?? '') })}><Icon name="right" size={16} /></button>
                    </div>
                  </article>
                ))}
              </section>
            );
          })}
        </div>
      )}
      <Dialog open={editing !== null} title={editing === 'new' ? t('Add deal') : t('Edit deal')} onClose={() => setEditing(null)}>
        <DealForm
          initial={editing === 'new' ? null : editing}
          onCancel={() => setEditing(null)}
          onSaved={(d) => { put(d); setEditing(null); }}
          onDeleted={(id) => { setData((x) => (x ? { deals: x.deals.filter((y) => y.id !== id) } : x)); setEditing(null); }}
        />
        {editing && editing !== 'new' && (
          <div className="dtrust">
            <TrustPanel name={editing.buyer} country={editing.buyer_country} website={siteOf(editing.contact)} email={mailOf(editing.contact)} onResult={() => trust.reload()} />
          </div>
        )}
      </Dialog>
    </div>
  );
}

function DealForm({ initial, onSaved, onDeleted, onCancel }: { initial: Deal | null; onSaved: (d: Deal) => void; onDeleted: (id: number) => void; onCancel: () => void }) {
  const { meta, toast } = useApp();
  const [v, setV] = useState<DealInput>(() => initial
    ? { buyer: initial.buyer, buyer_country: initial.buyer_country, contact: initial.contact, product: initial.product, tonnes: initial.tonnes, price_usd_kg: initial.price_usd_kg, stage: initial.stage, next_step: initial.next_step }
    : { buyer: '', buyer_country: 'MYS', contact: '', product: 'coffee', tonnes: 0, price_usd_kg: 0, stage: 0, next_step: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof DealInput>(k: K, x: DealInput[K]) => setV((y) => ({ ...y, [k]: x }));

  return (
    <form className="fgrid" noValidate onSubmit={async (e) => {
      e.preventDefault();
      if (!v.buyer.trim()) { setErr(t('Who is the buyer?')); return; }
      setBusy(true);
      try {
        onSaved(initial ? await api<Deal>(`/api/deals/${initial.id}`, { method: 'PATCH', body: v }) : await api<Deal>('/api/deals', { method: 'POST', body: v }));
        toast(initial ? t('Deal saved') : t('Deal added'));
      } catch (x) { toast((x as Error).message); } finally { setBusy(false); }
    }}>
      <Field label={t('Buyer')} error={err} span><input value={v.buyer} onChange={(e) => { set('buyer', e.target.value); setErr(''); }} maxLength={160} /></Field>
      <Field label={t('Country')}>
        <select value={v.buyer_country} onChange={(e) => set('buyer_country', e.target.value)}>
          {meta.markets.map((m) => <option key={m.iso3} value={m.iso3}>{m.name}</option>)}
        </select>
      </Field>
      <Field label={t('Product')}>
        <select value={v.product} onChange={(e) => set('product', e.target.value)}>
          {meta.products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </Field>
      <Field label={t('Tonnes')}><input type="number" min={0} step="any" value={v.tonnes || ''} onChange={(e) => set('tonnes', Number(e.target.value))} /></Field>
      <Field label={t('Price per kg (USD)')}><input type="number" min={0} step="any" value={v.price_usd_kg || ''} onChange={(e) => set('price_usd_kg', Number(e.target.value))} /></Field>
      <Field label={t('Stage')}>
        <select value={v.stage} onChange={(e) => set('stage', Number(e.target.value))}>
          {STAGES.map((s, i) => <option key={s} value={i}>{t(s)}</option>)}
        </select>
      </Field>
      <Field label={t('Next step')}><input value={v.next_step} onChange={(e) => set('next_step', e.target.value)} maxLength={300} /></Field>
      <Field label={t('Contact')} hint={t('Email, phone or website')} span><input value={v.contact} onChange={(e) => set('contact', e.target.value)} maxLength={300} /></Field>
      <div className="factions span">
        {initial && <button type="button" className="btn s danger" onClick={async () => {
          if (!window.confirm(t('Delete the deal with {buyer}?', { buyer: initial.buyer }))) return;
          try { await api(`/api/deals/${initial.id}`, { method: 'DELETE' }); onDeleted(initial.id); toast(t('Deal deleted')); } catch (x) { toast((x as Error).message); }
        }}>{t('Delete')}</button>}
        <span className="grow" />
        <button type="button" className="btn s" onClick={onCancel}>{t('Cancel')}</button>
        <button className="btn" disabled={busy}>{initial ? t('Save deal') : t('Add deal')}</button>
      </div>
    </form>
  );
}
