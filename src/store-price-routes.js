// Staff send a room's wholesale prices to the client's own Shopify store (the store the hub hosts for them). See store-prices.js for the rules.
//   GET  /v1/admin/clients/:id/store-prices?storeId=&projectId=   the room's products beside the store's: the wholesale price of each (by tier),
//                                                                    the store product it goes to (linked or matched by title) and its price there now
//   POST /v1/admin/clients/:id/store-prices { storeId, items: [{ productId, shopifyProductId, tierQuantity? }] }
//                                                                    sets each store product's variants to the wholesale price and keeps the link
//   POST /v1/admin/clients/:id/shopify/connect { shop }             staff connect a store for the room (the client can from their hub too)
import { matchProducts, tierFor, storePrice, variantsToSet, moneyOf, STORE_PRODUCTS, STORE_PRODUCT, SET_PRICES } from './store-prices.js';

const UUID = /^[0-9a-f-]{36}$/i;
// the price the store charges: the tier's wholesale plus its shipping, duties and tariffs per unit (the landed price)
const landedOf = t => Number(t.wholesaleCents) + (Number(t.dutiesCents) || 0);
const GID = /^gid:\/\/shopify\/Product\/\d+$/;

export function registerStorePriceRoutes(app, { pool, authenticate, adminOnly, storeExec, liveStores, storeView, connectStart = null, log = console }) {
  const pre = [authenticate, adminOnly];
  const bad = (reply, error, code = 400) => reply.code(code).send({ error });

  // the store to use: the one asked for (it must be this room's), or the room's only connected store
  async function pick(cid, asked) {
    const all = await liveStores(cid);
    if (asked) { const s = all.find(x => x.id === asked); return s ? { store: s, all } : { error: 'Store not found', status: 404, all }; }
    const live = all.filter(x => x.status === 'connected');
    if (live.length === 1) return { store: live[0], all };
    return { store: null, all, error: all.length ? 'Choose which store to send the prices to' : 'Connect the client\'s Shopify store first', status: 409 };
  }
  const hubProducts = (cid, projectId) => pool.query(`select p.id, p.title, p.project_id, pr.name project_name,
      coalesce((select json_agg(json_build_object('minQuantity', t.min_quantity, 'wholesaleCents', t.wholesale_cents, 'dutiesCents', t.duties_cents) order by t.min_quantity) from price_tiers t where t.product_id=p.id), '[]'::json) tiers
    from products p left join projects pr on pr.id=p.project_id
    where p.client_id=$1 and (pr.id is null or pr.status not in ('archive','archived')) ${projectId ? 'and p.project_id=$2' : ''} order by pr.name nulls last, p.title`, projectId ? [cid, projectId] : [cid]).then(r => r.rows);
  async function storeProducts(exec) {
    const out = []; let after = null;
    for (let page = 0; page < 5; page++) {
      const d = await exec(STORE_PRODUCTS, { after }), c = d?.products; if (!c) break;
      for (const n of c.nodes || []) out.push({ id: n.id, title: n.title, handle: n.handle, status: n.status, variants: n.variants?.nodes || [] });
      if (!c.pageInfo?.hasNextPage) break; after = c.pageInfo.endCursor;
    }
    return out;
  }

  app.get('/v1/admin/clients/:id/store-prices', { preHandler: pre }, async (req, reply) => {
    const cid = String(req.params.id); if (!UUID.test(cid)) return bad(reply, 'Client not found', 404);
    const projectId = UUID.test(String(req.query?.projectId || '')) ? String(req.query.projectId) : null;
    const asked = UUID.test(String(req.query?.storeId || '')) ? String(req.query.storeId) : null;
    const t = await pick(cid, asked), stores = t.all.map(storeView);
    if (!t.store) return { stores, store: null, needsStore: !t.all.length, error: t.error, products: [], storeProducts: [] };
    if (t.store.status !== 'connected') return { stores, store: storeView(t.store), error: `Reconnect ${t.store.shop} first.`, products: [], storeProducts: [] };
    let sp; try { sp = await storeProducts(await storeExec(t.store)); } catch (e) { return bad(reply, `${t.store.shop} could not be read: ${String(e.message).slice(0, 200)}`, e.statusCode || 502); }
    const hub = await hubProducts(cid, projectId), links = (await pool.query('select product_id, shopify_product_id, tier_quantity, price_cents, pushed_at from product_store_links where store_id=$1', [t.store.id])).rows;
    const linkOf = new Map(links.map(l => [l.product_id, l])), byId = new Map(sp.map(s => [s.id, s]));
    const matched = matchProducts(hub.map(h => ({ id: h.id, title: h.title })), sp, links.map(l => ({ productId: l.product_id, shopifyProductId: l.shopify_product_id })));
    const products = hub.map((h, i) => {
      const m = matched[i], s = m.shopifyProductId ? byId.get(m.shopifyProductId) : null, l = linkOf.get(h.id), tier = tierFor(h.tiers, l?.tier_quantity ?? null), now = s ? storePrice(s.variants) : null;
      return { productId: h.id, title: h.title, projectId: h.project_id, projectName: h.project_name || '', tiers: h.tiers.filter(x => Number(x.wholesaleCents) > 0),
        tierQuantity: tier ? tier.minQuantity : null, wholesaleCents: tier ? landedOf(tier) : null,
        store: s ? { id: s.id, title: s.title, status: s.status, variants: s.variants.length, price: now } : null, matchedBy: m.by,
        upToDate: Boolean(s && tier && now && now.minCents === landedOf(tier) && now.maxCents === landedOf(tier)), lastSent: l?.pushed_at ? { at: l.pushed_at, cents: l.price_cents } : null };
    });
    return { stores, store: storeView(t.store), products, storeProducts: sp.map(s => ({ id: s.id, title: s.title, status: s.status })) };
  });

  app.post('/v1/admin/clients/:id/store-prices', { preHandler: pre }, async (req, reply) => {
    const cid = String(req.params.id); if (!UUID.test(cid)) return bad(reply, 'Client not found', 404);
    const asked = UUID.test(String(req.body?.storeId || '')) ? String(req.body.storeId) : null, t = await pick(cid, asked);
    if (!t.store) return bad(reply, t.error, t.status);
    if (t.store.status !== 'connected') return bad(reply, `Reconnect ${t.store.shop} first.`, 409);
    const items = Array.isArray(req.body?.items) ? req.body.items.slice(0, 100) : [];
    if (!items.length) return bad(reply, 'Tick at least one product');
    const hub = new Map((await hubProducts(cid, null)).map(h => [h.id, h]));
    let exec; try { exec = await storeExec(t.store); } catch (e) { return bad(reply, e.message, e.statusCode || 502); }
    const results = [], used = new Set();
    // a store product already linked to another hub product stays with it, unless that product is sent somewhere else in this same request
    const linked = new Map((await pool.query('select product_id, shopify_product_id from product_store_links where store_id=$1', [t.store.id])).rows.map(l => [l.shopify_product_id, l.product_id]));
    const moving = new Map(items.map(i => [String(i.productId || ''), String(i.shopifyProductId || '')]));
    for (const it of items) {
      const h = hub.get(String(it.productId || '')), sid = String(it.shopifyProductId || '');
      const fail = error => results.push({ productId: it.productId, title: h?.title || '', ok: false, error });
      if (!h) { fail('Not a product in this room'); continue; }
      if (!GID.test(sid)) { fail('Choose the product in the store'); continue; }
      if (used.has(sid)) { fail('Two products cannot go to the same store product'); continue; }
      const owner = linked.get(sid); if (owner && owner !== h.id && (!moving.has(owner) || moving.get(owner) === sid)) { fail(`That store product is already ${hub.get(owner)?.title || 'another product'}'s: choose another, or change that one first`); continue; }
      const tier = tierFor(h.tiers, it.tierQuantity ?? null); if (!tier) { fail('No wholesale price on the hub yet (Spec & pricing)'); continue; }
      const cents = landedOf(tier);
      try {
        const p = (await exec(STORE_PRODUCT, { id: sid }))?.product; if (!p) { fail('That product is no longer in the store'); continue; }
        const change = variantsToSet(p.variants?.nodes || [], cents);
        if (change.length) {
          const r = (await exec(SET_PRICES, { productId: sid, variants: change }))?.productVariantsBulkUpdate;
          if (r?.userErrors?.length) { fail(r.userErrors.map(e => e.message).join('; ')); continue; }
        }
        used.add(sid);
        await pool.query(`insert into product_store_links(product_id, store_id, shopify_product_id, tier_quantity, price_cents, pushed_at, pushed_by) values($1,$2,$3,$4,$5,now(),$6)
          on conflict (product_id, store_id) do update set shopify_product_id=excluded.shopify_product_id, tier_quantity=excluded.tier_quantity, price_cents=excluded.price_cents, pushed_at=now(), pushed_by=excluded.pushed_by`,
          [h.id, t.store.id, sid, tier.minQuantity, cents, req.auth.sub]);
        await pool.query(`insert into activities(client_id, product_id, actor_id, type, summary, metadata) values($1,$2,$3,'product',$4,$5)`,
          [cid, h.id, req.auth.sub, `Wholesale price $${moneyOf(cents)} sent to ${t.store.shop_name || t.store.shop} (${p.title})`, { storeId: t.store.id, shopifyProductId: sid, cents, tierQuantity: tier.minQuantity, variants: change.length }]).catch(() => {});
        results.push({ productId: h.id, title: h.title, ok: true, cents, tierQuantity: tier.minQuantity, storeTitle: p.title, variants: (p.variants?.nodes || []).length, changed: change.length });
      } catch (e) { log.warn?.({ err: String(e.message).slice(0, 200), productId: h.id }, 'a price could not be sent to the store'); fail(String(e.message).slice(0, 200)); }
    }
    return { store: storeView(t.store), sent: results.filter(r => r.ok).length, results };
  });

  // Staff connect a store for a room the hub hosts it for: the same install as the client's own (a single-use state, Shopify's signed callback),
  // and the callback brings staff back to the room in the console.
  if (connectStart) app.post('/v1/admin/clients/:id/shopify/connect', { preHandler: pre }, async (req, reply) => {
    const cid = String(req.params.id); if (!UUID.test(cid)) return bad(reply, 'Client not found', 404);
    if (!(await pool.query('select 1 from clients where id=$1', [cid])).rowCount) return bad(reply, 'Client not found', 404);
    const out = await connectStart(req, cid); if (out.error) return bad(reply, out.error, out.status || 400);
    return out;
  });
}
