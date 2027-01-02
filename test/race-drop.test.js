// The drop: the one product that is only sold in the game (src/race.js, src/race-routes.js; docs/race.md, "The drop").
// The shop and the database are stood in for here: nothing is asked of Shopify.
import test from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { registerRaceRoutes } from '../src/race-routes.js';
import { dropOf, dropOrder, dropHeld, customerToken, DROP_TAG, DROP_HOLD_MIN } from '../src/race.js';

const SECRET = 'a-secret-for-this-test', gid = (k, n) => `gid://shopify/${k}/${n}`;
const product = (over = {}) => ({ id: gid('Product', 900), title: 'Circuit Jacket', status: 'ACTIVE', description: 'A coach jacket cut for the game. Made once, in black.  Never restocked.', featuredMedia: { preview: { image: { url: 'https://cdn.example/jacket.jpg' } } },
  variants: { nodes: [{ id: gid('ProductVariant', 1), title: 'M', price: '148.00', inventoryQuantity: 3, inventoryPolicy: 'DENY', inventoryItem: { tracked: true } }, { id: gid('ProductVariant', 2), title: 'L', price: '148.00', inventoryQuantity: 0, inventoryPolicy: 'DENY', inventoryItem: { tracked: true } }] }, ...over });

test('the drop: what the game is told of the product, and what the shop is asked for', () => {
  const d = dropOf(product());
  assert.deepEqual(d, { id: '900', title: 'Circuit Jacket', note: 'A coach jacket cut for the game.', image: 'https://cdn.example/jacket.jpg', price: 148, sizes: [{ id: '1', name: 'M', price: 148, left: true }, { id: '2', name: 'L', price: 148, left: false }], left: 3 });
  assert.equal(dropOf(product({ status: 'DRAFT' })), null, 'a draft is not on sale'); assert.equal(dropOf(null), null); assert.equal(dropOf(product({ variants: { nodes: [] } })), null);
  // a shop that does not count it, or sells it when it is out, has no number to show, and it can always be bought
  const open = dropOf(product({ variants: { nodes: [{ id: gid('ProductVariant', 5), title: 'Default Title', price: '40.00', inventoryQuantity: 0, inventoryPolicy: 'CONTINUE', inventoryItem: { tracked: true } }] } }));
  assert.equal(open.left, null); assert.deepEqual(open.sizes, [{ id: '5', name: 'One size', price: 40, left: true }]);
  assert.equal(dropOf(product({ variants: { nodes: [{ id: gid('ProductVariant', 6), title: 'S', price: '40.00', inventoryQuantity: -2, inventoryPolicy: 'DENY', inventoryItem: { tracked: true } }] } })).left, 0, 'never fewer than none');
  // one of it, for that customer and nobody else, held for them
  const now = Date.UTC(2027, 0, 2, 12, 0, 0), o = dropOrder({ variant: '1', customer: '777', now });
  assert.deepEqual(o.lineItems, [{ variantId: gid('ProductVariant', 1), quantity: 1 }]); assert.deepEqual(o.purchasingEntity, { customerId: gid('Customer', 777) }); assert.equal(o.reserveInventoryUntil, new Date(now + DROP_HOLD_MIN * 60_000).toISOString()); assert.ok(o.tags.includes('city-circuit-drop'));
  assert.equal(dropHeld({ url: 'u', updated_at: new Date(now - 5 * 60_000) }, now), true); assert.equal(dropHeld({ url: 'u', updated_at: new Date(now - 31 * 60_000) }, now), false, 'an old checkout holds nothing'); assert.equal(dropHeld({ url: 'u', updated_at: new Date(now), bought_at: new Date(now) }, now), false); assert.equal(dropHeld(null, now), false);
});

// a shop with one product in it, and a database with two tables
function stand({ shop = product(), connected = true } = {}) {
  const players = new Map(), claims = new Map(), asked = [], drafts = new Map(); let n = 0;
  const query = async (sql, a = []) => {
    if (/insert into race_players/.test(sql)) { if (!players.has(a[0])) players.set(a[0], { id: `p-${a[0]}`, shopify_customer_id: a[0] }); return { rows: [players.get(a[0])] }; }
    if (/select \* from race_drop_claims/.test(sql)) { const c = claims.get(a.join('|')); return { rows: c ? [c] : [] }; }
    if (/update race_drop_claims set bought_at/.test(sql)) { claims.get(a.join('|')).bought_at = new Date(); return { rows: [] }; }
    if (/insert into race_drop_claims/.test(sql)) { claims.set(`${a[0]}|${a[1]}`, { player_id: a[0], product_id: a[1], variant_id: a[2], size: a[3], draft_id: a[4], url: a[5], bought_at: null, updated_at: new Date() }); return { rows: [], rowCount: 1 }; }
    return { rows: [] };
  };
  const shopifyGraphql = async (q, v) => { asked.push([/(query|mutation) (\w+)/.exec(q)[2], v]);
    if (/RaceDrop\(/.test(q)) return { products: { nodes: shop ? [shop] : [] } };
    if (/RaceDropCheckout/.test(q)) { const id = gid('DraftOrder', ++n); drafts.set(id, { id, status: 'OPEN', order: null, input: v.input }); return { draftOrderCreate: { draftOrder: { id, invoiceUrl: `https://shop.example/invoices/${n}` }, userErrors: [] } }; }
    if (/RaceDropStatus/.test(q)) return { draftOrder: drafts.get(v.id) || null };
    if (/RaceDropUndo/.test(q)) { drafts.delete(v.input.id); return { draftOrderDelete: { deletedId: v.input.id, userErrors: [] } }; }
    return {}; };
  const app = Fastify(); registerRaceRoutes(app, { pool: { query, connect: async () => ({ query, release() {} }) }, shopifyGraphql, shopifyReady: () => connected, env: { RACE_CUSTOMER_SECRET: SECRET }, throttle: () => true, log: { warn() {}, info() {}, error() {} } });
  const post = async (path, body) => { const r = await app.inject({ method: 'POST', url: '/v1/public/race' + path, payload: body }); return { code: r.statusCode, ...r.json() }; };
  return { post, asked, drafts, claims, me: id => customerToken(id, SECRET), set: p => { shop = p; } };
}

test('the drop: anyone can see what is in the case; a signed-in player gets one checkout of their own, held for them, and one only', async () => {
  const s = stand(), anon = await s.post('/drop', {});
  assert.equal(anon.code, 200); assert.equal(anon.signedIn, false); assert.equal(anon.mine, null); assert.equal(anon.drop.title, 'Circuit Jacket'); assert.equal(anon.drop.left, 3);
  assert.match(JSON.stringify(s.asked[0][1]), new RegExp(`tag:'${DROP_TAG}' AND status:active`), 'found by its tag, and only while it is active');
  await s.post('/drop', {}); assert.equal(s.asked.filter(a => a[0] === 'RaceDrop').length, 1, 'the shop is not asked again within the minute');
  // signed out: no checkout
  const out = await s.post('/drop/checkout', { variant: '1' }); assert.equal(out.code, 401); assert.match(out.error, /Sign in/); assert.equal((await s.post('/drop/checkout', { customer: 'not.a.token', variant: '1' })).code, 401);
  // signed in: a size must be one of its sizes, and one that is left
  const me = s.me('777'); assert.equal((await s.post('/drop/checkout', { customer: me, variant: '99' })).code, 422); const gone = await s.post('/drop/checkout', { customer: me, variant: '2' }); assert.equal(gone.code, 409); assert.match(gone.error, /That size has gone/);
  const first = await s.post('/drop/checkout', { customer: me, variant: '1' }); assert.equal(first.code, 200); assert.match(first.url, /^https:\/\/shop\.example\/invoices\/1$/); assert.equal(first.size, 'M'); assert.equal(first.holdMinutes, DROP_HOLD_MIN);
  const made = [...s.drafts.values()][0].input; assert.deepEqual(made.lineItems, [{ variantId: gid('ProductVariant', 1), quantity: 1 }]); assert.deepEqual(made.purchasingEntity, { customerId: gid('Customer', 777) }); assert.ok(made.reserveInventoryUntil);
  // asked again, she is handed the same checkout, not a second one
  const again = await s.post('/drop/checkout', { customer: me, variant: '1' }); assert.equal(again.url, first.url); assert.equal(s.drafts.size, 1);
  const seen = await s.post('/drop', { customer: me }); assert.deepEqual(seen.mine, { size: 'M', bought: false, url: first.url }); assert.equal(seen.signedIn, true);
  // somebody else gets their own
  const other = await s.post('/drop/checkout', { customer: s.me('888'), variant: '1' }); assert.notEqual(other.url, first.url); assert.equal(s.drafts.size, 2);
  // once it is paid, that is hers: no second one, whatever the size
  [...s.drafts.values()][0].status = 'COMPLETED'; const paid = await s.post('/drop', { customer: me }); assert.deepEqual(paid.mine, { size: 'M', bought: true, url: '' });
  const more = await s.post('/drop/checkout', { customer: me, variant: '1' }); assert.equal(more.code, 409); assert.match(more.error, /one each/); assert.equal(s.drafts.size, 2);
});

test('the drop: changing her mind takes the first checkout back; nothing in the case, or no shop, is said plainly', async () => {
  const both = product(); both.variants.nodes[1].inventoryQuantity = 4; const s = stand({ shop: both }), me = s.me('555');
  const m = await s.post('/drop/checkout', { customer: me, variant: '1' }), l = await s.post('/drop/checkout', { customer: me, variant: '2' });
  assert.equal(l.size, 'L'); assert.notEqual(l.url, m.url); assert.equal(s.drafts.size, 1, 'the checkout for the other size was taken back'); assert.ok(s.asked.some(a => a[0] === 'RaceDropUndo'));
  // all gone
  const none = product(); none.variants.nodes[0].inventoryQuantity = 0; const e = stand({ shop: none }), sold = await e.post('/drop/checkout', { customer: e.me('1'), variant: '1' }); assert.equal(sold.code, 409); assert.match(sold.error, /all gone/); assert.equal((await e.post('/drop', {})).drop.left, 0);
  // nothing tagged: the case says Soon, and there is nothing to buy
  const empty = stand({ shop: null }); assert.equal((await empty.post('/drop', {})).drop, null); assert.equal((await empty.post('/drop/checkout', { customer: empty.me('1'), variant: '1' })).code, 404);
  // the shop not connected: the same, and nothing is asked of it
  const off = stand({ connected: false }); assert.equal((await off.post('/drop', {})).drop, null); assert.equal(off.asked.length, 0);
});
