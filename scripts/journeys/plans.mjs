// The Design Lab's plans and credits (src/lab-plans.js), which are off unless LAB_PLANS=on. This part of the suite starts a hub of its own with
// them on, beside a stand-in for Stripe whose checkout page is paid by opening it, and buys the way a client does: on /pricing.
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { openSync } from 'node:fs';
import { join } from 'node:path';
import { REPO, S, DB, req, sql, ok, journey, summary, api, sleep, forge, stamp, ownerOf, codeFrom } from './lib.mjs';

const PORT = 3136, MOCK = 3137, H = `http://127.0.0.1:${PORT}`, T = `http://127.0.0.1:${MOCK}`, call = api(H);
const secs = d => Math.floor(+d / 1000), st = { products: {}, sessions: {}, subs: {}, n: 0, decline: false };
const parse = body => { const out = {}; for (const [k, v] of new URLSearchParams(body || '')) { const path = k.replace(/\]/g, '').split('['); let o = out; path.forEach((x, i) => { if (i === path.length - 1) o[x] = v; else o = o[x] ||= {}; }); } return out; };
const period = every => { const a = new Date(), b = new Date(a); if (every === 'year') b.setUTCFullYear(b.getUTCFullYear() + 1); else b.setUTCMonth(b.getUTCMonth() + 1); return { current_period_start: secs(a), current_period_end: secs(b) }; };
const invoice = cents => ({ id: `in_${++st.n}`, status: 'paid', amount_paid: cents, hosted_invoice_url: `${T}/i/${st.n}`, status_transitions: { paid_at: secs(new Date()) } });
const pay = s => { s.status = 'complete'; s.payment_status = 'paid'; if (s.mode !== 'subscription' || s.subscription) return; const l = s.form.line_items[0].price_data, sub = { id: `sub_${++st.n}`, status: 'active', customer: s.form.customer, metadata: s.form.subscription_data.metadata, cancel_at_period_end: false, items: { data: [{ id: `si_${st.n}`, price: { product: l.product, unit_amount: Number(l.unit_amount), recurring: { interval: l.recurring.interval } }, ...period(l.recurring.interval) }] }, latest_invoice: invoice(Number(l.unit_amount)) }; st.subs[sub.id] = sub; s.subscription = sub; };
const stripe = createServer((q, r) => { let b = ''; q.on('data', d => { b += d; }); q.on('end', () => {
  const p = new URL(q.url, T).pathname, f = parse(b), send = (c, j) => { r.writeHead(c, { 'content-type': 'application/json' }); r.end(JSON.stringify(j)); }; let m;
  if ((m = /^\/pay\/(.+)$/.exec(p))) { const s = st.sessions[m[1]]; pay(s); r.writeHead(302, { location: s.form.success_url.replace('{CHECKOUT_SESSION_ID}', s.id) }); return r.end(); }
  if (f.hub_permission_check) return send(400, { error: { type: 'invalid_request_error', code: 'parameter_unknown', message: 'Received unknown parameter' } }); // Platform health asking whether the key may sell plans
  if (p === '/v1/invoices') return send(200, { data: [] });
  if (p === '/v1/customers') return send(200, { id: `cus_${++st.n}` });
  if (p === '/v1/products') { st.products[f.id] = f.name; return send(200, { id: f.id }); }
  if (p === '/v1/checkout/sessions') { const id = `cs_${++st.n}`; st.sessions[id] = { id, url: `${T}/pay/${id}`, mode: f.mode, status: 'open', payment_status: 'unpaid', form: f }; return send(200, st.sessions[id]); }
  if ((m = /^\/v1\/checkout\/sessions\/(.+)$/.exec(p))) return send(st.sessions[m[1]] ? 200 : 404, st.sessions[m[1]] || {});
  if ((m = /^\/v1\/subscriptions\/(.+)$/.exec(p))) { const s = st.subs[m[1]]; if (!s) return send(404, { error: { message: 'none' } }); if (q.method === 'GET') return send(200, s);
    if (f.items) { if (st.decline) return send(402, { error: { type: 'card_error', code: 'card_declined', message: 'Your card was declined.' } }); const d = f.items[0].price_data; s.items.data[0].price = { product: d.product, unit_amount: Number(d.unit_amount), recurring: { interval: d.recurring.interval } }; if (f.proration_behavior === 'always_invoice') s.latest_invoice = invoice(4000); s.metadata = f.metadata; }
    if (f.cancel_at_period_end) s.cancel_at_period_end = f.cancel_at_period_end === 'true'; return send(200, s); }
  send(404, { error: { message: p } }); }); });

let hub = null; const stop = () => { try { hub?.kill('SIGKILL'); } catch { /* gone */ } stripe.close(); };
async function start() {
  await new Promise(r => stripe.listen(MOCK, '127.0.0.1', r)); const log = openSync(join(S, 'server-j-plans.log'), 'w');
  hub = spawn('node', ['src/server.js'], { cwd: REPO, stdio: ['ignore', log, log], env: { PATH: process.env.PATH, HOME: process.env.HOME, DATABASE_URL: DB, PORT: String(PORT), CLIENT_HUB_URL: H, JWT_SECRET: 'smoke-secret', STAFF_ACCESS_DEFAULT: 'all', UPLOAD_DIR: join(S, 'uploads'), LAB_PLANS: 'on', STRIPE_SECRET_KEY: 'sk_test_journey', STRIPE_API_BASE: T, TECH_PACK_BILLING: 'on', LAB_AUTO: 'off', HERO_AUTO: 'off', CW_AUTO: 'off', MESH_AUTO: 'off', SITES_AUTO: 'off', SALES_AUTO: 'off', AI_AUTO_RETRY: 'off', SITE_PEEK: 'off', PAYMENT_SWEEP: 'off', EMAIL_CAPTURE: '1', FOLLOWUPS_DISABLED: 'true', AI_FIXTURE: 'scripts/journeys/fixtures/ai-runner.json' } });
  for (let i = 0; i < 160; i++) { try { if ((await fetch(`${H}/health`)).ok) return; } catch { /* starting */ } await sleep(250); }
  throw new Error('the hub with plans on did not start');
}
const room = async (name, verified = true) => {
  const email = `${name.toLowerCase()}-${stamp}@plans.test`, clientId = sql(`insert into clients(name, slug, contact_email) values('${name} ${stamp}','${name.toLowerCase()}-${stamp}','${email}') returning id`).split('\n')[0];
  const sub = sql(`insert into users(client_id, email, name, role, email_verified_at) values('${clientId}','${email}','${name}','client',${verified ? 'now()' : 'null'}) returning id`).split('\n')[0];
  return { clientId, email, token: await forge({ sub, clientId, role: 'client', email }) };
};

await journey('J349', 'Design Lab plans: everyone starts on Free with credits, a plan and extra credits are bought on the pricing page, changes and cancelling work there, a declined card changes nothing, and a room still on its 90 days is not sold anything', async () => {
  await start();
  const page = await (await fetch(`${H}/pricing`)).text(); ok(/Design for free/.test(page) && !/\$499/.test(page), 'the pricing page leads with the plans and has no $499 on it');
  const pr = (await call('/v1/pricing')).json.labPlans; ok(pr?.plans.map(p => p.monthCents).join() === '0,1900,5900,12900' && pr.plans.every(p => !p.monthCents || p.yearCents < p.monthCents * 12) && pr.topups.length === 6, 'four plans, cheaper by the year, and six sizes of extra credits', pr);

  // nobody confirmed the address: not open yet, and it says why
  const shy = await room('Shy', false), no = await call('/v1/lab/plans', { token: shy.token }); ok(no.status === 403 && no.json.code === 'LAB_LOCKED' && /Confirm your email/.test(no.json.error), 'an unconfirmed address is asked to confirm first', [no.status, no.json.error]);
  const a = await room('Alma'); let s = (await call('/v1/client/lab', { token: a.token })).json;
  ok(s.open && s.plans.current.plan === 'free' && s.meter.left === 250 && (await call('/v1/lab/plans', { token: a.token })).status === 200, 'a confirmed one opens the Lab on Free with 250 credits and pays nothing', [s.open, s.plans?.current, s.meter?.left]);

  // a room that bought 90 days keeps them, and is not sold a plan on top
  const old = await room('Olda'); sql(`insert into lab_access(client_id, status, source, fee_cents, days, included_ai, ai_price_cents, unpaid_cap_cents, starts_at, ends_at, paid_at) values('${old.clientId}','active','shopify',49900,90,40,250,15000,now(),now()+interval '60 days',now())`);
  const os = (await call('/v1/client/lab', { token: old.token })).json; ok(os.open && os.meter.included === 40 && !os.meter.credits, 'a paid 90 days still runs on its own terms', os.meter);
  const twice = await call('/v1/client/lab/plan', { token: old.token, method: 'POST', body: { plan: 'starter' } }), top0 = await call('/v1/client/lab/topup', { token: old.token, method: 'POST', body: { credits: 600 } }); ok(twice.status === 409 && top0.status === 409 && Object.keys(st.sessions).length === 0, 'and cannot be charged for a plan or credits meanwhile', [twice.status, top0.status]);

  let pw = null; try { pw = req(process.env.PLAYWRIGHT_PATH || 'playwright'); } catch { /* no browser here */ }
  if (!pw) { console.log('  (Playwright not found: the pricing page itself was not driven)'); return; }
  const b = await pw.chromium.launch(), shots = process.env.PLANS_SHOTS;
  const open = async (who, w = 390, h = 844) => { const c = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: shots ? 2 : 1, reducedMotion: 'reduce' }); if (who) await c.addInitScript(t => { try { localStorage.setItem('fb.client.token', t); } catch { /* another origin */ } }, who.token); const p = await c.newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(e.message)); p.on('dialog', d => d.accept()); await p.goto(`${H}/pricing`); await p.waitForSelector('.plan'); return p; };
  const fits = p => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), shot = (p, n, full = true) => shots && p.screenshot({ path: join(shots, `${n}.png`), fullPage: full });
  try {
    const v = await open(null, 1360, 900); await v.waitForTimeout(900); await shot(v, 'plans-desk'); ok(await v.locator('.plan').count() === 4 && await fits(v), 'a visitor sees four plans');
    await v.click('[data-every="year"]'); ok(/\$15/.test(await v.locator('.plan').nth(1).innerText()) && /\$180 billed once a year/.test(await v.locator('.plan').nth(1).innerText()), 'by the year Starter is $15 a month, billed $180', await v.locator('.plan').nth(1).innerText());
    await v.click('.plan:nth-child(1) .pill'); await v.waitForURL(/\/join/); ok(!/plan=/.test(v.url()), 'and Start free goes to sign up');

    // words typed on the Make page: a new room, the emailed code, and Create opens with the piece already drawn, on Free
    const said = (await call('/v1/public/make/say?say=' + encodeURIComponent('boxy hoodie in rust'))).json, cad = await fetch(H + said.options[0].front); ok(/hoodie/i.test(said.options[0].name) && said.colour === 'Rust' && cad.headers.get('content-type') === 'image/webp', 'a visitor sees the CAD of what they typed with no sign-in', said);
    const j = await open(null), mail = `newbie-${stamp}@plans.test`; await j.goto(`${H}/join?for=lab&say=boxy%20hoodie%20in%20rust`); await j.waitForFunction(() => window.LAB_FREE === true); ok(/boxy hoodie in rust/.test(await j.innerText('.hero')) && !/\$499/.test(await j.innerText('body')), 'the sign-up page keeps their words and says free, not $499'); await shot(j, 'join-lab');
    await j.fill('#company', 'Newbie Goods'); await j.fill('#name', 'New Person'); await j.fill('#email', mail); await j.click('#go'); await j.waitForSelector('#codeForm:not(.hidden)', { timeout: 15000 }); let code = null; for (let i = 0; i < 30 && !code; i++) { code = codeFrom(join(S, 'server-j-plans.log'), mail); if (!code) await sleep(200); }
    ok(Boolean(code), 'a code is sent to confirm the address'); await j.fill('#code', code || ''); await j.click('#codeForm button[type=submit]'); await j.waitForURL(/\/lab\/create/, { timeout: 15000 }); await j.waitForSelector('[data-card] svg', { timeout: 20000 }); ok(/250 credits left/.test(await j.evaluate(() => document.querySelector('#meter').textContent)) && /hoodie/i.test(await j.innerText('#stage')), 'and Create opens with the hoodie drawn and 250 credits'); await shot(j, 'join-create', false); ok(!j.errs.length, 'no page errors on the way', j.errs);

    // a paid plan pressed while signed out: sign up, confirm the address, pay, and the credits are there
    const codeOf = async m => { let c = null; for (let i = 0; i < 30 && !c; i++) { c = codeFrom(join(S, 'server-j-plans.log'), m); if (!c) await sleep(200); } return c || ''; }, roomOf = m => sql(`select client_id from users where email='${m}'`);
    const n1 = await open(null), m1 = `buyer-${stamp}@plans.test`; await n1.waitForTimeout(500); await n1.click('[data-plan="starter"]'); await n1.waitForURL(/\/join\?for=lab&plan=starter&every=month/); await n1.waitForFunction(() => window.LAB_BUY); ok(/Get Starter/.test(await n1.innerText('.hero')) && /\$19 a month/.test(await n1.innerText('.hero')), 'the sign-up page says what is being bought', await n1.innerText('.hero')); await shot(n1, 'join-buy');
    await n1.fill('#company', 'Buyer Goods'); await n1.fill('#name', 'Buyer Person'); await n1.fill('#email', m1); await n1.click('#go'); await n1.waitForSelector('#codeForm:not(.hidden)', { timeout: 15000 }); ok(/Continue to payment/.test(await n1.innerText('#codeForm')), 'and that payment comes next'); await n1.fill('#code', await codeOf(m1)); await n1.click('#codeForm button[type=submit]');
    await n1.waitForFunction(() => /You have 2,000 credits/.test(document.querySelector('#say')?.textContent || ''), null, { timeout: 20000 }); const paid1 = sql(`select sum(amount_cents) from payments where client_id='${roomOf(m1)}'`); ok(paid1 === '1900', 'they paid $19 and have Starter\'s 2,000 credits, with nothing pressed twice', paid1); ok(!n1.errs.length, 'no page errors on the way', n1.errs);
    // the same for someone who already has a room and signs in instead, buying extra credits
    const h1 = await room('Hana'), n2 = await open(null); await n2.waitForTimeout(500); await n2.click('[data-top="600"]'); await n2.waitForURL(/credits=600/); await n2.waitForFunction(() => window.LAB_BUY); await n2.click('.fine a[href="/hub"]'); await n2.waitForURL(/\/hub/); await n2.evaluate(t => localStorage.setItem('fb.client.token', t), h1.token); await n2.reload();
    await n2.waitForFunction(() => /You have 850 credits/.test(document.querySelector('#say')?.textContent || ''), null, { timeout: 20000 }); ok(true, 'signing in instead goes on to pay for the credits too');
    // someone already paying is never charged by a link: the change waits for its button
    const n3 = await open({ token: await n1.evaluate(() => localStorage.getItem('fb.client.token')) }); await n3.goto(`${H}/pricing?buy=studio&every=month`); await n3.waitForFunction(() => /Press/.test(document.querySelector('#say')?.textContent || ''), null, { timeout: 15000 }); ok(sql(`select sum(amount_cents) from payments where client_id='${roomOf(m1)}'`) === '1900' && /You are on Starter/.test(await n3.innerText('#say')), 'a link never changes a plan that is being paid for', await n3.innerText('#say'));

    const p = await open(a); await p.waitForTimeout(300); ok(await fits(p) && /250 credits left/.test(await p.innerText('#manage')) && await p.locator('[data-plan="free"]').isDisabled(), 'on a phone, the room sees its own plan and credits', await p.innerText('#manage')); await shot(p, 'plans-phone');
    await p.click('[data-plan="starter"]'); await p.waitForFunction(() => /2,250|2,000/.test(document.querySelector('#say')?.textContent || ''), null, { timeout: 15000 });
    s = (await call('/v1/client/lab', { token: a.token })).json; ok(s.plans.current.plan === 'starter' && s.meter.month === 2000 && !/paid=/.test(p.url()), 'Starter is paid on Stripe\'s page and open on the way back', [s.plans.current, s.meter.month]);
    ok(sql(`select amount_cents from payments where client_id='${a.clientId}'`) === '1900', 'and the $19 is on the hub\'s ledger once', sql(`select amount_cents from payments where client_id='${a.clientId}'`));
    await p.click('[data-top="1700"]'); await p.waitForFunction(() => /3,700/.test(document.querySelector('#say')?.textContent || ''), null, { timeout: 15000 }); ok(true, '1,700 more credits are added on top');
    // a bigger plan with a card that is refused changes nothing; then it goes through
    st.decline = true; await p.click('[data-plan="designer"]'); await p.waitForSelector('.say.bad'); ok(/not accepted, so nothing changed/.test(await p.innerText('#say')) && (await call('/v1/client/lab', { token: a.token })).json.plans.current.plan === 'starter', 'a declined card is said plainly and the plan stays', await p.innerText('#say'));
    st.decline = false; await p.click('[data-plan="designer"]'); await p.waitForSelector('.say.good'); s = (await call('/v1/client/lab', { token: a.token })).json; ok(s.plans.current.plan === 'designer' && s.meter.month === 7000 && s.meter.topup === 1700, 'then Designer starts at once, with the bought credits kept', [s.plans.current.plan, s.meter]);
    await p.click('[data-cancel]'); await p.waitForSelector('[data-keep]'); s = (await call('/v1/client/lab', { token: a.token })).json; ok(s.plans.current.endsAt && s.plans.current.plan === 'designer', 'cancelled, it stays open to the end of what was paid'); await shot(p, 'plans-cancelled', false);
    await p.click('[data-keep]'); await p.waitForSelector('[data-cancel]'); ok((await call('/v1/client/lab', { token: a.token })).json.plans.current.renewsAt, 'and can be kept after all'); ok(!p.errs.length, 'no page errors', p.errs);

    // the same facts in the hub, on the Create page, and for the team
    await p.goto(`${H}/`); await p.waitForSelector('#lab .lab-card, .lab-card', { state: 'attached', timeout: 15000 }); const card = await p.evaluate(() => [...document.querySelectorAll('.lab-card')].map(x => x.closest('section')?.textContent || x.textContent).join(' ')); ok(/Designer plan/.test(card) && /8,700 credits left/.test(card), 'the hub\'s Lab card says the plan and the credits', card.slice(0, 200));
    if (shots) { await p.evaluate(() => document.querySelector('.lab-card').scrollIntoView({ block: 'center' })); await p.waitForTimeout(500); await shot(p, 'hub-card', false); }
    await p.goto(`${H}/lab/create?what=concept`); await p.waitForFunction(() => /8,700 credits left/.test(document.querySelector('#meter')?.textContent || ''), null, { timeout: 15000 }); ok(true, 'the Create page shows the credits left');
    await p.click('#what'); await p.locator('[data-kind="concept"]').first().click().catch(() => {}); await p.waitForTimeout(300); ok(/150 credits/.test(await p.innerText('#cost')), 'and three concept pictures cost 150', await p.innerText('#cost')); await shot(p, 'create-credits', false); ok(!p.errs.length, 'no page errors there either', p.errs);
    // a product engineered from its concept: the price is on the button before anything is taken
    const pl = sql(`insert into lab_plans(name, client_id) values('Goods','${a.clientId}') returning id`).split('\n')[0], cc = sql(`insert into lab_concepts(plan_id, name, category, spec) values('${pl}','Bike front light','electronics','{}') returning id`).split('\n')[0];
    await p.goto(`${H}/lab/engineer?embed=1&concept=${cc}`); await p.waitForFunction(() => /200 credits/.test(document.querySelector('#sCompose')?.textContent || ''), null, { timeout: 30000 }); if (!await p.evaluate(() => document.querySelector('#startDlg').open)) await p.evaluate(() => document.querySelector('#startBtn').click());
    ok(/30 credits/.test(await p.evaluate(() => document.querySelector('#photoBtn').textContent + document.querySelector('#sDrawIt').textContent)) && await fits(p), 'engineering a concept says 200 credits on its button, and a photograph or a concept picture 30'); await p.waitForTimeout(400); await shot(p, 'engineer-credits', false); ok(!p.errs.length, 'no page errors there', p.errs);
    const o = await open(old); ok(/on the terms you bought/.test(await o.innerText('#manage')) && await o.locator('[data-plan]:not([disabled])').count() === 0 && await o.locator('[data-top]:not([disabled])').count() === 0, 'the 90-day room is told it keeps its terms, with nothing to press', await o.innerText('#manage'));
  } finally { await b.close(); }
  const boss = await ownerOf(a.clientId), gift = await call(`/v1/admin/clients/${a.clientId}/lab`, { token: boss, method: 'PATCH', body: { action: 'credits', credits: 500 } }); s = (await call('/v1/client/lab', { token: a.token })).json; ok(gift.status === 200 && s.meter.topup === 2200, 'the team can give credits', [gift.status, s.meter.topup]);
  const made = [Object.keys(st.products).length, st.n], hc = (await call('/v1/admin/platform/health?fresh=1', { token: boss })).json.checks?.find(c => c.id === 'lab-plans'), facts = Object.fromEntries(hc?.facts || []);
  ok(['Products', 'Prices', 'Customers', 'Checkout Sessions', 'Subscriptions', 'Invoices (read)'].every(k => facts[`Stripe: ${k}`] === 'Allowed') && /test key/.test(hc.summary) && /1 Designer/.test(facts['Rooms on a paid plan']) && /1 Starter/.test(facts['Rooms on a paid plan']) && / of 5,000$/.test(facts['Free credits used in 24 hours']), 'Platform health says whether the Stripe key may sell the plans, and who is on one', hc);
  ok(JSON.stringify(made) === JSON.stringify([Object.keys(st.products).length, st.n]), 'and asking makes nothing on Stripe');
});

stop(); process.exit(summary() ? 1 : 0);
