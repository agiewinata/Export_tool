// Products Muara supports. HS codes are 6-digit Harmonized System codes,
// which UN Comtrade and the World Bank's WITS tariff database both use.
// `buyerTags` are OpenStreetMap tag filters used to find businesses that buy
// or handle the product (see sources/overpass.ts).

export interface Product {
  id: string;
  name: string;
  hs: string;
  hsLabel: string;
  isPlant: boolean;
  /** Overpass filters, each one a list of [key, value-or-regex] pairs that must all match */
  buyerTags: Array<Array<[string, string]>>;
  /** Short note shown on the Rules page for this product, if any */
  exportNote?: string;
  /**
   * Singapore activity codes (SSIC 2020) for companies whose main business is trading this product.
   * From the SSIC 2020 list published by the Singapore Department of Statistics.
   */
  ssic: string[];
  /** Added by the user in the app, not one of the products checked by hand */
  custom?: boolean;
  /** Words that find buyers of a product the user added (in business names and descriptions) */
  keywords?: string[];
  /** The user's own notes on the product */
  notes?: string;
}

export const PRODUCTS: Product[] = [
  {
    id: 'coffee',
    ssic: ['46223'], // coffee, cocoa and tea
    name: 'Green coffee',
    hs: '090111',
    hsLabel: 'Coffee, not roasted, not decaffeinated',
    isPlant: true,
    buyerTags: [
      [['craft', '^coffee_roaster$']],
      [['shop', '^coffee$']],
      [['shop', '^coffee_roasting$']],
      [['shop', '^wholesale$'], ['wholesale', 'coffee']],
    ],
  },
  {
    id: 'rice',
    ssic: ['46303'], // general groceries, including cereals and rice
    name: 'Rice',
    hs: '100630',
    hsLabel: 'Rice, semi-milled or wholly milled',
    isPlant: true,
    buyerTags: [
      [['shop', '^wholesale$'], ['wholesale', 'rice|grain|grocery|food']],
      [['shop', '^rice$']],
    ],
    exportNote:
      'Rice is a regulated export in Indonesia. Check with the Ministry of Trade (INATRADE) whether you need an export approval before you sell.',
  },
  {
    id: 'mango',
    ssic: ['46301', '46309'], // fruit and vegetables; other food including dried
    name: 'Mangoes, fresh or dried',
    hs: '080450',
    hsLabel: 'Guavas, mangoes and mangosteens, fresh or dried',
    isPlant: true,
    buyerTags: [
      [['shop', '^wholesale$'], ['wholesale', 'fruit|food|grocery|snack']],
      [['shop', '^dried_fruit$']],
    ],
    exportNote:
      'HS 080450 covers fresh and dried mangoes together, so the demand figures include both.',
  },
  {
    id: 'cocoa',
    ssic: ['46223'], // coffee, cocoa and tea
    name: 'Cocoa beans',
    hs: '180100',
    hsLabel: 'Cocoa beans, whole or broken, raw or roasted',
    isPlant: true,
    buyerTags: [
      [['craft', '^confectionery$']],
      [['shop', '^chocolate$']],
      [['shop', '^wholesale$'], ['wholesale', 'cocoa|chocolate|food']],
    ],
  },
  {
    id: 'pepper',
    ssic: ['46222'], // pepper and other spices
    name: 'Black pepper',
    hs: '090411',
    hsLabel: 'Pepper, dried, neither crushed nor ground',
    isPlant: true,
    buyerTags: [
      [['shop', '^spices$']],
      [['shop', '^wholesale$'], ['wholesale', 'spice|food|grocery']],
    ],
  },
  {
    id: 'coconut',
    ssic: ['46224'], // coconut
    name: 'Desiccated coconut',
    hs: '080111',
    hsLabel: 'Coconuts, desiccated',
    isPlant: true,
    buyerTags: [
      [['shop', '^wholesale$'], ['wholesale', 'coconut|food|grocery|bakery']],
      [['craft', '^bakery$']],
    ],
  },
];

/** Products the user added, loaded from the database (see services/catalog.ts) */
let custom: Product[] = [];

export function setCustomProducts(list: Product[]): void {
  custom = list;
}

export function allProducts(): Product[] {
  return [...PRODUCTS, ...custom];
}

export function getProduct(id: string): Product | undefined {
  return PRODUCTS.find((p) => p.id === id) ?? custom.find((p) => p.id === id);
}
