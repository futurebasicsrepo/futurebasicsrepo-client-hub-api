// The Design Lab's plans (src/lab-plans.js) against a real Postgres and a stand-in for Stripe, with a clock the test can move: what a room gets,
// what a picture takes, what Stripe is asked for, and that a payment gives what it paid for once.
// Needs Postgres, as test/pack-blob-sweep.test.js does: TEST_DATABASE_URL, or the journeys' default; skipped when nothing answers.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { PLANS, TOPUPS, CREDITS, COST_CENTS, plansOn, priceOf, creditMonth, creditsLeft, split, createLabPlans } from '../src/lab-plans.js';
import { createLabAccess, UNITS } from '../src/lab-access.js';
import { createStripe } from '../src/stripe-payments.js';
import { createLabLimits, counted, onFreePlan, limitOf, ROOM_DAY, FREE_ROOMS_DAY } from '../src/lab-limits.js';

test('four plans, a saving for the year, and every credit sold for more than it costs us', () => {
  assert.deepEqual(PLANS.map(p => [p.name, p.monthCents, p.credits]), [['Free', 0, 250], ['Starter', 1900, 2000], ['Designer', 5900, 7000], ['Studio', 12900, 16000]]);
  for (const p of PLANS.slice(1)) { const off = 1 - p.yearCents / (p.monthCents * 12); assert.ok(off > .19 && off < .22, `${p.name} saves ${off}`); assert.equal(p.yearCents % 1200, 0, 'a whole dollar a month'); }
  assert.deepEqual(Object.keys(CREDITS).sort(), Object.keys(UNITS).sort(), 'every kind the Lab charges for has a price'); assert.deepEqual(Object.keys(COST_CENTS).sort(), Object.keys(CREDITS).sort());
  const perCredit = [...PLANS.slice(1).flatMap(p => [p.monthCents / p.credits, p.yearCents / 12 / p.credits]), ...TOPUPS.map(t => t.cents / t.credits)], least = Math.min(...perCredit);
  for (const [k, c] of Object.entries(CREDITS)) assert.ok(c * least > COST_CENTS[k], `${k}: ${c} credits bring at least ${(c * least).toFixed(1)}¢ and cost ${COST_CENTS[k]}¢`);
  const free = Math.max(...Object.entries(CREDITS).map(([k, c]) => Math.floor(PLANS[0].credits / c) * COST_CENTS[k])); assert.ok(free <= 160, `a Free room can cost us at most ${free}¢ a month`);
  assert.equal(plansOn({}), false); assert.equal(plansOn({ LAB_PLANS: 'on' }), true); assert.equal(priceOf(PLANS[1], 'year'), 18000);
});
test('the month credits run over, and which credits go first', () => {
  const m = creditMonth(null, new Date('2027-02-14T10:00:00Z')); assert.deepEqual([m.from.toISOString().slice(0, 10), m.to.toISOString().slice(0, 10)], ['2027-02-01', '2027-03-01']);
  const year = { period_start: '2026-08-31T12:00:00Z', period_end: '2027-08-31T12:00:00Z' }; const f = creditMonth(year, new Date('2027-03-05T00:00:00Z')); assert.deepEqual([f.from.toISOString(), f.to.toISOString()], ['2027-02-28T12:00:00.000Z', '2027-03-31T12:00:00.000Z'], 'the 31st falls on the last day of a short month');
  const month = { period_start: '2027-01-10T00:00:00Z', period_end: '2027-02-10T00:00:00Z' }; assert.equal(creditMonth(month, new Date('2027-02-10T09:00:00Z')).from.toISOString().slice(0, 10), '2027-01-10', 'a period that is over brings no new credits until it is paid');
  const b = creditsLeft({ included: 250, usedMonth: 230, bought: 600, usedBought: 100 }); assert.deepEqual(b, { month: 20, topup: 500, left: 520 }); assert.deepEqual(split(50, b), { fromMonth: 20, fromTopup: 30 });
});

const ADMIN_URL = process.env.TEST_DATABASE_URL || 'postgres://postgres:postgres@localhost:5432/postgres', DB = `fbhub_plans_test_${process.pid}_${Date.now().toString(36)}`, ssl = ADMIN_URL.includes('localhost') ? false : { rejectUnauthorized: false };
const adminQuery = async text => { const c = new pg.Client({ connectionString: ADMIN_URL, ssl, connectionTimeoutMillis: 3000 }); await c.connect(); try { return await c.query(text); } finally { await c.end(); } };
let skip = false, db = null;
try { await adminQuery(`create database ${DB}`); } catch (e) { if (process.env.TEST_DATABASE_URL) throw e; skip = `no Postgres at localhost:5432 (${e.code || e.message})`; }
if (!skip) { const url = new URL(ADMIN_URL); url.pathname = `/${DB}`; process.env.DATABASE_URL = url.toString(); db = await import('../src/db.js'); await db.migrate(); }
after(async () => { if (skip) return; await db.pool.end(); await adminQuery(`drop database if exists ${DB} with (force)`); });

// a stand-in for Stripe: checkouts, products, subscriptions and their invoices, on the test's clock
let NOW = new Date('2027-01-10T12:00:00Z'); const secs = d => Math.floor(+new Date(d) / 1000), DAY = 864e5;
const st = { products: new Set(), sessions: {}, subs: {}, seen: [], n: 0, decline: false, down: false };
const parse = body => { const out = {}; for (const [k, v] of new URLSearchParams(body || '')) { const path = k.replace(/\]/g, '').split('['); let o = out; path.forEach((x, i) => { if (i === path.length - 1) o[x] = v; else o = o[x] ||= {}; }); } return out; };
const end = (start, every) => { const d = new Date(start); if (every === 'year') d.setUTCFullYear(d.getUTCFullYear() + 1); else d.setUTCMonth(d.getUTCMonth() + 1); return d; };
const invoice = (cents, status = 'paid') => ({ id: `in_${++st.n}`, status, amount_paid: status === 'paid' ? cents : 0, hosted_invoice_url: `https://stripe.test/i/${st.n}`, status_transitions: { paid_at: secs(NOW) } });
const setPeriod = (s, start, every) => { Object.assign(s.items.data[0], { current_period_start: secs(start), current_period_end: secs(end(start, every)) }); };
const pay = id => { const s = st.sessions[id]; s.status = 'complete'; s.payment_status = 'paid'; if (s.mode !== 'subscription') return; const l = s.form.line_items[0].price_data, sub = { id: `sub_${++st.n}`, status: 'active', customer: s.form.customer, metadata: s.form.subscription_data.metadata, cancel_at_period_end: false, items: { data: [{ id: `si_${st.n}`, price: { product: l.product, unit_amount: Number(l.unit_amount), recurring: { interval: l.recurring.interval } } }] }, latest_invoice: invoice(Number(l.unit_amount)) }; setPeriod(sub, NOW, l.recurring.interval); st.subs[sub.id] = sub; s.subscription = sub; };
const renew = (sub, ok = true) => { const it = sub.items.data[0]; if (ok) { setPeriod(sub, new Date(it.current_period_end * 1000), it.price.recurring.interval); sub.latest_invoice = invoice(it.price.unit_amount); } else { sub.status = 'past_due'; sub.latest_invoice = invoice(it.price.unit_amount, 'open'); } };
const reply = (status, j) => ({ ok: status < 300, status, json: async () => structuredClone(j) });
const fetchImpl = async (url, o) => { const p = new URL(url).pathname.replace('/v1', ''), f = parse(o.body); st.seen.push([o.method, p, f]); let m; if (st.down) return reply(500, { error: { type: 'api_error', message: 'Stripe is down' } });
  if (f.hub_permission_check) return reply(400, { error: { type: 'invalid_request_error', code: 'parameter_unknown', message: 'Received unknown parameter: hub_permission_check' } });
  if (p === '/customers') return reply(200, { id: `cus_${++st.n}` });
  if (p === '/products') { if (st.products.has(f.id)) return reply(400, { error: { type: 'invalid_request_error', code: 'resource_already_exists', message: 'exists' } }); st.products.add(f.id); return reply(200, { id: f.id }); }
  if (p === '/checkout/sessions') { const id = `cs_${++st.n}`; st.sessions[id] = { id, url: `https://checkout.stripe.test/${id}`, mode: f.mode, status: 'open', payment_status: 'unpaid', form: f }; return reply(200, st.sessions[id]); }
  if ((m = /^\/checkout\/sessions\/(.+)$/.exec(p))) return reply(200, st.sessions[m[1]]);
  if ((m = /^\/subscriptions\/(.+)$/.exec(p))) { const s = st.subs[m[1]]; if (!s) return reply(404, { error: { message: 'none' } }); if (o.method === 'GET') return reply(200, s);
    if (f.items) { if (st.decline) return reply(402, { error: { type: 'card_error', code: 'card_declined', message: 'Your card was declined.' } }); const pd = f.items[0].price_data, it = s.items.data[0]; assert.equal(f.items[0].id, it.id); assert.ok(st.products.has(pd.product), 'the product is there'); const every = it.price.recurring.interval;
      it.price = { product: pd.product, unit_amount: Number(pd.unit_amount), recurring: { interval: pd.recurring.interval } }; if (pd.recurring.interval !== every) setPeriod(s, NOW, pd.recurring.interval); if (f.proration_behavior === 'always_invoice') s.latest_invoice = invoice(1234); s.metadata = f.metadata; }
    if (f.cancel_at_period_end) s.cancel_at_period_end = f.cancel_at_period_end === 'true'; return reply(200, s); }
  return reply(404, { error: { message: p } }); };
const quiet = { info() {}, warn() {}, error() {} };

test('a room on the plans, from Free to Studio and back', { skip }, async () => {
  const { pool } = db, paid = [], opened = []; const one = async (q, v) => (await pool.query(q, v)).rows[0];
  const room = async (name, verified = true) => { const c = await one(`insert into clients(name, slug, contact_email) values($1,$2,$3) returning *`, [name, name.toLowerCase(), `${name}@plans.test`]); await pool.query(`insert into users(client_id, email, name, role, email_verified_at) values($1,$2,$3,'client',$4)`, [c.id, `${name}@plans.test`, name, verified ? new Date() : null]); return c; };
  const env = { LAB_PLANS: 'on', STRIPE_SECRET_KEY: 'sk_test_x' }, stripe = createStripe({ env, fetchImpl, log: quiet });
  const plans = createLabPlans({ pool, env, stripe, log: quiet, hubUrl: 'https://hub.test', now: () => NOW, recordPayment: async p => { if (!paid.some(x => x.orderId === p.orderId)) paid.push(p); }, onPaid: async id => opened.push(id) }), lab = createLabAccess({ pool, env, plans, log: quiet });
  const a = await room('Alpha'), b = await room('Beta', false), who = { auth: { role: 'client', clientId: a.id } }; let r;
  const gate = async (c, over = {}) => { const out = {}, reply = { code: n => { out.status = n; return reply; }, send: x => { out.body = x; return reply; } }, req = { auth: { role: 'client', clientId: c.id, sub: 'x' }, url: '/v1/lab/plans', method: 'GET', ...over }; await lab.gate(req, reply); return { ...out, req }; };
  const at = id => pool.query('update lab_ai_usage set created_at=$2 where id=$1', [id, NOW]), spend = async (c, kind, units = null) => { const g = await gate(c); const s = await lab.charge(g.req, { kind, units }); await at(g.req.labCharges.at(-1)); return { ...s, req: g.req }; };

  // Free: open to a confirmed email, 250 credits, and tech packs still sold on their own
  r = await gate(b); assert.equal(r.status, 403); assert.match(r.body.error, /Confirm your email/);
  assert.equal((await gate(a)).status, undefined); assert.equal(await lab.packsIncluded(a.id), false, 'a Free room still buys its packs');
  let s = await lab.status(a.id); assert.ok(s.open && s.plans.on && s.plans.current.plan === 'free' && s.meter.left === 250 && s.meter.credits && s.meter.owedCents === 0);
  assert.equal((await spend(a, 'concept', 3)).left, 100); const g = await spend(a, 'view', 3); assert.equal(g.left, 10);
  await assert.rejects(spend(a, 'studio'), e => e.status === 402 && e.code === 'LAB_CREDITS' && /takes 30 credits and your room has 10/.test(e.message) && /February 1/.test(e.message));
  assert.equal(await lab.refund(g.req), 3); assert.equal((await lab.status(a.id)).meter.left, 100, 'a picture that failed gives its credits back');
  // two at once cannot both take the last credits
  const both = await Promise.allSettled([spend(a, 'concept', 2), spend(a, 'concept', 2)]); assert.deepEqual(both.map(x => x.status).sort(), ['fulfilled', 'rejected']); assert.equal((await lab.status(a.id)).meter.left, 0);

  // credits bought on their own: given once, spent after the month's, and never expiring
  await assert.rejects(plans.topup(a, { credits: 5 }), /credit packs/);
  let co = await plans.topup(a, { credits: 600 }), id = Object.keys(st.sessions).at(-1); assert.match(co.checkoutUrl, /checkout\.stripe\.test/); assert.equal((await plans.land(id)).paid, false, 'not paid yet'); assert.equal((await lab.status(a.id)).meter.left, 0);
  assert.equal(st.sessions[id].form.line_items[0].price_data.unit_amount, '1000'); assert.equal(st.sessions[id].form.success_url, 'https://hub.test/pricing?paid={CHECKOUT_SESSION_ID}');
  pay(id); await Promise.all([plans.land(id), plans.land(id)]); await plans.land(id); assert.equal((await lab.status(a.id)).meter.left, 600, 'given once, however often it is looked at'); assert.equal(await plans.land('cs_unknown'), null);
  assert.deepEqual(paid.map(p => [p.kind, p.amountCents]), [['design-lab-ai', 1000]]);
  assert.equal((await spend(a, 'concept')).left, 550); NOW = new Date('2027-02-02T12:00:00Z'); s = await lab.status(a.id); assert.deepEqual([s.meter.month, s.meter.topup, s.meter.left], [250, 550, 800], 'a new month: the plan starts again and the top-up carries on');

  // Starter by the month
  co = await plans.choose(a, { plan: 'starter' }); id = Object.keys(st.sessions).at(-1); const f = st.sessions[id].form; assert.deepEqual([f.mode, f.line_items[0].price_data.unit_amount, f.line_items[0].price_data.recurring.interval, f.subscription_data.metadata.plan], ['subscription', '1900', 'month', 'starter']);
  pay(id); assert.equal(await plans.landOpen(a.id), true); s = await lab.status(a.id); assert.equal(s.plans.current.plan, 'starter'); assert.deepEqual([s.meter.month, s.meter.topup], [2000, 550]); assert.equal(s.plans.current.renewsAt.toISOString().slice(0, 10), '2027-03-02'); assert.equal(await lab.packsIncluded(a.id), false); assert.deepEqual(opened, [a.id]);
  assert.equal(paid.at(-1).amountCents, 1900); assert.match(paid.at(-1).title, /Starter, a month/); await spend(a, 'view', 10);

  // up to Studio: at once, the difference charged, tech packs with it; a declined card changes nothing
  st.decline = true; await assert.rejects(plans.choose(a, { plan: 'studio' }), e => e.type === 'card_error'); assert.equal((await lab.status(a.id)).plans.current.plan, 'starter'); st.decline = false;
  r = await plans.choose(a, { plan: 'studio' }); assert.equal(r.startsAt, null); s = await lab.status(a.id); assert.equal(s.plans.current.plan, 'studio'); assert.equal(s.meter.month, 16000 - 300); assert.equal(await lab.packsIncluded(a.id), true); assert.equal(st.seen.at(-1)[2].proration_behavior, 'always_invoice'); assert.equal(paid.at(-1).amountCents, 1234);
  await assert.rejects(plans.choose(a, { plan: 'studio' }), e => e.status === 409);

  // down to Designer: when the paid month ends, and on the new price from then
  r = await plans.choose(a, { plan: 'designer' }); assert.equal(r.startsAt.toISOString().slice(0, 10), '2027-03-02'); s = await lab.status(a.id); assert.deepEqual([s.plans.current.plan, s.plans.current.nextPlan], ['studio', 'designer']); assert.equal(st.seen.at(-1)[2].proration_behavior, 'none');
  const sub = Object.values(st.subs)[0]; NOW = new Date('2027-03-02T12:20:00Z'); s = await lab.status(a.id); assert.equal(s.plans.current.plan, 'studio', 'open while Stripe takes the renewal'); assert.equal(s.meter.month, 16000 - 300, 'with no new credits yet');
  renew(sub); NOW = new Date('2027-03-02T13:20:00Z'); assert.equal(await plans.sweep(), 1); s = await lab.status(a.id); assert.deepEqual([s.plans.current.plan, s.plans.current.nextPlan, s.meter.month], ['designer', null, 7000]); assert.equal(paid.at(-1).amountCents, 5900); assert.equal(await lab.packsIncluded(a.id), false);

  // cancelled: open to the end of what was paid for, and it can be kept
  await plans.choose(a, { plan: 'free' }); s = await lab.status(a.id); assert.equal(s.plans.current.renewsAt, null); assert.equal(s.plans.current.endsAt.toISOString().slice(0, 10), '2027-04-02'); await plans.cancel(a, true); assert.equal((await lab.status(a.id)).plans.current.endsAt, null);
  // a renewal the card refuses: back to Free until it is paid, the top-ups kept, with the invoice to pay
  renew(sub, false); NOW = new Date(+NOW + 32 * DAY); s = await lab.status(a.id); assert.deepEqual([s.plans.current.plan, s.plans.current.unpaid, s.meter.topup], ['free', true, 550]); assert.match(s.plans.current.payUrl, /stripe\.test\/i/); assert.equal(s.open, true);
  // Stripe not answering never locks a room out
  st.down = true; NOW = new Date(+NOW + 1 * DAY); assert.equal((await lab.status(a.id)).open, true); st.down = false;

  // the year: paid once, credits every month, and not turned into months part way
  const c = await room('Gamma'); await plans.choose(c, { plan: 'designer', every: 'year' }); id = Object.keys(st.sessions).at(-1); assert.equal(st.sessions[id].form.line_items[0].price_data.unit_amount, '56400'); pay(id); await plans.land(id); assert.equal(paid.at(-1).amountCents, 56400);
  await spend(c, 'walk'); assert.equal((await lab.status(c.id)).meter.month, 6500); NOW = new Date(+NOW + 40 * DAY); assert.equal((await lab.status(c.id)).meter.month, 7000, 'a year still brings credits month by month'); await assert.rejects(plans.choose(c, { plan: 'starter', every: 'month' }), /paid for the year/);

  // a period bought the old way keeps its own terms to its last day, then the room is on a plan
  const old = await room('Delta'); await pool.query(`insert into lab_access(client_id, status, source, fee_cents, days, included_ai, ai_price_cents, unpaid_cap_cents, starts_at, ends_at, paid_at) values($1,'active','shopify',49900,90,40,250,15000,now(),now()+interval '5 days',now())`, [old.id]);
  s = await lab.status(old.id); assert.ok(s.open && s.access.feeCents === 49900 && s.meter.included === 40 && !s.meter.credits && s.plans.on); assert.equal(await lab.packsIncluded(old.id), true);
  const o = await gate(old); await lab.charge(o.req, { kind: 'concept', units: 2 }); assert.deepEqual([(await lab.status(old.id)).meter.used, (await one('select credits from lab_ai_usage where client_id=$1', [old.id])).credits], [2, 0]);
  await pool.query(`update lab_access set ends_at=now()-interval '1 minute' where client_id=$1`, [old.id]); s = await lab.status(old.id); assert.deepEqual([s.open, s.plans.current.plan, s.meter.month], [true, 'free', 250]);
  await assert.rejects(lab.checkout(old), e => e.code === 'LAB_PLANS'); assert.equal(await plans.give(old.id, 500, 'goodwill'), 500); assert.equal((await lab.status(old.id)).meter.left, 750);
  // switched off: exactly the Lab as it was sold before
  const off = createLabAccess({ pool, env: {}, plans: createLabPlans({ pool, env: {}, stripe, log: quiet }), log: quiet }); assert.equal((await off.status(a.id)).open, false); assert.equal((await off.status(a.id)).plans, undefined);
});

test('the daily limits: a room on a plan is outside the shared ones, and takes none of our day', { skip }, async () => {
  const { pool } = db, ON = { LAB_PLANS: 'on' }, one = async (q, v) => (await pool.query(q, v)).rows[0], n = async (q, v) => Number((await one(q, v)).n);
  const lab = { scope: req => req.room || null }, ours = {}, room = (plan, id = 'r1') => ({ room: id, lab: { access: { credits: true, plan } } }), paid90 = { room: 'r9', lab: { access: {} } };
  assert.equal(limitOf('LAB_DAILY_ART', {}), 40); assert.equal(limitOf('LAB_DAILY_ART', { LAB_DAILY_ART: '' }), 40); assert.equal(limitOf('LAB_DAILY_ART', { LAB_DAILY_ART: '-1' }), -1);
  const L = createLabLimits({ env: { ...ON, LAB_DAILY_CONCEPTS: '30' }, lab });
  assert.equal(await L.picture(ours, 'LAB_DAILY_CONCEPTS', 29), null); assert.match(await L.picture(ours, 'LAB_DAILY_CONCEPTS', 30, { more: 'or review them' }), /limit of 30 concepts is reached\. Raise LAB_DAILY_CONCEPTS, or review them\./);
  const client = await L.picture(paid90, 'LAB_DAILY_CONCEPTS', async () => 30); assert.match(client, /Try again tomorrow/); assert.doesNotMatch(client, /LAB_DAILY/, 'a client is never shown a server setting');
  assert.equal(await L.picture(room('free'), 'LAB_DAILY_CONCEPTS', 1e6), null, 'its credits are its limit');
  const t = createLabLimits({ env: { ...ON, LAB_DAILY_STUDIO_AI: '2' }, lab }).tally('LAB_DAILY_STUDIO_AI'); t.add(room('starter'), 50); assert.equal(t.left(ours), 2, 'a room on a plan uses none of our day'); assert.equal(t.left(room('starter')), null); t.add(ours, 2); assert.equal(t.left(ours), 0); assert.ok(await t.over(ours)); assert.equal(await t.over(room('free')), null);
  // work a plan does not charge for has a number of its own for each room, and one for the Free rooms together
  const w = createLabLimits({ env: ON, lab }).tally('LAB_DAILY_PROGRAMS'); w.wordsAdd(room('free')); assert.match(await w.wordsOver(room('free')), /had its graphic program for today.*paid plan/); assert.equal(await w.wordsOver(room('free', 'r2')), null); assert.equal(await w.wordsOver(room('studio')), null, 'a paid plan has more'); assert.equal(await w.wordsOver(ours), null);
  for (let i = 0; i < FREE_ROOMS_DAY.LAB_DAILY_PROGRAMS; i++) w.wordsAdd(room('free', `x${i}`)); assert.match(await w.wordsOver(room('free', 'new')), /Free plan are used up/); assert.equal(await w.wordsOver(ours), null, 'and none of it is ours');
  for (const [k, [free, paid]] of Object.entries(ROOM_DAY)) assert.ok(free < paid && free <= FREE_ROOMS_DAY[k]);
  // the same in the tables: ours, a room on its paid 90 days and one we let in free count; a room on a plan does not, not even its CADs
  const mk = async (name, free = false) => (await one(`insert into clients(name, slug, contact_email, lab_free) values($1,$2,$3,$4) returning id`, [name, name.toLowerCase(), `${name}@limits.test`, free])).id, piece = id => pool.query(`insert into lab_concepts(name, category, client_id) values('t','tops',$1)`, [id]);
  await pool.query('delete from lab_concepts'); const onFree = await mk('LimFree'), days = await mk('LimDays'), letIn = await mk('LimLetIn', true), sub = await mk('LimSub');
  await pool.query(`insert into lab_access(client_id, status, source, fee_cents, days, included_ai, ai_price_cents, unpaid_cap_cents, starts_at, ends_at) values($1,'active','shopify',49900,90,40,250,15000,now(),now()+interval '5 days')`, [days]); await pool.query(`insert into lab_subscriptions(client_id, plan, status, stripe_subscription) values($1,'starter','active','sub_lim')`, [sub]);
  for (const id of [null, onFree, onFree, days, letIn, sub]) await piece(id);
  const q = where => n(`select count(*)::int n from lab_concepts c where ${where}`); assert.equal(await q(counted('c.client_id', ON)), 3); assert.equal(await q(counted('c.client_id', {})), 6, 'with the plans off every row counts, as before'); assert.equal(await q(onFreePlan('c.client_id')), 2);
});

test('the pictures Free rooms make in a day stop at one number for all of them', { skip }, async () => {
  const { pool } = db, env = { LAB_PLANS: 'on', LAB_DAILY_FREE_CREDITS: '100' }; NOW = new Date(); await pool.query('delete from lab_ai_usage');
  const plans = createLabPlans({ pool, env, log: quiet, hubUrl: 'https://hub.test', now: () => NOW }), mk = async name => (await pool.query(`insert into clients(name, slug, contact_email) values($1,$2,$3) returning id`, [name, name.toLowerCase(), `${name}@day.test`])).rows[0].id, free = { plan: 'free', credits: true };
  const a = await mk('DayA'), b = await mk('DayB'), c = await mk('DayC');
  await plans.spend(a, free, { kind: 'concept' }); await plans.spend(b, free, { kind: 'concept' }); assert.equal(await plans.freeUsed(), 100);
  await assert.rejects(plans.spend(c, free, { kind: 'view' }), e => e.status === 429 && e.code === 'LAB_FREE_DAY' && /Try again tomorrow, or open a paid plan at https:\/\/hub\.test\/pricing/.test(e.message)); assert.equal((await plans.balance(c, free)).left, 250, 'nothing is taken');
  await plans.give(c, 60); await plans.spend(c, free, { kind: 'concept' }); let l = await plans.balance(c, free); assert.deepEqual([l.month, l.topup], [250, 10], 'bought credits are never held back'); await assert.rejects(plans.spend(c, free, { kind: 'view' }), /tomorrow/);
  await pool.query(`insert into lab_subscriptions(client_id, plan, status, stripe_subscription, period_start, period_end) values($1,'starter','active','sub_day',$2::timestamptz,$2::timestamptz + interval '30 days')`, [c, NOW]);
  const paidRoom = { plan: 'starter', credits: true, sub: { period_start: NOW, period_end: new Date(+NOW + 30 * DAY) } }; assert.ok((await plans.spend(c, paidRoom, { kind: 'view' })).left > 0, 'nor is a paid plan');
  NOW = new Date(+NOW + 25 * 36e5); assert.equal(await plans.freeUsed(), 0, 'the next day it starts again'); await plans.spend(a, free, { kind: 'view' });
});

test('asking Stripe whether the key may sell plans, without making anything', async () => {
  const seen = [], log = { warn: () => { throw new Error('a check is not a failure to log'); } }, deny = (path, s, m) => async (url, o) => { const u = new URL(url), p = u.pathname.replace('/v1', ''); seen.push([o.method, p, o.body || '']); if (p === path) { if (s === 0) throw new Error('no network'); return reply(s, { error: { message: m } }); } return o.method === 'GET' ? reply(200, { data: [] }) : reply(400, { error: { code: 'parameter_unknown', message: 'Received unknown parameter' } }); };
  const ask = f => createStripe({ env: { STRIPE_SECRET_KEY: 'rk_live_x' }, fetchImpl: f, log }).planPermissions();
  let r = await ask(deny('none')); assert.equal(r.mode, 'live'); assert.ok(r.rows.length === 6 && r.rows.every(x => x.ok === true)); assert.ok(seen.filter(x => x[0] === 'POST').every(x => x[2] === 'hub_permission_check=1'), 'every write carries a field Stripe turns down');
  r = await ask(deny('/subscriptions', 403, "The provided key does not have the required permissions. Having the 'rak_subscription_write' permission would allow this request to continue.")); assert.deepEqual(r.rows.filter(x => !x.ok).map(x => [x.name, x.ok, x.needs]), [['Subscriptions', false, 'rak_subscription_write']]);
  r = await ask(deny('/customers', 500, 'down')); assert.deepEqual(r.rows.filter(x => !x.ok).map(x => [x.name, x.ok, x.note]), [['Customers', null, '500']]); assert.equal((await ask(deny('/customers', 0))).rows.find(x => x.name === 'Customers').ok, null);
  assert.equal(await createStripe({ env: {}, log }).planPermissions(), null);
});

test('engineering a concept: 200 credits, a change 100, taken once, and given back when it fails or the hub restarts', { skip }, async () => {
  const { pool } = db, { default: Fastify } = await import('fastify'), { registerLabAssemblyRoutes } = await import('../src/lab-assembly-routes.js'), { readFileSync } = await import('node:fs');
  const answers = JSON.parse(readFileSync(new URL('../scripts/journeys/fixtures/assembly-compose.json', import.meta.url), 'utf8')), env = { LAB_PLANS: 'on', ANTHROPIC_API_KEY: 'x', ENGINEERING_COMPOSE_DAILY: '1' };
  const plans = createLabPlans({ pool, env, stripe: createStripe({ env: {}, fetchImpl, log: quiet }), log: quiet, hubUrl: 'https://hub.test' }), lab = createLabAccess({ pool, env, plans, log: quiet });
  const client = (await pool.query(`insert into clients(name, slug, contact_email) values('Gears','gears','g@plans.test') returning id`)).rows[0]; await pool.query(`insert into users(client_id, email, name, role, email_verified_at) values($1,'g@plans.test','G','client',now())`, [client.id]);
  const plan = (await pool.query(`insert into lab_plans(name, client_id) values('P',$1) returning id`, [client.id])).rows[0].id, c = (await pool.query(`insert into lab_concepts(plan_id, name, category, spec) values($1,'Bike front light','electronics','{}') returning id`, [plan])).rows[0].id;
  let say, hold = null, i = 0; const lines = [], log = { ...quiet, info: (o, m) => lines.push([m, o]) };
  const start = () => { const app = Fastify(); registerLabAssemblyRoutes(app, { pool, env, lab, log, authenticate: async req => { req.auth = { role: 'client', clientId: client.id, sub: 'x' }; }, adminOnly: (req, reply) => lab.gate(req, reply), composeImpl: async () => { if (hold) await hold; return say(i++); } }); return app; };
  let app = start(); const url = `/v1/lab/concepts/${c}/assembly`, left = async () => (await lab.status(client.id)).meter.left, post = body => app.inject({ method: 'POST', url: `${url}/compose`, payload: body });
  const done = async id => { for (let n = 0; n < 400; n++) { const j = (await app.inject(`${url}/compose/${id}`)).json(); if (j.status !== 'running') return j; await new Promise(r => setTimeout(r, 25)); } throw new Error('still running'); };
  assert.deepEqual((await app.inject(url)).json().credits, { engineer: 200, adjust: 100, view: 30, redraw: 30 }, 'the page is told what each costs');

  say = () => ({ product: false, why: 'A poem' }); let r = await post({}); assert.equal(r.statusCode, 202); assert.equal((await done(r.json().id)).status, 'failed'); assert.equal(await left(), 250, 'not a product: given back');
  say = () => { throw new Error('busy'); }; r = await post({}); assert.equal((await done(r.json().id)).status, 'failed'); assert.equal(await left(), 250, 'failed: given back');
  i = 0; say = n => answers[Math.min(n, answers.length - 1)]; let go; hold = new Promise(x => { go = x; });
  const two = await Promise.all([post({}), post({})]); assert.ok(two.every(x => [202, 409].includes(x.statusCode))); assert.equal(new Set(two.filter(x => x.statusCode === 202).map(x => x.json().id)).size, 1, 'pressed twice, one run: the second is refused, or handed the first'); assert.equal(await left(), 50); assert.equal((await post({})).json().already, true); assert.equal(await left(), 50, 'and charged once');
  go(); hold = null; const id = two.find(x => x.statusCode === 202).json().id; assert.equal((await done(id)).status, 'done'); assert.equal(await left(), 50); assert.ok(lines.some(([m, o]) => m === 'assembly composed' && 'cents' in o), 'what it cost is logged');
  r = await post({ change: 'a bigger lens' }); assert.equal(r.statusCode, 402); assert.match(r.json().error, /takes 100 credits and your room has 50/);

  // the hub restarts part way: what was taken comes back
  await plans.give(client.id, 200); hold = new Promise(() => {}); r = await post({}); assert.equal(r.statusCode, 202, 'past the number a day for our own work: the credits are its limit'); assert.equal(await left(), 50); await app.close(); assert.equal(await left(), 250);
});
