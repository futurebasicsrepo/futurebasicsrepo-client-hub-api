// The payment sync, end to end against a stand-in store (shopify-mock.mjs): a tech pack paid for in the store reaches the ledger, the
// client's card and the pack itself without anyone pressing a button, and the Platform page tells the truth about it, including when it breaks.
import { createRequire } from 'node:module';
import { journey, ok, summary, api, jpeg, sleep, forge, sql, stamp, waitAi, S, ownerOf } from './lib.mjs';
import { readFileSync } from 'node:fs';
const BASE = 'http://127.0.0.1:3127', MOCK = 'http://127.0.0.1:3126', call = api(BASE), runner = jpeg();
const mock = async (path, body) => (await fetch(MOCK + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) })).json();
const email = `pay-${stamp}@chaos.test`;
let CID = '';
let playwright = null; try { playwright = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || 'playwright'); } catch {}

await journey('J46', 'a tech pack paid for in the store reaches the card, the pack and the Platform page without anyone pressing sync', async () => {
  const r1 = await call('/v1/public/start', { body: { email, name: 'Pay Tester', title: 'First pack', photos: [runner] } });
  ok(r1.status === 201 && r1.json.token, 'setup: a customer starts their first (free) pack', r1.status);
  const token = r1.json.token, cid = r1.json.client.id, pid = r1.json.project.id; CID = cid; await waitAi(call, token, r1.json.product.id);
  const second = (await call('/v1/tech-packs', { token, body: { title: 'Second pack, paid in the store', projectId: pid, photos: [runner] } })).json; ok(second.ai === 'locked', 'setup: the second pack waits for payment', second.ai);
  const admin = await forge({ sub: sql(`select id from users where lower(email)='${email}'`), clientId: cid, role: 'admin' }), adm = (path, o = {}) => call(path, { token: admin, ...o });
  const card = async () => (await adm('/v1/admin/dashboard')).json.clients.find(c => c.id === cid);
  const before = await card(); ok(Number(before.paid_cents) === 0 && Number(before.payment_count) === 0, 'before the payment: the card has nothing paid', [before.paid_cents, before.payment_count]);

  // the customer pays $48 in the store and closes the tab: the hub is never told
  const order = await mock('/__mock/orders', { email, amount: 48, productId: second.product.id, productTitle: 'Second pack, paid in the store' });
  ok(order.name?.startsWith('#'), 'setup: the order exists in the store', order.name);
  const run = await adm('/v1/admin/payments/sync', { method: 'POST' }); ok(run.status === 200 && run.json.changed >= 1, 'the payment sync finds the order', [run.status, run.json]);
  ok(sql(`select count(*) from payments where client_id='${cid}' and kind='tech-pack' and amount_cents=4800 and shopify_order_name='${order.name}'`) === '1', 'it is in the ledger once, with the order number and the amount');
  let st = ''; for (let i = 0; i < 30; i++) { st = (await call(`/v1/products/${second.product.id}/tech-pack/draft`, { token })).json.techPack?.aiStatus; if (st && st !== 'locked') break; await sleep(400); }
  ok(st && st !== 'locked', 'the locked pack was unlocked by the payment, and the assistant runs', st);
  const after = await card(); ok(Number(after.paid_cents) === 4800 && Number(after.payment_count) === 1, 'the client card shows $48 paid, one payment', [after.paid_cents, after.payment_count]);
  ok(Number(after.total_spent_cents) === 4800, 'and the store spend was refreshed too, with no button', after.total_spent_cents);
  const again = await adm('/v1/admin/payments/sync', { method: 'POST' }); ok(again.status === 200 && again.json.changed === 0 && sql(`select count(*) from payments where client_id='${cid}'`) === '1', 'running it again changes nothing and never double counts', [again.json.changed]);
  const room = (await adm(`/v1/admin/clients/${cid}`)).json; ok(room.payments?.length === 1 && /Second pack/.test(room.payments[0].title) && Number(room.payments[0].amount_cents) === 4800, 'the room lists the payment with what it was for', room.payments);

  // an order we cannot place is kept visible, not dropped
  await mock('/__mock/orders', { email: `stranger-${stamp}@nowhere.test`, amount: 20, title: 'A mug' });
  await adm('/v1/admin/payments/sync', { method: 'POST' });
  let h = (await adm('/v1/admin/platform/health?fresh=1')).json, pay = h.checks.find(c => c.id === 'payments');
  ok(pay && pay.status === 'ok' && /Reading the store/.test(pay.summary), 'the Platform page has a payments check and it is healthy', pay && [pay.status, pay.summary]);
  ok(h.payments.recent.some(r => r.client_name && Number(r.amount_cents) === 4800) && h.payments.unmatched.some(u => /nowhere\.test/.test(u.email)), 'it lists recent payments and the order it could not place in a room', [h.payments.recent.length, h.payments.unmatched]);
  ok(pay.facts.some(([k, v]) => k === 'In the ledger' && /\d+ payments? · \$/.test(v)) && pay.facts.some(([k]) => k === 'Paid but still locked'), 'with the ledger and the locked-after-paid count in its facts', pay.facts);

  // the store stops answering: the page must say so, not stay green
  await mock('/__mock/fail', { on: true });
  const failed = await adm('/v1/admin/payments/sync', { method: 'POST' }); ok(failed.status === 502, 'a failing store makes the sync fail loudly', failed.status);
  h = (await adm('/v1/admin/platform/health?fresh=1')).json; pay = h.checks.find(c => c.id === 'payments');
  ok(['warn', 'down'].includes(pay.status) && /fail/i.test(pay.summary), 'and the payments check turns amber or red and says why', [pay.status, pay.summary]);
  ok(h.checks.find(c => c.id === 'shopify').status !== 'ok', 'the store connection is not green either');
  await mock('/__mock/fail', { on: false });
  await adm('/v1/admin/payments/sync', { method: 'POST' }); h = (await adm('/v1/admin/platform/health?fresh=1')).json; ok(h.checks.find(c => c.id === 'payments').status === 'ok', 'once the store is back, the next run turns it green again');

  // a pack that was paid for but is still locked is the exact failure to catch
  sql(`update tech_packs set ai_status='locked',paid_at=now() where product_id='${second.product.id}'`);
  h = (await adm('/v1/admin/platform/health?fresh=1')).json; pay = h.checks.find(c => c.id === 'payments');
  ok(pay.status === 'warn' && /paid for in the store but .* still locked/i.test(pay.summary), 'a paid pack that is still locked turns the check amber', [pay.status, pay.summary]);
  sql(`update tech_packs set ai_status='done' where product_id='${second.product.id}'`);
});

await journey('J47', 'the console shows payments: the client card, the room, and the Platform page', async () => {
  if (!playwright) { ok(true, 'skipped: Playwright is not available'); return; }
  const cid = CID; ok(Boolean(cid), 'setup: the paying client exists');
  const admin = await forge({ sub: sql(`select id from users where lower(email)='${email}'`), clientId: cid, role: 'admin' });
  const browser = await playwright.chromium.launch(), ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } }); await ctx.addInitScript(t => { try { localStorage.setItem('fb.admin.token', t); } catch {} }, admin);
  const page = await ctx.newPage(); page.errs = []; page.on('pageerror', e => page.errs.push(e.message)); const W = 'http://work.localhost:3127';
  try {
    await page.goto(`${W}/admin`, { waitUntil: 'networkidle' }); await page.waitForSelector('.client-card', { timeout: 15000 });
    const cardText = await page.locator('.client-card', { hasText: 'pay-' }).first().innerText().catch(() => '');
    ok(/\$48/.test(cardText) && /paid/i.test(cardText), 'the client card shows $48 paid', cardText.slice(0, 200));
    await page.goto(`${W}/clients/${cid}#invoices`, { waitUntil: 'networkidle' }); await page.waitForSelector('text=Payments received', { timeout: 15000 });
    const room = await page.innerText('#roomMain'); ok(/\$48/.test(room) && /Second pack/.test(room) && /order #/i.test(room), 'the room lists the payment with its order number', room.slice(0, 220));
    await page.goto(`${W}/platform`, { waitUntil: 'networkidle' }); await page.waitForSelector('.pf-banner', { timeout: 15000 });
    ok(await page.locator('.pf-card .pf-name', { hasText: 'Shopify payments' }).count() === 1, 'the Platform page has the Shopify payments card');
    const t = await page.innerText('#pfHealth'); ok(/Payments/.test(t) && /\$48/.test(t) && /Sync payments now/.test(t), 'and the payments table with a Sync now button', t.slice(0, 80));
    await page.locator('#pfHealth').screenshot({ path: `${process.env.JOURNEY_SHOT_DIR || process.env.JOURNEY_TMP}/j47-platform-payments.png` }).catch(() => {});
    ok(page.errs.length === 0, 'no script errors', page.errs);
  } finally { await ctx.close(); await browser.close(); }
});

const bad = await journey('J103', 'the published pack as a Shopify product: preview, a draft with every variant, a re-export that deletes nothing and leaves the merchant\'s price alone', async () => {
  const mail = `shop-${stamp}@chaos.test`, r = await call('/v1/public/start', { body: { email: mail, name: 'Shop Tester', title: 'Heavy hoodie', photos: [runner] } }); ok(r.status === 201, 'setup: a customer starts a pack', r.status);
  const tok = r.json.token, cid = r.json.client.id, pid = r.json.product.id; await waitAi(call, tok, pid);
  const admin = await forge({ sub: sql(`select id from users where lower(email)='${mail}'`), clientId: cid, role: 'admin' }), adm = (path, o = {}) => call(path, { token: admin, ...o });
  const products = async () => (await (await fetch(MOCK + '/__mock/products')).json()).products;
  const X = `/v1/admin/products/${pid}/tech-pack/shopify-export`;
  ok((await adm(X)).status === 409, 'an unpublished pack cannot be exported: the store gets the published version');
  ok((await adm(`/v1/admin/products/${pid}/tech-pack/publish`, { method: 'POST', body: { override: 'journey: shopify export' } })).status === 200, 'staff publish');
  // no price yet: the preview says what blocks it, the export refuses with the same words
  let pv = await adm(X, { body: { preview: true } }); ok(pv.status === 200 && pv.json.preview && pv.json.summary.errors.some(e => /No price/.test(e)) && pv.json.summary.mode === 'create', 'the preview says what blocks it (no price) and that it would create', pv.json.summary);
  const ex1 = await adm(X, { body: {} }); ok(ex1.status === 422 && /No price/.test(ex1.json.error), 'and the export refuses with the same words, nothing is sent', [ex1.status, ex1.json.error]);
  ok((await products()).length === 0, 'the store has nothing');
  // price, weight, HS code, origin and SKUs go in the pack (as the client would)
  let d = (await adm(`/v1/admin/products/${pid}/tech-pack`)).json; const data = structuredClone(d.techPack.data), sizes = data.sizes.length, colours = Math.max(1, data.colorways.length);
  data.commercial = { retailPrice: '89', compareAtPrice: '120', weightGrams: '420', hsCode: '611020', currency: 'USD', variants: [] }; data.care.countryOfOrigin = 'Made in Vietnam'; data.style.styleName = 'Heavy hoodie'; data.style.description = 'Boxy fit.\n\nBrushed fleece inside.';
  ok((await adm(`/v1/admin/products/${pid}/tech-pack`, { method: 'PUT', body: { data } })).status === 200, 'staff put the commercial facts in the pack');
  ok((await adm(`/v1/admin/products/${pid}/tech-pack/publish`, { method: 'POST', body: { override: 'journey: v2 with price' } })).status === 200, 'and publish the next version');
  pv = await adm(X, { body: { preview: true } }); ok(pv.json.summary.errors.length === 0 && pv.json.summary.variants === sizes * colours && pv.json.summary.options.length >= 1 && pv.json.summary.version === 2, 'the preview is clean: one variant per size and colour', pv.json.summary);
  ok((await products()).length === 0, 'a preview sends nothing');
  // the export
  const ex = await adm(X, { body: {} }); ok(ex.status === 201 && ex.json.report.mode === 'create' && ex.json.report.variants.created === sizes * colours && /admin\.shopify\.com/.test(ex.json.report.adminUrl), 'the export creates the product', [ex.status, ex.json.error, ex.json.report]);
  let ps = await products(), p = ps[0]; ok(ps.length === 1 && p.status === 'DRAFT' && p.variants.length === sizes * colours && p.title === 'Heavy hoodie', 'a DRAFT product with every variant is in the store', [ps.length, p && p.status, p && p.variants.length]);
  const v0 = p.variants[0]; ok(v0.sku && v0.price === '89.00' && v0.inventoryItem.measurement.weight.value === 420 && v0.inventoryItem.harmonizedSystemCode === '611020' && v0.inventoryItem.countryCodeOfOrigin === 'VN', 'each variant carries SKU, price, weight, HS code and origin', v0);
  ok(p.metafields.some(m => m.namespace === 'techpack' && m.key === 'style_number') && p.metafields.some(m => m.key === 'pack_url') && p.descriptionHtml === '<p>Boxy fit.</p><p>Brushed fleece inside.</p>', 'the specification metafields and the description are on it');
  const row = sql(`select shopify_product_id||'|'||coalesce(shopify_status,'') from products where id='${pid}'`); ok(row.startsWith(p.id) && /DRAFT/.test(row), 'the product is linked to the Shopify product', row);
  const st = (await adm(X)).json; ok(st.last && st.last.mode === 'create' && st.last.version === 2 && st.behind === false && st.last.productId === p.id, 'the pack page can say what was exported and that it is up to date', st.last);
  // the merchant edits in Shopify; the pack changes a measurement and the weight; re-export
  await fetch(MOCK + '/__mock/product-edit', { method: 'POST', body: JSON.stringify({ id: p.id, price: '95.00', title: 'Heavy hoodie (Autumn)', addVariant: 'MERCHANT-ONLY' }) });
  d = (await adm(`/v1/admin/products/${pid}/tech-pack`)).json; const d2 = structuredClone(d.techPack.data); d2.commercial.weightGrams = '450'; d2.care.fiber = '100% organic cotton';
  ok((await adm(`/v1/admin/products/${pid}/tech-pack`, { method: 'PUT', body: { data: d2 } })).status === 200, 'staff change the weight and the fibre in the pack');
  ok((await adm(`/v1/admin/products/${pid}/tech-pack/publish`, { method: 'POST', body: { override: 'journey: v3' } })).status === 200, 'and publish v3');
  ok((await adm(X)).json.behind === true, 'the pack page now says the store is behind the pack');
  const re = await adm(X, { body: {} }); ok(re.status === 200 && re.json.report.mode === 'update' && re.json.report.variants.updated === sizes * colours && re.json.report.variants.created === 0 && re.json.report.variants.notInPack.join() === 'MERCHANT-ONLY', 'the re-export updates every variant, creates none, and reports the one it does not know', [re.status, re.json.error, re.json.report]);
  ps = await products(); p = ps[0]; ok(ps.length === 1 && p.title === 'Heavy hoodie (Autumn)' && p.variants.length === sizes * colours + 1, 'it did not make a second product, did not retitle it and did not delete the merchant\'s variant', [ps.length, p.title, p.variants.length]);
  ok(p.variants.filter(v => v.sku !== 'MERCHANT-ONLY').every(v => v.price === '95.00' && v.inventoryItem.measurement.weight.value === 450), 'the merchant\'s price stands and the new weight is on every variant', p.variants.map(v => [v.price, v.inventoryItem.measurement && v.inventoryItem.measurement.weight && v.inventoryItem.measurement.weight.value]));
  ok(JSON.parse(p.metafields.find(m => m.key === 'pack_version').value) === 3 && p.metafields.find(m => m.key === 'fibre').value === '100% organic cotton', 'the specification metafields are current (v3, the new fibre)');
  ok(Number(sql(`select count(*) from shopify_exports where product_id='${pid}'`)) === 2 && Number(sql(`select count(*) from activities where product_id='${pid}' and summary like '%on Shopify%'`)) === 2, 'both exports are on record, and in the activity log');
  ok((await adm(X)).json.behind === false, 'and the store is no longer behind');
  // the same thing from the work console: the menu item, the preview, the update, the link
  if (playwright) {
    const bw = await playwright.chromium.launch();
    try {
      const ctx = await bw.newContext({ viewport: { width: 1280, height: 900 } }); await ctx.addInitScript(t => { try { localStorage.setItem('fb.admin.token', t); } catch {} }, admin);
      const pg = await ctx.newPage(); pg.errs = []; pg.on('pageerror', e => pg.errs.push(e.message));
      await pg.goto(`http://work.localhost:3127/tech-packs/${pid}`, { waitUntil: 'domcontentloaded' }); await pg.waitForSelector('#acts details.more summary', { timeout: 20000 }); await pg.keyboard.press('Escape');
      await pg.click('#acts details.more summary'); await pg.click('[data-act="shopify"]'); await pg.waitForSelector('dialog.shopify [data-sx="go"]', { timeout: 10000 });
      const txt = await pg.innerText('dialog.shopify'); ok(/up to date/i.test(txt) && /never removes a variant/i.test(txt) && /Update on Shopify/.test(txt) && /Open the product in Shopify/.test(txt), 'the dialog says what was sent last and what an update will and will not do', txt.slice(0, 260));
      await pg.screenshot({ path: `${process.env.JOURNEY_SHOT_DIR || process.env.JOURNEY_TMP}/j103-dialog.png` }).catch(() => {});
      await pg.click('dialog.shopify [data-sx="go"]'); await pg.waitForFunction(() => /Product updated/.test(document.querySelector('dialog.shopify')?.innerText || ''), null, { timeout: 15000 });
      ok(/left alone/.test(await pg.innerText('dialog.shopify')) && /MERCHANT-ONLY/.test(await pg.innerText('dialog.shopify')) && await pg.locator('dialog.shopify a[href*="admin.shopify.com"]').count() === 1 && pg.errs.length === 0, 'pressing it updates the product and reports the merchant\'s own variant it left alone', pg.errs);
      await ctx.close();
    } finally { await bw.close(); }
  }
  // the store is down: said plainly, nothing recorded
  await mock('/__mock/fail', { on: true }); const down = await adm(X, { body: {} }); await mock('/__mock/fail', { on: false });
  ok(down.status >= 400 && down.status < 600 && Number(sql(`select count(*) from shopify_exports where product_id='${pid}'`)) === 3, 'with the store down it fails with a message and records no export', [down.status, down.json.error]);
  ok((await call(X, { token: tok })).status === 403 && (await call(X, { token: tok, body: {} })).status === 403, 'the client cannot run it');
});

await journey('J104', 'a customer connects their own Shopify store and sends a published pack to it: a forged callback gets nothing, our cost never leaves, a revoked store asks to reconnect', async () => {
  const APP = 'journey-app-secret', { createHmac } = await import('node:crypto');
  const mock2 = async (path, body) => (await fetch(MOCK + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) })).json();
  const storeProducts = async token => (await (await fetch(`${MOCK}/__mock/products?token=${encodeURIComponent(token)}`)).json()).products;
  const mainCount = async () => (await (await fetch(MOCK + '/__mock/products')).json()).products.length;
  const mail = `merch-${stamp}@chaos.test`, r = await call('/v1/public/start', { body: { email: mail, name: 'Merchant Tester', title: 'Merchant hoodie', photos: [runner] } }); ok(r.status === 201, 'setup: a customer starts a pack', r.status);
  const tok = r.json.token, cid = r.json.client.id, pid = r.json.product.id; await waitAi(call, tok, pid);
  const other = await call('/v1/public/start', { body: { email: `merch2-${stamp}@chaos.test`, name: 'Someone Else', title: 'Another hoodie', photos: [runner] } }); const tok2 = other.json.token;
  const admin = await forge({ sub: sql(`select id from users where lower(email)='${mail}'`), clientId: cid, role: 'admin' }), adm = (path, o = {}) => call(path, { token: admin, ...o });
  // a published pack with commercial facts, and a price tier whose internal cost must never reach the customer's store
  ok((await adm(`/v1/admin/products/${pid}/tech-pack/publish`, { method: 'POST', body: { override: 'journey: merchant' } })).status === 200, 'staff publish');
  const d = (await adm(`/v1/admin/products/${pid}/tech-pack`)).json, data = structuredClone(d.techPack.data), n = data.sizes.length * Math.max(1, data.colorways.length);
  data.commercial = { retailPrice: '89', compareAtPrice: '120', weightGrams: '420', hsCode: '611020', currency: 'USD', variants: [] }; data.care.countryOfOrigin = 'Made in Vietnam'; data.style.styleName = 'Merchant hoodie';
  ok((await adm(`/v1/admin/products/${pid}/tech-pack`, { method: 'PUT', body: { data } })).status === 200 && (await adm(`/v1/admin/products/${pid}/tech-pack/publish`, { method: 'POST', body: { override: 'journey: merchant v2' } })).status === 200, 'with price, weight, HS code and origin, v2 is published');
  sql(`insert into price_tiers(product_id,min_quantity,unit_cost_cents,wholesale_cents,srp_cents) values('${pid}',100,1111,2150,8900)`);

  // the hub: what can be connected, and what a bad address does
  let st = await call('/v1/shopify/stores', { token: tok }); ok(st.status === 200 && st.json.ready === true && st.json.stores.length === 0, 'the hub says stores can be connected and none are', st.json);
  ok((await call('/v1/shopify/stores')).status === 401, 'and asks for a sign-in');
  for (const bad of ['', 'evil.com', 'shop.myshopify.com.evil.com', 'https://evil.com/a.myshopify.com']) ok((await call('/v1/shopify/connect', { token: tok, body: { shop: bad } })).status === 422, `a bad address is refused: ${bad || '(empty)'}`);
  const go = async (shop, t = tok) => { const c = await call('/v1/shopify/connect', { token: t, body: { shop } }); const u = c.json.url ? new URL(c.json.url) : null; return { c, u, state: u && u.searchParams.get('state') }; };
  const sign = q => ({ ...q, hmac: createHmac('sha256', APP).update(Object.keys(q).sort().map(k => `${k}=${q[k]}`).join('&')).digest('hex') });
  const back = async q => { const res = await fetch(`${BASE}/v1/shopify/callback?${new URLSearchParams(q)}`, { redirect: 'manual' }); return { status: res.status, loc: res.headers.get('location') || '' }; };
  const now = () => String(Math.floor(Date.now() / 1000)), stores = () => Number(sql(`select count(*) from client_shopify_stores where client_id='${cid}' and status<>'removed'`));
  const a = await go('Merchant-One.myshopify.com'); ok(a.c.status === 200 && a.u.host === 'merchant-one.myshopify.com' && a.u.pathname === '/admin/oauth/authorize' && a.u.searchParams.get('client_id') === 'journey-app' && /write_products/.test(a.u.searchParams.get('scope')) && a.state.length >= 30, 'connecting sends the merchant to their own shop\'s authorize page with our app, scopes and a random state', a.c.json);
  const why = l => (l.match(/why=([a-z-]+)/) || [])[1];
  // forged and broken callbacks connect nothing
  let x = await back({ code: 'goodcode1', shop: 'merchant-one.myshopify.com', state: a.state, timestamp: now(), hmac: 'f'.repeat(64) }); ok(why(x.loc) === 'bad-signature' && stores() === 0, 'a callback with a wrong signature is refused', x);
  x = await back({ code: 'goodcode1', shop: 'merchant-one.myshopify.com', state: a.state, timestamp: now() }); ok(why(x.loc) === 'bad-signature' && stores() === 0, 'a callback with no signature is refused');
  x = await back({ ...sign({ code: 'goodcode1', shop: 'merchant-one.myshopify.com', state: a.state, timestamp: now() }), shop: 'merchant-two.myshopify.com' }); ok(why(x.loc) === 'bad-signature' && stores() === 0, 'changing the shop after signing is refused');
  x = await back(sign({ code: 'goodcode1', shop: 'merchant-two.myshopify.com', state: a.state, timestamp: now() })); ok(why(x.loc) === 'state' && stores() === 0, 'a validly signed callback for a different shop than the one that started it is refused', x);
  x = await back(sign({ code: 'goodcode1', shop: 'merchant-one.myshopify.com', state: 'made-up-state', timestamp: now() })); ok(why(x.loc) === 'state' && stores() === 0, 'a state we never issued is refused');
  x = await back(sign({ code: 'goodcode1', shop: 'evil.com', state: a.state, timestamp: now() })); ok(why(x.loc) === 'bad-shop' && stores() === 0, 'a non-Shopify host is refused');
  x = await back(sign({ code: 'goodcode1', shop: 'merchant-one.myshopify.com', state: a.state, timestamp: String(Math.floor(Date.now() / 1000) - 7200) })); ok(why(x.loc) === 'expired' && stores() === 0, 'a stale timestamp is refused');
  const old = await go('merchant-old.myshopify.com'); sql(`update shopify_oauth_states set expires_at=now()-interval '1 minute' where state='${old.state}'`);
  x = await back(sign({ code: 'goodcode1', shop: 'merchant-old.myshopify.com', state: old.state, timestamp: now() })); ok(why(x.loc) === 'state' && stores() === 0, 'an expired state is refused');
  const bc = await go('merchant-bad.myshopify.com'); x = await back(sign({ code: 'badcode', shop: 'merchant-bad.myshopify.com', state: bc.state, timestamp: now() })); ok(why(x.loc) === 'code' && stores() === 0, 'a code Shopify does not accept connects nothing');
  const ns = await go('merchant-ns.myshopify.com'); x = await back(sign({ code: 'noscope1', shop: 'merchant-ns.myshopify.com', state: ns.state, timestamp: now() })); ok(why(x.loc) === 'scopes' && stores() === 0, 'an install without permission to write products connects nothing');
  ok(x.loc.startsWith('http://127.0.0.1:3127/'), 'and every refusal lands back on the hub, not on a blank page', x.loc);
  // the real one
  x = await back(sign({ code: 'goodcode1', shop: 'merchant-one.myshopify.com', state: a.state, timestamp: now(), host: 'YWRtaW4=' })); ok(/shopify=connected/.test(x.loc) && stores() === 1, 'the real callback connects the store', x);
  x = await back(sign({ code: 'goodcode1', shop: 'merchant-one.myshopify.com', state: a.state, timestamp: now() })); ok(why(x.loc) === 'state' && stores() === 1, 'the same callback cannot be replayed');
  const sealed = sql(`select token_sealed from client_shopify_stores where client_id='${cid}'`); ok(/^v1\./.test(sealed) && !sealed.includes('mock-merchant') && !sealed.includes('goodcode1'), 'the token is sealed in the database', sealed.slice(0, 20));
  const hooks = (await (await fetch(MOCK + '/__mock/webhooks')).json()).hooks; ok(hooks['mock-merchant-goodcode1'] === 'http://127.0.0.1:3127/shopify/webhooks', 'the uninstall webhook was registered with the store', hooks);
  st = await call('/v1/shopify/stores', { token: tok }); const store = st.json.stores[0]; ok(st.json.stores.length === 1 && store.shop === 'merchant-one.myshopify.com' && store.name === 'Mock Merchant Store' && store.status === 'connected' && !/token|secret|mock-merchant/i.test(st.text), 'the hub lists it with its name and never any token', st.json);
  // nobody else can see it, use it or remove it
  ok((await call('/v1/shopify/stores', { token: tok2 })).json.stores.length === 0, 'another customer sees no stores');
  const X = `/v1/products/${pid}/tech-pack/shopify-export`;
  ok((await call(`${X}?storeId=${store.id}`, { token: tok2 })).status === 404 && (await call(X, { token: tok2, body: { storeId: store.id } })).status === 404, 'another customer cannot export this pack, or through this store');
  ok((await call(`/v1/shopify/stores/${store.id}`, { token: tok2, method: 'DELETE' })).status === 404 && stores() === 1, 'or disconnect it');
  ok((await call(X, { token: tok })).status === 200 && (await call(`/v1/products/${pid}/tech-pack/shopify-export`)).status === 401, 'the owner can ask, a stranger with no sign-in cannot');
  // the export, to their own store
  const before = await mainCount(); let gx = await call(X, { token: tok }); ok(gx.json.store?.shop === 'merchant-one.myshopify.com' && gx.json.summary.mode === 'create' && gx.json.summary.variants === n && gx.json.needsStore === false, 'with one store connected the pack page already knows where it will go', gx.json.summary);
  const pv = await call(X, { token: tok, body: { preview: true } }); ok(pv.status === 200 && pv.json.preview && (await storeProducts('mock-merchant-goodcode1')).length === 0, 'a preview sends nothing');
  const ex = await call(X, { token: tok, body: {} }); ok(ex.status === 201 && ex.json.report.mode === 'create' && ex.json.report.variants.created === n && /admin\.shopify\.com\/store\/merchant-one\//.test(ex.json.report.adminUrl), 'the export creates the draft on THEIR store', [ex.status, ex.json.error, ex.json.report]);
  const mine = await storeProducts('mock-merchant-goodcode1'); ok(mine.length === 1 && mine[0].status === 'DRAFT' && mine[0].variants.length === n && mine[0].title === 'Merchant hoodie', 'a DRAFT with every variant is in their store', [mine.length, mine[0] && mine[0].status]);
  ok(await mainCount() === before, 'and nothing was made on the Future Basics store');
  ok(mine[0].variants.every(v => v.inventoryItem.cost === '21.50'), 'their cost is what they pay Future Basics (the wholesale price), not our internal cost', mine[0].variants.map(v => v.inventoryItem.cost));
  ok(!JSON.stringify(mine).includes('11.11') && !JSON.stringify(mine).includes('1111'), 'our internal unit cost appears nowhere in their store');
  ok(sql(`select coalesce(shopify_product_id,'-') from products where id='${pid}'`) === '-', 'the product record is not linked to the customer\'s Shopify product (that link is Future Basics\' own store)');
  ok(sql(`select count(*) from shopify_exports where product_id='${pid}' and store_id='${store.id}'`) === '1' && sql(`select count(*) from activities where product_id='${pid}' and summary like '%merchant-one.myshopify.com%'`) === '1', 'the export is on record against that store');
  // staff exporting to Future Basics' own store is a separate history
  const adminGet = await adm(`/v1/admin/products/${pid}/tech-pack/shopify-export`); ok(adminGet.json.last === null && adminGet.json.stores.length === 1 && adminGet.json.stores[0].id === store.id, 'staff see their own store has no export yet, and the customer\'s store as an option', adminGet.json.stores);
  // the merchant changes the price in Shopify; the customer re-sends: the specification updates, the price stands
  await mock2('/__mock/product-edit', { id: mine[0].id, price: '95.00', title: 'Merchant hoodie (Autumn)' });
  const re = await call(X, { token: tok, body: {} }); ok(re.status === 200 && re.json.report.mode === 'update' && re.json.report.variants.created === 0 && re.json.report.variants.updated === n, 're-sending updates, creates nothing', [re.status, re.json.error, re.json.report]);
  const after = await storeProducts('mock-merchant-goodcode1'); ok(after.length === 1 && after[0].title === 'Merchant hoodie (Autumn)' && after[0].variants.every(v => v.price === '95.00'), 'it did not retitle the product or touch the price the merchant set', [after[0].title, after[0].variants.map(v => v.price)]);
  // staff can send the same pack to the customer's store too, and it carries on from the same product
  const sx = await adm(`/v1/admin/products/${pid}/tech-pack/shopify-export`, { body: { storeId: store.id } }); ok(sx.status === 200 && sx.json.report.mode === 'update' && sx.json.report.productId === mine[0].id, 'staff can send to the customer\'s store, and it continues the same product', [sx.status, sx.json.error]);
  // the page
  if (playwright) {
    const bw = await playwright.chromium.launch();
    try {
      const ctx = await bw.newContext({ viewport: { width: 1280, height: 900 } }); await ctx.addInitScript(t => { try { localStorage.setItem('fb.client.token', t); } catch {} }, tok);
      const pg = await ctx.newPage(); pg.errs = []; pg.on('pageerror', e => pg.errs.push(e.message));
      await pg.goto(`${BASE}/?shopify=error&why=state`, { waitUntil: 'domcontentloaded' }); await pg.waitForSelector('#shopPanel:not(.hidden)', { timeout: 20000 });
      const panel = await pg.innerText('#shopPanel'); ok(/merchant-one\.myshopify\.com/i.test(panel) && /Connected/i.test(panel) && /Disconnect/i.test(panel) && /already used or has expired/i.test(panel), 'the hub shows the store, its state, and the plain-words reason a sign-in failed', panel.slice(0, 260));
      ok(!/\?shopify=/.test(pg.url()), 'and cleans the address bar', pg.url());
      await pg.locator('#shopPanel').screenshot({ path: `${process.env.JOURNEY_SHOT_DIR || process.env.JOURNEY_TMP}/j104-hub.png` }).catch(() => {});
      await pg.goto(`${BASE}/tech-packs/${pid}`, { waitUntil: 'domcontentloaded' }); await pg.waitForSelector('#acts details.more summary', { timeout: 20000 });
      await pg.click('#acts details.more summary'); await pg.click('[data-act="shopify"]'); await pg.waitForSelector('dialog.shopify [data-sx="go"]', { timeout: 10000 });
      const txt = await pg.innerText('dialog.shopify'); ok(/Send to my Shopify store/.test(txt) && /merchant-one\.myshopify\.com/.test(txt) && /Update on Shopify/.test(txt) && /never removes a variant/.test(txt), 'the customer\'s pack menu opens the dialog for their store', txt.slice(0, 240));
      await pg.screenshot({ path: `${process.env.JOURNEY_SHOT_DIR || process.env.JOURNEY_TMP}/j104-dialog.png` }).catch(() => {});
      await pg.click('dialog.shopify [data-sx="go"]'); await pg.waitForFunction(() => /Product updated/.test(document.querySelector('dialog.shopify')?.innerText || ''), null, { timeout: 15000 });
      ok(await pg.locator('dialog.shopify a[href*="merchant-one"]').count() === 1 && pg.errs.length === 0, 'pressing it updates their product and links to it', pg.errs);
      await ctx.close();
    } finally { await bw.close(); }
  }
  // the store is revoked in Shopify (token refused): the next send says so and the hub asks to reconnect
  await mock2('/__mock/revoke', { token: 'mock-merchant-goodcode1' });
  const dead = await call(X, { token: tok, body: {} }); ok(dead.status === 409 && /Reconnect/.test(dead.json.error), 'a refused token says to reconnect', [dead.status, dead.json.error]);
  ok(sql(`select status from client_shopify_stores where id='${store.id}'`) === 'needs-reconnect' && (await call('/v1/shopify/stores', { token: tok })).json.stores[0].status === 'needs-reconnect', 'and the store is marked for reconnecting in the hub');
  ok((await call(X, { token: tok, body: {} })).status === 409, 'it stays blocked until reconnected');
  const re2 = await go('merchant-one.myshopify.com'); x = await back(sign({ code: 'goodcode1~2', shop: 'merchant-one.myshopify.com', state: re2.state, timestamp: now() }));
  ok(/shopify=connected/.test(x.loc) && stores() === 1 && sql(`select id||status from client_shopify_stores where client_id='${cid}' and status<>'removed'`) === store.id + 'connected', 'reconnecting the same store reuses its row (one store, connected again)', x);
  const again = await call(X, { token: tok, body: {} }); ok(again.status === 200 && again.json.report.mode === 'update', 'and the pack carries on updating the same product', [again.status, again.json.error]);
  // the webhook: only Shopify can say the app was removed
  const body = JSON.stringify({ id: 1 }), good = createHmac('sha256', APP).update(body).digest('base64');
  const hook = (sig, shop = 'merchant-one.myshopify.com', topic = 'app/uninstalled') => fetch(`${BASE}/shopify/webhooks`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Shopify-Hmac-Sha256': sig, 'X-Shopify-Topic': topic, 'X-Shopify-Shop-Domain': shop }, body });
  ok((await hook('bad')).status === 401 && (await hook('')).status === 401 && stores() === 1, 'a webhook with a wrong signature is refused and changes nothing');
  ok((await hook(good)).status === 200 && stores() === 0 && sql(`select coalesce(token_sealed,'-') from client_shopify_stores where id='${store.id}'`) === '-', 'a signed uninstall webhook removes the store and wipes its token');
  const gone = await call(X, { token: tok }); ok(gone.status === 200 && gone.json.needsStore === true && gone.json.stores.length === 0 && (await call(X, { token: tok, body: {} })).status === 409, 'the pack page then asks them to connect a store, and nothing is sent', gone.json.needsStore);
  ok((await hook(good, 'unknown-shop.myshopify.com', 'customers/data_request')).status === 200 && (await hook(good, 'unknown-shop.myshopify.com', 'shop/redact')).status === 200, 'the privacy topics are answered');
  // disconnect from the hub
  const b = await go('merchant-three.myshopify.com'); await back(sign({ code: 'goodcode3', shop: 'merchant-three.myshopify.com', state: b.state, timestamp: now() })); ok(stores() === 1, 'a second store connects');
  const sid = sql(`select id from client_shopify_stores where client_id='${cid}' and status<>'removed'`), del = await call(`/v1/shopify/stores/${sid}`, { token: tok, method: 'DELETE' });
  ok(del.status === 200 && stores() === 0 && sql(`select coalesce(token_sealed,'-') from client_shopify_stores where id='${sid}'`) === '-', 'disconnecting from the hub removes the store and wipes the token', del.json);
  ok((await call(`/v1/shopify/stores/${sid}`, { token: tok, method: 'DELETE' })).status === 404, 'and doing it twice is a clean 404');
});

await journey('J105', 'the tech pack header carries the brand like the rest of the hub: logo and suffix for customer, staff and factory, the way home, the breadcrumb on its own row, the tab bar under it, and nothing overflowing on a phone', async () => {
  if (!playwright) { ok(true, 'skipped: Playwright is not available'); return; }
  const mail = `hdr-${stamp}@chaos.test`, r = await call('/v1/public/start', { body: { email: mail, name: 'Header Tester', title: 'Header hoodie', photos: [runner] } }); ok(r.status === 201, 'setup: a customer starts a pack', r.status);
  const tok = r.json.token, cid = r.json.client.id, pid = r.json.product.id; await waitAi(call, tok, pid);
  const admin = await forge({ sub: sql(`select id from users where lower(email)='${mail}'`), clientId: cid, role: 'admin' }), adm = (path, o = {}) => call(path, { token: admin, ...o });
  ok((await adm(`/v1/admin/products/${pid}/tech-pack/publish`, { method: 'POST', body: { override: 'journey: header' } })).status === 200, 'staff publish');
  ok((await call(`/v1/products/${pid}/tech-pack/approve`, { method: 'POST', token: tok, body: { name: 'Pat Client' } })).status === 200, 'the client approves');
  const sh = await adm(`/v1/admin/products/${pid}/tech-pack/shares`, { method: 'POST', body: { label: 'Header Mill', email: `headermill-${stamp}@chaos.test` } }), ftok = sh.json.url ? sh.json.url.split('/tp/')[1] : ''; ok(Boolean(ftok), 'setup: a factory link', [sh.status, sh.json]);
  const shot = (n, pg) => pg.screenshot({ path: `${process.env.JOURNEY_SHOT_DIR || process.env.JOURNEY_TMP}/j105-${n}.png`, clip: { x: 0, y: 0, width: pg.viewportSize().width, height: Math.min(pg.viewportSize().height, pg.viewportSize().width < 700 ? 800 : 300) } }).catch(() => {});
  const bw = await playwright.chromium.launch();
  const probe = pg => pg.evaluate(() => {
    const q = s => document.querySelector(s), box = e => { const b = e && e.getBoundingClientRect(); return b && { top: b.top, bottom: b.bottom, left: b.left, width: b.width, height: b.height }; };
    const hd = q('header.top'), logo = q('.top .brand-logo'), loaded = Boolean(logo && logo.complete && logo.naturalWidth > 0), suf = q('.top .brand-suffix'), home = q('#homeLink'), cr = q('#crumb'), tabs = q('#tabs');
    return { header: box(hd), logo: box(logo), logoSrc: logo && logo.getAttribute('src'), loaded, suffix: suf && getComputedStyle(suf).display !== 'none' ? suf.innerText.trim() : '', href: home && home.getAttribute('href'), label: home && home.getAttribute('aria-label'),
      crumbs: box(cr), crumbText: cr ? cr.innerText.trim() : '', mstatus: Boolean(q('#crumb .mstatus') && q('#crumb .mstatus').offsetParent), headStatus: Boolean(q('.top .acts .status') && q('.top .acts .status').offsetParent), headSave: Boolean(q('.top .acts [data-act="save"]') && q('.top .acts [data-act="save"]').offsetParent),
      tabBtns: [...document.querySelectorAll('#tabs button')].map(b => { const r = b.getBoundingClientRect(), l = b.querySelector('b').getBoundingClientRect(); return { l: r.left, r: r.right, labelFits: l.width <= r.width + 0.5, on: b.classList.contains('on'), bg: getComputedStyle(b).backgroundColor }; }), tabsBottom: tabs && tabs.getBoundingClientRect().bottom, innerH: innerHeight, innerW: innerWidth, crumbPos: cr && getComputedStyle(cr).position, headerPos: hd && getComputedStyle(hd).position, tabs: box(tabs), overflow: document.documentElement.scrollWidth - innerWidth, oldBrand: Boolean(q('.top .brand')) };
  });
  try {
    const open = async (role, token, url, w, h) => { const ctx = await bw.newContext({ viewport: { width: w, height: h } }); if (token) await ctx.addInitScript(([k, t]) => { try { localStorage.setItem(k, t); } catch {} }, [role === 'admin' ? 'fb.admin.token' : 'fb.client.token', token]); await ctx.route('**/future_basics_true_vector_fixed.svg*', route => route.fulfill({ path: new URL('./fixtures/fb-logo.svg', import.meta.url).pathname, contentType: 'image/svg+xml' })); const pg = await ctx.newPage(); pg.errs = []; pg.on('pageerror', e => pg.errs.push(e.message)); await pg.goto(url, { waitUntil: 'domcontentloaded' }); await pg.waitForSelector('#tabs button', { timeout: 20000 }); await pg.keyboard.press('Escape'); await pg.waitForTimeout(400); return { ctx, pg }; };
    // customer, desktop
    let { ctx, pg } = await open('client', tok, `${BASE}/tech-packs/${pid}`, 1280, 860); let m = await probe(pg);
    ok(m.logo && m.logo.width >= 120 && m.loaded && /future_basics/.test(m.logoSrc) && !m.oldBrand, 'customer: the Future Basics logo is in the bar and draws (the same file as the hub)', [m.logo, m.logoSrc, m.loaded]);
    ok(/Client Hub/i.test(m.suffix) && m.href === '/' && /client hub/i.test(m.label), 'customer: "/ Client Hub" and the logo goes to the hub', [m.suffix, m.href]);
    ok(Math.abs(m.header.height - 72) <= 1 && m.headerPos === 'sticky', 'customer: the bar is the hub\'s 72px and stays put', [m.header.height, m.headerPos]);
    ok(m.crumbs.top >= m.tabs.bottom - 1 && m.crumbPos !== 'sticky' && m.crumbs.height > 0 && /Tech pack/i.test(m.crumbText) && /Projects/i.test(m.crumbText), 'customer: the breadcrumb sits in the page under the tab bar and scrolls away', [m.crumbs, m.tabs, m.crumbText]);
    const on = m.tabBtns.filter(b => b.on); ok(on.length === 1 && on[0].bg === 'rgb(75, 255, 154)' && m.tabBtns.every(b => b.labelFits), 'customer: the tab row is brand pills, the open tab in the brand green, every label fits', m.tabBtns.map(b => [b.on, b.bg, b.labelFits]));
    await pg.evaluate(() => scrollTo(0, 700)); await pg.waitForTimeout(250); const st = await pg.evaluate(() => ({ tabs: document.querySelector('#tabs').getBoundingClientRect().top, head: document.querySelector('header.top').getBoundingClientRect().bottom }));
    ok(Math.abs(st.tabs - st.head) <= 1.5, 'customer: scrolled down, the tab bar sits directly under the bar (no gap, no overlap)', st);
    await pg.evaluate(() => scrollTo(0, 0)); await shot('client', pg); ok(pg.errs.length === 0, 'customer: no script errors', pg.errs); await ctx.close();
    // staff, desktop
    ({ ctx, pg } = await open('admin', admin, `http://work.localhost:3127/tech-packs/${pid}`, 1280, 860)); m = await probe(pg);
    ok(m.logo && m.logo.width >= 120 && /^\/ ?Work$/i.test(m.suffix) && /\/home$/.test(m.href || '') && /work/i.test(m.label), 'staff: logo, "/ Work", and the logo goes to My day', [m.suffix, m.href, m.label]);
    ok(m.crumbs.top >= m.tabs.bottom - 1 && /Clients/i.test(m.crumbText) && /Tech pack/i.test(m.crumbText), 'staff: the long breadcrumb (Clients › room › project › product) sits in the page, not in the bar', m.crumbText);
    await pg.click('#acts details.more summary'); ok(await pg.isVisible('[data-act="airun"]'), 'staff: Run assistant is in More on a published pack too (it redrafts the working copy, not the published versions)');
    await shot('staff', pg); ok(pg.errs.length === 0, 'staff: no script errors', pg.errs); await ctx.close();
    // factory, desktop
    ({ ctx, pg } = await open('factory', '', `${BASE}/tp/${ftok}`, 1280, 860)); m = await probe(pg);
    ok(m.logo && m.logo.width >= 120 && /Tech pack/i.test(m.suffix) && !m.href && /^Future Basics$/.test(m.label), 'factory: logo and "/ Tech pack", and no link (a factory has no hub)', [m.suffix, m.href]);
    ok(/Working on/i.test(m.crumbText) && m.crumbs.top >= m.tabs.bottom - 1, 'factory: the "working on" line is in the page under the tabs', m.crumbText);
    await shot('factory', pg); ok(pg.errs.length === 0, 'factory: no script errors', pg.errs); await ctx.close();
    // phone
    for (const [role, token, url, name] of [['client', tok, `${BASE}/tech-packs/${pid}`, 'client'], ['admin', admin, `http://work.localhost:3127/tech-packs/${pid}`, 'staff'], ['factory', '', `${BASE}/tp/${ftok}`, 'factory']]) {
      ({ ctx, pg } = await open(role, token, url, 390, 800)); m = await probe(pg);
      ok(m.logo && m.logo.width >= 120 && m.logo.left >= 0 && m.suffix === '' && m.overflow <= 0, `${name} on a phone: the logo fits, the suffix steps aside, nothing scrolls sideways`, [m.logo, m.suffix, m.overflow]);
      ok(m.header.height <= 62 && m.header.bottom <= m.crumbs.top + 1 && !m.headStatus && !m.headSave && m.mstatus, `${name} on a phone: one slim bar (logo and the main buttons), the status and breadcrumb in the page row below`, [m.header.height, m.headStatus, m.headSave, m.mstatus]);
      ok(m.tabsBottom >= m.innerH - 1 && m.tabBtns.every(b => b.l >= 0 && b.r <= m.innerW + 0.5 && b.labelFits), `${name} on a phone: the tab dock is at the bottom and every tab and label fits the screen`, [m.tabsBottom, m.innerH, m.tabBtns.map(b => [Math.round(b.l), Math.round(b.r), b.labelFits])]);
      await shot(`${name}-phone`, pg); ok(pg.errs.length === 0, `${name} on a phone: no script errors`, pg.errs); await ctx.close();
    }
  } finally { await bw.close(); }
});

await journey('J106', 'a pack drawn from a description can be re-run by staff, even once published: the concept render stays the front view with its callouts and detail pictures, and a graphic in a sketch slot does not stop the render from being the front view', async () => {
  const sharp = (await import('sharp')).default;
  const png = await sharp({ create: { width: 640, height: 320, channels: 3, background: '#ffffff' } }).composite([{ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="640" height="320"><rect x="40" y="90" width="90" height="150" fill="#000"/><rect x="160" y="60" width="60" height="180" fill="#000"/></svg>`), top: 0, left: 0 }]).png().toBuffer();
  const art = `data:image/png;base64,${png.toString('base64')}`, mail = `rr-${stamp}@chaos.test`;
  const a = await call('/v1/public/start', { body: { email: mail, name: 'Rerun Tester', title: 'A hoodie and matching sweatpants', notes: 'A hoodie and matching sweatpants', photos: [art] } }); ok(a.status === 201, 'a graphic with a description starts a room', a.status);
  const cid = a.json.client.id, pid = a.json.product.id;
  const admin = await forge({ sub: sql(`select id from users where lower(email)='${mail}'`), clientId: cid, role: 'admin' }), adm = (path, o = {}) => call(path, { token: admin, ...o });
  const pack = async () => (await adm(`/v1/admin/products/${pid}/tech-pack`)).json.techPack;
  const settle = async () => { await sleep(1500); for (let i = 0; i < 160; i++) { const d = await pack(); if (d && ['done', 'failed'].includes(d.aiStatus)) { await sleep(2500); const e = await pack(); if (['done', 'failed'].includes(e.aiStatus)) break; } else await sleep(300); } for (let i = 0; i < 120; i++) { const c = (await adm(`/v1/admin/products/${pid}/tech-pack/check`)).json; if (c.loop && ['done', 'failed'].includes(c.loop.status)) break; await sleep(400); } await sleep(1500); return pack(); };
  let d = await settle(), front = d.data.sketches.find(k => k.image);
  ok(front && /concept render/i.test(front.label) && front.image !== art && front.callouts.length > 0, 'first run: the concept render is the front view and has callouts', front && [front.label, front.callouts.length]);
  ok((await adm(`/v1/admin/products/${pid}/tech-pack/publish`, { method: 'POST', body: { override: 'journey: rerun' } })).status === 200, 'staff publish');
  const r = await adm(`/v1/admin/products/${pid}/tech-pack/ai`, { method: 'POST' }); ok(r.status === 200 && r.json.aiStatus === 'pending', 'staff re-run it on the published pack', [r.status, r.json]);
  d = await settle(); front = d.data.sketches.find(k => k.image && /concept render/i.test(k.label)) || d.data.sketches.find(k => k.image);
  ok(d.aiStatus === 'done' && front && front.image !== art && front.callouts.length > 0 && front.callouts.some(c => c.photo || c.hphoto), 're-run: the render is still the front view, with callouts and detail pictures on them', front && [front.label, front.callouts.length, front.callouts.filter(c => c.photo || c.hphoto).length]);
  ok(d.data.artwork.length >= 1 && d.data.artwork.some(x => x.image === art), 'and the client\'s graphic is still their artwork');
  // Adam's pack: the render was made earlier and sits with the colour renderings, the front view is still "to follow", and the upload is filed without a source
  const oldRender = (await sharp({ create: { width: 800, height: 800, channels: 3, background: '#9aa3ad' } }).jpeg().toBuffer()).toString('base64');
  const data = structuredClone(d.data); data.sketches = [{ id: 'view-legacy', view: 'front', label: 'Front view — concept render to follow', image: '', garmentWidthIn: null, callouts: [] }];
  data.renderings = [{ id: 'concept-old', name: 'Concept render', note: 'Made from your graphic and your description. A first idea, not a final design.', image: `data:image/jpeg;base64,${oldRender}`, parts: [] }]; data.artwork = data.artwork.map(x => ({ ...x, source: '' }));
  ok((await adm(`/v1/admin/products/${pid}/tech-pack`, { method: 'PUT', body: { data } })).status === 200, 'setup: a pack with the render among the colour renderings, a blank front view and an upload with no source');
  ok((await adm(`/v1/admin/products/${pid}/tech-pack/ai`, { method: 'POST' })).status === 200, 'staff run the assistant again');
  d = await settle(); front = d.data.sketches.find(k => k.image);
  ok(front && /^data:image\/jpeg/.test(front.image) && !/to follow/i.test(front.label), 'the front view now has the render (the Callouts page is no longer empty)', front && front.label);
  ok(front && front.callouts.length > 0 && front.callouts.some(c => c.photo || c.hphoto), 'with the callouts pinned on it and detail pictures on them, from the one run', front && [front.callouts.length, front.callouts.filter(c => c.photo || c.hphoto).length]);
});

await journey('J107', 'pictures live outside the pack JSON: a pack and its published snapshot are small, read back byte for byte, the same picture is stored once, and packs stored the old way are moved without changing a thing', async () => {
  const sharp = (await import('sharp')).default, { req } = await import('./lib.mjs'), pg = req('pg'), { migratePackPictures } = await import('../../src/db.js');
  const mail = `blob-${stamp}@chaos.test`, r = await call('/v1/public/start', { body: { email: mail, name: 'Blob Tester', title: 'Blob hoodie', photos: [runner] } }); ok(r.status === 201, 'setup: a pack', r.status);
  const cid = r.json.client.id, pid = r.json.product.id; await waitAi(call, r.json.token, pid);
  const admin = await forge({ sub: sql(`select id from users where lower(email)='${mail}'`), clientId: cid, role: 'admin' }), adm = (path, o = {}) => call(path, { token: admin, ...o });
  const pack = async () => (await adm(`/v1/admin/products/${pid}/tech-pack`)).json.techPack;
  // a pack with plenty of pictures: eight callout photos, two of them the same picture
  const noise = async n => `data:image/jpeg;base64,${(await sharp({ create: { width: 360, height: 360, channels: 3, noise: { type: 'gaussian', mean: 128, sigma: 40 } } }).jpeg({ quality: 85 }).toBuffer()).toString('base64')}`;
  const pics = []; for (let i = 0; i < 6; i++) pics.push(await noise(i));
  let d = await pack(), data = structuredClone(d.data); const sk = data.sketches[0];
  while (sk.callouts.length < 8) sk.callouts.push({ n: sk.callouts.length + 1, label: 'Detail ' + sk.callouts.length, spec: 'x', note: '', photo: '', x: 0.3, y: 0.3 });
  sk.callouts.forEach((c, i) => { c.photo = pics[i % 6]; }); // 8 callouts, 6 distinct pictures
  ok((await adm(`/v1/admin/products/${pid}/tech-pack`, { method: 'PUT', body: { data } })).status === 200, 'staff save a pack with eight callout photos (six different pictures)');
  const rawRow = async () => { const c = new pg.Client({ connectionString: process.env.DATABASE_URL }); await c.connect(); try { return (await c.query(`select data, published_data, pg_column_size(data) dsize, pg_column_size(published_data) psize, updated_at from tech_packs where product_id=$1`, [pid])).rows[0]; } finally { await c.end(); } };
  let raw = await rawRow(); const text = JSON.stringify(raw.data);
  ok(!text.includes('data:image/') && (text.match(/fbblob:[0-9a-f]{64}/g) || []).length >= 8, 'in the database the pack holds references, not pictures', [text.length, (text.match(/fbblob:/g) || []).length]);
  d = await pack(); ok(d.data.sketches[0].callouts.every((c, i) => c.photo === pics[i % 6]), 'and every callout photo reads back as exactly the picture that went in');
  ok((await adm(`/v1/admin/products/${pid}/tech-pack/publish`, { method: 'POST', body: { override: 'journey: pictures' } })).status === 200, 'staff publish');
  raw = await rawRow(); ok(raw.published_data && !JSON.stringify(raw.published_data).includes('data:image/') && Number(raw.psize) < 20000, 'the published snapshot is references too, and small', [raw.psize, raw.dsize]);
  const blobCount = Number(sql(`select count(*) from pack_blobs b where exists(select 1 from tech_packs tp where tp.product_id='${pid}' and tp.data::text like '%'||b.hash||'%')`));
  ok(blobCount <= 6 + 4, 'the same picture is stored once however many callouts, snapshots and versions hold it', blobCount);
  const media = (await adm(`/v1/admin/products/${pid}/tech-pack/media`)).json.media, firstBytes = async () => Buffer.from(await (await fetch(BASE + media[0].url.replace(/^https?:\/\/[^/]+/, ''))).arrayBuffer());
  const before = { data: JSON.stringify((await pack()).data), pic: await firstBytes() };
  ok(before.pic.length > 1000, 'the published picture is served from the store');
  // a pack stored the old way (pictures inline in the data, the published snapshot and a version) is moved, byte for byte
  const hyd = await pack();
  const legacy = new pg.Client({ connectionString: process.env.DATABASE_URL }); await legacy.connect();
  try { await legacy.query(`update tech_packs set data=$2::jsonb, published_data=$2::jsonb where product_id=$1`, [pid, JSON.stringify(hyd.data)]); await legacy.query(`update tech_pack_versions set data=$2::jsonb where tech_pack_id=(select id from tech_packs where product_id=$1)`, [pid, JSON.stringify(hyd.data)]); } finally { await legacy.end(); }
  raw = await rawRow(); const stamp0 = String(raw.updated_at), bigBefore = Number(raw.dsize); ok(JSON.stringify(raw.data).includes('data:image/') && bigBefore > 40000, 'setup: the pack, its snapshot and a version now hold their pictures inline, as before', bigBefore);
  const m1 = await migratePackPictures({ log: { error() {} }, pauseMs: 0 }); ok(m1.moved >= 3 && m1.pictures >= 6, 'the move finds them', m1);
  raw = await rawRow(); ok(!JSON.stringify(raw.data).includes('data:image/') && !JSON.stringify(raw.published_data).includes('data:image/') && Number(raw.dsize) < bigBefore / 5, 'the pack and its snapshot are now references, a fraction of the size', [bigBefore, raw.dsize]);
  ok(sql(`select count(*) from tech_pack_versions v join tech_packs tp on tp.id=v.tech_pack_id where tp.product_id='${pid}' and v.data::text like '%data:image/%'`) === '0', 'and so is the version history');
  ok(String(raw.updated_at) === stamp0, 'the move does not count as an edit (updated_at is untouched)');
  ok(JSON.stringify((await pack()).data) === before.data && (await firstBytes()).equals(before.pic), 'the pack and the published picture read back exactly as before the move');
  const m2 = await migratePackPictures({ log: { error() {} }, pauseMs: 0 }); ok(m2.moved === 0, 'running it again moves nothing', m2);
  // saving still works and a changed picture is a new one
  const d2 = await pack(), data2 = structuredClone(d2.data); data2.sketches[0].callouts[0].photo = await noise(99);
  ok((await adm(`/v1/admin/products/${pid}/tech-pack`, { method: 'PUT', body: { data: data2 } })).status === 200 && (await pack()).data.sketches[0].callouts[0].photo === data2.sketches[0].callouts[0].photo && (await pack()).data.sketches[0].callouts[1].photo === pics[1], 'saving a changed picture stores the new one and keeps the rest');
  // a double-tap on Create still finds the draft that holds the same picture (the check compares what is stored)
  const dup = await call('/v1/public/start', { body: { email: mail, name: 'Blob Tester', title: 'Blob hoodie', photos: [runner] } }); ok([200, 201].includes(dup.status), 'a second start with the same photo and title is accepted', dup.status);
});

await journey('J131', 'pushing a build to the client\'s own Shopify store: it needs their connected store, makes DRAFT products there once, and leaves what is already there alone', async () => {
  const { sealer } = await import('../../src/shopify-merchant.js'), seal = sealer({ SHOPIFY_APP_CLIENT_SECRET: 'journey-app-secret' });
  const mail = `push-${stamp}@chaos.test`, r = await call('/v1/public/start', { body: { email: mail, name: 'Push Tester', title: 'Mug', photos: [runner] } }); ok(r.status === 201, 'setup: a client exists', r.status);
  const cid = r.json.client.id, admin = await forge({ sub: sql(`select id from users where lower(email)='${mail}'`), clientId: cid, role: 'admin' });
  const A = (path, o = {}) => call('/v1/admin' + path, { token: admin, ...o }), tokenKey = `mock-merchant-push${stamp}`, products = async () => (await (await fetch(`${MOCK}/__mock/products?token=${tokenKey}`)).json()).products;
  const build = await A('/builds', { body: { name: `Mug shop ${stamp}`, visibility: 'hidden', status: 'in-progress', hosting: 'railway' } }); ok(build.status === 201, 'setup: a build', build.status); const bid = build.json.id, push = body => A(`/builds/${bid}/push`, { body: { clientId: cid, ...body } });
  ok((await A(`/builds/${bid}/catalog`, { method: 'PUT', body: { text: 'Siphon mug | 12.50 | MUG-1 | | Glass\nTote | 20 | TOTE-1' } })).status === 200 && (await A(`/clients/${cid}/commerce`, { method: 'PUT', body: { platform: 'shopify' } })).status === 200, 'setup: two products and Shopify as the client\'s platform');
  ok((await push({})).status === 409 && /connected a Shopify store/.test((await push({})).json.error), 'with no connected store it says the client connects one from their hub');
  const addStore = (shop, status = 'connected') => sql(`insert into client_shopify_stores(client_id,shop,shop_name,token_sealed,status) values('${cid}','${shop}','${shop}','${seal.seal(tokenKey)}','${status}') returning id`).split('\n')[0];
  const dead = addStore(`dead-${stamp}.myshopify.com`, 'needs-reconnect'); const dd = await push({}); ok(dd.status === 409 && /Reconnect/.test(dd.json.error), 'a store that needs reconnecting is not pushed to');
  sql(`delete from client_shopify_stores where id='${dead}'`);
  const st1 = addStore(`push-${stamp}.myshopify.com`), st2 = addStore(`second-${stamp}.myshopify.com`);
  const amb = await push({}); ok(amb.status === 409 && /Choose which/.test(amb.json.error), 'with two stores it asks which one');
  ok((await push({ storeId: '00000000-0000-0000-0000-000000000000' })).status === 409, 'a store that is not theirs is refused');
  const pv = await push({ storeId: st1, preview: true }); ok(pv.status === 200 && pv.json.willMake.length === 2 && /drafts/.test(pv.json.publishNote) && (await products()).length === 0, 'a preview lists both products and makes nothing');
  const go = await push({ storeId: st1 }); ok(go.status === 201 && go.json.push.status === 'done' && go.json.push.summary.created === 2, 'the push makes both', go.json.push?.items);
  const ps = await products(), mug = ps.find(p => p.title === 'Siphon mug');
  ok(ps.length === 2 && mug.status === 'DRAFT' && mug.variants[0].sku === 'MUG-1' && mug.variants[0].price === '12.50' && /Glass/.test(mug.descriptionHtml), 'two DRAFT products with their code, price and description are in the client\'s store', ps.map(p => [p.title, p.status]));
  const again = await push({ storeId: st1 }); ok(again.status === 200 && again.json.nothing === true && (await products()).length === 2, 'pushing again changes nothing');
  await A(`/builds/${bid}/catalog`, { method: 'PUT', body: { text: 'Siphon mug | 99 | MUG-1\nTote | 20 | TOTE-1\nNew cap | 15 | CAP-1' } });
  const more = await push({ storeId: st1 }); ok(more.status === 201 && more.json.push.summary.created === 1 && more.json.push.summary.skipped === 2, 'a new product is added and the two already there are left alone');
  ok((await products()).find(p => p.title === 'Siphon mug').variants[0].price === '12.50', 'including the price the client already has');
  ok(/admin\.shopify\.com|push/.test(JSON.stringify((await A(`/builds/${bid}/commerce?clientId=${cid}`)).json.client.targets.shopify)) && !JSON.stringify((await A(`/builds/${bid}/commerce?clientId=${cid}`)).json).includes('mock-merchant'), 'the stores are listed and no token is in what the page is sent');
  await A(`/builds/${bid}`, { method: 'DELETE' });
});

await journey('J142', 'a product development invoice gets a Shopify payment link that prints on its PDF, and the payment lands on the invoice once the checkout is paid', async () => {
  const room = await call('/v1/public/start', { body: { email: `j142-${stamp}@chaos.test`, name: 'Link Tester', title: 'Link pack', photos: [runner] } });
  ok(room.status === 201, 'setup: a client and a product project exist', room.status);
  const cid = room.json.client.id, pid = room.json.project.id;
  const staff = async e => forge({ sub: sql(`select id from users where lower(email)='${e}'`).split('\n')[0] || sql(`insert into users(client_id,email,name,role) values('${cid}','${e}','${e.split('@')[0]}','admin') returning id`).split('\n')[0], clientId: cid, role: 'admin', email: e });
  const kyle = await staff('kyle@thefuturebasics.com'), colby = await staff('colby@thefuturebasics.com'), M = (path, o = {}) => call('/v1/money' + path, { token: kyle, ...o });
  const mk = async (extra = {}) => (await M('/invoices', { body: { company: `Link Co ${stamp}`, contactEmail: 'ap@linkco.test', lines: [{ description: 'Sample run', qty: 2, rate: 150 }], taxRatePct: 0, credits: [{ label: 'Deposit paid 3/9', amount: 100 }], ...extra } })).json.invoice;
  const proj = (await M('/projects')).json.projects.find(p => p.id === pid);
  ok(proj && proj.kind === 'product' && proj.client === room.json.client.name, 'the project list offers the project, as product development', JSON.stringify(proj));
  ok((await call('/v1/money/projects', { token: colby })).status === 403 && (await call(`/v1/money/invoices/00000000-0000-4000-8000-000000000000/pay-link`, { token: colby, body: {} })).status === 403, 'Colby cannot list projects or make payment links');

  // no kind of work chosen: no link
  let inv = await mk(); ok(inv.workKind === '' && !inv.payUrl, 'an invoice with no kind of work has no link');
  let r = await M(`/invoices/${inv.id}/pay-link`, { body: {} }); ok(r.status === 409 && /product development.*Shopify.*software development.*QuickBooks/s.test(r.json.error), 'asking for a link says what to choose first', r.json.error);

  // product development through a project: Shopify, for the amount due now
  inv = await mk({ projectId: pid }); ok(inv.workKind === 'product' && inv.projectId === pid && inv.projectName, 'choosing the project sets the kind of work (product development)', JSON.stringify([inv.workKind, inv.projectName]));
  r = await M(`/invoices/${inv.id}/pay-link`, { body: {} }); inv = r.json.invoice;
  ok(r.status === 201 && inv.payChannel === 'shopify' && /^https:\/\/mock\.myshopify\.com\/invoices\//.test(inv.payUrl) && inv.status === 'sent', 'the Shopify link is made and the invoice is marked sent', JSON.stringify([r.status, inv.payChannel, inv.payUrl, inv.status]));
  const drafts = (await (await fetch('http://127.0.0.1:3126/__mock/drafts')).json()).drafts, d = drafts.find(x => x.invoiceUrl === inv.payUrl);
  ok(d && d.amount === 200 && /Invoice /.test(d.title) && d.email === 'ap@linkco.test', 'the Shopify checkout is for the amount due ($300 less the $100 deposit = $200) and has the client\'s email', JSON.stringify(d));
  const again = await M(`/invoices/${inv.id}/pay-link`, { body: {} }); ok(again.json.made === false && again.json.invoice.payUrl === inv.payUrl, 'asking again keeps the same link');
  const pdf = await fetch(`http://127.0.0.1:3127/v1/money/invoices/${inv.id}/pdf`, { headers: { Authorization: `Bearer ${kyle}` } }), bytes = Buffer.from(await pdf.arrayBuffer()).toString('latin1');
  ok(pdf.status === 200 && bytes.includes(inv.payUrl), 'the link is on the PDF (as a link annotation)');
  const nolink = await fetch(`http://127.0.0.1:3127/v1/money/invoices/${(await mk({ projectId: pid })).id}/pdf`, { headers: { Authorization: `Bearer ${kyle}` } }); ok(!Buffer.from(await nolink.arrayBuffer()).toString('latin1').includes('mock.myshopify.com'), 'an invoice with no link prints none');

  // the checkout is paid: the sweep records it once and settles the invoice
  await mock('/__mock/draft-paid', { id: d.id }); await sleep(100);
  const list = (await M('/invoices')).json.invoices; ok(list.find(x => x.id === inv.id).state !== 'paid', 'before the sweep the invoice is still open');
  // the job runs every 30 minutes; run it by asking the server to sync now
  const sync = await M('/shopify-links/sync', { body: {} }); ok(sync.status === 200 && sync.json.added === 1, 'the check finds the paid checkout', JSON.stringify(sync.json));
  inv = (await M(`/invoices/${inv.id}`)).json; ok(inv.invoice.state === 'paid' && inv.payments.length === 1 && inv.payments[0].source === 'shopify' && inv.payments[0].amountCents === 20000, 'the invoice is paid by one Shopify payment of $200', JSON.stringify(inv.payments));
  const sync2 = await M('/shopify-links/sync', { body: {} }); ok(sync2.json.added === 0 && (await M(`/invoices/${inv.invoice.id}`)).json.payments.length === 1, 'checking again adds nothing');
  const paidPdf = await fetch(`http://127.0.0.1:3127/v1/money/invoices/${inv.invoice.id}/pdf`, { headers: { Authorization: `Bearer ${kyle}` } }); ok(!Buffer.from(await paidPdf.arrayBuffer()).toString('latin1').includes(inv.invoice.payUrl), 'a paid invoice prints no link');
  // the receipt: once Shopify has the money, a branded receipt for it, to download or email
  const rcpt = await fetch(`http://127.0.0.1:3127/v1/money/invoices/${inv.invoice.id}/receipt.pdf`, { headers: { Authorization: `Bearer ${kyle}` } }), rb = Buffer.from(await rcpt.arrayBuffer());
  ok(rcpt.status === 200 && /application\/pdf/.test(rcpt.headers.get('content-type')) && rb.subarray(0, 4).toString() === '%PDF' && /Receipt R-/.test(rcpt.headers.get('content-disposition') || '') && rb.length > 8000, 'the paid invoice has a receipt: a PDF on the letterhead', rcpt.status);
  const unpaidR = await fetch(`http://127.0.0.1:3127/v1/money/invoices/${(await mk({ projectId: pid })).id}/receipt.pdf`, { headers: { Authorization: `Bearer ${kyle}` } });
  ok(unpaidR.status === 409 && /Nothing has been paid/.test((await unpaidR.json()).error), 'an invoice with nothing paid has no receipt yet');
  const noMail = await M(`/invoices/${inv.invoice.id}/receipt`, { body: { message: 'Thanks!' } });
  ok(noMail.status === 503 && /not set up/.test(noMail.json.error) && !(await M(`/invoices/${inv.invoice.id}`)).json.invoice.receiptSentAt, 'with no email service the receipt is not sent, and it says so (nothing is marked sent)', JSON.stringify(noMail.json));

  // software development: needs QuickBooks, which this server does not have
  const sw = await mk({ workKind: 'software' }); ok(sw.workKind === 'software', 'software development can be chosen without a project');
  r = await M(`/invoices/${sw.id}/pay-link`, { body: {} }); ok(r.status === 409 && /QuickBooks/.test(r.json.error), 'without QuickBooks connected the software link says so', r.json.error);
  // editing a Shopify-linked invoice drops the link (the amount may have changed)
  const e = await mk({ projectId: pid }); await M(`/invoices/${e.id}/pay-link`, { body: {} }); const ed = await M(`/invoices/${e.id}`, { method: 'PUT', body: { company: e.company, contactEmail: e.contactEmail, projectId: pid, lines: [{ description: 'Sample run', qty: 3, rate: 150 }] } });
  ok(ed.status === 200 && ed.json.invoice.payUrl === '' && ed.json.invoice.payChannel === '', 'editing the invoice drops its Shopify link, so a stale amount is never sent', JSON.stringify(ed.json.invoice?.payUrl));
});

await journey('J155', 'Shopify Payments payouts: read into Money (sales, fees and what reached the bank), safe to read again, a missing scope or a store without Shopify Payments is said plainly, and only the people Money is open to see it', async () => {
  const room = await call('/v1/public/start', { body: { email: `j155-${stamp}@chaos.test`, name: 'Payout Tester', title: 'Payout pack', photos: [runner] } });
  const cid = room.json.client.id; sql('delete from money_payouts'); // other journeys put rows here too
  const staff = async e => forge({ sub: sql(`select id from users where lower(email)='${e}'`).split('\n')[0] || sql(`insert into users(client_id,email,name,role) values('${cid}','${e}','${e.split('@')[0]}','admin') returning id`).split('\n')[0], clientId: cid, role: 'admin', email: e });
  const kyle = await staff('kyle@thefuturebasics.com'), colby = await staff('colby@thefuturebasics.com'), M = (path, o = {}) => call('/v1/money' + path, { token: kyle, ...o });
  const day = n => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10) + 'T05:00:00Z', m = a => ({ amount: String(a), currencyCode: 'USD' });
  const node = (n, daysAgo, net, charges, status = 'PAID') => ({ id: `gid://shopify/ShopifyPaymentsPayout/${stamp}${n}`, issuedAt: day(daysAgo), status, transactionType: 'DEPOSIT', net: m(net), summary: { chargesGross: m(charges), refundsFeeGross: m(0), adjustmentsGross: m(0), advanceGross: m(0), reservedFundsGross: m(0), retriedPayoutsGross: m(0) } });
  ok((await call('/v1/money/payouts', { token: colby })).status === 403 && (await call('/v1/money/payouts/sync', { token: colby, body: {} })).status === 403 && (await call('/v1/money/payouts')).status === 401, 'only the people Money is open to can see or read payouts');
  const first = (await M('/payouts')).json; ok(first.configured === true && first.payouts.length === 0 && first.needsScope === false, 'before the first read there is nothing and nothing is wrong', first);

  // the app has not been given the payments scope yet
  await mock('/__mock/payouts', { deny: true });
  const denied = (await M('/payouts/sync', { body: {} })).json; const after = (await M('/payouts')).json;
  ok(denied.ok === false && denied.needsScope === true && /read_shopify_payments/.test(denied.error) && after.needsScope === true && /read_shopify_payments/.test(after.lastError), 'a missing access scope is said plainly, with what to add', JSON.stringify([denied, after.lastError]));

  // scope granted: two paid payouts and one still on the way
  await mock('/__mock/payouts', { deny: false, payouts: [node(1, 3, 970, 1000), node(2, 10, 485, 500), node(3, 0, 200, 206, 'SCHEDULED')] });
  const r1 = (await M('/payouts/sync', { body: {} })).json, list = (await M('/payouts')).json;
  ok(r1.ok && r1.seen === 3 && r1.added === 3 && list.needsScope === false && list.lastError === '' && list.lastSyncAt, 'payouts are read, and the earlier complaint is cleared', JSON.stringify(r1));
  ok(list.totals.d30.payouts === 2 && list.totals.d30.grossCents === 150000 && list.totals.d30.feeCents === 4500 && list.totals.d30.netCents === 145500 && list.totals.d30.feePct === 3 && list.scheduledCents === 20000, 'sales, fees, what reached the bank and what is on the way add up (scheduled ones are not counted as paid)', JSON.stringify([list.totals.d30, list.scheduledCents]));
  const row = list.payouts.find(p => p.id.endsWith(`${stamp}1`)); ok(row && row.status === 'paid' && row.feeCents === 3000 && row.netCents === 97000, 'each payout shows its sales, fee and amount paid out', JSON.stringify(row));
  const r2 = (await M('/payouts/sync', { body: {} })).json; ok(r2.ok && r2.seen === 3 && r2.added === 0 && (await M('/payouts')).json.payouts.length === 3, 'reading again adds nothing twice');
  await mock('/__mock/payouts', { payouts: [node(1, 3, 970, 1000), node(2, 10, 485, 500), node(3, 0, 200, 206, 'PAID')] });
  await M('/payouts/sync', { body: {} }); const done = (await M('/payouts')).json; ok(done.scheduledCents === 0 && done.totals.d30.payouts === 3, 'a scheduled payout that is then paid is updated in place', JSON.stringify(done.totals.d30));

  // more than one page
  await mock('/__mock/payouts', { payouts: Array.from({ length: 120 }, (_, i) => node(100 + i, 20, 97, 100)) });
  const big = (await M('/payouts/sync', { body: {} })).json; ok(big.ok && big.seen === 120 && big.added === 120, 'every page is read (120 payouts across three pages)', JSON.stringify(big));

  // a store that is not on Shopify Payments
  await mock('/__mock/payouts', { noAccount: true });
  const none = (await M('/payouts/sync', { body: {} })).json; ok(none.ok && none.noAccount === true && (await M('/payouts')).json.noAccount === true, 'a store without Shopify Payments is told so, not an error');
  await mock('/__mock/payouts', { noAccount: false, payouts: [] });
});

await journey('J331', 'An invoice paid in Shopify is marked paid on the hub by the invoice check, with no one pressing sync: an accepted quote\'s invoice and a project invoice that was never sent, not only a sample deposit; it is paid on the day the store says, said once on the room\'s activity, and a draft completed with the money still owing is not paid', async () => {
  const mail = `inv-${stamp}@chaos.test`, room = await call('/v1/public/start', { body: { email: mail, name: 'Invoice Payer', title: 'Agent beanie', photos: [runner] } }), cid = room.json.client.id;
  const admin = await forge({ sub: sql(`select id from users where lower(email)='${mail}'`), clientId: cid, role: 'admin' }), adm = (path, o = {}) => call(path, { token: admin, ...o });
  // invoices as the hub makes them (an accepted quote's is 'due' at once; a project's combined invoice is 'draft' until it is sent), each with its own draft order in the store
  const draft = async amount => (await (await fetch(`${MOCK}/admin/api/2025-10/graphql.json`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-shopify-access-token': 'journey' }, body: JSON.stringify({ query: 'mutation CreateClientDraftOrder($input: DraftOrderInput!) { draftOrderCreate(input: $input) { draftOrder { id } } }', variables: { input: { lineItems: [{ title: 'Invoice', originalUnitPriceWithCurrency: { amount, currencyCode: 'USD' } }] } } }) })).json()).data.draftOrderCreate.draftOrder;
  const mk = async (number, status, dollars, kind = 'invoice') => { const d = await draft(dollars); return { d, number, id: sql(`insert into invoices(client_id,number,amount_cents,currency,status,external_url,kind,shopify_draft_order_id) values('${cid}','${number}',${dollars * 100},'USD','${status}','${d.invoiceUrl}','${kind}','${d.id}') returning id`).split('\n')[0] }; };
  const row = id => { const [status, paidAt, order, financial, checked] = sql(`select status, coalesce(to_char(paid_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI'),''), coalesce(shopify_order_id,''), coalesce(shopify_financial_status,''), (shopify_checked_at is not null)::text from invoices where id='${id}'`).split('|'); return { status, paidAt, order, financial, checked }; };
  const said = number => Number(sql(`select count(*) from activities where client_id='${cid}' and summary like 'Invoice ${number} paid in Shopify%'`));
  const quote = await mk(`#Q${stamp}`, 'due', 6700), project = await mk(`#P${stamp}`, 'draft', 1250), owing = await mk(`#T${stamp}`, 'due', 900), voided = await mk(`#V${stamp}`, 'void', 50);
  ok((await call('/v1/admin/invoices/shopify-check', { body: {} })).status === 401 && (await call('/v1/admin/invoices/shopify-check', { token: room.json.token, body: {} })).status === 403, '0. the check is the staff\'s to run by hand (it runs by itself every five minutes)');
  // nothing paid yet: the check reads each open invoice and changes none
  const c0 = await adm('/v1/admin/invoices/shopify-check', { body: {} }), q0 = row(quote.id), v0 = row(voided.id);
  ok(c0.status === 200 && c0.json.checked >= 3 && q0.status === 'due' && q0.checked === 'true' && row(project.id).status === 'draft' && v0.checked === 'false', '1. unpaid invoices are read and left as they are; a void one is not read at all', [c0.json, q0, v0]);
  // the client pays the quote's invoice in the store's checkout
  await mock('/__mock/draft-paid', { id: quote.d.id, paidAt: '2026-12-09T18:50:00Z' }); await mock('/__mock/draft-paid', { id: voided.d.id });
  await adm('/v1/admin/invoices/shopify-check', { body: {} }); const q1 = row(quote.id);
  ok(q1.status === 'paid' && q1.financial === 'PAID' && /^gid:\/\/shopify\/Order\//.test(q1.order), '2. an accepted quote\'s invoice paid in the store is paid on the hub, with its order', q1);
  ok(q1.paidAt === '2026-12-09T18:50' && said(quote.number) === 1, '   on the day the store says it was paid, and the room\'s activity says so once', [q1.paidAt, said(quote.number)]);
  ok(row(voided.id).status === 'void' && row(project.id).status === 'draft', '   a void invoice stays void, and an unpaid one stays open');
  const inRoom = (await adm(`/v1/admin/clients/${cid}`)).json, seen = JSON.stringify(inRoom).includes(quote.number) ? (inRoom.invoices || []).find(i => i.number === quote.number) : null;
  ok(!seen || seen.status === 'paid', '   and the room\'s invoices show it paid', seen && seen.status);
  await adm('/v1/admin/invoices/shopify-check', { body: {} }); ok(said(quote.number) === 1 && row(quote.id).paidAt === '2026-12-09T18:50', '3. checking again changes nothing: it is not counted or said twice');
  // a project invoice that was never sent from the hub, paid from its link
  await mock('/__mock/draft-paid', { id: project.d.id }); await adm('/v1/admin/invoices/shopify-check', { body: {} });
  ok(row(project.id).status === 'paid' && said(project.number) === 1, '4. a project invoice still in draft on the hub is paid too, once its checkout is paid', row(project.id));
  // a draft made into an order with the money still owing (payment terms, a transfer not yet in): not paid until the store says PAID
  await mock('/__mock/draft-paid', { id: owing.d.id, financial: 'PENDING' }); await adm('/v1/admin/invoices/shopify-check', { body: {} }); const o1 = row(owing.id);
  ok(o1.status === 'due' && o1.financial === 'PENDING' && said(owing.number) === 0, '5. an order with the money still owing is not paid: the invoice stays due and shows the store\'s status', o1);
  await mock('/__mock/draft-paid', { id: owing.d.id, financial: 'PAID' }); await adm('/v1/admin/invoices/shopify-check', { body: {} });
  ok(row(owing.id).status === 'paid', '   and is paid once the store says it is', row(owing.id));
  // a sample deposit is still found the same way
  const pid = sql(`select id from products where client_id='${cid}' limit 1`).split('\n')[0], dep = await mk(`#S${stamp}`, 'due', 300, 'deposit'); if (pid) sql(`update invoices set product_id='${pid}' where id='${dep.id}'`);
  await mock('/__mock/draft-paid', { id: dep.d.id }); await adm('/v1/admin/invoices/shopify-check', { body: {} });
  ok(row(dep.id).status === 'paid', '6. a sample deposit is still found by the same check', row(dep.id));
  // the draft was changed in the store before the client paid (half now as a deposit, with tax and shipping on top): the invoice is worth
  // what its order collected, not what it was drafted at, so the room does not read "$6,700 paid" for a $3,642.47 deposit
  // (the dollar sign is matched as any one character: the query goes through a shell)
  const amt = id => Number(sql(`select amount_cents from invoices where id='${id}'`)), told = (number, like) => Number(sql(`select count(*) from activities where client_id='${cid}' and summary like 'Invoice ${number} is ${like}'`));
  const half = await mk(`#H${stamp}`, 'due', 6700); await mock('/__mock/draft-paid', { id: half.d.id, amount: 3642.47 });
  const c7 = await adm('/v1/admin/invoices/shopify-check', { body: {} });
  ok(row(half.id).status === 'paid' && amt(half.id) === 364247 && c7.json.paid >= 1, '7. an invoice whose order collected a different amount takes that amount: $6,700.00 drafted, $3,642.47 collected', [row(half.id), amt(half.id)]);
  ok(told(half.number, '_3,642.47: what its store order%drafted at _6,700.00)') === 1, '   and the room\'s activity says what it was drafted at and what the order collected');
  ok(amt(quote.id) === 670000 && amt(project.id) === 125000 && told(quote.number, '%') === 0, '   an invoice paid as it was drafted keeps its amount, and nothing is said');
  const fin = (await adm(`/v1/admin/clients/${cid}`)).json.invoices.find(i => i.id === half.id); ok(fin && Number(fin.amount_cents) === 364247 && fin.status === 'paid', '   the room shows the invoice at what was paid', fin && [fin.amount_cents, fin.status]);
  // one marked paid before the store's total was read (the manual sync, or this check before it read totals) is corrected by a later check, once
  const old = await mk(`#O${stamp}`, 'due', 500); await mock('/__mock/draft-paid', { id: old.d.id, amount: 250 }); sql(`update invoices set status='paid', paid_at=now() where id='${old.id}'`);
  for (let i = 0; i < 12 && amt(old.id) !== 25000; i++) await adm('/v1/admin/invoices/shopify-check', { body: {} });
  ok(amt(old.id) === 25000 && told(old.number, '_250.00:%') === 1, '8. an invoice already marked paid is put right by the check as well', amt(old.id));
  for (let i = 0; i < 3; i++) await adm('/v1/admin/invoices/shopify-check', { body: {} });
  ok(told(old.number, '%') === 1 && told(half.number, '%') === 1 && sql(`select (shopify_total_checked_at is not null)::text from invoices where id='${half.id}'`) === 'true', '   each is read once: checking again says and changes nothing');
});

await journey('J333', 'Through Shopify the terms are the same as on our pay page: an accepted quote\'s agreement, paid through Shopify, gets a checkout for the 50% deposit only when both have signed, and a second checkout for the balance when production is ready to ship; each payment lands on its own invoice in Money once the store says it is paid (an order with the money still owing is not paid); and with agreements from quotes switched off, a quote is paid in full through one Shopify link as before', async () => {
  const room = await call('/v1/public/start', { body: { email: `j333-${stamp}@chaos.test`, name: 'Devon Buyer', title: 'Agent beanie', photos: [runner] } }), cid = room.json.client.id, me = `j333-${stamp}@chaos.test`;
  const staff = async e => forge({ sub: sql(`select id from users where lower(email)='${e}'`).split('\n')[0] || sql(`insert into users(client_id,email,name,role) values('${cid}','${e}','${e.split('@')[0]}','admin') returning id`).split('\n')[0], clientId: cid, role: 'admin', email: e });
  const kyle = await staff('kyle@thefuturebasics.com'), K = (path, o = {}) => call('/v1/contracts' + path, { token: kyle, ...o }), sync = () => call('/v1/money/shopify-links/sync', { token: kyle, body: {} });
  const drafts = async () => (await (await fetch(`${MOCK}/__mock/drafts`)).json()).drafts;
  const set = await K('/settings', { method: 'PUT', body: { providerName: 'Future Basics', providerAddress: '10 Studio Way, Norristown PA', signerName: 'Kyle Riggle', signerTitle: 'Founder', governingLaw: 'Pennsylvania', payGateway: '', quoteContract: true, quoteAutoSign: false } });
  const gw = (await K('/settings')).json.payments?.gateways;
  ok(set.status === 200 && gw?.shopify === true && gw.stripe === false, 'setup: here Shopify is connected and our pay page is not', gw);
  sql(`update clients set onboarding = jsonb_build_object('address', jsonb_build_object('line1','12 Comet Lane','city','Brooklyn','region','NY','postal','11201','country','United States')) where id='${cid}'`);
  const pid = sql(`insert into projects(client_id,name,status,kind) values('${cid}','Beanie order ${stamp}','active','product') returning id`).split('\n')[0];
  const quote = tag => sql(`insert into order_quotes(client_id,project_id,number,title,status,lines,extras,subtotal_cents,total_cents,sent_at) values('${cid}','${pid}','Q-J333${tag}-${stamp}','Agent Beanie order ${tag}','sent','${JSON.stringify([{ title: 'Agent Beanie', quantity: 500, sizes: {}, unitCents: 1310, totalCents: 655000 }])}'::jsonb,'${JSON.stringify([{ label: 'Setup · Agent Beanie', cents: 15000 }])}'::jsonb,655000,670000,now()) returning id`).split('\n')[0];
  const accept = qid => call(`/v1/order-quotes/${qid}/decision`, { token: room.json.token, body: { decision: 'accept', name: 'Devon Buyer' } });
  // (the amount is what each invoice asks for itself: it lists the whole order and takes off the other payment)
  const inv = id => sql(`select contract_seq||':'||status||':'||pay_with||':'||pay_channel||':'||greatest(0,total_cents-coalesce((select sum((c->>'amountCents')::bigint) from jsonb_array_elements(credits) c),0)) from money_invoices where contract_id='${id}' order by contract_seq`).split('\n');
  const draftOf = (id, seq) => sql(`select shopify_draft_id||'|'||pay_url from money_invoices where contract_id='${id}' and contract_seq=${seq}`).split('|');

  // ---- the agreement, paid through Shopify ----
  const before = (await drafts()).length, qa = quote('a'), acc = await accept(qa), tok = String(acc.json?.agreement?.link || '').split('/sign/')[1];
  const k = sql(`select id||'|'||status||'|'||(content->'plan'->>'gateway')||'|'||(content->'plan'->>'balanceOn') from contracts where quote_id='${qa}'`).split('|'), id = k[0];
  ok(acc.status === 200 && acc.json.agreement?.status === 'sent' && acc.json.paymentLink == null && k[2] === 'shopify' && k[3] === 'ship', '1. accepting the quote makes its agreement, to be paid through Shopify, half on signing and half before production ships', [acc.json?.agreement, k]);
  ok((await drafts()).length === before && sql(`select count(*) from invoices where client_id='${cid}'`) === '0', '   no Shopify checkout is made yet: nothing is owed until the agreement is signed');
  const page = (await call(`/v1/public/contracts/${tok}`)).json; ok(page.payChannel === 'shopify' && page.dueOnSigningCents === 335000, '   the signing page says $3,350.00 is due on signing, in the Shopify checkout', [page.payChannel, page.dueOnSigningCents]);
  await call(`/v1/public/contracts/${tok}/sign`, { body: { name: 'Devon Buyer', title: 'Buyer', agree: true, esign: true } });
  const cs = await K(`/${id}/countersign`, { body: {} }), i1 = inv(id), d1 = draftOf(id, 1), mine = (await drafts()).find(d => d.id === d1[0]);
  ok(cs.status === 200 && i1[0] === '1:sent:shopify:shopify:335000' && i1[1] === '2:draft:shopify::335000', '2. signed by both: the deposit invoice is sent with a Shopify checkout, and the balance waits as a draft set to be paid the same way', i1);
  ok(mine && mine.amount === 3350 && mine.email === me && mine.invoiceUrl === d1[1] && (await drafts()).length === before + 1, '   the checkout is for the deposit only, $3,350.00, not the whole $6,700.00, in the signer\'s name, and it is the only one', mine);
  const now = (await call(`/v1/public/contracts/${tok}`)).json; ok(now.payNow?.amountCents === 335000 && now.payNow.channel === 'shopify' && now.payNow.invoices[0].url === d1[1], '   the signing page leads with Pay $3,350.00, to the Shopify checkout', now.payNow);

  // ---- paid in the store: it lands on the invoice in Money ----
  await mock('/__mock/draft-paid', { id: d1[0], financial: 'PENDING' }); await sync();
  ok(inv(id)[0] === '1:sent:shopify:shopify:335000' && sql(`select count(*) from money_payments p join money_invoices i on i.id=p.invoice_id where i.contract_id='${id}'`) === '0', '3. an order with the money still owing is not a payment: the invoice stays open');
  await mock('/__mock/draft-paid', { id: d1[0], financial: 'PAID' }); await sync(); await sync();
  ok(inv(id)[0] === '1:paid:shopify:shopify:335000' && sql(`select count(*)||':'||sum(p.amount_cents) from money_payments p join money_invoices i on i.id=p.invoice_id where i.contract_id='${id}'`) === '1:335000', '   paid in the store, the deposit is on its invoice in Money once, however often it is checked', inv(id));
  // (this server sends no email: what it would have sent is in its log)
  const receipts = () => readFileSync(`${S}/server-j-d.log`, 'utf8').split('\n').filter(l => /hub email not sent/.test(l) && l.includes(me) && /Receipt for invoice/.test(l));
  ok(receipts().length === 1 && /\$3,350\.00 paid in full/.test(receipts()[0]), '   the client is sent our own receipt for it, once, as a payment on our pay page is', receipts());

  // ---- the balance, before it ships ----
  const del = await K(`/${id}/delivered`, { body: {} }), d2 = draftOf(id, 2), bal = (await drafts()).find(d => d.id === d2[0]);
  ok(del.status === 200 && del.json.asked?.length === 1 && del.json.asked[0].channel === 'shopify' && inv(id)[1] === '2:sent:shopify:shopify:335000' && bal && bal.amount === 3350 && d2[0] !== d1[0], '4. recording production ready to ship makes a second Shopify checkout, for the balance of $3,350.00', [del.json.asked, bal]);
  await mock('/__mock/draft-paid', { id: d2[0] }); await sync();
  ok(inv(id).every(x => /:paid:shopify:shopify:335000$/.test(x)) && sql(`select sum(p.amount_cents) from money_payments p join money_invoices i on i.id=p.invoice_id where i.contract_id='${id}'`) === '670000', '   paid too, the two payments come to the quote\'s $6,700.00', inv(id));
  ok(receipts().length === 2, '   and a receipt for the balance', receipts().length);

  // ---- agreements from quotes switched off: the quote is paid in full through one Shopify link, as before ----
  await K('/settings', { method: 'PUT', body: { quoteContract: false } });
  const qb = quote('b'), accB = await accept(qb);
  ok(accB.status === 200 && accB.json.agreement == null && /^https:\/\/mock\.myshopify\.com\/invoices\//.test(accB.json.paymentLink || '') && sql(`select count(*) from contracts where quote_id='${qb}'`) === '0' && sql(`select status||':'||amount_cents from invoices where client_id='${cid}'`) === 'due:670000', '5. switched off in Settings, an accepted quote gets one Shopify link for the whole amount and no agreement, as before', accB.json);
  const back = await K('/settings', { method: 'PUT', body: { quoteContract: true } }); ok(back.json.settings?.quoteContract === true, '   and switched back on');
});

await journey('J336', 'Shopify prices: staff connect the store the hub hosts for a room, and send each product\'s wholesale price from the hub to the same product in that store, matched by title the first time and remembered after, on every variant, at the tier they choose', async () => {
  const { createHmac } = await import('node:crypto'), APP = 'journey-app-secret', SHOP = `j336-${stamp}.myshopify.com`.toLowerCase(), CODE = `goodj336${stamp}`.replace(/[^a-z0-9]/gi, ''), TOKEN = `mock-merchant-${CODE}`;
  const r = await call('/v1/public/start', { body: { email: `j336-${stamp}@chaos.test`, name: 'Ola Ouster', title: 'Seed tee', photos: [runner] } }), cid = r.json.client.id, ctok = r.json.token;
  const admin = await forge({ sub: sql(`select id from users where lower(email)='j336-${stamp}@chaos.test'`), clientId: cid, role: 'admin' }), A = (path, o = {}) => call(path, { token: admin, ...o });
  const pid = sql(`insert into projects(client_id,name,status,kind) values('${cid}','Merch Drop ${stamp}','active','product') returning id`).split('\n')[0];
  const make = (title, tiers) => { const id = sql(`insert into products(client_id,project_id,title,status,current_stage) values('${cid}','${pid}','${title.replace(/'/g, "''")}','brief','brief') returning id`).split('\n')[0];
    for (const [q, c] of tiers) sql(`insert into price_tiers(product_id,min_quantity,unit_cost_cents,wholesale_cents,srp_cents) values('${id}',${q},${Math.round(c * 0.5)},${c},${c * 2})`); return id; };
  const tee = make('T-Shirt “Infrared”', [[100, 2150], [250, 1800]]), cap = make('Cap — Tan', [[100, 1200]]), mug = make('Mug', []), book = make('Notebook', [[50, 900]]);
  const SP = (q = '') => A(`/v1/admin/clients/${cid}/store-prices?projectId=${pid}${q}`), send = body => A(`/v1/admin/clients/${cid}/store-prices`, { body });
  ok((await call(`/v1/admin/clients/${cid}/store-prices`)).status === 401 && (await call(`/v1/admin/clients/${cid}/store-prices`, { token: ctok })).status === 403 && (await call(`/v1/admin/clients/${cid}/store-prices`, { token: ctok, body: { items: [] } })).status === 403, '1. Shopify prices are for staff: signed out 401, the client 403');
  const none = await SP(); ok(none.status === 200 && none.json.needsStore === true && none.json.store === null, '2. with no store connected, it says to connect one', none.json);
  // staff connect the store for the room: Shopify's own install, and back to the room in the console
  const go = await A(`/v1/admin/clients/${cid}/shopify/connect`, { body: { shop: SHOP } }), u = go.json.url ? new URL(go.json.url) : null, state = u && u.searchParams.get('state');
  ok(go.status === 200 && u.host === SHOP && /write_products/.test(u.searchParams.get('scope')) && state, '3. staff start the install on the store\'s own authorize page', go.json);
  ok((await call(`/v1/admin/clients/${cid}/shopify/connect`, { token: ctok, body: { shop: SHOP } })).status === 403 && (await A(`/v1/admin/clients/${cid}/shopify/connect`, { body: { shop: 'evil.com' } })).status === 422, '   the client cannot start it from the staff route, and a bad address is refused');
  const q = { code: CODE, shop: SHOP, state, timestamp: String(Math.floor(Date.now() / 1000)) }, hmac = createHmac('sha256', APP).update(Object.keys(q).sort().map(k => `${k}=${q[k]}`).join('&')).digest('hex');
  const back = await fetch(`${BASE}/v1/shopify/callback?${new URLSearchParams({ ...q, hmac })}`, { redirect: 'manual' }), loc = back.headers.get('location') || '';
  ok(back.status === 302 && loc.includes(`/clients/${cid}?shopify=connected`) && sql(`select status from client_shopify_stores where client_id='${cid}' and shop='${SHOP}'`) === 'connected', '   Shopify\'s signed callback connects it to the room and brings staff back to the room in the console', loc);
  // what is already in the store, made in its own admin
  const seeded = (await (await fetch(`${MOCK}/__mock/merchant-seed`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: TOKEN, products: [
    { title: 'T-Shirt "Infrared"', prices: ['24.00', '24.00', '24.00'] }, { title: 'Cap - Tan', prices: ['24.00'] }, { title: 'Notebook', prices: ['24.00'] }, { title: 'Notebook', prices: ['24.00'] }, { title: 'Desk mug', prices: ['24.00'] }] }) })).json()).ids;
  const [sTee, sCap, sBook1, sBook2] = seeded, storeNow = async () => Object.fromEntries((await (await fetch(`${MOCK}/__mock/products?token=${TOKEN}`)).json()).products.map(p => [p.id, p.variants.map(v => v.price).join(',')]));
  const view = await SP(), by = Object.fromEntries((view.json.products || []).map(p => [p.productId, p]));
  ok(view.status === 200 && view.json.store?.shop === SHOP && view.json.storeProducts.length === 5, '4. the room\'s products are shown beside the store\'s five', view.json.store);
  ok(by[tee].store?.id === sTee && by[tee].matchedBy === 'title' && by[tee].wholesaleCents === 2150 && by[tee].tierQuantity === 100 && by[tee].store.price.minCents === 2400 && by[tee].upToDate === false && by[tee].tiers.length === 2,
    '   the tee is matched by its title (quotes and case aside), at its first tier\'s $21.50 against $24.00 in the store', by[tee]);
  ok(by[cap].store?.id === sCap && by[mug].wholesaleCents === null && by[mug].store === null && by[book].store === null && by[book].matchedBy === null, '   the cap matches; a product with no wholesale price, and one whose title two store products share, are not guessed', [by[mug], by[book].store]);
  // send: the tee at its 250+ tier, the cap, the notebook to the second "Notebook", and the mug (no price)
  const s1 = await send({ items: [{ productId: tee, shopifyProductId: sTee, tierQuantity: 250 }, { productId: cap, shopifyProductId: sCap }, { productId: book, shopifyProductId: sBook2 }, { productId: mug, shopifyProductId: seeded[4] }] });
  const res = Object.fromEntries(s1.json.results.map(x => [x.productId, x])), st1 = await storeNow();
  ok(s1.status === 200 && s1.json.sent === 3 && res[tee].cents === 1800 && res[tee].changed === 3 && res[cap].cents === 1200 && res[book].cents === 900 && res[mug].ok === false && /wholesale price/i.test(res[mug].error), '5. three prices are sent; the product with no wholesale price is refused in words', s1.json.results);
  ok(st1[sTee] === '18.00,18.00,18.00' && st1[sCap] === '12.00' && st1[sBook2] === '9.00' && st1[sBook1] === '24.00' && st1[seeded[4]] === '24.00', '   in the store every variant of each is at its wholesale price, and nothing else changed', st1);
  const again = Object.fromEntries((await SP()).json.products.map(p => [p.productId, p]));
  ok(again[tee].matchedBy === 'link' && again[tee].tierQuantity === 250 && again[tee].upToDate && again[book].store?.id === sBook2 && again[book].matchedBy === 'link' && again[book].lastSent?.cents === 900, '6. read again: the links and the chosen tier are remembered, and they are up to date', [again[tee], again[book]]);
  // the merchant changes a price in their own admin: it shows, and sending again changes only that variant
  await fetch(`${MOCK}/__mock/product-edit`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: sCap, price: '30.00' }) });
  const drift = Object.fromEntries((await SP()).json.products.map(p => [p.productId, p]));
  const s2 = await send({ items: [{ productId: cap, shopifyProductId: sCap }, { productId: tee, shopifyProductId: sTee, tierQuantity: 250 }] }), r2 = Object.fromEntries(s2.json.results.map(x => [x.productId, x]));
  ok(drift[cap].upToDate === false && drift[cap].store.price.minCents === 3000 && r2[cap].changed === 1 && r2[tee].changed === 0 && (await storeNow())[sCap] === '12.00', '7. a price changed in the store shows as out of date, and sending again changes only what differs', [drift[cap].store.price, r2]);
  const dup = await send({ items: [{ productId: cap, shopifyProductId: sCap }, { productId: book, shopifyProductId: sCap }] }), taken = await send({ items: [{ productId: tee, shopifyProductId: sCap }] });
  ok(dup.json.results[1].ok === false && /same store product/.test(dup.json.results[1].error) && taken.json.results[0].ok === false && /already Cap/.test(taken.json.results[0].error) && (await storeNow())[sCap] === '12.00', '8. two hub products cannot go to the same store product, and one already linked to the cap stays the cap\'s', [dup.json.results, taken.json.results]);
  const swap = await send({ items: [{ productId: book, shopifyProductId: sBook1 }] }); ok(swap.json.sent === 1 && Object.fromEntries((await SP()).json.products.map(p => [p.productId, p]))[book].store.id === sBook1, '   a product can be moved to another store product, which is then its link');
  ok((await send({ items: [{ productId: tee, shopifyProductId: 'gid://shopify/Product/999999999' }] })).json.results[0].error === 'That product is no longer in the store' && (await send({ items: [] })).status === 400, '   a store product that is gone, or nothing ticked, is said plainly');
  ok(Number(sql(`select count(*) from activities where client_id='${cid}' and summary like 'Wholesale price %'`)) >= 4, '9. each price sent is in the room\'s activity');
  // shipping, duties and tariffs on a tier, passed on at cost: the store charges the landed price, and wholesale itself is left as it was
  const tid = sql(`select id from price_tiers where product_id='${tee}' and min_quantity=250`), pt = await A(`/v1/admin/products/${tee}/price-tiers/${tid}`, { method: 'PATCH', body: { dutiesCents: 291 } });
  const lt = (pt.json.tiers || []).find(x => x.id === tid), landedRow = Object.fromEntries((await SP()).json.products.map(p => [p.productId, p]))[tee];
  ok(pt.status === 200 && lt?.dutiesCents === 291 && lt.wholesaleCents === 1800 && lt.landedPriceCents === 2091 && landedRow.wholesaleCents === 2091 && landedRow.upToDate === false, '   a tier with $2.91 of shipping, duties and tariffs keeps its $18.00 wholesale, and the store price to send becomes the $20.91 landed price', [lt, landedRow && landedRow.wholesaleCents]);
  await send({ items: [{ productId: tee, shopifyProductId: sTee, tierQuantity: 250 }] });
  ok((await storeNow())[sTee] === '20.91,20.91,20.91', '   sent, every variant is at the landed price', (await storeNow())[sTee]);
  await A(`/v1/admin/products/${tee}/price-tiers/${tid}`, { method: 'PATCH', body: { dutiesCents: 0 } }); await send({ items: [{ productId: tee, shopifyProductId: sTee, tierQuantity: 250 }] });
  const added = await A(`/v1/admin/products/${tee}/price-tiers`, { body: { minQuantity: 5000, unitCostCents: 1100, wholesaleCents: 1500, dutiesCents: 420 } });
  const addedRow = (await A(`/v1/admin/products/${tee}/sheet`)).json?.tiers?.find?.(t => t.minQuantity === 5000);
  ok(added.status === 201 && added.json?.duties_cents === 420 && addedRow?.landedPriceCents === 1920, '   a tier added with $4.20 of shipping, duties and tariffs keeps it, so its landed price is $19.20', [added.status, added.json?.duties_cents, addedRow && addedRow.landedPriceCents]);
  ok((await A(`/v1/admin/products/${tee}/price-tiers`, { body: { minQuantity: 6000, unitCostCents: 1100, wholesaleCents: 1500, dutiesCents: -5 } })).status === 400, '   a negative amount is refused');
  const seen = (await call(`/v1/products/${tee}`, { token: ctok })).json?.priceTiers?.find?.(t => t.min_quantity === 5000), dash = JSON.stringify((await call('/v1/dashboard', { token: ctok })).json);
  ok(seen?.duties_cents === 420 && seen.wholesale_cents === 1500 && !('unit_cost_cents' in seen) && !/unit_cost_cents/.test(dash), '   the client sees the wholesale and the shipping, duties and tariffs, never the factory cost', seen);
  await A(`/v1/admin/products/${tee}/price-tiers/${added.json?.id}`, { method: 'DELETE' });
  // in the console, on a phone: the project's More menu opens Shopify prices
  if (!playwright) { ok(true, 'skipped: Playwright is not available'); return; }
  await fetch(`${MOCK}/__mock/product-edit`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: sTee, price: '25.00' }) });
  const browser = await playwright.chromium.launch(), ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await ctx.addInitScript(t => { try { localStorage.setItem('fb.admin.token', t); localStorage.setItem('fb.helper.on', '0'); } catch {} }, admin);
  const page = await ctx.newPage(), errs = []; page.on('pageerror', e => errs.push(e.message));
  try {
    await page.goto('http://work.localhost:3127/admin', { waitUntil: 'networkidle' }); await page.evaluate(async ([c, p]) => { await openClient(c); location.hash = 'project=' + p; }, [cid, pid]);
    await page.waitForFunction(() => [...document.querySelectorAll('button,[role=menuitem]')].some(b => /Shopify prices/.test(b.textContent)), null, { timeout: 15000 }).catch(() => {});
    await page.evaluate(([c, p]) => storePrices(c, p), [cid, pid]); await page.waitForSelector('#spModal .sp-row[data-product]', { timeout: 15000 });
    const rows = await page.$$eval('#spModal .sp-row[data-product]', rs => rs.map(r => ({ title: r.querySelector('b').textContent, text: [...r.children].filter(c => !c.querySelector('select[data-store]')).map(c => c.innerText).join(' ').replace(/\s+/g, ' '), on: r.querySelector('[data-pick]').checked, store: r.querySelector('[data-store]').value })));
    const teeRow = rows.find(x => /Infrared/.test(x.title)), mugRow = rows.find(x => x.title === 'Mug');
    ok(rows.length === 4 && teeRow.on && teeRow.store === sTee && /\$25\.00/.test(teeRow.text) && /Will change/.test(teeRow.text) && !mugRow.on && /No wholesale price/.test(mugRow.text), '10. on a phone the dialog lists the products: the tee ticked to change from $25.00, the mug without a price', rows);
    const wide = await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1); ok(wide, '   and nothing runs off the screen sideways');
    if (process.env.JOURNEY_SHOT_DIR) { await page.waitForTimeout(700); await page.screenshot({ path: `${process.env.JOURNEY_SHOT_DIR}/j336-shopify-prices.png` }); } // (after the dialog's fade-in)
    await page.click('#spGo'); await page.waitForFunction(() => /sent to/.test(document.getElementById('toast')?.textContent || ''), null, { timeout: 15000 });
    ok((await storeNow())[sTee] === '18.00,18.00,18.00' && !errs.length, '11. Send prices puts it back to $18.00 in the store, with no page errors', errs);
  } finally { await ctx.close(); await browser.close(); }
});

await journey('J339', 'Customs: a tier set to work out its shipping, duties and tariffs gets the amount from its factory cost: the product is classified by the assistant from its name, description and picture (HS code, duty rates, packed weight), and the amount follows the cost, staff\'s corrections and the shared rates; a tier set by hand is left alone; the client never sees the factory cost or the customs data', async () => {
  const r = await call('/v1/public/start', { body: { email: `j339-${stamp}@chaos.test`, name: 'Cus Toms', title: 'Seed', photos: [runner] } }), cid = r.json.client.id, ctok = r.json.token;
  const admin = await forge({ sub: sql(`select id from users where lower(email)='j339-${stamp}@chaos.test'`), clientId: cid, role: 'admin' }), A = (path, o = {}) => call(path, { token: admin, ...o });
  const pid = sql(`insert into projects(client_id,name,status,kind) values('${cid}','Drop ${stamp}','active','product') returning id`).split('\n')[0];
  const hoodie = sql(`insert into products(client_id,project_id,title,status,current_stage,description_html) values('${cid}','${pid}','Hoodie “Infrared”','brief','brief','<p>420 g/m² cotton loopback fleece pullover hoodie</p>') returning id`).split('\n')[0];
  const sheet = async () => (await A(`/v1/admin/products/${hoodie}/sheet`)).json, tierAt = async q => (await sheet()).tiers.find(t => t.minQuantity === q);
  const until = async (fn, ms = 15000) => { const end = Date.now() + ms; let v; while (Date.now() < end) { v = await fn(); if (v) return v; await sleep(300); } return v; };
  // 1. a tier set to work it out, on a product with no customs data: the product is classified by itself, then the amount filled in
  const t1 = await A(`/v1/admin/products/${hoodie}/price-tiers`, { body: { minQuantity: 50, unitCostCents: 3000, wholesaleCents: 5100, dutiesAuto: true } });
  ok(t1.status === 201 && t1.json.duties_auto === true, '1. staff add a tier set to work out its shipping, duties and tariffs', t1.json);
  const s1 = await until(async () => { const s = await sheet(); return s.customs && s.tiers[0]?.dutiesCents ? s : null; });
  ok(s1?.customs?.hsCode === '6110.20' && s1.customs.source === 'ai' && s1.customs.originCountry === 'CN' && s1.customs.packedWeightG === 750 && /Hoodie/.test(s1.customs.reason), '   the assistant classifies the hoodie from its name and description: HS 6110.20, made in China, 750 g packed', s1?.customs);
  // 30.00 × (16.5 + 7.5 + 12.5)% = 10.95 duty; 0.75 kg × $3.00 = 2.25 freight; 0.5% of 30.00 + 0.20 = 0.35 fees
  ok(s1?.tiers[0].dutiesCents === 1355 && s1.tiers[0].dutiesAuto && s1.tiers[0].landedPriceCents === 6455 && s1.tiers[0].worked?.cents === 1355, '   and the tier gets $13.55 from its $30.00 cost: duty, freight and fees, so DDP is $64.55', s1?.tiers[0]);
  // 2. the amount follows the cost
  const tid = s1.tiers[0].id, pt = await A(`/v1/admin/products/${hoodie}/price-tiers/${tid}`, { method: 'PATCH', body: { unitCostCents: 3200 } });
  ok(pt.status === 200 && (await tierAt(50)).dutiesCents === 1429, '2. a new factory cost works the amount out again ($14.29 on $32.00)', (await tierAt(50)));
  // 3. a tier set by hand is left alone
  await A(`/v1/admin/products/${hoodie}/price-tiers`, { body: { minQuantity: 100, unitCostCents: 2600, wholesaleCents: 4600, dutiesCents: 999 } });
  ok((await tierAt(100)).dutiesCents === 999 && (await tierAt(100)).dutiesAuto === false, '3. a tier given its own amount keeps it');
  // 4. staff correct the classification: the worked-out tiers follow, the hand-set one does not
  const fix = await A(`/v1/admin/products/${hoodie}/customs`, { method: 'PUT', body: { mfnPct: 10, htsCode: '6110.20.2079' } });
  ok(fix.status === 200 && fix.json.customs.source === 'staff' && fix.json.customs.hsCode === '6110.20' && fix.json.tiersChanged === 1 && (await tierAt(50)).dutiesCents === 1221 && (await tierAt(100)).dutiesCents === 999, '4. staff change the duty rate to 10%: the worked-out tier becomes $12.21, the hand-set one stays $9.99', fix.json);
  ok((await A(`/v1/admin/products/${hoodie}/customs`, { method: 'PUT', body: { hsCode: '61' } })).status === 422 && (await A(`/v1/admin/products/${hoodie}/customs`, { method: 'PUT', body: { packedWeightG: 0 } })).status === 422, '   a code too short or a weight of nothing is refused in words');
  // 5. the shared rates: every worked-out tier follows
  const was = (await A('/v1/admin/landed-rates')).json.rates;
  const rr = await A('/v1/admin/landed-rates', { method: 'PUT', body: { freightPerKgCents: 500 } });
  ok(rr.status === 200 && rr.json.rates.freightPerKgCents === 500 && (await tierAt(50)).dutiesCents === 1371 && (await tierAt(100)).dutiesCents === 999, '5. sea freight at $5.00 a kg: the worked-out tier becomes $13.71', rr.json);
  await A('/v1/admin/landed-rates', { method: 'PUT', body: was });
  ok((await A('/v1/admin/landed-rates', { method: 'PUT', body: { chinaExtraPct: -1 } })).status === 422, '   a rate below nothing is refused');
  // 6. classify again on demand: the assistant's answer replaces staff's
  const cl = await A(`/v1/admin/products/${hoodie}/customs/classify`, { method: 'POST' });
  ok(cl.status === 200 && cl.json.customs.source === 'ai' && cl.json.customs.mfnPct === 16.5 && (await tierAt(50)).dutiesCents === 1429, '6. Classify again asks the assistant once more, and the tier follows its answer', cl.json);
  // 7. the client sees the wholesale and the amount, never the factory cost or how it was worked out
  const seen = (await call(`/v1/products/${hoodie}`, { token: ctok })).json, dash = JSON.stringify((await call('/v1/dashboard', { token: ctok })).json);
  ok(seen.priceTiers?.some(t => t.duties_cents === 1429) && !JSON.stringify(seen).includes('6110.20') && !/unit_cost_cents|section301|mfnPct/.test(JSON.stringify(seen) + dash), '7. the client sees the $14.29 and nothing of the HS code, the rates or our cost', seen.priceTiers);
  ok((await call(`/v1/admin/products/${hoodie}/customs/classify`, { method: 'POST', token: ctok })).status === 403 && (await call('/v1/admin/landed-rates', { token: ctok })).status === 403, '   and cannot reach the staff routes');
});

await journey('J337', 'Minimum runs: an ordering window in the store the hub hosts counts every order against each product\'s minimum run, and when it closes staff decide each product that fell short: make it and draft an invoice to the client for the gap, or cancel it and refund everyone who ordered it', async () => {
  const { createHmac } = await import('node:crypto'), APP = 'journey-app-secret', SHOP = `j337-${stamp}.myshopify.com`.toLowerCase(), CODE = `goodj337${stamp}`.replace(/[^a-z0-9]/gi, ''), TOKEN = `mock-merchant-${CODE}`;
  const r = await call('/v1/public/start', { body: { email: `j337-${stamp}@chaos.test`, name: 'Ola Ouster', title: 'Seed tee', photos: [runner] } }), cid = r.json.client.id, ctok = r.json.token;
  const admin = await forge({ sub: sql(`select id from users where lower(email)='j337-${stamp}@chaos.test'`), clientId: cid, role: 'admin' }), A = (path, o = {}) => call(path, { token: admin, ...o });
  const owner = await ownerOf(cid), O = (path, o = {}) => call(path, { token: owner, ...o }); // a Money user: making a product drafts an invoice in Money
  const pid = sql(`insert into projects(client_id,name,status,kind) values('${cid}','Merch Drop ${stamp}','active','product') returning id`).split('\n')[0];
  const post = (p, body) => fetch(MOCK + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(x => x.json());
  ok((await call(`/v1/admin/clients/${cid}/store-runs`)).status === 401 && (await call(`/v1/admin/clients/${cid}/store-runs`, { token: ctok })).status === 403, '1. ordering windows are for staff: signed out 401, the client 403');
  ok((await A(`/v1/admin/clients/${cid}/store-runs`)).json.needsStore === true, '   with no store connected, it says to connect one');
  // the store the hub hosts for the room, connected the usual way
  const go = await A(`/v1/admin/clients/${cid}/shopify/connect`, { body: { shop: SHOP } }), state = new URL(go.json.url).searchParams.get('state');
  ok(/read_orders/.test(new URL(go.json.url).searchParams.get('scope')) && /write_orders/.test(new URL(go.json.url).searchParams.get('scope')), '2. the install asks the store for its orders too (to count them and refund a product not made)');
  const q = { code: CODE, shop: SHOP, state, timestamp: String(Math.floor(Date.now() / 1000)) }, hmac = createHmac('sha256', APP).update(Object.keys(q).sort().map(k => `${k}=${q[k]}`).join('&')).digest('hex');
  await fetch(`${BASE}/v1/shopify/callback?${new URLSearchParams({ ...q, hmac })}`, { redirect: 'manual' });
  const [tee, cap, mug, pin] = (await post('/__mock/merchant-seed', { token: TOKEN, products: [{ title: 'T-Shirt “Infrared”', prices: ['23.00', '23.00'], minimum: 3 }, { title: 'Cap — Tan', prices: ['16.00'], minimum: 5 }, { title: 'Water Bottle', prices: ['19.00'], minimum: 4 }, { title: 'Pin', prices: ['3.00'] }] })).ids;
  // a window that opened an hour ago and closes in two weeks
  const opensAt = new Date(Date.now() - 3600000).toISOString(), closesAt = new Date(Date.now() + 14 * 86400000).toISOString();
  ok((await A(`/v1/admin/clients/${cid}/store-runs`, { body: { title: 'Drop 1', opensAt: closesAt, closesAt: opensAt } })).status === 400, '3. a window that closes before it opens is refused');
  const made = await A(`/v1/admin/clients/${cid}/store-runs`, { body: { title: 'Drop 1', opensAt, closesAt, projectId: pid } }), rid = made.json.run?.id;
  ok(made.status === 201 && made.json.run.state === 'open' && made.json.run.products.length === 3 && made.json.run.products.every(p => p.units === 0), '   an open window lists the three products with a minimum run (the pin has none), nothing ordered yet', made.json.run);
  ok((await A(`/v1/admin/clients/${cid}/store-runs`, { body: { title: 'Again', opensAt, closesAt } })).status === 409, '   a second window cannot open while one is open');
  // employees order one or two things each; one order is cancelled, one is from before the window opened
  await post('/__mock/merchant-orders', { token: TOKEN, orders: [
    { lines: [{ productId: tee, quantity: 1 }, { productId: cap, quantity: 1 }, { productId: mug, quantity: 1 }] }, { lines: [{ productId: tee, quantity: 2 }, { productId: cap, quantity: 1 }] },
    { lines: [{ productId: cap, quantity: 1 }, { productId: mug, quantity: 1 }] }, { lines: [{ productId: cap, quantity: 4 }], cancelled: true },
    { lines: [{ productId: tee, quantity: 5 }], createdAt: new Date(Date.now() - 2 * 86400000).toISOString() }] });
  const now = Object.fromEntries((await A(`/v1/admin/store-runs/${rid}`)).json.run.products.map(p => [p.title, p]));
  ok(now['T-Shirt “Infrared”'].units === 3 && now['T-Shirt “Infrared”'].met && now['Cap — Tan'].units === 3 && now['Cap — Tan'].short === 2 && now['Water Bottle'].units === 2 && now['Water Bottle'].short === 2 && now['Water Bottle'].orders === 2,
    '4. the counts are live across every order in the window: cancelled orders and orders from before it opened do not count', now);
  ok((await A(`/v1/admin/store-runs/${rid}/decide`, { body: { productId: cap, decision: 'make' } })).status === 409, '   nothing is decided while ordering is open');
  const closed = await A(`/v1/admin/store-runs/${rid}/close`, { body: {} });
  ok(closed.status === 200 && closed.json.run.state === 'closed' && closed.json.run.products.filter(p => !p.met).length === 2 && (await A(`/v1/admin/store-runs/${rid}/close`, { body: {} })).status === 409, '5. closing keeps the totals: two products fell short', closed.json.run.products.map(p => [p.title, p.units, p.minimum]));
  await post('/__mock/merchant-orders', { token: TOKEN, orders: [{ lines: [{ productId: cap, quantity: 10 }] }] });
  ok((await A(`/v1/admin/store-runs/${rid}`)).json.run.products.find(p => p.productId === cap).units === 3, '   an order after it closed does not change the totals');
  ok((await A(`/v1/admin/store-runs/${rid}/decide`, { body: { productId: tee, decision: 'make' } })).status === 409, '   a product that met its minimum has nothing to decide');
  // make the cap anyway: a draft invoice in Money for the 2 short at $16
  ok((await A(`/v1/admin/store-runs/${rid}/decide`, { body: { productId: cap, decision: 'make' } })).status === 403, '6. only Money staff can draft the invoice for the gap');
  const mk = await O(`/v1/admin/store-runs/${rid}/decide`, { body: { productId: cap, decision: 'make' } }), inv = mk.json.invoice?.id ? (await O(`/v1/money/invoices/${mk.json.invoice.id}`)).json.invoice : null;
  ok(mk.status === 200 && mk.json.invoice.totalCents === 3200 && inv && inv.state === 'draft' && inv.totalCents === 3200 && inv.lines[0].qty === 2 && inv.lines[0].rateCents === 1600 && /Cap — Tan/.test(inv.lines[0].description), '   Make it drafts an invoice to the client in Money: 2 caps at $16.00', inv && { state: inv.state, total: inv.totalCents, lines: inv.lines });
  ok((await O(`/v1/admin/store-runs/${rid}/decide`, { body: { productId: cap, decision: 'cancel' } })).status === 409, '   and it cannot be decided twice');
  // cancel the bottle: both orders with it are refunded for it, and only for it; Shopify emails each customer
  const cx = await A(`/v1/admin/store-runs/${rid}/decide`, { body: { productId: mug, decision: 'cancel' } }), refunds = (await (await fetch(`${MOCK}/__mock/merchant-refunds?token=${TOKEN}`)).json()).refunds;
  ok(cx.status === 200 && cx.json.refunded.length === 2 && refunds.length === 2 && refunds.every(x => x.amount === '19.00' && x.notify && x.lines === 1 && /not made/.test(x.note)), '7. Cancel and refund refunds the bottle on both orders that had it ($19.00 each) and Shopify tells each customer', refunds);
  const final = Object.fromEntries(cx.json.run.products.map(p => [p.title, p.decision]));
  ok(final['Cap — Tan'].decision === 'make' && final['Water Bottle'].decision === 'cancel' && final['Water Bottle'].refunds.length === 2 && !final['T-Shirt “Infrared”'], '   each decision is kept on the window');
  ok(Number(sql(`select count(*) from activities where client_id='${cid}' and (summary like 'Ordering window%' or summary like 'Cap — Tan goes ahead%' or summary like 'Water Bottle cancelled%')`)) === 4, '8. the window, its close and both decisions are in the room\'s activity');
  // a refund Shopify refuses is said, and can be tried again
  const opens2 = new Date(Date.now() - 60000).toISOString(), run2 = (await A(`/v1/admin/clients/${cid}/store-runs`, { body: { title: 'Drop 2', opensAt: opens2, closesAt } })).json.run.id;
  await post('/__mock/merchant-orders', { token: TOKEN, orders: [{ lines: [{ productId: mug, quantity: 1 }], failRefund: true }, { lines: [{ productId: tee, quantity: 3 }] }, { lines: [{ productId: cap, quantity: 5 }] }] });
  await A(`/v1/admin/store-runs/${run2}/close`, { body: {} }); const f = await A(`/v1/admin/store-runs/${run2}/decide`, { body: { productId: mug, decision: 'cancel' } });
  ok(f.status === 502 && /exceeds the refundable amount/.test(f.json.error) && (await A(`/v1/admin/store-runs/${run2}`)).json.run.products.find(p => p.productId === mug).decision.error, '9. a refund Shopify refuses is said in words, and the product stays open to decide again', f.json);
  // in the console, on a phone: the project's More menu opens Ordering window
  if (!playwright) { ok(true, 'skipped: Playwright is not available'); return; }
  const browser = await playwright.chromium.launch(), ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await ctx.addInitScript(t => { try { localStorage.setItem('fb.admin.token', t); localStorage.setItem('fb.helper.on', '0'); } catch {} }, admin);
  const page = await ctx.newPage(), errs = []; page.on('pageerror', e => errs.push(e.message)); page.on('dialog', d => d.accept());
  try {
    await page.goto('http://work.localhost:3127/admin', { waitUntil: 'networkidle' }); await page.evaluate(async ([c, p]) => { await openClient(c); location.hash = 'project=' + p; }, [cid, pid]);
    await page.waitForFunction(() => [...document.querySelectorAll('button,[role=menuitem]')].some(b => /Ordering window/.test(b.textContent)), null, { timeout: 15000 }).catch(() => {});
    await page.evaluate(([c, p, r]) => storeRuns(c, p, r), [cid, pid, run2]); await page.waitForSelector('#spModal .sr-row[data-product]', { timeout: 15000 });
    const rows = await page.$$eval('#spModal .sr-row[data-product]', rs => rs.map(r => r.innerText.replace(/\s+/g, ' ')));
    ok(rows.length === 3 && rows.some(t => /Water Bottle/.test(t) && /1 of 4/.test(t) && /Cancel and refund/.test(t) && /exceeds/.test(t)) && rows.some(t => /T-Shirt/.test(t) && /Goes ahead/.test(t)), '10. on a phone the window lists each product against its minimum, with the decisions still to make', rows);
    ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), '   and nothing runs off the screen sideways');
    if (process.env.JOURNEY_SHOT_DIR) { await page.waitForTimeout(700); await page.screenshot({ path: `${process.env.JOURNEY_SHOT_DIR}/j337-ordering-window.png` }); }
    ok(!errs.length, '11. no page errors', errs);
  } finally { await ctx.close(); await browser.close(); }
});

await journey('J342', 'Sales data for line planning: a room\'s sales come in as an uploaded export or from its connected Shopify store, are kept only as totals by product, channel and month, show on the Line plans page, and stay inside their own room', async () => {
  const { createHmac } = await import('node:crypto'), APP = 'journey-app-secret', SHOP = `j342-${stamp}.myshopify.com`.toLowerCase(), CODE = `goodj342${stamp}`.replace(/[^a-z0-9]/gi, ''), TOKEN = `mock-merchant-${CODE}`;
  const r = await call('/v1/public/start', { body: { email: `j342-${stamp}@chaos.test`, name: 'Sal Sells', title: 'Seed tee', photos: [runner] } }), cid = r.json.client.id, ctok = r.json.token;
  const other = await call('/v1/public/start', { body: { email: `j342b-${stamp}@chaos.test`, name: 'Other Room', title: 'Seed cap', photos: [runner] } }), ocid = other.json.client.id, otok = other.json.token;
  const admin = await forge({ sub: sql(`select id from users where lower(email)='j342-${stamp}@chaos.test'`), clientId: cid, role: 'admin' }), A = (path, o = {}) => call(path, { token: admin, ...o }), C = (path, o = {}) => call(path, { token: ctok, ...o }), owner = await ownerOf(cid), K = (path, o = {}) => call(path, { token: owner, ...o }); // owner: staff with the Design Lab
  const post = (p, body) => fetch(MOCK + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(x => x.json());
  const held = id => Number(sql(`select count(*) from lab_sales where client_id='${id}'`));
  ok((await call('/v1/lab/sales')).status === 401 && (await C('/v1/lab/sales')).json.code === 'LAB_LOCKED', '1. sales belong to the Design Lab: signed out 401, and a room without the Lab is told it is locked');
  for (const id of [cid, ocid]) await A(`/v1/admin/clients/${id}/lab`, { method: 'PATCH', body: { action: 'free' } });
  const empty = await C('/v1/lab/sales'); ok(empty.status === 200 && empty.json.read === null && empty.json.imports.length === 0 && empty.json.channels.some(c => c.id === 'popup') && empty.json.channels.some(c => c.id === 'event') && empty.json.shopify.length === 0, '2. a room starts with no sales, and is offered every channel: online, retail, pop-ups, events, wholesale', empty.json);
  // an order export: sizes of one product, a pop-up sale at the till, a gift card, names and emails that must not be kept
  const orders = `Name,Email,Created at,Lineitem quantity,Lineitem name,Lineitem price,Source,Location\n#1,ann@buyer.test,2026-03-02 09:58:00 -0800,2,Heavy Tee - Black / M,48.00,web,\n#2,bob@buyer.test,2026-03-09 12:00:00 -0800,1,Heavy Tee - Black / L,48.00,pos,Union Square Pop-Up\n#3,cy@buyer.test,2026-04-02 12:00:00 -0800,1,Gift Card,50.00,web,\n#4,di@buyer.test,2026-04-03 12:00:00 -0800,3,Coach Jacket,150.00,web,\n`;
  const up = await C('/v1/lab/sales/upload', { body: { text: orders, name: 'orders_export.csv' } });
  ok(up.status === 201 && up.json.import.units === 6 && up.json.import.revenueCents === 59400 && up.json.parsed.skipped === 1 && up.json.read.products === 2, '3. the client uploads an order export: six units of two products, the gift card left out', up.json.import);
  ok(up.json.read.top[0].product === 'Coach Jacket' && up.json.read.top[1].product === 'Heavy Tee' && up.json.read.top[1].units === 3 && up.json.read.channels.find(c => c.id === 'popup')?.units === 1 && /thumbs|svg/.test(up.json.read.top[0].art || ''), '   sizes of one product are one product, the till sale at the pop-up counts as a pop-up, and each best seller has its line drawing', up.json.read.top.map(p => [p.product, p.units, p.channels]));
  const kept = sql(`select coalesce(string_agg(product||' '||channel||' '||coalesce(period,''), ','),'') from lab_sales where client_id='${cid}'`) + sql(`select coalesce(string_agg(label||' '||note, ','),'') from lab_sales_imports where client_id='${cid}'`);
  ok(held(cid) === 3 && !/buyer\.test|ann|bob|#1|#2/.test(kept), '   only totals are kept: no order number, name or email reaches the database', kept);
  const ev = await C('/v1/lab/sales/upload', { body: { text: 'Item;Qty;Net Sales\nHeavy Tee;12;"576,00"\nEnamel Pin;40;"320,00"\nRefund;-1;"-48,00"\n', name: 'festival-till.csv', channel: 'event' } });
  ok(ev.status === 201 && ev.json.read.channels.find(c => c.id === 'event')?.units === 52 && ev.json.read.units === 58 && ev.json.imports.length === 2, '4. a till report with no channel in it is filed under the one the person names (an event), and the return row is left out', ev.json.read.channels);
  ok((await C('/v1/lab/sales/upload', { body: { text: 'a,b\n1,2', name: 'x.csv' } })).status === 422 && /No product column/.test((await C('/v1/lab/sales/upload', { body: { text: 'a,b\n1,2', name: 'x.csv' } })).json.error) && (await C('/v1/lab/sales/upload', { body: { text: '' } })).status === 422 && held(cid) === 5, '   a file with no product column is refused with the reason, and nothing is added');
  // rooms stay apart
  const theirs = await call('/v1/lab/sales', { token: otok }); ok(theirs.status === 200 && theirs.json.read === null && theirs.json.imports.length === 0, '5. another room sees none of it', theirs.json.imports);
  ok((await call(`/v1/lab/sales?client=${cid}`, { token: otok })).json.read === null && (await call(`/v1/lab/sales/imports/${up.json.import.id}`, { token: otok, method: 'DELETE' })).status === 404 && (await call('/v1/lab/sales/upload', { token: otok, body: { text: 'Product,Qty\nSneak,1\n', name: 's.csv', client: cid } })).status === 201 && held(cid) === 5 && held(ocid) === 1, '   naming another room changes nothing for a client: its read, its remove and its upload all stay in its own room');
  const staff = await K(`/v1/lab/sales?client=${cid}`); ok(staff.status === 200 && staff.json.room?.id === cid && staff.json.read.units === 58 && (await K('/v1/lab/sales')).json.room === null, '   staff name the room they are planning for, and with none see Future Basics\' own', staff.json.room || staff.json);
  // the room's Shopify store
  ok((await C('/v1/lab/sales/shopify', { body: {} })).status === 409, '6. with no store connected, a Shopify read says so');
  const go = await A(`/v1/admin/clients/${cid}/shopify/connect`, { body: { shop: SHOP } }), state = new URL(go.json.url).searchParams.get('state'), q = { code: CODE, shop: SHOP, state, timestamp: String(Math.floor(Date.now() / 1000)) }, hmac = createHmac('sha256', APP).update(Object.keys(q).sort().map(k => `${k}=${q[k]}`).join('&')).digest('hex');
  await fetch(`${BASE}/v1/shopify/callback?${new URLSearchParams({ ...q, hmac })}`, { redirect: 'manual' });
  const [tee, cap] = (await post('/__mock/merchant-seed', { token: TOKEN, products: [{ title: 'Store Tee', prices: ['40.00'], inventory: 0 }, { title: 'Store Cap', prices: ['30.00'], inventory: 40 }, { title: 'Store Sticker', prices: ['3.00'] }] })).ids, day = n => new Date(Date.now() - n * 86400000).toISOString();
  const many = Array.from({ length: 23 }, (_, i) => ({ lines: [{ productId: tee, quantity: 1, size: i < 13 ? 'Black / M' : 'Black / L' }], createdAt: day(40 + i) }));
  await post('/__mock/merchant-orders', { token: TOKEN, orders: [...many, { lines: [{ productId: cap, quantity: 2 }], createdAt: day(20), source: 'pos', location: 'Mission flagship' }, { lines: [{ productId: cap, quantity: 5 }], createdAt: day(19), tags: ['wholesale'] }, { lines: [{ productId: tee, quantity: 9 }], createdAt: day(18), cancelled: true }, { lines: [{ productId: tee, quantity: 9 }], createdAt: day(17), test: true }, { lines: [{ productId: tee, quantity: 4 }], createdAt: day(500) }, { lines: [{ productId: cap, quantity: 3, returned: 3 }], createdAt: day(16) }] });
  const offer = await C('/v1/lab/sales'); ok(offer.json.shopify.length === 1 && offer.json.shopify[0].shop === SHOP, '   once the store is connected, the room is offered a read of it', offer.json.shopify);
  const read = await C('/v1/lab/sales/shopify', { body: { months: 12 } }), sh = read.json.import;
  ok(read.status === 201 && sh.source === 'shopify' && sh.label === SHOP && sh.units === 30 && sh.revenueCents === 113000 && /26 orders read/.test(sh.note) && /stock on hand for 2 products/.test(sh.note) && /3 returned/.test(sh.note) && /2 cancelled or test/.test(sh.note), '7. the store\'s last year is read a page at a time: 30 units from 26 orders, with what is on hand and what came back, the cancelled and the test order left out, the order from two summers ago outside the period', sh);
  const chan = Object.fromEntries(read.json.read.channels.map(c => [c.id, c.units])); ok(chan.retail === 2 && chan.wholesale === 5 && chan.d2c === 28 && chan.popup === 1 && chan.event === 52, '   each order is filed by where it was sold: the till, a wholesale tag, the online store', chan);
  const rr = read.json.read, topsCurve = rr.sizeCurves.find(c => c.id === 'tops');
  ok(topsCurve && topsCurve.sizes.map(z => `${z.size} ${z.units}`).join(',') === 'M 15,L 11' && !rr.sizeCurves.some(c => c.id === 'headwear'), '   the sizes that sell: tees by M and L, from the store\'s variants and the order export together', rr.sizeCurves);
  ok(rr.stock?.soldOut.map(p => p.product).join() === 'Store Tee' && rr.stock.sitting.map(p => `${p.product} ${p.onHand} ${p.sellThrough}`).join() === 'Store Cap 40 15' && rr.stock.products === 2, '   stock against sales: the tee sold out, the cap is sitting at 15% sold through, and the sticker the store does not count is left out', rr.stock);
  ok(rr.returned === 3 && rr.comesBack.map(p => `${p.product} ${p.returnRate}`).join() === 'Store Cap 30', '   what comes back: three of ten caps', rr.comesBack);
  // a plan in the room: a piece's quantity is shared out across sizes the way the room's tees sold
  const pl = await C('/v1/lab/plans', { body: { name: `J342 plan ${stamp}` } }), added = await C(`/v1/lab/plans/${pl.json.plan.id}/lines`, { body: { name: 'New tee', category: 'tops', role: 'core', qty: 26 } }), tee26 = added.json.lines?.find(l => l.name === 'New tee');
  ok(added.status < 300 && tee26?.sizes.map(z => `${z.size} ${z.qty}`).join() === 'M 15,L 11' && /thumbs|svg/.test(tee26.art || '') && tee26.picture === null, '   a tee planned at 26 units is shared out M 15, L 11, the way this room\'s tees sold, and shows its line drawing until it has a concept', tee26);
  ok((await call(`/v1/lab/plans/${pl.json.plan.id}`, { token: otok })).status === 404, '   (the plan stays in its room)');
  const stockUp = await C('/v1/lab/sales/upload', { body: { text: 'Title,On hand\nEnamel Pin,90\nHeavy Tee,0\n', name: 'inventory.csv' } });
  ok(stockUp.status === 201 && stockUp.json.import.units === 0 && stockUp.json.import.stockRows === 2 && stockUp.json.parsed.stocked === 2 && stockUp.json.read.units === read.json.read.units && stockUp.json.read.stock.soldOut.some(p => p.product === 'Heavy Tee') && stockUp.json.read.stock.sitting.some(p => p.product === 'Enamel Pin' && p.onHand === 90), '   a stock file (on hand by product) adds no sales, only what sold out and what is sitting', stockUp.json.read.stock);
  ok((await C(`/v1/lab/sales/imports/${stockUp.json.import.id}`, { method: 'DELETE' })).json.read.stock.products === 2, '   and comes back out with its file');
  const again = await C('/v1/lab/sales/shopify', { body: { months: 12 } }); ok(again.status === 201 && again.json.imports.filter(m => m.source === 'shopify').length === 1 && again.json.read.units === read.json.read.units, '   reading the store again replaces the last read, so nothing is counted twice', again.json.imports.map(m => m.label));
  ok((await call('/v1/lab/sales/shopify', { token: otok, body: { client: cid } })).status === 409, '   and another room cannot read this room\'s store');
  // the Line plans page
  if (playwright) {
    const browser = await playwright.chromium.launch(), errs = [];
    try {
      for (const [who, vp] of [['desktop', { width: 1280, height: 900 }], ['phone', { width: 390, height: 844 }]]) {
        const ctx = await browser.newContext({ viewport: vp, isMobile: who === 'phone', hasTouch: who === 'phone' }); await ctx.addInitScript(t => { try { localStorage.setItem('fb.token', t); localStorage.setItem('fb.admin.token', t); localStorage.setItem('fb.helper.on', '0'); } catch {} }, owner);
        const page = await ctx.newPage(); page.on('pageerror', e => errs.push(`${who}: ${e}`)); page.on('dialog', d => d.accept());
        await page.goto(`${BASE}/lab?client=${cid}#plans`, { waitUntil: 'networkidle' }); await page.waitForSelector('#salesBox.in .stopc', { timeout: 20000 }); const settled = v => page.waitForFunction(x => document.querySelector('#salesBox .sales-fig b')?.textContent === x, v, { timeout: 15000 }).catch(() => {}); await settled('88'); // the figures count up
        const m = await page.evaluate(() => { const s = document.querySelector('#salesBox'); return { figs: [...s.querySelectorAll('.sales-fig b')].map(x => x.textContent), top: s.querySelectorAll('.stopc').length, chan: [...s.querySelectorAll('.sales-cols > div:first-child .sbar span:first-child')].map(x => x.textContent), src: s.querySelectorAll('[data-sales-del]').length, extra: { sizes: s.querySelectorAll('.sszb').length, soldOut: s.querySelectorAll('.slist .tagc:not(.sit)').length, sitting: s.querySelectorAll('.slist .tagc.sit').length, back: [...s.querySelectorAll('h4')].find(h => /Comes back/.test(h.textContent))?.parentElement.textContent || '' }, shop: s.querySelector('[data-sales-shop]')?.textContent, use: !document.querySelector('#planUseSales').classList.contains('hidden') && document.querySelector('#planForm [name=useSales]').checked, wide: document.documentElement.scrollWidth > innerWidth + 1 }; });
        ok(m.figs[0] === '88' && m.top === 5 && m.chan.includes('Events') && m.chan.includes('Pop-ups') && m.src === 3 && /Read/.test(m.shop || '') && m.use && !m.wide && m.extra.sizes >= 1 && m.extra.soldOut === 1 && m.extra.sitting === 1 && /Store Cap/.test(m.extra.back), `8. on the Line plans page (${who}) the room's sales show: what sold, the best sellers, each channel, the sizes that sell, what sold out and what is sitting, what comes back, where it came from, a read of the store, and the draft set to use them; nothing runs off the side`, m);
        if (who === 'desktop') {
          await page.setInputFiles('#salesFile', { name: 'popup.csv', mimeType: 'text/csv', buffer: Buffer.from('Product,Qty,Net Sales,Location\nStore Tee,10,400,Night Market Pop-Up\n') }); await page.waitForFunction(() => /Added popup\.csv/.test(document.querySelector('#salesMsg')?.textContent || ''), null, { timeout: 15000 });
          await settled('98'); ok(await page.locator('#salesBox .sales-fig b').first().innerText() === '98' && await page.locator('#salesBox [data-sales-del]').count() === 4, '   a file chosen on the page is added and the figures update', await page.innerText('#salesMsg'));
          await page.locator('#salesBox .ssrc > div', { hasText: 'popup.csv' }).locator('[data-sales-del]').click(); await page.waitForFunction(() => document.querySelectorAll('#salesBox [data-sales-del]').length === 3, null, { timeout: 15000 });
          await settled('88'); ok(await page.locator('#salesBox .sales-fig b').first().innerText() === '88', '   and removing it takes its sales back out');
        }
        await ctx.close();
      }
      ok(!errs.length, '   no page errors', errs);
    } finally { await browser.close(); }
  } else ok(true, 'skipped: no browser here');
  const gone = await C(`/v1/lab/sales/imports/${up.json.import.id}`, { method: 'DELETE' }); ok(gone.status === 200 && gone.json.imports.length === 2 && held(cid) === Number(sql(`select coalesce(sum(rows),0) from lab_sales_imports where client_id='${cid}'`)), '9. the client removes a file and its totals go with it', gone.json.imports.map(m => m.label));
});

await journey('J343', 'What the planner knows beyond sales: a room\'s calendar of pop-ups, events, drops and wholesale dates; what its customers asked for and could not get, kept as counts; and the margin on what it sold, from what its products cost it on the hub (never our factory cost)', async () => {
  const r = await call('/v1/public/start', { body: { email: `j343-${stamp}@chaos.test`, name: 'Cal Plans', title: 'Seed tee', photos: [runner] } }), cid = r.json.client.id, ctok = r.json.token;
  const other = await call('/v1/public/start', { body: { email: `j343b-${stamp}@chaos.test`, name: 'Other Room', title: 'Seed cap', photos: [runner] } }), ocid = other.json.client.id, otok = other.json.token;
  const admin = await forge({ sub: sql(`select id from users where lower(email)='j343-${stamp}@chaos.test'`), clientId: cid, role: 'admin' }), A = (path, o = {}) => call(path, { token: admin, ...o }), C = (path, o = {}) => call(path, { token: ctok, ...o }), O = (path, o = {}) => call(path, { token: otok, ...o }), owner = await ownerOf(cid), K = (path, o = {}) => call(path, { token: owner, ...o });
  const day = n => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
  ok((await call('/v1/lab/calendar')).status === 401 && (await call('/v1/lab/demand')).status === 401 && (await C('/v1/lab/calendar')).json.code === 'LAB_LOCKED' && (await C('/v1/lab/demand')).json.code === 'LAB_LOCKED', '1. the calendar and demand belong to the Design Lab: signed out 401, a room without the Lab is told it is locked');
  for (const id of [cid, ocid]) await A(`/v1/admin/clients/${id}/lab`, { method: 'PATCH', body: { action: 'free' } });
  // the calendar
  const none = await C('/v1/lab/calendar'); ok(none.status === 200 && none.json.upcoming.length === 0 && none.json.months.length === 12 && none.json.kinds.some(k => k.id === 'popup') && none.json.kinds.some(k => k.id === 'wholesale'), '2. a room starts with an empty calendar: the twelve months ahead, and the kinds of date it can hold');
  ok((await C('/v1/lab/calendar', { body: { name: '', startsOn: day(5) } })).status === 422 && (await C('/v1/lab/calendar', { body: { name: 'x', startsOn: 'soon' } })).status === 422 && /before it starts/.test((await C('/v1/lab/calendar', { body: { name: 'x', startsOn: day(9), endsOn: day(2) } })).json.error), '   a date needs a name and real days, in order');
  const drop = await C('/v1/lab/calendar', { body: { name: 'Spring drop', kind: 'drop', startsOn: day(120) } }), pop = await C('/v1/lab/calendar', { body: { name: 'Hayes Valley pop-up', kind: 'popup', city: 'San Francisco', startsOn: day(23), endsOn: day(25), expected: 2400 } });
  await C('/v1/lab/calendar', { body: { name: 'Last year\'s fair', kind: 'event', startsOn: day(-90), endsOn: day(-89) } });
  const cal = (await C('/v1/lab/calendar')).json, first = cal.upcoming[0];
  ok(drop.status === 201 && pop.status === 201 && cal.upcoming.map(e => e.name).join() === 'Hayes Valley pop-up,Spring drop' && first.daysAway === 23 && first.days === 3 && first.kindLabel === 'Pop-up' && first.expected === 2400 && cal.cities.join() === 'San Francisco' && cal.past.length === 1 && cal.months.some(m => m.events.includes(first.id)), '3. the client adds a drop, a pop-up and a fair that has passed: what is coming comes soonest first, with how far off and how long, and the past is kept apart', cal.upcoming);
  const moved = await C(`/v1/lab/calendar/${first.id}`, { method: 'PUT', body: { name: 'Hayes Valley pop-up', kind: 'popup', city: 'San Francisco', startsOn: day(30), endsOn: day(31), expected: 3000 } }); ok(moved.status === 200 && moved.json.upcoming[0].daysAway === 30 && moved.json.upcoming[0].expected === 3000, '   a date can be moved');
  ok((await O('/v1/lab/calendar')).json.upcoming.length === 0 && (await O(`/v1/lab/calendar?client=${cid}`)).json.upcoming.length === 0 && (await O(`/v1/lab/calendar/${first.id}`, { method: 'DELETE' })).status === 404 && (await O(`/v1/lab/calendar/${first.id}`, { method: 'PUT', body: { name: 'Mine now', startsOn: day(3) } })).status === 404 && (await O('/v1/lab/calendar', { body: { name: 'Their own', startsOn: day(3), client: cid } })).status === 201 && (await C('/v1/lab/calendar')).json.upcoming.length === 2, '4. another room sees none of it and cannot move or remove it; a date it adds stays in its own room');
  ok((await K(`/v1/lab/calendar?client=${cid}`)).json.upcoming.length === 2 && (await K('/v1/lab/calendar')).json.upcoming.every(e => e.name !== 'Spring drop'), '   staff name the room they are planning for');
  // demand
  let wl = 'Email,Phone,Product Name,Variant\n'; for (const [n, k] of [['Heavy Tee', 12], ['Coach Jacket', 5]]) for (let i = 0; i < k; i++) wl += `fan${i}@buyer.test,+1415555${1000 + i},"${n}",M\n`;
  const up = await C('/v1/lab/demand/upload', { body: { text: wl, name: 'back-in-stock.csv' } });
  ok(up.status === 201 && up.json.added.kind === 'restock' && up.json.added.count === 17 && up.json.added.rows === 2 && up.json.read.wanted.map(w => `${w.label} ${w.count}`).join() === 'Heavy Tee 12,Coach Jacket 5' && /thumbs|svg/.test(up.json.read.wanted[0].art || ''), '5. a back-in-stock export is counted a product: 12 for the tee, 5 for the jacket, each with its line drawing', up.json.added);
  const keptD = sql(`select coalesce(string_agg(label||' '||batch_label||' '||count, ','),'') from lab_demand where client_id='${cid}'`); ok(!/buyer\.test|1415555|fan\d/.test(keptD) && Number(sql(`select count(*) from lab_demand where client_id='${cid}'`)) === 2, '   only the counts are kept: no email or phone number reaches the database', keptD);
  const sr = await C('/v1/lab/demand/upload', { body: { text: 'Search query,Total searches,Searches with no results\nShorts,90,64\nrain jacket,40,38\nhoodie,50,0\n', name: 'searches.csv' } });
  ok(sr.status === 201 && sr.json.added.kind === 'search' && sr.json.read.searches.map(x => `${x.label} ${x.count}`).join() === 'shorts 64,rain jacket 38' && sr.json.read.total === 119, '6. a store\'s search report is read for the searches that found nothing', sr.json.read.searches);
  const hand = await C('/v1/lab/demand', { body: { label: 'Heavy Tee', count: 8, kind: 'preorder' } });
  ok(hand.status === 201 && hand.json.read.wanted[0].label === 'Heavy Tee' && hand.json.read.wanted[0].count === 20 && hand.json.read.wanted[0].kinds.join() === 'restock,preorder' && hand.json.batches.length === 3 && (await C('/v1/lab/demand', { body: { label: 'ann@buyer.test', count: 2 } })).status === 422 && (await C('/v1/lab/demand', { body: { label: 'Tee', count: 0 } })).status === 422 && (await C('/v1/lab/demand/upload', { body: { text: 'a,b\n1,2', name: 'x.csv' } })).status === 422, '   one can be added by hand and adds to the same product; a person is not a product, and a bad file is refused with the reason', hand.json.read.wanted[0]);
  ok((await O('/v1/lab/demand')).json.read === null && (await O(`/v1/lab/demand?client=${cid}`)).json.read === null && (await O(`/v1/lab/demand/batches/${up.json.added.id}`, { method: 'DELETE' })).status === 404 && (await K(`/v1/lab/demand?client=${cid}`)).json.read.total === 127, '7. another room sees none of it and cannot remove it; staff name the room');
  // margin: what the room's products cost it on the hub
  const pid = sql(`insert into projects(client_id,name,status,kind) values('${cid}','J343 ${stamp}','active','product') returning id`).split('\n')[0];
  const prod = (title, cost, whole, duties) => { const id = sql(`insert into products(client_id,project_id,title,status,current_stage) values('${cid}','${pid}','${title}','brief','brief') returning id`).split('\n')[0]; sql(`insert into price_tiers(product_id,min_quantity,unit_cost_cents,wholesale_cents,duties_cents) values('${id}',50,${cost},${whole},${duties})`); return id; };
  prod('Heavy Tee', 777, 1500, 300); prod('Coach Jacket', 4321, 9000, 1500);
  const sales = await C('/v1/lab/sales/upload', { body: { text: 'Product,Month,Net quantity,Net sales\nHeavy Tee,2026-03,100,4800\nCoach Jacket,2026-03,20,3000\nCap,2026-03,30,1050\n', name: 'sales.csv', channel: 'd2c' } }), m = sales.json.read.margin;
  ok(sales.status === 201 && m && m.products === 2 && m.profitCents === (480000 - 100 * 1800) + (300000 - 20 * 10500) && m.marginPct === 50 && m.mostProfit[0].product === 'Heavy Tee' && m.mostProfit[0].marginPct === 62.5 && m.thin.map(p => p.product).join() === 'Coach Jacket' && m.thin[0].costCents === 10500, '8. what sold is matched to the room\'s products on the hub: the tee costs the room 18.00 landed and earns 62.5%; the jacket at 105.00 is thin; the cap, not on the hub, is not guessed', m);
  ok(!/777|4321/.test(JSON.stringify(sales.json)) && !/777|4321/.test(JSON.stringify((await K(`/v1/lab/sales?client=${cid}`)).json)), '   the cost is what the room pays us (wholesale plus shipping, duties and tariffs): our factory cost appears nowhere in it');
  const pl = await C('/v1/lab/plans', { body: { name: `J343 plan ${stamp}` } }), line = (await C(`/v1/lab/plans/${pl.json.plan.id}/lines`, { body: { name: 'Next tee', category: 'tops', role: 'core', qty: 60 } })).json.lines?.find(l => l.name === 'Next tee');
  ok(line?.hubCost?.cents === 1800 && line.hubCost.products === 1, '   a planned tee is told what the room\'s tees really cost a unit', line?.hubCost);
  // the page
  if (playwright) {
    const browser = await playwright.chromium.launch(), errs = [];
    try {
      for (const [who, vp] of [['desktop', { width: 1280, height: 900 }], ['phone', { width: 390, height: 844 }]]) {
        const ctx = await browser.newContext({ viewport: vp, isMobile: who === 'phone', hasTouch: who === 'phone' }); await ctx.addInitScript(t => { try { localStorage.setItem('fb.token', t); localStorage.setItem('fb.admin.token', t); localStorage.setItem('fb.helper.on', '0'); } catch {} }, owner);
        const page = await ctx.newPage(); page.on('pageerror', e => errs.push(`${who}: ${e}`)); page.on('dialog', d => d.accept());
        await page.goto(`${BASE}/lab?client=${cid}#plans`, { waitUntil: 'networkidle' }); await page.waitForSelector('#sigBox.in .sbar', { timeout: 20000 }); await page.waitForSelector('#calBox.in .calrow', { timeout: 20000 });
        const v = await page.evaluate(() => ({ rows: [...document.querySelectorAll('#calBox .calrow .wh b')].map(b => b.textContent), bars: document.querySelectorAll('#calBox .calm .ev').length, months: document.querySelectorAll('#calBox .calm .ml').length, wanted: [...document.querySelectorAll('#sigBox .sales-cols > div:first-child .sbar')].map(x => x.querySelector('span').firstChild.textContent + ' ' + x.querySelector('em').textContent), searches: document.querySelectorAll('#sigBox .sales-cols > div:nth-child(2) .sbar').length,
          profit: [...document.querySelectorAll('#salesBox h4')].find(h => /Profit/.test(h.textContent))?.parentElement.textContent || '', tick: !document.querySelector('#planUseSales').classList.contains('hidden'), wide: document.documentElement.scrollWidth > innerWidth + 1 }));
        ok(v.rows.join() === 'Hayes Valley pop-up,Spring drop' && v.bars === 2 && v.months === 12 && v.wanted.includes('Heavy Tee 20') && v.searches === 2 && /Heavy Tee/.test(v.profit) && /Thin/.test(v.profit) && v.tick && !v.wide, `9. on the Line plans page (${who}): the calendar with its twelve months and what is coming, what is most wanted and what was searched for, profit with what is thin, and the draft set to use them; nothing runs off the side`, v);
        if (who === 'desktop') {
          await page.fill('#calName', 'Night market'); await page.selectOption('#calKind', 'popup'); await page.fill('#calCity', 'Oakland'); await page.fill('#calStart', day(60)); await page.locator('#calForm button[type=submit]').click();
          await page.waitForFunction(() => document.querySelectorAll('#calBox .calrow').length === 3, null, { timeout: 15000 }); ok(/Night market/.test(await page.innerText('#calBox .callist')) && /Oakland/.test(await page.innerText('#calBox .sales-hd')), '   a date added on the page joins the calendar');
          await page.locator('#calBox .calrow', { hasText: 'Night market' }).locator('[data-cal-del]').click(); await page.waitForFunction(() => document.querySelectorAll('#calBox .calrow').length === 2, null, { timeout: 15000 }); ok(true, '   and can be removed');
          await page.fill('#sigLabel', 'Heavy Tee in olive'); await page.fill('#sigCount', '40'); await page.locator('#sigForm button[type=submit]').click(); await page.waitForFunction(() => /Heavy Tee in olive/.test(document.querySelector('#sigBox')?.textContent || ''), null, { timeout: 15000 });
          ok(await page.locator('#sigBox [data-sig-del]').count() === 4, '   a request added on the page joins what is wanted');
        }
        await ctx.close();
      }
      ok(!errs.length, '   no page errors', errs);
    } finally { await browser.close(); }
  } else ok(true, 'skipped: no browser here');
  const gone = await C(`/v1/lab/demand/batches/${sr.json.added.id}`, { method: 'DELETE' }); ok(gone.status === 200 && gone.json.read.searches.length === 0 && (await C(`/v1/lab/calendar/${drop.json.upcoming.find(e => e.name === 'Spring drop').id}`, { method: 'DELETE' })).json.upcoming.length === 1, '10. a file of demand and a date each come back out');
});

await journey('J344', 'Demand from public sources: a room\'s Google Trends export is read into which searches are rising or falling, and a market read by the assistant brings signals from public pages, each with its source; a line with no source that was opened is left out; rooms stay apart', async () => {
  const r = await call('/v1/public/start', { body: { email: `j344-${stamp}@chaos.test`, name: 'Mara Market', title: 'Seed tee', photos: [runner] } }), cid = r.json.client.id, ctok = r.json.token;
  const other = await call('/v1/public/start', { body: { email: `j344b-${stamp}@chaos.test`, name: 'Other Room', title: 'Seed cap', photos: [runner] } }), ocid = other.json.client.id, otok = other.json.token;
  const admin = await forge({ sub: sql(`select id from users where lower(email)='j344-${stamp}@chaos.test'`), clientId: cid, role: 'admin' }), A = (path, o = {}) => call(path, { token: admin, ...o }), C = (path, o = {}) => call(path, { token: ctok, ...o }), O = (path, o = {}) => call(path, { token: otok, ...o }), owner = await ownerOf(cid), K = (path, o = {}) => call(path, { token: owner, ...o });
  ok((await call('/v1/lab/market')).status === 401 && (await C('/v1/lab/market')).json.code === 'LAB_LOCKED', '1. the market belongs to the Design Lab: signed out 401, a room without the Lab is told it is locked');
  for (const id of [cid, ocid]) await A(`/v1/admin/clients/${id}/lab`, { method: 'PATCH', body: { action: 'free' } });
  const none = await C('/v1/lab/market'); ok(none.status === 200 && none.json.read === null && none.json.reads.length === 0 && none.json.running === false && none.json.ready === true, '2. a room starts with no market signals', none.json);
  // a Google Trends export: two years of weeks, one search up on last year, one down
  let csv = 'Category: All categories\n\nWeek,rain jacket: (United States),skinny jeans: (United States)\n'; const d0 = Date.UTC(2024, 10, 17), n = 110;
  for (let i = 0; i < n; i++) csv += `${new Date(d0 + i * 7 * 86400000).toISOString().slice(0, 10)},${i >= n - 4 ? 60 : i >= n - 56 && i < n - 52 ? 40 : 30},${i >= n - 4 ? 20 : i >= n - 56 && i < n - 52 ? 40 : 30}\n`;
  const tr = await C('/v1/lab/market/trends', { body: { text: csv, name: 'multiTimeline.csv' } });
  ok(tr.status === 201 && tr.json.added.signals === 2 && tr.json.read.rising.map(x => `${x.term} ${x.changePct}`).join() === 'rain jacket 50' && tr.json.read.falling.map(x => `${x.term} ${x.changePct}`).join() === 'skinny jeans -50' && /same weeks a year earlier/.test(tr.json.read.rising[0].what) && tr.json.read.rising[0].sourceName === 'Google Trends (your export)' && tr.json.read.rising[0].category === 'outerwear', '3. a Google Trends export is read by arithmetic: rain jackets up 50% on the same weeks a year earlier, skinny jeans down 50%', tr.json.read);
  ok((await C('/v1/lab/market/trends', { body: { text: 'Product,Qty\nTee,4\n', name: 'x.csv' } })).status === 422 && (await C('/v1/lab/market/trends', { body: { text: '' } })).status === 422, '   a file that is not a Trends export is refused with how to get one');
  // a market read by the assistant (the stand-in here): it answers at once and finishes in the background
  ok((await O('/v1/lab/market/read', { body: {} })).status === 422, '4. a read with nothing to look at (no sales, no demand, no terms) says what it needs');
  const go = await C('/v1/lab/market/read', { body: { terms: 'rain jackets, ann@buyer.test' } }); ok(go.status === 202 && go.json.running === true && go.json.reads[0].status === 'running' && /rain jackets/.test(go.json.reads[0].label) && !/buyer\.test/.test(go.json.reads[0].label), '   the read starts at once and says it is running; an address is never sent as a search', go.json.reads[0]);
  ok(go.json.progress && go.json.progress.id === go.json.reads[0].id && go.json.progress.seconds >= 0 && go.json.progress.seconds < 5 && go.json.progress.label === 'Reading example.com' && go.json.progress.searches === 1 && go.json.progress.pages === 1 && (await O('/v1/lab/market')).json.progress === null, '   while it runs the room is told what the read is on (the page it is opening, one search and one page so far); another room is told nothing', go.json.progress);
  ok((await C('/v1/lab/market/read', { body: { terms: 'caps' } })).status === 409, '   a second read cannot start while one is running');
  let done = null; for (let i = 0; i < 40 && !done; i++) { await sleep(300); const s = (await C('/v1/lab/market')).json; if (!s.running) done = s; }
  const web = done?.reads.find(x => x.source === 'web');
  ok(done && web.status === 'done' && web.signals === 2 && /2 signals from 2 sources/.test(web.note) && /1 left out/.test(web.note) && done.read.total === 4 && done.read.rising.some(x => x.term === 'rain jackets' && x.sourceUrl === 'https://example.com/trends') && !JSON.stringify(done.read).includes('not-consulted'), '5. the read comes back with two signals, each with the page it came from; the line whose source was never opened is left out', web);
  ok(done && done.progress === null, '   and when it is done there is nothing in progress', done?.progress);
  ok(Number(sql(`select count(*) from lab_market_signals where client_id='${cid}'`)) === 4 && sql(`select coalesce(string_agg(source_url, ','),'') from lab_market_signals where client_id='${cid}'`).split(',').every(u => /^https:\/\//.test(u)), '   every signal kept has a link to its source');
  // rooms stay apart
  ok((await O('/v1/lab/market')).json.read === null && (await O(`/v1/lab/market?client=${cid}`)).json.read === null && (await O(`/v1/lab/market/reads/${web.id}`, { method: 'DELETE' })).status === 404 && (await K(`/v1/lab/market?client=${cid}`)).json.read.total === 4 && (await K('/v1/lab/market')).json.reads.every(x => x.id !== web.id), '6. another room sees none of it and cannot remove it; staff name the room');
  // the daily limit (4 here)
  for (let i = 0; i < 3; i++) { await C('/v1/lab/market/read', { body: { terms: 'rain jackets' } }); for (let k = 0; k < 40; k++) { await sleep(250); if (!(await C('/v1/lab/market')).json.running) break; } }
  const capped = await C('/v1/lab/market/read', { body: { terms: 'rain jackets' } }); ok(capped.status === 429 && /market reads for today/.test(capped.json.error) && (await C('/v1/lab/market')).json.read.total === 4, '7. a room has four reads a day; reading the same thing again does not double its signals', capped.json);
  // the page
  if (playwright) {
    const browser = await playwright.chromium.launch(), errs = [];
    try {
      for (const [who, vp] of [['desktop', { width: 1280, height: 900 }], ['phone', { width: 390, height: 844 }]]) {
        const ctx = await browser.newContext({ viewport: vp, isMobile: who === 'phone', hasTouch: who === 'phone' }); await ctx.addInitScript(t => { try { localStorage.setItem('fb.token', t); localStorage.setItem('fb.admin.token', t); localStorage.setItem('fb.helper.on', '0'); } catch {} }, owner);
        const page = await ctx.newPage(); page.on('pageerror', e => errs.push(`${who}: ${e}`)); page.on('dialog', d => d.accept());
        await page.goto(`${BASE}/lab?client=${cid}#plans`, { waitUntil: 'networkidle' }); await page.waitForSelector('#sigBox.in .mrow', { timeout: 20000 });
        const v = await page.evaluate(() => ({ rows: [...document.querySelectorAll('#sigBox .mrow')].map(x => x.dataset.dir + ' ' + x.querySelector('.mwhat b').textContent), links: [...document.querySelectorAll('#sigBox .mrow .msrc a')].map(a => a.href), sum: document.querySelector('#sigBox .msum')?.textContent || '', btn: document.querySelector('#mktGo')?.textContent, tick: !document.querySelector('#planUseSales').classList.contains('hidden'), wide: document.documentElement.scrollWidth > innerWidth + 1 }));
        ok(v.rows.length === 4 && v.rows[0] === 'rising rain jacket' && v.rows.includes('falling skinny jeans') && v.links.length === 4 && v.links.every(h => /^https:\/\//.test(h)) && /Fixture read/.test(v.sum) && /Read the market/.test(v.btn) && v.tick && !v.wide, `8. on the Line plans page (${who}) the Demand card shows the market: what is rising and falling, each with a link to its source, and the draft set to use it`, v);
        // a read in progress: the card says what it is on and for how long, changes only those words while it waits (a form being filled in
        // is left alone), and says where the result is kept when it lands. The first three answers are made to say "running" here.
        let polls = 0; await page.route(u => new URL(u).pathname === '/v1/lab/market', async r => { if (r.request().method() !== 'GET') return r.continue(); const res = await r.fetch(), j = await res.json(); polls++;
          if (polls <= 3) { j.running = true; j.progress = { id: 'x', seconds: 64 + polls * 2, label: polls < 3 ? 'Searching: rain jacket search trend' : 'Reading shopify.com', searches: 3, pages: polls < 3 ? 1 : 2 }; } return r.fulfill({ response: res, json: j }); });
        await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForSelector('#mktRun', { timeout: 20000 });
        const run = await page.evaluate(() => { const el = document.querySelector('#mktRun'), t = k => el.querySelector(k)?.textContent || ''; document.querySelector('#sigLabel').value = 'Flyer Jacket in olive'; return { time: t('.mrun-time'), step: t('.mrun-step'), count: t('.mrun-count'), note: t('.mrun-note'), live: el.querySelector('.mrun-step').getAttribute('aria-live'), btn: document.querySelector('#mktGo').disabled, wide: document.documentElement.scrollWidth > innerWidth + 1 }; });
        ok(/^1 min \d\d s$/.test(run.time) && run.step === 'Searching: rain jacket search trend' && run.count === '3 searches · 1 page opened' && /saved to this room/.test(run.note) && /leave this page/.test(run.note) && run.live === 'polite' && run.btn && !run.wide, `   (${who}) while a read runs the card says what it is on, how long it has been and how much it has done, and that it is saved when it finishes`, run);
        await page.waitForFunction(() => document.querySelector('#mktRun .mrun-step')?.textContent === 'Reading shopify.com', null, { timeout: 15000 });
        const mid = await page.evaluate(() => ({ typed: document.querySelector('#sigLabel').value, count: document.querySelector('#mktRun .mrun-count').textContent }));
        ok(mid.typed === 'Flyer Jacket in olive' && mid.count === '3 searches · 2 pages opened', `   (${who}) the step changes as the read moves on, and what was being typed on the card is left alone`, mid);
        await page.waitForFunction(() => !document.querySelector('#mktRun') && !!document.querySelector('#sigBox .mkt .mdone'), null, { timeout: 15000 });
        const fin = await page.evaluate(() => ({ msg: document.querySelector('#sigBox .mkt .mdone')?.textContent || '', saved: document.querySelector('#sigBox .msaved')?.textContent || '', fresh: document.querySelector('#sigBox .mkt').classList.contains('fresh'), rows: document.querySelectorAll('#sigBox .mrow').length, btn: document.querySelector('#mktGo').textContent }));
        ok(/The market read is in: 2 signals, saved to this room\./.test(fin.msg) && /^Saved to this room · last read /.test(fin.saved) && /until you remove it below/.test(fin.saved) && fin.fresh && fin.rows === 4 && /Read the market/.test(fin.btn), `   (${who}) when it lands the card says so, shows the signals, and says they are saved to the room`, fin);
        await ctx.close();
      }
      ok(!errs.length, '   no page errors', errs);
    } finally { await browser.close(); }
  } else ok(true, 'skipped: no browser here');
  const gone = await C(`/v1/lab/market/reads/${tr.json.added.id}`, { method: 'DELETE' }); ok(gone.status === 200 && gone.json.read.total === 2 && gone.json.read.rising.every(x => x.sourceName !== 'Google Trends (your export)'), '9. an export comes back out with its signals');
});

await journey('J345', 'Speed: the browser keeps what has not changed. A page is asked for and answered "use what you have"; its shared files are named by fingerprint and kept for good; a page behind a secret link is never kept; a cover picture comes at the size it is shown and is not sent twice; and a slow request says what it is on', async () => {
  const { createHash } = await import('node:crypto');
  const get = async (path, headers = {}) => { const r = await fetch(BASE + path, { headers, redirect: 'manual' }); return { status: r.status, cc: r.headers.get('cache-control') || '', etag: r.headers.get('etag') || '', ct: r.headers.get('content-type') || '', body: Buffer.from(await r.arrayBuffer()) }; };
  // 1. pages
  const page = await get('/admin'), html = page.body.toString('utf8');
  ok(page.status === 200 && page.cc === 'private, no-cache' && /^W\/"/.test(page.etag) && html.length > 100000, '1. a page is kept by the browser but asked for every time, and carries a fingerprint', { cc: page.cc, etag: page.etag });
  const again = await get('/admin', { 'If-None-Match': page.etag });
  ok(again.status === 304 && again.body.length === 0, '   asked for again unchanged, it is answered "use what you have" with no bytes', { status: again.status, bytes: again.body.length });
  ok((await get('/admin', { 'If-None-Match': 'W/"something-else"' })).status === 200, '   a browser with another copy is sent the page');
  ok(html.includes("e.persisted&&was&&!h()") && html.indexOf('e.persisted&&was') < html.search(/<\/head>/i), '   a kept page hides itself and reloads if it comes back after a sign-out');
  // 2. the shared files a page loads
  const named = [...html.matchAll(/<(?:script|link)\b[^>]*?\s(?:src|href)="(\/[^"?#\s]+\.(?:js|css))\?v=([0-9a-f]{12})"/g)].map(m => ({ url: m[1], v: m[2] }));
  ok(named.length >= 6 && ['/cue.css', '/helper.js', '/console-nav.js', '/feedback.js', '/wait.js'].every(u => named.some(n => n.url === u)) && !/<script[^>]*\ssrc="\/(?:cue|helper|console-nav|feedback|wait)\.(?:js|css)"/.test(html), '2. the page names its shared files by fingerprint', named.map(n => n.url));
  let kept = 0, same = 0; for (const n of named) { const f = await get(`${n.url}?v=${n.v}`); if (/immutable/.test(f.cc) && /max-age=31536000/.test(f.cc)) kept++; if (createHash('sha1').update(f.body).digest('hex').slice(0, 12) === n.v) same++; }
  ok(kept === named.length && same === named.length, '   each is kept for good, and its fingerprint is of the very bytes sent', { named: named.length, kept, same });
  const stale = await get('/cue.css?v=000000000000'), plain = await get('/cue.css');
  ok(stale.status === 200 && !/immutable/.test(stale.cc) && !/immutable/.test(plain.cc), '   an old or made-up fingerprint gets today\'s file without the promise that it never changes', { stale: stale.cc, plain: plain.cc });
  // 3. secret links and one-person pages
  const secret = []; for (const p of ['/sign/not-a-real-token', '/lab/share/not-a-real-token', '/lab/poll/not-a-real-token', '/tp/not-a-real-token', '/i/NOTREAL', '/factory/not-a-real-token', '/pay/not-a-real-token', '/j/kyle']) { const r = await get(p); secret.push(`${p} ${r.status} ${r.cc}`); }
  ok(secret.every(x => / 200 no-store/.test(x)), '3. a page behind a secret link, or written for one person, is never kept by the browser', secret);
  // 4. a cover picture
  const r = await call('/v1/public/start', { body: { email: `j345-${stamp}@chaos.test`, name: 'Speed Room', title: 'Seed tee', photos: [runner] } }), cid = r.json.client.id;
  const admin = await forge({ sub: sql(`select id from users where lower(email)='j345-${stamp}@chaos.test'`), clientId: cid, role: 'admin' }), A = (path, o = {}) => call(path, { token: admin, ...o }), auth = { Authorization: `Bearer ${admin}` };
  const sharp = createRequire(import.meta.url)('sharp');
  const bigJpeg = await sharp({ create: { width: 2400, height: 1500, channels: 3, noise: { type: 'gaussian', mean: 128, sigma: 50 } } }).jpeg({ quality: 82 }).toBuffer();
  const build = await A('/v1/admin/builds', { body: { name: `Speed ${stamp}`, visibility: 'hidden', status: 'live', liveUrl: `https://example.com/s${stamp}`, summary: 'x' } });
  ok(build.status === 201 || build.status === 200, '4. (a build to hold a cover)', build.json);
  const up = await A(`/v1/admin/builds/${build.json.id}/cover`, { method: 'PUT', body: { image: `data:image/jpeg;base64,${bigJpeg.toString('base64')}` } });
  const whole = await get(`/v1/admin/builds/${build.json.id}/cover`, auth), small = await get(`/v1/admin/builds/${build.json.id}/cover?w=600`, auth), meta = small.status === 200 ? await sharp(small.body).metadata() : {};
  ok(up.status === 200 && whole.status === 200 && whole.body.equals(bigJpeg) && small.status === 200 && small.ct === 'image/webp' && meta.width === 640 && small.body.length < whole.body.length / 4, '   a cover asked for at the size it is shown comes that size, a fraction of the stored picture; without a size it is the stored picture', { stored: whole.body.length, at640: small.body.length, width: meta.width, ct: small.ct });
  const kept2 = await get(`/v1/admin/builds/${build.json.id}/cover?w=600`, { ...auth, 'If-None-Match': small.etag });
  ok(/^"[\w-]+-640"$/.test(small.etag) && /^private, max-age=\d+$/.test(small.cc) && kept2.status === 304 && kept2.body.length === 0 && whole.etag && whole.etag !== small.etag, '   it carries a fingerprint, and a browser that has it is told to use what it has', { etag: small.etag, cc: small.cc, again: kept2.status });
  const other = await sharp({ create: { width: 900, height: 600, channels: 3, noise: { type: 'gaussian', mean: 90, sigma: 40 } } }).jpeg({ quality: 82 }).toBuffer();
  await A(`/v1/admin/builds/${build.json.id}/cover`, { method: 'PUT', body: { image: `data:image/jpeg;base64,${other.toString('base64')}` } });
  const swapped = await get(`/v1/admin/builds/${build.json.id}/cover?w=600`, { ...auth, 'If-None-Match': small.etag });
  ok(swapped.status === 200 && swapped.etag !== small.etag, '   a replaced cover is sent: the old fingerprint no longer matches', { status: swapped.status });
  ok((await get(`/v1/admin/builds/${build.json.id}/cover?w=600`)).status === 401, '   and it is still only for the people who may see it');
  const list = await A('/v1/admin/builds'); ok((list.json.builds || []).some(b => b.id === build.json.id && /\/cover\?v=\d+&w=960$/.test(b.coverUrl)), '   the builds list asks for its covers at tile size', (list.json.builds || []).find(b => b.id === build.json.id)?.coverUrl);
  // 5. a slow request says what it is on
  const pid = sql(`select id from products where client_id='${cid}' limit 1`);
  const idle = await A(`/v1/admin/products/${pid}/customs/progress`);
  ok(idle.status === 200 && idle.json.working === false && (await call(`/v1/admin/products/${pid}/customs/progress`)).status === 401 && (await call(`/v1/admin/products/${pid}/customs/progress`, { token: r.json.token })).status === 403, '5. a classification\'s progress is for staff, and says nothing is running when nothing is', idle.json);
  const owner = await ownerOf(cid), concept = sql(`select id from lab_concepts where client_id='${cid}' limit 1`);
  if (concept) { const fp = await call(`/v1/lab/concepts/${concept}/flats/progress`, { token: owner }); ok(fp.status === 200 && fp.json.working === false && (await call(`/v1/lab/concepts/${concept}/flats/progress`)).status === 401, '   the flats\' progress sits behind the Lab\'s gate like the flats themselves', fp.json); }
  if (playwright) {
    const browser = await playwright.chromium.launch(), errs = [];
    try {
      for (const [who, vp] of [['desktop', { width: 1280, height: 800 }], ['phone', { width: 390, height: 780 }]]) {
        const ctx = await browser.newContext({ viewport: vp, isMobile: who === 'phone', hasTouch: who === 'phone' }); await ctx.addInitScript(t => { try { localStorage.setItem('fb.admin.token', t); localStorage.setItem('fb.helper.on', '0'); } catch {} }, admin);
        const p = await ctx.newPage(); p.on('pageerror', e => errs.push(`${who}: ${e}`)); p.on('dialog', d => d.accept());
        await p.goto(BASE + '/admin', { waitUntil: 'domcontentloaded' }); await p.waitForFunction(() => !!window.FBWait, null, { timeout: 15000 });
        const quick = await p.evaluate(async () => { await window.FBWait.during(new Promise(r => setTimeout(r, 250)), { title: 'Quick' }); await new Promise(r => setTimeout(r, 600)); return document.querySelectorAll('.fbwait').length; });
        const slow = await p.evaluate(async () => {
          let asked = 0; const work = window.FBWait.during(new Promise(r => setTimeout(() => r('answer'), 3600)), { title: 'Working out the HS code', note: 'You can keep working.', steps: [[0, 'Fallback words']], progress: async () => { asked++; return asked < 2 ? { working: true, label: 'Choosing the HS code and the duty rates that apply' } : { working: true, label: 'Working out shipping, duties and tariffs for each price tier' }; } });
          await new Promise(r => setTimeout(r, 1300)); const el = document.querySelector('.fbwait'), box = el?.getBoundingClientRect();
          const first = { there: !!el, role: el?.getAttribute('role'), live: el?.getAttribute('aria-live'), title: el?.querySelector('.fbwait-title')?.textContent, step: el?.querySelector('.fbwait-step')?.textContent, note: el?.querySelector('.fbwait-note')?.textContent, time: el?.querySelector('.fbwait-time')?.textContent, inside: !!box && box.left >= 0 && box.right <= innerWidth + 1 && box.bottom <= innerHeight + 1, blocks: el ? getComputedStyle(el).pointerEvents : '' };
          await new Promise(r => setTimeout(r, 1500)); const later = document.querySelector('.fbwait .fbwait-step')?.textContent;
          const v = await work; await new Promise(r => setTimeout(r, 500)); return { first, later, v, left: document.querySelectorAll('.fbwait').length, asked };
        });
        ok(quick === 0, `   (${who}) a quick answer shows no card`);
        ok(slow.first.there && slow.first.role === 'status' && slow.first.live === 'polite' && slow.first.title === 'Working out the HS code' && slow.first.step === 'Choosing the HS code and the duty rates that apply' && slow.first.note === 'You can keep working.' && /^\d+ s$/.test(slow.first.time) && slow.first.inside && slow.first.blocks === 'none' && slow.later === 'Working out shipping, duties and tariffs for each price tier' && slow.v === 'answer' && slow.left === 0 && slow.asked >= 2,
          `   (${who}) a slow one shows a card with the step the server says it is on, how long it has been, and goes when the answer comes; it blocks nothing`, slow);
        await ctx.close();
      }
      ok(errs.length === 0, '   no page errors', errs);
    } finally { await browser.close(); }
  } else ok(true, 'skipped: no browser here');
});

await journey('J348', 'City Circuit, the racing game on the shop: the hub serves the game, believes a finish only on its own ticket in a time the circuit allows, keeps a win made while signed out until the shopper signs in, and gives a signed-in winner one code only they can use (10% for the first win, 20% for all seven cities), once each, with the customer tagged for the shop\'s own messages and the code emailed', async () => {
  const { seal, customerToken, CITIES } = await import('../../src/race.js'), HUB = 'smoke-secret', SHOP = 'journey-race-secret';
  const ip = { 'x-forwarded-for': `198.51.100.${10 + Math.floor(Math.random() * 200)}` }, R = (path, body) => call(path, { body, headers: ip });
  const race = () => fetch(MOCK + '/__mock/race').then(r => r.json()), ticket = (city, ago = 100_000) => seal(HUB, 'run', { id: crypto.randomUUID(), city, car: 'formula', at: Date.now() - ago });
  const who = `${Date.now()}`, gid = `gid://shopify/Customer/${who}`, me = customerToken(who, SHOP), mineIn = d => d.filter(x => JSON.stringify(x.customerSelection || {}).includes(gid));
  await mock('/__mock/race', { refuse: false });

  // 1. the game's files, from the hub, for the shop's page to load
  const page = await fetch(BASE + '/race'); ok(page.status === 200 && /noindex/.test(page.headers.get('x-robots-tag') || '') && /FBRace\.mount/.test(await page.text()), 'the hub\'s own page of the game loads, and search engines are told not to list it', page.status);
  const js = await fetch(BASE + '/race/game.js'), etag = js.headers.get('etag'); ok(js.status === 200 && /javascript/.test(js.headers.get('content-type')) && etag && js.headers.get('access-control-allow-origin') === '*', 'the game\'s script is served with a fingerprint, to any site', [js.status, etag]);
  ok((await fetch(BASE + '/race/game.js', { headers: { 'If-None-Match': etag } })).status === 304, 'a browser that already has it is told so, with nothing sent again');
  const philly = await fetch(BASE + '/race/real/philadelphia.json'), ground = await fetch(BASE + '/race/real/philadelphia-ground-small.jpg'), fonts = (await fetch(BASE + '/race')).headers.get('content-security-policy') || '';
  ok(philly.status === 200 && philly.headers.get('access-control-allow-origin') === '*' && (await philly.json()).buildings.length > 1500 && ground.status === 200 && /image\/jpeg/.test(ground.headers.get('content-type')) && (await fetch(BASE + '/race/real/front-brick.jpg')).status === 200 && (await fetch(BASE + '/race/real/nothing.json')).status === 404, 'Philadelphia\'s real buildings, its ground photograph and the photographed fronts are served to any site; nothing else is', [philly.status, ground.status]);
  ok(/fonts\.googleapis\.com/.test(fonts) && /fonts\.gstatic\.com/.test(fonts), 'the hub\'s own page of the game may load the shop\'s two typefaces', fonts.slice(0, 120));
  const circ = await (await fetch(BASE + '/race/circuits.json')).json(); ok(circ.circuits.length === 7 && circ.circuits.every(c => c.points.length > 200) && /OpenStreetMap/.test(circ.source), 'the seven circuits come with it, with where the streets came from', circ.circuits.length);
  { // how runs go on people's devices: counted for the day, and shown to staff as a share
    const H = (event, ua, more = {}) => call('/v1/public/race/health', { body: { event, kind: 'race', city: 'tokyo', ...more }, headers: { ...ip, 'user-agent': ua } }), phone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X)', admin = await forge({ sub: sql(`select id from users where role='admin' limit 1`) || crypto.randomUUID(), role: 'admin' }), staff = () => call('/v1/admin/platform/insights?days=7', { token: admin }), before = (await staff()).json.arcade;
    const sent = []; for (const e of ['began', 'began', 'stopped', 'back']) sent.push((await H(e, phone)).status); ok(sent.every(s => s === 200) && (await H('exploded', phone)).status === 422 && (await H('began', phone, { city: 'atlantis' })).status === 422 && (await H('refused', phone, { note: 'the first frames | drawing 62 of 1277: fans · a made-up chip' })).status === 200, 'the game tells the hub how a run went, in its own few words only', sent);
    const now = (await staff()).json.arcade, row = now.devices.find(x => x.device === 'iPhone'); ok(now.began === (before.began || 0) + 2 && now.stopped === (before.stopped || 0) + 1 && row && row.back >= 1 && now.cities.some(c => c.city === 'tokyo' && c.kind === 'race'), 'and staff see how often the picture stops, by city and by device', now);
  }
  const cfg = (await call('/v1/public/race/config')).json; ok(cfg.cities.length === 7 && cfg.tiers[0].percent === 10 && cfg.tiers[1].percent === 20 && cfg.tiers[1].needs === 7, 'the game is told the cities and what a win is worth', cfg.tiers);
  ok(cfg.mapsKey === '' && cfg.mapRace === false && !/googleapis\.com https/.test(fonts.replace('https://fonts.googleapis.com', '')), 'with no Maps key there is no fly-in, the race is not drawn on a map, and the page lets no map in');
  ok((await fetch(BASE + '/race/game.css')).status === 200 && /FBCity/.test(await (await fetch(BASE + '/race/city.js')).text()), 'and its styles, and the script that draws the city round the road');
  ok(circ.circuits.every(c => c.streets.length >= 4 && c.landmarks.length >= 8 && c.theme), 'each circuit comes with its street names, its landmarks and its colours');
  ok(/FBLook/.test(await (await fetch(BASE + '/race/look.js')).text()) && /FBCars/.test(await (await fetch(BASE + '/race/cars.js')).text()), 'and the scripts that light the race and build the cars');
  ok(/FBRoad/.test(await (await fetch(BASE + '/race/roadcars.js')).text()) && /FBWord/.test(await (await fetch(BASE + '/race/wordmark.js')).text()), 'and the six road cars, and the logo they carry');
  ok(/FBPark/.test(await (await fetch(BASE + '/race/park.js')).text()) && (await fetch(BASE + '/race/real/park-ply.jpg')).status === 200, 'and the ledges and ramps of the skate run');
  { const h = await fetch(BASE + '/race/real/california-street-hill.json'); ok(circ.runs.length === 1 && circ.runs[0].city === 'san-francisco' && /FBHills/.test(await (await fetch(BASE + '/race/hills.js')).text()) && /FBCable/.test(await (await fetch(BASE + '/race/cable.js')).text()) && /FBParked/.test(await (await fetch(BASE + '/race/parked.js')).text()) && /FBDrive/.test(await (await fetch(BASE + '/race/drive.js')).text()) && /FBRide/.test(await (await fetch(BASE + '/race/ride.js')).text()) && /FBMissions/.test(await (await fetch(BASE + '/race/missions.js')).text()) && /FBErrand/.test(await (await fetch(BASE + '/race/errand.js')).text()) && /FBStreets/.test(await (await fetch(BASE + '/race/streets.js')).text()) && /FBTraffic/.test(await (await fetch(BASE + '/race/traffic.js')).text()) && /FBFlow/.test(await (await fetch(BASE + '/race/flow.js')).text()) && h.status === 200 && (await h.json()).nu > 100, 'and San Francisco\'s street of its own, with the hill it stands on, its cable cars and its parked cars, to be got into and driven, the missions, and the traffic', h.status); }
  { const file = async f => (await fetch(BASE + '/race/' + f)).text(), at = c => ['soccer', 'hoops'].every(k => (c.skate.spots || []).some(s => s.kind === k)); ok(at(circ.circuits.find(c => c.id === 'philadelphia')) && at(circ.runs[0]) && /FBSoccer/.test(await file('soccer.js')) && /FBPlayer/.test(await file('player.js')) && /FBPitch/.test(await file('pitch.js')) && /FBHoops/.test(await file('hoops.js')) && /FBCourt/.test(await file('court.js')) && /FBStory/.test(await file('story.js')) && /FBFolk/.test(await file('folk.js')) && (await fetch(BASE + '/race/real/crew-nia.glb')).status === 200 && (await fetch(BASE + '/race/film/crew-nia.jpg')).status === 200 && (await fetch(BASE + '/race/vendor/three/examples/jsm/utils/SkeletonUtils.js')).status === 200, 'both skate runs have a soccer cage and a hoops court to hop off at, and the hub serves both games, their players and the crew', ''); }
  { const r = await fetch(BASE + '/race/radio/gp-punk.m4a', { headers: { range: 'bytes=0-99' } }); ok(/FBSound/.test(await (await fetch(BASE + '/race/sound.js')).text()) && /FBRadio/.test(await (await fetch(BASE + '/race/radio.js')).text()) && r.status === 206 && r.headers.get('content-type') === 'audio/mp4', 'and the sounds, and the radio, whose tracks come in pieces as an iPhone asks', r.status); }
  ok(/FBStorm/.test(await (await fetch(BASE + '/race/storm.js')).text()) && /FBTV/.test(await (await fetch(BASE + '/race/tv.js')).text()), 'and the rain, and the cameras of the replay');
  ok(/FBFronts/.test(await (await fetch(BASE + '/race/fronts.js')).text()) && (await (await fetch(BASE + '/race/real/paris.json')).json()).buildings.length > 500 && (await fetch(BASE + '/race/real/sky-dusk.jpg')).status === 200, 'and the building fronts, another city\'s real buildings, and the evening sky');
  { const tree = await fetch(BASE + '/race/real/tree-street.webp'), things = await fetch(BASE + '/race/real/street.glb'); ok(/FBStreet/.test(await (await fetch(BASE + '/race/street.js')).text()) && tree.status === 200 && tree.headers.get('content-type') === 'image/webp' && tree.headers.get('access-control-allow-origin') === '*' && things.status === 200 && (await fetch(BASE + '/race/real/walls.jpg')).status === 200, 'and the street: its trees, what stands on its pavements, and the surfaces of its walls', [tree.status, things.status]); }
  { // the home screen's films: whole, and in the pieces an iPhone asks for (it plays nothing without them)
    const f = BASE + '/race/film/tokyo-up.mp4', whole = await fetch(f), size = (await whole.arrayBuffer()).byteLength, two = await fetch(f, { headers: { range: 'bytes=0-1' } }), end = await fetch(f, { headers: { range: `bytes=${size - 100}-` } }), past = await fetch(f, { headers: { range: `bytes=${size}-` } });
    ok(/FBHome/.test(await (await fetch(BASE + '/race/home.js')).text()) && whole.status === 200 && whole.headers.get('content-type') === 'video/mp4' && size > 200_000 && whole.headers.get('accept-ranges') === 'bytes', 'the home screen, and the films behind it', [whole.status, size]);
    ok(two.status === 206 && (await two.arrayBuffer()).byteLength === 2 && two.headers.get('content-range') === `bytes 0-1/${size}` && end.status === 206 && (await end.arrayBuffer()).byteLength === 100 && past.status === 416, '   a film is sent in the pieces a phone asks for', [two.status, two.headers.get('content-range'), end.status, past.status]);
    ok((await fetch(BASE + '/race/film/car-tokyo.jpg')).status === 200 && (await fetch(BASE + '/race/film/skate-side.jpg')).headers.get('content-type') === 'image/jpeg', '   and the stills, and the garage\'s pictures'); }
  // the Skate tab stays in the city being looked at (it used to open Philadelphia from anywhere, so San Francisco's run was never found)
  if (playwright) {
    const b = await playwright.chromium.launch(); try {
      const c = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }); await c.addInitScript(() => { try { if (!localStorage.getItem('fbrace.progress')) localStorage.setItem('fbrace.progress', JSON.stringify({ wins: { philadelphia: { bestMs: 90000, pos: 1 } }, rewards: [], receipts: [], car: 'formula' })); } catch { /* private */ } });
      const p = await c.newPage(), at = () => p.evaluate(() => document.querySelector('.fbr-page.on')?.dataset.page || ''), to = async want => { await p.waitForFunction(w => document.querySelector('.fbr-page.on')?.dataset.page === w, want, { timeout: 8000 }).catch(() => {}); return at(); };
      await p.goto(BASE + '/race', { waitUntil: 'domcontentloaded' }); await p.waitForSelector('.fbr-page.on', { timeout: 20000 });
      ok(await to('san-francisco') === 'san-francisco', '   the home screen opens at San Francisco, the next city to win', await at());
      await p.tap('[data-mode="skate"]'); ok(await to('skate-san-francisco') === 'skate-san-francisco', '   Skate from San Francisco opens San Francisco\'s run', await at());
      await p.tap('.fbr-page.on [data-town]:not([aria-pressed="true"])'); ok(await to('skate') === 'skate', '   the other city to skate is one tap away', await at());
      await p.tap('[data-to="1"]'); await to('san-francisco'); await p.tap('.fbr-page.on [data-town]'); ok(await to('skate-san-francisco') === 'skate-san-francisco', '   and the race page has a button for its own run', await at());
    } finally { await b.close(); }
  }
  const three = await fetch(BASE + '/race/vendor/three/build/three.module.js'), addon = await fetch(BASE + '/race/vendor/three/examples/jsm/postprocessing/EffectComposer.js'), addonText = await addon.text();
  ok(three.status === 200 && three.headers.get('access-control-allow-origin') === '*' && /immutable/.test(three.headers.get('cache-control') || ''), 'three.js is served from the hub, to any site, and kept by the browser', three.status);
  ok(addon.status === 200 && !/from\s*['"]three['"]/.test(addonText) && addonText.includes("/race/vendor/three/build/three.module.js"), 'its add-ons name it by this address, so they load on the shop\'s page');
  ok((await fetch(BASE + '/race/vendor/three/package.json')).status === 404 && (await fetch(BASE + '/race/vendor/three/examples/jsm/loaders/FBXLoader.js')).status === 404 && (await fetch(BASE + '/race/vendor/three/build/..%2f..%2fpackage.json')).status === 404, 'and nothing else from that folder is');
  { const J = BASE + '/race/vendor/three/examples/jsm/', un = await fetch(J + 'libs/basis/basis_transcoder.wasm'), all = await Promise.all(['loaders/KTX2Loader.js', 'libs/ktx-parse.module.js', 'libs/zstddec.module.js', 'libs/basis/basis_transcoder.js', 'utils/WorkerPool.js', 'math/ColorSpaces.js'].map(f => fetch(J + f).then(r => r.status))), ground = await fetch(BASE + '/race/real/philadelphia-ground.ktx2'), csp = (await fetch(BASE + '/race')).headers.get('content-security-policy');
    ok(all.every(s => s === 200) && un.headers.get('content-type') === 'application/wasm' && Buffer.from(await un.arrayBuffer()).readUInt32LE(0) === 0x6d736100, 'the piece that unpacks the pictures for the graphics chip comes whole', all);
    ok(ground.headers.get('content-type') === 'image/ktx2' && ground.headers.get('access-control-allow-origin') === '*' && /'wasm-unsafe-eval'/.test(csp) && /worker-src blob:/.test(csp), 'the packed ground is served to the shop, and the hub\'s own page may unpack it', csp); }
  { const rd = await fetch(BASE + '/race/vendor/three/examples/jsm/loaders/GLTFLoader.js'), fig = await fetch(BASE + '/race/real/skater.glb'), bytes = Buffer.from(await fig.arrayBuffer());
    ok(rd.status === 200 && (await rd.text()).includes("from '/race/vendor/three/build/three.module.js'") && fig.status === 200 && /gltf-binary/.test(fig.headers.get('content-type') || '') && bytes.subarray(0, 4).toString() === 'glTF' && fig.headers.get('access-control-allow-origin') === '*', "the skater's model is served, with three.js's reader for it"); }

  // 2. a race is started here, and a finish is believed only on its own ticket
  ok((await R('/v1/public/race/start', { city: 'atlantis', car: 'formula' })).status === 422, 'a race in a city that is not on the calendar is not started');
  const started = await R('/v1/public/race/start', { city: 'paris', car: 'formula' }); ok(started.status === 200 && /^run\./.test(started.json.run), 'starting a race gets a signed ticket', started.status);
  const early = await R('/v1/public/race/finish', { run: started.json.run, city: 'paris', timeMs: 84_000, position: 1 }); ok(early.status === 422 && /not possible/.test(early.json.error), 'a finish seconds after the start, claiming a full lap, is refused', early.json);
  const forged = await R('/v1/public/race/finish', { run: seal('not-the-hub', 'run', { id: crypto.randomUUID(), city: 'paris', car: 'formula', at: Date.now() - 100_000 }), city: 'paris', timeMs: 84_000, position: 1 });
  ok(forged.status === 422 && /not started here/.test(forged.json.error), 'a ticket the hub did not sign is refused', forged.json);
  ok((await R('/v1/public/race/finish', { run: ticket('paris'), city: 'tokyo', timeMs: 84_000, position: 1 })).status === 422, 'a ticket for one city does not finish another');
  ok((await R('/v1/public/race/finish', { run: ticket('paris'), city: 'paris', timeMs: 9_000, position: 1 })).status === 422, 'a lap quicker than the circuit can be driven is refused');
  ok((await R('/v1/public/race/finish', { run: ticket('paris'), city: 'paris', timeMs: 84_000, position: 4 })).json.win === false, 'fourth place is a finish, not a win');

  // 2b. the skate run: a second way to play a city, started and checked by its own rules
  ok(/FBSkate/.test(await (await fetch(BASE + '/race/skate.js')).text()) && /FBRoam/.test(await (await fetch(BASE + '/race/roam.js')).text()) && /FBPads/.test(await (await fetch(BASE + '/race/pads.js')).text()) && /FBChart/.test(await (await fetch(BASE + '/race/chart.js')).text()) && /FBCrowd/.test(await (await fetch(BASE + '/race/crowd.js')).text()) && /FBGreen/.test(await (await fetch(BASE + '/race/green.js')).text()) && /FBFalls/.test(await (await fetch(BASE + '/race/falls.js')).text()) && /FBBar/.test(await (await fetch(BASE + '/race/bar.js')).text()) && (await fetch(BASE + '/race/voices/crew-nia.mp3')).headers.get('content-type') === 'audio/mpeg' && (await fetch(BASE + '/race/voices/bar-lou.mp3')).status === 200 && (await (await fetch(BASE + '/race/voices/voices.json')).json())['walk-ada'].miss0.length === 3 && (await fetch(BASE + '/race/real/walk-ada.glb')).status === 200, 'the skate run, its rules and its buttons are served beside the race');
  ok((await R('/v1/public/race/start', { city: 'paris', mode: 'skate' })).status === 422, 'a city with no skate run does not start one');
  { const sf = await R('/v1/public/race/start', { city: 'san-francisco', mode: 'skate' }), late = seal(HUB, 'run', { id: crypto.randomUUID(), city: 'san-francisco', mode: 'skate', at: Date.now() - 150_000 }); ok(sf.status === 200 && (await R('/v1/public/race/finish', { run: late, city: 'san-francisco', mode: 'skate', score: 45_000, timeMs: 20_000 })).status === 422, 'San Francisco has one, and a time its hill does not allow is refused', sf.status); }
  const sk = await R('/v1/public/race/start', { city: 'philadelphia', mode: 'skate' }), skTicket = (ago = 150_000) => seal(HUB, 'run', { id: crypto.randomUUID(), city: 'philadelphia', mode: 'skate', at: Date.now() - ago });
  ok(sk.status === 200 && /^run\./.test(sk.json.run), 'a skate run in Philadelphia gets a signed ticket', sk.status);
  ok((await R('/v1/public/race/finish', { run: sk.json.run, city: 'philadelphia', mode: 'skate', score: 96_000, timeMs: 110_000 })).status === 422, 'a run handed in seconds after it started is refused');
  ok((await R('/v1/public/race/finish', { run: skTicket(), city: 'philadelphia', score: 5_000_000, timeMs: 110_000 })).status === 422, 'a score no run can reach is refused');
  ok((await R('/v1/public/race/finish', { run: ticket('philadelphia'), city: 'philadelphia', score: 96_000, timeMs: 110_000 })).status === 422, 'a race ticket does not hand in a skate run');
  ok((await R('/v1/public/race/finish', { run: skTicket(), city: 'philadelphia', score: 12_000, timeMs: 110_000 })).json.win === false, 'a run under the score that wins is a finish, not a win');
  const skWon = await R('/v1/public/race/finish', { run: skTicket(), city: 'philadelphia', score: 96_000, timeMs: 110_000 });
  ok(skWon.status === 200 && skWon.json.win === true && /^receipt\./.test(skWon.json.receipt) && !skWon.json.reward, 'a run over it, signed out, comes back as a signed receipt', Object.keys(skWon.json));

  // 3. signed out: the win comes back as a receipt, and nothing is kept or made yet
  const out = await R('/v1/public/race/finish', { run: ticket('paris'), city: 'paris', timeMs: 84_000, position: 2 });
  ok(out.status === 200 && out.json.win === true && /^receipt\./.test(out.json.receipt) && !out.json.reward, 'a podium while signed out comes back as a signed receipt, with no code', Object.keys(out.json));
  const fake = await R('/v1/public/race/finish', { run: ticket('paris'), city: 'paris', timeMs: 84_000, position: 1, customer: customerToken(who, 'guessed-secret') });
  ok(fake.json.receipt && !fake.json.reward, 'a customer token the shop did not sign counts as signed out');
  ok((await R('/v1/public/race/session', { customer: `${who}.1700000000.${'0'.repeat(64)}` })).json.signedIn === false, 'and opens no session');
  ok(sql(`select count(*) from race_players where shopify_customer_id='${who}'`) === '0' && mineIn((await race()).discounts).length === 0, 'so far the hub knows no such player and the store has no code');

  // 4. signing in hands the receipt in: the win is kept, the first code is made for that customer only, and they are told
  const sess = await R('/v1/public/race/session', { customer: me, receipts: [out.json.receipt, 'receipt.junk.junk'] }), first = sess.json.progress?.rewards?.[0];
  ok(sess.json.signedIn === true && sess.json.progress.wins.paris?.pos === 2 && sess.json.progress.wins.paris.bestMs === 84_000, 'signed in, the receipt becomes a kept win', sess.json.progress?.wins);
  ok(first && first.percent === 10 && /^RACE10-[A-Z2-9]{6}$/.test(first.code), 'and the first win earns a 10% code', first);
  let store = await race(), d = mineIn(store.discounts);
  ok(d.length === 1 && d[0].code === first.code && d[0].usageLimit === 1 && d[0].appliesOncePerCustomer === true && d[0].customerGets.value.percentage === 0.1 && d[0].customerGets.items.all === true, 'the store has that code: 10% off one order, used once', d[0]);
  ok(JSON.stringify(d[0].customerSelection) === JSON.stringify({ customers: { add: [gid] } }), 'usable by that customer and nobody else', d[0]?.customerSelection);
  const days = (new Date(d[0].endsAt) - Date.now()) / 86400_000; ok(days > 29.9 && days < 30.1, 'good for 30 days', days);
  let tagged = false; for (let i = 0; i < 30 && !tagged; i++) { tagged = Boolean((await race()).meta[gid]); if (!tagged) await sleep(200); }
  store = await race(); ok((store.tags[gid] || []).includes('city-circuit') && store.tags[gid].includes('city-circuit-10') && store.meta[gid]?.['city_circuit.code'] === first.code && store.meta[gid]['city_circuit.percent'] === '10' && /^\d{4}-\d\d-\d\d$/.test(store.meta[gid]['city_circuit.expires']),
    'and their shop account carries the tags and the code, for the shop\'s own email and text flows', [store.tags[gid], store.meta[gid]]);
  await sleep(400); ok(sql(`select count(*) from race_rewards r join race_players p on p.id=r.player_id where p.shopify_customer_id='${who}' and (r.sent_to is not null or r.sent_at is not null)`) === '0' && (await R('/v1/public/race/session', { customer: me })).json.progress.rewards[0].sent === '', 'this rig has no email service, so the code is not marked as emailed (the email itself is checked in test/race.test.js)');
  const again = await R('/v1/public/race/session', { customer: me, receipts: [out.json.receipt] });
  ok(again.json.progress.rewards.length === 1 && again.json.progress.rewards[0].code === first.code && mineIn((await race()).discounts).length === 1 && sql(`select wins from race_wins w join race_players p on p.id=w.player_id where p.shopify_customer_id='${who}' and w.city='paris'`) === '1', 'handing the same receipt in again counts nothing twice and makes no second code');

  // 5. signed in: a win is kept as it happens; a ticket counts once; the same city again earns nothing new
  const t2 = ticket('paris'), better = await R('/v1/public/race/finish', { run: t2, city: 'paris', timeMs: 80_500, position: 1, customer: me });
  ok(better.json.win && better.json.progress.wins.paris.bestMs === 80_500 && better.json.progress.wins.paris.pos === 1 && better.json.reward === null, 'a quicker win in the same city updates the best time and earns no second code', [better.json.progress?.wins, better.json.reward]);
  const replay = await R('/v1/public/race/finish', { run: t2, city: 'paris', timeMs: 80_500, position: 1, customer: me }); ok(replay.status === 409, 'the same ticket handed in twice is refused', replay.status);
  // 6. the other six cities: nothing more until the seventh, then 20%
  let last = null; for (const city of CITIES.filter(c => c !== 'paris')) { last = await R('/v1/public/race/finish', { run: ticket(city, 200_000), city, timeMs: 150_000, position: 3, customer: me });
    if (city !== 'london') ok(last.json.win && last.json.reward === null && mineIn((await race()).discounts).length === 1, `${city}: the win is kept and no code is made yet`, last.json.reward); }
  ok(Object.keys(last.json.progress.wins).length === 7 && last.json.reward?.percent === 20 && /^RACE20-/.test(last.json.reward.code), 'the seventh city earns the 20% code', last.json.reward);
  d = mineIn((await race()).discounts); ok(d.length === 2 && d[1].customerGets.value.percentage === 0.2 && d[1].usageLimit === 1, 'and the store has it, once', d.length);
  ok(last.json.progress.rewards.map(r => r.percent).join() === '20,10', 'the player sees both codes, the bigger first');
  const more = await R('/v1/public/race/finish', { run: ticket('tokyo'), city: 'tokyo', timeMs: 84_000, position: 1, customer: me }); ok(more.json.reward === null && mineIn((await race()).discounts).length === 2, 'winning again after that makes no third code');

  // 7. the store refuses to make a code (the app lacks the permission): the win is kept, the player is told, and the code is made once it can be
  const who2 = `${Date.now() + 7}`, me2 = customerToken(who2, SHOP), gid2 = `gid://shopify/Customer/${who2}`; await mock('/__mock/race', { refuse: true });
  const stuck = await R('/v1/public/race/finish', { run: ticket('london'), city: 'london', timeMs: 84_000, position: 1, customer: me2 });
  ok(stuck.status === 200 && stuck.json.win && stuck.json.progress.wins.london && !stuck.json.reward && /write_discounts/.test(stuck.json.rewardError || ''), 'when the store refuses, the win is still kept and the reason comes back', [stuck.status, stuck.json.rewardError]);
  ok(sql(`select count(*) from race_rewards r join race_players p on p.id=r.player_id where p.shopify_customer_id='${who2}'`) === '0', 'and no code is recorded that does not exist');
  await mock('/__mock/race', { refuse: false });
  const healed = await R('/v1/public/race/session', { customer: me2 }); ok(healed.json.progress.rewards.length === 1 && healed.json.progress.rewards[0].percent === 10 && (await race()).discounts.filter(x => JSON.stringify(x.customerSelection).includes(gid2)).length === 1, 'the next time they open the game the code is made', healed.json.progress?.rewards);
});

summary(); process.exit(bad ? 1 : 0);
