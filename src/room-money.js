// A room's Money invoices, seen from the room.
//
// Money is taken two ways. A Shopify checkout becomes an order, and the order sync writes it to `payments` (src/payments.js): that is what
// a client's card and a project's money section were built on. An agreement's invoices (the deposit and the balance), and any invoice made
// in Money, live in `money_invoices`, and what is paid on them (a card or bank payment through Stripe on our own pay page, a payment recorded
// by hand, one found in QuickBooks) lives in `money_payments`. Those never reached the room: a client who paid a $2,480 deposit through
// Stripe showed "$0 paid to date" and a project with nothing invoiced.
//
// This reads the second ledger for a room, in the shapes the first one already has, so the card, the room's payments list and the project's
// invoiced / paid / outstanding figures count both.
//
// Which room an invoice belongs to: the room it names (client_id: an agreement's invoices carry it), or the room of the project it is for.
export const ofRoom = (inv, cid) => `(${inv}.client_id=${cid} or ${inv}.project_id in (select id from projects where client_id=${cid}))`;
// Never counted twice. A Money invoice paid through its Shopify link is also a store order, and the order sync puts that order in the room's
// `payments` when it can match it: such a payment is left out here when the room already has a store payment of the same amount within
// three days of it.
const notTwice = cid => `not (mp.source='shopify' and exists(select 1 from payments p2 where p2.client_id=${cid} and p2.amount_cents=mp.amount_cents and p2.paid_at::date between mp.paid_on - 3 and mp.paid_on + 3))`;
const paidOn = cid => `from money_payments mp join money_invoices mi on mi.id=mp.invoice_id where mi.status<>'void' and ${ofRoom('mi', cid)} and ${notTwice(cid)}`;
// for a list of rooms (the work console's client cards): what each has paid on Money invoices, and in how many payments
export const moneyPaidSql = cid => `(select coalesce(sum(mp.amount_cents),0)::bigint ${paidOn(cid)})`;
export const moneyPaidCountSql = cid => `(select count(*)::int ${paidOn(cid)})`;

const METHOD = { card: 'card', ach: 'bank transfer', wire: 'wire', check: 'check', cash: 'cash', shopify: 'Shopify checkout', other: '' };
// a payment on a Money invoice, in the shape of a row of `payments` (what the room's Payments list and its header draw)
export function asRoomPayment(r) {
  const how = METHOD[r.method] ?? '';
  return { id: r.id, kind: 'invoice', title: `Invoice ${r.number}${r.contract_number ? ` · agreement ${r.contract_number}` : ''}${how ? ` · ${how}` : ''}`, amount_cents: Number(r.amount_cents), currency: r.currency || 'USD',
    shopify_order_id: null, shopify_order_name: null, paid_at: r.paid_on, source: r.source === 'stripe' ? 'stripe' : `money-${r.source}`, product_id: null, project_id: r.project_id || null, invoice_id: r.invoice_id, invoice_number: r.number };
}
export async function roomMoneyPayments(pool, clientId) {
  const rows = (await pool.query(`select mp.id, mp.invoice_id, mp.source, mp.method, mp.amount_cents, mp.currency, mp.paid_on, mi.number, mi.project_id, (select c.number from contracts c where c.id=mi.contract_id) contract_number
    ${paidOn('$1')} order by mp.paid_on desc, mp.created_at desc limit 50`, [clientId])).rows;
  return rows.map(asRoomPayment);
}

// A Money invoice in the shape of a project invoice (src/commercials.js adds these up). Only an invoice the client has been sent or has paid
// counts: a draft (the balance of an agreement, made ahead and sent when the goods are ready) is not yet invoiced, and a void one never was.
// `money: true` tells the pages it is not a Shopify draft order: its PDF, receipt and payment are Money's (opened there by staff; the
// client's own link is its pay page, which also holds the receipt once it is paid).
// An invoice can list a whole order and take off a deposit already paid on another invoice (its credits, src/money.js): what it asks for
// itself is the total less those credits, and that is what it adds to its project. The deposit is counted on the invoice that took it.
export function asProjectInvoice(r) {
  const credits = (Array.isArray(r.credits) ? r.credits : []).reduce((a, c) => a + Number(c?.amountCents || 0), 0);
  const total = Math.max(0, Number(r.total_cents) - credits), paid = Math.min(total, Number(r.paid_cents || 0)), settled = r.status === 'paid' || (total > 0 && paid >= total);
  return { id: r.id, number: r.number, amount_cents: total, paid_cents: settled ? total : paid, currency: r.currency || 'USD', status: settled ? 'paid' : 'due', due_date: r.due_on, external_url: r.pay_url || '',
    created_at: r.created_at, project_id: r.project_id || null, quote_id: null, product_id: null, kind: r.contract_id ? 'agreement' : 'invoice', money: true, contract_number: r.contract_number || '' };
}
export async function roomMoneyInvoices(pool, clientId) {
  const rows = (await pool.query(`select mi.id, mi.number, mi.total_cents, mi.credits, mi.currency, mi.status, mi.due_on, mi.pay_url, mi.created_at, mi.project_id, mi.contract_id, (select c.number from contracts c where c.id=mi.contract_id) contract_number,
      coalesce((select sum(p.amount_cents) from money_payments p where p.invoice_id=mi.id), 0)::bigint paid_cents
    from money_invoices mi where mi.status in ('sent','paid') and ${ofRoom('mi', '$1')} order by mi.issued_on desc, mi.created_at desc limit 100`, [clientId])).rows;
  return rows.map(asProjectInvoice);
}

// A store order matched in Money to the deal it paid (src/deal-money.js) takes that deal's project. On the project it is a bill that is
// paid: what the order collected is both invoiced and paid there. An order that is the order of one of the room's hub invoices (a quote's
// Shopify draft order, paid) is already counted by that invoice, so it is left out. `order: true` tells the pages it has no invoice of its
// own to open, send or mark.
export function projectOrders(payments = [], hubInvoices = []) {
  const billed = new Set(hubInvoices.filter(i => i.shopify_order_id && i.status !== 'void').map(i => i.shopify_order_id));
  return payments.filter(p => p.project_id && !(p.shopify_order_id && billed.has(p.shopify_order_id)))
    .map(p => ({ id: `order:${p.id}`, number: p.shopify_order_name || 'Store order', amount_cents: Number(p.amount_cents), paid_cents: Number(p.amount_cents), currency: p.currency || 'USD', status: 'paid', due_date: null,
      external_url: '', created_at: p.paid_at, project_id: p.project_id, quote_id: null, product_id: null, kind: 'order', order: true }));
}
