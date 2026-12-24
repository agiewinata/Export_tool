// Checklists of what has to be in place before goods can cross.
// These are written by hand from the agencies' own sites and carry a
// review date. The live parts of the Rules page (import tariff, exchange
// rate) come from sources/wits.ts and sources/fx.ts.
//
// Keep every statement general enough to stay true, and always link the
// agency that has the final word. Never put a tax rate here unless it is a
// flat national rate that you have checked.

export interface RuleItem {
  title: string;
  detail: string;
  who: 'you' | 'buyer';
  link?: { label: string; url: string };
  /** Only shown for plant products (coffee, rice, fruit, spices...) */
  plantOnly?: boolean;
  /** Only shown for these product ids */
  products?: string[];
}

export interface MarketRules {
  importTax?: { label: string; rate: string; link: { label: string; url: string } };
  items: RuleItem[];
}

export const RULES_REVIEWED = '2026-12-24';

export const INDONESIA_RULES: RuleItem[] = [
  {
    title: 'Business ID (NIB)',
    detail: 'Every exporter needs a business identification number from the government online licensing system before anything else.',
    who: 'you',
    link: { label: 'OSS licensing system', url: 'https://oss.go.id' },
  },
  {
    title: 'Export declaration (PEB)',
    detail: 'Filed electronically with Indonesian customs before the goods are loaded.',
    who: 'you',
    link: { label: 'Directorate General of Customs and Excise', url: 'https://www.beacukai.go.id' },
  },
  {
    title: 'Quarantine inspection and phytosanitary certificate',
    detail: 'Plant products are inspected by the Indonesian quarantine agency, which issues the phytosanitary certificate most buyers need.',
    who: 'you',
    plantOnly: true,
    link: { label: 'Indonesian Quarantine Authority', url: 'https://karantinaindonesia.go.id' },
  },
  {
    title: 'Certificate of origin',
    detail: 'Issued online by the Ministry of Trade. It lets your buyer pay the lower trade-agreement import tax where one applies.',
    who: 'you',
    link: { label: 'e-SKA, Ministry of Trade', url: 'https://e-ska.kemendag.go.id' },
  },
  {
    title: 'Commercial invoice and packing list',
    detail: 'You make these for every shipment. Muara fills them in from the shipment details.',
    who: 'you',
  },
  {
    title: 'Bill of lading',
    detail: 'Issued by the shipping line once the container is loaded.',
    who: 'you',
  },
];

const PHYTO_BUYER: RuleItem = {
  title: 'Plant import rules at the destination',
  detail: 'Most countries check plant products on arrival and may need an import permit before shipping. Ask your buyer to confirm with the agency below.',
  who: 'buyer',
  plantOnly: true,
};

export const MARKET_RULES: Record<string, MarketRules> = {
  SGP: {
    importTax: { label: 'Goods and services tax', rate: '9%', link: { label: 'Singapore Customs', url: 'https://www.customs.gov.sg' } },
    items: [
      { title: 'Importer registered with the Singapore Food Agency', detail: 'Food importers must hold an SFA licence or registration before goods arrive.', who: 'buyer', link: { label: 'Singapore Food Agency', url: 'https://www.sfa.gov.sg/food-import-export' } },
      { title: 'Import permit through TradeNet', detail: 'Your buyer or their declaring agent files the customs permit before the goods arrive.', who: 'buyer', link: { label: 'Singapore Customs', url: 'https://www.customs.gov.sg' } },
      { title: 'English labels on retail packs', detail: 'Pre-packed food sold in Singapore needs English labelling with the name, ingredients, quantity and a local contact.', who: 'you', link: { label: 'Singapore Food Agency', url: 'https://www.sfa.gov.sg/food-import-export' } },
    ],
  },
  MYS: {
    items: [
      { ...PHYTO_BUYER, link: { label: 'Malaysian Quarantine and Inspection Services', url: 'https://www.maqis.gov.my' } },
      { title: 'Customs declaration', detail: 'Your buyer clears the goods with Royal Malaysian Customs, which also sets any sales tax.', who: 'buyer', link: { label: 'Royal Malaysian Customs', url: 'https://www.customs.gov.my' } },
      { title: 'Halal certificate', detail: 'Not always required, but many Malaysian food buyers ask for one.', who: 'you' },
    ],
  },
  THA: {
    items: [
      { ...PHYTO_BUYER, link: { label: 'Thai Department of Agriculture', url: 'https://www.doa.go.th' } },
      { title: 'Food import licence', detail: 'Food importers in Thailand register with the Thai FDA.', who: 'buyer', link: { label: 'Thai Food and Drug Administration', url: 'https://www.fda.moph.go.th' } },
    ],
  },
  VNM: {
    items: [
      { ...PHYTO_BUYER, link: { label: 'Vietnam Plant Protection Department', url: 'https://www.ppd.gov.vn' } },
    ],
  },
  PHL: {
    items: [
      { ...PHYTO_BUYER, link: { label: 'Bureau of Plant Industry', url: 'https://www.bpi.gov.ph' } },
      { title: 'Food product registration', detail: 'Processed food sold in the Philippines is registered with the Philippine FDA.', who: 'buyer', link: { label: 'Philippine FDA', url: 'https://www.fda.gov.ph' } },
    ],
  },
  JPN: {
    importTax: { label: 'Consumption tax, reduced rate for food', rate: '8%', link: { label: 'National Tax Agency', url: 'https://www.nta.go.jp/english/' } },
    items: [
      { title: 'Food import notification', detail: 'Filed with a quarantine station of the health ministry for every food shipment. Some lots are tested for residues.', who: 'buyer', link: { label: 'Ministry of Health, imported foods', url: 'https://www.mhlw.go.jp/english/topics/importedfoods/' } },
      { ...PHYTO_BUYER, link: { label: 'Plant Protection Station', url: 'https://www.maff.go.jp/pps/' } },
      { title: 'Residue test report', detail: 'Japan checks pesticide residues closely. A recent lab report for each lot helps the shipment clear.', who: 'you', plantOnly: true },
    ],
  },
  KOR: {
    items: [
      { title: 'Food import report', detail: 'Filed with the Ministry of Food and Drug Safety. First shipments of a product are often lab tested.', who: 'buyer', link: { label: 'Ministry of Food and Drug Safety', url: 'https://www.mfds.go.kr/eng/' } },
      { ...PHYTO_BUYER, link: { label: 'Animal and Plant Quarantine Agency', url: 'https://www.qia.go.kr' } },
    ],
  },
  CHN: {
    items: [
      { title: 'Overseas food maker registered with China customs', detail: 'Food makers and exporters selling into China register with China customs before shipping.', who: 'you', link: { label: 'China customs registration (CIFER)', url: 'https://cifer.singlewindow.cn' } },
      { ...PHYTO_BUYER, link: { label: 'General Administration of Customs of China', url: 'http://english.customs.gov.cn' } },
      { title: 'Chinese label on retail packs', detail: 'Pre-packed food needs a Chinese label before sale.', who: 'buyer' },
    ],
  },
  AUS: {
    items: [
      { title: 'Biosecurity import conditions', detail: 'Australia has some of the strictest import rules. Look the product up in BICON to see whether it needs a permit or treatment.', who: 'buyer', link: { label: 'BICON, Department of Agriculture', url: 'https://bicon.agriculture.gov.au' } },
      { title: 'Clean packaging', detail: 'Sacks, pallets and containers must be free of soil, seeds and insects. Wooden pallets need an approved treatment mark.', who: 'you', plantOnly: true },
    ],
  },
  IND: {
    items: [
      { title: 'Food importer licence', detail: 'Food importers hold an FSSAI licence and clear each shipment with the food authority.', who: 'buyer', link: { label: 'Food Safety and Standards Authority of India', url: 'https://www.fssai.gov.in' } },
      { ...PHYTO_BUYER, link: { label: 'Plant Quarantine Management System', url: 'https://pqms.cgg.gov.in' } },
    ],
  },
  ARE: {
    items: [
      { title: 'Food import registration', detail: 'Food is registered and cleared with the local municipality or the federal ministry.', who: 'buyer', link: { label: 'Ministry of Climate Change and Environment', url: 'https://www.moccae.gov.ae' } },
    ],
  },
  SAU: {
    items: [
      { title: 'Food import clearance', detail: 'Food shipments are cleared with the Saudi Food and Drug Authority.', who: 'buyer', link: { label: 'Saudi Food and Drug Authority', url: 'https://www.sfda.gov.sa' } },
    ],
  },
  USA: {
    items: [
      { title: 'FDA food facility registration', detail: 'The facility that makes or packs the food registers with the US Food and Drug Administration.', who: 'you', link: { label: 'FDA, importing food', url: 'https://www.fda.gov/food/importing-food-products-united-states' } },
      { title: 'Prior notice', detail: 'The FDA must be told about every food shipment before it arrives.', who: 'buyer', link: { label: 'FDA prior notice', url: 'https://www.fda.gov/food/importing-food-products-united-states/prior-notice-imported-foods' } },
    ],
  },
  DEU: { items: [] },
  NLD: { items: [] },
};

const EU_ITEMS: RuleItem[] = [
  { title: 'EU import requirements for the product', detail: 'Access2Markets shows the EU tariff, rules of origin and product requirements for your HS code.', who: 'buyer', link: { label: 'EU Access2Markets', url: 'https://trade.ec.europa.eu/access-to-markets' } },
  { title: 'EU deforestation rules', detail: 'Coffee and cocoa fall under the EU deforestation regulation, which asks for proof of where the crop was grown. Check the current start date on the EU site.', who: 'you', products: ['coffee', 'cocoa'], link: { label: 'European Commission', url: 'https://environment.ec.europa.eu/topics/forests/deforestation/regulation-deforestation-free-products_en' } },
];
MARKET_RULES.DEU = { items: EU_ITEMS };
MARKET_RULES.NLD = { items: EU_ITEMS };
