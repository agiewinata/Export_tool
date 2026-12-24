import { lang, t } from './i18n';
// Types for what the server sends, and small helpers to call it.

export interface Product { id: string; name: string; nameEn: string; hs: string; hsLabel: string; hsLabelEn: string; custom?: boolean }
/** A product in the Products list, with how much of your work uses it */
export interface ProductRow { id: string; name: string; hs: string; hsLabel: string; isPlant: boolean; custom: boolean; keywords: string[]; notes: string; deals: number; suppliers: number; shipments: number }
export interface HsMatch { code: string; text: string; heading: string; chapter: string }
export interface Market { iso3: string; iso2: string; name: string; nameEn: string; port: string; asean: boolean }
export interface Port { code: string; name: string; country: string; lat: number; lon: number }
export interface Meta {
  products: Product[];
  markets: Market[];
  ports: Port[];
  steps: string[];
  keys: { comtrade: boolean; terminal49: boolean; fred: boolean; telegram: boolean; whatsapp: boolean };
  passwordProtected: boolean;
}

export interface MarketDemand {
  iso3: string;
  name: string;
  state: 'ready' | 'loading' | 'nodata' | 'error';
  message?: string;
  latest?: {
    year: number;
    valueUsd: number;
    weightKg: number | null;
    pricePerKg: number | null;
    indonesiaValueUsd: number;
    indonesiaShare: number | null;
    topPartnerNames: Array<{ name: string; share: number; pricePerKg?: number | null; isIndonesia?: boolean }>;
    indonesiaPricePerKg?: number | null;
  };
  growth?: number | null;
  series?: Array<{ year: number; valueUsd: number; pricePerKg: number | null }>;
  forecast?: { year: number; value: number; low: number; high: number; trendGrowth: number; method: string } | null;
  sourceUrl?: string;
  fetchedAt?: number;
  mirror?: { year: number; indonesiaReportsUsd: number | null; marketReportsUsd: number; sourceUrl: string } | null;
}
export interface Season {
  iso3: string;
  months: Array<{ period: string; valueUsd: number; weightKg: number | null; indonesiaUsd: number }>;
  byMonth: Array<number | null>;
  best: number[];
  quiet: number[];
  peakLift: number | null;
  latest: string | null;
  sourceUrl: string;
}
export interface SeasonsResponse { product: string; hs: string; seasons: Season[]; loading: boolean; done: number; total: number; error: string; failedMonths?: number; source: string }

export interface RegisteredTrader { uen: string; name: string; type: string; registered: string; address: string; postalCode: string; ssic: string; activity: string; ownWords: string }
export interface RegisteredResponse { product: string; codes: string[]; traders: RegisteredTrader[]; partsRead: number; partsFailed: number; fetchedAt: number | null; loading: boolean; error: string; source: string }

export interface DemandResponse { product: string; hs: string; markets: MarketDemand[]; loading: boolean; source: string }

export interface RuleItem { key?: string; title: string; detail: string; who: 'you' | 'buyer'; link?: { label: string; url: string } }
export interface RulesResponse {
  product: string;
  market: string;
  reviewed: string;
  exportNote: string | null;
  originForm: string;
  originFormLabel: string;
  originAgreement: string;
  originAgreementEn: string;
  asean: boolean;
  tariff: { year: number; rate: number; min: number | null; max: number | null; type: string; lines: number | null; url: string; fetchedAt: number } | null;
  tariffError: string;
  importTax: { label: string; rate: string; link: { label: string; url: string } } | null;
  indonesia: RuleItem[];
  destination: RuleItem[];
  epingUrl: string;
  /** False for a product you added: only the rules for every product apply, and nobody has checked its own */
  checked?: boolean;
  custom?: boolean;
  hs?: string;
  hsLabel?: string;
}

export interface Business {
  id: string; name: string; kind: string; city: string; address: string; phone: string; email: string; website: string;
  lat: number | null; lon: number | null; osmUrl: string; hasContact: boolean;
}
export interface BuyersResponse { buyers: Business[]; fetchedAt: number; fresh: boolean; source: string }

export interface RateCheck { source: string; sourceUrl: string; date: string; idr: number; gap: number; fetchedAt: number }
export interface Rates { date: string; base: 'USD'; rates: Record<string, number>; fetchedAt: number; fresh: boolean; check?: RateCheck | { error: string } | null }

export interface LiveTracking {
  state: 'pending' | 'tracking' | 'failed' | 'stopped';
  message: string;
  carrier: string; vesselName: string; vesselImo: string; voyage: string;
  polName: string; polCode: string; podName: string; podCode: string;
  etd: string | null; atd: string | null; eta: string | null; originalEta: string | null; ata: string | null;
  containers: Array<{ number: string; status: string }>;
  position: null | { lat: number; lon: number; speedKnots: number | null; heading: number | null; at: string | null };
  positionNote: string;
  lastError?: string;
  checkedAt: number;
}
export interface Shipment {
  id: number; reference: string; product: string; weight_kg: number; containers: string; buyer: string; buyer_country: string;
  from_port: string; to_port: string; value_usd: number; incoterm: string;
  tracking_type: '' | 'bill_of_lading' | 'booking_number' | 'container'; tracking_number: string; carrier_scac: string;
  departure_date: string; eta_date: string; step: number; notes: string;
  live: LiveTracking | null; live_checked_at: number; created_at: number; updated_at: number;
}
export type ShipmentInput = Omit<Shipment, 'id' | 'live' | 'live_checked_at' | 'created_at' | 'updated_at'>;

export interface Deal {
  id: number; buyer: string; buyer_country: string; contact: string; product: string; tonnes: number; price_usd_kg: number;
  stage: number; next_step: string; created_at: number; updated_at: number;
}
export type DealInput = Omit<Deal, 'id' | 'created_at' | 'updated_at'>;

export interface Company { name: string; address: string; nib: string; phone: string; email: string; paymentTerms: string }

export interface SourceStatus { source: string; ok: boolean; message: string; checkedAt: number }

export class ApiError extends Error {
  constructor(message: string, public status: number, public fields?: Array<{ path: string; message: string }>) {
    super(message);
  }
}

export async function api<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const res = await fetch(path, {
    method: init?.method ?? 'GET',
    headers: { 'X-Lang': lang(), ...(init?.body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  const text = await res.text();
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  if (!res.ok) throw new ApiError(json?.error ?? t('The server answered {n}', { n: res.status }), res.status, json?.fields);
  return json as T;
}

// ---------- added: trust check, prices, payments, suppliers, alerts ----------

export type Verdict = 'pass' | 'warn' | 'fail' | 'unknown';
export interface TrustCheck {
  id: 'ofac' | 'un' | 'registry' | 'website' | 'email';
  label: string;
  verdict: Verdict;
  detail: string;
  asOf?: number;
  source: string;
  sourceUrl: string;
  hits?: Array<{ list: string; id: string; name: string; matched: string; type: string; program: string; score: number }>;
  companies?: Array<{ uen: string; name: string; status: string; type: string; registered: string; address: string; activity: string; score: number }>;
}
export interface TrustResult {
  input: { name: string; country: string; website: string; email: string };
  verdict: Verdict;
  summary: string;
  checks: TrustCheck[];
  checkedAt: number;
}

export interface PriceSummary {
  id: string; label: string; note: string; unitLabel: string;
  latest: { date: string; value: number }; latestPerKg: number;
  change1m: number | null; change12m: number | null;
  history: Array<{ date: string; value: number; perKg: number }>;
  sourceUrl: string; fetchedAt: number; fresh: boolean;
}
export interface PricesResponse { series: PriceSummary[]; errors: Array<{ id: string; label: string; message: string }> }

export interface Payment {
  id: number; shipment_id: number | null; buyer: string; label: string; method: string; amount_usd: number;
  due_date: string; paid_on: string; paid_idr: number; note: string; created_at: number; updated_at: number;
}
export type PaymentInput = Omit<Payment, 'id' | 'created_at' | 'updated_at'>;

export interface Supplier {
  id: number; name: string; location: string; product: string; grade: string; stock_kg: number; price_idr_kg: number;
  contact: string; notes: string; created_at: number; updated_at: number;
}
export type SupplierInput = Omit<Supplier, 'id' | 'created_at' | 'updated_at'>;

export interface Alert {
  key: string; kind: 'shipment' | 'payment' | 'price' | 'buyer'; level: 'bad' | 'warn' | 'info';
  title: string; detail: string; link: string; created_at: number; read_at: number; sent: string;
}
export interface AlertsResponse { alerts: Alert[]; unread: number; channels: { telegram: boolean; whatsapp: boolean } }
