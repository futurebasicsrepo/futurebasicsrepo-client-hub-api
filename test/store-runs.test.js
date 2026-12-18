import test from 'node:test';
import assert from 'node:assert/strict';
import { tally, progress, refundLines, refundTransactions, cleanWindow, ordersQuery } from '../src/store-runs.js';

const TEE = 'gid://shopify/Product/1', CAP = 'gid://shopify/Product/2', MUG = 'gid://shopify/Product/3';
const li = (id, product, quantity, currentQuantity = quantity, refundableQuantity = currentQuantity) => ({ id, quantity, currentQuantity, refundableQuantity, product: { id: product } });
const orders = [
  { id: 'o1', name: '#1001', lineItems: { nodes: [li('l1', TEE, 1), li('l2', TEE, 1), li('l3', CAP, 1)] } }, // two tee sizes on one order
  { id: 'o2', name: '#1002', lineItems: { nodes: [li('l4', TEE, 2, 1)] } },                               // one of two refunded already
  { id: 'o3', name: '#1003', cancelledAt: '2026-12-01T00:00:00Z', lineItems: { nodes: [li('l5', TEE, 5)] } },
  { id: 'o4', name: '#1004', lineItems: { nodes: [li('l6', null, 1), li('l7', CAP, 0)] } },             // a custom line, a removed line
];

test('units count across every order, leaving out cancelled orders and refunded or removed units', () => {
  const t = tally(orders);
  assert.deepEqual(t.get(TEE), { units: 3, orders: 2 });
  assert.deepEqual(t.get(CAP), { units: 1, orders: 1 });
  assert.equal(t.get(MUG), undefined);
});

test('each product with a minimum run shows what is short, the furthest from its minimum first', () => {
  const rows = progress([
    { id: TEE, title: 'Tee', minimum: 3, priceCents: 2300 },
    { id: CAP, title: 'Cap', minimum: 50, priceCents: 1600 },
    { id: MUG, title: 'Mug', minimum: 10, priceCents: null },
    { id: 'gid://shopify/Product/4', title: 'Pin', minimum: 0 },
  ], tally(orders));
  assert.deepEqual(rows.map(r => r.title), ['Mug', 'Cap', 'Tee']); // a product with no minimum is not tracked
  const cap = rows.find(r => r.title === 'Cap');
  assert.equal(cap.short, 49); assert.equal(cap.met, false); assert.equal(cap.gapCents, 49 * 1600);
  const tee = rows.find(r => r.title === 'Tee');
  assert.equal(tee.met, true); assert.equal(tee.short, 0); assert.equal(tee.gapCents, 0);
  assert.equal(rows.find(r => r.title === 'Mug').gapCents, null);
});

test('a cancelled product is refunded for every unit still on the order, and nothing else', () => {
  assert.deepEqual(refundLines(orders[0], TEE), [{ lineItemId: 'l1', quantity: 1, restockType: 'NO_RESTOCK' }, { lineItemId: 'l2', quantity: 1, restockType: 'NO_RESTOCK' }]);
  assert.deepEqual(refundLines(orders[1], TEE), [{ lineItemId: 'l4', quantity: 1, restockType: 'NO_RESTOCK' }]);
  assert.deepEqual(refundLines(orders[0], MUG), []);
  // already refunded in full: nothing left to refund on a second try
  assert.deepEqual(refundLines({ lineItems: { nodes: [li('l9', TEE, 2, 2, 0)] } }, TEE), []);
});

test('the money goes back the way it came, as Shopify suggests', () => {
  const plan = { suggestedTransactions: [
    { gateway: 'shopify_payments', kind: 'SUGGESTED_REFUND', amountSet: { shopMoney: { amount: '24.73' } }, parentTransaction: { id: 'gid://shopify/OrderTransaction/9' } },
    { gateway: 'gift_card', kind: 'SUGGESTED_REFUND', amountSet: { shopMoney: { amount: '0.00' } }, parentTransaction: null },
  ] };
  assert.deepEqual(refundTransactions('o1', plan), [{ orderId: 'o1', parentId: 'gid://shopify/OrderTransaction/9', amount: '24.73', gateway: 'shopify_payments', kind: 'REFUND' }]);
  assert.deepEqual(refundTransactions('o1', null), []);
});

test('an ordering window needs both dates, in order, and 60 days at most', () => {
  assert.match(cleanWindow({}).error, /opens and closes/);
  assert.match(cleanWindow({ opensAt: '2026-12-10', closesAt: '2026-12-01' }).error, /after it opens/);
  assert.match(cleanWindow({ opensAt: '2026-01-01', closesAt: '2026-06-01' }).error, /60 days/);
  const ok = cleanWindow({ title: '  Drop 1  ', opensAt: '2026-12-01T00:00:00Z', closesAt: '2026-12-15T00:00:00Z' }).value;
  assert.deepEqual(ok, { title: 'Drop 1', opensAt: '2026-12-01T00:00:00.000Z', closesAt: '2026-12-15T00:00:00.000Z' });
  assert.equal(cleanWindow({ opensAt: '2026-12-01', closesAt: '2026-12-02' }).value.title, 'Ordering window');
  assert.equal(ordersQuery(ok.opensAt, ok.closesAt), "created_at:>='2026-12-01T00:00:00.000Z' created_at:<='2026-12-15T00:00:00.000Z'");
});
