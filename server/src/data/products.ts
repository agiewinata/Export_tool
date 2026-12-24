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
}

export const PRODUCTS: Product[] = [
  {
    id: 'coffee',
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

export function getProduct(id: string): Product | undefined {
  return PRODUCTS.find((p) => p.id === id);
}
