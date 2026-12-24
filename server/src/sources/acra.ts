// Singapore company register (ACRA), through data.gov.sg. Free, no key.
// The register comes as 27 datasets, one per first letter of the company
// name plus one for names that start with a number or symbol.
// API: https://data.gov.sg/api/action/datastore_search?resource_id=...&q=...

import { fetchJson, Queue, SourceError } from '../lib/http.js';
import { config } from '../config.js';
import { normalize, similarity } from './sanctions.js';

/** From https://api-production.data.gov.sg/v2/public/api/collections/2/metadata ("ACRA Information on Corporate Entities") */
export const ACRA_DATASETS = [
  'd_af2042c77ffaf0db5d75561ce9ef5688', 'd_0cc5f52a1f298b916f317800251057f3', 'd_4e3db8955fdcda6f9944097bef3d2724',
  'd_1cd970d8351b42be4a308d628a6dd9d3', 'd_e97e8e7fc55b85a38babf66b0fa46b73', 'd_df7d2d661c0c11a7c367c9ee4bf896c1',
  'd_fa2ed456cf2b8597bb7e064b08fc3c7c', 'd_300ddc8da4e8f7bdc1bfc62d0d99e2e7', 'd_31af23fdb79119ed185c256f03cb5773',
  'd_67e99e6eabc4aad9b5d48663b579746a', 'd_c0650f23e94c42e7a20921f4c5b75c24', 'd_3a3807c023c61ddfba947dc069eb53f2',
  'd_478f45a9c541cbe679ca55d1cd2b970b', 'd_a2141adf93ec2a3c2ec2837b78d6d46e', 'd_181005ca270b45408b4cdfc954980ca2',
  'd_8575e84912df3c28995b8e6e0e05205a', 'd_9af9317c646a1c881bb5591c91817cc6', 'd_5c4ef48b025fdfbc80056401f06e3df9',
  'd_5573b0db0575db32190a2ad27919a7aa', 'd_2b8c54b2a490d2fa36b925289e5d9572', 'd_85518d970b8178975850457f60f1e738',
  'd_72f37e5c5d192951ddc5513c2b134482', 'd_4526d47d6714d3b052eed4a30b8b1ed6', 'd_b58303c68e9cf0d2ae93b73ffdbfbfa1',
  'd_acbc938ec77af18f94cecc4a7c9ec720', 'd_4130f1d9d365d9f1633536e959f62bb7', 'd_124a9bd407c7a25f8335b93b86e50fdd',
];

const BASE = 'https://data.gov.sg/api/action/datastore_search';
export const acraQueue = new Queue(1000);

export interface AcraRecord {
  uen: string;
  name: string;
  status: string;
  type: string;
  registered: string;
  address: string;
  activity: string;
  score: number;
}

type Raw = Record<string, string | number | null>;

function records(json: unknown): Raw[] {
  const j = json as { success?: boolean; result?: { records?: Raw[] } } | null;
  if (!j || j.success !== true || !Array.isArray(j.result?.records)) throw new SourceError('ACRA', 'Unexpected answer from data.gov.sg');
  return j.result!.records!;
}

const na = (v: unknown) => {
  const s = v === null || v === undefined ? '' : String(v).trim();
  return s.toLowerCase() === 'na' ? '' : s;
};

export function toRecord(r: Raw, query: string[]): AcraRecord {
  const address = [
    [na(r.block), na(r.street_name)].filter(Boolean).join(' '),
    [na(r.level_no) && `#${na(r.level_no)}${na(r.unit_no) ? `-${na(r.unit_no)}` : ''}`, na(r.building_name)].filter(Boolean).join(' '),
    na(r.postal_code) && `Singapore ${na(r.postal_code)}`,
  ].filter(Boolean).join(', ');
  const name = na(r.entity_name);
  return {
    uen: na(r.uen),
    name,
    status: na(r.entity_status_description),
    type: na(r.entity_type_description),
    registered: na(r.registration_incorporation_date),
    address,
    activity: na(r.primary_ssic_description),
    score: Math.round(similarity(query, normalize(name)) * 100) / 100,
  };
}

async function get(url: string): Promise<Raw[]> {
  return acraQueue.run(async () => {
    // data.gov.sg limits how often anyone can ask without a key, so wait and try again when it says so.
    // A free key from data.gov.sg (DATA_GOV_SG_KEY) raises the limit.
    const { status, json } = await fetchJson(url, {
      source: 'Singapore company register',
      timeoutMs: 30_000,
      retries: 4,
      retryWaitMs: 4000,
      headers: config.dataGovSgKey ? { 'x-api-key': config.dataGovSgKey } : undefined,
    });
    if (status !== 200) throw new SourceError('ACRA', `data.gov.sg answered ${status}`, status);
    return records(json);
  });
}

/** Which dataset holds which first letter. Read from a few names in each one. */
export async function buildLetterMap(): Promise<Record<string, string>> {
  const map: Record<string, string> = {};
  for (const id of ACRA_DATASETS) {
    const rows = await get(`${BASE}?resource_id=${id}&limit=5`);
    const counts = new Map<string, number>();
    for (const r of rows) {
      const c = na(r.entity_name).toUpperCase()[0] ?? '';
      const k = /[A-Z]/.test(c) ? c : '#';
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    const top = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
    if (top && !map[top[0]]) map[top[0]] = id;
  }
  if (Object.keys(map).length < 20) throw new SourceError('ACRA', 'Could not work out the layout of the Singapore register');
  return map;
}

export function datasetFor(name: string, map: Record<string, string>): string | null {
  const c = name.trim().toUpperCase()[0] ?? '';
  return map[/[A-Z]/.test(c) ? c : '#'] ?? null;
}

/** Companies in the Singapore register whose name is close to `name`, best first */
export async function searchAcra(name: string, map: Record<string, string>): Promise<AcraRecord[]> {
  const ds = datasetFor(name, map);
  if (!ds) return [];
  const words = normalize(name);
  if (!words.length) return [];
  const rows = await get(`${BASE}?resource_id=${ds}&q=${encodeURIComponent(words.join(' '))}&limit=100`);
  return rows
    .map((r) => toRecord(r, words))
    .filter((r) => r.score >= 0.5 || normalize(r.name).join(' ') === words.join(' '))
    .map((r) => (normalize(r.name).join(' ') === words.join(' ') ? { ...r, score: 1 } : r))
    .sort((a, b) => b.score - a.score || Number(/live/i.test(b.status)) - Number(/live/i.test(a.status)))
    .slice(0, 5);
}
