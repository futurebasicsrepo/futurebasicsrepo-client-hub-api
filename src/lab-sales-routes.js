// A room's sales, for line planning (the rules and the reading are in src/lab-sales.js). A client sees and changes only their own room's; staff
// name the room (?client=<id>), or none for Future Basics' own. Only totals are kept: units and revenue a product, a channel and a month.
//   GET    /v1/lab/sales?client=            what is held for the room: each file or store read, what sold, and the stores that can be read
//   POST   /v1/lab/sales/upload             { text, name, channel, client }: a CSV export, added to the room's sales
//   POST   /v1/lab/sales/shopify            { storeId, months, client }: the orders of a connected Shopify store, replacing the last read of it
//   DELETE /v1/lab/sales/imports/:id        takes one file or read back out
import { pieceArt } from './lab-plan-art.js';
import { CHANNELS, CHANNEL_IDS, parseSalesCsv, shopifyOrdersToRows, salesRead, SHOPIFY_SALES_QUERY, MAX_ROWS } from './lab-sales.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const clip = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
export const MAX_ORDER_PAGES = 150, PAGE = 20; // one read looks at up to 3,000 orders

// the room's totals, as src/lab-sales.js reads them (also used when the assistant drafts a plan)
export async function salesRows(pool, clientId) {
  return (await pool.query(`select product, category, channel, period, units, revenue_cents from lab_sales where client_id is not distinct from $1`, [clientId || null])).rows
    .map(r => ({ product: r.product, category: r.category, channel: r.channel, period: r.period, units: r.units, revenueCents: Number(r.revenue_cents) }));
}

export function registerLabSalesRoutes(app, { pool, authenticate, adminOnly, lab = null, liveStores = async () => [], storeExec = null, ownStore = null, log = console }) {
  const pre = [authenticate, adminOnly], bad = (reply, error, code = 422) => reply.code(code).send({ error });
  const own = req => lab?.scope?.(req) || null;
  const actorOf = req => (UUID.test(String(req.auth?.sub || '')) ? req.auth.sub : null);
  // the room a request is about: a client's own, always; for staff the one they name, or Future Basics' own (null)
  const roomOf = (req, named) => { const mine = own(req); if (mine) return mine; const v = String(named ?? req.query?.client ?? ''); return UUID.test(v) ? v : null; };
  const importShape = r => ({ id: r.id, source: r.source, label: r.label, rows: r.rows, units: r.units, revenueCents: Number(r.revenue_cents), from: r.period_from, to: r.period_to, note: r.note, createdAt: r.created_at });

  // each best seller with the small line drawing its kind of piece starts as (the same drawings a plan's tile shows)
  const withArt = read => ({ ...read, top: read.top.map(p => ({ ...p, art: pieceArt({ name: p.product, category: p.category }) })) });
  async function state(clientId, req) {
    const [imports, rows, room] = await Promise.all([
      pool.query(`select * from lab_sales_imports where client_id is not distinct from $1 order by created_at desc`, [clientId]),
      salesRows(pool, clientId),
      clientId ? pool.query('select id, name from clients where id=$1', [clientId]) : { rows: [] }]);
    const stores = clientId ? (await liveStores(clientId).catch(() => [])).filter(s => s.status === 'connected').map(s => ({ id: s.id, shop: s.shop, name: s.shop_name || s.shop }))
      : ownStore && !own(req) ? [{ id: 'own', shop: ownStore.shop, name: ownStore.shop }] : [];
    return { room: room.rows[0] || null, channels: CHANNELS, imports: imports.rows.map(importShape), read: rows.length ? withArt(salesRead(rows)) : null, shopify: stores };
  }
  async function keep(clientId, source, label, rows, note, by) {
    const units = rows.reduce((n, r) => n + r.units, 0), revenue = rows.reduce((n, r) => n + r.revenueCents, 0), periods = rows.map(r => r.period).filter(Boolean).sort();
    const db = await pool.connect();
    try {
      await db.query('begin');
      if (source === 'shopify') await db.query(`delete from lab_sales_imports where client_id is not distinct from $1 and source='shopify' and label=$2`, [clientId, label]); // a fresh read of a store replaces the last, so nothing is counted twice
      const imp = (await db.query(`insert into lab_sales_imports(client_id,source,label,rows,units,revenue_cents,period_from,period_to,note,created_by) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning *`,
        [clientId, source, label, rows.length, units, revenue, periods[0] || null, periods[periods.length - 1] || null, note, by])).rows[0];
      for (let i = 0; i < rows.length; i += 1000) { const part = rows.slice(i, i + 1000);
        await db.query(`insert into lab_sales(import_id,client_id,product,category,channel,period,units,revenue_cents) select $1,$2,* from unnest($3::text[],$4::text[],$5::text[],$6::text[],$7::int[],$8::bigint[])`,
          [imp.id, clientId, part.map(r => r.product), part.map(r => r.category), part.map(r => r.channel), part.map(r => r.period), part.map(r => r.units), part.map(r => r.revenueCents)]); }
      await db.query('commit'); return importShape(imp);
    } catch (e) { await db.query('rollback').catch(() => {}); throw e; } finally { db.release(); }
  }

  app.get('/v1/lab/sales', { preHandler: pre }, async req => state(roomOf(req), req));

  app.post('/v1/lab/sales/upload', { preHandler: pre, bodyLimit: 25_000_000 }, async (req, reply) => {
    const b = req.body || {}, text = typeof b.text === 'string' ? b.text : '';
    if (!text.trim()) return bad(reply, 'Choose a CSV file of sales first.');
    if (/^PK\u0003\u0004/.test(text) || /^\uFFFD?PK/.test(text.slice(0, 4))) return bad(reply, 'That is an Excel workbook. Save it as CSV (File, Save as, CSV) and upload that.');
    const out = parseSalesCsv(text, { channel: CHANNEL_IDS.includes(b.channel) ? b.channel : '' });
    if (!out.ok) return bad(reply, out.error);
    const clientId = roomOf(req, b.client), note = [`${out.read} rows read`, out.skipped ? `${out.skipped} left out (totals, returns, gift cards, empty)` : '', `sold in: ${out.channelFrom === 'the file' ? 'as the file says' : CHANNELS.find(c => c.id === out.channelFrom)?.label}`, out.columns.date ? '' : 'no dates in the file'].filter(Boolean).join(' · ');
    const imp = await keep(clientId, 'upload', clip(b.name, 120) || 'Sales file', out.rows, note, actorOf(req));
    return reply.code(201).send({ import: imp, parsed: { read: out.read, skipped: out.skipped, columns: out.columns, channelFrom: out.channelFrom }, ...(await state(clientId, req)) });
  });

  app.post('/v1/lab/sales/shopify', { preHandler: pre }, async (req, reply) => {
    const b = req.body || {}, clientId = roomOf(req, b.client), months = Math.min(Math.max(Math.round(Number(b.months) || 12), 1), 24);
    let exec, shop;
    if (!clientId) { if (!ownStore || own(req)) return bad(reply, 'No Shopify store is connected for this room.', 409); exec = ownStore.exec; shop = ownStore.shop; }
    else { const stores = await liveStores(clientId), s = stores.find(x => x.id === b.storeId) || (b.storeId ? null : stores[0]); if (!s || !storeExec) return bad(reply, 'No Shopify store is connected for this room. Connect one from the hub first.', 409);
      try { exec = await storeExec(s); } catch (e) { return bad(reply, e.message, e.statusCode || 502); } shop = s.shop; }
    const since = new Date(Date.now() - months * 30.44 * 86400000).toISOString().slice(0, 10), orders = []; let after = null, pages = 0, more = false;
    try {
      do { const d = await exec(SHOPIFY_SALES_QUERY, { first: PAGE, after, q: `created_at:>=${since}` }), page = d?.orders; if (!page) throw new Error('Shopify did not return an orders list (the store may not let this app read orders)');
        orders.push(...(page.nodes || [])); after = page.pageInfo?.endCursor || null; more = Boolean(page.pageInfo?.hasNextPage); pages++; } while (more && pages < MAX_ORDER_PAGES);
    } catch (e) { log.warn?.({ err: e.message, shop }, 'lab sales: the store could not be read'); return bad(reply, `${shop} could not be read: ${String(e.message).slice(0, 200)}`, e.statusCode || 502); }
    const out = shopifyOrdersToRows(orders);
    if (!out.rows.length) return bad(reply, `${shop} has no orders in the last ${months} months.`, 409);
    const note = [`${out.read} orders read over ${months} months`, out.skipped ? `${out.skipped} cancelled or test orders left out` : '', more ? `the store has more than ${MAX_ORDER_PAGES * PAGE} orders in that time: only the earliest were read, so shorten the period` : '', out.rows.length >= MAX_ROWS ? 'cut to the first totals' : ''].filter(Boolean).join(' · ');
    const imp = await keep(clientId, 'shopify', shop, out.rows, note, actorOf(req));
    return reply.code(201).send({ import: imp, partial: more, ...(await state(clientId, req)) });
  });

  app.delete('/v1/lab/sales/imports/:id', { preHandler: pre }, async (req, reply) => {
    if (!UUID.test(req.params.id)) return bad(reply, 'Not found', 404);
    const mine = own(req), r = await pool.query(`delete from lab_sales_imports where id=$1 and ($2::uuid is null or client_id=$2) returning client_id`, [req.params.id, mine]);
    if (!r.rows.length) return bad(reply, 'Not found', 404);
    return state(r.rows[0].client_id || null, req);
  });
}
