// Automatic payments on a signed contract, through QuickBooks Payments (server G, with a stand-in for Intuit on port 3133): the client's card or bank account goes
// from the browser to the payment provider and only a token reaches us; each payment is taken on its due date, once; a declined card is retried once and then left to a person;
// a bank debit settles later; a payment that was taken is booked in QuickBooks and the ledger exactly once, even when QuickBooks is down at that moment.
import http from 'node:http';
import { createRequire } from 'node:module';
import { journey, ok, summary, api, jpeg, sleep, sql, stamp, forge, sharp, signWithFinger } from './lib.mjs';
import { buildPlan } from '../../src/contracts.js';
import { signWebhook } from '../../src/stripe-payments.js';
let playwright = null; try { playwright = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || 'playwright'); } catch {}
const BASE = 'http://127.0.0.1:3130', MOCK = 'http://127.0.0.1:3133', call = api(BASE);
const mk = async () => (await call('/v1/public/start', { body: { email: `ja-${stamp}-${Math.random().toString(36).slice(2, 7)}@chaos.test`, name: 'Autopay Admin', title: 'Autopay runner', photos: [jpeg()] } })).json;
const room = await mk(), clientId = room.client?.id;
const staff = async email => sql(`select id from users where lower(email)='${email}'`).split('\n')[0] || sql(`insert into users(client_id,email,name,role) values('${clientId}','${email}','${email.split('@')[0]}','admin') returning id`).split('\n')[0];
const kyle = await forge({ sub: await staff('kyle@thefuturebasics.com'), clientId, role: 'admin', email: 'kyle@thefuturebasics.com' }), colby = await forge({ sub: await staff('colby@thefuturebasics.com'), clientId, role: 'admin', email: 'colby@thefuturebasics.com' });
const C = (path, o = {}) => call('/v1/contracts' + path, { token: colby, ...o }), K = (path, o = {}) => call('/v1/contracts' + path, { token: kyle, ...o });
const tokenOf = link => String(link).split('/sign/')[1], P = (token, path = '', o = {}) => call(`/v1/public/contracts/${token}${path}`, o);
const outbox = async to => (await call(`/v1/dev/outbox?to=${encodeURIComponent(to)}`)).json.emails || [];
// The payment dates here are in 2029, and the clock is moved to each of them (AUTOPAY_TEST_CLOCK). They have to be in the future on the day this is run:
// a payment whose day has come is invoiced or taken at once. 2029 is no leap year, and the test cards are good until 2031.
// the receipt email carries the branded receipt PDF
const receiptPdfOn = e => !!e && e.attachments.some(a => / - Receipt R-.+\.pdf$/.test(a.filename) && a.head === '%PDF-') && /receipt, R-.+ is attached as a PDF/.test(e.text);
const SIGNER = `pay-${stamp}@salon.test`, SIGNER2 = `pay2-${stamp}@salon.test`, SIGNER3 = `pay3-${stamp}@salon.test`, SIGNER4 = `pay4-${stamp}@salon.test`, SIGNER5 = `pay5-${stamp}@salon.test`, SIGNER6 = `pay6-${stamp}@salon.test`;
const body = (n, email, plan, over = {}) => ({ title: `Autopay site ${n} ${stamp}`, kind: 'website', client: { company: `Pay Salon ${n} ${stamp}`, address: '1 Main St, Norristown PA 19401', signerName: 'Pat Payer', signerTitle: 'Owner', signerEmail: email }, project: { name: 'Salon website' }, scope: ['A five-page website', 'Booking link'], fee: { totalCents: 300000 }, timeline: { effectiveOn: '2026-11-01', startOn: '2026-11-03', completionOn: '2029-02-15' }, plan, ...over });
const sign = (o = {}) => ({ name: 'Pat Payer', title: 'Owner', agree: true, esign: true, autopay: true, ...o });
const CARD = { card: { number: '4111111111111111', expMonth: '08', expYear: '2031', cvc: '123', name: 'Pat Payer', address: { postalCode: '19401', country: 'US' } } };
const BANK = { bankAccount: { name: 'Pat Payer', routingNumber: '322079353', accountNumber: '11000000333456781', accountType: 'BUSINESS_CHECKING', phone: '2155550123' } };

// ---- the stand-in for Intuit: sign-in, the books, and the payment provider ----
const qbm = { invoices: [], customers: [], payments: [], linkPaid: [], tokens: {}, instruments: {}, charges: [], echecks: {}, deleted: [], seen: [], declines: 0, paymentsDown: false, settle: false, refreshes: 0 };
const send = (res, c, b) => { res.writeHead(c, { 'content-type': 'application/json', 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type, request-id', 'access-control-allow-methods': 'POST, GET, OPTIONS' }); res.end(JSON.stringify(b)); };
const mock = http.createServer((req, res) => {
  const chunks = []; req.on('data', c => chunks.push(c)); req.on('end', () => {
    const u = new URL(req.url, 'http://x'), raw = Buffer.concat(chunks).toString(), auth = req.headers.authorization || '', rid = req.headers['request-id'] || '';
    if (req.method === 'OPTIONS') return send(res, 204, {});
    const j = () => { try { return JSON.parse(raw || '{}'); } catch { return {}; } };
    if (u.pathname !== '/quickbooks/v4/payments/tokens') qbm.seen.push(raw);
    if (u.pathname === '/oauth2/v1/tokens/bearer') { const f = new URLSearchParams(raw); if (f.get('grant_type') === 'authorization_code') return f.get('code') === 'GOOD-CODE' ? send(res, 200, { access_token: 'AT1', refresh_token: 'RT1', expires_in: 3600, x_refresh_token_expires_in: 8640000 }) : send(res, 400, { error: 'invalid_grant' }); qbm.refreshes++; return send(res, 200, { access_token: `AT${qbm.refreshes + 1}`, refresh_token: `RT${qbm.refreshes + 1}`, expires_in: 3600, x_refresh_token_expires_in: 8640000 }); }
    // the browser asks for a one-time token: no sign-in needed, the number goes only here
    if (u.pathname === '/quickbooks/v4/payments/tokens') {
      const b = j(), t = `tok_${Math.random().toString(36).slice(2, 12)}`;
      if (b.card) { if (!/^\d{12,19}$/.test(b.card.number || '') || !b.card.cvc) return send(res, 400, { errors: [{ code: 'PMT-4000', message: 'bad card' }] }); qbm.tokens[t] = { kind: 'card', number: b.card.number }; }
      else if (b.bankAccount) { if (!/^\d{9}$/.test(b.bankAccount.routingNumber || '') || !b.bankAccount.phone) return send(res, 400, { errors: [{ code: 'PMT-4000', message: 'bad bank account' }] }); qbm.tokens[t] = { kind: 'bank', number: b.bankAccount.accountNumber, type: b.bankAccount.accountType }; }
      else return send(res, 400, { errors: [{ message: 'nothing to tokenize' }] });
      return send(res, 201, { value: t });
    }
    if (u.pathname.startsWith('/quickbooks/v4/')) {
      if (!/^Bearer AT\d$/.test(auth)) return send(res, 401, { errors: [{ code: 'AuthenticationFailed' }] });
      if (!rid) return send(res, 400, { errors: [{ code: 'PMT-4000', message: 'Request-Id is required', detail: 'requestId' }] });
      if (rid.length > 40) return send(res, 400, { errors: [{ code: 'PMT-4000', message: 'requestId is too long', detail: 'requestId' }] }); // what Intuit does
      let m = /^\/quickbooks\/v4\/customers\/(\d+)\/(cards|bank-accounts)\/createFromToken$/.exec(u.pathname);
      if (m && req.method === 'POST') { const t = qbm.tokens[j().value]; if (!t) return send(res, 400, { errors: [{ code: 'PMT-5000', message: 'unknown token', detail: 'unknown token' }] }); delete qbm.tokens[j().value]; const id = `${m[2] === 'cards' ? 'CARD' : 'BANK'}${Object.keys(qbm.instruments).length + 1}`; qbm.instruments[id] = { ...t, customer: m[1] };
        return send(res, 201, m[2] === 'cards' ? { id, number: `xxxxxxxxxxxx${t.number.slice(-4)}`, cardType: t.number.startsWith('4') ? 'Visa' : 'MasterCard', expMonth: '08', expYear: '2031' } : { id, accountNumber: `xxxxx${t.number.slice(-4)}`, accountType: t.type }); }
      m = /^\/quickbooks\/v4\/customers\/(\d+)\/(cards|bank-accounts)\/([A-Z0-9]+)$/.exec(u.pathname); if (m && req.method === 'DELETE') { qbm.deleted.push(m[3]); return send(res, 204, {}); }
      if (u.pathname === '/quickbooks/v4/payments/charges' && req.method === 'POST') {
        const b = j(), prev = qbm.charges.find(c => c.rid === rid); if (prev) return send(res, 201, prev.answer);
        const inst = qbm.instruments[b.cardOnFile]; if (!inst) return send(res, 400, { errors: [{ code: 'PMT-5001', message: 'unknown card', detail: 'The card is not on file' }] });
        const declined = qbm.declines > 0 || /0002$/.test(inst.number); if (qbm.declines > 0) qbm.declines--;
        const answer = { id: `CH${qbm.charges.length + 1}`, status: declined ? 'DECLINED' : 'CAPTURED', amount: b.amount, authCode: '1' }; qbm.charges.push({ rid, body: b, answer }); return send(res, 201, answer);
      }
      if (u.pathname === '/quickbooks/v4/payments/echecks' && req.method === 'POST') {
        const b = j(), prev = Object.values(qbm.echecks).find(c => c.rid === rid); if (prev) return send(res, 201, { id: prev.id, status: prev.status });
        const inst = qbm.instruments[b.bankAccountOnFile]; if (!inst) return send(res, 400, { errors: [{ message: 'unknown account' }] });
        const id = `EC${Object.keys(qbm.echecks).length + 1}`; qbm.echecks[id] = { id, rid, body: b, status: 'PENDING', polls: 0 }; return send(res, 201, { id, status: 'PENDING' });
      }
      m = /^\/quickbooks\/v4\/payments\/echecks\/(EC\d+)$/.exec(u.pathname); if (m) { const e = qbm.echecks[m[1]]; if (!e) return send(res, 404, {}); e.polls++; if (qbm.settle) e.status = 'SUCCEEDED'; return send(res, 200, { id: e.id, status: e.status }); }
      return send(res, 404, {});
    }
    if (u.pathname.startsWith('/v3/company/123/')) {
      if (!/^Bearer AT\d$/.test(auth)) return send(res, 401, { Fault: { Error: [{ Message: 'AuthenticationFailed' }] } });
      const sub = u.pathname.replace('/v3/company/123', '');
      if (sub === '/companyinfo/123') return send(res, 200, { CompanyInfo: { CompanyName: 'Sandbox Company', LegalName: 'Sandbox Company', Country: 'US' } });
      if (sub === '/query') { const q = u.searchParams.get('query') || ''; if (/from Customer/.test(q)) return send(res, 200, { QueryResponse: { Customer: qbm.customers.filter(c => q.includes(`'${c.DisplayName}'`)).map(c => ({ Id: c.Id, DisplayName: c.DisplayName })) } }); if (/from Item/.test(q)) return send(res, 200, { QueryResponse: { Item: [{ Id: '7', Name: 'Services' }] } }); if (/from Payment/.test(q)) return send(res, 200, { QueryResponse: { Payment: qbm.linkPaid } }); return send(res, 200, { QueryResponse: {} }); }
      if (sub === '/customer' && req.method === 'POST') { const b = j(), c = { Id: String(55 + qbm.customers.length), DisplayName: b.DisplayName }; qbm.customers.push(c); return send(res, 200, { Customer: { Id: c.Id } }); }
      if (sub === '/invoice' && req.method === 'POST') { const b = j(), id = String(9001 + qbm.invoices.length); qbm.invoices.push({ id, body: b }); return send(res, 200, { Invoice: { Id: id, DocNumber: b.DocNumber, SyncToken: '0' } }); }
      const g = /^\/invoice\/(\d+)$/.exec(sub); if (g && req.method === 'GET') return send(res, 200, { Invoice: { Id: g[1], InvoiceLink: `https://pay.test/i/${g[1]}` } });
      if (sub === '/payment' && req.method === 'POST') { if (qbm.paymentsDown) return send(res, 500, { Fault: { Error: [{ Message: 'Service unavailable', Detail: 'try later' }] } }); const b = j(), id = String(7000 + qbm.payments.length); qbm.payments.push({ id, body: b }); return send(res, 200, { Payment: { Id: id } }); }
    }
    send(res, 404, {});
  });
});
await new Promise(r => mock.listen(3133, '127.0.0.1', r));

// ---- the stand-in for Stripe: customers, Checkout pages (setup mode), payment methods, payment intents (idempotent), fees ----
const stm = { customers: [], sessions: {}, intents: {}, setups: {}, domains: [], byKey: {}, detached: [], seen: [], n: 0 };
const PMS = {
  pm_card_ok: { id: 'pm_card_ok', type: 'card', card: { brand: 'visa', last4: '4242', exp_month: 12, exp_year: 2031, wallet: { type: 'apple_pay' } } },
  pm_card_declined: { id: 'pm_card_declined', type: 'card', card: { brand: 'visa', last4: '0002', exp_month: 12, exp_year: 2031 } },
  pm_bank_ok: { id: 'pm_bank_ok', type: 'us_bank_account', us_bank_account: { account_type: 'checking', bank_name: 'STRIPE TEST BANK', last4: '6789' } },
};
const stripeMock = http.createServer((req, res) => {
  const chunks = []; req.on('data', c => chunks.push(c)); req.on('end', () => {
    const u = new URL(req.url, 'http://x'), raw = Buffer.concat(chunks).toString(), form = new URLSearchParams(raw), json = (c, b) => { res.writeHead(c, { 'content-type': 'application/json' }); res.end(JSON.stringify(b)); };
    stm.seen.push({ method: req.method, path: u.pathname, raw, auth: req.headers.authorization, idem: req.headers['idempotency-key'] || '' });
    if (!/^Bearer sk_test_/.test(req.headers.authorization || '')) return json(401, { error: { type: 'invalid_request_error', message: 'Invalid API Key provided' } });
    const g = k => form.get(k), meta = () => Object.fromEntries([...form.entries()].filter(([k]) => /^metadata\[/.test(k)).map(([k, v]) => [k.slice(9, -1), v]));
    if (u.pathname === '/v1/customers' && req.method === 'POST') { const id = `cus_${++stm.n}`; stm.customers.push({ id, email: g('email'), name: g('name') }); return json(200, { id }); }
    if (u.pathname === '/v1/checkout/sessions' && req.method === 'POST') { const id = `cs_test_${++stm.n}x${Math.random().toString(36).slice(2, 8)}`; stm.sessions[id] = { id, params: Object.fromEntries(form.entries()), types: form.getAll('payment_method_types[]'), metadata: meta(), customer: g('customer'), status: 'open', url: `http://127.0.0.1:3135/pay/${id}` }; return json(200, { id, url: stm.sessions[id].url }); }
    let m = /^\/v1\/checkout\/sessions\/(cs_[\w]+)$/.exec(u.pathname);
    if (m) { const s = stm.sessions[m[1]]; if (!s) return json(404, { error: { message: 'No such session' } }); return json(200, { id: s.id, status: s.status, mode: 'setup', customer: s.customer, metadata: s.metadata, setup_intent: s.si || null }); }
    // the embedded form: a SetupIntent our page confirms with Stripe.js, and the domain registered for Apple Pay
    if (u.pathname === '/v1/setup_intents' && req.method === 'POST') { const id = `seti_${++stm.n}x${Math.random().toString(36).slice(2, 10)}`; stm.setups[id] = { id, client_secret: `${id}_secret_${Math.random().toString(36).slice(2, 10)}`, status: 'requires_payment_method', customer: g('customer'), usage: g('usage'), types: form.getAll('payment_method_types[]'), metadata: meta(), raw }; return json(200, stm.setups[id]); }
    if (u.pathname === '/v1/payment_method_domains' && req.method === 'POST') { stm.domains.push(g('domain_name')); return json(200, { id: `pmd_${++stm.n}`, domain_name: g('domain_name') }); }
    m = /^\/v1\/setup_intents\/(seti_[\w]+)$/.exec(u.pathname); if (m && stm.setups[m[1]]) { const { raw: _r, types: _t, ...si } = stm.setups[m[1]]; return json(200, si); }
    m = /^\/v1\/setup_intents\/(seti_[\w]+)$/.exec(u.pathname); if (m) { const s = Object.values(stm.sessions).find(x => x.si?.id === m[1]); return s ? json(200, s.si) : json(404, { error: { message: 'No such setup intent' } }); }
    if (u.pathname === '/v1/payment_intents' && req.method === 'POST') {
      const key = req.headers['idempotency-key']; if (key && stm.byKey[key]) return json(stm.byKey[key].code, stm.byKey[key].body);
      const pm = g('payment_method'), id = `pi_${++stm.n}`, amount = Number(g('amount')), reply = (code, body, pi) => { if (key) stm.byKey[key] = { code, body }; if (pi) stm.intents[id] = pi; return json(code, body); };
      if (!g('payment_method') && g('confirm') !== 'true') { const pi = { id, status: 'requires_payment_method', amount, currency: g('currency'), customer: g('customer'), client_secret: `${id}_secret_${Math.random().toString(36).slice(2, 10)}`, meta: meta(), metadata: meta(), types: form.getAll('payment_method_types[]'), raw }; return reply(200, pi, pi); }
      if (!PMS[pm]) return reply(400, { error: { type: 'invalid_request_error', code: 'resource_missing', message: `No such PaymentMethod: '${pm}'` } });
      if (g('off_session') !== 'true' || g('confirm') !== 'true' || !g('customer') || g('currency') !== 'usd') return reply(400, { error: { type: 'invalid_request_error', message: 'bad request' } });
      if (pm === 'pm_card_declined') { const pi = { id, status: 'requires_payment_method', amount, last_payment_error: { message: 'Your card was declined.' } }; return reply(402, { error: { type: 'card_error', code: 'card_declined', decline_code: 'generic_decline', message: 'Your card was declined.', payment_intent: pi } }, pi); }
      const bank = pm === 'pm_bank_ok', pi = { id, status: bank ? 'processing' : 'succeeded', amount, pm, meta: meta(), types: form.getAll('payment_method_types[]') };
      return reply(200, pi, pi);
    }
    m = /^\/v1\/payment_intents\/(pi_\d+)$/.exec(u.pathname);
    if (m && req.method === 'POST') { const pi = stm.intents[m[1]]; if (!pi) return json(404, { error: { message: 'No such payment_intent' } }); if (g('amount')) pi.amount = Number(g('amount')); return json(200, pi); }
    if (m && stm.intents[m[1]]?.client_secret) { const pi = stm.intents[m[1]], { raw: _r, ...out } = pi; return json(200, { ...out, metadata: pi.meta, payment_method: pi.pm ? PMS[pi.pm] : null, amount_received: pi.status === 'succeeded' ? pi.amount : 0 }); }
    if (m) { const pi = stm.intents[m[1]]; if (!pi) return json(404, { error: { message: 'No such payment_intent' } }); const fee = Math.round(pi.amount * (pi.pm === 'pm_bank_ok' ? 0.008 : 0.029)) + (pi.pm === 'pm_bank_ok' ? 0 : 30); return json(200, { ...pi, latest_charge: pi.status === 'succeeded' ? { balance_transaction: { fee, net: pi.amount - fee } } : null }); }
    m = /^\/v1\/payment_methods\/(pm_\w+)\/detach$/.exec(u.pathname); if (m && req.method === 'POST') { stm.detached.push(m[1]); return json(200, { id: m[1] }); }
    json(404, { error: { message: `Unrecognized request URL (${req.method}: ${u.pathname})` } });
  });
});
await new Promise(r => stripeMock.listen(3135, '127.0.0.1', r));
// the client finishes on Stripe's page: the payment method is saved against the customer and the session completes
// the client pays on the pay page: Stripe.js confirms the PaymentIntent with what they entered (a card succeeds at once, a bank payment is processing)
const stripePay = (id, pm, status = null) => Object.assign(stm.intents[id], { pm, status: status || (pm === 'pm_bank_ok' ? 'processing' : 'succeeded') });
// the client finishes the embedded form: Stripe.js confirms the SetupIntent with what they entered (here, a test payment method)
const stripeConfirm = (id, pm, over = {}) => Object.assign(stm.setups[id], { status: 'succeeded', payment_method: PMS[pm], ...over });
const stripeFinish = (sessionId, pm, over = {}) => { const s = stm.sessions[sessionId]; s.status = 'complete'; s.si = { id: `seti_${sessionId.slice(8, 20).replace(/\W/g, '')}`, status: 'succeeded', customer: s.customer, metadata: s.metadata, payment_method: PMS[pm], ...over }; return s.si; };
const hook = async (type, object, { secret = 'whsec_journey', badSig = false } = {}) => { const rawBody = JSON.stringify({ id: `evt_${Math.random().toString(36).slice(2)}`, type, data: { object } }); return fetch(`${BASE}/v1/stripe/webhook`, { method: 'POST', headers: { 'content-type': 'application/json', 'stripe-signature': badSig ? 't=1,v1=00' : signWebhook({ rawBody, secret }) }, body: rawBody }); };

const today = new Date().toISOString().slice(0, 10);
// the tokens a browser would get: the number goes to the provider, never to us
const tokenFor = async b => (await (await fetch(`${MOCK}/quickbooks/v4/payments/tokens`, { method: 'POST', headers: { 'content-type': 'application/json', 'request-id': `t-${Math.random()}` }, body: JSON.stringify(b) })).json()).value;
const connect = async () => { const con = (await call('/v1/money/quickbooks/connect', { token: kyle, body: {} })).json; const st = new URL(con.url).searchParams.get('state'); const r = await fetch(`${BASE}/v1/money/quickbooks/callback?code=GOOD-CODE&realmId=123&state=${encodeURIComponent(st)}`, { redirect: 'manual' }); return { scope: new URL(con.url).searchParams.get('scope'), loc: r.headers.get('location') || '' }; };
const run = async (day, who = kyle) => (await call('/v1/contracts/autopay/run', { token: who, body: { today: day } })).json;
const planCard = buildPlan({ type: 'monthly', totalCents: 300000, months: 3, firstDueOn: '2029-01-05', depositPct: 20, method: 'card', autopay: true }).plan;
const planBank = buildPlan({ type: 'split', totalCents: 300000, depositPct: 50, method: 'ach', autopay: true }).plan;
const make = async (n, email, plan, over = {}) => { const c = (await C('', { body: { content: body(n, email, plan, over) } })).json.contract; const l = (await C(`/${c.id}/send`, { body: {} })).json.link; return { id: c.id, number: c.number, token: tokenOf(l), link: l }; };
const owed = id => sql(`select coalesce(sum(greatest(0,total_cents-coalesce((select sum((c->>'amountCents')::bigint) from jsonb_array_elements(credits) c),0))),0) - coalesce((select sum(amount_cents) from money_payments where invoice_id in (select id from money_invoices where contract_id='${id}')),0) from money_invoices where contract_id='${id}'`);

try {
  await journey('J167', 'Automatic payments through QuickBooks Payments: details go to the provider and only a token reaches us, each payment is taken once on its due date and booked in QuickBooks, a decline is retried once then left to a person, a bank debit settles later', async () => {
    await C('/settings', { method: 'PUT', body: { providerName: 'Future Basics', providerAddress: '10 Studio Way, Norristown PA', signerName: 'Kyle Riggle', signerTitle: 'Founder', governingLaw: 'Pennsylvania' } });
    const A = await make('A', SIGNER, planCard);
    ok((await P(A.token, '/sign', { body: sign({ autopay: false }) })).status === 422, 'automatic payments need the client to authorize them when signing');
    ok((await P(A.token, '/sign', { body: sign() })).status === 200, 'the client signs, authorizing automatic payments');

    // nothing can be taken before QuickBooks is connected with the payments permission
    const pay0 = (await P(A.token)).json.pay; ok(pay0 && pay0.kind === 'card' && pay0.ready === false && pay0.method === null && /debit|charge this card/.test(pay0.authorization), 'the client\'s page asks for a card, and says payment details cannot be taken yet', pay0);
    const early = await P(A.token, '/payment-method', { body: { kind: 'card', token: await tokenFor(CARD) } });
    ok(early.status === 503 && /cannot be taken just yet/.test(early.json.error) && !/QUICKBOOKS/.test(early.json.error), 'trying to add details before QuickBooks is connected is refused kindly, without internals', early.json);
    ok((await outbox('')).some(e => /tried to add payment details/.test(e.subject) && e.subject.includes(A.number)), 'staff are told a client tried, and why it did not work');
    const d0 = (await K(`/${A.id}`)).json; ok(d0.autopay && d0.autopay.ready === false && /QuickBooks is not connected/.test(d0.autopay.notReadyWhy) && d0.autopay.method === null, 'the contract page says what is missing before payments can be taken', d0.autopay && d0.autopay.notReadyWhy);

    // connect, asking for the payments permission too
    const cn = await connect(); ok(/com\.intuit\.quickbooks\.accounting com\.intuit\.quickbooks\.payment/.test(cn.scope) && /qb=connected/.test(cn.loc), 'QuickBooks is connected asking for the accounting and the payments permission', cn);
    const st = (await call('/v1/money/quickbooks/status', { token: kyle })).json; ok(st.payments.granted === true && st.payments.requested === true && st.payments.needsReconnect === false, 'Money settings say payments are allowed');
    ok((await K(`/${A.id}/countersign`, { body: {} })).status === 200, 'Future Basics countersigns: the agreement is final');
    const dr = await run(today); ok(dr.charged === 0, 'with no details on file nothing is charged');
    const inv = (await K(`/${A.id}`)).json; if (inv.invoices.length !== 4) console.log('DEBUG', JSON.stringify(inv.events.map(e => [e.kind, e.detail])), JSON.stringify(dr));
    ok(inv.invoices.length === 4, 'the invoices for every payment were drafted for the payments job', inv.invoices.length);
    ok(inv.autopay.installments.map(i => i.state).join() === 'due,scheduled,scheduled,scheduled', 'the deposit is due now and the three monthly payments are scheduled', inv.autopay.installments.map(i => i.state));

    // the client adds a card: only the token reaches us
    ok((await P(A.token, '/payment-method', { body: { kind: 'bank', token: await tokenFor(BANK) } })).status === 422, 'a bank account is refused when the agreement is paid by card');
    ok((await P(A.token, '/payment-method', { body: { kind: 'card', token: 'no spaces allowed!!' } })).status === 422, 'something that is not a token is refused');
    const nv = await P(A.token, '/payment-method', { body: { kind: 'card', token: 'tok_neverissued' } }); ok(nv.status === 422 && /not accepted \(unknown token\)/.test(nv.json.error), 'a token the provider does not know is refused, saying what the provider said', nv.json);
    const evs = (await K(`/${A.id}`)).json.events; ok(evs.some(e => e.kind === 'payment_method_failed' && /unknown token/.test(e.detail) && /PMT-5000/.test(e.detail)) && (await outbox('')).some(e => /Saving payment details failed/.test(e.subject) && /unknown token/.test(e.text)), 'what the provider said is on the contract\'s trail and in an email to staff, so the cause is visible without digging in logs');
    const saved = await P(A.token, '/payment-method', { body: { kind: 'card', token: await tokenFor(CARD) } });
    ok(saved.status === 200 && saved.json.method.label === 'Visa ending 1111' && saved.json.method.last4 === '1111', 'the card is saved on file and shown as "Visa ending 1111"', saved.json);
    ok(!qbm.seen.some(b => b.includes('4111111111111111')) && sql(`select count(*) from contract_payment_methods where consent::text like '%4111111%' or label like '%4111111%'`) === '0' && !JSON.stringify(saved.json).includes('4111111111111111'), 'the card number never reached us: not in anything we sent, stored or returned');
    const am = sql(`select kind||'|'||last4||'|'||instrument_id||'|'||(consent->>'by')||'|'||(consent->>'text' like '%charge this card%')::text from contract_payment_methods where contract_id='${A.id}' and status='active'`); ok(am === 'card|1111|CARD1|Pat Payer|true', 'we keep the provider\'s id, the last four digits and the authorization that was shown', am);

    // saving the card took the deposit that was already due, straight away, once, and booked it
    const ch1 = qbm.charges; ok(ch1.length === 1 && ch1[0].body.amount === '600.00' && ch1[0].body.cardOnFile === 'CARD1' && /^fb-[0-9a-f]{36}$/.test(ch1[0].rid), 'the deposit was taken as soon as the card was saved ($600.00, with its own request id)', ch1.map(c => [c.body.amount, c.rid]));
    ok(qbm.invoices.length === 1 && qbm.payments.length === 1 && qbm.payments[0].body.TotalAmt === 600 && qbm.payments[0].body.Line[0].LinkedTxn[0].TxnId === qbm.invoices[0].id && qbm.payments[0].body.PaymentRefNum === 'CH1', 'it is recorded in QuickBooks as a payment on that invoice, with the charge id', qbm.payments.map(p => p.body));
    ok(sql(`select count(*) from money_payments where qb_id='${qbm.payments[0].id}:${qbm.invoices[0].id}' and source='quickbooks' and method='card' and amount_cents=60000`) === '1', 'and in our ledger, once, under the key the QuickBooks sync uses');
    ok(sql(`select status from money_invoices where contract_id='${A.id}' and contract_seq=1`) === 'paid', 'the invoice is paid');
    const mail = await outbox(SIGNER); ok(mail.some(e => /Receipt: \$600\.00/.test(e.subject)) && mail.some(e => /Payment details saved/.test(e.subject)), 'the client got a receipt, and a note that the card was saved');
    ok(receiptPdfOn(mail.find(e => /Receipt: \$600\.00/.test(e.subject))) && sql(`select receipt_sent_to from money_invoices where contract_id='${A.id}' and contract_seq=1`) === SIGNER, 'the receipt PDF is attached, and Money shows the receipt as sent', mail.map(e => [e.subject, e.attachments]));
    const told = (await outbox('')).filter(e => /^\$600\.00 paid by /.test(e.subject) && e.subject.includes(A.number)); ok(told.length === 1 && /payment 1 of 4/.test(told[0].text) && /Next: \$800\.00 on January 5, 2029/.test(told[0].text) && /nothing to send/.test(told[0].text), 'staff are told once too: which payment it was, and that the next one takes itself', told.map(e => [e.subject, e.text]));
    const again = await run(today); ok(again.charged === 0 && qbm.charges.length === 1 && qbm.payments.length === 1, 'running the job again the same day takes nothing more');
    ok(sql(`select count(*) from contract_charges where contract_id='${A.id}'`) === '1', 'one attempt on record');
    // the later payments' invoices are not due: Money says so, and one sent anyway tells the client there is nothing to do
    const later = sql(`select id from money_invoices where contract_id='${A.id}' and contract_seq=2`), M2 = (p, o = {}) => call(`/v1/money/invoices/${later}${p}`, { token: kyle, ...o }), g = (await M2('')).json.invoice;
    ok(g.agreement?.seq === 2 && g.agreement.of === 4 && g.agreement.early === true && g.agreement.auto === true && /1111/.test(g.agreement.from) && g.agreement.falls === '2029-01-05' && /Taken automatically from the card on file/.test(g.notes) && !/^Paid by/.test(g.notes), 'the next invoice says it is payment 2 of 4, not due yet, and what it will be taken from', [g.agreement, g.notes]);
    ok((await M2('/send-to-client', { body: { to: SIGNER } })).status === 200, 'it can still be sent'); const ahead = (await outbox(SIGNER)).find(e => /^Invoice /.test(e.subject));
    ok(ahead && /You do not need to do anything/.test(ahead.text) && /on January 5, 2029/.test(ahead.text), 'and the client reads that it will be taken on January 5, with nothing to do', ahead && ahead.text);

    // the advance notice, three days before the first monthly payment
    const n0 = await run('2029-01-01'); ok(n0.notices === 0 && (await outbox(SIGNER)).filter(e => /Upcoming payment/.test(e.subject)).length === 0, 'no notice yet more than three days before');
    const n1 = await run('2029-01-02'); ok(n1.notices === 1 && (await outbox(SIGNER)).filter(e => /Upcoming payment: \$800\.00 on January 5, 2029/.test(e.subject)).length === 1, 'three days before, the client is told what will be taken, when and from which card');
    await run('2029-01-03'); ok((await outbox(SIGNER)).filter(e => /Upcoming payment/.test(e.subject)).length === 1, 'the notice is sent once');
    ok(qbm.charges.length === 1, 'and nothing is taken before the due date');

    // due date: a decline, then the one retry, then a person
    qbm.declines = 2; const d1 = await run('2029-01-05'); ok(d1.charged === 1 && qbm.charges.length === 2 && qbm.charges[1].answer.status === 'DECLINED', 'on the due date the card is tried, and declined');
    let ov = (await K(`/${A.id}`)).json.autopay.installments[1]; ok(ov.state === 'retry' && ov.attempts[0].status === 'failed', 'the payment shows as retrying', ov);
    const fm = await outbox(SIGNER); ok(fm.some(e => /\$800\.00 did not go through/.test(e.subject)) && fm.some(e => /\$800\.00 did not go through/.test(e.subject) && /try once more on January 8, 2029/.test(e.text)), 'the client is told, and told when the second try is', fm.map(e => e.subject));
    ok((await outbox('')).some(e => /Autopay declined: \$800\.00/.test(e.subject)), 'staff are told');
    await run('2029-01-06'); await run('2029-01-07'); ok(qbm.charges.length === 2, 'no second try before the retry date');
    const d2 = await run('2029-01-08'); ok(d2.charged === 1 && qbm.charges.length === 3, 'three days later there is exactly one retry');
    ov = (await K(`/${A.id}`)).json.autopay.installments[1]; ok(ov.state === 'failed' && ov.attempts.length === 2, 'after the second decline it stops: a person has to follow up', ov);
    ok((await outbox(SIGNER)).some(e => /We could not take \$800\.00/.test(e.subject)) && (await outbox('')).some(e => /Autopay failed twice: \$800\.00/.test(e.subject)), 'the client and staff are told it needs a person');
    await run('2029-01-20'); await run('2029-02-02'); ok(qbm.charges.length === 3 && sql(`select status from money_invoices where contract_id='${A.id}' and contract_seq=2`) === 'sent', 'nothing more is charged by itself, and the invoice stays open');

    // the client puts in a new card; a signer takes the payment
    const t2 = { card: { ...CARD.card, number: '4242424242424242' } };
    const rep = await P(A.token, '/payment-method', { body: { kind: 'card', token: await tokenFor(t2) } }); ok(rep.status === 200 && rep.json.method.label === 'Visa ending 4242' && qbm.deleted.includes('CARD1') && sql(`select count(*) from contract_payment_methods where contract_id='${A.id}' and status='active'`) === '1', 'a new card replaces the old one, and the old one is removed from the provider');
    ok((await C(`/${A.id}/autopay/charge`, { body: { seq: 2, today: '2029-02-02' } })).status === 403, 'only the people who sign for Future Basics can take a payment by hand');
    ok((await K(`/${A.id}/autopay/charge`, { body: { seq: 3, today: '2029-02-02' } })).status === 409, 'a payment that is not due yet cannot be taken early: the agreement says on its due date');
    ok((await K(`/${A.id}/autopay/charge`, { body: { seq: 1, today: '2029-02-02' } })).status === 409, 'a payment already taken cannot be taken again');
    const cn2 = await K(`/${A.id}/autopay/charge`, { body: { seq: 2, today: '2029-02-02' } }); ok(cn2.status === 200 && cn2.json.result === 'succeeded' && qbm.charges.length === 4 && qbm.charges[3].body.cardOnFile === 'CARD2', 'a signer takes the failed payment from the new card', cn2.json.error || cn2.json.result);

    // pause: nothing is taken while paused; resume: it is
    ok((await C(`/${A.id}/autopay/pause`, { body: {} })).status === 403 && (await K(`/${A.id}/autopay/pause`, { body: { reason: 'Client asked' } })).status === 200, 'a signer can pause automatic payments');
    const p1 = await run('2029-03-05'); ok(p1.charged === 0 && qbm.charges.length === 4, 'while paused nothing is taken on the due date');
    ok((await K(`/${A.id}/autopay/resume`, { body: {} })).status === 200, 'and resume them');
    const p2 = await run('2029-03-05'); ok(p2.charged === 2 && qbm.charges.length === 6 && qbm.payments.length === 4, 'after resuming, the two payments that fell due while paused (February\'s and March\'s) are taken, once each');
    await run('2029-03-06'); ok(qbm.charges.length === 6 && owed(A.id) === '0', 'nothing is left to take, and every invoice is paid');
    ok(sql(`select count(*) from money_invoices where contract_id='${A.id}' and status='paid'`) === '4', 'all four invoices are paid');
    ok((await outbox(SIGNER)).filter(e => /Receipt:/.test(e.subject)).length === 4 && (await outbox(SIGNER)).some(e => /last payment/.test(e.text)), 'four receipts, the last one saying the schedule is complete');
    const tr = (await K(`/${A.id}`)).json.events.map(e => e.kind); ok(['payment_method_saved', 'autopay_paid', 'autopay_failed', 'autopay_paused', 'autopay_resumed', 'autopay_charge_now', 'autopay_upcoming'].every(k => tr.includes(k)), 'the trail records every step', [...new Set(tr)]);
    // the page the client sees
    const cp = (await P(A.token)).json.pay; ok(cp.method && cp.method.label === 'Visa ending 4242' && cp.upcoming.every(u => u.state === 'paid'), 'the client\'s page shows the card on file and every payment as paid');
    const csp = (await fetch(`${BASE}/sign/${A.token}`)).headers.get('content-security-policy') || ''; ok(csp.includes("connect-src 'self' http://127.0.0.1:3133"), 'the signing page may talk to the payment provider and nowhere else', csp);
  });

  await journey('J168', 'Automatic payments by bank: the debit is pending until the bank settles it, nothing is taken before delivery is recorded, and a payment taken while QuickBooks is down is booked later, once', async () => {
    const B = await make('B', SIGNER2, planBank, { timeline: { effectiveOn: '2026-11-01', startOn: '2026-11-03', completionOn: '' } });
    ok((await P(B.token, '/sign', { body: sign({ name: 'Pat Payer' }) })).status === 200 && (await K(`/${B.id}/countersign`, { body: {} })).status === 200, 'signed by both');
    const pay = (await P(B.token)).json.pay; ok(pay.kind === 'bank' && pay.ready && /debit this bank account \(ACH\)/.test(pay.authorization) && /three business days/.test(pay.authorization), 'the page asks for a bank account and shows the authorization wording', pay.kind);
    ok((await P(B.token, '/payment-method', { body: { kind: 'card', token: await tokenFor(CARD) } })).status === 422, 'a card is refused when the agreement is paid by bank debit');
    qbm.paymentsDown = true; const base = qbm.payments.length;
    const saved = await P(B.token, '/payment-method', { body: { kind: 'bank', token: await tokenFor(BANK) } });
    ok(saved.status === 200 && saved.json.method.label === 'Checking account ending 6781' && saved.json.method.last4 === '6781', 'the bank account is saved and shown as "Checking account ending 6781"', saved.json);
    ok(!qbm.seen.some(b => b.includes('11000000333456781') || b.includes('322079353')) && sql(`select count(*) from contract_payment_methods where consent::text like '%6781%' and label like '%11000000%'`) === '0', 'the account and routing numbers never reached us');
    // the deposit was due on signing: the debit goes to the bank and stays pending
    ok(Object.keys(qbm.echecks).length === 1 && qbm.echecks.EC1.body.paymentMode === 'WEB' && qbm.echecks.EC1.body.amount === '1500.00' && qbm.echecks.EC1.body.bankAccountOnFile === 'BANK3', 'the deposit was sent to the bank as a $1,500.00 debit', qbm.echecks);
    let ov = (await K(`/${B.id}`)).json.autopay; ok(ov.installments[0].state === 'pending' && ov.installments[1].state === 'waiting', 'it shows as with the bank, and the balance waits for delivery', ov.installments.map(i => i.state));
    ok(qbm.payments.length === base && sql(`select count(*) from money_payments where invoice_id in (select id from money_invoices where contract_id='${B.id}')`) === '0' && (await outbox(SIGNER2)).every(e => !/Receipt/.test(e.subject)), 'nothing is booked and no receipt goes out while the debit is only pending');
    const w0 = await run(today); ok(w0.polled === 1 && Object.keys(qbm.echecks).length === 1, 'the job asks the bank how it is going and does not send it twice');
    // the bank settles it, but QuickBooks is down at that moment
    qbm.settle = true; const before = qbm.payments.length;
    const w1 = await run(today); ov = (await K(`/${B.id}`)).json.autopay;
    ok(w1.polled === 1 && ov.installments[0].state === 'paid' && qbm.payments.length === before, 'the debit settled: the payment is marked taken');
    ok(ov.installments[0].attempts[0].notBooked === true && /Service unavailable|QuickBooks/.test(ov.installments[0].attempts[0].bookError || '') && sql(`select count(*) from money_payments where invoice_id in (select id from money_invoices where contract_id='${B.id}')`) === '0', 'but QuickBooks was down: it says "taken, not yet in QuickBooks" and nothing was booked twice or lost');
    ok(receiptPdfOn((await outbox(SIGNER2)).find(e => /Receipt: \$1,500\.00/.test(e.subject))), 'the client still gets their receipt, with its PDF, though the payment is not in the books yet');
    qbm.paymentsDown = false;
    const w2 = await run(today); ok(w2.booked === 1 && qbm.payments.length === before + 1 && qbm.payments.at(-1).body.PaymentRefNum === 'EC1', 'when QuickBooks is back the next run books it, once');
    await run(today); ok(qbm.payments.length === before + 1 && sql(`select count(*) from money_payments where invoice_id in (select id from money_invoices where contract_id='${B.id}')`) === '1', 'and never again');
    // the balance is due on delivery
    const w3 = await run('2029-02-20'); ok(w3.charged === 0, 'nothing is taken for the balance until delivery is recorded, whatever the date');
    ok((await C(`/${B.id}/delivered`, { body: { on: '2029-02-15' } })).status === 403, 'only a signer records delivery');
    const dl = await K(`/${B.id}/delivered`, { body: { on: '2029-02-15' } }); ok(dl.status === 200 && dl.json.autopay.installments[1].falls === '2029-02-15', 'delivery recorded: the balance now has a due date', dl.json.autopay && dl.json.autopay.installments[1]);
    const w4 = await run('2029-02-15'); ok(w4.charged === 1 && Object.keys(qbm.echecks).length === 2 && qbm.echecks.EC2.body.amount === '1500.00', 'the balance is debited on that day');
    await run('2029-02-16'); ok((await K(`/${B.id}`)).json.autopay.installments[1].state === 'paid' && owed(B.id) === '0' && qbm.payments.length === before + 2, 'it settles, is booked, and the contract is paid in full');
    ok((await K(`/${B.id}/autopay/request-details`, { body: {} })).status === 409, 'asking for details that are already on file is refused');
  });

  await journey('J169', 'Automatic payments in a browser: the card form checks what it can before anything is sent, the number goes only to the payment provider, and the client lands on a page that says it is set up', async () => {
    if (!playwright) { ok(true, 'no browser available: skipped'); return; }
    const E = await make('E', `pay3-${stamp}@salon.test`, planCard);
    const browser = await playwright.chromium.launch();
    try {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true }), page = await ctx.newPage(); page.errs = []; page.on('pageerror', e => page.errs.push(e.message));
      const reqs = []; page.on('request', r => { if (r.method() === 'POST') reqs.push({ url: r.url(), data: r.postData() || '' }); });
      await page.goto(`${BASE}/sign/${E.token}`, { waitUntil: 'networkidle' });
      await page.fill('#sName', 'Pat Payer'); await signWithFinger(page, '#sPad'); await page.check('#sAuto'); await page.check('#sAgree'); await page.check('#sEsign'); await page.click('#sGo');
      await page.waitForSelector('#payBox .payform', { timeout: 10000 });
      ok(/Add your card/.test(await page.locator('#payBox h2').innerText()) && await page.locator('#payBox table tbody tr').count() === 4, 'right after signing the page asks for a card and shows the four payments it is for');
      ok(await page.locator('#pGo').isDisabled(), 'the button stays off until the authorization is ticked');
      const cvc = await page.locator('#cCvc').boundingBox(), zip = await page.locator('#cZip').boundingBox(); ok(cvc.x + cvc.width <= 390 && zip.x + zip.width <= 390, 'every box stays inside a phone screen (the security code no longer spills over)', [cvc, zip]);
      ok(/Test mode/.test(await page.locator('#payBox').innerText()) && /4111 1111 1111 1111/.test(await page.locator('#payBox .testnote').innerText()), 'on test books the form says to use the test card');
      await page.fill('#cNum', '4111111111111111'); ok(await page.inputValue('#cNum') === '4111 1111 1111 1111', 'the card number is grouped as it is typed');
      await page.fill('#cNum', ''); await page.locator('#cNum').pressSequentially('4111111111111111'); ok(await page.inputValue('#cNum') === '4111 1111 1111 1111', 'typed one key at a time it ends up whole, not cut short');
      await page.locator('#cNum').evaluate(el => el.setSelectionRange(9, 9)); await page.keyboard.press('Backspace'); await page.keyboard.type('1'); ok(await page.inputValue('#cNum') === '4111 1111 1111 1111', 'a digit fixed in the middle goes where the cursor is');
      await page.fill('#cNum', '378282246310005'); ok(await page.inputValue('#cNum') === '3782 822463 10005', 'an American Express number is grouped 4-6-5');
      await page.fill('#cExp', '0831'); ok(await page.inputValue('#cExp') === '08/31', 'the expiry gets its slash by itself');
      await page.fill('#cExp', '9'); ok(await page.inputValue('#cExp') === '09/', 'a month typed as 9 becomes 09');
      await page.fill('#cExp', '10/2029'); ok(await page.inputValue('#cExp') === '10/29', 'an expiry filled in by the phone as 10/2029 becomes 10/29');
      await page.fill('#cCvc', '12a3'); ok(await page.inputValue('#cCvc') === '123', 'the security code takes digits only');
      if (process.env.JOURNEY_SHOT_DIR) await page.locator('#payBox').screenshot({ path: `${process.env.JOURNEY_SHOT_DIR}/autopay-card-form.png` });
      await page.fill('#cName', 'Pat Payer'); await page.fill('#cNum', '4111 1111 1111 1112'); await page.fill('#cExp', '08/31'); await page.fill('#cCvc', '123'); await page.fill('#cZip', '19401'); await page.check('#pAuth');
      const n0 = reqs.length; await page.click('#pGo'); await page.waitForTimeout(300);
      ok(/does not look right/.test(await page.locator('#pMsg').innerText()) && reqs.length === n0, 'a card number that fails the check is stopped on the page, with nothing sent anywhere');
      await page.fill('#cNum', '4111 1111 1111 1111'); await page.fill('#cExp', '01/20'); await page.click('#pGo'); await page.waitForTimeout(200);
      ok(/expired/.test(await page.locator('#pMsg').innerText()), 'an expired card is stopped too');
      await page.fill('#cExp', '08/31'); await page.click('#pGo');
      await page.waitForFunction(() => /set up/i.test(document.querySelector('#payBox h2')?.textContent || ''), null, { timeout: 15000 });
      ok(/Visa ending 1111/.test(await page.locator('#payBox').innerText()), 'it ends on "Automatic payments are set up" with the card shown as Visa ending 1111');
      const tok = reqs.find(r => r.url.startsWith(MOCK) && r.url.endsWith('/tokens')), ours = reqs.find(r => r.url.endsWith('/payment-method'));
      ok(tok && tok.data.includes('4111111111111111') && ours && !ours.data.includes('4111') && /"token":"tok_/.test(ours.data), 'the card number went to the payment provider only; what reached us is the one-time token');
      ok(await page.locator('#cNum').count() === 0, 'and the form is gone from the page');
      ok(page.errs.length === 0, 'no page errors', page.errs);
      // staff see it on the contract
      await C(`/${E.id}/countersign`, { body: {} }).catch(() => {}); await K(`/${E.id}/countersign`, { body: {} });
      const sctx = await browser.newContext({ viewport: { width: 1200, height: 900 } }); await sctx.addInitScript(t => { try { localStorage.setItem('fb.admin.token', t); } catch {} }, kyle);
      const sp = await sctx.newPage(); await sp.goto(`${BASE}/contracts?open=${E.id}`, { waitUntil: 'networkidle' }); await sp.waitForSelector('#apBox', { timeout: 10000 });
      const txt = await sp.locator('#apBox').evaluate(el => el.textContent.replace(/\s+/g, ' ')); ok(/Visa ending 1111/i.test(txt) && /Paid/i.test(txt) && /Scheduled/i.test(txt) && /Pause automatic payments/i.test(txt), 'staff see the card on file, which payment is paid, which are scheduled, and the pause button', txt.slice(0, 200));
      if (process.env.JOURNEY_SHOT_DIR) await sp.screenshot({ path: `${process.env.JOURNEY_SHOT_DIR}/autopay-staff.png` });
    } finally { await browser.close(); }
  });

  await journey('J172', 'Payment details still owed: the signer is emailed an hour after signing and reminded every three days, three times at most, and never again once the details are on file', async () => {
    const D = await make('D', SIGNER3, planCard);
    ok((await P(D.token, '/sign', { body: sign() })).status === 200 && (await K(`/${D.id}/countersign`, { body: {} })).status === 200, 'signed by both, with automatic payments agreed and no details yet');
    const asks = async () => (await outbox(SIGNER3)).filter(e => /Add your payment details/.test(e.subject));
    await run(new Date().toISOString().slice(0, 10)); ok((await asks()).length === 0, 'nothing is sent in the first hour: they may be adding them right now');
    await run('2030-01-01'); ok((await asks()).length === 1 && !/^Reminder/.test((await asks())[0].subject), 'later, one email asks for the details');
    await run('2030-01-02'); ok((await asks()).length === 1, 'and a second run the next day sends nothing more');
    await run('2030-01-04'); ok((await asks()).length === 2 && (await asks()).filter(e => /^Reminder/.test(e.subject)).length === 1, 'three days on there is a reminder');
    await run('2030-01-07'); await run('2030-01-10'); ok((await asks()).length === 4, 'three reminders in all');
    await run('2030-01-13'); await run('2030-02-20'); ok((await asks()).length === 4, 'and then it stops');
    const E2 = await make('E2', SIGNER3.replace('pay3', 'pay4'), planCard); await P(E2.token, '/sign', { body: sign() }); await K(`/${E2.id}/countersign`, { body: {} });
    await connect(); ok((await P(E2.token, '/payment-method', { body: { kind: 'card', token: await tokenFor(CARD) } })).status === 200, 'another client adds a card');
    await run('2031-01-01'); ok((await outbox(SIGNER3.replace('pay3', 'pay4'))).every(e => !/Add your payment details/.test(e.subject)), 'and is never asked once the details are on file');
  });

  await journey('J321', 'Stripe inside our own page: with a publishable key the signing page shows Stripe\'s Payment Element in our type and colours (Apple Pay, Google Pay or a card), the details go only to Stripe, and what Stripe saved is kept, once, for this agreement only', async () => {
    ok((await K('/autopay/processor', { method: 'PUT', body: { processor: 'stripe' } })).json.payments.stripe.embedded === true, 'staff see the embedded form is on (STRIPE_PUBLISHABLE_KEY is set)');
    const S8 = SIGNER.replace('pay-', 'pay8-'), E = await make('E8', S8, planCard); await P(E.token, '/sign', { body: sign() }); await K(`/${E.id}/countersign`, { body: {} });
    const pay = (await P(E.token)).json.pay; ok(pay.embedded === true && pay.publishableKey === 'pk_test_journey' && pay.kind === 'card', 'the client page gets the form and the publishable key, never the secret one', pay);
    ok((await P(E.token, '/payment-intent', { body: { kind: 'card' } })).status === 422 && (await P(E.token, '/payment-intent', { body: { agree: true, kind: 'bank' } })).status === 422, 'it needs the authorization ticked, and the agreement\'s own kind of payment');
    const pi = await P(E.token, '/payment-intent', { body: { agree: true, kind: 'card' } }); const seti = pi.json.clientSecret && pi.json.clientSecret.split('_secret_')[0], si = stm.setups[seti];
    ok(pi.status === 200 && si && si.usage === 'off_session' && si.types.join() === 'card' && si.metadata.contract === E.id && si.metadata.consent_by === 'Pat Payer' && stm.customers.some(c => c.id === si.customer && c.email === S8), 'a SetupIntent for a card, for later payments, for this agreement and its signer', si);
    ok(!JSON.stringify(pi.json).includes('sk_test_') && sql(`select count(*) from contract_payment_methods where contract_id='${E.id}'`) === '0', 'the page gets only the one-time secret, and nothing is saved yet');
    ok((await P(E.token, '/payment-intent/complete', { body: { setupIntentId: seti } })).status === 409, 'finishing before Stripe confirmed saves nothing');
    const F9 = await make('F9', S8.replace('pay8', 'pay9'), planCard); await P(F9.token, '/sign', { body: sign() }); await K(`/${F9.id}/countersign`, { body: {} });
    const other = (await P(F9.token, '/payment-intent', { body: { agree: true, kind: 'card' } })).json.clientSecret.split('_secret_')[0]; stripeConfirm(other, 'pm_card_ok');
    ok((await P(E.token, '/payment-intent/complete', { body: { setupIntentId: other } })).status === 403, 'another agreement\'s setup cannot be used on this one');
    ok((await P(E.token, '/payment-intent/complete', { body: { setupIntentId: 'cs_nope' } })).status === 422, 'only a setup id is taken');
    stripeConfirm(seti, 'pm_card_ok');
    const done = await P(E.token, '/payment-intent/complete', { body: { setupIntentId: seti } }); ok(done.status === 200 && done.json.method.label === 'Apple Pay · Visa ending 4242', 'confirmed by Stripe, the card is kept and named for what it is', done.json);
    ok(sql(`select processor||'|'||instrument_id from contract_payment_methods where contract_id='${E.id}' and status='active'`) === 'stripe|pm_card_ok' && Object.values(stm.intents).some(x => x.meta?.contract === E.number && x.meta.seq === '1' && x.status === 'succeeded'), 'kept as a Stripe payment method, and the deposit due on signing is taken');
    ok((await P(E.token, '/payment-intent/complete', { body: { setupIntentId: seti } })).status === 200 && sql(`select count(*) from contract_payment_methods where contract_id='${E.id}'`) === '1', 'finishing twice (the page and Stripe\'s redirect) keeps it once');
    // a bank account: the form asks Stripe for a bank SetupIntent with the bank sign-in
    const B9 = await make('B9', S8.replace('pay8', 'pay8b'), planBank); await P(B9.token, '/sign', { body: sign() }); await K(`/${B9.id}/countersign`, { body: {} });
    const bi = (await P(B9.token, '/payment-intent', { body: { agree: true, kind: 'bank' } })).json; const bsi = stm.setups[bi.clientSecret.split('_secret_')[0]];
    ok(bi.kind === 'bank' && bsi.types.join() === 'us_bank_account' && /financial_connections/.test(decodeURIComponent(bsi.raw)), 'a bank account agreement gets a bank SetupIntent, with the bank sign-in', bsi && bsi.types);
    if (playwright) {
      // in a browser, with Stripe.js stood in for: the form is ours around Stripe's frame, in our type and colours
      const S9 = await make('G9', S8.replace('pay8', 'pay8c'), planCard); await P(S9.token, '/sign', { body: sign() }); await K(`/${S9.id}/countersign`, { body: {} });
      const S10 = await make('G10', S8.replace('pay8', 'pay8d'), planCard); await P(S10.token, '/sign', { body: sign() }); await K(`/${S10.id}/countersign`, { body: {} });
      // Stripe.js stood in for: the card form (Payment Element) and the Apple Pay button (Express Checkout Element), each in its own Elements group
      const FAKE = `window.Stripe=function(pk){window.__pk=pk;return{elements:function(o){var g={opts:o,submit:function(){return Promise.resolve({})},create:function(t,co){var h={};return{mount:function(sel){if(t==='payment'){window.__el=o;window.__pe=co;document.querySelector(sel).innerHTML='<div id="fakePe">Card number</div>';setTimeout(function(){h.change&&h.change({complete:true})},30)}else{window.__xo=o;window.__xe=co;window.__ece=h;document.querySelector(sel).innerHTML='<div id="fakeAp">Apple Pay</div>';setTimeout(function(){h.ready&&h.ready({availablePaymentMethods:{applePay:true,googlePay:false}})},30)}},on:function(e,f){h[e]=f}}}};return g},confirmSetup:function(o){window.__confirm=o;window.__group=o.elements.opts.appearance.variables.borderRadius;return new Promise(function(ok){window.__finish=function(){ok({setupIntent:{id:o.clientSecret.split('_secret_')[0],status:'succeeded'}})}})}}};`;
      const br = await playwright.chromium.launch(); const errs = [];
      try {
        const ctx = await br.newContext({ viewport: { width: 390, height: 844 }, isMobile: true }); await ctx.route('https://js.stripe.com/**', r => r.fulfill({ status: 200, contentType: 'application/javascript', body: FAKE }));
        const pg = await ctx.newPage(); pg.on('pageerror', e => errs.push(String(e)));
        const resp = await pg.goto(`${BASE}/sign/${S9.token}`, { waitUntil: 'networkidle' }); const csp = resp.headers()['content-security-policy'] || '';
        ok(/script-src[^;]*https:\/\/js\.stripe\.com/.test(csp) && /frame-src[^;]*https:\/\/js\.stripe\.com/.test(csp) && /connect-src[^;]*https:\/\/api\.stripe\.com/.test(csp) && /payment=\(self "https:\/\/js\.stripe\.com"/.test(resp.headers()['permissions-policy'] || ''), 'the page lets Stripe.js, its frames and Apple Pay in, and nothing else new', csp);
        await pg.waitForSelector('#fakeAp', { timeout: 10000 }); await pg.waitForSelector('#pMore:not(.hidden)', { timeout: 5000 });
        const txt = await pg.locator('#payBox').innerText();
        ok(/More payment options/.test(txt) && /Secured by Stripe/.test(txt) && await pg.locator('#pCard').isHidden() && !(await pg.locator('#cNum').count()) && !/Continue to secure payment/.test(txt), 'on a phone the Apple Pay button comes first, with the card form behind "More payment options", all on our page');
        const el = await pg.evaluate(() => ({ pk: window.__pk, mode: window.__el.mode, types: window.__el.paymentMethodTypes, font: window.__el.appearance.variables.fontFamily, primary: window.__el.appearance.variables.colorPrimary, fonts: window.__el.fonts[0].cssSrc, name: window.__pe.defaultValues.billingDetails.name, peWallets: window.__pe.wallets, xMode: window.__xo.mode, xRadius: window.__xo.appearance.variables.borderRadius, xMethods: window.__xe.paymentMethods, xLayout: window.__xe.layout }));
        ok(el.pk === 'pk_test_journey' && el.mode === 'setup' && el.types.join() === 'card' && /Space Grotesk/.test(el.font) && el.primary === '#141416' && /\/fonts\/fonts\.css$/.test(el.fonts) && el.name === 'Pat Payer', 'Stripe\'s card form is set in our type and colours, with the signer\'s name filled in', el);
        ok(el.peWallets.applePay === 'never' && el.peWallets.link === 'never' && el.xMode === 'setup' && el.xRadius === '999px' && el.xMethods.applePay === 'always' && el.xMethods.link === 'never' && el.xLayout.maxRows === 0 && el.xLayout.overflow === 'never', 'Apple Pay (and Google Pay) live only in the pill button above; the card form has no wallets or Link of its own', el);
        await pg.click('#pMore'); ok(await pg.locator('#pCard').isVisible() && (await pg.getAttribute('#pMore', 'aria-expanded')) === 'true' && await pg.locator('#pGo').isDisabled(), '"More payment options" opens the card form, whose Save waits for the authorization');
        await pg.click('#pMore'); ok(await pg.locator('#pCard').isHidden(), 'and closes it again');
        // Apple Pay without the box ticked: the sheet is not opened, and the page says why
        await pg.evaluate(() => { window.__resolved = false; window.__ece.click({ resolve: () => { window.__resolved = true; } }); });
        ok(!(await pg.evaluate(() => window.__resolved)) && /Tick the box above/.test(await pg.locator('#pMsg').innerText()) && /\bneed\b/.test(await pg.getAttribute('#pAuthBox', 'class')), 'pressing Apple Pay before ticking the authorization opens nothing and points at the box');
        await pg.check('#pAuth'); ok((await pg.locator('#pMsg').innerText()) === '', 'ticking it clears the message');
        await pg.evaluate(() => window.__ece.click({ resolve: () => { window.__resolved = true; } })); ok(await pg.evaluate(() => window.__resolved), 'with the box ticked, Apple Pay opens');
        await pg.evaluate(() => { window.__ece.confirm({ paymentFailed: () => { window.__failed = true; } }); }); await pg.waitForFunction(() => window.__confirm, null, { timeout: 10000 });
        const conf = await pg.evaluate(() => ({ secret: window.__confirm.clientSecret, redirect: window.__confirm.redirect, back: window.__confirm.confirmParams.return_url, group: window.__group }));
        const gid = conf.secret.split('_secret_')[0]; ok(stm.setups[gid]?.metadata.contract === S9.id && conf.group === '999px' && conf.redirect === 'if_required' && conf.back.includes(`/sign/${S9.token}?pay=intent`), 'the Apple Pay sheet confirms this agreement\'s setup with Stripe, staying on the page', conf);
        stripeConfirm(gid, 'pm_card_ok'); await pg.evaluate(() => window.__finish());
        await pg.waitForFunction(() => /Automatic payments are set up/.test(document.querySelector('#payBox')?.innerText || ''), null, { timeout: 10000 });
        ok(/Apple Pay · Visa ending 4242/.test(await pg.locator('#payBox').innerText()) && sql(`select label from contract_payment_methods where contract_id='${S9.id}' and status='active'`) === 'Apple Pay · Visa ending 4242', 'the page then says automatic payments are set up, on the Apple Pay card');
        // the card form, on another agreement: More payment options, the details, the box, Save
        const pg2 = await ctx.newPage(); pg2.on('pageerror', e => errs.push(String(e)));
        await pg2.goto(`${BASE}/sign/${S10.token}`, { waitUntil: 'networkidle' }); await pg2.waitForSelector('#pMore:not(.hidden)', { timeout: 10000 });
        await pg2.click('#pMore'); await pg2.check('#pAuth'); ok(await pg2.locator('#pGo').isEnabled(), 'with the card form filled in and the box ticked, Save card wakes');
        await pg2.click('#pGo'); await pg2.waitForFunction(() => window.__confirm, null, { timeout: 10000 });
        const c2 = await pg2.evaluate(() => ({ secret: window.__confirm.clientSecret, group: window.__group }));
        const g2 = c2.secret.split('_secret_')[0]; ok(stm.setups[g2]?.metadata.contract === S10.id && c2.group === '14px', 'Save card confirms with the card form, not the Apple Pay button', c2);
        stripeConfirm(g2, 'pm_card_ok'); await pg2.evaluate(() => window.__finish());
        await pg2.waitForFunction(() => /Automatic payments are set up/.test(document.querySelector('#payBox')?.innerText || ''), null, { timeout: 10000 });
        ok(sql(`select count(*) from contract_payment_methods where contract_id='${S10.id}' and status='active'`) === '1', 'and the card is kept');
        await pg2.screenshot({ path: '/tmp/j321-sign.png' }).catch(() => {});
        ok(errs.length === 0, 'no page errors', errs);
      } finally { await br.close(); }
    }
  });

  await journey('J320', 'A contract\'s invoice paid on its own (the client pays the QuickBooks link): the next sync sends the client the branded receipt with its PDF, once; a payment from weeks ago, read when QuickBooks is connected, sends nothing', async () => {
    const S7 = SIGNER.replace('pay-', 'pay7-'), H = await make('H', S7, buildPlan({ type: 'split', totalCents: 300000, depositPct: 50, method: 'ach', autopay: false }).plan);
    ok((await P(H.token, '/sign', { body: sign({ autopay: false }) })).status === 200 && (await K(`/${H.id}/countersign`, { body: {} })).status === 200, 'signed by both, paid by invoice');
    await connect();
    const inv = n => sql(`select id||'|'||greatest(0,total_cents-coalesce((select sum((c->>'amountCents')::bigint) from jsonb_array_elements(credits) c),0))||'|'||number from money_invoices where contract_id='${H.id}' and contract_seq=${n}`).split('|');
    const [i1, t1, n1] = inv(1), [i2, t2] = inv(2); ok(i1 && i2 && Number(t1) === 150000, 'its two invoices are drafted', [i1, t1, i2, t2]);
    sql(`update money_invoices set qb_id='QBL-${stamp}-1', status='sent' where id='${i1}'`); sql(`update money_invoices set qb_id='QBL-${stamp}-2', status='sent' where id='${i2}'`);
    const paid = (id, qb, cents, on) => ({ Id: id, TxnDate: on, TotalAmt: cents / 100, PaymentRefNum: '4417', PaymentMethodRef: { name: 'Visa' }, CustomerRef: { name: 'Salon' }, Line: [{ Amount: cents / 100, LinkedTxn: [{ TxnId: qb, TxnType: 'Invoice' }] }] });
    const old = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
    qbm.linkPaid.push(paid(`PL${stamp}1`, `QBL-${stamp}-1`, Number(t1), today), paid(`PL${stamp}2`, `QBL-${stamp}-2`, 50000, old));
    const sy = await call('/v1/money/quickbooks/sync', { token: kyle, body: {} }); ok(sy.status === 200 && sy.json.added >= 2, 'the sync reads both payments', sy.json);
    const rec = (await outbox(S7)).filter(e => /^Receipt for invoice/.test(e.subject));
    ok(rec.length === 1 && rec[0].subject.includes(n1) && /paid in full/.test(rec[0].subject) && rec[0].attachments.some(a => / - Receipt R-.+\.pdf$/.test(a.filename) && a.head === '%PDF-'), 'the client gets one receipt, for the invoice just paid, with its PDF', rec.map(e => [e.subject, e.attachments]));
    ok(sql(`select status||'|'||coalesce(receipt_sent_to,'') from money_invoices where id='${i1}'`) === `paid|${S7}` && sql(`select coalesce(receipt_sent_to,'-') from money_invoices where id='${i2}'`) === '-', 'Money shows that receipt as sent; the old payment sent none');
    await call('/v1/money/quickbooks/sync', { token: kyle, body: {} }); ok((await outbox(S7)).filter(e => /^Receipt for invoice/.test(e.subject)).length === 1, 'syncing again sends nothing more');
    qbm.linkPaid.length = 0;
  });

  await journey('J173', 'Automatic payments through Stripe: cards (with Apple Pay), and bank debits, are added on Stripe\'s own page, charged once on their due date, and every payment is booked in QuickBooks with Stripe\'s fee kept', async () => {
    const set = await K('/autopay/processor', { method: 'PUT', body: { processor: 'stripe' } }); ok(set.status === 200 && set.json.payments.processor === 'stripe' && set.json.payments.stripe.configured, 'staff switch automatic payments to Stripe', set.json);
    ok((await C('/autopay/processor', { method: 'PUT', body: { processor: 'quickbooks' } })).status === 403, 'only a signer can switch it back');
    const F = await make('F', SIGNER4, planCard); ok((await P(F.token, '/sign', { body: sign() })).status === 200 && (await K(`/${F.id}/countersign`, { body: {} })).status === 200, 'a card contract is signed by both');
    const pay = (await P(F.token)).json.pay; ok(pay.hosted && pay.processor === 'stripe' && pay.ready && pay.tokensUrl === null && pay.kind === 'card', 'the client page uses Stripe, not our own card form', pay);
    ok((await P(F.token, '/payment-session', { body: {} })).status === 422, 'the client has to tick the authorization first');
    const ps = await P(F.token, '/payment-session', { body: { agree: true, kind: 'bank' } }); ok(ps.status === 422, 'asking for a bank account on a card contract is refused');
    const st = await P(F.token, '/payment-session', { body: { agree: true, kind: 'card' } }); ok(st.status === 200 && /\/pay\/cs_test_/.test(st.json.url), 'the client is sent to Stripe\'s page', st.json);
    const sid = st.json.url.split('/pay/')[1], sess = stm.sessions[sid];
    ok(sess.params.mode === 'setup' && sess.params.currency === 'usd' && sess.types.join() === 'card' && sess.metadata.contract === F.id && sess.params.success_url.includes(`/sign/${F.token}`) && sess.params.success_url.includes('{CHECKOUT_SESSION_ID}') && stm.customers.some(c => c.id === sess.customer && c.email === SIGNER4), 'a setup session for a card, for this contract and this signer, that returns to the agreement page', sess.params);
    ok(sql(`select count(*) from contract_payment_methods where contract_id='${F.id}'`) === '0', 'nothing is saved until Stripe says so');
    const early = await P(F.token, '/payment-session/complete', { body: { sessionId: sid } }); ok(early.status === 409, 'coming back without finishing on Stripe saves nothing', early.json);
    stripeFinish(sid, 'pm_card_ok');
    const other = await make('F2', SIGNER5, planCard); await P(other.token, '/sign', { body: sign() }); await K(`/${other.id}/countersign`, { body: {} });
    const sid2 = (await P(other.token, '/payment-session', { body: { agree: true, kind: 'card' } })).json.url.split('/pay/')[1]; stripeFinish(sid2, 'pm_card_ok');
    ok((await P(F.token, '/payment-session/complete', { body: { sessionId: sid2 } })).status === 403, 'another agreement\'s payment page cannot be used on this one');
    const done = await P(F.token, '/payment-session/complete', { body: { sessionId: sid } }); ok(done.status === 200 && done.json.method.label === 'Apple Pay · Visa ending 4242' && done.json.method.last4 === '4242', 'back from Stripe the card is kept, and named for what it is (Apple Pay)', done.json);
    ok(sql(`select processor||'|'||kind||'|'||instrument_id from contract_payment_methods where contract_id='${F.id}' and status='active'`) === 'stripe|card|pm_card_ok', 'kept as a Stripe payment method, with only its id and last four digits');
    // the deposit that fell due on signing is taken at once
    const pi = Object.values(stm.intents).find(x => x.meta?.contract === F.number && x.meta.seq === '1'); const req1 = stm.seen.find(x => x.path === '/v1/payment_intents' && x.raw.includes(encodeURIComponent(F.number)));
    ok(pi && pi.amount === 60000 && pi.status === 'succeeded' && /idempotency|fb-ch-/.test(req1.idem) && req1.raw.includes('off_session=true') && req1.raw.includes('confirm=true') && req1.raw.includes('payment_method_types%5B%5D=card'), 'the deposit is charged off-session for $600.00 with a fixed idempotency key', { pi, idem: req1?.idem });
    const qbPay = qbm.payments.at(-1); ok(qbPay && qbPay.body.TotalAmt === 600 && qbPay.body.PaymentRefNum === pi.id.slice(0, 21) && /Stripe/.test(qbPay.body.PrivateNote), 'it is booked in QuickBooks as a payment on the invoice, referenced by the Stripe payment', qbPay);
    ok(sql(`select count(*) from money_payments where reference='${pi.id}' and source='quickbooks' and method='card' and amount_cents=60000`) === '1', 'and in our ledger, once');
    await sleep(500); ok(sql(`select fee_cents||'|'||net_cents from contract_charges where contract_id='${F.id}' and seq=1`) === '1770|58230', 'Stripe\'s fee ($17.70) and what reaches the bank ($582.30) are kept with the payment', sql(`select fee_cents||'|'||net_cents from contract_charges where contract_id='${F.id}' and seq=1`));
    const mail = await outbox(SIGNER4); ok(mail.some(e => /Receipt: \$600\.00/.test(e.subject)) && mail.some(e => /Payment details saved/.test(e.subject)), 'the client got a receipt and a note that the details are saved');
    ok(receiptPdfOn(mail.find(e => /Receipt: \$600\.00/.test(e.subject))), 'the receipt PDF is attached');
    const again = await run(today); ok(stm.seen.filter(x => x.path === '/v1/payment_intents' && x.raw.includes(encodeURIComponent(F.number))).length === 1, 'running the job again takes nothing more');
    // Stripe's webhook: refuses what is not signed by Stripe, and a repeat changes nothing
    ok((await hook('checkout.session.completed', { id: sid, mode: 'setup', metadata: { contract: F.id } }, { badSig: true })).status === 401 && (await hook('checkout.session.completed', { id: sid, mode: 'setup', metadata: { contract: F.id } }, { secret: 'whsec_other' })).status === 401, 'a webhook not signed by Stripe is refused');
    ok((await hook('checkout.session.completed', { id: sid, mode: 'setup', metadata: { contract: F.id } })).status === 200 && sql(`select count(*) from contract_payment_methods where contract_id='${F.id}'`) === '1', 'a repeated "details saved" from Stripe changes nothing');
    // a client who never made it back to our page is still saved, from Stripe's own word
    const G2 = await make('G2', SIGNER6, planCard); await P(G2.token, '/sign', { body: sign() }); await K(`/${G2.id}/countersign`, { body: {} });
    const sid3 = (await P(G2.token, '/payment-session', { body: { agree: true, kind: 'card' } })).json.url.split('/pay/')[1]; stripeFinish(sid3, 'pm_card_ok');
    ok((await hook('checkout.session.completed', { id: sid3, mode: 'setup', metadata: { contract: G2.id } })).status === 200 && sql(`select label from contract_payment_methods where contract_id='${G2.id}' and status='active'`) === 'Apple Pay · Visa ending 4242', 'a client who closed the tab on Stripe\'s page is still saved, by Stripe\'s webhook');
    // changing the card detaches the old one at Stripe
    const sid4 = (await P(F.token, '/payment-session', { body: { agree: true, kind: 'card' } })).json.url.split('/pay/')[1]; stripeFinish(sid4, 'pm_card_declined');
    ok((await P(F.token, '/payment-session/complete', { body: { sessionId: sid4 } })).status === 200 && stm.detached.includes('pm_card_ok') && sql(`select count(*) from contract_payment_methods where contract_id='${F.id}' and status='active'`) === '1', 'a new card replaces the old one, which is removed at Stripe');
    // a card the bank refuses: tried again once, then left to a person
    await run('2029-01-05'); const fm = await outbox(SIGNER4); ok(fm.some(e => /\$800\.00 did not go through/.test(e.subject) && /declined/i.test(e.text)), 'a declined card is told plainly, with the reason from the bank');
    await run('2029-01-08'); ok((await outbox(SIGNER4)).some(e => /We could not take \$800\.00/.test(e.subject)) && (await outbox('')).some(e => /Autopay failed twice: \$800\.00/.test(e.subject)), 'after one retry the client and staff are told it needs a person');
    // bank debits: a bank account on Stripe, pending until the bank settles it
    const B2 = await make('B2', SIGNER2.replace('pay2', 'pay2s'), planBank, { timeline: { effectiveOn: '2026-11-01', startOn: '2026-11-03', completionOn: '' } });
    await P(B2.token, '/sign', { body: sign({ name: 'Pat Payer' }) }); await K(`/${B2.id}/countersign`, { body: {} });
    const bsr = await P(B2.token, '/payment-session', { body: { agree: true, kind: 'bank' } }); ok(bsr.status === 200, 'the bank contract opens Stripe', bsr.json); const bs = bsr.json.url.split('/pay/')[1], bsess = stm.sessions[bs];
    ok(bsess.types.join() === 'us_bank_account' && bsess.params['payment_method_options[us_bank_account][financial_connections][permissions][]'] === 'payment_method', 'a bank contract opens Stripe\'s bank page (instant bank sign-in, or account numbers)');
    stripeFinish(bs, 'pm_bank_ok', { status: 'requires_action', next_action: { type: 'verify_with_microdeposits' } }); stm.sessions[bs].si.payment_method = PMS.pm_bank_ok;
    const pend = await P(B2.token, '/payment-session/complete', { body: { sessionId: bs } }); ok(pend.status === 202 && pend.json.pending && sql(`select count(*) from contract_payment_methods where contract_id='${B2.id}'`) === '0', 'a bank account waiting for its test deposits is not kept yet, and the client is told what happens next', pend.json);
    stm.sessions[bs].si.status = 'succeeded'; delete stm.sessions[bs].si.next_action;
    ok((await hook('setup_intent.succeeded', { id: stm.sessions[bs].si.id, metadata: { contract: B2.id } })).status === 200 && sql(`select label from contract_payment_methods where contract_id='${B2.id}' and status='active'`) === 'Checking account ending 6789', 'once the bank confirms, Stripe tells us and the account is kept');
    const dep = Object.values(stm.intents).find(x => x.meta?.contract === B2.number); ok(dep && dep.amount === 150000 && dep.status === 'processing' && dep.types.join() === 'us_bank_account', 'the $1,500.00 deposit goes to the bank as an ACH debit and is processing', dep);
    const ov2 = (await K(`/${B2.id}`)).json.autopay; ok(ov2.installments[0].state === 'pending', 'it shows as with the bank', ov2.installments.map(i => i.state));
    const beforeBooked = qbm.payments.length; dep.status = 'succeeded';
    ok((await hook('payment_intent.succeeded', { id: dep.id })).status === 200, 'Stripe says the debit settled');
    await sleep(500); ok(qbm.payments.length === beforeBooked + 1 && sql(`select count(*) from money_payments where reference='${dep.id}'`) === '1' && (await outbox(SIGNER2.replace('pay2', 'pay2s'))).some(e => /Receipt: \$1,500\.00/.test(e.subject)), 'it is then booked in QuickBooks and the ledger, and the client gets a receipt');
    ok(!stm.seen.some(x => /4111|4242424242424242|11000000333456781|322079353/.test(x.raw)), 'no card or bank number ever reached us or Stripe through us');
    const back = await K('/autopay/processor', { method: 'PUT', body: { processor: 'quickbooks' } }); ok(back.status === 200 && back.json.payments.processor === 'quickbooks', 'and staff can switch back to QuickBooks Payments');
  });

  await journey('J335', 'A card on file pays a product order\'s balance when staff record production ready to ship: never before, not even past the estimated ship date; then the client is told it is being taken, it is taken at once (not at the next hourly run), and the receipt follows', async () => {
    await K('/autopay/processor', { method: 'PUT', body: { processor: 'stripe' } });
    const SIGNER7 = `pay7-${stamp}@salon.test`, plan = buildPlan({ type: 'split', totalCents: 300000, depositPct: 50, method: 'card', autopay: true, balanceOn: 'ship' }).plan;
    // the estimated ship date is already past: an estimate is not the event the client agreed to pay on
    const H = await make('H', SIGNER7, plan, { kind: 'product', scope: ['500 knit beanies, embroidered'], timeline: { effectiveOn: '2026-11-01', startOn: '2026-11-03', completionOn: '2026-12-01' } });
    ok(H.token && sql(`select (content->>'kind')||'|'||(content->'plan'->>'balanceOn')||'|'||(content->'plan'->>'autopay') from contracts where id='${H.id}'`) === 'product|ship|true', '0. a product agreement with automatic payments by card: half on signing, half before production ships', H);
    ok((await P(H.token, '/sign', { body: sign() })).status === 200 && (await K(`/${H.id}/countersign`, { body: {} })).status === 200, '1. signed by both, the client authorizing automatic payments');
    const sid = (await P(H.token, '/payment-session', { body: { agree: true, kind: 'card' } })).json.url.split('/pay/')[1]; stripeFinish(sid, 'pm_card_ok');
    ok((await P(H.token, '/payment-session/complete', { body: { sessionId: sid } })).status === 200, '   the card is put on file');
    const intents = () => Object.values(stm.intents).filter(x => x.meta?.contract === H.number);
    ok(intents().length === 1 && intents()[0].amount === 150000 && intents()[0].meta.seq === '1', '2. the $1,500.00 deposit is taken at once', intents().map(x => [x.amount, x.meta.seq]));
    await run(today); await run('2029-03-01');
    const ov = (await K(`/${H.id}`)).json.autopay;
    ok(intents().length === 1 && ov.installments[1].state === 'waiting', '3. the balance is not taken by the hourly run, even months past the estimated ship date: it waits for staff to record it', ov.installments.map(i => i.state));
    const before = (await outbox(SIGNER7)).length, del = await K(`/${H.id}/delivered`, { body: {} });
    const bal = intents().find(x => x.meta.seq === '2'), mail = (await outbox(SIGNER7)).slice(before); // (oldest first)
    ok(del.status === 200 && bal && bal.amount === 150000 && bal.status === 'succeeded' && del.json.autopay?.taken?.[0]?.amountCents === 150000 && del.json.autopay.taken[0].state === 'paid', '4. recording production ready to ship takes the $1,500.00 balance from the card at once, and staff are told it was taken', del.json.autopay);
    const told = mail.find(e => /^Payment being taken: \$1,500\.00/.test(e.subject));
    ok(told && /Production ready to ship/.test(told.text) && /Apple Pay · Visa ending 4242/.test(told.text) && /balance of \$1,500\.00/.test(told.text), '5. the client is told it is being taken and from which card, since it had no date to warn of in advance', told?.text);
    ok(mail.some(e => /Receipt: \$1,500\.00/.test(e.subject) && receiptPdfOn(e)), '   and gets the receipt with its PDF', mail.map(e => e.subject));
    ok(!mail.some(e => /Payment due/.test(e.subject)), '   and no pay link: the card on file pays it', mail.map(e => e.subject));
    const again = await K(`/${H.id}/delivered`, { body: {} }); await run(today);
    ok(intents().length === 2 && (await outbox(SIGNER7)).filter(e => /^Payment being taken/.test(e.subject)).length === 1, '6. recording it again, or the next run, takes nothing more and says nothing more', [again.status, intents().length]);
    await K('/autopay/processor', { method: 'PUT', body: { processor: 'quickbooks' } });
  });
  await journey('J347', 'An order priced per unit and paid as a deposit and a balance: each invoice lists the order as it was priced and takes off the other payment, the card on file is charged each payment (never the order\'s total), the agreement\'s figures count the order once, and QuickBooks gets each invoice as what it asks for', async () => {
    await K('/autopay/processor', { method: 'PUT', body: { processor: 'stripe' } });
    // the client's own calls come from their own address: the signing pages allow 120 an hour from one address, and this file's other journeys use most of them
    const PU = (token, path = '', o = {}) => P(token, path, { ...o, headers: { ...(o.headers || {}), 'x-forwarded-for': '203.0.113.47' } });
    const SIGNER9 = `units-${stamp}@salon.test`, plan = buildPlan({ type: 'split', totalCents: 300000, depositPct: 50, method: 'card', autopay: true, balanceOn: 'ship' }).plan;
    const fee = { charge: 'unit', units: [{ item: 'Knit beanie', qty: 500, unitCents: 560 }, { item: 'Setup · Knit beanie', qty: 1, unitCents: 20000, taxable: false }], delivery: { address: '12 Comet Lane, Brooklyn NY 11201', state: 'NY' } };
    const U = await make('U', SIGNER9, plan, { kind: 'product', scope: ['500 × Knit beanie'], fee, timeline: { effectiveOn: '2026-11-01', startOn: '2026-11-03', completionOn: '2029-02-15' } });
    ok(U.token && sql(`select (content->'fee'->>'charge')||'|'||(content->'fee'->>'totalCents')||'|'||total_cents from contracts where id='${U.id}'`) === 'unit|300000|300000', '0. a product agreement priced per unit: 500 at $5.60 and $200.00 setup, $3,000.00, half on signing and half before it ships', U);
    ok((await PU(U.token, '/sign', { body: sign() })).status === 200 && (await K(`/${U.id}/countersign`, { body: {} })).status === 200, '1. signed by both, the client authorizing automatic payments');
    const sid = (await PU(U.token, '/payment-session', { body: { agree: true, kind: 'card' } })).json.url.split('/pay/')[1]; stripeFinish(sid, 'pm_card_ok');
    ok((await PU(U.token, '/payment-session/complete', { body: { sessionId: sid } })).status === 200, '   the card is put on file');
    const rows = () => sql(`select number||'~'||status||'~'||total_cents||'~'||greatest(0,total_cents-coalesce((select sum((c->>'amountCents')::bigint) from jsonb_array_elements(credits) c),0))||'~'||due_now_label||'~'||lines::text||'~'||credits::text from money_invoices where contract_id='${U.id}' order by contract_seq`).split('\n').map(x => { const [number, status, total, asked, label, lines, credits] = x.split('~'); return { number, status, total: Number(total), asked: Number(asked), label, lines: JSON.parse(lines), credits: JSON.parse(credits) }; });
    const r0 = rows();
    ok(r0.length === 2 && r0.every(x => x.total === 300000 && x.asked === 150000 && x.lines.length === 2 && x.lines[0].description === 'Knit beanie' && x.lines[0].qty === 500 && x.lines[0].rateCents === 560 && x.lines[1].rateCents === 20000), '2. both invoices list the order as it was priced (500 × $5.60, setup $200.00): $3,000.00, of which each asks for $1,500.00', r0.map(x => [x.total, x.asked, x.lines]));
    ok(r0[0].label === 'Deposit due' && r0[0].credits.length === 1 && r0[0].credits[0].amountCents === 150000 && r0[0].credits[0].label.endsWith(`invoice ${r0[1].number}, billed separately`) && r0[1].credits[0].label.endsWith(`invoice ${r0[0].number}`) && / due$/.test(r0[1].label), '   the deposit invoice takes off the balance, billed separately, and the balance invoice takes off the deposit', r0.map(x => [x.label, x.credits]));
    const intents = () => Object.values(stm.intents).filter(x => x.meta?.contract === U.number);
    ok(intents().length === 1 && intents()[0].amount === 150000 && intents()[0].meta.seq === '1' && r0[0].status === 'paid' && r0[1].status === 'draft', '3. the card is charged the $1,500.00 deposit, not the order\'s $3,000.00, and the deposit invoice is paid', [intents().map(x => x.amount), r0.map(x => x.status)]);
    const d1 = (await K(`/${U.id}`)).json;
    ok(d1.money.invoicedCents === 300000 && d1.money.paidCents === 150000 && d1.invoices.every(i => i.totalCents === 150000), '   the agreement counts the order once: $3,000.00 across its two invoices, $1,500.00 paid', [d1.money, d1.invoices.map(i => i.totalCents)]);
    const pdf = await call(`/v1/money/invoices/${sql(`select id from money_invoices where contract_id='${U.id}' and contract_seq=2`)}/pdf`, { token: kyle });
    ok(pdf.status === 200 && pdf.text.startsWith('%PDF'), '   the balance invoice draws as a PDF', pdf.status);
    await run(today); await run('2029-03-01'); ok(intents().length === 1, '4. the balance is not taken until production is ready to ship');
    const del = await K(`/${U.id}/delivered`, { body: {} }), bal = intents().find(x => x.meta.seq === '2'), r1 = rows();
    ok(del.status === 200 && bal && bal.amount === 150000 && bal.status === 'succeeded' && del.json.autopay?.taken?.[0]?.amountCents === 150000, '5. recording it takes the $1,500.00 balance from the card', [del.json.autopay, bal && bal.amount]);
    ok(r1.every(x => x.status === 'paid') && intents().reduce((a, x) => a + x.amount, 0) === 300000 && Number(sql(`select coalesce(sum(p.amount_cents),0) from money_payments p join money_invoices i on i.id=p.invoice_id where i.contract_id='${U.id}'`)) === 300000, '   both invoices are paid, and the two payments come to the order\'s $3,000.00', r1.map(x => x.status));
    await K(`/${U.id}/delivered`, { body: {} }); await run(today); await run('2029-06-01');
    ok(intents().length === 2, '6. nothing more is ever taken');
    const d2 = (await K(`/${U.id}`)).json; ok(d2.money.invoicedCents === 300000 && d2.money.paidCents === 300000, '   and the agreement reads $3,000.00 invoiced and paid', d2.money);
    const inQb = qbm.invoices.filter(x => r1.some(v => v.number === x.body.DocNumber));
    ok(inQb.length === 2 && inQb.every(x => x.body.Line.length === 1 && x.body.Line[0].Amount === 1500 && !('Deposit' in x.body) && /Knit beanie/.test(x.body.Line[0].Description)) && /^Deposit: /.test(inQb.find(x => x.body.DocNumber === r1[0].number).body.Line[0].Description), '7. QuickBooks gets each invoice as what it asks for ($1,500.00, one line, no deposit), so the order is in the books once', inQb.map(x => x.body));
    await K('/autopay/processor', { method: 'PUT', body: { processor: 'quickbooks' } });
  });
  await journey('J338', 'Payment terms with automatic payments: each monthly invoice is emailed on its own date showing that date and its due date 30 days later, and the card on file is charged on the due date, not before', async () => {
    await K('/autopay/processor', { method: 'PUT', body: { processor: 'stripe' } });
    const SIGNER8 = `net30-${stamp}@salon.test`, plan = buildPlan({ type: 'monthly', totalCents: 300000, months: 3, firstDueOn: '2029-01-01', method: 'card', autopay: true, netDays: 30 }).plan;
    const J = await make('J', SIGNER8, plan, { fee: { totalCents: 300000, charge: 'rates', rates: [{ label: 'Store operation', price: '$1,000 a month', terms: 'Invoiced on the 1st, net 30' }, { label: 'Pick, pack and ship', price: '$13.00 per order, plus shipping', terms: 'Billed at month end' }] } }), P = (token, path = '', o = {}) => call(`/v1/public/contracts/${token}${path}`, { ...o, headers: { 'x-forwarded-for': '203.0.113.88', ...(o.headers || {}) } }); // its own address: the public pages are rate limited per address
    ok(J.token && sql(`select content->'plan'->>'netDays' from contracts where id='${J.id}'`) === '30', '0. a store retainer billed monthly by card on file, net 30', J);
    const page = (await P(J.token)).json, rows = page.rendered?.sections?.find(s => s.kind === 'schedule')?.rows || [];
    ok(rows[0]?.when === 'Invoiced January 1, 2029, due January 31, 2029' && rows[1]?.when === 'Invoiced February 1, 2029, due March 3, 2029', '1. the client reads when each is invoiced and when it is due', rows.map(r => r.when));
    // billed by rates: the agreement leads with them, and the scheduled total is never shown as a fee
    const feeSec = page.rendered?.sections?.find(s => s.kind === 'fee'), invite = (await outbox(SIGNER8)).find(e => /^Please review and sign/.test(e.subject));
    ok(feeSec?.title === 'Fees' && feeSec.rates?.length === 2 && feeSec.totalText === undefined && invite && /\$1,000 a month/.test(invite.html) && /\$13\.00 per order, plus shipping/.test(invite.html) && !/Fixed fee/.test(invite.html) && !/\$3,000/.test(invite.html), '   the agreement and the email lead with the rates, and never show the $3,000 scheduled total as a fee', [feeSec && { title: feeSec.title, rates: feeSec.rates }, invite && invite.text?.slice(0, 300)]);
    const pdfText = await (await fetch(`${BASE}/v1/public/contracts/${J.token}/pdf`, { headers: { 'x-forwarded-for': '203.0.113.88' } })).arrayBuffer();
    ok(Buffer.from(pdfText).slice(0, 5).toString() === '%PDF-', '   and the PDF is drawn with them');
    ok((await P(J.token, '/sign', { body: sign() })).status === 200 && (await K(`/${J.id}/countersign`, { body: {} })).status === 200, '2. signed by both, the client authorizing automatic payments');
    const sid = (await P(J.token, '/payment-session', { body: { agree: true, kind: 'card' } })).json.url.split('/pay/')[1]; stripeFinish(sid, 'pm_card_ok');
    ok((await P(J.token, '/payment-session/complete', { body: { sessionId: sid } })).status === 200, '   the card is put on file');
    const intents = () => Object.values(stm.intents).filter(x => x.meta?.contract === J.number), invs = () => sql(`select contract_seq||'|'||status||'|'||issued_on||'|'||due_on||'|'||terms from money_invoices where contract_id='${J.id}' order by contract_seq`).split('\n');
    await run('2028-12-31');
    ok(intents().length === 0 && invs()[0] === `1|draft|2029-01-01|2029-01-31|Net 30 · agreement ${J.number}` && !(await outbox(SIGNER8)).some(e => /^Invoice /.test(e.subject)), '3. the invoices wait as drafts dated for the 1st, due the 31st; nothing is sent or taken early', invs());
    await run('2029-01-01');
    const sent = (await outbox(SIGNER8)).filter(e => /^Invoice /.test(e.subject));
    ok(sent.length === 1 && /\$1,000\.00 due/.test(sent[0].subject) && /due 2029-01-31/.test(sent[0].text) && /due January 31, 2029/.test(sent[0].text) && /take it from your .* on file on its due date/.test(sent[0].text) && sent[0].attachments.some(a => /Invoice .+\.pdf$/.test(a.filename) && a.head === '%PDF-'), '4. on January 1 the first invoice is emailed with its PDF, due January 31, and says the card on file pays it then', sent.map(e => [e.subject, e.text.slice(0, 300)]));
    ok(invs()[0].startsWith('1|sent|2029-01-01|2029-01-31') && invs()[1].startsWith('2|draft|2029-02-01|2029-03-03') && intents().length === 0, '   it is marked sent; the next waits for February 1; nothing is charged yet', invs());
    await run('2029-01-02'); await run('2029-01-30');
    ok((await outbox(SIGNER8)).filter(e => /^Invoice /.test(e.subject)).length === 1 && intents().length === 0, '5. running again sends nothing more, and the card is not charged before the due date');
    await run('2029-01-31');
    ok(intents().length === 1 && intents()[0].amount === 100000 && intents()[0].meta.seq === '1' && invs()[0].startsWith('1|paid'), '6. on January 31, the due date, the card on file pays the $1,000.00', [intents().map(x => [x.amount, x.meta.seq]), invs()[0]]);
    await run('2029-02-01');
    ok((await outbox(SIGNER8)).filter(e => /^Invoice /.test(e.subject)).length === 2 && intents().length === 1, '7. on February 1 the second invoice goes out, to be taken on March 3');
    await K('/autopay/processor', { method: 'PUT', body: { processor: 'quickbooks' } });
  });
  await journey('J322', 'An invoice paid on our own pay page: staff choose Stripe when they make it, the client sees the invoice with Apple Pay first and pays by card or bank, and the payment is recorded once, put in QuickBooks, and receipted with its PDF', async () => {
    const M = (path, o = {}) => call('/v1/money' + path, { token: kyle, ...o }), PI = (token, path = '', o = {}) => call(`/v1/public/invoices/${token}${path}`, o);
    const me = (await M('/me')).json; ok(me.payWith?.stripe === true, 'Money knows Stripe is set up for invoices', me);
    const RC = `pay-inv-${stamp}@salon.test`;
    const mkInv = async (n, cents, payWith = 'stripe') => (await M('/invoices', { body: { number: `PI-${stamp}-${n}`, company: 'Salon Supply Co', contactName: 'Pat Payer', contactEmail: RC, issuedOn: today, terms: 'Net 14', dueOn: today, lines: [{ description: 'Embroidered caps', qty: 100, rateCents: cents / 100 }], payWith, workKind: 'product' } })).json.invoice;
    const inv = await mkInv(1, 120000); ok(inv && inv.payWith === 'stripe' && inv.payVia === 'stripe', 'an invoice is made to be paid on our pay page', inv);
    const link = await M(`/invoices/${inv.id}/pay-link`, { body: {} });
    ok(link.status === 201 && link.json.invoice.payChannel === 'stripe' && /\/pay\/[0-9a-f-]{36}\.[\w-]{32}$/.test(link.json.invoice.payUrl) && link.json.invoice.status === 'sent', 'its payment link is our pay page, and the invoice is sent', link.json.invoice);
    const token = link.json.invoice.payUrl.split('/pay/')[1];
    ok((await PI(token.slice(0, -2) + 'xx')).status === 404 && (await PI(`${inv.id}.nope`)).status === 404, 'a link that was not made by us opens nothing');
    const pub = (await PI(token)).json;
    ok(pub.pay.open === true && pub.pay.publishableKey === 'pk_test_journey' && pub.dueNowCents === 120000 && pub.lines[0].amountCents === 120000 && pub.company === 'Salon Supply Co' && !JSON.stringify(pub).includes('sk_test'), 'the client sees what is owed and can pay it, and the page gets only the publishable key', pub);
    const pdf = await fetch(`${BASE}/v1/public/invoices/${token}/pdf?dl=1`); ok(pdf.status === 200 && /attachment; filename="Salon Supply Co - Invoice PI-/.test(pdf.headers.get('content-disposition') || ''), 'the invoice PDF downloads under its name');
    const a = await PI(token, '/payment-intent', { body: { go: true } }); const pid = a.json.clientSecret?.split('_secret_')[0], pi = stm.intents[pid];
    ok(a.status === 200 && pi && pi.amount === 120000 && pi.types.join() === 'card,us_bank_account' && pi.meta.invoice === inv.id && stm.customers.some(c => c.id === pi.customer && c.email === RC) && /financial_connections/.test(decodeURIComponent(pi.raw)), 'a payment for the amount due, by card (Apple Pay, Google Pay) or bank, for this invoice and its client', pi && { amount: pi.amount, types: pi.types, meta: pi.meta });
    const b = await PI(token, '/payment-intent', { body: { go: true } }); ok(b.json.clientSecret?.split('_secret_')[0] === pid, 'asking again reuses the same payment: pressing twice never charges twice');
    ok((await PI(token, '/complete', { body: { paymentIntentId: pid } })).status === 402 && sql(`select count(*) from money_payments where invoice_id='${inv.id}'`) === '0', 'finishing before paying records nothing');
    const other = await mkInv(2, 50000); await M(`/invoices/${other.id}/pay-link`, { body: {} });
    const otok = (await M(`/invoices/${other.id}`)).json.invoice.payUrl.split('/pay/')[1], opid = (await PI(otok, '/payment-intent', { body: { go: true } })).json.clientSecret.split('_secret_')[0];
    ok((await PI(token, '/complete', { body: { paymentIntentId: opid } })).status === 403, 'another invoice\'s payment cannot settle this one');
    // paid by Apple Pay
    const qbBefore = qbm.payments.length; stripePay(pid, 'pm_card_ok');
    const done = await PI(token, '/complete', { body: { paymentIntentId: pid } });
    ok(done.status === 200 && done.json.paid === true && done.json.method === 'Apple Pay · Visa ending 4242' && done.json.invoice.status === 'paid', 'paid: the page says so', done.json);
    ok(sql(`select source||'|'||method||'|'||amount_cents||'|'||reference||'|'||(qb_id is not null) from money_payments where invoice_id='${inv.id}'`) === `stripe|card|120000|${pid}|true` && sql(`select status from money_invoices where id='${inv.id}'`) === 'paid', 'recorded once in Money as a Stripe card payment, and the invoice is paid');
    ok(qbm.payments.length === qbBefore + 1 && qbm.payments.at(-1).body.TotalAmt === 1200 && qbm.payments.at(-1).body.PaymentRefNum === pid.slice(0, 21), 'and put in QuickBooks against the invoice', qbm.payments.at(-1)?.body);
    const rm = (await outbox(RC)).find(e => /^Receipt for invoice PI-/.test(e.subject)); ok(receiptPdfOn(rm) || (rm && rm.attachments.some(x => / - Receipt R-.+\.pdf$/.test(x.filename) && x.head === '%PDF-')), 'the client is emailed the receipt with its PDF', rm && [rm.subject, rm.attachments]);
    ok((await PI(token, '/complete', { body: { paymentIntentId: pid } })).json.already === true && (await hook('payment_intent.succeeded', { id: pid, metadata: { invoice: inv.id } })).status === 200 && sql(`select count(*) from money_payments where invoice_id='${inv.id}'`) === '1', 'finishing again, or Stripe telling us again, records nothing more');
    ok((await PI(token, '/payment-intent', { body: { go: true } })).status === 409 && (await fetch(`${BASE}/v1/public/invoices/${token}/receipt.pdf`)).status === 200, 'a paid invoice takes no more payments, and its receipt downloads from the page');
    // The room it was for sees it. A payment on a Money invoice (an agreement's deposit through Stripe, here) used to reach neither the
    // client's card in the work console nor the project's money: only store orders did (src/room-money.js).
    {
      const A = (path, o = {}) => call(path, { token: kyle, ...o }), card = async () => ((await A('/v1/admin/dashboard')).json.clients || []).find(c => c.id === clientId) || {};
      const pr = sql(`insert into projects(client_id,name,status) values('${clientId}','Match books ${stamp}','active') returning id`).split('\n')[0];
      const before = await card(), fin = async () => ((await A(`/v1/admin/clients/${clientId}`)).json.projectFinancials || []).find(f => f.projectId === pr) || {};
      const mkFor = async (n, cents) => (await M('/invoices', { body: { number: `PI-${stamp}-${n}`, company: 'Salon Supply Co', contactName: 'Pat Payer', contactEmail: RC, issuedOn: today, terms: 'Net 14', dueOn: today, lines: [{ description: 'Match books', qty: 1, rateCents: cents }], payWith: 'stripe', workKind: 'product', projectId: pr } })).json.invoice;
      const dep = await mkFor('R1', 248000), bal = await mkFor('R2', 248000);
      const f0 = await fin(); ok(dep?.projectId === pr && (f0.invoicedCents || 0) === 0 && (f0.invoices || []).length === 0 && Number((await card()).paid_cents) === Number(before.paid_cents), 'an invoice still in draft is not yet invoiced on its project, and nothing is paid', { dep: dep?.projectId, f0: [f0.invoicedCents, f0.paidCents] });
      await M(`/invoices/${dep.id}/pay-link`, { body: {} }); const dtok = (await M(`/invoices/${dep.id}`)).json.invoice.payUrl.split('/pay/')[1];
      const f1 = await fin(); ok(f1.invoicedCents === 248000 && f1.paidCents === 0 && f1.outstandingCents === 248000 && f1.invoices.length === 1 && f1.invoices[0].money === true && f1.invoices[0].status === 'due' && f1.invoices[0].number === dep.number, 'sent, it is invoiced and outstanding on the project', f1.invoices);
      const dpid = (await PI(dtok, '/payment-intent', { body: { go: true } })).json.clientSecret.split('_secret_')[0]; stripePay(dpid, 'pm_card_ok');
      ok((await PI(dtok, '/complete', { body: { paymentIntentId: dpid } })).json.paid === true, '(the deposit is paid through Stripe)');
      const after = await card(), d = (await A(`/v1/admin/clients/${clientId}`)).json, f2 = (d.projectFinancials || []).find(f => f.projectId === pr) || {}, row = (d.payments || []).find(x => x.invoice_number === dep.number);
      ok(Number(after.paid_cents) === Number(before.paid_cents) + 248000 && Number(after.payment_count) === Number(before.payment_count) + 1, 'the client\'s card in the work console counts the Stripe payment', { before: [before.paid_cents, before.payment_count], after: [after.paid_cents, after.payment_count] });
      ok(row && row.kind === 'invoice' && row.source === 'stripe' && Number(row.amount_cents) === 248000 && row.title === `Invoice ${dep.number} · card` && row.project_id === pr, 'it is in the room\'s payments, as a card payment on that invoice', row);
      ok(f2.invoicedCents === 248000 && f2.paidCents === 248000 && f2.outstandingCents === 0 && f2.invoices[0].status === 'paid' && f2.invoices.every(i => i.number !== bal.number), 'the project shows the deposit invoiced and paid, nothing outstanding; the balance, still a draft, is not there yet', f2.invoices);
      // a part payment recorded by hand on the balance
      await M(`/invoices/${bal.id}/pay-link`, { body: {} }); const part = await M(`/invoices/${bal.id}/payments`, { body: { amountCents: 100000, paidOn: today, method: 'wire', reference: 'W-1' } });
      const f3 = await fin(), c3 = await card();
      ok(part.status < 300 && f3.invoicedCents === 496000 && f3.paidCents === 348000 && f3.outstandingCents === 148000 && Number(c3.paid_cents) === Number(before.paid_cents) + 348000 && Number(c3.payment_count) === Number(before.payment_count) + 2, 'a part payment recorded by hand counts for what came in, on the project and on the card', { part: part.status, f3: [f3.invoicedCents, f3.paidCents, f3.outstandingCents], card: [c3.paid_cents, c3.payment_count] });
      // the payment taken off again, and the invoice voided: neither counts any more
      const pid2 = sql(`select id from money_payments where invoice_id='${bal.id}'`).split('\n')[0], off = await call(`/v1/money/payments/${pid2}`, { token: kyle, method: 'DELETE' });
      const f4 = await fin(), c4 = await card();
      ok(off.status < 300 && f4.paidCents === 248000 && f4.outstandingCents === 248000 && Number(c4.paid_cents) === Number(before.paid_cents) + 248000 && Number(c4.payment_count) === Number(before.payment_count) + 1, 'a payment taken off again comes off the project and the card', { off: off.status, f4: [f4.paidCents, f4.outstandingCents], card: [c4.paid_cents, c4.payment_count] });
      const vd = await M(`/invoices/${bal.id}/void`, { body: {} }); const f5 = await fin();
      ok(vd.status < 300 && f5.invoicedCents === 248000 && f5.paidCents === 248000 && f5.outstandingCents === 0 && f5.invoices.length === 1, 'and a voided invoice is no longer invoiced on its project', { voided: vd.status, f5: [f5.invoicedCents, f5.paidCents, f5.outstandingCents] });
      // another room sees none of it
      const otherRoom = await mk(), oc = ((await A('/v1/admin/dashboard')).json.clients || []).find(c => c.id === otherRoom.client?.id) || {};
      ok(Number(oc.paid_cents || 0) === 0 && Number(oc.payment_count || 0) === 0, 'another room\'s card is untouched', [oc.paid_cents, oc.payment_count]);
    }
    // paid by bank: on its way for a few days, then Stripe says it cleared
    const bank = await mkInv(3, 500000); await M(`/invoices/${bank.id}/pay-link`, { body: {} });
    const btok = (await M(`/invoices/${bank.id}`)).json.invoice.payUrl.split('/pay/')[1], bpid = (await PI(btok, '/payment-intent', { body: { go: true } })).json.clientSecret.split('_secret_')[0];
    stripePay(bpid, 'pm_bank_ok'); const pend = await PI(btok, '/complete', { body: { paymentIntentId: bpid } });
    ok(pend.status === 200 && pend.json.pending === true && pend.json.invoice.pay.pending === true && sql(`select count(*) from money_payments where invoice_id='${bank.id}'`) === '0', 'a bank payment is on its way: nothing is recorded yet, and the page says so');
    ok((await PI(btok, '/payment-intent', { body: { go: true } })).status === 409, 'and it is not started a second time');
    stm.intents[bpid].status = 'succeeded'; ok((await hook('payment_intent.succeeded', { id: bpid, metadata: { invoice: bank.id } })).status === 200 && sql(`select method||'|'||amount_cents from money_payments where invoice_id='${bank.id}'`) === 'ach|500000' && sql(`select status from money_invoices where id='${bank.id}'`) === 'paid', 'when the bank clears it, Stripe\'s word records it as an ACH payment and the invoice is paid');
    // changing how it is paid drops the old link
    const sw = await M(`/invoices/${other.id}`, { method: 'PUT', body: { ...(await M(`/invoices/${other.id}`)).json.invoice, payWith: 'quickbooks' } });
    ok(sw.status === 200 && sw.json.invoice.payUrl === '' && sw.json.invoice.payVia === 'quickbooks', 'choosing QuickBooks instead drops the pay page link, to be made again', sw.json.invoice);
    ok((await PI(otok, '/payment-intent', { body: { go: true } })).status === 409, 'and the old pay page no longer takes payments');
    if (playwright) {
      // the pay page on a phone, with Stripe.js stood in for: Apple Pay first, More payment options for the card or bank form, paid
      const pinv = await mkInv(4, 80000); await M(`/invoices/${pinv.id}/pay-link`, { body: {} }); const ptok = (await M(`/invoices/${pinv.id}`)).json.invoice.payUrl.split('/pay/')[1];
      const FAKE = `window.Stripe=function(pk){window.__pk=pk;return{elements:function(o){var g={opts:o,submit:function(){return Promise.resolve({})},create:function(t,co){var h={};return{mount:function(sel){if(t==='payment'){window.__el=o;window.__pe=co;document.querySelector(sel).innerHTML='<div id="fakePe">Card or bank</div>';setTimeout(function(){h.change&&h.change({complete:true})},30)}else{window.__xo=o;window.__xe=co;window.__ece=h;document.querySelector(sel).innerHTML='<div id="fakeAp">Apple Pay</div>';setTimeout(function(){h.ready&&h.ready({availablePaymentMethods:{applePay:true}})},30)}},on:function(e,f){h[e]=f}}}};return g},confirmPayment:function(o){window.__confirm=o;return new Promise(function(ok){window.__finish=function(){ok({paymentIntent:{id:o.clientSecret.split('_secret_')[0],status:'succeeded'}})}})}}};`;
      const br = await playwright.chromium.launch(); const errs = [];
      try {
        const ctx = await br.newContext({ viewport: { width: 390, height: 844 }, isMobile: true }); await ctx.route('https://js.stripe.com/**', r => r.fulfill({ status: 200, contentType: 'application/javascript', body: FAKE }));
        const pg = await ctx.newPage(); pg.on('pageerror', e => errs.push(String(e)));
        const resp = await pg.goto(`${BASE}/pay/${ptok}`, { waitUntil: 'networkidle' });
        ok(/script-src[^;]*https:\/\/js\.stripe\.com/.test(resp.headers()['content-security-policy'] || '') && /payment=\(self/.test(resp.headers()['permissions-policy'] || ''), 'the pay page lets Stripe.js and Apple Pay in');
        await pg.waitForSelector('#fakeAp', { timeout: 10000 }); await pg.waitForSelector('#pMore:not(.hidden)', { timeout: 5000 });
        const txt = await pg.innerText('main');
        ok(/Pay invoice PI-/.test(txt) && /\$800\.00/.test(txt) && /Embroidered caps/.test(txt) && /More payment options/.test(txt) && await pg.locator('#pCard').isHidden(), 'on a phone: the invoice, what is owed, Apple Pay first and the card or bank form behind More payment options');
        const el = await pg.evaluate(() => ({ mode: window.__el.mode, amount: window.__el.amount, types: window.__el.paymentMethodTypes, xTypes: window.__xo.paymentMethodTypes, xRadius: window.__xo.appearance.variables.borderRadius, font: window.__el.appearance.variables.fontFamily }));
        ok(el.mode === 'payment' && el.amount === 80000 && el.types.join() === 'card,us_bank_account' && el.xTypes.join() === 'card' && el.xRadius === '999px' && /Space Grotesk/.test(el.font), 'Stripe\'s forms are set for this amount, in our type, with the bank option in the form', el);
        await pg.click('#pMore'); ok(await pg.locator('#pCard').isVisible() && /Pay \$800\.00/.test(await pg.innerText('#pGo')), 'More payment options opens the form and its Pay button');
        await pg.evaluate(() => { window.__ece.click({ resolve: () => { window.__resolved = true; } }); window.__ece.confirm({}); }); await pg.waitForFunction(() => window.__confirm, null, { timeout: 10000 });
        const conf = await pg.evaluate(() => ({ secret: window.__confirm.clientSecret, redirect: window.__confirm.redirect, back: window.__confirm.confirmParams.return_url, resolved: window.__resolved }));
        const ppid = conf.secret.split('_secret_')[0]; ok(conf.resolved && stm.intents[ppid]?.meta.invoice === pinv.id && conf.redirect === 'if_required' && conf.back.includes(`/pay/${ptok}`), 'Apple Pay opens at once and pays this invoice, staying on the page', conf);
        stripePay(ppid, 'pm_card_ok'); await pg.evaluate(() => window.__finish());
        await pg.waitForFunction(() => /Paid in full/.test(document.querySelector('main')?.innerText || ''), null, { timeout: 10000 });
        ok(/Download receipt/.test(await pg.innerText('main')) && sql(`select status from money_invoices where id='${pinv.id}'`) === 'paid', 'the page then shows it paid, with the receipt to download');
        await pg.screenshot({ path: '/tmp/j322-pay.png', fullPage: true }).catch(() => {});
        ok(errs.length === 0, 'no page errors', errs);
      } finally { await br.close(); }
    }
  });

  await journey('J324', 'A payment due on signing is asked for on every contract, not only those with automatic payments: paid by invoice in full on signing, the client is told it is coming while Future Basics has yet to sign; once both have signed its invoice is sent at once to be paid on our pay page (Apple Pay first), the email and the signing page both say Pay now, and paying it clears it; a contract signed before this, with no invoices, is asked for when staff draft them', async () => {
    const PI = (token, path = '', o = {}) => call(`/v1/public/invoices/${token}${path}`, o), full = buildPlan({ type: 'full', totalCents: 300000, method: 'invoice', autopay: false }).plan;
    const S10 = SIGNER.replace('pay-', 'pay10-'), A = await make('PN', S10, full);
    ok((await P(A.token, '/sign', { body: sign({ autopay: false }) })).status === 200, 'the client signs a contract paid by invoice, in full on signing, with no automatic payments');
    let pub = (await P(A.token)).json;
    ok(pub.status === 'signed_by_client' && pub.dueOnSigningCents === 300000 && pub.payNow === null && pub.pay === null, '1. while Future Basics has yet to sign, the page knows $3,000 is due on signing, and nothing is taken yet', { status: pub.status, due: pub.dueOnSigningCents, payNow: pub.payNow });
    ok(sql(`select count(*) from money_invoices where contract_id='${A.id}'`) === '0', '   and no invoice is made before the agreement is final');
    ok((await K(`/${A.id}/countersign`, { body: {} })).status === 200, 'Future Basics signs: it is final');
    const inv = sql(`select id||'|'||status||'|'||pay_with||'|'||pay_channel||'|'||greatest(0,total_cents-coalesce((select sum((c->>'amountCents')::bigint) from jsonb_array_elements(credits) c),0)) from money_invoices where contract_id='${A.id}' and contract_seq=1`).split('|');
    ok(inv[1] === 'sent' && inv[2] === 'stripe' && inv[3] === 'stripe' && inv[4] === '300000', '2. its invoice is drafted and sent at once, to be paid on our pay page', inv);
    pub = (await P(A.token)).json;
    ok(pub.payNow?.amountCents === 300000 && pub.payNow.invoices.length === 1 && /\/pay\/[0-9a-f-]{36}\.[\w-]{32}$/.test(pub.payNow.invoices[0].url), '3. the signing page now says $3,000 is to pay now, with the pay page link', pub.payNow);
    const mail = (await outbox(S10)).find(e => /^Signed by both parties/.test(e.subject));
    ok(mail && /Payment due now: \$3,000\.00/.test(mail.html) && mail.html.includes(pub.payNow.invoices[0].url) && /Pay \$3,000\.00 now/.test(mail.html), '4. the "Signed by both parties" email has Payment due now and a Pay $3,000.00 now button to the same page', mail && mail.subject);
    ok(sql(`select count(*) from contract_events where contract_id='${A.id}' and kind='payment_asked'`) === '1', '   and the contract\'s trail records that the payment was asked for');
    const tok = pub.payNow.invoices[0].url.split('/pay/')[1], pubInv = (await PI(tok)).json;
    ok(pubInv.pay?.open === true && pubInv.dueNowCents === 300000 && pubInv.pay.publishableKey === 'pk_test_journey', '5. the pay page takes it: Apple Pay, a card or the bank', pubInv.pay);
    const pid = (await PI(tok, '/payment-intent', { body: { go: true } })).json.clientSecret.split('_secret_')[0]; stripePay(pid, 'pm_card_ok');
    const done = await PI(tok, '/complete', { body: { paymentIntentId: pid } });
    ok(done.json.paid === true && sql(`select status from money_invoices where id='${inv[0]}'`) === 'paid', '6. paid: the invoice is paid', done.json);
    pub = (await P(A.token)).json; ok(pub.payNow === null, '   and the signing page no longer asks for it');
    // the signing page in a browser: right after signing, the payment is the next thing on it
    if (playwright) {
      const B = await make('PN2', S10.replace('pay10', 'pay10b'), full); await P(B.token, '/sign', { body: sign({ autopay: false }) }); await K(`/${B.id}/countersign`, { body: {} });
      const br = await playwright.chromium.launch(); const errs = [];
      try {
        const pg = await (await br.newContext({ viewport: { width: 390, height: 844 }, isMobile: true })).newPage(); pg.on('pageerror', e => errs.push(String(e)));
        await pg.goto(`${BASE}/sign/${B.token}`, { waitUntil: 'networkidle' }); await pg.waitForSelector('#payNow', { timeout: 10000 });
        const box = await pg.$eval('#payNow', e => { const r = e.getBoundingClientRect(); return { top: r.top, text: e.innerText.replace(/\s+/g, ' '), href: e.querySelector('a.btn')?.getAttribute('href') || '' }; });
        ok(/One step left/i.test(box.text) && /Pay \$3,000\.00 now/.test(box.text) && /Apple Pay/.test(box.text) && /\/pay\//.test(box.href) && box.top < 844, '7. on a phone, the signed page leads with Pay $3,000.00 now, in view without scrolling, to our pay page', box);
        ok(/One step left: pay \$3,000\.00/.test(await pg.innerText('.banner.ok')), '   and the banner says so');
        await pg.screenshot({ path: `${process.env.JOURNEY_SHOT_DIR || '/tmp'}/j324-paynow.png` }).catch(() => {});
        ok(errs.length === 0, '   no page errors', errs);
      } finally { await br.close(); }
    }
    // a contract signed by both before this: no invoices yet; staff drafting them asks for what is due on signing, by email
    const S11 = SIGNER.replace('pay-', 'pay11-'), O = await make('PN3', S11, full); await P(O.token, '/sign', { body: sign({ autopay: false }) }); await K(`/${O.id}/countersign`, { body: {} });
    sql(`delete from money_invoices where contract_id='${O.id}'`); sql(`update contracts set invoices_at=null where id='${O.id}'`); sql(`delete from contract_events where contract_id='${O.id}' and kind='payment_asked'`);
    ok((await P(O.token)).json.payNow === null, '8. a contract signed before this, with no invoices, asks for nothing on its own');
    const dr = await K(`/${O.id}/invoices`, { body: {} });
    ok(dr.status === 200 && dr.json.asked?.length === 1 && dr.json.asked[0].amountCents === 300000, '   Draft the invoices drafts them and asks for the payment due on signing', dr.json.asked);
    const pm = (await outbox(S11)).find(e => /^Payment due:/.test(e.subject));
    ok(pm && /Pay \$3,000\.00 now/.test(pm.html) && /\/pay\//.test(pm.html), '   the client is emailed Payment due with the Pay now button', pm && pm.subject);
    ok((await P(O.token)).json.payNow?.amountCents === 300000, '   and their signing page shows it');
    // with automatic payments nothing changes: the details form asks, and the charge is taken from them
    ok((await P((await make('PN4', S11.replace('pay11', 'pay11b'), planCard)).token)).json.dueOnSigningCents === 0, '9. a contract with automatic payments keeps its own way of paying');
    ok(sql(`select count(*) from money_invoices where contract_id='${A.id}' and notes like '%on file%'`) === '0', '   and an invoice from a contract without automatic payments does not say it is paid by a card on file');
    // Money: any invoice still owed is sent to the client from the invoice, with the PDF and a Pay now button to our pay page
    const M = (path, o = {}) => call('/v1/money' + path, { token: kyle, ...o }), S12 = SIGNER.replace('pay-', 'pay12-');
    const dx = (await M('/invoices', { body: { number: `SC-${stamp}-1`, company: 'Send Co', contactName: 'Sam Sender', contactEmail: S12, issuedOn: today, terms: 'Due on receipt', dueOn: today, lines: [{ description: 'Deposit', qty: 1, rateCents: 500 }], workKind: 'product' } })).json.invoice;
    ok(dx.status === 'draft' && !dx.payUrl, '10. a draft invoice in Money, product work, with no link yet');
    const sc = await M(`/invoices/${dx.id}/send-to-client`, { body: { message: 'Thanks for signing: here is the deposit.' } });
    ok(sc.status === 200 && sc.json.sentTo === S12 && sc.json.invoice.status === 'sent' && sc.json.invoice.payWith === 'stripe' && /\/pay\//.test(sc.json.payUrl), '    Send to the client sends it through our pay page (not the Shopify link product work would get), and it is marked sent', sc.json.invoice && { status: sc.json.invoice.status, payWith: sc.json.invoice.payWith, url: sc.json.payUrl });
    const se = (await outbox(S12)).find(e => /^Invoice SC-.+ from Future Basics: \$5\.00 due$/.test(e.subject));
    ok(se && /Pay \$5\.00 now/.test(se.html) && se.html.includes(sc.json.payUrl) && /Apple Pay, a card or your bank/.test(se.html) && /Thanks for signing: here is the deposit\./.test(se.html) && se.attachments.some(x => /^Send Co - Invoice SC-.+\.pdf$/.test(x.filename) && x.head === '%PDF-'), '    the client gets the invoice PDF, the note, and Pay $5.00 now', se && [se.subject, se.attachments.map(x => x.filename)]);
    ok((await M(`/invoices/${dx.id}/send-to-client`, { body: { to: 'not-an-email' } })).status === 422, '    a bad address is refused in words');
    const pv = await M(`/invoices/${dx.id}/void`, { body: {} }); ok(pv.status === 200 && (await M(`/invoices/${dx.id}/send-to-client`, { body: {} })).status === 409, '    a void invoice is not sent');
    if (playwright) {
      const d2 = (await M('/invoices', { body: { number: `SC-${stamp}-2`, company: 'Send Co', contactName: 'Sam Sender', contactEmail: S12, issuedOn: today, dueOn: today, lines: [{ description: 'Deposit', qty: 1, rateCents: 500 }], workKind: 'product' } })).json.invoice;
      const br = await playwright.chromium.launch(); const errs = [];
      try {
        const ctx = await br.newContext({ viewport: { width: 390, height: 844 }, isMobile: true }); await ctx.addInitScript(t => { try { localStorage.setItem('fb.admin.token', t); } catch {} }, kyle);
        const pg = await ctx.newPage(); pg.on('pageerror', e => errs.push(String(e))); pg.on('dialog', d => d.accept());
        await pg.goto(`${BASE}/money?invoice=${d2.id}`, { waitUntil: 'networkidle' }); await pg.waitForSelector('#detail [data-act="sendopen"]', { timeout: 15000 });
        ok(/Apple Pay, a card or their bank/.test(await pg.innerText('#detail')), '11. on a phone, the draft has Send to the client, saying it goes with a Pay now button');
        await pg.click('#detail [data-act="sendopen"]'); ok(await pg.inputValue('#sendTo') === S12, '    it opens with the client\'s email filled in');
        await pg.click('#detail [data-act="sendgo"]'); await pg.waitForFunction(() => /sent /i.test(document.querySelector('#detail')?.innerText || '') && /payment link · pay page/i.test(document.querySelector('#detail')?.innerText || ''), null, { timeout: 15000 }).catch(() => {});
        ok(sql(`select status||'|'||pay_with from money_invoices where id='${d2.id}'`) === 'sent|stripe' && /payment link · pay page/i.test(await pg.innerText('#detail')), '    Send the invoice: it is sent, and its pay page link shows on it', await pg.innerText('#detail').then(t => t.slice(0, 200)));
        await pg.screenshot({ path: `${process.env.JOURNEY_SHOT_DIR || '/tmp'}/j324-money-send.png` }).catch(() => {});
        ok(errs.length === 0, '    no page errors', errs);
      } finally { await br.close(); }
    }
  });

} finally { mock.close(); stripeMock.close(); }

// The mark in the places people see it: the hub's icons, the link-preview picture, the pages whose links get shared, and the header of our own emails.
await journey('J186', 'The cue mark is in the hub icons, the link preview, the pages people share and our own emails', async () => {
  const png = async f => { const r = await fetch(BASE + '/icons/' + f), b = Buffer.from(await r.arrayBuffer()), m = await sharp(b).metadata(), raw = await sharp(b).raw().toBuffer({ resolveWithObject: true }); let cue = 0; for (let i = 0; i < raw.data.length; i += raw.info.channels) if (raw.data[i] === 75 && raw.data[i + 1] === 255 && raw.data[i + 2] === 154) cue++; return { status: r.status, w: m.width, h: m.height, cue }; };
  for (const [f, w, h] of [['icon-192.png', 192, 192], ['icon-512.png', 512, 512], ['icon-maskable-512.png', 512, 512], ['apple-touch-icon.png', 180, 180], ['og-brand.png', 1200, 630]]) { const r = await png(f); ok(r.status === 200 && r.w === w && r.h === h && r.cue > 20, `${f} is the mark at ${w}×${h} (a Cue dot is in it)`, r); }
  const tp = await png('techpack-v3-192.png'); ok(tp.status === 200 && tp.cue === 0, 'the Tech Pack app keeps its own icon');
  for (const [path, og] of [['/start', true], ['/help', true], ['/join', true], ['/fair', true], ['/hub', true]]) { const r = await call(path); ok(r.status === 200 && (!og || (/og:image" content="https:\/\/hub\.thefuturebasics\.com\/icons\/(og-brand|og-join)\.png"/.test(r.text) && /twitter:card/.test(r.text))), `${path} has a link-preview picture`, r.status); }
  for (const path of ['/start', '/help', '/fair', '/hub', '/join']) ok(!/techpack-v3/.test((await call(path)).text) || path === '/start', `${path} does not use the Tech Pack app icon${path === '/start' ? ' (it is the Tech Pack front door)' : ''}`);
  const mail = `mark186-${stamp}@brandmail.test`, j = await call('/v1/public/join', { body: { company: `Mark Co ${stamp}`, name: 'Mia Mark', email: mail } }); ok(j.status === 201, 'setup: a join sends the welcome email', j.status);
  const mails = await outbox(mail), e = mails.find(x => /hub is ready/i.test(x.subject));
  ok(e && /width:50px;height:4px;border-radius:2px;background:#141416/.test(e.html) && /width:8px;height:8px;border-radius:4px;background:#4bff9a/.test(e.html) && e.html.indexOf('background:#141416') < e.html.indexOf('Client hub'), 'our email opens with the line and the dot, above the words', e?.html?.slice(0, 200));
});
const bad = summary(); process.exit(bad ? 1 : 0);
