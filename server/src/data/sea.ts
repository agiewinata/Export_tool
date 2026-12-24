// A small sea-lane network so planned routes follow the water instead of
// cutting across land. Points are [longitude, latitude]. Longitudes east of
// 180 are written above 180 so lines across the Pacific stay continuous.
// This draws the planned route only; live ship positions come from the
// tracking provider.

import { getPort } from './ports.js';

export const NODES: Record<string, [number, number]> = {
  JAVA_W: [106.9, -5.6],
  JAVA_MID: [110.4, -6.3],
  JAVA_E: [112.9, -6.75],
  MADURA_E: [114.6, -6.9],
  BALI_N: [115.5, -7.6],
  LOMBOK: [115.75, -8.9],
  INDIAN_SUNDA: [104.8, -7.2],
  SUNDA: [105.75, -6.05],
  GASPAR: [107.2, -3.0],
  BANGKA_W: [105.3, -2.4],
  BANGKA_N: [106.3, -1.2],
  KARIMATA: [108.8, -1.2],
  RIAU: [105.0, 0.6],
  SG_STRAIT: [104.1, 1.18],
  MALACCA_S: [102.6, 1.95],
  MALACCA_M: [101.1, 2.85],
  MALACCA_N: [99.6, 4.6],
  MALACCA_EXIT: [97.6, 6.2],
  ANDAMAN: [94.5, 6.0],
  SRI_LANKA_S: [80.5, 5.3],
  ARABIAN_SEA_E: [71.8, 18.2],
  ARABIAN_SEA: [62.0, 15.0],
  HORMUZ: [56.45, 26.55],
  GULF: [55.3, 25.4],
  ADEN: [48.0, 12.4],
  BAB_EL_MANDEB: [43.4, 12.6],
  RED_SEA_M: [38.6, 20.8],
  RED_SEA_N: [33.9, 27.5],
  SUEZ: [32.55, 30.2],
  MED_E: [30.0, 33.0],
  MED_M: [17.0, 35.5],
  MED_W: [3.0, 38.0],
  GIBRALTAR: [-5.8, 35.95],
  PORTUGAL: [-10.0, 38.5],
  FINISTERRE: [-10.0, 44.0],
  CHANNEL_W: [-5.5, 49.0],
  DOVER: [1.5, 51.0],
  NORTH_SEA: [3.6, 52.0],
  GERMAN_BIGHT: [8.0, 54.1],
  ATLANTIC_M: [-40.0, 38.0],
  US_EAST: [-73.8, 40.4],
  SCS_S: [106.0, 4.0],
  SCS_VN: [107.4, 9.6],
  GULF_THAI_S: [103.0, 7.0],
  GULF_THAI: [100.8, 12.6],
  SCS_M: [111.5, 11.5],
  SCS_BORNEO: [114.6, 6.9],
  HAINAN_E: [111.6, 18.0],
  TONKIN: [107.3, 19.9],
  SCS_N: [115.5, 19.0],
  PEARL_RIVER: [114.2, 21.9],
  LUZON_STRAIT: [120.9, 21.3],
  TAIWAN_SW: [120.0, 22.4],
  TAIWAN_E: [122.8, 24.0],
  MANILA_APP: [120.4, 14.3],
  EAST_CHINA_SEA: [123.0, 29.8],
  YELLOW_SEA: [123.5, 36.0],
  KOREA_STRAIT: [129.2, 34.6],
  JAPAN_SW: [131.2, 30.6],
  OSAKA_APP: [135.0, 34.15],
  TOKYO_APP: [139.8, 34.85],
  MAKASSAR_S: [117.8, -3.5],
  MAKASSAR_N: [118.9, -0.6],
  CELEBES: [122.3, 3.2],
  MINDANAO_E: [127.0, 5.5],
  PHILIPPINE_SEA: [130.0, 16.0],
  PHILIPPINE_SEA_N: [134.0, 27.0],
  FLORES_N: [118.9, -5.6],
  FLORES: [120.5, -7.2],
  TIMOR_S: [124.5, -11.2],
  ARAFURA: [134.0, -10.2],
  TORRES: [142.2, -10.45],
  CORAL_N: [146.5, -14.8],
  CORAL_S: [153.4, -24.5],
  BRISBANE_APP: [153.6, -27.2],
  SYDNEY_APP: [151.5, -34.1],
  EDEN: [150.6, -37.6],
  BASS_STRAIT: [144.6, -38.6],
  PACIFIC_W: [150.0, 34.5],
  PACIFIC_M: [190.0, 42.0],
  US_WEST: [241.6, 33.6],
  LUZON_W: [119.6, 17.5],
  TAIWAN_S: [121.0, 21.5],
  KOREA_SW: [125.8, 33.9],
  KYUSHU_W: [128.8, 32.0],
  KII_S: [135.8, 33.3],
  TONKIN_S: [107.8, 17.5],
  HAINAN_S: [109.5, 17.6],
  CELEBES_W: [119.8, 2.4],
  GABO: [149.9, -37.9],
  BASS_E: [147.5, -38.9],
  BASS_W: [146.4, -39.45],
  PORT_PHILLIP: [144.65, -38.35],
  OMAN_GULF: [57.5, 25.3],
  RAS_HADD: [60.5, 22.6],
  GULF_SUEZ: [32.9, 29.2],
  PORT_SAID: [32.35, 31.6],
  SICILY_CHANNEL: [11.8, 37.4],
  ALBORAN: [-2.5, 36.2],
  CAPE_ST_VINCENT: [-9.3, 36.8],
  CHANNEL_M: [-2.0, 50.15],
  NL_NORTH: [4.3, 53.3],
  CAPE_COMORIN: [77.0, 7.0],
  INDIA_SW: [74.5, 12.0],
};

const EDGES: Array<[string, string]> = [
  ['JAVA_W', 'JAVA_MID'], ['JAVA_MID', 'JAVA_E'], ['JAVA_E', 'MADURA_E'], ['MADURA_E', 'BALI_N'], ['BALI_N', 'LOMBOK'],
  ['MADURA_E', 'MAKASSAR_S'], ['MADURA_E', 'FLORES_N'], ['FLORES_N', 'MAKASSAR_S'], ['FLORES_N', 'FLORES'],
  ['JAVA_W', 'SUNDA'], ['SUNDA', 'INDIAN_SUNDA'], ['INDIAN_SUNDA', 'SRI_LANKA_S'],
  ['JAVA_W', 'GASPAR'], ['GASPAR', 'BANGKA_N'], ['GASPAR', 'KARIMATA'], ['BANGKA_W', 'BANGKA_N'],
  ['BANGKA_N', 'RIAU'], ['KARIMATA', 'SCS_S'], ['KARIMATA', 'RIAU'], ['RIAU', 'SG_STRAIT'],
  ['SG_STRAIT', 'MALACCA_S'], ['MALACCA_S', 'MALACCA_M'], ['MALACCA_M', 'MALACCA_N'], ['MALACCA_N', 'MALACCA_EXIT'],
  ['MALACCA_EXIT', 'ANDAMAN'], ['ANDAMAN', 'SRI_LANKA_S'], ['SRI_LANKA_S', 'ARABIAN_SEA'],
  ['ARABIAN_SEA_E', 'ARABIAN_SEA'], ['ARABIAN_SEA', 'ADEN'],
  ['ADEN', 'BAB_EL_MANDEB'], ['BAB_EL_MANDEB', 'RED_SEA_M'], ['RED_SEA_M', 'RED_SEA_N'],
  ['MED_E', 'MED_M'], ['PORTUGAL', 'FINISTERRE'],
  ['FINISTERRE', 'CHANNEL_W'], ['DOVER', 'NORTH_SEA'],
  ['PORTUGAL', 'ATLANTIC_M'], ['ATLANTIC_M', 'US_EAST'],
  ['SG_STRAIT', 'SCS_S'], ['SCS_S', 'SCS_VN'], ['SCS_S', 'GULF_THAI_S'], ['GULF_THAI_S', 'GULF_THAI'], ['SCS_VN', 'GULF_THAI_S'],
  ['SCS_VN', 'SCS_M'], ['SCS_S', 'SCS_BORNEO'], ['SCS_BORNEO', 'SCS_M'], ['SCS_M', 'HAINAN_E'],
  ['HAINAN_E', 'SCS_N'], ['SCS_M', 'SCS_N'], ['SCS_N', 'PEARL_RIVER'], ['SCS_N', 'TAIWAN_SW'], ['SCS_N', 'LUZON_STRAIT'],
  ['SCS_M', 'MANILA_APP'], ['LUZON_STRAIT', 'TAIWAN_SW'], ['LUZON_STRAIT', 'TAIWAN_E'],
  ['PEARL_RIVER', 'TAIWAN_SW'],
  ['TAIWAN_E', 'EAST_CHINA_SEA'], ['EAST_CHINA_SEA', 'YELLOW_SEA'], ['EAST_CHINA_SEA', 'KOREA_STRAIT'], ['EAST_CHINA_SEA', 'JAPAN_SW'],
  ['JAPAN_SW', 'OSAKA_APP'],
  ['MAKASSAR_S', 'MAKASSAR_N'], ['CELEBES', 'MINDANAO_E'], ['MINDANAO_E', 'PHILIPPINE_SEA'],
  ['PHILIPPINE_SEA', 'LUZON_STRAIT'], ['PHILIPPINE_SEA', 'PHILIPPINE_SEA_N'], ['PHILIPPINE_SEA_N', 'JAPAN_SW'], ['PHILIPPINE_SEA_N', 'OSAKA_APP'],
  ['PHILIPPINE_SEA_N', 'TOKYO_APP'], ['PHILIPPINE_SEA_N', 'TAIWAN_E'],
  ['LOMBOK', 'TIMOR_S'], ['FLORES', 'TIMOR_S'], ['TIMOR_S', 'ARAFURA'], ['ARAFURA', 'TORRES'], ['TORRES', 'CORAL_N'],
  ['CORAL_N', 'CORAL_S'], ['CORAL_S', 'BRISBANE_APP'], ['BRISBANE_APP', 'SYDNEY_APP'], ['SYDNEY_APP', 'EDEN'],
  ['MANILA_APP', 'LUZON_W'], ['LUZON_W', 'LUZON_STRAIT'], ['LUZON_W', 'SCS_N'],
  ['TAIWAN_SW', 'TAIWAN_S'], ['TAIWAN_S', 'TAIWAN_E'], ['TAIWAN_S', 'LUZON_STRAIT'],
  ['YELLOW_SEA', 'KOREA_SW'], ['KOREA_SW', 'KOREA_STRAIT'], ['KOREA_SW', 'EAST_CHINA_SEA'],
  ['KOREA_STRAIT', 'KYUSHU_W'], ['KYUSHU_W', 'JAPAN_SW'],
  ['JAPAN_SW', 'KII_S'], ['KII_S', 'OSAKA_APP'], ['KII_S', 'TOKYO_APP'],
  ['TONKIN', 'TONKIN_S'], ['TONKIN_S', 'HAINAN_S'], ['HAINAN_S', 'HAINAN_E'], ['HAINAN_S', 'SCS_M'],
  ['MAKASSAR_N', 'CELEBES_W'], ['CELEBES_W', 'CELEBES'],
  ['EDEN', 'GABO'], ['GABO', 'BASS_E'], ['BASS_E', 'BASS_W'], ['BASS_W', 'BASS_STRAIT'], ['BASS_STRAIT', 'PORT_PHILLIP'],
  ['GULF', 'HORMUZ'], ['HORMUZ', 'OMAN_GULF'], ['OMAN_GULF', 'RAS_HADD'], ['RAS_HADD', 'ARABIAN_SEA'], ['RAS_HADD', 'ARABIAN_SEA_E'],
  ['RED_SEA_N', 'GULF_SUEZ'], ['GULF_SUEZ', 'SUEZ'], ['SUEZ', 'PORT_SAID'], ['PORT_SAID', 'MED_E'],
  ['MED_M', 'SICILY_CHANNEL'], ['SICILY_CHANNEL', 'MED_W'], ['MED_W', 'ALBORAN'], ['ALBORAN', 'GIBRALTAR'],
  ['GIBRALTAR', 'CAPE_ST_VINCENT'], ['CAPE_ST_VINCENT', 'PORTUGAL'],
  ['CHANNEL_W', 'CHANNEL_M'], ['CHANNEL_M', 'DOVER'], ['NORTH_SEA', 'NL_NORTH'], ['NL_NORTH', 'GERMAN_BIGHT'],
  ['SRI_LANKA_S', 'CAPE_COMORIN'], ['CAPE_COMORIN', 'INDIA_SW'], ['INDIA_SW', 'ARABIAN_SEA_E'],
  ['TOKYO_APP', 'PACIFIC_W'], ['PACIFIC_W', 'PACIFIC_M'], ['PACIFIC_M', 'US_WEST'],
];

const ADJ = new Map<string, string[]>();
for (const [a, b] of EDGES) {
  if (!NODES[a] || !NODES[b]) throw new Error(`Unknown sea node in edge ${a}-${b}`);
  ADJ.set(a, [...(ADJ.get(a) ?? []), b]);
  ADJ.set(b, [...(ADJ.get(b) ?? []), a]);
}

/** Great-circle distance in kilometres */
export function haversineKm(a: [number, number], b: [number, number]): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b[1] - a[1]);
  const dLon = toRad(b[0] - a[0]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a[1])) * Math.cos(toRad(b[1])) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

function shortestPath(from: string, to: string): string[] | null {
  if (from === to) return [from];
  const dist = new Map<string, number>([[from, 0]]);
  const prev = new Map<string, string>();
  const open = new Set<string>([from]);
  while (open.size) {
    let cur = '';
    let best = Infinity;
    for (const n of open) {
      const d = dist.get(n) ?? Infinity;
      if (d < best) { best = d; cur = n; }
    }
    open.delete(cur);
    if (cur === to) break;
    for (const nb of ADJ.get(cur) ?? []) {
      const nd = best + haversineKm(NODES[cur]!, NODES[nb]!);
      if (nd < (dist.get(nb) ?? Infinity)) {
        dist.set(nb, nd);
        prev.set(nb, cur);
        open.add(nb);
      }
    }
  }
  if (!prev.has(to)) return null;
  const path = [to];
  while (path[0] !== from) path.unshift(prev.get(path[0]!)!);
  return path;
}

/** Keep longitudes continuous so a line never jumps across the map */
function unwrap(points: Array<[number, number]>): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (const p of points) {
    const last = out[out.length - 1];
    let lon = p[0];
    if (last) {
      while (lon - last[0] > 180) lon -= 360;
      while (last[0] - lon > 180) lon += 360;
    }
    out.push([lon, p[1]]);
  }
  return out;
}

export interface PlannedRoute {
  points: Array<[number, number]>;
  km: number;
}

/** Planned sea route between two ports, as [lon, lat] points */
export function seaRoute(fromCode: string, toCode: string): PlannedRoute | null {
  const a = getPort(fromCode);
  const b = getPort(toCode);
  if (!a || !b) return null;
  const nodes = shortestPath(a.node, b.node);
  if (!nodes) return null;
  const pts = unwrap([[a.lon, a.lat], ...nodes.map((n) => NODES[n]!), [b.lon, b.lat]]);
  let km = 0;
  for (let i = 1; i < pts.length; i++) km += haversineKm(pts[i - 1]!, pts[i]!);
  return { points: pts, km: Math.round(km) };
}
