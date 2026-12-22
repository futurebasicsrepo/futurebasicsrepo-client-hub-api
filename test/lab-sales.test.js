import test from 'node:test';
import assert from 'node:assert/strict';
import { CHANNEL_IDS, channelOf, categoryOf, periodOf, moneyCents, productOf, sizeOf, sizeSplit, parseSalesCsv, shopifyChannel, shopifyOrdersToRows, shopifyStockRows, salesRead, salesDigest, SHOPIFY_SALES_QUERY, SHOPIFY_STOCK_QUERY } from '../src/lab-sales.js';
import { generateLines, salesBrief, trendRead, planFixture } from '../src/lab-plan.js';

const ORDERS = `Name,Email,Financial Status,Paid at,Created at,Lineitem quantity,Lineitem name,Lineitem price,Source,Location
#1001,a@example.test,paid,2026-03-02 10:00:00 -0800,2026-03-02 09:58:00 -0800,2,Heavyweight Boxy Tee - Black / M,48.00,web,
#1001,,,,2026-03-02 09:58:00 -0800,1,Canvas Tote,30.00,web,
#1002,b@example.test,paid,2026-03-09,2026-03-09 12:00:00 -0800,1,Heavyweight Boxy Tee - Black / L,48.00,pos,Union Square Pop-Up
#1004,d@example.test,paid,2026-04-02,2026-04-02 12:00:00 -0800,1,Gift Card,50.00,web,
`;
const REPORT = `"Product title","Product type","Month","Net quantity","Net sales"
"Coach Jacket","Outerwear","2026-01","41","$6,109.00"
"Coach Jacket","Outerwear","2026-02","18","$2,682.00"
"Crew Socks 3-pack","Accessories","2026-01","120","$2,160.00"
"6-Panel Cap","","2026-02","64","$2,240.00"
"TOTAL","","","243","$13,191.00"
`;

test('a channel, a category, a month and an amount are read from whatever a file calls them', () => {
  assert.equal(channelOf('Online Store'), 'd2c'); assert.equal(channelOf('Point of Sale'), 'retail'); assert.equal(channelOf('Union Square Pop-Up'), 'popup');
  assert.equal(channelOf('ComplexCon booth'), 'event'); assert.equal(channelOf('Wholesale'), 'wholesale'); assert.equal(channelOf('TikTok Shop'), 'social'); assert.equal(channelOf(''), null); assert.equal(channelOf('zzz'), null);
  for (const id of ['d2c', 'retail', 'popup', 'event', 'wholesale']) assert.ok(CHANNEL_IDS.includes(id), `${id} is a channel a plan can account for`);
  assert.equal(categoryOf('Washed Pullover Hoodie'), 'tops'); assert.equal(categoryOf('Coach Jacket', 'Apparel'), 'outerwear'); assert.equal(categoryOf('Mystery', 'Outerwear'), 'outerwear'); assert.equal(categoryOf('Mystery', ''), 'other');
  assert.equal(periodOf('2026-03-02 09:58:00 -0800'), '2026-03'); assert.equal(periodOf('3/9/2026'), '2026-03'); assert.equal(periodOf('25/12/2026'), '2026-12'); assert.equal(periodOf('Mar 2026'), '2026-03'); assert.equal(periodOf('yesterday'), null); assert.equal(periodOf('2026-13-01'), null);
  assert.equal(moneyCents('$6,109.00'), 610900); assert.equal(moneyCents('576,00'), 57600); assert.equal(moneyCents('-48,00'), -4800);
  assert.equal(productOf('Heavyweight Boxy Tee - Black / M', { variantNamed: true }), 'Heavyweight Boxy Tee', 'sizes and colours of one product are one product');
});

test('an order export becomes totals: no order number, email or customer is kept', () => {
  const r = parseSalesCsv(ORDERS); assert.ok(r.ok); assert.equal(r.read, 3); assert.equal(r.skipped, 1, 'the gift card is not a product sold');
  assert.deepEqual(r.rows.map(x => [x.product, x.category, x.channel, x.period, x.units, x.revenueCents]), [['Heavyweight Boxy Tee', 'tops', 'd2c', '2026-03', 2, 9600], ['Canvas Tote', 'bags', 'd2c', '2026-03', 1, 3000], ['Heavyweight Boxy Tee', 'tops', 'popup', '2026-03', 1, 4800]]);
  assert.ok(!/example\.test|#100/.test(JSON.stringify(r)), 'nothing that names an order or a person leaves the file');
  for (const row of r.rows) assert.deepEqual(Object.keys(row).sort(), ['category', 'channel', 'period', 'product', 'returned', 'revenueCents', 'units']);
  assert.deepEqual(r.sizes.sort((a, b) => a.size.localeCompare(b.size)), [{ category: 'tops', size: 'L', units: 1 }, { category: 'tops', size: 'M', units: 2 }], 'the size is read from the variant in the line name; a tote has none');
  assert.equal(r.channelFrom, 'the file'); assert.equal(r.columns.revenue, 'Lineitem price × quantity');
});

test('a report by product reads too, with the channel the person names, and a bad file says what is wrong', () => {
  const r = parseSalesCsv(REPORT, { channel: 'retail' }); assert.ok(r.ok); assert.equal(r.read, 4); assert.equal(r.skipped, 1, 'the total row is not counted twice');
  assert.ok(r.rows.every(x => x.channel === 'retail')); assert.equal(r.from, '2026-01'); assert.equal(r.to, '2026-02'); assert.equal(r.rows.find(x => x.product === '6-Panel Cap').category, 'headwear');
  const semi = parseSalesCsv('Item;Category;Qty;Net Sales\nTee;Tops;12;"576,00"\nRefund;Tops;-1;"-48,00"\n', { channel: 'event' }); assert.ok(semi.ok); assert.deepEqual(semi.rows.map(x => [x.product, x.channel, x.units, x.revenueCents]), [['Tee', 'event', 12, 57600]]);
  assert.match(parseSalesCsv('a,b\n1,2').error, /No product column/); assert.match(parseSalesCsv('Product,Qty\n').error, /no rows/); assert.equal(parseSalesCsv('').ok, false);
});

test("a Shopify store's orders become the same totals, by where each was sold", () => {
  assert.ok(!/customer|email|address|phone/i.test(SHOPIFY_SALES_QUERY), 'the read asks Shopify for no customer, email or address');
  assert.equal(shopifyChannel({ sourceName: 'web' }), 'd2c'); assert.equal(shopifyChannel({ sourceName: 'pos' }), 'retail'); assert.equal(shopifyChannel({ sourceName: 'pos', retailLocation: { name: 'Night Market pop-up' } }), 'popup');
  assert.equal(shopifyChannel({ sourceName: 'web', tags: ['Wholesale'] }), 'wholesale'); assert.equal(shopifyChannel({ sourceName: 'shopify_draft_order' }), 'wholesale'); assert.equal(shopifyChannel({ sourceName: 'tiktok' }), 'social'); assert.equal(shopifyChannel({ sourceName: '580111' }), 'other');
  const out = shopifyOrdersToRows([
    { createdAt: '2026-05-03T10:00:00Z', sourceName: 'web', tags: [], lineItems: { nodes: [{ title: 'Tee', quantity: 2, currentQuantity: 1, discountedTotalSet: { shopMoney: { amount: '96.00' } }, product: { productType: 'Tops' } }, { title: 'Gift card', quantity: 1, currentQuantity: 1, isGiftCard: true, discountedTotalSet: { shopMoney: { amount: '50' } } }] } },
    { createdAt: '2026-05-04T10:00:00Z', sourceName: 'pos', retailLocation: { name: 'Night Market pop-up' }, tags: [], lineItems: { nodes: [{ title: 'Tee', quantity: 1, currentQuantity: 1, discountedTotalSet: { shopMoney: { amount: '48.00' } } }] } },
    { createdAt: '2026-05-05T10:00:00Z', sourceName: 'web', cancelledAt: '2026-05-06T00:00:00Z', lineItems: { nodes: [{ title: 'Tee', quantity: 1, currentQuantity: 0 }] } },
    { createdAt: '2026-05-05T10:00:00Z', sourceName: 'web', test: true, lineItems: { nodes: [{ title: 'Tee', quantity: 9, currentQuantity: 9 }] } }]);
  assert.equal(out.read, 2); assert.equal(out.skipped, 2, 'cancelled and test orders are left out');
  assert.deepEqual(out.rows.map(x => [x.product, x.channel, x.period, x.units, x.revenueCents]), [['Tee', 'd2c', '2026-05', 1, 4800], ['Tee', 'popup', '2026-05', 1, 4800]], 'a returned unit is not a sale, and a gift card is not a product');
});

test('the read says what sold, where and when; the digest is what the assistant is told', () => {
  const rows = [...parseSalesCsv(ORDERS).rows, ...parseSalesCsv(REPORT, { channel: 'd2c' }).rows], read = salesRead(rows);
  assert.equal(read.units, 247); assert.equal(read.revenueCents, 1336500); assert.equal(read.products, 5); assert.equal(read.from, '2026-01'); assert.equal(read.to, '2026-03');
  assert.equal(read.channels[0].id, 'd2c'); assert.equal(read.channels.find(c => c.id === 'popup').units, 1); assert.equal(Math.round(read.channels.reduce((n, c) => n + c.share, 0)), 100);
  assert.equal(read.top[0].product, 'Coach Jacket'); assert.equal(read.top[0].units, 59); assert.equal(read.top[0].avgPriceCents, 14900); assert.equal(read.categories[0].id, 'outerwear');
  assert.deepEqual(read.top.find(p => p.product === 'Heavyweight Boxy Tee').channels, ['d2c', 'popup'], 'a product names every channel it sold in, most first');
  assert.equal(salesRead([]).units, 0); assert.equal(salesDigest(salesRead([])), null); assert.equal(salesDigest(null), null);
  const d = salesDigest(read); assert.equal(d.unitsSold, 247); assert.equal(d.revenue, 13365); assert.equal(d.bestSellers[0].name, 'Coach Jacket'); assert.equal(d.bestSellers[0].averagePrice, 149); assert.ok(d.channels.some(c => c.channel === 'Pop-ups'));
  assert.ok(JSON.stringify(d).length < 4000, 'small enough to sit in a prompt');
});

test("a plan drafted for a room with sales is told them, and one without is not", async () => {
  const trends = trendRead([{ id: 'a', title: 't', category: 'tops', price: 50, heat: 50, firstSeenAt: '2026-10-01T00:00:00Z', attrs: {}, brand: 'R', role: 'reference' }], { now: new Date('2026-10-17') });
  const sales = salesDigest(salesRead(parseSalesCsv(REPORT, { channel: 'popup' }).rows)); let seen;
  const ask = async a => { seen = a; return { json: planFixture({ user: a.user }), usage: {} }; }, env = { ANTHROPIC_API_KEY: 'k', AI_FIXTURE: 'x' };
  await generateLines({ trends, size: 3, sales, env, askImpl: ask });
  assert.match(seen.user, /<sales>.*Coach Jacket.*<\/sales>/s); assert.match(seen.user, /Pop-ups/); assert.match(seen.user, /carry the best sellers forward/); assert.match(seen.user, /do not bring back the slowest/);
  await generateLines({ trends, size: 3, env, askImpl: ask }); assert.ok(!/<sales>/.test(seen.user), 'no sales, no sales block');
  assert.equal(salesBrief(null), ''); assert.equal(salesBrief({ unitsSold: 0 }), '');
});

test('a size is read however a store writes it', () => {
  for (const [v, z] of [['Black / M', 'M'], ['Medium', 'M'], ['x-large', 'XL'], ['2XL', 'XXL'], ['XXL / Navy', 'XXL'], ['Olive / 32 / 30', '32'], ['US 10.5', '10.5'], ['One Size', 'OS'], ['Default Title', null], ['Black', null], ['', null], ['Size 9', '9'], ['99', null]]) assert.equal(sizeOf(v), z, v);
});

test('sizes, returns and stock are read beside the sales, and say what a plan needs to know', () => {
  const file = `Product,Type,Month,Net quantity,Net sales,Size,Returned quantity
Boxy Tee,Tops,2026-03,10,480,S,0
Boxy Tee,Tops,2026-03,30,1440,M,1
Boxy Tee,Tops,2026-03,40,1920,L,1
Boxy Tee,Tops,2026-03,20,960,XL,0
Cargo Pant,Pants,2026-03,6,720,32,2
Cargo Pant,Pants,2026-03,10,1200,34,4
Cargo Pant,Pants,2026-03,-1,-120,34,
Cap,Hats,2026-03,25,875,One Size,0
`;
  const r = parseSalesCsv(file, { channel: 'd2c' }); assert.ok(r.ok); assert.equal(r.read, 7); assert.equal(r.returned, 9, 'the returned column and the return row both count');
  assert.equal(r.columns.size, 'Size'); assert.equal(r.columns.returned, 'Returned quantity');
  const stockFile = parseSalesCsv('Handle,Title,Option1 Value,SKU,Location,"Available (not editable)","On hand (current)"\nboxy-tee,Boxy Tee,S,A,Main,0,0\nboxy-tee,Boxy Tee,M,B,Main,0,0\ncargo-pant,Cargo Pant,32,C,Main,70,80\ncap,Cap,OS,D,Main,3,5\nscarf,Varsity Scarf,OS,E,Main,not stocked,40\n');
  assert.ok(stockFile.ok); assert.equal(stockFile.columns.stock, 'On hand (current)'); assert.ok(!stockFile.rows.length, 'a stock file adds no sales');
  assert.deepEqual(stockFile.stock.map(x => [x.product, x.onHand]), [['Boxy Tee', 0], ['Cargo Pant', 80], ['Cap', 5], ['Varsity Scarf', 40]], 'variants of one product add up to the product');
  const read = salesRead(r.rows, { sizes: r.sizes, stock: stockFile.stock });
  assert.equal(read.units, 141); assert.equal(read.returned, 9); assert.equal(read.returnRate, 6);
  assert.deepEqual(read.comesBack.map(p => [p.product, p.returnRate]), [['Cargo Pant', 30.4]], 'a product that comes back a lot is named; one that barely does is not');
  const tops = read.sizeCurves.find(c => c.id === 'tops'); assert.deepEqual(tops.sizes.map(z => [z.size, z.share]), [['S', 10], ['M', 30], ['L', 40], ['XL', 20]], 'the size curve runs small to large');
  assert.deepEqual(read.sizeCurves.find(c => c.id === 'bottoms').sizes.map(z => z.size), ['32', '34']); assert.ok(!read.sizeCurves.some(c => c.id === 'headwear'), 'one size is not a curve');
  assert.deepEqual(read.stock.soldOut.map(p => p.product), ['Boxy Tee'], 'sold with nothing left: it sold less than it could have');
  assert.deepEqual(read.stock.sitting.map(p => [p.product, p.onHand, p.sellThrough]), [['Cargo Pant', 80, 17], ['Varsity Scarf', 40, 0]], 'more on hand than it sells, and a product that has not sold at all');
  assert.equal(read.top.find(p => p.product === 'Cap').sellThrough, 83); assert.equal(read.stock.products, 4);
  const d = salesDigest(read); assert.deepEqual(d.sizeCurves[0], { category: 'tops', sharePctBySize: { S: 10, M: 30, L: 40, XL: 20 } }); assert.equal(d.soldOut[0].name, 'Boxy Tee'); assert.equal(d.sittingInStock[0].name, 'Cargo Pant'); assert.equal(d.comesBackMost[0].name, 'Cargo Pant'); assert.equal(d.returnRatePct, 6);
  assert.equal(salesDigest(salesRead(r.rows)).soldOut, undefined, 'with no stock read, the digest says nothing about stock');
  // stock alone still reads (the panel shows it before any sales are added)
  const only = salesRead([], { stock: stockFile.stock }); assert.equal(only.units, 0); assert.equal(only.stock.sitting.length, 2);
});

test("a piece's quantity is shared out across sizes the way the category sold, and always adds up", () => {
  const curve = [{ size: 'S', share: 10 }, { size: 'M', share: 30 }, { size: 'L', share: 40 }, { size: 'XL', share: 20 }];
  assert.deepEqual(sizeSplit(100, curve), [{ size: 'S', qty: 10 }, { size: 'M', qty: 30 }, { size: 'L', qty: 40 }, { size: 'XL', qty: 20 }]);
  for (const n of [1, 7, 33, 97, 250]) assert.equal(sizeSplit(n, [{ size: 'S', share: 11.9 }, { size: 'M', share: 29.9 }, { size: 'L', share: 33 }, { size: 'XL', share: 18.1 }, { size: 'XXL', share: 7.1 }]).reduce((a, z) => a + z.qty, 0), n, `${n} adds up`);
  assert.deepEqual(sizeSplit(3, curve).map(z => z.size), ['M', 'L', 'XL'], 'a small run goes to the sizes that sell');
  assert.deepEqual(sizeSplit(0, curve), []); assert.deepEqual(sizeSplit(50, []), []); assert.deepEqual(sizeSplit(50, [{ size: 'OS', share: 100 }]), [], 'one size needs no split');
});

test("a Shopify read counts what came back, reads sizes from the variant, and the store's stock", () => {
  assert.match(SHOPIFY_SALES_QUERY, /variantTitle/); assert.ok(!/customer|email|address|phone/i.test(SHOPIFY_STOCK_QUERY));
  const out = shopifyOrdersToRows([{ createdAt: '2026-05-03T10:00:00Z', sourceName: 'web', tags: [], lineItems: { nodes: [
    { title: 'Tee', variantTitle: 'Black / M', quantity: 3, currentQuantity: 2, discountedTotalSet: { shopMoney: { amount: '120.00' } } },
    { title: 'Tee', variantTitle: 'Black / L', quantity: 1, currentQuantity: 0, discountedTotalSet: { shopMoney: { amount: '40.00' } } }] } }]);
  assert.deepEqual(out.rows.map(x => [x.product, x.units, x.returned, x.revenueCents]), [['Tee', 2, 2, 8000]], 'two kept, two back (one line in full)'); assert.equal(out.returned, 2);
  assert.deepEqual(out.sizes, [{ category: 'tops', size: 'M', units: 2 }]);
  assert.deepEqual(shopifyStockRows([{ title: 'Tee', productType: 'Tops', totalInventory: 12, tracksInventory: true }, { title: 'Sticker', totalInventory: 0, tracksInventory: false }, { title: 'Oversold Cap', totalInventory: -3, tracksInventory: true }, { title: 'Gift Card', totalInventory: 0, tracksInventory: true }]),
    [{ product: 'Tee', category: 'tops', onHand: 12 }, { product: 'Oversold Cap', category: 'headwear', onHand: 0 }], 'only products the store counts; oversold is none on hand');
});
