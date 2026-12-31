// The Design Lab's plans: Free, Starter, Designer and Studio, each with credits every month, a saving for paying yearly, and top-ups that never
// expire. A CAD costs nothing; an AI picture costs credits, and the button says how many. Switched on with LAB_PLANS=on; until then the Lab is
// sold as before (a fixed fee for a period, src/lab-access.js). A room that bought a period keeps it to its last day, on its old terms.
//   PLANS, TOPUPS, CREDITS   what is sold and what each kind of picture costs
//   creditsLeft              the sums: this month's credits, then the top-ups
//   createLabPlans           the room's plan and balance, spending, the Stripe checkouts (a subscription, or a top-up once), changing and
//                            cancelling, and keeping what is kept here in step with Stripe
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const plansOn = (env = process.env) => String(env.LAB_PLANS || '').toLowerCase() === 'on';

// yearCents is what a year costs, paid at once: 20% less than twelve months, to the whole dollar a month
export const PLANS = [
  { id: 'free', name: 'Free', monthCents: 0, yearCents: 0, credits: 250, packs: false },
  { id: 'starter', name: 'Starter', monthCents: 1900, yearCents: 18000, credits: 2000, packs: false },
  { id: 'designer', name: 'Designer', monthCents: 5900, yearCents: 56400, credits: 7000, packs: false },
  { id: 'studio', name: 'Studio', monthCents: 12900, yearCents: 123600, credits: 16000, packs: true } // tech packs come with it, as they did with the 90-day Lab
];
export const TOPUPS = [[600, 1000], [1700, 2500], [3800, 5000], [8000, 10000], [22000, 25000], [100000, 100000]].map(([credits, cents]) => ({ credits, cents }));
// what one of each costs. A picture costs us 13 to 21 cents to make and a concept is also written and checked by the assistant, so these
// keep every plan above its cost even at the cheapest credit we sell (docs/lab-plans.md has the sums; test/lab-plans.test.js holds them).
// engineer is a product worked out part by part from a concept or a drawing: up to five looks by the assistant, with pictures; adjust is a change
// to one, asked for in words, up to three. Their real cost is in the log line "assembly composed" (cents)
export const CREDITS = { concept: 50, graphic: 40, redraw: 30, studio: 30, sample: 30, view: 30, flat: 30, motif: 40, walk: 500, tryon: 100, last: 100, engineer: 200, adjust: 100 };
export const COST_CENTS = { concept: 28, graphic: 22, redraw: 18, studio: 15, sample: 15, view: 15, flat: 15, motif: 22, walk: 320, tryon: 60, last: 60, engineer: 110, adjust: 60 };
// What every Free room together may take of its month's credits in a day (LAB_DAILY_FREE_CREDITS; about $30 of pictures; a negative number: no
// limit). A crowd of new rooms cannot run up a bill overnight; paid plans and bought credits are never held back by it.
export const freeDay = (env = process.env) => { const raw = env.LAB_DAILY_FREE_CREDITS, v = raw == null || raw === '' ? NaN : Number(raw); return Number.isFinite(v) ? v : 5000; };
export const planOf = id => PLANS.find(p => p.id === id) || PLANS[0];
export const priceOf = (plan, every) => (every === 'year' ? plan.yearCents : plan.monthCents);

const addMonths = (d, n) => { const r = new Date(d), day = r.getUTCDate(); r.setUTCDate(1); r.setUTCMonth(r.getUTCMonth() + n); r.setUTCDate(Math.min(day, new Date(Date.UTC(r.getUTCFullYear(), r.getUTCMonth() + 1, 0)).getUTCDate())); return r; };
// the month this room's credits run over: the calendar month on Free; on a paid plan a month at a time from the day it was paid (a year has twelve)
export function creditMonth(sub, now = new Date()) {
  if (!sub?.period_start) return { from: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)), to: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)) };
  // a period that is over and not renewed yet brings no new credits: the month stays its last one until Stripe says it is paid
  const end = sub.period_end ? new Date(+new Date(sub.period_end) - 1) : null; if (end && now > end) now = end;
  const start = new Date(sub.period_start); let n = 0; while (n < 13 && addMonths(start, n + 1) <= now) n++;
  return { from: addMonths(start, n), to: addMonths(start, n + 1) };
}
// this month's credits are spent first, then the top-ups, which carry on until they are used
export function creditsLeft({ included = 0, usedMonth = 0, bought = 0, usedBought = 0 }) {
  const month = Math.max(0, included - usedMonth), topup = Math.max(0, bought - usedBought);
  return { month, topup, left: month + topup };
}
export const split = (cost, bal) => { const fromMonth = Math.min(cost, bal.month); return { fromMonth, fromTopup: cost - fromMonth }; };

export async function createLabPlansTables(q) {
  await q.query(`
    create table if not exists lab_subscriptions ( -- a room's paid Lab plan, as Stripe has it
      client_id uuid primary key references clients(id) on delete cascade,
      plan text not null, every text not null default 'month' check (every in ('month','year')),
      status text not null default 'active', stripe_customer text, stripe_subscription text unique,
      period_start timestamptz, period_end timestamptz, cancel_at_end boolean not null default false,
      next_plan text, pay_url text, checked_at timestamptz, created_at timestamptz not null default now(), updated_at timestamptz not null default now());
    create table if not exists lab_topups ( -- credits bought on their own: they never expire
      id uuid primary key default gen_random_uuid(), client_id uuid not null references clients(id) on delete cascade,
      credits int not null, amount_cents int not null, session_id text unique, note text, paid_at timestamptz not null default now());
    create index if not exists lab_topups_client on lab_topups(client_id);
    create table if not exists lab_plan_checkouts ( -- a Stripe checkout someone was sent to, until it is paid or runs out
      session_id text primary key, client_id uuid not null references clients(id) on delete cascade, kind text not null check (kind in ('plan','topup')),
      detail jsonb not null default '{}', created_at timestamptz not null default now(), done_at timestamptz);
    create index if not exists lab_plan_checkouts_open on lab_plan_checkouts(client_id) where done_at is null;
    alter table lab_ai_usage add column if not exists credits int not null default 0;
    alter table lab_ai_usage add column if not exists topup_credits int not null default 0;`);
}

export function createLabPlans({ pool, env = process.env, log = console, stripe = null, hubUrl = '', recordPayment = async () => ({}), onPaid = async () => {}, now = () => new Date() }) {
  const on = () => plansOn(env), payable = () => Boolean(stripe?.configured?.());
  const err = (message, status = 422, extra = {}) => Object.assign(new Error(message), { status, ...extra });
  const LIVE = ['active', 'trialing'];
  const subRow = async (clientId, q = pool) => (await q.query('select * from lab_subscriptions where client_id=$1', [clientId])).rows[0] || null;

  // what Stripe says about a subscription → what is kept here. A renewal paid since the last look is put on the ledger
  async function keep(clientId, s) {
    const item = s.items?.data?.[0] || {}, at = v => (Number(v) ? new Date(Number(v) * 1000) : null), start = at(item.current_period_start ?? s.current_period_start), end = at(item.current_period_end ?? s.current_period_end);
    const inv = s.latest_invoice && typeof s.latest_invoice === 'object' ? s.latest_invoice : null, live = LIVE.includes(s.status), was = await subRow(clientId);
    // a smaller plan chosen earlier starts when the period it was paid for is over
    const turned = was?.next_plan && start && was.period_start && start > new Date(was.period_start), plan = turned ? was.next_plan : was?.stripe_subscription === s.id && was.next_plan ? was.plan : planOf(s.metadata?.plan).id;
    const r = (await pool.query(`insert into lab_subscriptions(client_id, plan, every, status, stripe_customer, stripe_subscription, period_start, period_end, cancel_at_end, next_plan, pay_url, checked_at)
      values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) on conflict(client_id) do update set plan=excluded.plan, every=excluded.every, status=excluded.status, stripe_customer=excluded.stripe_customer, stripe_subscription=excluded.stripe_subscription,
        period_start=excluded.period_start, period_end=excluded.period_end, cancel_at_end=excluded.cancel_at_end, next_plan=excluded.next_plan, pay_url=excluded.pay_url, checked_at=excluded.checked_at, updated_at=now() returning *`,
      [clientId, plan, item.price?.recurring?.interval === 'year' ? 'year' : 'month', String(s.status), String(s.customer?.id || s.customer || ''), s.id, start, end, Boolean(s.cancel_at_period_end || s.cancel_at), turned ? null : was?.stripe_subscription === s.id ? was.next_plan : null, live ? null : inv?.hosted_invoice_url || null, now()])).rows[0];
    if (inv?.status === 'paid' && Number(inv.amount_paid) > 0) await recordPayment({ clientId, kind: 'design-lab', title: `Design Lab · ${planOf(plan).name}, ${r.every === 'year' ? 'a year' : 'a month'}`, amountCents: Number(inv.amount_paid), orderId: `stripe:${inv.id}`, paidAt: at(inv.status_transitions?.paid_at) || now() }).catch(e => log.warn?.({ err: e.message }, 'design lab plan payment not recorded'));
    return r;
  }
  async function refresh(clientId, sub = null) {
    const r = sub || await subRow(clientId); if (!r?.stripe_subscription || !payable()) return r;
    try { return await keep(clientId, await stripe.readSubscription(r.stripe_subscription)); }
    catch (e) { log.warn?.({ err: e.message, clientId }, 'design lab plan not read from Stripe'); await pool.query('update lab_subscriptions set checked_at=$2 where client_id=$1', [clientId, now()]).catch(() => {}); return r; }
  }
  // the room's paid plan, looked at again once its period is over (at most every ten minutes), so a renewal or an ended card shows by itself.
  // Stripe takes up to an hour to charge a renewal: the plan stays open for a day past its period, no longer.
  const DAY = 864e5;
  async function current(clientId, q = pool) {
    let s = await subRow(clientId, q); if (!s) return null;
    const over = s.period_end && new Date(s.period_end) < now();
    if (over && q === pool && (!s.checked_at || now() - new Date(s.checked_at) > 6e5)) s = await refresh(clientId, s);
    return { ...s, live: LIVE.includes(s.status) && (!s.period_end || +new Date(s.period_end) + DAY > +now()) };
  }

  // the Lab as this room has it on a plan: the shape src/lab-access.js works with. Free is for a room where someone's email is confirmed
  async function access(clientId, q = pool) {
    if (!on() || !UUID.test(String(clientId || ''))) return null;
    const s = await current(clientId, q), base = { id: null, client_id: clientId, status: 'active', source: 'plan', credits: true, fee_cents: 0, days: null, included_ai: 0, ai_price_cents: 0, unpaid_cap_cents: 0, starts_at: null, ends_at: null, paid_at: null, ended_at: null };
    if (s?.live) return { ...base, plan: s.plan, sub: s, starts_at: s.period_start, ends_at: s.cancel_at_end ? s.period_end : null };
    const ok = (await q.query(`select 1 from users u join clients c on c.id=u.client_id where u.client_id=$1 and c.archived_at is null and u.removed_at is null and u.email_verified_at is not null limit 1`, [clientId])).rowCount;
    return ok ? { ...base, plan: 'free', sub: s } : null;
  }
  async function balance(clientId, a, q = pool) {
    const plan = planOf(a.plan), m = creditMonth(plan.id === 'free' ? null : a.sub, now());
    const r = (await q.query(`select coalesce(sum(credits-topup_credits) filter (where created_at >= $2),0)::int as month, coalesce(sum(topup_credits),0)::int as topup, (select coalesce(sum(credits),0)::int from lab_topups where client_id=$1) as bought from lab_ai_usage where client_id=$1`, [clientId, m.from])).rows[0];
    return { plan, included: plan.credits, usedMonth: r.month, resetsAt: m.to, ...creditsLeft({ included: plan.credits, usedMonth: r.month, bought: r.bought, usedBought: r.topup }) };
  }
  // the meter every Lab screen already reads, in credits: nothing is owed on a plan, it simply runs out
  async function meter(clientId, a) {
    const b = await balance(clientId, a);
    return { credits: true, plan: b.plan.id, used: b.usedMonth, included: b.included, left: b.left, month: b.month, topup: b.topup, resetsAt: b.resetsAt, overUnits: 0, aiPriceCents: 0, overCents: 0, billedUnits: 0, unbilledUnits: 0, unbilledCents: 0, unpaidCents: 0, owedCents: 0, capCents: 0, blocked: b.left <= 0, free: false, invoices: [] };
  }
  // the month's credits the Free rooms have taken between them in the last day
  const freeUsed = async (q = pool) => Number((await q.query(`select coalesce(sum(u.credits-u.topup_credits),0)::int n from lab_ai_usage u where u.credits > 0 and u.created_at > $2::timestamptz - interval '24 hours' and not exists(select 1 from lab_subscriptions s where s.client_id=u.client_id and s.status = any($1))`, [LIVE, now()])).rows[0].n);
  // spend before an AI picture: one room at a time, so two pressed together cannot both use the last credits. → the usage row's id
  async function spend(clientId, a, { kind, count = 1, userId = null, conceptId = null }) {
    const cost = (CREDITS[kind] ?? CREDITS.studio) * count, c = await pool.connect();
    try {
      await c.query('begin'); await c.query(`select pg_advisory_xact_lock(hashtext('lab-credits'), hashtext($1))`, [clientId]);
      const b = await balance(clientId, a, c);
      if (b.left < cost) throw err(`This takes ${cost} credits and your room has ${b.left}. Add credits or change plan at ${hubUrl}/pricing. Your ${b.plan.name} credits start again on ${b.resetsAt.toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' })}.`, 402, { code: 'LAB_CREDITS', need: cost, left: b.left });
      // on Free, once the day's are gone only credits that were bought can be spent
      const day = b.plan.id === 'free' ? freeDay(env) : -1, held = day >= 0 && Math.min(cost, b.month) > 0 && (await freeUsed(c)) + Math.min(cost, b.month) > day;
      if (held && b.topup < cost) throw err(`Today's free pictures are all taken. Try again tomorrow, or open a paid plan at ${hubUrl}/pricing and make it now. CADs are still free.`, 429, { code: 'LAB_FREE_DAY' });
      const s = held ? { fromMonth: 0, fromTopup: cost } : split(cost, b), id = (await c.query(`insert into lab_ai_usage(client_id, access_id, user_id, kind, units, concept_id, credits, topup_credits) values($1,null,$2,$3,$4,$5,$6,$7) returning id`, [clientId, userId, kind, count, conceptId, cost, s.fromTopup])).rows[0].id;
      await c.query('commit'); return { id, cost, left: b.left - cost };
    } catch (e) { await c.query('rollback').catch(() => {}); throw e; } finally { c.release(); }
  }

  // ---- buying ----
  const back = `${hubUrl}/pricing?paid={CHECKOUT_SESSION_ID}`;
  const needStripe = () => { if (!on()) throw err('Plans are not on sale yet', 404); if (!payable()) throw err('Payments are not set up yet: message Future Basics and we will set your plan up for you', 503); };
  async function customerFor(client, s) { if (s?.stripe_customer) return s.stripe_customer; return (await stripe.ensureCustomer({ email: client.contact_email || '', name: client.name || '', metadata: { client_id: client.id } })).id; }
  const productFor = plan => stripe.ensureProduct({ id: `fb-design-lab-${plan.id}`, name: `Future Basics Design Lab · ${plan.name}` }); // one product a plan, so a changed plan reads right on every invoice
  const sent = (session, client, kind, detail) => pool.query('insert into lab_plan_checkouts(session_id, client_id, kind, detail) values($1,$2,$3,$4) on conflict do nothing', [session.id, client.id, kind, detail]);
  // choose a plan: from Free, Stripe's checkout; from a paid plan, a bigger one starts now (the difference is charged) and a smaller one when the paid period ends
  async function choose(client, { plan: id, every = 'month' }) {
    needStripe(); const plan = PLANS.find(p => p.id === id); every = every === 'year' ? 'year' : 'month'; if (!plan) throw err('Choose a plan');
    const s = await current(client.id);
    if (!s?.live) {
      if (plan.id === 'free') throw err('Your room is on Free already', 409);
      const meta = { kind: 'lab-plan', client_id: client.id, plan: plan.id }, session = await stripe.startSubscription({ customerId: await customerFor(client, s), product: await productFor(plan), amountCents: priceOf(plan, every), every, successUrl: back, cancelUrl: `${hubUrl}/pricing`, metadata: meta });
      await sent(session, client, 'plan', { plan: plan.id, every }); return { checkoutUrl: session.url };
    }
    if (plan.id === 'free') return cancel(client);
    if (plan.id === s.plan && every === s.every && !s.next_plan && !s.cancel_at_end) throw err(`Your room is on ${plan.name} already`, 409);
    if (s.every === 'year' && every === 'month') throw err('Your plan is paid for the year. Cancel it and it stays open to the end of the year; then pick a monthly plan.', 409);
    const bigger = priceOf(plan, every) > priceOf(planOf(s.plan), s.every) || (every === 'year' && s.every === 'month');
    const sub = await stripe.changeSubscription(s.stripe_subscription, { product: await productFor(plan), amountCents: priceOf(plan, every), every, now: bigger, metadata: { kind: 'lab-plan', client_id: client.id, plan: plan.id } });
    await pool.query('update lab_subscriptions set next_plan=$2, cancel_at_end=false where client_id=$1', [client.id, bigger ? null : plan.id === s.plan ? null : plan.id]);
    await keep(client.id, sub); if (bigger) await onPaid(client.id).catch(() => {});
    return { changed: true, startsAt: bigger ? null : s.period_end };
  }
  async function cancel(client, undo = false) {
    needStripe(); const s = await current(client.id); if (!s?.live) throw err('There is no paid plan to change', 409);
    await keep(client.id, await stripe.endSubscription(s.stripe_subscription, { atEnd: !undo })); return { changed: true, startsAt: undo ? null : s.period_end };
  }
  async function topup(client, { credits }) {
    needStripe(); const t = TOPUPS.find(x => x.credits === Number(credits)); if (!t) throw err('Choose one of the credit packs');
    const s = await subRow(client.id), session = await stripe.startCheckoutPayment({ customerId: await customerFor(client, s), name: `Future Basics Design Lab · ${t.credits.toLocaleString('en-US')} credits`, amountCents: t.cents, successUrl: back, cancelUrl: `${hubUrl}/pricing`, metadata: { kind: 'lab-topup', client_id: client.id, credits: t.credits } });
    await sent(session, client, 'topup', t); return { checkoutUrl: session.url };
  }
  // back from Stripe, or found later by the sweep: what was paid for is given once, to the room it was started for
  async function land(sessionId) {
    const w = (await pool.query('select * from lab_plan_checkouts where session_id=$1', [String(sessionId || '')])).rows[0]; if (!w) return null; if (w.done_at) return { paid: true, clientId: w.client_id };
    const s = await stripe.readCheckout(w.session_id);
    if (s.status === 'expired') { await pool.query('update lab_plan_checkouts set done_at=now() where session_id=$1', [w.session_id]); return { paid: false, clientId: w.client_id }; }
    if (s.status !== 'complete' || s.payment_status !== 'paid') return { paid: false, clientId: w.client_id };
    if (w.kind === 'plan') await keep(w.client_id, typeof s.subscription === 'object' && s.subscription ? s.subscription : await stripe.readSubscription(s.subscription));
    else {
      const r = await pool.query('insert into lab_topups(client_id, credits, amount_cents, session_id) values($1,$2,$3,$4) on conflict(session_id) do nothing returning id', [w.client_id, w.detail.credits, w.detail.cents, w.session_id]);
      if (r.rowCount) await recordPayment({ clientId: w.client_id, kind: 'design-lab-ai', title: `Design Lab · ${Number(w.detail.credits).toLocaleString('en-US')} credits`, amountCents: w.detail.cents, orderId: `stripe:${w.session_id}`, paidAt: now() }).catch(e => log.warn?.({ err: e.message }, 'design lab credits not recorded'));
    }
    await pool.query('update lab_plan_checkouts set done_at=now() where session_id=$1', [w.session_id]);
    if (w.kind === 'plan') await onPaid(w.client_id).catch(() => {});
    return { paid: true, clientId: w.client_id };
  }
  const landOpen = async clientId => { let paid = false; if (!payable()) return paid; for (const w of (await pool.query(`select session_id from lab_plan_checkouts where client_id=$1 and done_at is null and created_at > now() - interval '3 days' order by created_at desc limit 3`, [clientId])).rows) { try { paid = Boolean((await land(w.session_id))?.paid) || paid; } catch (e) { log.warn?.({ err: e.message }, 'design lab checkout not read'); } } return paid; };
  // every hour: checkouts nobody came back from, and plans whose period is over (so a renewal is on the ledger even if the room is quiet)
  async function sweep() {
    if (!on() || !payable()) return 0; let n = 0;
    for (const w of (await pool.query(`select session_id from lab_plan_checkouts where done_at is null and created_at between now() - interval '3 days' and now() - interval '5 minutes' limit 50`)).rows) { try { await land(w.session_id); n++; } catch {} }
    for (const s of (await pool.query(`select * from lab_subscriptions where stripe_subscription is not null and status not in ('canceled','incomplete_expired') and period_end < $1 and (checked_at is null or checked_at < $1::timestamptz - interval '50 minutes') limit 100`, [now()])).rows) { await refresh(s.client_id, s); n++; }
    return n;
  }
  // staff give credits (a goodwill top-up): on the room at once, no payment
  async function give(clientId, credits, note = '') { const n = Math.min(100000, Math.max(1, Math.round(Number(credits) || 0))); await pool.query('insert into lab_topups(client_id, credits, amount_cents, note) values($1,$2,0,$3)', [clientId, n, String(note).slice(0, 200)]); return n; }

  const offer = () => ({ on: on(), payable: payable(), plans: PLANS, topups: TOPUPS, credits: CREDITS });
  async function status(clientId, a) {
    const s = a?.sub || null, m = await meter(clientId, a);
    return { ...offer(), current: { plan: a.plan, name: planOf(a.plan).name, every: s?.live ? s.every : null, renewsAt: s?.live && !s.cancel_at_end ? s.period_end : null, endsAt: s?.live && s.cancel_at_end ? s.period_end : null, nextPlan: s?.live ? s.next_plan : null, payUrl: s && !s.live ? s.pay_url : null, unpaid: Boolean(s && !s.live && ['past_due', 'unpaid', 'incomplete'].includes(s.status)) }, meter: m };
  }
  return { on, payable, offer, access, balance, meter, spend, choose, cancel, topup, land, landOpen, sweep, give, freeUsed, status, refresh, keep, packs: a => Boolean(planOf(a?.plan).packs) };
}
