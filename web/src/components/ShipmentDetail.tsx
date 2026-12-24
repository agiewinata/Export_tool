import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { Payment } from '../api';
import { api, type Shipment } from '../api';
import { ago, day, daysUntil, money, tonnes } from '../format';
import { isLate, voyageFraction } from '../lib/geo';
import { useApp } from '../state';
import { Banner } from './ui';
import { Icon } from './Icon';

export function portName(code: string, ports: Array<{ code: string; name: string }>): string {
  return ports.find((p) => p.code === code)?.name ?? code;
}

export function etaOf(s: Shipment): string {
  return (s.live?.ata ?? s.live?.eta ?? s.eta_date ?? '').slice(0, 10);
}

export function statusText(s: Shipment, steps: string[]): string {
  if (s.step >= 5 || s.live?.ata) return steps[Math.max(5, s.step)] ?? 'Arrived';
  if (isLate(s)) return 'Running late';
  return steps[s.step] ?? '';
}

const TRACK_TYPE: Record<string, string> = { bill_of_lading: 'Bill of lading', booking_number: 'Booking number', container: 'Container' };

export function ShipmentDetail({ s, onChange, onEdit }: { s: Shipment; onChange: (s: Shipment) => void; onEdit?: () => void }) {
  const { meta, toast } = useApp();
  const [busy, setBusy] = useState(false);
  const f = voyageFraction(s);
  const pct = Math.round(f * 100);
  const eta = etaOf(s);
  const dLeft = eta ? daysUntil(eta) : null;
  const late = isLate(s);
  const live = s.live;
  const product = meta.products.find((p) => p.id === s.product)?.name ?? s.product;
  const [pays, setPays] = useState<Payment[] | null>(null);
  useEffect(() => {
    let alive = true;
    api<{ payments: Payment[] }>('/api/payments').then((r) => alive && setPays(r.payments.filter((p) => p.shipment_id === s.id)), () => {});
    return () => { alive = false; };
  }, [s.id]);
  const paid = (pays ?? []).filter((p) => p.paid_on).reduce((n, p) => n + p.amount_usd, 0);
  const billed = (pays ?? []).reduce((n, p) => n + p.amount_usd, 0);

  async function refresh() {
    setBusy(true);
    try {
      const next = await api<Shipment>(`/api/shipments/${s.id}/refresh`, { method: 'POST' });
      onChange(next);
      toast(next.live?.state === 'failed' ? 'Tracking could not be updated' : 'Tracking updated');
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function setStep(step: number) {
    try {
      const next = await api<Shipment>(`/api/shipments/${s.id}`, { method: 'PATCH', body: { step } });
      onChange(next);
    } catch (e) {
      toast((e as Error).message);
    }
  }

  return (
    <div className="det">
      <div className="hero">
        <div>
          <p className="lab">{s.reference} · {product}</p>
          <p className="big">{s.from_port.slice(2)} <span className="mute" aria-hidden="true">→</span><span className="sr">to</span> {s.to_port.slice(2)}</p>
        </div>
        <div style={{ textAlign: 'right' }}>
          <p className="lab">{s.live?.ata || s.step >= 5 ? 'Arrived' : 'Arrives'}</p>
          <p className={`num${late ? ' late' : ''}`}>{eta ? day(eta) : 'No date'}</p>
        </div>
      </div>

      <div className="track" role="img" aria-label={`${pct}% of the voyage done`}>
        <div className="ln" />
        <div className="fill" style={{ width: `${pct}%` }} />
        <span className="end a" />
        <span className={`end b${pct >= 100 ? ' on' : ''}`} />
        {pct > 0 && pct < 100 && (
          <svg className="boat" style={{ left: `${pct}%` }} viewBox="0 0 18 18"><path d="M2 6h9l5 3-5 3H2z" fill="currentColor" /></svg>
        )}
      </div>
      <div className="tcodes">
        <span><b>{portName(s.from_port, meta.ports)}</b>{day(live?.atd ?? s.departure_date) || 'Not left yet'}</span>
        <span style={{ textAlign: 'right' }}><b>{portName(s.to_port, meta.ports)}</b>{dLeft !== null && dLeft > 0 && s.step < 5 ? `in ${dLeft} days` : day(eta)}</span>
      </div>

      {late && <div className="note"><b>Running late.</b> {live?.originalEta ? `The carrier moved arrival from ${day(live.originalEta)} to ${day(live.eta)}.` : 'The arrival date has passed. Check with the carrier, or update the step if it has arrived.'}</div>}

      <dl className="kv">
        <div><dt>Buyer</dt><dd>{s.buyer}</dd></div>
        <div><dt>Load</dt><dd>{tonnes(s.weight_kg)}{s.containers ? `, ${s.containers}` : ''}</dd></div>
        <div><dt>Value</dt><dd>{s.value_usd ? `${money(s.value_usd)} ${s.incoterm}` : '–'}</dd></div>
        <div><dt>Vessel</dt><dd>{live?.vesselName || '–'}</dd></div>
      </dl>

      <section aria-labelledby={`lt${s.id}`} className="livebox">
        <div className="ph0">
          <h3 id={`lt${s.id}`}>Live tracking</h3>
          {s.tracking_number && meta.keys.terminal49 && (
            <button className="btn s sm" onClick={refresh} disabled={busy}><Icon name="refresh" size={16} />{busy ? 'Checking' : 'Check now'}</button>
          )}
        </div>
        {!meta.keys.terminal49 ? (
          <Banner tone="warn">Live tracking needs a Terminal49 key. Until then the ship on the map is placed from your own dates. The Data sources page says how to add one.</Banner>
        ) : !s.tracking_number ? (
          <Banner>Add a bill of lading, booking or container number to this shipment to track it with the carrier.</Banner>
        ) : !live ? (
          <p className="mute">Waiting for the first check of {TRACK_TYPE[s.tracking_type] ?? 'number'} {s.tracking_number}.</p>
        ) : (
          <>
            <p className={live.state === 'failed' ? 'late' : live.state === 'tracking' ? 'ok' : 'mute'}>{live.message}</p>
            {live.lastError && <p className="late">The latest check did not work ({live.lastError.replace(/\.$/, '')}). The details below are from the last check that did.</p>}
            <dl className="kv tight">
              <div><dt>Carrier</dt><dd>{live.carrier || '–'}</dd></div>
              <div><dt>Carrier ETA</dt><dd>{day(live.eta) || '–'}</dd></div>
              <div><dt>Ship position</dt><dd>{live.position ? `${live.position.lat.toFixed(2)}, ${live.position.lon.toFixed(2)}` : '–'}</dd></div>
              <div><dt>Speed</dt><dd>{live.position?.speedKnots != null ? `${live.position.speedKnots} knots` : '–'}</dd></div>
            </dl>
            {live.positionNote && <p className="faint">{live.positionNote}</p>}
            {live.containers.length > 0 && <p className="faint">Containers: {live.containers.map((c) => `${c.number}${c.status ? ` (${c.status})` : ''}`).join(', ')}</p>}
            <p className="faint">Checked {ago(live.checkedAt)}{live.position?.at ? `, position from ${day(live.position.at)}` : ''}.</p>
          </>
        )}
      </section>

      {pays && (
        <p className="paysum">
          {pays.length === 0 ? 'No payments added for this shipment yet. ' : `Paid ${money(paid)} of ${money(billed)}${s.value_usd && Math.round(billed) !== Math.round(s.value_usd) ? ` (the shipment is worth ${money(s.value_usd)})` : ''}. `}
          <Link to="/payments">{pays.length ? 'See payments' : 'Add the deposit and balance'}</Link>
        </p>
      )}

      <h3 className="mt">Steps</h3>
      <ol className="steps">
        {meta.steps.map((label, i) => (
          <li key={label} className={i < s.step ? 'd' : i === s.step ? 'n' : undefined}>
            <button className="stepbtn" onClick={() => setStep(i)} aria-label={`Set step to ${label}`} aria-pressed={i === s.step}>{label}</button>
            <span />
          </li>
        ))}
      </ol>
      <p className="faint">Tap a step to move the shipment there.{meta.keys.terminal49 && s.tracking_number ? ' Live tracking also moves it to Loaded, At sea and Arrived.' : ''}</p>
      {s.notes && <p className="notes">{s.notes}</p>}
      {onEdit && <div className="acts"><button className="btn s" onClick={onEdit}><Icon name="edit" size={16} />Edit shipment</button></div>}
    </div>
  );
}
