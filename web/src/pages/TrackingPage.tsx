import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { Shipment } from '../api';
import { day, money, tonnes } from '../format';
import { isLate } from '../lib/geo';
import { useApp, useLoad } from '../state';
import { etaOf, ShipmentDetail, statusText } from '../components/ShipmentDetail';
import { ShipmentForm } from '../components/ShipmentForm';
import { Banner, Dialog, Empty, Loading, PageHead } from '../components/ui';
import { Icon } from '../components/Icon';
import { t } from '../i18n';

/** On the way first, then arrived, then paid */
const rank = (s: Shipment) => (s.step < 5 ? 0 : s.step < 8 ? 1 : 2);

export function TrackingPage() {
  const { meta } = useApp();
  const [params, setParams] = useSearchParams();
  const { data, error, loading, setData } = useLoad<{ shipments: Shipment[] }>('/api/shipments', { pollMs: 60_000, shouldPoll: () => true });
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState<Shipment | null | 'new'>(null);
  const sel = Number(params.get('id')) || null;

  useEffect(() => {
    if (params.get('new') === '1') {
      setEditing('new');
      params.delete('new');
      setParams(params, { replace: true });
    }
  }, [params, setParams]);

  const all = data?.shipments ?? [];
  const rows = useMemo(() => {
    const t = q.trim().toLowerCase();
    return [...all]
      .filter((s) => !t || `${s.reference} ${s.buyer} ${s.tracking_number} ${s.to_port}`.toLowerCase().includes(t))
      .sort((a, b) => rank(a) - rank(b) || (etaOf(a) || '9').localeCompare(etaOf(b) || '9'));
  }, [all, q]);
  const cur = all.find((s) => s.id === sel) ?? null;

  const select = (id: number | null) => {
    if (id) params.set('id', String(id));
    else params.delete('id');
    setParams(params, { replace: true });
  };
  const replace = (s: Shipment) => setData((d) => (d ? { shipments: d.shipments.some((x) => x.id === s.id) ? d.shipments.map((x) => (x.id === s.id ? s : x)) : [s, ...d.shipments] } : { shipments: [s] }));

  return (
    <div className="pad">
      <PageHead title={t('Tracking')} actions={<button className="btn" onClick={() => setEditing('new')}><Icon name="plus" size={16} />{t('Add shipment')}</button>}>
        {t('Every load from booking to payment. Add the bill of lading, booking or container number and Muara checks with the carrier every 30 minutes.')}
      </PageHead>
      {!meta.keys.terminal49 && (
        <Banner tone="warn">{t('Carrier tracking is off because there is no Terminal49 key yet. You can still add shipments and move them through the steps yourself. The Data sources page explains how to add a key.')}</Banner>
      )}
      {error && <Banner tone="bad">{error}</Banner>}
      {loading && !data && <Loading>{t('Loading shipments')}</Loading>}
      {data && all.length === 0 && (
        <Empty title={t('No shipments yet')}>
          <p>{t('Add your first load to see it here and on the map.')}</p>
          <p style={{ marginTop: 14 }}><button className="btn" onClick={() => setEditing('new')}>{t('Add a shipment')}</button></p>
        </Empty>
      )}
      {all.length > 0 && (
        <>
          <div className="filters">
            <label className="search">
              <span className="sr">{t('Search shipments')}</span>
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Search by reference, buyer or number')} />
            </label>
          </div>
          <div className="split wt">
            <div className="panel scroll">
              <table>
                <thead><tr><th>{t('Shipment')}</th><th className="hide-s">{t('Buyer')}</th><th>{t('Arrives')}</th><th>{t('Where')}</th><th className="hide-s">{t('Progress')}</th></tr></thead>
                <tbody>
                  {rows.map((s) => {
                    const lt = isLate(s);
                    return (
                      <tr key={s.id} aria-selected={cur?.id === s.id} onClick={() => select(s.id)}>
                        <td className="nw"><button className="rb" onClick={(e) => { e.stopPropagation(); select(s.id); }}>{s.reference}</button><small className="block faint">{t('{from} to {to}', { from: s.from_port.slice(2), to: s.to_port.slice(2) })}</small></td>
                        <td className="hide-s mute">{s.buyer}</td>
                        <td className={`nw${lt ? ' late' : ''}`}>{day(etaOf(s)) || '–'}</td>
                        <td className={lt ? 'late' : s.step >= 5 ? 'ok' : undefined}>{statusText(s, meta.steps)}{s.live?.state === 'tracking' && <span className="livedot" title={t('Tracked with the carrier')} />}</td>
                        <td className="hide-s">
                          <span className="prog" aria-label={t('Step {n} of {total}', { n: s.step + 1, total: meta.steps.length })}>{meta.steps.map((_, i) => <i key={i} className={i < s.step ? 'd' : i === s.step ? 'n' : undefined} />)}</span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {cur ? (
              <section className="panel">
                <ShipmentDetail s={cur} onChange={replace} onEdit={() => setEditing(cur)} />
              </section>
            ) : (
              <div className="panel side">
                <h2>{t('Pick a shipment')}</h2>
                <p className="mute">{t('Its steps, live carrier position and dates show here.')}</p>
                <dl className="kv">
                  <div><dt>{t('On the way')}</dt><dd>{all.filter((s) => s.step < 5).length}</dd></div>
                  <div><dt>{t('Running late')}</dt><dd className={all.some(isLate) ? 'late' : undefined}>{all.filter(isLate).length}</dd></div>
                  <div><dt>{t('Weight on the way')}</dt><dd>{tonnes(all.filter((s) => s.step < 5).reduce((n, s) => n + s.weight_kg, 0))}</dd></div>
                  <div><dt>{t('Waiting for payment')}</dt><dd>{money(all.filter((s) => s.step < 8).reduce((n, s) => n + s.value_usd, 0))}</dd></div>
                </dl>
              </div>
            )}
          </div>
        </>
      )}
      <Dialog open={editing !== null} title={editing === 'new' ? t('Add shipment') : t('Edit shipment')} onClose={() => setEditing(null)} wide>
        <ShipmentForm
          initial={editing === 'new' ? null : editing}
          onCancel={() => setEditing(null)}
          onSaved={(s) => { replace(s); setEditing(null); select(s.id); }}
          onDeleted={(id) => { setData((d) => (d ? { shipments: d.shipments.filter((x) => x.id !== id) } : d)); setEditing(null); select(null); }}
        />
      </Dialog>
    </div>
  );
}
