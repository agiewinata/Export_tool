import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import maplibregl, { type GeoJSONSource, type Map as MLMap } from 'maplibre-gl';
import type { Feature } from 'geojson';
import { api, type Shipment } from '../api';
import { day, daysUntil } from '../format';
import { along, isLate, upTo, voyageFraction, type LonLat } from '../lib/geo';
import { useApp, useLoad } from '../state';
import { etaOf, ShipmentDetail, statusText } from '../components/ShipmentDetail';
import { Banner, Empty, Loading } from '../components/ui';
import { Icon } from '../components/Icon';
import { t } from '../i18n';

import 'maplibre-gl/dist/maplibre-gl.css';
import { MAP_STYLE } from '../lib/geo';
const ACC = '#2453e6';
const LATE = '#c4412b';

type Route = { points: LonLat[]; km: number };

/** Planned sea routes, fetched once per port pair */
export function useRoutes(pairs: Array<[string, string]>) {
  const [routes, setRoutes] = useState<Record<string, Route>>({});
  const key = pairs.map((p) => p.join('>')).sort().join(',');
  useEffect(() => {
    let alive = true;
    const want = [...new Set(pairs.map((p) => p.join('>')))].filter((k) => !routes[k]);
    if (!want.length) return;
    Promise.all(want.map(async (k) => {
      const [from, to] = k.split('>');
      try {
        return [k, await api<Route>(`/api/route?from=${from}&to=${to}`)] as const;
      } catch {
        return [k, null] as const;
      }
    })).then((res) => {
      if (!alive) return;
      setRoutes((r) => {
        const next = { ...r };
        for (const [k, v] of res) if (v) next[k] = v;
        return next;
      });
    });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return routes;
}

/** Where to draw a ship: the carrier's live position if there is one, otherwise placed along the route by date */
export function shipPoint(s: Shipment, route: Route | undefined): { at: LonLat; live: boolean } | null {
  if (s.live?.position) {
    const { lon, lat } = s.live.position;
    // Put the ship on the same copy of the world as its route (matters near the date line)
    const near = route ? along(route.points, voyageFraction(s, route.points))[0] : lon;
    const shifted = [lon, lon + 360, lon - 360].sort((a, b) => Math.abs(a - near) - Math.abs(b - near))[0]!;
    return { at: [shifted, lat], live: true };
  }
  if (!route) return null;
  return { at: along(route.points, voyageFraction(s, route.points)), live: false };
}

export function MapPage() {
  const { meta } = useApp();
  const { data, error, loading, setData } = useLoad<{ shipments: Shipment[] }>('/api/shipments', { pollMs: 60_000, shouldPoll: () => true });
  const [tab, setTab] = useState<'sea' | 'all'>('sea');
  const [sel, setSel] = useState<number | null>(null);
  const all = data?.shipments ?? [];
  const list = useMemo(() => {
    const rows = tab === 'sea' ? all.filter((s) => s.step < 5) : all;
    return [...rows].sort((a, b) => (etaOf(a) || '9').localeCompare(etaOf(b) || '9'));
  }, [all, tab]);
  const routes = useRoutes(all.map((s) => [s.from_port, s.to_port]));
  const selected = all.find((s) => s.id === sel) ?? null;
  const atSea = all.filter((s) => s.step === 4 || (s.live?.atd && !s.live?.ata)).length;
  const late = all.filter(isLate).length;
  const next = [...all].filter((s) => s.step < 5 && !isLate(s) && etaOf(s)).sort((a, b) => etaOf(a).localeCompare(etaOf(b)))[0];

  function replace(s: Shipment) {
    setData((d) => (d ? { shipments: d.shipments.map((x) => (x.id === s.id ? s : x)) } : d));
  }

  return (
    <div className="mapview">
      <div className="mapwrap">
        <ShipMap shipments={all} routes={routes} selected={sel} onSelect={setSel} />
        <div className="maphead">
          <h1>{t('Your shipments')}</h1>
          <span className="stat"><b>{atSea}</b> {t('at sea')}</span>
          <span className="stat"><b className={late ? 'late' : undefined}>{late}</b> {t('running late')}</span>
          {next && <span className="stat">{t('Next arrival')} <b>{day(etaOf(next))}</b></span>}
        </div>
        <div className="legend">
          <span><i className="dot live" />{t('Live position from the carrier')}</span>
          <span><i className="dot est" />{t('Placed by your dates')}</span>
        </div>
      </div>
      <aside className="board" aria-label={t('Shipment board')}>
        <div className="bhead">
          <div className="tabs" role="group" aria-label={t('Which shipments')}>
            <button aria-pressed={tab === 'sea'} onClick={() => setTab('sea')}>{t('On the way')}</button>
            <button aria-pressed={tab === 'all'} onClick={() => setTab('all')}>{t('All')}</button>
          </div>
          <Link className="btn s sm" to="/tracking?new=1"><Icon name="plus" size={16} />{t('Add')}</Link>
        </div>
        {error && <div className="det"><Banner tone="bad">{error}</Banner></div>}
        {loading && !data && <div className="det"><Loading>{t('Loading shipments')}</Loading></div>}
        {data && all.length === 0 && (
          <Empty title={t('No shipments yet')}>
            <p>{t('Add a shipment and it shows up here and on the map. With a Terminal49 key, its ship moves with the carrier\'s own position.')}</p>
            <p style={{ marginTop: 14 }}><Link className="btn" to="/tracking?new=1">{t('Add a shipment')}</Link></p>
          </Empty>
        )}
        {selected ? (
          <>
            <button className="backrow" onClick={() => setSel(null)}><Icon name="left" size={16} />{t('All shipments')}</button>
            <ShipmentDetail s={selected} onChange={replace} />
            <div className="det" style={{ paddingTop: 0 }}><Link className="btn s" to={`/tracking?id=${selected.id}`}>{t('Open in Tracking')}</Link></div>
          </>
        ) : (
          <ul className="rows">
            {list.map((s) => {
              const eta = etaOf(s);
              const d = eta ? daysUntil(eta) : null;
              const lt = isLate(s);
              return (
                <li key={s.id}>
                  <button className="row" aria-pressed={false} onClick={() => setSel(s.id)}>
                    <span className="codes">{s.from_port.slice(2)}<i aria-hidden="true" /><span className="sr">{t('to')}</span>{s.to_port.slice(2)}</span>
                    <span className="eta">{eta ? day(eta) : '–'}</span>
                    <span className="sub">{s.buyer} · {meta.products.find((p) => p.id === s.product)?.name ?? s.product}</span>
                    <span className={`st${lt ? ' late' : s.step >= 5 ? ' ok' : ''}`}>{statusText(s, meta.steps)}{d !== null && d > 0 && s.step < 5 && !lt ? t(', {n} d', { n: d }) : ''}</span>
                  </button>
                </li>
              );
            })}
            {data && all.length > 0 && list.length === 0 && <li className="det mute">{t('Nothing on the way right now. Switch to All to see past shipments.')}</li>}
          </ul>
        )}
      </aside>
    </div>
  );
}

function ShipMap({ shipments, routes, selected, onSelect }: {
  shipments: Shipment[];
  routes: Record<string, Route>;
  selected: number | null;
  onSelect: (id: number) => void;
}) {
  const { meta } = useApp();
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<MLMap | null>(null);
  const markers = useRef<maplibregl.Marker[]>([]);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState('');
  const fitted = useRef(false);

  useEffect(() => {
    if (!el.current) return;
    const m = new maplibregl.Map({
      container: el.current,
      style: MAP_STYLE,
      center: [110, 2],
      zoom: 3,
      minZoom: 1.5,
      attributionControl: { compact: true },
      dragRotate: false,
      pitchWithRotate: false,
    });
    m.touchZoomRotate.disableRotation();
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right');
    m.on('load', () => {
      m.addSource('routes', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      m.addSource('trails', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      m.addLayer({ id: 'routes', type: 'line', source: 'routes', layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': ['case', ['get', 'sel'], ACC, '#8a909c'], 'line-width': ['case', ['get', 'sel'], 2.4, 1.3], 'line-dasharray': [1, 2.5], 'line-opacity': ['case', ['get', 'sel'], 1, 0.8] } });
      m.addLayer({ id: 'trails', type: 'line', source: 'trails', layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': ['case', ['get', 'late'], LATE, ACC], 'line-width': ['case', ['get', 'sel'], 3, 2] } });
      setReady(true);
    });
    m.on('error', (e) => {
      const msg = (e.error as Error | undefined)?.message ?? '';
      if (!m.loaded() && /style|fetch|Failed/i.test(msg)) setFailed(t('The map tiles from OpenFreeMap did not load. Check your internet connection.'));
    });
    map.current = m;
    return () => { m.remove(); map.current = null; };
  }, []);

  // Draw routes, trails and markers whenever data changes
  useEffect(() => {
    const m = map.current;
    if (!m || !ready) return;
    const rf: Feature[] = [];
    const tf: Feature[] = [];
    for (const mk of markers.current) mk.remove();
    markers.current = [];
    const bounds = new maplibregl.LngLatBounds();
    const usedPorts = new Set<string>();
    // Frame the ships that are at sea; if none are, frame everything still on the way
    const atSea = shipments.some((x) => x.step === 4);
    const frames = (x: Shipment) => (atSea ? x.step === 4 : x.step < 5);

    for (const s of shipments) {
      const r = routes[`${s.from_port}>${s.to_port}`];
      const isSel = s.id === selected;
      const lt = isLate(s);
      const active = s.step < 5;
      if (r && (active || isSel)) {
        rf.push({ type: 'Feature', properties: { sel: isSel }, geometry: { type: 'LineString', coordinates: r.points } });
        const f = voyageFraction(s, r.points);
        if (f > 0) tf.push({ type: 'Feature', properties: { sel: isSel, late: lt }, geometry: { type: 'LineString', coordinates: upTo(r.points, f) } });
        if (frames(s)) for (const p of r.points) bounds.extend(p as [number, number]);
        usedPorts.add(s.from_port);
        usedPorts.add(s.to_port);
      }
      const pt = shipPoint(s, r);
      if (pt && (active || isSel)) {
        const b = document.createElement('button');
        b.className = `ship${isSel ? ' sel' : ''}${lt ? ' late' : ''}${pt.live ? ' live' : ' est'}`;
        b.setAttribute('aria-label', t('{ref} to {port}', { ref: s.reference, port: s.to_port }) + (pt.live ? t(', live position') : t(', placed by dates')));
        // The heading can come from the carrier's data, so it is forced to a number before it goes into the page
        const raw = Number(s.live?.position?.heading ?? bearingAt(r?.points, voyageFraction(s, r?.points)));
        const heading = Number.isFinite(raw) ? Math.round(raw) % 360 : 90;
        b.innerHTML = `<svg viewBox="0 0 24 24" style="transform:rotate(${heading}deg)"><path d="M12 3 18 20 12 16 6 20Z"/></svg>`;
        b.addEventListener('click', (e) => { e.stopPropagation(); onSelect(s.id); });
        markers.current.push(new maplibregl.Marker({ element: b }).setLngLat(pt.at).addTo(m));
        if (frames(s)) bounds.extend(pt.at as [number, number]);
      }
    }
    for (const code of usedPorts) {
      const p = meta.ports.find((x) => x.code === code);
      if (!p) continue;
      const d = document.createElement('div');
      d.className = 'portmk';
      d.innerHTML = `<i></i><span>${code.slice(2)}</span>`;
      d.title = p.name;
      markers.current.push(new maplibregl.Marker({ element: d, anchor: 'left', offset: [-5, 0] }).setLngLat([p.lon, p.lat]).addTo(m));
    }
    (m.getSource('routes') as GeoJSONSource).setData({ type: 'FeatureCollection', features: rf });
    (m.getSource('trails') as GeoJSONSource).setData({ type: 'FeatureCollection', features: tf });

    if (!fitted.current && !bounds.isEmpty()) {
      fitted.current = true;
      m.fitBounds(bounds, { padding: { top: 90, bottom: 50, left: 50, right: 50 }, maxZoom: 6, duration: 0 });
    }
  }, [ready, shipments, routes, selected, meta.ports, onSelect]);

  // Fly to the selected shipment
  useEffect(() => {
    const m = map.current;
    if (!m || !ready || selected === null) return;
    const s = shipments.find((x) => x.id === selected);
    const r = s ? routes[`${s.from_port}>${s.to_port}`] : undefined;
    if (!r) return;
    const b = new maplibregl.LngLatBounds();
    for (const p of r.points) b.extend(p as [number, number]);
    if (s?.live?.position) b.extend([s.live.position.lon, s.live.position.lat]);
    m.fitBounds(b, { padding: { top: 110, bottom: 60, left: 60, right: 60 }, maxZoom: 6, duration: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 600 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, ready]);

  return (
    <>
      <div ref={el} className="ml" role="region" aria-label={t('Map of your shipments')} />
      {failed && <div className="mapfail"><Banner tone="bad">{failed}</Banner></div>}
      {!ready && !failed && <div className="mapfail"><Loading>{t('Loading map')}</Loading></div>}
    </>
  );
}

function bearingAt(points: LonLat[] | undefined, f: number): number {
  if (!points || points.length < 2) return 90;
  const a = along(points, Math.max(0, f - 0.01));
  const b = along(points, Math.min(1, f + 0.01));
  const y = Math.sin(((b[0] - a[0]) * Math.PI) / 180) * Math.cos((b[1] * Math.PI) / 180);
  const x = Math.cos((a[1] * Math.PI) / 180) * Math.sin((b[1] * Math.PI) / 180) - Math.sin((a[1] * Math.PI) / 180) * Math.cos((b[1] * Math.PI) / 180) * Math.cos(((b[0] - a[0]) * Math.PI) / 180);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

