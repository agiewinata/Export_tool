// Target markets. `comtrade` is the UN Comtrade reporter code and `wits` the
// World Bank WITS reporter code. They are the same ISO numeric code for most
// countries, but differ for the United States and India, and WITS lists EU
// members under the European Union (918).

export interface Market {
  iso3: string;
  iso2: string;
  name: string;
  comtrade: number;
  wits: string;
  asean: boolean;
  /** Certificate of origin form an Indonesian exporter uses for the trade-agreement rate */
  originForm: string;
  /** Agreement behind that form, in plain words */
  originAgreement: string;
  /** Main port, UN/LOCODE */
  port: string;
}

export const MARKETS: Market[] = [
  { iso3: 'SGP', iso2: 'SG', name: 'Singapore', comtrade: 702, wits: '702', asean: true, originForm: 'Form D', originAgreement: 'ASEAN Trade in Goods Agreement', port: 'SGSIN' },
  { iso3: 'MYS', iso2: 'MY', name: 'Malaysia', comtrade: 458, wits: '458', asean: true, originForm: 'Form D', originAgreement: 'ASEAN Trade in Goods Agreement', port: 'MYPKG' },
  { iso3: 'THA', iso2: 'TH', name: 'Thailand', comtrade: 764, wits: '764', asean: true, originForm: 'Form D', originAgreement: 'ASEAN Trade in Goods Agreement', port: 'THLCH' },
  { iso3: 'VNM', iso2: 'VN', name: 'Vietnam', comtrade: 704, wits: '704', asean: true, originForm: 'Form D', originAgreement: 'ASEAN Trade in Goods Agreement', port: 'VNSGN' },
  { iso3: 'PHL', iso2: 'PH', name: 'Philippines', comtrade: 608, wits: '608', asean: true, originForm: 'Form D', originAgreement: 'ASEAN Trade in Goods Agreement', port: 'PHMNL' },
  { iso3: 'JPN', iso2: 'JP', name: 'Japan', comtrade: 392, wits: '392', asean: false, originForm: 'Form IJEPA', originAgreement: 'Indonesia and Japan partnership agreement', port: 'JPTYO' },
  { iso3: 'KOR', iso2: 'KR', name: 'South Korea', comtrade: 410, wits: '410', asean: false, originForm: 'Form AK', originAgreement: 'ASEAN and Korea agreement', port: 'KRPUS' },
  { iso3: 'CHN', iso2: 'CN', name: 'China', comtrade: 156, wits: '156', asean: false, originForm: 'Form E', originAgreement: 'ASEAN and China agreement', port: 'CNSHA' },
  { iso3: 'AUS', iso2: 'AU', name: 'Australia', comtrade: 36, wits: '036', asean: false, originForm: 'Form AANZ', originAgreement: 'ASEAN, Australia and New Zealand agreement', port: 'AUSYD' },
  { iso3: 'IND', iso2: 'IN', name: 'India', comtrade: 699, wits: '356', asean: false, originForm: 'Form AI', originAgreement: 'ASEAN and India agreement', port: 'INNSA' },
  { iso3: 'ARE', iso2: 'AE', name: 'United Arab Emirates', comtrade: 784, wits: '784', asean: false, originForm: 'Certificate of origin', originAgreement: 'Indonesia and UAE partnership agreement', port: 'AEJEA' },
  { iso3: 'SAU', iso2: 'SA', name: 'Saudi Arabia', comtrade: 682, wits: '682', asean: false, originForm: 'Certificate of origin', originAgreement: 'No trade agreement rate', port: 'SAJED' },
  { iso3: 'USA', iso2: 'US', name: 'United States', comtrade: 842, wits: '840', asean: false, originForm: 'Certificate of origin', originAgreement: 'No trade agreement rate', port: 'USLAX' },
  { iso3: 'DEU', iso2: 'DE', name: 'Germany', comtrade: 276, wits: '918', asean: false, originForm: 'Certificate of origin', originAgreement: 'EU tariff rates apply', port: 'DEHAM' },
  { iso3: 'NLD', iso2: 'NL', name: 'Netherlands', comtrade: 528, wits: '918', asean: false, originForm: 'Certificate of origin', originAgreement: 'EU tariff rates apply', port: 'NLRTM' },
];

export const INDONESIA_COMTRADE = 360;

export function getMarket(iso3: string): Market | undefined {
  return MARKETS.find((m) => m.iso3 === iso3);
}
