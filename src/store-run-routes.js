// Ordering windows with minimum runs, for a store the hub hosts for a client. See store-runs.js for the rules.
//   GET  /v1/admin/clients/:id/store-runs?storeId=        the room's windows, the open one's progress read live from the store
//   POST /v1/admin/clients/:id/store-runs { storeId, title, opensAt, closesAt, projectId? }   open a window
//   GET  /v1/admin/store-runs/:rid                         one window: each product's minimum beside the units ordered (live until it closes)
//   POST /v1/admin/store-runs/:rid/close                    close it now: the totals are kept and short products wait for a decision
//   POST /v1/admin/store-runs/:rid/decide { productId, decision: 'make'|'cancel' }
//        make: a draft invoice in Money for the units short at the store price, to the client; cancel: every order with it is refunded for it
import { randomUUID } from 'node:crypto';
import { tally, progress, refundLines, refundTransactions, cleanWindow, ordersQuery, RUN_PRODUCTS, RUN_ORDERS, RUN_REFUND_PLAN, RUN_REFUND } from './store-runs.js';
import { centsOf, moneyOf } from './store-prices.js';

const UUID = /^[0-9a-f-]{36}$/i, GID = /^gid:\/\/shopify\/Product\/\d+$/;

export function registerStoreRunRoutes(app, { pool, authenticate, adminOnly, storeExec, liveStores, storeView, log = console }) {
  const pre = [authenticate, adminOnly];
  const bad = (reply, error, code = 400) => reply.code(code).send({ error });
  const iso = d => (d ? new Date(d).toISOString() : null);

  async function pages(exec, query, vars, pick, max = 40) {
    const out = []; let after = null;
    for (let i = 0; i < max; i++) {
      const c = pick(await exec(query, { ...vars, after })); if (!c) break;
      out.push(...(c.nodes || [])); if (!c.pageInfo?.hasNextPage) break; after = c.pageInfo.endCursor;
    }
    return out;
  }
  // the store's products with a minimum run: the metafield, or else the tier quantity the hub's price was sent from
  async function minimums(exec, storeId) {
    const nodes = await pages(exec, RUN_PRODUCTS, {}, d => d?.products, 10);
    const tier = new Map((await pool.query('select shopify_product_id, tier_quantity from product_store_links where store_id=$1 and tier_quantity is not null', [storeId])).rows.map(r => [r.shopify_product_id, Number(r.tier_quantity)]));
    return nodes.map(n => ({ id: n.id, title: n.title, status: n.status, minimum: Number(n.minimum?.value) || tier.get(n.id) || 0,
      priceCents: n.variants?.nodes?.[0]?.price != null ? centsOf(n.variants.nodes[0].price) : null }));
  }
  const ordersIn = (exec, run) => pages(exec, RUN_ORDERS, { q: ordersQuery(iso(run.opens_at), iso(run.closes_at)) }, d => d?.orders);
  async function live(run, store) {
    const exec = await storeExec(store), [products, orders] = await Promise.all([minimums(exec, store.id), ordersIn(exec, run)]);
    return { rows: progress(products, tally(orders)), orders: orders.filter(o => !o.cancelledAt).length };
  }
  const runView = (r, extra = {}) => ({ id: r.id, title: r.title, opensAt: iso(r.opens_at), closesAt: iso(r.closes_at), closedAt: iso(r.closed_at),
    state: r.closed_at ? 'closed' : new Date(r.closes_at) < new Date() ? 'ended' : new Date(r.opens_at) > new Date() ? 'upcoming' : 'open', ...extra });
  async function runOf(rid) {
    return (await pool.query(`select r.*, s.id sid from store_runs r join client_shopify_stores s on s.id=r.store_id where r.id=$1`, [rid])).rows[0] || null;
  }
  async function storeFor(run) { return (await liveStores(run.client_id)).find(s => s.id === run.store_id) || null; }
  async function decisions(rid) {
    return (await pool.query('select * from store_run_decisions where run_id=$1', [rid])).rows.map(d => ({ productId: d.shopify_product_id, title: d.title, decision: d.decision,
      units: d.units, minimum: d.minimum, short: d.short, moneyInvoiceId: d.money_invoice_id, refunds: d.refunds || [], error: d.error, decidedAt: iso(d.decided_at) }));
  }
  async function detail(run) {
    const store = await storeFor(run), dec = await decisions(run.id), byProduct = new Map(dec.map(d => [d.productId, d]));
    let rows = run.totals?.rows || null, orders = run.totals?.orders ?? null, error = null;
    if (!run.closed_at) {
      if (!store || store.status !== 'connected') error = `Reconnect ${store?.shop || 'the store'} to count the orders.`;
      else try { ({ rows, orders } = await live(run, store)); } catch (e) { error = `${store.shop} could not be read: ${String(e.message).slice(0, 200)}`; }
    }
    return runView(run, { store: store ? storeView(store) : null, products: (rows || []).map(r => ({ ...r, decision: byProduct.get(r.productId) || null })), orders, error });
  }

  app.get('/v1/admin/clients/:id/store-runs', { preHandler: pre }, async (req, reply) => {
    const cid = String(req.params.id); if (!UUID.test(cid)) return bad(reply, 'Client not found', 404);
    const stores = (await liveStores(cid)), runs = (await pool.query('select * from store_runs where client_id=$1 order by opens_at desc limit 20', [cid])).rows;
    const current = runs.find(r => !r.closed_at);
    return { stores: stores.map(storeView), needsStore: !stores.length, runs: runs.map(r => runView(r)), current: current ? await detail(current) : null };
  });

  app.post('/v1/admin/clients/:id/store-runs', { preHandler: pre }, async (req, reply) => {
    const cid = String(req.params.id); if (!UUID.test(cid)) return bad(reply, 'Client not found', 404);
    const stores = await liveStores(cid), asked = String(req.body?.storeId || ''), store = asked ? stores.find(s => s.id === asked) : stores.filter(s => s.status === 'connected').length === 1 ? stores.find(s => s.status === 'connected') : null;
    if (!store) return bad(reply, stores.length ? 'Choose the store' : 'Connect the client\'s Shopify store first', 409);
    const w = cleanWindow(req.body); if (w.error) return bad(reply, w.error);
    if ((await pool.query('select 1 from store_runs where store_id=$1 and closed_at is null', [store.id])).rowCount) return bad(reply, 'This store already has an ordering window open: close it first', 409);
    const projectId = UUID.test(String(req.body?.projectId || '')) && (await pool.query('select 1 from projects where id=$1 and client_id=$2', [req.body.projectId, cid])).rowCount ? req.body.projectId : null;
    const run = (await pool.query(`insert into store_runs(client_id, store_id, project_id, title, opens_at, closes_at, created_by) values($1,$2,$3,$4,$5,$6,$7) returning *`,
      [cid, store.id, projectId, w.value.title, w.value.opensAt, w.value.closesAt, UUID.test(String(req.auth?.sub || '')) ? req.auth.sub : null])).rows[0];
    await pool.query(`insert into activities(client_id, actor_id, type, summary, metadata) values($1,$2,'commerce',$3,$4)`, [cid, run.created_by, `Ordering window “${run.title}” set for ${store.shop_name || store.shop}`, { runId: run.id }]).catch(() => {});
    return reply.code(201).send({ run: await detail(run) });
  });

  app.get('/v1/admin/store-runs/:rid', { preHandler: pre }, async (req, reply) => {
    if (!UUID.test(String(req.params.rid))) return bad(reply, 'Not found', 404);
    const run = await runOf(req.params.rid); if (!run) return bad(reply, 'Not found', 404);
    return { run: await detail(run) };
  });

  app.post('/v1/admin/store-runs/:rid/close', { preHandler: pre }, async (req, reply) => {
    if (!UUID.test(String(req.params.rid))) return bad(reply, 'Not found', 404);
    const run = await runOf(req.params.rid); if (!run) return bad(reply, 'Not found', 404);
    if (run.closed_at) return bad(reply, 'This ordering window is already closed', 409);
    const store = await storeFor(run); if (!store || store.status !== 'connected') return bad(reply, `Reconnect ${store?.shop || 'the store'} first`, 409);
    let totals; try { totals = await live(run, store); } catch (e) { return bad(reply, `${store.shop} could not be read: ${String(e.message).slice(0, 200)}`, 502); }
    // closing early ends the window now; closing after it ended keeps its own end
    const closes = new Date(run.closes_at) > new Date() ? new Date() : new Date(run.closes_at);
    const done = (await pool.query('update store_runs set closed_at=now(), closes_at=$2, totals=$3 where id=$1 and closed_at is null returning *', [run.id, closes.toISOString(), totals])).rows[0];
    if (!done) return bad(reply, 'This ordering window is already closed', 409);
    const short = totals.rows.filter(r => !r.met);
    await pool.query(`insert into activities(client_id, actor_id, type, summary, metadata) values($1,$2,'commerce',$3,$4)`, [run.client_id, UUID.test(String(req.auth?.sub || '')) ? req.auth.sub : null,
      `Ordering window “${run.title}” closed: ${totals.rows.length - short.length} of ${totals.rows.length} products reached their minimum run`, { runId: run.id, short: short.map(r => r.title) }]).catch(() => {});
    return { run: await detail(done) };
  });

  app.post('/v1/admin/store-runs/:rid/decide', { preHandler: pre }, async (req, reply) => {
    if (!UUID.test(String(req.params.rid))) return bad(reply, 'Not found', 404);
    const run = await runOf(req.params.rid); if (!run) return bad(reply, 'Not found', 404);
    if (!run.closed_at) return bad(reply, 'Close the ordering window first', 409);
    const pid = String(req.body?.productId || ''), decision = String(req.body?.decision || '');
    if (!GID.test(pid)) return bad(reply, 'Choose a product');
    if (!['make', 'cancel'].includes(decision)) return bad(reply, 'Choose make it or cancel it');
    const row = (run.totals?.rows || []).find(r => r.productId === pid); if (!row) return bad(reply, 'That product has no minimum run in this window', 404);
    if (row.met) return bad(reply, `${row.title} reached its minimum: nothing to decide`, 409);
    const prior = (await pool.query('select decision, error from store_run_decisions where run_id=$1 and shopify_product_id=$2', [run.id, pid])).rows[0];
    if (prior && !prior.error) return bad(reply, `${row.title} was already decided (${prior.decision === 'make' ? 'made and invoiced' : 'cancelled and refunded'})`, 409);
    const actor = UUID.test(String(req.auth?.sub || '')) ? req.auth.sub : null;
    const save = (fields) => pool.query(`insert into store_run_decisions(run_id, shopify_product_id, title, decision, units, minimum, short, money_invoice_id, refunds, error, decided_by)
      values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) on conflict (run_id, shopify_product_id) do update set decision=excluded.decision, money_invoice_id=coalesce(excluded.money_invoice_id, store_run_decisions.money_invoice_id),
      refunds=store_run_decisions.refunds || excluded.refunds, error=excluded.error, decided_by=excluded.decided_by, decided_at=now()`,
      [run.id, pid, row.title, decision, row.units, row.minimum, row.short, fields.invoiceId || null, JSON.stringify(fields.refunds || []), fields.error || null, actor]);

    if (decision === 'make') {
      // the client pays for the units missing, at the store's price; a draft in Money, so it is checked and sent like any other invoice
      const c = (await pool.query('select name, contact_email from clients where id=$1', [run.client_id])).rows[0] || {};
      if (row.priceCents == null || row.priceCents <= 0) { await save({ error: 'The product has no price in the store' }); return bad(reply, `${row.title} has no price in the store, so the shortfall cannot be invoiced`, 409); }
      const res = await app.inject({ method: 'POST', url: '/v1/money/invoices', headers: { authorization: req.headers.authorization || '', 'content-type': 'application/json' },
        payload: { company: c.name || 'Client', contactEmail: c.contact_email || '', terms: 'Due on receipt', projectId: run.project_id || undefined, workKind: 'product',
          lines: [{ description: `${row.title}: minimum run of ${row.minimum}, ${row.units} ordered in “${run.title}”. The ${row.short} units short, made and sent to you.`, qty: row.short, rateCents: row.priceCents }],
          notes: `The minimum run for ${row.title} is ${row.minimum} units. ${row.units} were ordered through the store, so the remaining ${row.short} are invoiced to you and delivered with the order.` } });
      const body = (() => { try { return JSON.parse(res.body); } catch { return {}; } })();
      if (res.statusCode !== 201) { const error = res.statusCode === 403 ? 'Only Money staff can raise the invoice' : body.error || `The invoice could not be made (${res.statusCode})`; await save({ error }); return bad(reply, error, res.statusCode === 403 ? 403 : 502); }
      await save({ invoiceId: body.invoice?.id });
      await pool.query(`insert into activities(client_id, actor_id, type, summary, metadata) values($1,$2,'commerce',$3,$4)`, [run.client_id, actor, `${row.title} goes ahead ${row.short} short of its minimum: draft invoice ${body.invoice?.number} for $${moneyOf(row.short * row.priceCents)}`, { runId: run.id, productId: pid }]).catch(() => {});
      return { decision: 'make', invoice: { id: body.invoice?.id, number: body.invoice?.number, totalCents: row.short * row.priceCents }, run: await detail(await runOf(run.id)) };
    }

    // cancel: refund that product on every order in the window that still has it; Shopify emails each customer
    const store = await storeFor(run); if (!store || store.status !== 'connected') return bad(reply, `Reconnect ${store?.shop || 'the store'} first`, 409);
    let exec, orders; try { exec = await storeExec(store); orders = await ordersIn(exec, run); } catch (e) { return bad(reply, `${store.shop} could not be read: ${String(e.message).slice(0, 200)}`, 502); }
    const refunds = [], failed = [];
    for (const o of orders.filter(o => !o.cancelledAt)) {
      const lines = refundLines(o, pid); if (!lines.length) continue;
      try {
        const plan = (await exec(RUN_REFUND_PLAN, { id: o.id, lines }))?.order?.suggestedRefund;
        const transactions = refundTransactions(o.id, plan);
        const r = (await exec(RUN_REFUND, { key: randomUUID(), input: { orderId: o.id, notify: true, refundLineItems: lines, transactions,
          note: `${row.title} was not made: the minimum run of ${row.minimum} was not reached (${row.units} ordered).` } }))?.refundCreate;
        if (r?.userErrors?.length) { failed.push({ order: o.name, error: r.userErrors.map(e => e.message).join('; ') }); continue; }
        refunds.push({ order: o.name, orderId: o.id, units: lines.reduce((a, l) => a + l.quantity, 0), amount: r?.refund?.totalRefundedSet?.shopMoney?.amount || plan?.amountSet?.shopMoney?.amount || null });
      } catch (e) { log.warn?.({ err: String(e.message).slice(0, 200), order: o.name }, 'a minimum-run refund failed'); failed.push({ order: o.name, error: String(e.message).slice(0, 200) }); }
    }
    const error = failed.length ? `Not refunded: ${failed.map(f => `${f.order} (${f.error})`).join('; ')}`.slice(0, 1000) : null;
    await save({ refunds, error });
    await pool.query(`insert into activities(client_id, actor_id, type, summary, metadata) values($1,$2,'commerce',$3,$4)`, [run.client_id, actor, `${row.title} cancelled (${row.units} of ${row.minimum} ordered): ${refunds.length} order${refunds.length === 1 ? '' : 's'} refunded${failed.length ? `, ${failed.length} not` : ''}`, { runId: run.id, productId: pid }]).catch(() => {});
    if (failed.length && !refunds.length) return bad(reply, error, 502);
    return { decision: 'cancel', refunded: refunds, failed, run: await detail(await runOf(run.id)) };
  });
}
