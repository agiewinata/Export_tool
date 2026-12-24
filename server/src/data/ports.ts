// Ports, by UN/LOCODE. Coordinates are the main container terminal area.
// `node` is the sea-lane point the port joins (see sea.ts).

export interface Port {
  code: string;
  name: string;
  country: string;
  lat: number;
  lon: number;
  node: string;
}

export const PORTS: Port[] = [
  { code: 'IDTPP', name: 'Jakarta (Tanjung Priok)', country: 'ID', lat: -6.104, lon: 106.881, node: 'JAVA_W' },
  { code: 'IDSUB', name: 'Surabaya (Tanjung Perak)', country: 'ID', lat: -7.199, lon: 112.733, node: 'JAVA_E' },
  { code: 'IDSRG', name: 'Semarang (Tanjung Emas)', country: 'ID', lat: -6.947, lon: 110.425, node: 'JAVA_MID' },
  { code: 'IDBLW', name: 'Belawan', country: 'ID', lat: 3.785, lon: 98.694, node: 'MALACCA_N' },
  { code: 'IDMAK', name: 'Makassar', country: 'ID', lat: -5.125, lon: 119.408, node: 'FLORES_N' },
  { code: 'IDPNK', name: 'Pontianak', country: 'ID', lat: -0.02, lon: 109.333, node: 'KARIMATA' },
  { code: 'IDBPN', name: 'Balikpapan', country: 'ID', lat: -1.268, lon: 116.808, node: 'MAKASSAR_S' },
  { code: 'IDPLM', name: 'Palembang', country: 'ID', lat: -2.98, lon: 104.77, node: 'BANGKA_W' },
  { code: 'IDBTM', name: 'Batam', country: 'ID', lat: 1.16, lon: 104.0, node: 'SG_STRAIT' },
  { code: 'SGSIN', name: 'Singapore', country: 'SG', lat: 1.264, lon: 103.84, node: 'SG_STRAIT' },
  { code: 'MYPKG', name: 'Port Klang', country: 'MY', lat: 3.0, lon: 101.392, node: 'MALACCA_M' },
  { code: 'MYPEN', name: 'Penang', country: 'MY', lat: 5.414, lon: 100.346, node: 'MALACCA_N' },
  { code: 'MYTPP', name: 'Tanjung Pelepas', country: 'MY', lat: 1.362, lon: 103.548, node: 'SG_STRAIT' },
  { code: 'MYBKI', name: 'Kota Kinabalu', country: 'MY', lat: 5.99, lon: 116.07, node: 'SCS_BORNEO' },
  { code: 'THLCH', name: 'Laem Chabang', country: 'TH', lat: 13.083, lon: 100.883, node: 'GULF_THAI' },
  { code: 'THBKK', name: 'Bangkok', country: 'TH', lat: 13.7, lon: 100.58, node: 'GULF_THAI' },
  { code: 'VNSGN', name: 'Ho Chi Minh City', country: 'VN', lat: 10.77, lon: 106.75, node: 'SCS_VN' },
  { code: 'VNHPH', name: 'Haiphong', country: 'VN', lat: 20.86, lon: 106.68, node: 'TONKIN' },
  { code: 'PHMNL', name: 'Manila', country: 'PH', lat: 14.59, lon: 120.96, node: 'MANILA_APP' },
  { code: 'JPTYO', name: 'Tokyo', country: 'JP', lat: 35.62, lon: 139.78, node: 'TOKYO_APP' },
  { code: 'JPYOK', name: 'Yokohama', country: 'JP', lat: 35.45, lon: 139.66, node: 'TOKYO_APP' },
  { code: 'JPOSA', name: 'Osaka', country: 'JP', lat: 34.64, lon: 135.43, node: 'OSAKA_APP' },
  { code: 'JPUKB', name: 'Kobe', country: 'JP', lat: 34.67, lon: 135.2, node: 'OSAKA_APP' },
  { code: 'KRPUS', name: 'Busan', country: 'KR', lat: 35.1, lon: 129.04, node: 'KOREA_STRAIT' },
  { code: 'KRINC', name: 'Incheon', country: 'KR', lat: 37.46, lon: 126.62, node: 'YELLOW_SEA' },
  { code: 'CNSHA', name: 'Shanghai', country: 'CN', lat: 30.63, lon: 122.07, node: 'EAST_CHINA_SEA' },
  { code: 'CNNGB', name: 'Ningbo', country: 'CN', lat: 29.93, lon: 121.85, node: 'EAST_CHINA_SEA' },
  { code: 'CNQIN', name: 'Qingdao', country: 'CN', lat: 36.07, lon: 120.32, node: 'YELLOW_SEA' },
  { code: 'CNYTN', name: 'Shenzhen (Yantian)', country: 'CN', lat: 22.57, lon: 114.27, node: 'PEARL_RIVER' },
  { code: 'HKHKG', name: 'Hong Kong', country: 'HK', lat: 22.3, lon: 114.12, node: 'PEARL_RIVER' },
  { code: 'TWKHH', name: 'Kaohsiung', country: 'TW', lat: 22.61, lon: 120.28, node: 'TAIWAN_SW' },
  { code: 'AUSYD', name: 'Sydney (Port Botany)', country: 'AU', lat: -33.97, lon: 151.21, node: 'SYDNEY_APP' },
  { code: 'AUMEL', name: 'Melbourne', country: 'AU', lat: -37.84, lon: 144.92, node: 'PORT_PHILLIP' },
  { code: 'AUBNE', name: 'Brisbane', country: 'AU', lat: -27.38, lon: 153.17, node: 'BRISBANE_APP' },
  { code: 'INNSA', name: 'Nhava Sheva', country: 'IN', lat: 18.95, lon: 72.95, node: 'ARABIAN_SEA_E' },
  { code: 'AEJEA', name: 'Jebel Ali', country: 'AE', lat: 25.01, lon: 55.06, node: 'GULF' },
  { code: 'SAJED', name: 'Jeddah', country: 'SA', lat: 21.46, lon: 39.17, node: 'RED_SEA_M' },
  { code: 'USLAX', name: 'Los Angeles', country: 'US', lat: 33.73, lon: -118.26, node: 'US_WEST' },
  { code: 'USNYC', name: 'New York', country: 'US', lat: 40.67, lon: -74.05, node: 'US_EAST' },
  { code: 'NLRTM', name: 'Rotterdam', country: 'NL', lat: 51.95, lon: 4.14, node: 'NORTH_SEA' },
  { code: 'DEHAM', name: 'Hamburg', country: 'DE', lat: 53.54, lon: 9.97, node: 'GERMAN_BIGHT' },
];

export function getPort(code: string): Port | undefined {
  return PORTS.find((p) => p.code === code);
}
