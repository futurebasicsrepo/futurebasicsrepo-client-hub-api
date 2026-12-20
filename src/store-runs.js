// Minimum runs for a store the hub hosts for a client (an employee store: people order one or two items each).
// A product is only made once enough units are ordered in total, across every order in an ordering window: its minimum run, kept on the
// store product as the custom.minimum_run metafield (or else the quantity of the hub price tier the store's price came from).
// Everyone pays at checkout. When the window closes, staff decide each product that came up short: make it anyway and invoice the client
// for the units missing, or cancel it and refund the people who ordered it. Plain functions here; store-run-routes.js does the rest.

// Units ordered per store product in a window. Cancelled orders do not count, and neither do units already refunded or removed
// (Shopify's currentQuantity). orders: the RUN_ORDERS nodes. → Map(productId → { units, orders })
export function tally(orders) {
  const out = new Map();
  for (const o of orders || []) {
    if (o.cancelledAt) continue;
    const seen = new Set();
    for (const li of o.lineItems?.nodes || []) {
      const pid = li.product?.id, n = Number(li.currentQuantity ?? li.quantity ?? 0); if (!pid || !(n > 0)) continue;
      const t = out.get(pid) || { units: 0, orders: 0 }; t.units += n; if (!seen.has(pid)) { t.orders++; seen.add(pid); } out.set(pid, t);
    }
  }
  return out;
}

// Each product with a minimum run, beside what has been ordered. products: [{ id, title, status, minimum, priceCents }]
//   → [{ productId, title, minimum, units, orders, short, met, priceCents, gapCents }], the furthest from its minimum first
export function progress(products, counts) {
  return (products || []).filter(p => Number(p.minimum) > 0).map(p => {
    const c = counts.get(p.id) || { units: 0, orders: 0 }, minimum = Number(p.minimum), short = Math.max(0, minimum - c.units);
    return { productId: p.id, title: p.title, status: p.status || null, minimum, units: c.units, orders: c.orders, short, met: short === 0,
      priceCents: p.priceCents ?? null, gapCents: p.priceCents != null ? short * p.priceCents : null };
  }).sort((a, b) => (a.met - b.met) || (b.short / b.minimum - a.short / a.minimum) || a.title.localeCompare(b.title));
}

// The lines of one order to refund when a product is cancelled: every unit of it still on the order.
export const refundLines = (order, productId) => (order.lineItems?.nodes || [])
  .filter(li => li.product?.id === productId && Number(li.refundableQuantity ?? li.currentQuantity ?? 0) > 0)
  .map(li => ({ lineItemId: li.id, quantity: Number(li.refundableQuantity ?? li.currentQuantity), restockType: 'NO_RESTOCK' }));

// Shopify's suggested refund → the transactions refundCreate takes (money goes back the way it came).
export const refundTransactions = (orderId, suggested) => (suggested?.suggestedTransactions || [])
  .filter(t => Number(t.amountSet?.shopMoney?.amount) > 0 && t.gateway)
  .map(t => ({ orderId, parentId: t.parentTransaction?.id || undefined, amount: t.amountSet.shopMoney.amount, gateway: t.gateway, kind: 'REFUND' }));

// A window's dates from the console: both needed, close after open, at most 120 days (orders older than 60 days need another Shopify scope).
export function cleanWindow(b = {}) {
  const at = v => { const d = new Date(String(v || '')); return Number.isFinite(d.getTime()) ? d : null; };
  const opens = at(b.opensAt), closes = at(b.closesAt);
  if (!opens || !closes) return { error: 'Choose when ordering opens and closes' };
  if (closes <= opens) return { error: 'Ordering has to close after it opens' };
  if (closes - opens > 60 * 86400000) return { error: 'An ordering window can be 60 days at most' };
  return { value: { title: String(b.title || '').trim().slice(0, 120) || 'Ordering window', opensAt: opens.toISOString(), closesAt: closes.toISOString() } };
}

export const ordersQuery = (opensAt, closesAt) => `created_at:>='${opensAt}' created_at:<='${closesAt}'`;

export const RUN_PRODUCTS = `query StoreRunProducts($after: String) { products(first: 100, after: $after, sortKey: TITLE) { pageInfo { hasNextPage endCursor } nodes { id title status minimum: metafield(namespace: "custom", key: "minimum_run") { value } variants(first: 1) { nodes { price } } } } }`;
export const RUN_ORDERS = `query StoreRunOrders($after: String, $q: String) { orders(first: 50, after: $after, query: $q, sortKey: CREATED_AT) { pageInfo { hasNextPage endCursor } nodes { id name createdAt cancelledAt lineItems(first: 100) { nodes { id quantity currentQuantity refundableQuantity product { id } } } } } }`;
export const RUN_REFUND_PLAN = `query StoreRunRefundPlan($id: ID!, $lines: [RefundLineItemInput!]) { order(id: $id) { id name suggestedRefund(refundLineItems: $lines) { amountSet { shopMoney { amount currencyCode } } suggestedTransactions { gateway kind amountSet { shopMoney { amount currencyCode } } parentTransaction { id } } } } }`;
export const RUN_REFUND = `mutation StoreRunRefund($input: RefundInput!, $key: String!) { refundCreate(input: $input) @idempotent(key: $key) { refund { id totalRefundedSet { shopMoney { amount } } } userErrors { field message } } }`;
