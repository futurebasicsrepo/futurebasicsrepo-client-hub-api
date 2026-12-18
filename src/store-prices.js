// A room's wholesale prices, sent to the client's own Shopify store (the one the hub hosts for them, connected in client_shopify_stores).
// Each hub product is linked to one product in the store: the link staff confirmed before, or else the store product with the same title.
// The price is the wholesale price of one of the product's price tiers (the first, the lowest quantity, unless staff choose another) and it is
// set on every variant of the store product. Plain functions here; the routes (store-price-routes.js) do the database and the Shopify calls.

// "T-Shirt “Infrared”" and "T-shirt Infrared" are the same product name: case, quotes and punctuation do not count.
export const nameKey = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

// The tier a price comes from: the one asked for (by its minimum quantity) when it has a wholesale price, else the first that has one.
export function tierFor(tiers, quantity = null) {
  const priced = (tiers || []).filter(t => Number.isFinite(Number(t.wholesaleCents)) && Number(t.wholesaleCents) > 0).sort((a, b) => a.minQuantity - b.minQuantity);
  if (!priced.length) return null;
  return (quantity != null && priced.find(t => Number(t.minQuantity) === Number(quantity))) || priced[0];
}

export const centsOf = price => Math.round(Number(price) * 100);
export const moneyOf = cents => (Number(cents) / 100).toFixed(2);

// Which store product each hub product goes to. links: [{ productId, shopifyProductId }]. A store product is used by one hub product at most:
// a confirmed link wins, then a title that matches exactly one store product no other hub product has claimed.
//   → [{ productId, shopifyProductId|null, by: 'link'|'title'|null }]
export function matchProducts(hub, store, links = []) {
  const inStore = new Map(store.map(s => [s.id, s])), taken = new Set(), out = new Map();
  for (const l of links) if (inStore.has(l.shopifyProductId) && hub.some(h => h.id === l.productId) && !taken.has(l.shopifyProductId)) { out.set(l.productId, { shopifyProductId: l.shopifyProductId, by: 'link' }); taken.add(l.shopifyProductId); }
  const byName = new Map(); for (const s of store) { const k = nameKey(s.title); byName.set(k, [...(byName.get(k) || []), s]); }
  for (const h of hub) {
    if (out.has(h.id)) continue;
    const same = (byName.get(nameKey(h.title)) || []).filter(s => !taken.has(s.id));
    if (same.length === 1) { out.set(h.id, { shopifyProductId: same[0].id, by: 'title' }); taken.add(same[0].id); }
  }
  return hub.map(h => ({ productId: h.id, shopifyProductId: out.get(h.id)?.shopifyProductId || null, by: out.get(h.id)?.by || null }));
}

// What a store product's price is now: one price, or a range when its variants differ.
export function storePrice(variants) {
  const c = (variants || []).map(v => centsOf(v.price)).filter(Number.isFinite);
  if (!c.length) return null;
  return { minCents: Math.min(...c), maxCents: Math.max(...c) };
}

// The variants to change so every one is at `cents`: only those that are not already.
export const variantsToSet = (variants, cents) => (variants || []).filter(v => centsOf(v.price) !== cents).map(v => ({ id: v.id, price: moneyOf(cents) }));

export const STORE_PRODUCTS = `query StorePricesProducts($after: String) { products(first: 100, after: $after, sortKey: TITLE) { pageInfo { hasNextPage endCursor } nodes { id title handle status variants(first: 100) { nodes { id price } } } } }`;
export const STORE_PRODUCT = `query StorePricesProduct($id: ID!) { product(id: $id) { id title variants(first: 100) { nodes { id price } } } }`;
export const SET_PRICES = `mutation StorePricesVariantsUpdate($productId: ID!, $variants: [ProductVariantsBulkInput!]!) { productVariantsBulkUpdate(productId: $productId, variants: $variants) { productVariants { id price } userErrors { field message } } }`;
