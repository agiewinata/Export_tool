// Terminal49: container tracking from the shipping lines (status, ETA,
// vessel), and live vessel positions with its Routing Data add-on.
// Paid. The free plan can create tracking requests but cannot read them.
// Docs: https://terminal49.com/docs

import { config } from '../config.js';
import { fetchJson, SourceError } from '../lib/http.js';

export const T49_BASE = 'https://api.terminal49.com/v2';

export type RequestType = 'bill_of_lading' | 'booking_number' | 'container';

export interface LiveTracking {
  state: 'pending' | 'tracking' | 'failed' | 'stopped';
  message: string;
  carrier: string;
  vesselName: string;
  vesselImo: string;
  voyage: string;
  polName: string;
  polCode: string;
  podName: string;
  podCode: string;
  etd: string | null;
  atd: string | null;
  eta: string | null;
  originalEta: string | null;
  ata: string | null;
  containers: Array<{ number: string; status: string }>;
  position: null | { lat: number; lon: number; speedKnots: number | null; heading: number | null; at: string | null };
  positionNote: string;
  /** Set when the latest check failed; the rest is from the last check that worked */
  lastError?: string;
  checkedAt: number;
}

function headers(key: string): Record<string, string> {
  return {
    Authorization: `Token ${key}`,
    'Content-Type': 'application/vnd.api+json',
    Accept: 'application/vnd.api+json',
  };
}

function explain(status: number, what: string): SourceError {
  if (status === 401)
    return new SourceError('Terminal49', 'Terminal49 refused the key. A free plan can only create tracking requests; reading them needs a trial or paid plan.', 401);
  if (status === 403) return new SourceError('Terminal49', `Terminal49 has not enabled ${what} for this account.`, 403);
  if (status === 404) return new SourceError('Terminal49', `Terminal49 could not find this ${what}.`, 404);
  if (status === 422) return new SourceError('Terminal49', `Terminal49 could not accept this ${what}. Check the number and carrier code.`, 422);
  if (status === 429) return new SourceError('Terminal49', 'Terminal49 is limiting requests. It will be tried again later.', 429);
  return new SourceError('Terminal49', `Terminal49 answered ${status} for the ${what}.`, status);
}

function requireKey(): string {
  if (!config.terminal49Key) throw new SourceError('Terminal49', 'Add TERMINAL49_KEY to turn on live tracking.');
  return config.terminal49Key;
}

export async function createTrackingRequest(type: RequestType, number: string, scac: string): Promise<{ id: string; status: string }> {
  const key = requireKey();
  const attributes: Record<string, unknown> = { request_type: type, request_number: number.trim().toUpperCase() };
  if (scac.trim()) attributes.scac = scac.trim().toUpperCase();
  else attributes.auto_detect_vocc_scac = true;
  const { status, json } = await fetchJson<any>(`${T49_BASE}/tracking_requests`, {
    source: 'Terminal49',
    method: 'POST',
    headers: headers(key),
    body: JSON.stringify({ data: { type: 'tracking_request', attributes } }),
    retries: 0,
  });
  if (status !== 201 && status !== 200) {
    const detail = json?.errors?.[0]?.detail || json?.errors?.[0]?.title;
    const e = explain(status, 'tracking request');
    if (detail) e.message = `${e.message} (${detail})`;
    throw e;
  }
  return { id: String(json?.data?.id ?? ''), status: String(json?.data?.attributes?.status ?? 'pending') };
}

export async function getTrackingRequest(id: string): Promise<{ status: string; failedReason: string; shipmentId: string | null }> {
  const key = requireKey();
  const { status, json } = await fetchJson<any>(`${T49_BASE}/tracking_requests/${encodeURIComponent(id)}`, { source: 'Terminal49', headers: headers(key) });
  if (status !== 200) throw explain(status, 'tracking request');
  const a = json?.data?.attributes ?? {};
  const tracked = json?.data?.relationships?.tracked_object?.data;
  return {
    status: String(a.status ?? 'pending'),
    failedReason: String(a.failed_reason ?? ''),
    shipmentId: tracked && tracked.type === 'shipment' && tracked.id ? String(tracked.id) : null,
  };
}

export function parseShipment(json: any): Omit<LiveTracking, 'state' | 'message' | 'position' | 'positionNote' | 'checkedAt'> {
  const a = json?.data?.attributes ?? {};
  const included: any[] = Array.isArray(json?.included) ? json.included : [];
  const containers = included
    .filter((i) => i?.type === 'container')
    .map((c) => ({ number: String(c.attributes?.number ?? ''), status: String(c.attributes?.current_status ?? '') }));
  const s = (v: unknown) => (v === null || v === undefined ? '' : String(v));
  const d = (v: unknown) => (typeof v === 'string' && v ? v : null);
  return {
    carrier: s(a.shipping_line_name || a.shipping_line_short_name || a.shipping_line_scac),
    vesselName: s(a.pod_vessel_name),
    vesselImo: s(a.pod_vessel_imo),
    voyage: s(a.pod_voyage_number),
    polName: s(a.port_of_lading_name),
    polCode: s(a.port_of_lading_locode),
    podName: s(a.port_of_discharge_name),
    podCode: s(a.port_of_discharge_locode),
    etd: d(a.pol_etd_at),
    atd: d(a.pol_atd_at),
    eta: d(a.pod_eta_at),
    originalEta: d(a.pod_original_eta_at),
    ata: d(a.pod_ata_at),
    containers,
  };
}

export async function getShipment(id: string) {
  const key = requireKey();
  const { status, json } = await fetchJson<any>(`${T49_BASE}/shipments/${encodeURIComponent(id)}?include=containers`, {
    source: 'Terminal49',
    headers: headers(key),
  });
  if (status !== 200) throw explain(status, 'shipment');
  return { parsed: parseShipment(json), stopped: Boolean(json?.data?.attributes?.line_tracking_stopped_at), stoppedReason: String(json?.data?.attributes?.line_tracking_stopped_reason ?? '') };
}

export function parseVessel(json: any): LiveTracking['position'] {
  const a = json?.data?.attributes ?? {};
  const lat = Number(a.latitude);
  const lon = Number(a.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || a.latitude === null || a.longitude === null) return null;
  const n = (v: unknown) => (v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Number(v));
  return { lat, lon, speedKnots: n(a.nautical_speed_knots), heading: n(a.navigational_heading_degrees), at: typeof a.position_timestamp === 'string' ? a.position_timestamp : null };
}

/** Live vessel position. Needs the Routing Data add-on; returns a note instead when it is off. */
export async function getVesselPosition(imo: string): Promise<{ position: LiveTracking['position']; note: string }> {
  const key = requireKey();
  const { status, json } = await fetchJson<any>(`${T49_BASE}/vessels/${encodeURIComponent(imo)}`, { source: 'Terminal49', headers: headers(key) });
  if (status === 403) return { position: null, note: 'Live ship position needs the Routing Data add-on from Terminal49.' };
  if (status === 404) return { position: null, note: 'Terminal49 has no position for this vessel yet.' };
  if (status !== 200) throw explain(status, 'vessel');
  const position = parseVessel(json);
  return { position, note: position ? '' : 'Terminal49 sent no position for this vessel.' };
}

/** Quick read check used on the Data sources page */
export async function checkKey(): Promise<{ ok: boolean; message: string }> {
  if (!config.terminal49Key) return { ok: false, message: 'No key added. Live tracking is off.' };
  const { status } = await fetchJson<any>(`${T49_BASE}/shipments?page[size]=1`, { source: 'Terminal49', headers: headers(config.terminal49Key), retries: 0 });
  if (status === 200) return { ok: true, message: 'Key works. Tracking data can be read.' };
  return { ok: false, message: explain(status, 'account').message };
}
