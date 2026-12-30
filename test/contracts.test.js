import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPlan, checkPlan, addMonths, planWords, methodParagraph, defaultSections, renderContract, cleanContent, sendProblems, docHash, signToken, readToken, nextNumber, checkSignature, fill, schedule, dollars, isProduct, eventLabel, cleanProduct, defaultProduct, KINDS } from '../src/contracts.js';

const base = () => ({ title: 'Salon website', kind: 'website', client: { company: 'Olive Salon', address: '1 Main St, Norristown PA', signerName: 'Olive Owner', signerTitle: 'Owner', signerEmail: 'Olive@Salon.test' }, project: { name: 'Salon website' },
  scope: ['A five-page website', 'Online booking link', 'Contact form'], fee: { totalCents: 1_200_000 }, timeline: { effectiveOn: '2026-11-01', startOn: '2026-11-03', completionOn: '2026-12-15' },
  terms: { governingLaw: 'Pennsylvania' }, provider: { name: 'Future Basics', address: '10 Studio Way, Norristown PA', signerName: 'Kyle Riggle', signerTitle: 'Founder' } });
const withPlan = (c, o) => ({ ...c, plan: buildPlan({ totalCents: c.fee.totalCents, ...o }).plan });

test('a monthly plan adds up to the fixed fee to the cent, with the odd cents on the last payment, and a deposit when asked', () => {
  const r = buildPlan({ type: 'monthly', totalCents: 1_000_001, months: 3, firstDueOn: '2026-12-01', depositPct: 25, method: 'ach', autopay: true });
  assert.ok(r.plan, r.error); const sum = r.plan.installments.reduce((s, p) => s + p.amountCents, 0); assert.equal(sum, 1_000_001);
  assert.equal(r.plan.installments[0].event, 'signing'); assert.equal(r.plan.installments.length, 4);
  assert.deepEqual(r.plan.installments.slice(1).map(p => p.dueOn), ['2026-12-01', '2027-01-01', '2027-02-01']);
  assert.equal(checkPlan(r.plan, 1_000_001), null);
});

test('month ends hold: 31 January plus a month is 28 February, and the next payment goes back to the 31st', () => {
  assert.equal(addMonths('2027-01-31', 1), '2027-02-28'); assert.equal(addMonths('2027-01-31', 2), '2027-03-31'); assert.equal(addMonths('2026-11-15', 2), '2027-01-15');
  const p = buildPlan({ type: 'monthly', totalCents: 600_000, months: 3, firstDueOn: '2027-01-31' }).plan; assert.deepEqual(p.installments.map(x => x.dueOn), ['2027-01-31', '2027-02-28', '2027-03-31']);
});

test('every kind of plan is checked: wrong totals, bad dates, autopay without a method, too many payments', () => {
  assert.match(buildPlan({ type: 'monthly', totalCents: 100_000, months: 1, firstDueOn: '2026-12-01' }).error, /2 to 48/);
  assert.match(buildPlan({ type: 'monthly', totalCents: 100_000, months: 3 }).error, /first monthly payment/);
  assert.match(buildPlan({ type: 'split', totalCents: 100_000, depositCents: 100_000 }).error, /deposit/);
  assert.match(buildPlan({ type: 'full', totalCents: 0 }).error, /fixed fee/);
  const ok = buildPlan({ type: 'split', totalCents: 100_000 }).plan; assert.equal(ok.installments[0].amountCents, 50_000);
  assert.match(checkPlan({ ...ok, installments: [{ ...ok.installments[0], amountCents: 40_000 }, ok.installments[1]] }, 100_000), /add up to \$900\.00 but the fixed fee is \$1,000\.00/);
  assert.match(checkPlan({ ...ok, autopay: true, method: 'invoice' }, 100_000), /ACH or a card/);
  assert.match(checkPlan({ ...ok, installments: [{ ...ok.installments[0], dueOn: '2026-02-30', event: null }, ok.installments[1]] }, 100_000), /not a real date/);
  assert.match(checkPlan({ ...ok, installments: [{ ...ok.installments[0], dueOn: '2026-12-01' }, ok.installments[1]] }, 100_000), /either a date or/);
  const ms = buildPlan({ type: 'milestones', totalCents: 90_000, milestones: [{ label: 'Design approved', pct: 30, event: 'signing' }, { label: 'Build done', pct: 40, dueOn: '2027-01-10' }, { label: 'Launch' }] });
  assert.ok(ms.plan, ms.error); assert.deepEqual(ms.plan.installments.map(p => p.amountCents), [27_000, 36_000, 27_000]);
});

test('the plan reads back in plain words and the payment-method paragraph says exactly what the client authorizes', () => {
  const p = buildPlan({ type: 'monthly', totalCents: 1_200_000, months: 6, firstDueOn: '2026-12-01', depositCents: 300_000, method: 'either', autopay: true }).plan;
  assert.match(planWords(p), /\$3,000\.00 on signing, then 6 monthly payments of \$1,500\.00, from December 1, 2026 to May 1, 2027/);
  const m = methodParagraph(p, 'Future Basics'); assert.match(m, /authorizes Future Basics to charge the bank account \(ACH debit\) or card/); assert.match(m, /does not keep card or bank numbers/); assert.match(m, /three business days/);
  assert.match(methodParagraph({ ...p, autopay: false, method: 'invoice' }, 'Future Basics'), /email an invoice for each payment/);
  assert.deepEqual(schedule(p, { signedOn: '2026-11-02', deliveryOn: '2026-12-15' })[0].falls, '2026-11-02');
});

test('clauses fill from the contract, and a field with no value is reported instead of printed as blank', () => {
  const c = withPlan(base(), { type: 'full' });
  const r = fill('Between {{client_company}} and {{provider_name}} under {{governing_law}} {{nope}}', { client_company: 'Olive Salon', provider_name: 'Future Basics', governing_law: '' });
  assert.equal(r.text, 'Between Olive Salon and Future Basics under {{governing_law}} {{nope}}'); assert.deepEqual(r.missing.sort(), ['governing_law', 'nope']);
  const { value, error } = cleanContent(c); assert.ok(value, error);
  const doc = renderContract({ ...value, number: 'FB-C-2026-001' }); assert.deepEqual(doc.missing, []);
  const parties = doc.sections.find(s => s.id === 'parties').body; assert.match(parties, /Olive Salon/); assert.match(parties, /Future Basics \("Future Basics"\)/);
  assert.equal(doc.sections.find(s => s.id === 'fee').totalText, '$12,000.00'); assert.equal(doc.sections.find(s => s.id === 'scope').items.length, 3);
  assert.ok(!doc.sections.some(s => s.id === 'hosting'), 'hosting only appears when it is included');
  const host = renderContract({ ...value, hosting: { included: true, monthlyCents: 9900, note: '' } }); assert.match(host.sections.find(s => s.id === 'hosting').body, /\$99\.00 a month/);
});

test('what staff type is cleaned and checked, and a contract that is not ready says what is missing', () => {
  assert.match(cleanContent({ ...withPlan(base(), { type: 'full' }), client: { company: 'X', signerName: 'A', signerEmail: 'nope' } }).error, /email address/);
  assert.match(cleanContent({ ...withPlan(base(), { type: 'full' }), scope: [] }).error, /Scope of work/);
  assert.match(cleanContent({ ...base() }).error, /how the fee is paid/);
  assert.match(cleanContent({ ...withPlan(base(), { type: 'full' }), fee: { totalCents: 500_000 } }).error, /add up to/);
  const { value } = cleanContent(withPlan(base(), { type: 'full' })); assert.equal(value.client.signerEmail, 'olive@salon.test'); assert.equal(value.sections.length, defaultSections().length);
  assert.deepEqual(sendProblems(value), []);
  const bare = cleanContent({ ...withPlan(base(), { type: 'full' }), terms: {}, provider: { name: 'Future Basics' } }).value;
  const pr = sendProblems(bare); assert.ok(pr.some(x => /who signs for Future Basics/.test(x)) && pr.some(x => /law governs/.test(x)) && pr.some(x => /Future Basics' address/.test(x)), pr.join(' | '));
  assert.match(cleanContent({ ...withPlan(base(), { type: 'full' }), sections: [{ id: 'a', title: 'Only', kind: 'text', body: 'x' }] }).error, /scope of work/);
});

test('the hash changes with a single word, links are long and only their hash is kept, numbers count up within the year', () => {
  const { value } = cleanContent(withPlan(base(), { type: 'full' })); const a = docHash(renderContract(value));
  assert.equal(a, docHash(renderContract(JSON.parse(JSON.stringify(value))))); assert.match(a, /^[0-9a-f]{64}$/);
  const v2 = JSON.parse(JSON.stringify(value)); v2.scope[0] = 'A five-page website.'; assert.notEqual(a, docHash(renderContract(v2)));
  const id = '3f2c0d6e-8a41-4c53-9b7e-1d2a3b4c5d6e', t = signToken('secret', id, 1);
  assert.deepEqual(readToken('secret', t), { id, version: 1 }); assert.equal(signToken('secret', id, 1), t, 'the same link every time, so a reminder can send it again');
  assert.equal(readToken('other', t), null); assert.equal(readToken('secret', t.slice(0, -1) + (t.endsWith('A') ? 'B' : 'A')), null); assert.equal(readToken('secret', t.replace('.1.', '.2.')), null); assert.equal(readToken('secret', 'x'), null);
  assert.notEqual(signToken('secret', id, 2), t); assert.ok(t.length > 80);
  assert.equal(nextNumber([], 2026), 'FB-C-2026-001'); assert.equal(nextNumber(['FB-C-2026-001', 'FB-C-2026-009', 'FB-C-2025-044'], 2026), 'FB-C-2026-010'); assert.equal(nextNumber(['FB-C-2026-009'], 2027), 'FB-C-2027-001');
});

test('where a contract is paid (our pay page or a Shopify checkout) is kept on the plan, is not part of the wording, and an unknown one is dropped', () => {
  const pay = g => cleanContent(withPlan({ ...base(), kind: 'product' }, { type: 'split', depositPct: 50, balanceOn: 'ship', gateway: g })).value;
  const stripe = pay('stripe'), shopify = pay('shopify'), none = pay(null);
  assert.equal(stripe.plan.gateway, 'stripe'); assert.equal(shopify.plan.gateway, 'shopify'); assert.equal('gateway' in none.plan, false); assert.equal('gateway' in pay('paypal').plan, false);
  // the same terms on either: half on signing, half before production ships
  for (const c of [stripe, shopify, none]) { assert.deepEqual(c.plan.installments.map(p => p.amountCents), [600_000, 600_000]); assert.equal(c.plan.balanceOn, 'ship'); assert.match(planWords(c.plan, 'USD', 'product'), /\$6,000\.00 on signing, \$6,000\.00 before production ships/); }
  // the gateway is how the money moves, not what was agreed: the fingerprint of what is signed is the same on either
  assert.equal(docHash(renderContract(stripe)), docHash(renderContract(shopify))); assert.equal(docHash(renderContract(stripe)), docHash(renderContract(none)));
  assert.equal(JSON.stringify(renderContract(shopify)).includes('shopify'), false);
});

test('signing needs a name and both consents; automatic payments need their own, and the choice of ACH or card is recorded', () => {
  const plain = cleanContent(withPlan(base(), { type: 'full' })).value, auto = cleanContent(withPlan(base(), { type: 'monthly', months: 4, firstDueOn: '2026-12-01', method: 'either', autopay: true })).value;
  assert.match(checkSignature({ name: 'O', agree: true, esign: true }, plain).error, /full name/);
  assert.match(checkSignature({ name: '123', agree: true, esign: true }, plain).error, /full name/);
  assert.match(checkSignature({ name: 'Olive Owner', esign: true }, plain).error, /read and agree/);
  assert.match(checkSignature({ name: 'Olive Owner', agree: true }, plain).error, /electronically/);
  assert.deepEqual(checkSignature({ name: ' Olive  Owner ', title: 'Owner', agree: true, esign: true }, plain).value, { name: 'Olive Owner', title: 'Owner' });
  assert.match(checkSignature({ name: 'Olive Owner', agree: true, esign: true, method: 'ach' }, auto).error, /authorize the automatic payments/);
  assert.match(checkSignature({ name: 'Olive Owner', agree: true, esign: true, autopay: true }, auto).error, /ACH or card/);
  assert.deepEqual(checkSignature({ name: 'Olive Owner', agree: true, esign: true, autopay: true, method: 'card' }, auto).value, { name: 'Olive Owner', title: '', autopay: true, method: 'card' });
  assert.equal(dollars(1_200_000), '$12,000.00');
});

import { contractPdf } from '../src/contract-pdf.js';
test('the contract prints as a PDF on the letterhead, and once signed it has a certificate page with the fingerprint', async () => {
  const { value } = cleanContent(withPlan(base(), { type: 'monthly', months: 6, firstDueOn: '2026-12-01', depositPct: 20, method: 'ach', autopay: true }));
  const rendered = renderContract({ ...value, number: 'FB-C-2026-001', hosting: { included: true, monthlyCents: 9900, note: '' } });
  const pages = buf => (buf.toString('latin1').match(/\/Type \/Page\b/g) || []).length;
  const draft = await contractPdf(rendered, { status: 'draft' }); assert.equal(draft.subarray(0, 5).toString(), '%PDF-'); assert.ok(draft.length > 8000);
  const hash = docHash(rendered), at = '2026-11-02T15:04:00Z';
  const signed = await contractPdf(rendered, { status: 'executed', hash, sentAt: '2026-11-01T10:00:00Z', clientSignature: { name: 'Olive Owner', title: 'Owner', at, ip: '203.0.113.9', ua: 'Mozilla/5.0 (iPhone)', esign: true, agree: true, method: 'ach', autopay: true }, providerSignature: { name: 'Kyle Riggle', title: 'Founder', at: '2026-11-01T10:00:00Z', ip: '198.51.100.2', ua: 'x' }, events: [{ kind: 'viewed', at: '2026-11-02T14:50:00Z', ip: '203.0.113.9', meta: { ua: 'Mozilla/5.0 (iPhone)' } }] });
  assert.equal(pages(signed), pages(draft) + 1, 'one page more: the certificate');
  const odd = await contractPdf(renderContract({ ...value, client: { ...value.client, company: '株式会社 Olive' }, number: 'FB-C-2026-002' }), { status: 'sent' }); assert.equal(odd.subarray(0, 5).toString(), '%PDF-');
});

// ---- physical product agreements ----
const prod = (o = {}) => ({ ...base(), title: 'Trail hat', kind: 'product', project: { name: 'Trail hat' }, scope: ['A complete tech pack', 'Two rounds of samples'], product: { categories: ['headwear'], production: { mode: 'direct' }, ...(o.product || {}) }, ...o, plan: buildPlan({ type: 'split', totalCents: 1_200_000 }).plan });

test('a physical product agreement has its own clauses: samples, production, quality, compliance, shipping, tooling', () => {
  assert.equal(KINDS.product, 'Physical product development'); assert.ok(isProduct('product') && !isProduct('website'));
  const ids = defaultSections('product').map(s => s.id), digital = defaultSections().map(s => s.id);
  for (const id of ['samples', 'production', 'quality', 'compliance', 'shipping']) assert.ok(ids.includes(id), id);
  assert.ok(!ids.includes('hosting'), 'no hosting clause for a hat'); assert.ok(digital.includes('hosting') && !digital.includes('samples'), 'the digital wording is unchanged');
});

test('a product contract renders with every merge field filled and nothing left to fix but the usual details', () => {
  const c = cleanContent(prod(), { settings: { providerName: 'Future Basics' } }); assert.ok(c.value, JSON.stringify(c.errors));
  const r = renderContract({ ...c.value, number: 'FB-C-2026-009' }); assert.deepEqual(r.missing, []);
  const text = JSON.stringify(r.sections);
  assert.match(text, /up to 2 rounds of samples/); assert.match(text, /FOB/); assert.match(text, /2\.5 for major defects/); assert.match(text, /small-part and lead rules/);
  assert.match(r.sections.find(s => s.id === 'production').body, /places each order directly with the factory/);
  assert.deepEqual(sendProblems(c.value, {}), [], 'a product contract can be sent when the usual details are there');
});

test('by default we order from the factory, and the client is told it never sees factory prices', () => {
  assert.equal(defaultProduct().production.mode, 'through_us');
  const r = renderContract(cleanContent(prod({ product: { production: undefined } })).value), body = r.sections.find(s => s.id === 'production').body;
  assert.match(body, /Future Basics places each production order with the factory itself/); assert.match(body, /What we pay the factory, our factory quotations and our margin are our own business and are not shown to the Client/);
  assert.match(body, /Because we supply the goods, we answer to the Client for them/); assert.match(body, /unit price the Client pays/);
  assert.ok(!/factory\'s written quotation/.test(body) && !/pays the factory directly/.test(body));
});

test('who places production orders changes the production clause, and "not covered" leaves it out', () => {
  const via = renderContract(cleanContent(prod({ product: { production: { mode: 'through_us', depositPct: 40 } } })).value);
  assert.match(via.sections.find(s => s.id === 'production').body, /a 40% deposit before we place the order/);
  const none = renderContract(cleanContent(prod({ product: { production: { mode: 'none' } } })).value);
  assert.ok(!none.sections.some(s => s.id === 'production'));
});

test('electronics add the electrical and battery rules; several categories are all listed', () => {
  const r = renderContract(cleanContent(prod({ product: { categories: ['electronics', 'apparel'] } })).value), t = r.sections.find(s => s.id === 'compliance').body;
  assert.match(t, /FCC, UL, CE and UKCA/); assert.match(t, /lithium batteries/); assert.match(t, /flammability/);
  const plain = renderContract(cleanContent(prod({ product: { categories: [] } })).value).sections.find(s => s.id === 'compliance').body;
  assert.match(plain, /any labelling, safety, testing and certification rules/);
});

test('product options are cleaned: unknown categories and shipping terms fall back, numbers are held in range', () => {
  const p = cleanProduct({ categories: ['hats', 'footwear', 'footwear'], sampleRounds: 99, incoterm: 'CIF', aql: '', production: { mode: 'sell it', depositPct: 500 } });
  assert.deepEqual(p.categories, ['footwear']); assert.equal(p.sampleRounds, 10); assert.equal(p.incoterm, defaultProduct().incoterm); assert.equal(p.aql, defaultProduct().aql);
  assert.deepEqual(p.production, { mode: 'through_us', depositPct: 100 }, 'we order from the factory unless told otherwise');
  assert.equal(cleanContent(prod()).value.hosting.included, false, 'a product contract never carries hosting');
  assert.equal(cleanContent(withPlan(base(), { type: 'full' })).value.product, undefined, 'a digital contract carries no product block');
});

test('a payment that waits for the work reads "on final sample approval" for a product and "on delivery" for digital work', () => {
  assert.equal(eventLabel('delivery', 'product'), 'On final sample approval'); assert.equal(eventLabel('delivery', 'website'), 'On delivery'); assert.equal(eventLabel('signing', 'product'), 'On signing');
  const plan = buildPlan({ type: 'split', totalCents: 1_000_000 }).plan;
  assert.match(planWords(plan, 'USD', 'product'), /on final sample approval/); assert.match(planWords(plan, 'USD'), /on delivery/);
  const sch = renderContract(cleanContent(prod()).value).sections.find(s => s.kind === 'schedule');
  assert.equal(sch.rows[1].when, 'On final sample approval'); assert.match(sch.summary, /on final sample approval/);
});

test('factory introductions: the client agrees not to go around us, for a period set per contract', () => {
  assert.equal(defaultProduct().circumventionMonths, 24); assert.ok(defaultSections('product').some(x => x.id === 'circumvention') && !defaultSections().some(x => x.id === 'circumvention'), 'only the product agreement has it');
  const r = renderContract(cleanContent(prod({ product: { circumventionMonths: 36 } })).value), t = r.sections.find(x => x.id === 'circumvention');
  assert.equal(t.title, 'Factory introductions'); assert.match(t.body, /For 36 months after the date of this agreement/); assert.match(t.body, /except through us/); assert.match(t.body, /already worked with before we introduced it/); assert.deepEqual(r.missing, []);
  assert.equal(cleanProduct({ circumventionMonths: 0 }).circumventionMonths, 0, 'zero turns the clause off'); assert.equal(cleanProduct({ circumventionMonths: 9999 }).circumventionMonths, 120); assert.equal(cleanProduct({}).circumventionMonths, 24);
});

test('the factory introductions clause is optional per contract: zero months leaves it out', () => {
  const off = renderContract(cleanContent(prod({ product: { circumventionMonths: 0 } })).value);
  assert.ok(!off.sections.some(x => x.id === 'circumvention') && !/Factory introductions/.test(JSON.stringify(off.sections)), 'no clause, and nothing else refers to it');
  assert.deepEqual(off.missing, []); assert.ok(renderContract(cleanContent(prod()).value).sections.some(x => x.id === 'circumvention'), 'on by default');
});

test('a draft saved before its payment plan was worked out is never sent as payment in full', () => {
  const draft = cleanContent({ ...base(), fee: { totalCents: 800_000 } }, { lenient: true }).value; // the form had no plan yet (a monthly plan with no first date)
  assert.equal(draft.plan.type, 'full'); assert.equal(draft.plan.unset, true);
  const again = cleanContent(draft, {}); // what the send does with the saved content
  assert.ok(sendProblems(again.value || draft).some(p => /payment plan was never set/.test(p)));
  // a plan chosen in the form goes out as chosen
  const monthly = buildPlan({ type: 'monthly', totalCents: 800_000, months: 8, firstDueOn: '2026-12-01', method: 'card', autopay: true }).plan;
  const chosen = cleanContent({ ...base(), fee: { totalCents: 800_000 }, plan: monthly }, {}).value;
  assert.ok(!chosen.plan.unset); assert.equal(chosen.plan.installments.length, 8); assert.ok(chosen.plan.installments.every(p => p.amountCents === 100_000));
  assert.ok(!sendProblems(chosen).some(p => /payment plan/.test(p)));
});

test('a product priced per unit: the total is the lines, the price clause says so, and the lines show on the contract and its PDF', async () => {
  const c = withPlan({ ...base(), kind: 'product', product: { categories: ['headwear'] }, sections: defaultSections('product'), fee: { charge: 'unit', totalCents: 750000, currency: 'USD', units: [{ item: 'Retro World hat, embroidered', qty: 400, unitCents: 1850 }, { item: 'Hang tags', qty: 400, unitCents: 25 }, { item: '', qty: 3, unitCents: 100 }] } }, { type: 'full' });
  const { value, error } = cleanContent(c); assert.ok(value, error);
  assert.equal(value.fee.totalCents, 400 * 1850 + 400 * 25, 'the total is the lines, not what was sent');
  assert.equal(value.fee.units.length, 2, 'a line with no item is dropped');
  const doc = renderContract({ ...value, number: 'FB-C-2026-009' }), fee = doc.sections.find(s => s.kind === 'fee');
  assert.equal(fee.title, 'Price'); assert.match(fee.body, /set per unit/); assert.equal(fee.units[0].amountText, '$7,400.00'); assert.equal(fee.totalText, '$7,500.00');
  const pdf = await contractPdf(doc, { status: 'draft' }); assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
  // per unit with no lines is refused; a website cannot be priced per unit
  assert.match(cleanContent({ ...c, fee: { charge: 'unit', units: [] } }).error, /at least one item/);
  const web = cleanContent(withPlan({ ...base(), fee: { charge: 'unit', totalCents: 500000, currency: 'USD', units: [{ item: 'Page', qty: 5, unitCents: 1 }] } }, { type: 'full' })).value; assert.equal(web.fee.totalCents, 500000); assert.equal(web.fee.units, undefined);
});

test('priced per unit with one-off lines, a discount and sales tax on the products only: setup and freight are not taxed, and the clause, table and production wording say so', () => {
  const lines = [{ item: 'Match Book', qty: 6000, unitCents: 65 }, { item: 'Setup · Match Book', qty: 1, unitCents: 18000, taxable: false }, { item: 'Freight · Match Book', qty: 1, unitCents: 88000, taxable: false }, { item: 'Discount', qty: 1, unitCents: -6000 }];
  const c0 = { ...base(), kind: 'product', sections: defaultSections('product'), fee: { charge: 'unit', units: lines, taxRatePct: 6 } };
  const c = cleanContent({ ...c0, plan: buildPlan({ totalCents: 513_040, type: "full" }).plan }, { settings: {} });
  assert.ok(!c.error, c.error);
  assert.deepEqual({ sub: c.value.fee.subtotalCents, taxed: c.value.fee.taxableCents, tax: c.value.fee.taxCents, total: c.value.fee.totalCents, rate: c.value.fee.taxRatePct }, { sub: 490_000, taxed: 384_000, tax: 23_040, total: 513_040, rate: 6 }, '6000 × $0.65 + $180 + $880 − $60; 6% on the products less the discount only');
  const r = renderContract({ ...c.value, number: 'FB-C-T' }, { providerName: 'Future Basics' });
  const fee = r.sections.find(s => s.kind === 'fee');
  assert.equal(fee.title, 'Price'); assert.equal(fee.totalText, '$5,130.40'); assert.equal(fee.subtotalText, '$4,900.00'); assert.equal(fee.taxLabel, 'Sales tax, 6%, on $3,840.00 of products', 'a contract saved before deliveries were recorded keeps its rate'); assert.equal(fee.taxText, '$230.40');
  assert.ok(fee.units.some(u => u.item === 'Freight · Match Book (no tax)') && fee.units.some(u => u.item === 'Match Book'), 'an untaxed line says so in the table');
  assert.equal(fee.units.find(u => u.item === 'Discount').amountText, '-$60.00');
  assert.match(fee.body, /Sales tax is charged at 6% on the products only \(the lines marked “no tax”, such as shipping, setup and service fees, are not taxed\)/);
  assert.match(r.sections.find(s => s.id === 'production').body, /^The goods priced above are a production run/, 'the contract is the order for the run it prices');
  assert.ok(cleanContent({ ...c0, fee: { charge: 'unit', units: [{ item: 'Match Book', qty: 10, unitCents: -5 }] } }, { settings: {}, lenient: true }).errors.some(e => /item/.test(e)), 'only a one-off line can go below zero');
  const noTax = cleanContent({ ...c0, fee: { charge: 'unit', units: lines.slice(0, 1) } }, { settings: {}, lenient: true }).value.fee;
  assert.deepEqual([noTax.taxCents, noTax.totalCents], [0, 390_000], 'no rate, no tax');
});

test('the contract PDF never leaves a page holding only a table heading: a price table that starts at the foot of a page moves whole to the next', async () => {
  const { brandDoc, table } = await import('../src/brand-pdf.js'), { contractPdf } = await import('../src/contract-pdf.js');
  // the table on its own, started just above the body's bottom inside a document that keeps a taller bottom margin (as the contract does)
  const b = brandDoc({ title: 'T', kind: 'Agreement', ref: 'T' }); b.doc.page.margins.bottom = 70; b.doc.on('pageAdded', () => { b.doc.page.margins.bottom = 70; });
  table(b, [{ h: 'Item', w: 3 }, { h: 'Qty', w: 1 }, { h: 'Unit price', w: 1 }, { h: 'Amount', w: 1 }], [['Match Book', '6000', '$0.65', '$3,900.00'], ['Setup', '1', '$180.00', '$180.00']], { y: b.bodyBottom - 6 });
  assert.equal(b.doc.bufferedPageRange().count, 2, 'one page break for the whole table, not one per heading cell');
  // and the per-unit contract that showed it
  const units = [{ item: 'Match Book', qty: 6000, unitCents: 65 }, { item: 'Setup · Match Book', qty: 1, unitCents: 18000, taxable: false }, { item: 'Freight · Match Book', qty: 1, unitCents: 88000, taxable: false }];
  const c = cleanContent({ ...base(), kind: 'product', title: 'Comet over Delphi · Q-2026-0003', sections: defaultSections('product'), scope: ['6,000 × Match Book', 'Setup · Match Book', 'Freight · Match Book'], fee: { charge: 'unit', units, taxRatePct: 6 }, plan: buildPlan({ totalCents: 519_400, type: 'split', depositPct: 50 }).plan }, { settings: {}, lenient: true });
  const pdf = await contractPdf(renderContract({ ...c.value, number: 'FB-C-T' }, { providerName: 'Future Basics' }), { status: 'draft' });
  const pages = (pdf.toString('latin1').match(/\/Type \/Page\b/g) || []).length;
  assert.ok(pages <= 7, `the agreement fits in ${pages} pages, with no page for a heading cell alone`);
});

test('sales tax follows where the goods are delivered: PA at 6% (8% Philadelphia, 7% Allegheny), other states and abroad none, none with a certificate, and nothing goes out without a delivery state', async () => {
  const { stateOf, localOf, taxRule } = await import('../src/contracts.js');
  assert.deepEqual(['12 Comet Lane, Brooklyn NY 11201, United States', '10 Studio Way, Norristown PA 19401', '1500 Market St, Philadelphia, PA 19102', '1 Grant St, Pittsburgh PA', '1 Main St, Austin, Texas', 'Unit 4, London, United Kingdom', 'nowhere in particular'].map(stateOf), ['NY', 'PA', 'PA', 'PA', 'TX', 'INTL', '']);
  assert.deepEqual([localOf('1500 Market St, Philadelphia, PA'), localOf('1 Grant St, Pittsburgh PA'), localOf('Norristown PA')], ['philadelphia', 'allegheny', 'none']);
  const lines = [{ item: 'Match Book', qty: 6000, unitCents: 65 }, { item: 'Freight', qty: 1, unitCents: 88000, taxable: false }];
  const fee = delivery => cleanContent({ ...base(), kind: 'product', sections: defaultSections('product'), fee: { charge: 'unit', units: lines, taxRatePct: 6, delivery } }, { settings: { taxRatePct: 6 }, lenient: true }).value;
  const cases = [[{ state: 'PA' }, 6, 23_400], [{ state: 'PA', local: 'philadelphia' }, 8, 31_200], [{ state: 'PA', local: 'allegheny' }, 7, 27_300], [{ state: 'NY' }, 0, 0], [{ state: 'INTL' }, 0, 0], [{ state: 'PA', exempt: true }, 0, 0], [{ state: 'NY', local: 'philadelphia' }, 0, 0]];
  for (const [d, rate, tax] of cases) { const v = fee(d); assert.deepEqual([v.fee.taxRatePct, v.fee.taxCents, v.fee.totalCents], [rate, tax, 478_000 + tax], JSON.stringify(d)); }
  const ny = fee({ state: 'NY' }), nyFee = renderContract({ ...ny, number: 'T' }, { taxRatePct: 6 }).sections.find(s => s.kind === 'fee');
  assert.equal(nyFee.taxLabel, 'Sales tax (none: delivered to New York)'); assert.equal(nyFee.taxText, '$0.00');
  assert.match(nyFee.body, /No sales tax is charged: the goods are delivered to New York, where Future Basics does not collect sales tax\. Any use tax due there is the Client's\./);
  const phl = renderContract({ ...fee({ state: 'PA', local: 'philadelphia' }), number: 'T' }, { taxRatePct: 6 }).sections.find(s => s.kind === 'fee');
  assert.equal(phl.taxLabel, 'Sales tax, 8% (Pennsylvania, Philadelphia), on $3,900.00 of products');
  assert.match(renderContract({ ...fee({ state: 'PA', exempt: true }), number: 'T' }, { taxRatePct: 6 }).sections.find(s => s.kind === 'fee').body, /resale or exemption certificate/);
  assert.ok(sendProblems(fee({}), { taxRatePct: 6 }).some(p => /where the goods are delivered/.test(p)), 'no delivery state, not ready to send');
  assert.ok(!sendProblems(fee({ state: 'NY' }), { taxRatePct: 6 }).some(p => /delivered/.test(p)));
  assert.equal(taxRule({ state: 'PA' }, 6.5).ratePct, 6.5, 'the PA rate comes from Settings');
});

test('a product contract chooses when its balance falls due: on final sample approval (the default) or before production ships', () => {
  const ship = buildPlan({ type: 'split', totalCents: 496000, depositPct: 50, balanceOn: 'ship' }).plan, sample = buildPlan({ type: 'split', totalCents: 496000, depositPct: 50 }).plan;
  assert.equal(ship.balanceOn, 'ship'); assert.equal(sample.balanceOn, undefined, 'the default is not stored');
  assert.equal(buildPlan({ type: 'split', totalCents: 496000, balanceOn: 'whenever' }).plan.balanceOn, undefined, 'an unknown choice is dropped');
  assert.equal(planWords(ship, 'USD', 'product'), '$2,480.00 on signing, $2,480.00 before production ships');
  assert.equal(planWords(sample, 'USD', 'product'), '$2,480.00 on signing, $2,480.00 on final sample approval');
  assert.equal(planWords(ship, 'USD', 'website'), '$2,480.00 on signing, $2,480.00 on delivery', 'digital work is always on delivery');
  assert.deepEqual([eventLabel('delivery', 'product', ship), eventLabel('delivery', 'product', sample), eventLabel('signing', 'product', ship)], ['Before production ships', 'On final sample approval', 'On signing']);
  // kept through cleaning for a product only, and printed in the schedule and the timeline
  const prod = { ...base(), kind: 'product', product: { categories: ['headwear'] }, sections: defaultSections('product'), fee: { totalCents: 496000, currency: 'USD' }, timeline: { effectiveOn: '2026-11-21', startOn: '2026-11-24', completionOn: '2027-01-15' }, plan: ship };
  const { value } = cleanContent(prod); assert.equal(value.plan.balanceOn, 'ship');
  assert.equal(cleanContent({ ...prod, kind: 'website', sections: defaultSections() }).value.plan.balanceOn, undefined);
  const r = renderContract({ ...value, number: 'FB-C-2026-009' }, {}), sched = r.sections.find(s => s.kind === 'schedule'), tl = r.sections.find(s => s.kind === 'timeline');
  assert.deepEqual(sched.rows.map(x => x.when), ['On signing', 'Before production ships']); assert.match(sched.summary, /before production ships/);
  assert.ok(tl.rows.some(x => x[0] === 'Estimated ship date'), JSON.stringify(tl.rows));
  const r2 = renderContract({ ...cleanContent({ ...prod, plan: sample }).value, number: 'FB-C-2026-010' }, {});
  assert.deepEqual(r2.sections.find(s => s.kind === 'schedule').rows.map(x => x.when), ['On signing', 'On final sample approval']);
});

test('a client who signs with a finger has their ink on the PDF', async () => {
  const sharp = (await import('sharp')).default;
  const { value } = cleanContent(withPlan(base(), { type: 'monthly', months: 6, firstDueOn: '2026-12-01', depositPct: 20, method: 'ach', autopay: true }));
  const rendered = renderContract({ ...value, number: 'FB-C-2026-001', hosting: { included: true, monthlyCents: 9900, note: '' } });
  const inkPng = await sharp({ create: { width: 300, height: 90, channels: 4, background: { r: 31, g: 47, b: 134, alpha: 1 } } }).png().toBuffer();
  const images = buf => (buf.toString('latin1').match(/\/Subtype \/Image/g) || []).length;
  const state = ink => ({ status: 'signed_by_client', hash: 'h', sentAt: '2026-11-01T10:00:00Z', clientSignature: { name: 'Olive Owner', at: '2026-11-02T15:04:00Z', esign: true, agree: true, ...ink }, providerSignature: null, events: [] });
  const typed = await contractPdf(rendered, state({})), drawn = await contractPdf(rendered, state({ ink: '0b6c7c3e-1b2a-4c3d-9e8f-0123456789ab', inkPng }));
  assert.ok(images(drawn) > images(typed), 'the drawn signature is on the signing line (a picture with its transparency)');
});

test('payment terms: a dated payment is invoiced on its date and falls due the terms later, which is when an automatic payment is taken', () => {
  const { plan } = buildPlan({ type: 'monthly', totalCents: 3000000, months: 6, firstDueOn: '2027-01-01', method: 'either', autopay: true, netDays: 30 });
  assert.equal(plan.netDays, 30);
  const s = schedule(plan, { signedOn: '2026-12-21' });
  assert.deepEqual([s[0].issueOn, s[0].falls], ['2027-01-01', '2027-01-31']);
  assert.deepEqual([s[1].issueOn, s[1].falls], ['2027-02-01', '2027-03-03']);
  assert.match(planWords(plan), /6 monthly payments of \$5,000\.00, invoiced from January 1, 2027 to June 1, 2027, each due 30 days after its invoice/);
  assert.match(methodParagraph(plan, 'Future Basics'), /invoiced on its date, and we email the invoice that day; it shows the date it was sent and its due date, 30 days later \(net 30\), and the payment is taken on that due date/);
  // a payment on signing is due at once, terms or not
  const split = buildPlan({ type: 'split', totalCents: 10000, netDays: 30 }).plan; assert.equal(split.netDays, undefined);
  assert.equal(schedule(split, { signedOn: '2026-12-21' })[0].falls, '2026-12-21');
  // none: as before
  const plain = buildPlan({ type: 'monthly', totalCents: 1000000, months: 2, firstDueOn: '2027-01-01' }).plan;
  assert.equal(plain.netDays, undefined); assert.equal(schedule(plain, { signedOn: '2026-12-21' })[0].falls, '2027-01-01'); assert.equal(schedule(plain, {})[0].issueOn, undefined);
  assert.match(buildPlan({ type: 'monthly', totalCents: 1000000, months: 2, firstDueOn: '2027-01-01', netDays: 120 }).error, /0 to 90 days/);
  assert.match(checkPlan({ ...plan, netDays: 200 }, 3000000), /0 to 90 days/);
});

test('payment terms show on the agreement: each row says when it is invoiced and when it is due, and the terms survive cleaning', () => {
  const { plan } = buildPlan({ type: 'monthly', totalCents: 3000000, months: 6, firstDueOn: '2027-01-01', method: 'invoice', netDays: 30 });
  const c = cleanContent({ title: 'Store', kind: 'other', client: { company: 'Client Co', signerName: 'A B', signerEmail: 'a@b.test', address: '1 Main St, City, ST 00000' }, fee: { totalCents: 3000000 }, plan, scope: ['Run the store'], sections: defaultSections('other') }, { lenient: true });
  assert.equal(c.value.plan.netDays, 30);
  const sch = renderContract(c.value).sections.find(x => x.kind === 'schedule');
  assert.equal(sch.rows[0].when, 'Invoiced January 1, 2027, due January 31, 2027');
  assert.match(sch.body, /We email an invoice for each payment, with a link to pay it online\. Each dated payment is invoiced on its date/);
});

test('rates instead of a fixed fee: the agreement leads with the rates and never shows the scheduled total as a fee', async () => {
  const { plan } = buildPlan({ type: 'monthly', totalCents: 3000000, months: 6, firstDueOn: '2027-01-01', method: 'either', autopay: true, netDays: 30 });
  const rates = [{ label: 'Store operation', price: '$5,000 a month', terms: 'Invoiced on the 1st, net 30' }, { label: 'Fulfilment', price: '$13.00 per order, plus shipping', terms: 'Billed monthly, net 30' }, { label: 'x', price: '' }];
  const c = cleanContent({ title: 'Store', kind: 'product', client: { company: 'Client Co', signerName: 'A B', signerEmail: 'a@b.test', address: '1 Main St, City, ST 00000' }, fee: { totalCents: 3000000, charge: 'rates', rates }, plan, scope: ['Run the store'], sections: defaultSections('product') }, { lenient: true });
  assert.deepEqual(c.value.fee.rates.map(r => r.label), ['Store operation', 'Fulfilment'], 'a rate without a price is dropped');
  assert.equal(c.value.fee.charge, 'rates'); assert.equal(c.value.fee.totalCents, 3000000);
  const r = renderContract(c.value), fee = r.sections.find(s => s.kind === 'fee');
  assert.equal(fee.title, 'Fees'); assert.equal(fee.totalText, undefined); assert.equal(fee.rates[0].price, '$5,000 a month');
  assert.match(cleanContent({ ...c.value, fee: { totalCents: 3000000, charge: 'rates', rates: [] } }, { lenient: true }).errors.join(), /at least one rate/);
  const buf = await contractPdf(r, { status: 'draft', hash: '', sentAt: null, clientSignature: null, providerSignature: null, declined: null, events: [] });
  assert.equal(buf.slice(0, 5).toString(), '%PDF-');
});

test('an agreement invoice knows which payment it is and whether it is too soon to ask for it', async () => {
  const { paymentOf } = await import('../src/contracts.js');
  const plan = buildPlan({ type: 'monthly', totalCents: 600000, months: 5, firstDueOn: '2027-01-15', depositPct: null, depositCents: 100000, method: 'card', autopay: true }).plan;
  const c = { content: { kind: 'website', plan }, client_signature: { at: '2026-12-30T18:18:47Z' } };
  const dep = paymentOf(c, 1, '2026-12-30'), last = paymentOf(c, 6, '2026-12-30');
  assert.deepEqual([dep.seq, dep.of, dep.falls, dep.early], [1, 6, '2026-12-30', false], 'the deposit is due the day it is signed');
  assert.deepEqual([last.seq, last.of, last.falls, last.early], [6, 6, '2027-05-15', true], 'the last month is months away');
  assert.equal(paymentOf(c, 6, '2027-05-15').early, false, 'and is asked for on its day');
  assert.equal(paymentOf(c, 7, '2026-12-30'), null); assert.equal(paymentOf(null, 1), null);
  // with payment terms it is the invoice date that counts, not the due date
  const net = { ...c, content: { kind: 'website', plan: buildPlan({ type: 'monthly', totalCents: 300000, months: 3, firstDueOn: '2027-01-01', method: 'card', autopay: true, netDays: 30 }).plan } };
  assert.equal(paymentOf(net, 1, '2026-12-31').early, true); assert.equal(paymentOf(net, 1, '2027-01-01').early, false, 'sent on its invoice date is not early');
  // a balance that waits for an event is early until the event is recorded
  const order = { content: { kind: 'product', plan: buildPlan({ type: 'split', totalCents: 300000, depositPct: 50, method: 'card', autopay: true, balanceOn: 'ship' }).plan, timeline: { completionOn: '2027-01-10' } }, client_signature: { at: '2027-01-01T00:00:00Z' } };
  const bal = paymentOf(order, 2, '2027-02-01'); assert.equal(bal.early, true, 'an estimated date does not make it due'); assert.ok(bal.waits); assert.equal(paymentOf({ ...order, delivered_on: '2027-02-01' }, 2, '2027-02-01').early, false);
});
