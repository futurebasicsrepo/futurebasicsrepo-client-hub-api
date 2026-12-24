// A room's Money invoices, seen from the room (src/room-money.js): a deposit paid through Stripe on an agreement counts on the client's
// card, in the room's payments and on the project, beside the store orders those were built on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { asRoomPayment, asProjectInvoice, moneyPaidSql, moneyPaidCountSql, ofRoom } from '../src/room-money.js';
import { projectFinancialRollups } from '../src/commercials.js';

test('a payment on a Money invoice reads as a row of the room\'s payments', () => {
  const p = asRoomPayment({ id: 'p1', invoice_id: 'i1', source: 'stripe', method: 'card', amount_cents: '248000', currency: 'USD', paid_on: '2026-11-22', number: '11110', project_id: 'pr1', contract_number: 'FB-C-2026-004' });
  assert.deepEqual(p, { id: 'p1', kind: 'invoice', title: 'Invoice 11110 · agreement FB-C-2026-004 · card', amount_cents: 248000, currency: 'USD', shopify_order_id: null, shopify_order_name: null, paid_at: '2026-11-22', source: 'stripe', product_id: null, project_id: 'pr1', invoice_id: 'i1', invoice_number: '11110' });
  assert.equal(asRoomPayment({ id: 'p2', source: 'manual', method: 'wire', amount_cents: 5, paid_on: '2026-12-01', number: 'A-1' }).title, 'Invoice A-1 · wire');
  assert.equal(asRoomPayment({ id: 'p3', source: 'manual', method: 'other', amount_cents: 5, paid_on: '2026-12-01', number: 'A-2' }).source, 'money-manual');
  assert.equal(asRoomPayment({ id: 'p4', source: 'quickbooks', method: 'something new', amount_cents: 5, paid_on: '2026-12-01', number: 'A-3' }).title, 'Invoice A-3');
});

test('a Money invoice reads as a project invoice: paid, or due with what has come in so far', () => {
  const base = { id: 'i1', number: '11110', total_cents: '248000', currency: 'USD', due_on: '2026-11-22', pay_url: 'https://hub.example/pay/x', created_at: '2026-11-22T00:00:00Z', project_id: 'pr1', contract_id: 'c1', contract_number: 'FB-C-2026-004' };
  const paid = asProjectInvoice({ ...base, status: 'paid', paid_cents: '248000' });
  assert.equal(paid.status, 'paid'); assert.equal(paid.amount_cents, 248000); assert.equal(paid.paid_cents, 248000); assert.equal(paid.money, true); assert.equal(paid.kind, 'agreement'); assert.equal(paid.project_id, 'pr1');
  const part = asProjectInvoice({ ...base, status: 'sent', paid_cents: '100000', contract_id: null });
  assert.equal(part.status, 'due'); assert.equal(part.paid_cents, 100000); assert.equal(part.kind, 'invoice');
  assert.equal(asProjectInvoice({ ...base, status: 'sent', paid_cents: '248000' }).status, 'paid'); // paid in full before its status caught up
  assert.equal(asProjectInvoice({ ...base, status: 'sent', paid_cents: '999999' }).paid_cents, 248000); // never more than the invoice
  // a balance invoice that lists the whole order and takes off the deposit paid on another invoice: it asks for the rest, no more
  const whole = asProjectInvoice({ ...base, number: '11111', total_cents: '496000', credits: [{ label: 'Deposit paid', amountCents: 248000 }], status: 'sent', paid_cents: '0' });
  assert.equal(whole.amount_cents, 248000); assert.equal(whole.status, 'due'); assert.equal(whole.paid_cents, 0);
  assert.equal(asProjectInvoice({ ...base, total_cents: '496000', credits: [{ amountCents: 248000 }], status: 'paid', paid_cents: '248000' }).paid_cents, 248000);
});

test('a project adds up its store invoices and its Money invoices together', () => {
  const projects = [{ id: 'pr1' }, { id: 'pr2' }];
  const store = { id: 's1', number: 'FB-1', project_id: 'pr1', amount_cents: 50000, currency: 'USD', status: 'paid' };
  const deposit = asProjectInvoice({ id: 'i1', number: '11110', total_cents: 248000, status: 'paid', paid_cents: 248000, project_id: 'pr1', contract_id: 'c1' });
  const balance = asProjectInvoice({ id: 'i2', number: '11111', total_cents: 248000, status: 'sent', paid_cents: 100000, project_id: 'pr1', contract_id: 'c1' });
  const [a, b] = projectFinancialRollups(projects, [], [], [store, deposit, balance], { internal: true });
  assert.equal(a.invoicedCents, 546000); assert.equal(a.paidCents, 398000); assert.equal(a.outstandingCents, 148000);
  assert.deepEqual(a.invoices.map(i => [i.number, i.status, Boolean(i.money)]), [['FB-1', 'paid', false], ['11110', 'paid', true], ['11111', 'due', true]]);
  assert.equal(a.invoices[2].paid_cents, 100000); assert.equal('paid_cents' in a.invoices[0], false); // a store invoice is as it was
  assert.equal(b.invoicedCents, 0); assert.equal(b.paidCents, 0); // the other project has none of it
  // without Money invoices nothing changes for a project that only has store invoices
  const [only] = projectFinancialRollups([{ id: 'pr1' }], [], [], [store, { ...store, id: 's2', number: 'FB-2', status: 'due', amount_cents: 20000 }]);
  assert.equal(only.invoicedCents, 70000); assert.equal(only.paidCents, 50000); assert.equal(only.outstandingCents, 20000);
});

test('the card\'s sums count a room by its own invoices or its projects\', never a void invoice, and never a Shopify-link payment twice', () => {
  const sum = moneyPaidSql('c.id'), count = moneyPaidCountSql('c.id');
  for (const q of [sum, count]) {
    assert.match(q, /mi\.status<>'void'/);
    assert.ok(q.includes(ofRoom('mi', 'c.id')));
    assert.match(q, /mi\.client_id=c\.id or mi\.project_id in \(select id from projects where client_id=c\.id\)/);
    assert.match(q, /not \(mp\.source='shopify' and exists\(select 1 from payments p2 where p2\.client_id=c\.id and p2\.amount_cents=mp\.amount_cents/);
  }
  const server = readFileSync(new URL('../src/server.js', import.meta.url), 'utf8');
  assert.match(server, /from payments py where py\.client_id=c\.id\) \+ \$\{moneyPaidSql\('c\.id'\)\} paid_cents/);
  assert.match(server, /from payments py where py\.client_id=c\.id\) \+ \$\{moneyPaidCountSql\('c\.id'\)\} payment_count/);
  assert.match(server, /\[\.\.\.invoices\.rows,\.\.\.moneyInvoices,\.\.\.projectOrders\(matchedOrders,invoices\.rows\)\],\{internal:true\}/); // staff see them on the project, with the store orders matched to it
  assert.match(server, /projectFinancialRollups\(projects\.rows,products\.rows,quotes\.rows,invoices\.rows\),projectMessages/); // the client's hub lists its Money invoices in their own section already
});
