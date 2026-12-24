// What an invoice asks for itself (src/money.js askedCents / askedSql): its total less the deposits and credits it takes off. An agreement's
// balance invoice lists the whole order and takes off the deposit, so everything that adds invoices up uses this, never the bare total.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { askedCents, askedSql, invoiceTotals, invoiceState, cleanInvoice } from '../src/money.js';

test('an invoice asks for its total less its credits, never less than nothing', () => {
  assert.equal(askedCents({ total_cents: '496000', credits: [{ label: 'Deposit · invoice 11110', amountCents: 248000 }] }), 248000);
  assert.equal(askedCents({ totalCents: 248000, credits: [] }), 248000);
  assert.equal(askedCents({ total_cents: 248000 }), 248000); // no credits column read
  assert.equal(askedCents({ total_cents: 100, credits: [{ amountCents: 900 }] }), 0);
  assert.equal(askedCents({ total_cents: 100, credits: 'nonsense' }), 100);
  assert.equal(askedCents(null), 0);
});

test('the SQL says the same thing, and survives a credits column that is not a list', () => {
  const sql = askedSql('i');
  assert.match(sql, /^greatest\(0, i\.total_cents - coalesce\(\(select sum\(\(c->>'amountCents'\)::bigint\)/);
  assert.match(sql, /case when jsonb_typeof\(i\.credits\)='array' then i\.credits else '\[\]'::jsonb end/);
});

test('an order priced per unit, paid as a deposit and a balance: each invoice lists the order and takes off the other payment', () => {
  // 6,000 at $0.65, setup and freight: $4,960.00, half on signing and half before shipment
  const lines = [{ description: 'Match Book', qty: 6000, rateCents: 65 }, { description: 'Setup', qty: 1, rateCents: 18000, taxable: false }, { description: 'Freight', qty: 1, rateCents: 88000, taxable: false }];
  const deposit = cleanInvoice({ company: 'A client', lines, credits: [{ label: 'Balance · invoice 11111, billed separately', amountCents: 248000 }], dueNowLabel: 'Deposit due' }).value;
  const balance = cleanInvoice({ company: 'A client', lines, credits: [{ label: 'Deposit · invoice 11110', amountCents: 248000 }], dueNowLabel: 'Balance due' }).value;
  for (const v of [deposit, balance]) { assert.equal(v.totalCents, 496000); assert.equal(v.balanceCents, 248000); assert.equal(askedCents({ total_cents: v.totalCents, credits: v.credits }), 248000); }
  assert.equal(deposit.dueNowLabel, 'Deposit due'); assert.equal(balance.dueNowLabel, 'Balance due');
  // together the two ask for the order once
  assert.equal([deposit, balance].reduce((a, v) => a + askedCents({ total_cents: v.totalCents, credits: v.credits }), 0), 496000);
  // paid when what it asks for is paid, not when its total is
  assert.equal(invoiceState({ total_cents: 496000, credits: deposit.credits, status: 'sent' }, 248000).state, 'paid');
  assert.equal(invoiceState({ total_cents: 496000, credits: balance.credits, status: 'sent' }, 0).owedCents, 248000);
  // with sales tax on the products only, the tax stays tax and the credit still leaves the payment
  const t = invoiceTotals({ lines: [{ qty: 500, rateCents: 1310 }, { qty: 1, rateCents: 15000, taxable: false }], taxRatePct: 8.625, chargeTax: true, credits: [{ amountCents: 363247 }] });
  assert.deepEqual([t.subtotalCents, t.taxCents, t.totalCents, t.balanceCents], [670000, 56494, 726494, 363247]);
});

test('everything that adds an agreement\'s invoices up uses what each asks for', () => {
  const read = f => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
  const contracts = read('contracts-routes.js'), autopay = read('autopay.js'), money = read('money-routes.js'), server = read('server.js'), home = read('home-routes.js');
  assert.match(autopay, /const owed = askedCents\(inv\) - Number\(inv\.paid_cents \|\| 0\), want = sched\(r\)\[seq - 1\]\?\.amountCents \|\| owed, amount = Math\.min\(owed, want\);/); // autopay never takes the order's total
  assert.equal((contracts.match(/\$\{askedSql\('i'\)\} total_cents/g) || []).length, 3); // the agreement's detail, what is asked for when due, the client's own view
  assert.match(contracts, /\$\{askedSql\('i'\)\} - coalesce\(\(select sum\(p\.amount_cents\) from money_payments p where p\.invoice_id=i\.id\), 0\) owed/);
  assert.match(contracts, /totalCents: askedCents\(i\), owedCents: st\.owedCents/);
  assert.match(money, /select sum\(\$\{askedSql\('i'\)\}\) from money_invoices i where i\.contract_id=c\.id/);
  assert.match(server, /select sum\(\$\{askedSql\('i'\)\}\) from money_invoices i where i\.contract_id=c\.id/);
  assert.match(home, /i\.total_cents - coalesce\(\(select sum\(\(c->>'amountCents'\)::bigint\)/);
  // and the drafting: priced rows with the other payments as credits, only when the rows come to the agreement's total and this payment exactly
  assert.match(contracts, /const pricedOk = plan\.length >= 2 && plan\.length <= 3 && units\.length > 0 && units\.every\(u => u\.qty > 0 && u\.unitCents >= 0\);/);
  assert.match(contracts, /t\.totalCents === Number\(c\.fee\.totalCents\) && t\.balanceCents === Number\(p\.amountCents\)/);
  assert.match(contracts, /const pl = priced\(p, n - 1\) \|\| paymentLines\(p\);/);
});

test('QuickBooks gets an agreement\'s priced invoice as what it asks for: one line, its share of the tax, and no deposit', async () => {
  const { invoicePayload } = await import('../src/quickbooks.js');
  const base = { number: '11111', issued_on: '2026-12-24', due_on: '2026-12-24', lines: [{ description: 'Agent Beanie', qty: 500, rateCents: 1310 }, { description: 'Setup · Agent Beanie', qty: 1, rateCents: 15000, taxable: false }], tax_cents: 56494, tax_rate: 8.625, total_cents: 726494, due_now_label: 'Balance due' };
  const own = invoicePayload({ ...base, contract_id: 'c1', credits: [{ label: 'Deposit · invoice 11110', amountCents: 363247 }] }, { customerId: '1', itemId: '2' });
  assert.equal(own.Deposit, undefined);
  assert.deepEqual(own.Line.map(l => [l.Amount, l.SalesItemLineDetail.Qty]), [[3350, 1], [282.47, 1]]); // half the order: $3,350.00 and half the tax
  assert.equal(own.Line[0].Description, 'Balance: Agent Beanie, Setup · Agent Beanie'); assert.equal(own.Line[1].Description, 'Sales tax (8.625%)');
  assert.equal(Math.round(own.Line.reduce((a, l) => a + l.Amount * 100, 0)), 363247);
  // an invoice made in Money by hand with a deposit already paid is sent as before: every line, and QuickBooks's own Deposit
  const hand = invoicePayload({ ...base, credits: [{ label: 'Deposit paid 12/9', amountCents: 363247 }] }, { customerId: '1', itemId: '2' });
  assert.equal(hand.Deposit, 3632.47); assert.equal(hand.Line.length, 3);
  // and an agreement's one-line invoice (no credits) is untouched
  const plain = invoicePayload({ ...base, contract_id: 'c1', lines: [{ description: 'Deposit', qty: 1, rateCents: 363247 }], tax_cents: 0, total_cents: 363247, credits: [] }, { customerId: '1', itemId: '2' });
  assert.equal(plain.Line.length, 1); assert.equal(plain.Line[0].Amount, 3632.47); assert.equal(plain.Deposit, undefined);
});
