// What has billed and paid a deal.
//
// A won deal is billed in one of four ways, and until now only three were seen:
//   1. a Money invoice on the deal, or on one of its contracts (money_invoices.deal_id / contract_id);
//   2. a hub invoice: the Shopify draft order of the deal's accepted order quote, or the invoice of its product quote (invoices);
//   3. a contract out or signed (its invoices follow, so it is not asked for twice);
//   4. something that was billed before the deal was won, or outside it: a Money invoice made for the project a week earlier, or a store
//      order the client simply paid. Nothing tied those to the deal, so a paid deal stayed under "Won, not invoiced yet" (December 2026:
//      a hat order on a paid invoice, and a knit shirt order paid as a store order).
//
// This file is the fourth way, and the one place that adds all of them up for a deal: Money matches a deal to the invoice or the store
// order that paid it (match / unmatch), Money's overview suggests which one, and Sales shows what each deal was billed and has been paid.
//
// A match is a link, never money: it records which deal an invoice or a store order belongs to. No amount, status or payment changes,
// which is why it is allowed on a paid invoice (a paid invoice is otherwise closed to edits).

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CREDITS = i => `coalesce((select sum((c->>'amountCents')::bigint) from jsonb_array_elements(case when jsonb_typeof(${i}.credits)='array' then ${i}.credits else '[]'::jsonb end) c),0)`;

// Every bill of a deal, as a jsonb array (for a select over sales_deals `d`). A Money invoice bills its total less the deposits it takes
// off (those were billed on the invoice that took them); a draft is not a bill yet. A hub invoice that is void never was one.
export const dealBillsSql = d => `(select coalesce(jsonb_agg(x),'[]'::jsonb) from (
    select jsonb_build_object('kind','invoice','id',i.id,'number',i.number,'status',i.status,'billedCents',greatest(0,i.total_cents-${CREDITS('i')}),
      'paidCents',coalesce((select sum(p.amount_cents) from money_payments p where p.invoice_id=i.id),0),'at',i.issued_on) x
      from money_invoices i where (i.deal_id=${d}.id or i.contract_id in (select k.id from contracts k where k.deal_id=${d}.id)) and i.status not in ('void','draft')
    union all
    select jsonb_build_object('kind','store-invoice','id',hi.id,'number',hi.number,'status',hi.status,'billedCents',hi.amount_cents,
      'paidCents',case when hi.status='paid' then hi.amount_cents else 0 end,'at',coalesce(hi.paid_at,hi.created_at))
      from invoices hi where hi.status not in ('void','draft') and (hi.quote_id in (select pq.id from quotes pq where pq.deal_id=${d}.id)
        or (hi.shopify_draft_order_id is not null and hi.shopify_draft_order_id in (select q.shopify_draft_order_id from order_quotes q where q.deal_id=${d}.id)))
    union all
    select jsonb_build_object('kind','order','id',py.id,'number',coalesce(py.shopify_order_name,''),'status','paid','billedCents',py.amount_cents,'paidCents',py.amount_cents,'at',py.paid_at)
      from payments py where py.deal_id=${d}.id
  ) t)`;

// → { billedCents, paidCents, owedCents, state, items } for a deal's bills. state: '' (nothing billed), 'billed', 'part-paid' or 'paid'.
export function dealMoney(bills) {
  const items = (Array.isArray(bills) ? bills : []).map(b => {
    const billed = Math.max(0, Math.round(Number(b?.billedCents) || 0)), paid = Math.min(billed, Math.max(0, Math.round(Number(b?.paidCents) || 0)));
    return { kind: String(b?.kind || 'invoice'), id: b?.id || null, number: String(b?.number || ''), status: String(b?.status || ''), billedCents: billed, paidCents: b?.status === 'paid' ? billed : paid, at: b?.at || null };
  }).sort((a, b) => String(a.at || '').localeCompare(String(b.at || '')));
  const billedCents = items.reduce((n, x) => n + x.billedCents, 0), paidCents = items.reduce((n, x) => n + x.paidCents, 0), owedCents = Math.max(0, billedCents - paidCents);
  return { billedCents, paidCents, owedCents, state: !items.length ? '' : !owedCents ? 'paid' : paidCents ? 'part-paid' : 'billed', items };
}

// Is this amount a plausible bill for a deal of that value? An invoice carries tax and shipping the deal's value does not (a $2,005 quote
// paid as a $2,105.17 order), and a deal is sometimes rounded: from 80% to 125% of the value. A deal with no value matches nothing by amount.
export const nearValue = (cents, valueCents) => { const v = Number(valueCents) || 0, c = Number(cents) || 0; return v > 0 && c >= v * 0.8 && c <= v * 1.25; };

// The invoices and store orders that could be what paid a deal: the room's (the deal's project, its contact's room, or a room of the same
// company name), tied to no deal yet, and either on the deal's own project or of about the deal's value. Nearest in amount first.
//   Money invoices: sent or paid, and not an agreement's (those follow their contract).
//   Store orders: an order that is already the order of a hub invoice is accounted for by that invoice, so it is not offered.
export async function dealCandidates(pool, deal) {
  if (!deal || !UUID.test(String(deal.id || ''))) return [];
  const value = Number(deal.value_cents ?? deal.valueCents) || 0;
  const room = (await pool.query(`select coalesce((select p.client_id from projects p where p.id=d.project_id), ct.client_id, (select c.id from clients c where lower(btrim(c.name))=lower(btrim(coalesce(co.name,''))) limit 1)) client_id, d.project_id, coalesce(co.name, ct.name, '') company
    from sales_deals d left join sales_contacts ct on ct.id=d.contact_id left join sales_companies co on co.id=coalesce(d.company_id, ct.company_id) where d.id=$1`, [deal.id])).rows[0];
  if (!room) return [];
  const inv = (await pool.query(`select i.id, i.number, i.status, i.total_cents, i.issued_on, i.project_id, i.company, coalesce((select sum(p.amount_cents) from money_payments p where p.invoice_id=i.id),0)::bigint paid_cents
    from money_invoices i where i.deal_id is null and i.contract_id is null and i.status in ('sent','paid')
      and (($2::uuid is not null and i.project_id=$2) or (($1::uuid is not null and (i.client_id=$1 or i.project_id in (select id from projects where client_id=$1))) or ($3<>'' and lower(btrim(i.company))=lower(btrim($3)))))
    order by i.issued_on desc limit 60`, [room.client_id, room.project_id, room.company])).rows
    .filter(r => (room.project_id && r.project_id === room.project_id) || nearValue(r.total_cents, value))
    .map(r => ({ kind: 'invoice', id: r.id, number: r.number, amountCents: Number(r.total_cents), paidCents: Number(r.paid_cents), paid: r.status === 'paid', at: r.issued_on, sameProject: Boolean(room.project_id && r.project_id === room.project_id) }));
  const ord = !room.client_id ? [] : (await pool.query(`select py.id, py.shopify_order_name, py.title, py.amount_cents, py.paid_at from payments py
    where py.client_id=$1 and py.deal_id is null and py.kind='order' and (py.shopify_order_id is null or not exists (select 1 from invoices hi where hi.shopify_order_id=py.shopify_order_id and hi.status<>'void'))
    order by py.paid_at desc limit 60`, [room.client_id])).rows
    .filter(r => nearValue(r.amount_cents, value))
    .map(r => ({ kind: 'order', id: r.id, number: r.shopify_order_name || '', title: r.title || '', amountCents: Number(r.amount_cents), paidCents: Number(r.amount_cents), paid: true, at: r.paid_at, sameProject: false }));
  const far = x => (x.sameProject ? 0 : 1e12) + Math.abs(x.amountCents - value);
  return [...inv, ...ord].sort((a, b) => far(a) - far(b)).slice(0, 4);
}

// Tie an invoice or a store order to a deal (or take the tie off). → { ok, what } | { error, status }
//   invoice: a Money invoice that is not void. One deal each: an invoice already on another deal is refused, so a match never moves silently.
//   order:   a store order in the room's payments. It takes the deal's project too, so the room counts it on that project (src/room-money.js).
export async function matchDeal(pool, { dealId, invoiceId = null, paymentId = null, remove = false } = {}) {
  if (!UUID.test(String(dealId || ''))) return { error: 'That deal is not there', status: 404 };
  const deal = (await pool.query('select id, title, project_id, contact_id from sales_deals where id=$1', [dealId])).rows[0];
  if (!deal) return { error: 'That deal is not there', status: 404 };
  if (invoiceId) {
    if (!UUID.test(String(invoiceId))) return { error: 'That invoice is not there', status: 404 };
    const i = (await pool.query('select id, number, status, deal_id, total_cents from money_invoices where id=$1', [invoiceId])).rows[0];
    if (!i) return { error: 'That invoice is not there', status: 404 };
    if (remove) { if (i.deal_id !== deal.id) return { error: `Invoice ${i.number} is not matched to this deal`, status: 409 }; await pool.query('update money_invoices set deal_id=null where id=$1', [i.id]); return { ok: true, deal, what: `invoice ${i.number}`, amountCents: Number(i.total_cents) }; }
    if (i.status === 'void') return { error: `Invoice ${i.number} is void, so it paid nothing`, status: 409 };
    if (i.deal_id && i.deal_id !== deal.id) return { error: `Invoice ${i.number} is already matched to another deal. Take that match off first.`, status: 409 };
    await pool.query('update money_invoices set deal_id=$2 where id=$1', [i.id, deal.id]);
    return { ok: true, deal, what: `invoice ${i.number}`, amountCents: Number(i.total_cents) };
  }
  if (paymentId) {
    if (!UUID.test(String(paymentId))) return { error: 'That store order is not there', status: 404 };
    const p = (await pool.query('select id, shopify_order_name, amount_cents, deal_id, project_id from payments where id=$1', [paymentId])).rows[0];
    if (!p) return { error: 'That store order is not there', status: 404 };
    const name = `store order ${p.shopify_order_name || ''}`.trim();
    if (remove) { if (p.deal_id !== deal.id) return { error: `That ${name} is not matched to this deal`, status: 409 }; await pool.query('update payments set deal_id=null, project_id=null where id=$1', [p.id]); return { ok: true, deal, what: name, amountCents: Number(p.amount_cents) }; }
    if (p.deal_id && p.deal_id !== deal.id) return { error: `That ${name} is already matched to another deal. Take that match off first.`, status: 409 };
    await pool.query('update payments set deal_id=$2, project_id=coalesce($3, project_id) where id=$1', [p.id, deal.id, deal.project_id]);
    return { ok: true, deal, what: name, amountCents: Number(p.amount_cents) };
  }
  return { error: 'Say which invoice or store order paid it', status: 422 };
}
