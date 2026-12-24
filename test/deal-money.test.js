// What has billed and paid a deal (src/deal-money.js): a won deal paid by an invoice made before it, or by a plain store order, is matched
// to it in Money instead of being billed again, and Sales and the room then count it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dealMoney, nearValue, dealBillsSql, dealCandidates, matchDeal } from '../src/deal-money.js';
import { projectOrders } from '../src/room-money.js';
import { projectFinancialRollups } from '../src/commercials.js';

const D = '11111111-1111-4111-8111-111111111111', I = '22222222-2222-4222-8222-222222222222', P = '33333333-3333-4333-8333-333333333333', PR = '44444444-4444-4444-8444-444444444444', OTHER = '55555555-5555-4555-8555-555555555555';

test('a deal\'s bills add up to billed, paid and owed, whatever route billed it', () => {
  assert.deepEqual(dealMoney([]), { billedCents: 0, paidCents: 0, owedCents: 0, state: '', items: [] });
  assert.deepEqual(dealMoney(null), { billedCents: 0, paidCents: 0, owedCents: 0, state: '', items: [] });
  const paid = dealMoney([{ kind: 'invoice', id: I, number: '11109', status: 'paid', billedCents: 500000, paidCents: 500000, at: '2026-11-16' }]);
  assert.equal(paid.state, 'paid'); assert.equal(paid.billedCents, 500000); assert.equal(paid.owedCents, 0);
  // a deposit collected by the store, and the balance on a Money invoice not paid yet
  const half = dealMoney([{ kind: 'invoice', number: '11113', status: 'sent', billedCents: 364247, paidCents: 0, at: '2026-12-24' }, { kind: 'store-invoice', number: '#D212', status: 'paid', billedCents: 364247, paidCents: 364247, at: '2026-12-09' }]);
  assert.deepEqual([half.billedCents, half.paidCents, half.owedCents, half.state], [728494, 364247, 364247, 'part-paid']);
  assert.deepEqual(half.items.map(x => x.number), ['#D212', '11113']); // oldest first
  assert.equal(dealMoney([{ kind: 'invoice', status: 'sent', billedCents: 100, paidCents: 0 }]).state, 'billed');
  // never more paid than billed, and a paid bill is paid in full whatever its payments add up to
  assert.equal(dealMoney([{ status: 'sent', billedCents: 100, paidCents: 900 }]).paidCents, 100);
  assert.equal(dealMoney([{ status: 'paid', billedCents: 100, paidCents: 0 }]).paidCents, 100);
});

test('an amount near a deal\'s value could be its bill: tax and shipping on top, or a rounded value', () => {
  assert.equal(nearValue(210517, 200500), true); // a $2,005 quote paid as a $2,105.17 order
  assert.equal(nearValue(500000, 500000), true);
  assert.equal(nearValue(364247, 670000), false); // a deposit is not the deal
  assert.equal(nearValue(535775, 200500), false);
  assert.equal(nearValue(100, 0), false); // a deal with no value matches nothing by amount
});

test('the bills query reads all three routes, leaves out drafts and void, and takes deposits off a Money invoice', () => {
  const sql = dealBillsSql('d');
  assert.match(sql, /i\.deal_id=d\.id or i\.contract_id in \(select k\.id from contracts k where k\.deal_id=d\.id\)/);
  assert.match(sql, /i\.status not in \('void','draft'\)/);
  assert.match(sql, /greatest\(0,i\.total_cents-coalesce\(\(select sum\(\(c->>'amountCents'\)::bigint\)/);
  assert.match(sql, /hi\.quote_id in \(select pq\.id from quotes pq where pq\.deal_id=d\.id\)/);
  assert.match(sql, /hi\.shopify_draft_order_id in \(select q\.shopify_draft_order_id from order_quotes q where q\.deal_id=d\.id\)/);
  assert.match(sql, /from payments py where py\.deal_id=d\.id/);
});

// a pool that answers by what the query reads
const pool = (answers, log = []) => ({ query: async (sql, params) => { log.push({ sql, params }); for (const [re, rows] of answers) if (re.test(sql)) return { rows: typeof rows === 'function' ? rows(params) : rows, rowCount: (typeof rows === 'function' ? rows(params) : rows).length }; return { rows: [], rowCount: 0 }; } });

test('candidates: the room\'s unmatched invoices and store orders, on the deal\'s project or of about its value, nearest first', async () => {
  const p = pool([
    [/from sales_deals d left join sales_contacts/, [{ client_id: 'c1', project_id: PR, company: 'Harbor roofing' }]],
    [/from money_invoices i where i\.deal_id is null and i\.contract_id is null/, [
      { id: I, number: '11109', status: 'paid', total_cents: '500000', issued_on: '2026-11-16', project_id: PR, company: 'Harbor Roofing', paid_cents: '500000' },
      { id: 'i2', number: '11050', status: 'paid', total_cents: '90000', issued_on: '2026-05-01', project_id: null, company: 'Harbor roofing', paid_cents: '90000' }]],
    [/from payments py\s+where py\.client_id=\$1 and py\.deal_id is null/, [
      { id: P, shopify_order_name: '#1213', title: 'Collared Knit Shirt + 3 more', amount_cents: '210517', paid_at: '2026-09-10' },
      { id: 'p9', shopify_order_name: '#1212', title: 'Tees', amount_cents: '535775', paid_at: '2026-07-16' }]]]);
  const hat = await dealCandidates(p, { id: D, value_cents: 500000 });
  assert.deepEqual(hat.map(c => [c.kind, c.number, c.amountCents, c.paid, c.sameProject]), [['invoice', '11109', 500000, true, true], ['order', '#1212', 535775, true, false]]);
  const shirt = await dealCandidates(p, { id: OTHER, value_cents: 200500 });
  assert.equal(shirt[0].number, '11109'); // the project's own invoice always leads
  assert.deepEqual(shirt.filter(c => c.kind === 'order').map(c => c.number), ['#1213']);
  assert.deepEqual(await dealCandidates(p, { id: 'nope' }), []);
  // an order that is already a hub invoice's order is that invoice's: the query leaves it out
  const log = []; await dealCandidates(pool([[/from sales_deals d left join/, [{ client_id: 'c1', project_id: null, company: '' }]]], log), { id: D, value_cents: 1 });
  assert.match(log.find(q => /from payments py/.test(q.sql)).sql, /not exists \(select 1 from invoices hi where hi\.shopify_order_id=py\.shopify_order_id and hi\.status<>'void'\)/);
});

test('matching is a link: a paid invoice or a store order takes the deal, one deal each, and it comes off again', async () => {
  const deal = { id: D, title: 'Retro World Hat', project_id: PR, contact_id: 'ct1' };
  const log = [], p = pool([[/from sales_deals where id=\$1/, [deal]], [/from money_invoices where id=\$1/, [{ id: I, number: '11109', status: 'paid', deal_id: null, total_cents: '500000' }]], [/from payments where id=\$1/, [{ id: P, shopify_order_name: '#1213', amount_cents: '210517', deal_id: null, project_id: null }]]], log);
  const a = await matchDeal(p, { dealId: D, invoiceId: I });
  assert.deepEqual([a.ok, a.what, a.amountCents], [true, 'invoice 11109', 500000]);
  const w = log.find(q => /^update money_invoices/.test(q.sql)); assert.equal(w.sql, 'update money_invoices set deal_id=$2 where id=$1'); assert.deepEqual(w.params, [I, D]); // nothing else on a paid invoice is touched
  const b = await matchDeal(p, { dealId: D, paymentId: P });
  assert.equal(b.what, 'store order #1213');
  assert.deepEqual(log.find(q => /^update payments/.test(q.sql)).params, [P, D, PR]); // and it takes the deal's project
  // refusals
  assert.equal((await matchDeal(p, { dealId: D })).status, 422);
  assert.equal((await matchDeal(p, { dealId: 'x', invoiceId: I })).status, 404);
  const taken = pool([[/from sales_deals where id=\$1/, [deal]], [/from money_invoices where id=\$1/, [{ id: I, number: '11109', status: 'paid', deal_id: OTHER, total_cents: 1 }]], [/from payments where id=\$1/, [{ id: P, shopify_order_name: '#1213', amount_cents: 1, deal_id: OTHER }]]]);
  assert.match((await matchDeal(taken, { dealId: D, invoiceId: I })).error, /already matched to another deal/);
  assert.match((await matchDeal(taken, { dealId: D, paymentId: P })).error, /already matched to another deal/);
  assert.match((await matchDeal(taken, { dealId: D, invoiceId: I, remove: true })).error, /not matched to this deal/);
  const voided = pool([[/from sales_deals where id=\$1/, [deal]], [/from money_invoices where id=\$1/, [{ id: I, number: '11109', status: 'void', deal_id: null, total_cents: 1 }]]]);
  assert.match((await matchDeal(voided, { dealId: D, invoiceId: I })).error, /void/);
  // off again
  const l2 = [], mine = pool([[/from sales_deals where id=\$1/, [deal]], [/from money_invoices where id=\$1/, [{ id: I, number: '11109', status: 'paid', deal_id: D, total_cents: 1 }]], [/from payments where id=\$1/, [{ id: P, shopify_order_name: '#1213', amount_cents: 1, deal_id: D, project_id: PR }]]], l2);
  assert.equal((await matchDeal(mine, { dealId: D, invoiceId: I, remove: true })).ok, true);
  assert.equal((await matchDeal(mine, { dealId: D, paymentId: P, remove: true })).ok, true);
  assert.deepEqual(l2.filter(q => /^update/.test(q.sql)).map(q => q.sql), ['update money_invoices set deal_id=null where id=$1', 'update payments set deal_id=null, project_id=null where id=$1']);
});

test('a matched store order counts on its project as billed and paid, unless a hub invoice already holds that order', () => {
  const orders = [{ id: P, amount_cents: '210517', currency: 'USD', shopify_order_id: 'gid://shopify/Order/1', shopify_order_name: '#1213', paid_at: '2026-09-10', project_id: 'pr-shirt' },
    { id: 'p2', amount_cents: '364247', shopify_order_id: 'gid://shopify/Order/2', shopify_order_name: '#1218', paid_at: '2026-12-09', project_id: 'pr-beanie' },
    { id: 'p3', amount_cents: '900', shopify_order_id: 'gid://shopify/Order/3', shopify_order_name: '#1300', paid_at: '2026-12-10', project_id: null }];
  const hub = [{ id: 'h1', number: '#D212', status: 'paid', amount_cents: 364247, shopify_order_id: 'gid://shopify/Order/2', project_id: 'pr-beanie' }];
  const rows = projectOrders(orders, hub);
  assert.deepEqual(rows.map(r => [r.id, r.number, r.amount_cents, r.status, r.project_id, r.order]), [[`order:${P}`, '#1213', 210517, 'paid', 'pr-shirt', true]]);
  const [shirt, beanie] = projectFinancialRollups([{ id: 'pr-shirt' }, { id: 'pr-beanie' }], [], [], [...hub, ...rows], { internal: true });
  assert.deepEqual([shirt.invoicedCents, shirt.paidCents, shirt.outstandingCents], [210517, 210517, 0]);
  assert.equal(shirt.invoices[0].order, true);
  assert.deepEqual([beanie.invoicedCents, beanie.paidCents], [364247, 364247]); // once, by its invoice
});

test('the pages and routes use it: Money offers the match and drops a matched deal, Sales shows the money, a paid invoice takes what the store collected', () => {
  const money = readFileSync(new URL('../src/money-routes.js', import.meta.url), 'utf8'), page = readFileSync(new URL('../src/money.html', import.meta.url), 'utf8');
  assert.match(money, /and not exists \(select 1 from payments py where py\.deal_id=d\.id\)/);
  assert.match(money, /x\.candidates = await dealCandidates\(pool/);
  assert.match(money, /app\.post\('\/v1\/money\/deals\/:id\/match'/);
  assert.match(money, /coalesce\(\(select c\.name from clients c where c\.id=i\.client_id\), p\.company\) company/); // one name per client in the ledger
  assert.match(page, /data-match-deal=/); assert.match(page, /This paid it/);
  const sales = readFileSync(new URL('../src/sales-routes.js', import.meta.url), 'utf8'), salesPage = readFileSync(new URL('../src/sales.html', import.meta.url), 'utf8');
  assert.match(sales, /\$\{dealBillsSql\('d'\)\} bills/); assert.match(sales, /money: dealMoney\(bills\)/);
  assert.match(salesPage, /function dealMoneyBox/); assert.match(salesPage, /\$\{dealChip\(d\)\}/);
  const server = readFileSync(new URL('../src/server.js', import.meta.url), 'utf8');
  assert.match(server, /const got=await settleInvoiceAmount\(inv,draft\);/);
  assert.match(server, /where status='paid' and shopify_draft_order_id is not null and shopify_total_checked_at is null/);
  assert.match(server, /update invoices set amount_cents=\$2 where id=\$1/);
  const db = readFileSync(new URL('../src/db.js', import.meta.url), 'utf8');
  assert.match(db, /alter table payments add column if not exists deal_id uuid references sales_deals\(id\)/);
  assert.match(db, /alter table invoices add column if not exists shopify_total_checked_at timestamptz/);
});
