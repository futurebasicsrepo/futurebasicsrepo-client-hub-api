// A stand-in for the Shopify Admin API, for the journeys only: the parts the payment sync and the Platform page read, plus a few controls
// to put orders in the "store" and to make it fail. Started by run.sh; the server under test points at it with SHOPIFY_API_ORIGIN.
import http from 'node:http';
const port = Number(process.argv[2] || 3126);
const orders = [], products = new Map(), state = { failing: false, n: 1000 }, drafts = new Map(); // draft orders: the Money payment links
// Merchant stores (tokens from the authorization-code install) each get their own catalogue; the server's own token keeps the main one.
const stores = new Map(), revoked = new Set(), hooks = new Map();
// a token "mock-merchant-x~2" is a reconnect of the same store as "mock-merchant-x": the catalogue is the store's, not the token's
const pmap = tok => { const k = String(tok).split('~')[0]; return String(tok).startsWith('mock-merchant-') ? (stores.get(k) || stores.set(k, new Map()).get(k)) : products; };
const allMaps = () => [products, ...stores.values()];
const read = req => new Promise(r => { let b = ''; req.on('data', c => b += c); req.on('end', () => r(b)); });
const send = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
const customerIdFor = email => `gid://shopify/Customer/${[...email].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 1_000_000, 7)}`;
const shape = o => ({ id: o.id, name: o.name, createdAt: o.createdAt, processedAt: o.processedAt, updatedAt: o.updatedAt, displayFinancialStatus: 'PAID', email: o.email, tags: o.tags,
  totalPriceSet: { shopMoney: { amount: o.amount.toFixed(2), currencyCode: 'USD' } }, customer: { id: o.customerId, email: o.email }, lineItems: { nodes: [{ title: o.title, product: o.productGid ? { id: o.productGid } : null, customAttributes: o.attrs }] } });

http.createServer(async (req, res) => {
  const url = req.url.split('?')[0], body = await read(req);
  if (url === '/admin/oauth/access_token') {
    if (body.trim().startsWith('{')) { // the install: authorization code → offline token for that store
      const x = JSON.parse(body); if (!x.code || /^bad/.test(x.code)) return send(res, 400, { error: 'invalid_request', error_description: 'The authorization code was not valid' });
      return send(res, 200, { access_token: `mock-merchant-${x.code}`, scope: /^noscope/.test(x.code) ? 'read_products' : 'read_products,write_products' });
    }
    return send(res, 200, { access_token: 'mock-token', scope: 'read_orders', expires_in: 86399 });
  }
  if (url === '/__mock/revoke' && req.method === 'POST') { revoked.add(JSON.parse(body || '{}').token); return send(res, 200, { ok: true }); }
  if (url === '/__mock/webhooks') return send(res, 200, { hooks: Object.fromEntries(hooks) });
  if (url === '/__mock/orders' && req.method === 'POST') {
    const x = JSON.parse(body || '{}'), now = x.updatedAt || new Date().toISOString(), n = ++state.n, email = String(x.email || '').toLowerCase();
    const o = { id: `gid://shopify/Order/${n}`, name: `#${n}`, createdAt: now, processedAt: now, updatedAt: now, email, amount: Number(x.amount ?? 48), tags: x.tags || (x.productId ? ['future-basics-client-hub', 'fb-tech-pack'] : []),
      customerId: x.customerId || customerIdFor(email), title: x.title || (x.productId ? 'Tech pack from a photo' : 'Store order'), productGid: x.productGid || '',
      attrs: x.productId ? [{ key: 'Product', value: x.productTitle || 'Layer runner' }, { key: 'Tech pack', value: `http://127.0.0.1:${x.hubPort || 3127}/tech-packs/${x.productId}` }] : [] };
    orders.push(o); return send(res, 201, shape(o));
  }
  if (url === '/__mock/draft-paid' && req.method === 'POST') { const x = JSON.parse(body || '{}'), d = [...drafts.values()].find(y => y.id === x.id || y.name === x.name); if (!d) return send(res, 404, { error: 'no such draft' }); d.paid = x.paid !== false; d.financial = x.financial || 'PAID'; d.paidAt = x.paidAt || new Date().toISOString(); if (x.amount != null) d.collected = Number(x.amount); /* amount: what the order collected, when the draft was changed in the store before it was paid (a deposit of half) */ d.updatedAt = new Date().toISOString(); return send(res, 200, d); } // financial: 'PENDING' completes the draft with the money still owing
  if (url === '/__mock/payouts' && req.method === 'POST') { // the store's Shopify Payments: { payouts: [..], deny: bool, noAccount: bool }
    const x = JSON.parse(body || '{}'); if (x.payouts) state.payouts = x.payouts; if ('deny' in x) state.denyPayouts = x.deny === true; if ('noAccount' in x) state.noPayoutsAccount = x.noAccount === true; return send(res, 200, { payouts: (state.payouts || []).length });
  }
  if (url === '/__mock/drafts') return send(res, 200, { drafts: [...drafts.values()] });
  if (url === '/__mock/race') { if (req.method === 'POST') { state.refuseDiscounts = JSON.parse(body || '{}').refuse === true; } return send(res, 200, { discounts: state.discounts || [], tags: state.raceTags || {}, meta: state.raceMeta || {}, refusing: Boolean(state.refuseDiscounts) }); }
  // products already in a merchant's store (made in its own admin): { token, products: [{ title, prices: ['24.00', ..] }] } → their ids
  if (url === '/__mock/merchant-seed' && req.method === 'POST') { const x = JSON.parse(body || '{}'), M = pmap(x.token), made = [];
    for (const q of x.products || []) { const id = `gid://shopify/Product/${++state.n}`; M.set(id, { id, title: q.title, handle: String(q.title).toLowerCase().replace(/[^a-z0-9]+/g, '-'), status: q.status || 'ACTIVE', minimum: q.minimum ?? null, inventory: q.inventory ?? null, variants: (q.prices || ['1.00']).map(pr => ({ id: `gid://shopify/ProductVariant/${++state.n}`, price: pr, selectedOptions: [], inventoryItem: {} })) }); made.push(id); }
    return send(res, 201, { ids: made }); }
  // orders placed in a merchant's store (its employees): { token, orders: [{ lines: [{ productId, quantity }], cancelled?, createdAt?, failRefund? }] }
  if (url === '/__mock/merchant-orders' && req.method === 'POST') { const x = JSON.parse(body || '{}'), M = pmap(x.token); state.mOrders = state.mOrders || new Map(); const list = state.mOrders.get(x.token) || []; const made = [];
    for (const q of x.orders || []) { const n = ++state.n; const o = { id: `gid://shopify/Order/${n}`, name: `#M${n}`, createdAt: q.createdAt || new Date().toISOString(), cancelledAt: q.cancelled ? new Date().toISOString() : null, failRefund: q.failRefund === true, refunds: [], sourceName: q.source || 'web', tags: q.tags || [], location: q.location || null, test: q.test === true,
      lines: (q.lines || []).map(l => { const p = M.get(l.productId); return { id: `gid://shopify/LineItem/${++state.n}`, productId: l.productId, quantity: l.quantity, current: l.quantity - (l.returned || 0), variantTitle: l.size || null, price: Number(p?.variants?.[0]?.price || 0) }; }) };
      list.push(o); made.push(o.name); }
    state.mOrders.set(x.token, list); return send(res, 201, { orders: made }); }
  if (url === '/__mock/merchant-refunds') { const tok = new URL(req.url, 'http://x').searchParams.get('token') || ''; return send(res, 200, { refunds: ((state.mOrders || new Map()).get(tok) || []).flatMap(o => o.refunds.map(r => ({ order: o.name, ...r }))) }); }
  if (url === '/__mock/fail' && req.method === 'POST') { state.failing = JSON.parse(body || '{}').on === true; return send(res, 200, { failing: state.failing }); }
  if (url === '/__mock/state') return send(res, 200, { orders: orders.length, failing: state.failing });
  if (url === '/__mock/products') { const tok = new URL(req.url, 'http://x').searchParams.get('token') || ''; return send(res, 200, { products: [...(tok ? pmap(tok) : products).values()] }); }
  if (url === '/__mock/product-edit' && req.method === 'POST') { // the merchant changes things in the store: { id, price?, title?, addVariant? }
    const x = JSON.parse(body || '{}'), p = allMaps().map(m => m.get(x.id)).find(Boolean); if (!p) return send(res, 404, { error: 'no such product' });
    if (x.title) p.title = x.title; if (x.price) p.variants.forEach(v => { v.price = x.price; }); if (x.addVariant) p.variants.push({ id: `gid://shopify/ProductVariant/${++state.n}`, sku: x.addVariant, price: '1.00', selectedOptions: [], inventoryItem: {} });
    return send(res, 200, p);
  }
  if (!url.endsWith('/graphql.json')) return send(res, 404, { error: 'not found' });
  const tokenHeader = String(req.headers['x-shopify-access-token'] || ''), P = pmap(tokenHeader);
  if (revoked.has(tokenHeader)) return send(res, 401, { errors: 'Invalid API key or access token' });
  if (state.failing) return send(res, 500, { errors: [{ message: 'mock outage' }] });
  const { query = '', variables = {} } = JSON.parse(body || '{}'), name = (query.match(/(?:query|mutation)\s+(\w+)/) || [])[1] || '';
  if (name === 'CreateClientDraftOrder') {
    const inp = variables.input || {}, line = (inp.lineItems || [])[0] || {}, n = ++state.n, amt = Number(line.originalUnitPriceWithCurrency?.amount || 0);
    // total: every line at its quantity, less a fixed discount: what the store's order comes to when the draft is paid as it was made (amount is the first line's price, which the older checks read)
    const total = Math.max(0, (inp.lineItems || []).reduce((t, l) => t + Number(l.quantity || 1) * Number(l.originalUnitPriceWithCurrency?.amount ?? l.priceOverride?.amount ?? 0), 0) - (inp.appliedDiscount?.valueType === 'FIXED_AMOUNT' ? Number(inp.appliedDiscount.value || 0) : 0));
    const d = { id: `gid://shopify/DraftOrder/${n}`, name: `#D${n}`, invoiceUrl: `https://mock.myshopify.com/invoices/${n}abc`, status: 'OPEN', paid: false, updatedAt: new Date().toISOString(), amount: amt, total, title: line.title, email: inp.email || '', tags: inp.tags || [] };
    drafts.set(d.id, d); return send(res, 200, { data: { draftOrderCreate: { draftOrder: { id: d.id, name: d.name, invoiceUrl: d.invoiceUrl, status: d.status, totalPriceSet: { shopMoney: { amount: amt.toFixed(2), currencyCode: 'USD' } } }, userErrors: [] } } });
  }
  if (name === 'SyncDraftOrderStatus') {
    const d = drafts.get(variables.id); if (!d) return send(res, 200, { data: { draftOrder: null } });
    const total = { shopMoney: { amount: d.amount.toFixed(2), currencyCode: 'USD' } }, orderTotal = { shopMoney: { amount: Number(d.collected ?? d.total ?? d.amount).toFixed(2), currencyCode: 'USD' } };
    return send(res, 200, { data: { draftOrder: { id: d.id, name: d.name, invoiceUrl: d.invoiceUrl, status: d.paid ? 'COMPLETED' : 'OPEN', updatedAt: d.updatedAt, totalPriceSet: total, order: d.paid ? { id: `gid://shopify/Order/${d.id.split('/').pop()}`, name: `#P${d.id.split('/').pop()}`, processedAt: d.paidAt || d.updatedAt, displayFinancialStatus: d.financial || 'PAID', displayFulfillmentStatus: 'UNFULFILLED', totalPriceSet: orderTotal } : null } } });
  }
  // City Circuit's rewards (src/race-routes.js): a discount code for one customer, their tags and metafields, and their email address
  if (name === 'RaceDiscountCreate') { const x = variables.d || {}; state.discounts = state.discounts || []; if (state.refuseDiscounts) return send(res, 200, { data: { discountCodeBasicCreate: { codeDiscountNode: null, userErrors: [{ field: ['basicCodeDiscount'], message: 'Access denied for discountCodeBasicCreate field. Required access: `write_discounts` access scope.', code: 'ACCESS_DENIED' }] } } });
    const id = `gid://shopify/DiscountCodeNode/${++state.n}`; state.discounts.push({ id, ...x }); return send(res, 200, { data: { discountCodeBasicCreate: { codeDiscountNode: { id }, userErrors: [] } } }); }
  if (name === 'RaceTags') { state.raceTags = state.raceTags || {}; state.raceTags[variables.id] = [...new Set([...(state.raceTags[variables.id] || []), ...variables.tags])]; return send(res, 200, { data: { tagsAdd: { userErrors: [] } } }); }
  if (name === 'RaceMetafields') { state.raceMeta = state.raceMeta || {}; for (const m of variables.m) (state.raceMeta[m.ownerId] = state.raceMeta[m.ownerId] || {})[`${m.namespace}.${m.key}`] = m.value; return send(res, 200, { data: { metafieldsSet: { userErrors: [] } } }); }
  if (name === 'RaceCustomer') return send(res, 200, { data: { customer: { id: variables.id, displayName: 'Race Winner', defaultEmailAddress: { emailAddress: `racer-${variables.id.split('/').pop()}@chaos.test` } } } });
  if (name === 'MoneyPayouts') {
    if (state.denyPayouts) return send(res, 200, { data: { shopifyPaymentsAccount: null }, errors: [{ message: 'Access denied for shopifyPaymentsAccount field. Required access: the `read_shopify_payments` or the `read_shopify_payments_accounts` access scope.' }] });
    if (state.noPayoutsAccount) return send(res, 200, { data: { shopifyPaymentsAccount: null } });
    const all = state.payouts || [], from = Number(variables.after || 0), page = all.slice(from, from + 50), more = from + 50 < all.length;
    return send(res, 200, { data: { shopifyPaymentsAccount: { payouts: { nodes: page, pageInfo: { hasNextPage: more, endCursor: more ? String(from + 50) : null } } } } });
  }
  if (name === 'PackShopInfo') return send(res, 200, { data: { shop: { name: 'Mock Merchant Store', myshopifyDomain: 'merchant.myshopify.com', currencyCode: 'USD' }, currentAppInstallation: { accessScopes: [{ handle: 'read_products' }, { handle: 'write_products' }] } } });
  if (name === 'PackAppUninstalledWebhook') { hooks.set(tokenHeader, variables.uri); return send(res, 200, { data: { webhookSubscriptionCreate: { webhookSubscription: { id: 'gid://shopify/WebhookSubscription/1' }, userErrors: [] } } }); }
  if (name === 'ClientHubConnection') return send(res, 200, { data: { shop: { name: 'Mock Store', myshopifyDomain: 'mock.myshopify.com' } } });
  if (name === 'ClientHubScopes') return send(res, 200, { data: { currentAppInstallation: { accessScopes: ['read_products', 'write_products', 'read_inventory', 'read_customers', 'write_draft_orders', 'read_draft_orders', 'read_orders'].map(handle => ({ handle })) } } });
  if (name === 'PaidOrders') {
    const since = (String(variables.query || '').match(/updated_at:>='([^']+)'/) || [])[1] || '1970-01-01', from = Number(variables.after || 0);
    const all = orders.filter(o => o.updatedAt >= since).sort((a, b) => a.updatedAt.localeCompare(b.updatedAt)), page = all.slice(from, from + 50), more = from + 50 < all.length;
    return send(res, 200, { data: { orders: { pageInfo: { hasNextPage: more, endCursor: more ? String(from + 50) : null }, nodes: page.map(shape) } } });
  }
  if (name === 'SyncClientCustomer') {
    const mine = orders.filter(o => o.customerId === variables.id);
    if (!mine.length) return send(res, 200, { data: { customer: null } });
    return send(res, 200, { data: { customer: { id: variables.id, displayName: mine[0].email, firstName: '', lastName: '', numberOfOrders: String(mine.length), defaultEmailAddress: { emailAddress: mine[0].email }, defaultPhoneNumber: null, amountSpent: { amount: mine.reduce((a, o) => a + o.amount, 0).toFixed(2), currencyCode: 'USD' }, defaultAddress: null } } });
  }
  if (name === 'ClientCustomerByEmail') {
    const email = (String(variables.query || '').match(/"([^"]+)"/) || [])[1] || '', hit = orders.find(o => o.email === email.toLowerCase());
    return send(res, 200, { data: { customers: { nodes: hit ? [{ id: hit.customerId, email: hit.email, displayName: hit.email }] : [] } } });
  }
  // ---- a store's products and their prices: what Shopify prices (store-prices.js) reads and sets ----
  if (name === 'StorePricesProducts') return send(res, 200, { data: { products: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [...P.values()].map(p => ({ id: p.id, title: p.title, handle: p.handle, status: p.status, variants: { nodes: p.variants.map(v => ({ id: v.id, price: v.price })) } })) } } });
  if (name === 'StorePricesProduct') { const p = P.get(variables.id); return send(res, 200, { data: { product: p ? { id: p.id, title: p.title, variants: { nodes: p.variants.map(v => ({ id: v.id, price: v.price })) } } : null } }); }
  if (name === 'StorePricesVariantsUpdate') { const p = P.get(variables.productId); if (!p) return send(res, 200, { data: { productVariantsBulkUpdate: { productVariants: null, userErrors: [{ field: ['productId'], message: 'Product does not exist' }] } } });
    state.priceCalls = (state.priceCalls || 0) + 1; for (const v of variables.variants) { const t = p.variants.find(y => y.id === v.id); if (t) t.price = v.price; }
    return send(res, 200, { data: { productVariantsBulkUpdate: { productVariants: p.variants.map(v => ({ id: v.id, price: v.price })), userErrors: [] } } }); }
  // ---- minimum runs (store-runs.js): products with their minimum, the window's orders, refunds of a product not made ----
  const mOrders = () => ((state.mOrders || new Map()).get(tokenHeader) || []);
  const lineOut = l => ({ id: l.id, quantity: l.quantity, currentQuantity: l.current, refundableQuantity: l.current, product: l.productId ? { id: l.productId } : null });
  if (name === 'StoreRunProducts') return send(res, 200, { data: { products: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [...P.values()].map(p => ({ id: p.id, title: p.title, status: p.status, minimum: p.minimum != null ? { value: String(p.minimum) } : null, variants: { nodes: p.variants.slice(0, 1).map(v => ({ price: v.price })) } })) } } });
  if (name === 'StoreRunOrders') { const m = String(variables.q || '').match(/created_at:>='([^']+)' created_at:<='([^']+)'/) || []; state.runQueries = (state.runQueries || 0) + 1;
    const nodes = mOrders().filter(o => (!m[1] || o.createdAt >= m[1]) && (!m[2] || o.createdAt <= m[2])).map(o => ({ id: o.id, name: o.name, createdAt: o.createdAt, cancelledAt: o.cancelledAt, lineItems: { nodes: o.lines.map(lineOut) } }));
    return send(res, 200, { data: { orders: { pageInfo: { hasNextPage: false, endCursor: null }, nodes } } }); }
  // ---- sales for line planning (lab-sales.js): a page of orders at a time, with no customer on them ----
  if (name === 'LabSales') { state.salesQueries = (state.salesQueries || 0) + 1; const since = (String(variables.q || '').match(/created_at:>=(\S+)/) || [])[1] || '', all = mOrders().filter(o => o.createdAt.slice(0, 10) >= since), from = Number(variables.after || 0), page = all.slice(from, from + variables.first), more = from + variables.first < all.length;
    return send(res, 200, { data: { orders: { pageInfo: { hasNextPage: more, endCursor: more ? String(from + variables.first) : null }, nodes: page.map(o => ({ createdAt: o.createdAt, cancelledAt: o.cancelledAt, test: o.test, sourceName: o.sourceName, tags: o.tags, retailLocation: o.location ? { name: o.location } : null,
      lineItems: { nodes: o.lines.map(l => ({ title: P.get(l.productId)?.title || 'Unknown', variantTitle: l.variantTitle, quantity: l.quantity, currentQuantity: l.current, isGiftCard: false, discountedTotalSet: { shopMoney: { amount: (l.price * l.quantity).toFixed(2) } }, product: { productType: '' } })) } })) } } }); }
  if (name === 'LabStock') return send(res, 200, { data: { products: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [...P.values()].map(p => ({ title: p.title, productType: '', totalInventory: p.inventory ?? 0, tracksInventory: p.inventory != null })) } } });
  if (name === 'StoreRunRefundPlan') { const o = mOrders().find(y => y.id === variables.id); if (!o) return send(res, 200, { data: { order: null } });
    const amt = (variables.lines || []).reduce((a, l) => { const li = o.lines.find(y => y.id === l.lineItemId); return a + (li ? li.price * l.quantity : 0); }, 0).toFixed(2);
    return send(res, 200, { data: { order: { id: o.id, name: o.name, suggestedRefund: { amountSet: { shopMoney: { amount: amt, currencyCode: 'USD' } }, suggestedTransactions: [{ gateway: 'shopify_payments', kind: 'SUGGESTED_REFUND', amountSet: { shopMoney: { amount: amt, currencyCode: 'USD' } }, parentTransaction: { id: `gid://shopify/OrderTransaction/${o.id.split('/').pop()}` } }] } } } }); }
  if (name === 'StoreRunRefund') { const inp = variables.input || {}, o = mOrders().find(y => y.id === inp.orderId);
    if (!/@idempotent\(key: \$key\)/.test(query) || !variables.key) return send(res, 200, { errors: [{ message: 'The @idempotent directive is required for this mutation.' }] });
    if (!o) return send(res, 200, { data: { refundCreate: { refund: null, userErrors: [{ field: ['orderId'], message: 'Order does not exist' }] } } });
    if (o.failRefund) return send(res, 200, { data: { refundCreate: { refund: null, userErrors: [{ field: ['transactions'], message: 'Refund amount exceeds the refundable amount' }] } } });
    let total = 0; for (const l of inp.refundLineItems || []) { const li = o.lines.find(y => y.id === l.lineItemId); if (li) { const q = Math.min(li.current, l.quantity); li.current -= q; total += q * li.price; } }
    const amount = (inp.transactions || []).reduce((a, t) => a + Number(t.amount), 0) || total;
    o.refunds.push({ amount: amount.toFixed(2), notify: inp.notify === true, note: inp.note || '', lines: (inp.refundLineItems || []).length });
    return send(res, 200, { data: { refundCreate: { refund: { id: `gid://shopify/Refund/${++state.n}`, totalRefundedSet: { shopMoney: { amount: amount.toFixed(2) } } }, userErrors: [] } } }); }
  // ---- products: the parts the tech pack export uses ----
  const vOut = v => ({ id: v.id, sku: v.sku, selectedOptions: v.selectedOptions });
  const optsOf = vals => (vals || []).map(o => ({ name: o.optionName, value: o.name }));
  if (name === 'ExportPackProductSet' || name === 'PushBuildProduct') {
    const i = variables.input, id = `gid://shopify/Product/${++state.n}`;
    if (!i.title) return send(res, 200, { data: { productSet: { product: null, userErrors: [{ field: ['input', 'title'], message: 'Title can\'t be blank', code: 'BLANK' }] } } });
    const p = { id, handle: String(i.title).toLowerCase().replace(/[^a-z0-9]+/g, '-'), status: i.status || 'DRAFT', title: i.title, descriptionHtml: i.descriptionHtml, vendor: i.vendor, productType: i.productType, tags: i.tags, options: i.productOptions || [], metafields: i.metafields || [], files: i.files || [],
      variants: (i.variants || []).map(v => ({ id: `gid://shopify/ProductVariant/${++state.n}`, sku: v.sku, price: v.price, compareAtPrice: v.compareAtPrice, barcode: v.barcode, inventoryItem: v.inventoryItem || {}, selectedOptions: optsOf(v.optionValues) })) };
    P.set(id, p); return send(res, 200, { data: { productSet: { product: { id, handle: p.handle, status: p.status, variants: { nodes: p.variants.map(vOut) } }, userErrors: [] } } });
  }
  if (name === 'PackProductVariants') { const p = P.get(variables.id); return send(res, 200, { data: { product: p ? { id: p.id, handle: p.handle, status: p.status, variants: { nodes: p.variants.map(vOut) } } : null } }); }
  if (name === 'ExportPackProductUpdate') { const x = variables.product, p = P.get(x.id); if (!p) return send(res, 200, { data: { productUpdate: { product: null, userErrors: [{ field: ['id'], message: 'Product not found' }] } } });
    for (const k of ['title', 'descriptionHtml', 'tags', 'status', 'vendor']) if (k in x) p[k] = x[k]; for (const m of x.metafields || []) { const at = p.metafields.findIndex(y => y.namespace === m.namespace && y.key === m.key); if (at >= 0) p.metafields[at] = m; else p.metafields.push(m); }
    return send(res, 200, { data: { productUpdate: { product: { id: p.id, handle: p.handle, status: p.status }, userErrors: [] } } }); }
  if (name === 'ExportPackVariantsUpdate') { const p = P.get(variables.productId); for (const v of variables.variants) { const t = p.variants.find(y => y.id === v.id); if (!t) continue; if (v.price) t.price = v.price; if (v.compareAtPrice) t.compareAtPrice = v.compareAtPrice; if ('barcode' in v) t.barcode = v.barcode; t.inventoryItem = { ...t.inventoryItem, ...(v.inventoryItem || {}) }; }
    return send(res, 200, { data: { productVariantsBulkUpdate: { productVariants: [], userErrors: [] } } }); }
  if (name === 'ExportPackVariantsCreate') { const p = P.get(variables.productId); for (const v of variables.variants) p.variants.push({ id: `gid://shopify/ProductVariant/${++state.n}`, sku: v.inventoryItem && v.inventoryItem.sku, price: v.price, barcode: v.barcode, inventoryItem: v.inventoryItem || {}, selectedOptions: optsOf(v.optionValues) });
    return send(res, 200, { data: { productVariantsBulkCreate: { productVariants: [], userErrors: [] } } }); }
  return send(res, 200, { data: {} });
}).listen(port, '127.0.0.1');
