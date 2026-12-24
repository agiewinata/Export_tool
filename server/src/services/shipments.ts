import { z } from 'zod';
import { marketCode, portCode, productId } from '../lib/known.js';
import type { DB } from '../db.js';
import { config } from '../config.js';
import {
  createTrackingRequest,
  getShipment,
  getTrackingRequest,
  getVesselPosition,
  type LiveTracking,
  type RequestType,
} from '../sources/terminal49.js';
import { recordStatus } from '../lib/status.js';

export const STEPS = ['Booked', 'Packed', 'Export cleared', 'Loaded', 'At sea', 'Arrived', 'Import cleared', 'Delivered', 'Paid'] as const;

export const ShipmentInput = z.object({
  reference: z.string().trim().min(1).max(40),
  product: productId,
  weight_kg: z.coerce.number().positive().max(1e9),
  containers: z.string().trim().max(200).default(''),
  buyer: z.string().trim().min(1).max(160),
  buyer_country: marketCode,
  from_port: portCode,
  to_port: portCode,
  value_usd: z.coerce.number().min(0).max(1e12).default(0),
  incoterm: z.enum(['FOB', 'CFR', 'CIF', 'EXW', 'FCA', 'DAP', 'DDP', 'CPT', 'CIP', 'FAS', 'DPU']).default('FOB'),
  tracking_type: z.enum(['', 'bill_of_lading', 'booking_number', 'container']).default(''),
  tracking_number: z.string().trim().regex(/^[A-Za-z0-9-]{0,40}$/, 'Use letters, numbers and dashes only.').default(''),
  carrier_scac: z.string().trim().toUpperCase().regex(/^[A-Z]{0,4}$/, 'A carrier code is up to 4 letters.').default(''),
  departure_date: z.string().trim().regex(/^(\d{4}-\d{2}-\d{2})?$/).default(''),
  eta_date: z.string().trim().regex(/^(\d{4}-\d{2}-\d{2})?$/).default(''),
  step: z.coerce.number().int().min(0).max(8).default(0),
  notes: z.string().trim().max(2000).default(''),
});
export type ShipmentInputT = z.infer<typeof ShipmentInput>;

export interface ShipmentRow extends ShipmentInputT {
  id: number;
  t49_request_id: string;
  t49_shipment_id: string;
  live: LiveTracking | null;
  live_checked_at: number;
  created_at: number;
  updated_at: number;
}

const COLS = Object.keys(ShipmentInput.shape) as Array<keyof ShipmentInputT>;

function rowOut(r: any): ShipmentRow {
  let live: LiveTracking | null = null;
  try {
    const parsed = JSON.parse(r.live || '{}');
    live = parsed && parsed.state ? parsed : null;
  } catch {
    live = null;
  }
  return { ...r, live };
}

/** The step a live record proves, so the board moves forward on its own */
export function stepFromLive(live: LiveTracking | null): number {
  if (!live || live.state !== 'tracking') return 0;
  if (live.ata) return 5;
  if (live.atd) return 4;
  if (live.containers.some((c) => /loaded/i.test(c.status))) return 3;
  return 0;
}

export class ShipmentService {
  private timer: NodeJS.Timeout | null = null;
  constructor(private db: DB) {}

  list(): ShipmentRow[] {
    return (this.db.prepare('SELECT * FROM shipments ORDER BY step >= 8, COALESCE(NULLIF(eta_date, \'\'), \'9999\'), id DESC').all() as any[]).map(rowOut);
  }

  get(id: number): ShipmentRow | null {
    const r = this.db.prepare('SELECT * FROM shipments WHERE id = ?').get(id);
    return r ? rowOut(r) : null;
  }

  create(input: ShipmentInputT): ShipmentRow {
    const now = Date.now();
    const vals = COLS.map((c) => input[c] as any);
    const res = this.db
      .prepare(`INSERT INTO shipments (${COLS.join(', ')}, created_at, updated_at) VALUES (${COLS.map(() => '?').join(', ')}, ?, ?)`)
      .run(...vals, now, now);
    return this.get(Number(res.lastInsertRowid))!;
  }

  update(id: number, patch: Partial<ShipmentInputT>): ShipmentRow | null {
    const cur = this.get(id);
    if (!cur) return null;
    const keys = COLS.filter((c) => patch[c] !== undefined);
    if (keys.length) {
      // A new tracking number starts tracking over
      const trackingChanged = keys.some((k) => ['tracking_type', 'tracking_number', 'carrier_scac'].includes(k) && patch[k] !== cur[k]);
      this.db
        .prepare(`UPDATE shipments SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = ?${trackingChanged ? ", t49_request_id = '', t49_shipment_id = '', live = '{}'" : ''} WHERE id = ?`)
        .run(...keys.map((k) => patch[k] as any), Date.now(), id);
    }
    return this.get(id);
  }

  remove(id: number): boolean {
    return this.db.prepare('DELETE FROM shipments WHERE id = ?').run(id).changes > 0;
  }

  private saveLive(id: number, live: LiveTracking, fields: Partial<{ t49_request_id: string; t49_shipment_id: string }> = {}) {
    const cur = this.get(id);
    if (!cur) return;
    const step = Math.max(cur.step, stepFromLive(live));
    const eta = live.ata?.slice(0, 10) || live.eta?.slice(0, 10) || cur.eta_date;
    const dep = live.atd?.slice(0, 10) || live.etd?.slice(0, 10) || cur.departure_date;
    this.db
      .prepare('UPDATE shipments SET live = ?, live_checked_at = ?, step = ?, eta_date = ?, departure_date = ?, t49_request_id = ?, t49_shipment_id = ?, updated_at = ? WHERE id = ?')
      .run(
        JSON.stringify(live),
        live.checkedAt,
        step,
        eta,
        dep,
        fields.t49_request_id ?? cur.t49_request_id,
        fields.t49_shipment_id ?? cur.t49_shipment_id,
        Date.now(),
        id,
      );
  }

  private blank(state: LiveTracking['state'], message: string): LiveTracking {
    return {
      state, message, carrier: '', vesselName: '', vesselImo: '', voyage: '', polName: '', polCode: '', podName: '', podCode: '',
      etd: null, atd: null, eta: null, originalEta: null, ata: null, containers: [], position: null, positionNote: '', checkedAt: Date.now(),
    };
  }

  /** Talks to Terminal49 for one shipment: starts tracking if needed, then reads status and position */
  async refresh(id: number): Promise<ShipmentRow | null> {
    const s = this.get(id);
    if (!s) return null;
    if (!config.terminal49Key || !s.tracking_type || !s.tracking_number) return s;
    try {
      let requestId = s.t49_request_id;
      let shipmentId = s.t49_shipment_id;
      if (!requestId && !shipmentId) {
        const created = await createTrackingRequest(s.tracking_type as RequestType, s.tracking_number, s.carrier_scac);
        requestId = created.id;
        this.saveLive(id, this.blank('pending', 'Tracking started. The shipping line usually answers within a few hours.'), { t49_request_id: requestId });
      }
      if (!shipmentId && requestId) {
        const req = await getTrackingRequest(requestId);
        if (req.status === 'failed') {
          this.saveLive(id, this.blank('failed', req.failedReason ? `The shipping line could not find this number (${req.failedReason.replace(/_/g, ' ')}).` : 'The shipping line could not find this number.'), { t49_request_id: requestId });
          recordStatus(this.db, 'terminal49', true, 'Last call worked');
          return this.get(id);
        }
        if (!req.shipmentId) {
          this.saveLive(id, this.blank('pending', 'Waiting for the shipping line to answer.'), { t49_request_id: requestId });
          recordStatus(this.db, 'terminal49', true, 'Last call worked');
          return this.get(id);
        }
        shipmentId = req.shipmentId;
      }
      const sh = await getShipment(shipmentId);
      const live: LiveTracking = {
        ...this.blank(sh.stopped ? 'stopped' : 'tracking', sh.stopped ? `The shipping line stopped tracking${sh.stoppedReason ? ` (${sh.stoppedReason.replace(/_/g, ' ')})` : ''}.` : 'Tracked with the shipping line.'),
        ...sh.parsed,
      };
      if (live.vesselImo && !live.ata) {
        const v = await getVesselPosition(live.vesselImo);
        live.position = v.position;
        live.positionNote = v.note;
      }
      this.saveLive(id, live, { t49_request_id: requestId, t49_shipment_id: shipmentId });
      recordStatus(this.db, 'terminal49', true, 'Last call worked');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      recordStatus(this.db, 'terminal49', false, msg);
      const prev = this.get(id)?.live;
      this.saveLive(id, prev && prev.state !== 'failed' ? { ...prev, lastError: msg, checkedAt: Date.now() } : this.blank('failed', msg));
    }
    return this.get(id);
  }

  async refreshAll(): Promise<void> {
    for (const s of this.list()) {
      if (s.step >= 7 || !s.tracking_number) continue;
      await this.refresh(s.id);
    }
  }

  startTimer(): void {
    if (!config.terminal49Key || this.timer) return;
    this.timer = setInterval(() => void this.refreshAll(), config.trackingRefreshMinutes * 60_000);
    this.timer.unref();
    void this.refreshAll();
  }
}
