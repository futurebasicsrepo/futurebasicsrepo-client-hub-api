// Automatic payments on a signed contract: the client puts a card or bank account on file once, and each payment in the schedule is taken on its due date.
// The rules (what is due, retries, notices) are plain functions at the top; the runner below ties them to the database, QuickBooks and email.
// The processor (qb-payments.js) is passed in, so another one can replace it without touching any rule here.
//
//   * Money moves only on what the client authorized when signing: each payment of the schedule, on the date it falls due, for no other amount.
//   * One try, then one retry three days later. After that the invoice stays open and the client is sent the pay link; staff are told.
//   * Taking a payment and putting it in the books are separate steps: a payment that was taken is never lost if QuickBooks is busy, it is booked on the next run.
//   * Every attempt has its own fixed Request-Id, so running twice never charges twice, and nothing is charged while the invoice is already paid.
import { randomUUID } from 'node:crypto';
import { schedule, dollars, longDate, todayISO, addDays, signToken, isProduct, dueWords, netDaysOf } from './contracts.js';
import { ensureCustomer } from './quickbooks.js';
import { askedCents } from './money.js';

export const MAX_ATTEMPTS = 2, RETRY_DAYS = 3, NOTICE_DAYS = 3, REMIND_DAYS = 3, REMIND_MAX = 3, LOCK = 7732;

export const authorizationText = (kind, providerName = 'Future Basics') => `I authorize ${providerName} to ${kind === 'bank' ? 'debit this bank account (ACH)' : 'charge this card'} for each payment in the payment schedule of this agreement, on the date it falls due, and for no other amount. ${providerName} emails a receipt for every payment and an advance notice a few days before each one. I can ask to stop automatic payments by giving three business days' notice.`;

// The state of every payment in a schedule, and what to do about it today.
// sched: [{ seq, amountCents, falls }]  charges: contract_charges rows  → [{ seq, state, action?, attempt?, notice?, last? }]
//   state: paid | pending | failed | retry | scheduled | due | waiting     action: charge | poll
export function planDue({ sched, charges = [], today, paused = false, hasMethod = false }) {
  return sched.map(s => {
    const mine = charges.filter(c => c.seq === s.seq).sort((a, b) => a.attempt - b.attempt), last = mine.at(-1) || null, out = { seq: s.seq, last };
    if (mine.some(c => c.status === 'succeeded')) return { ...out, state: 'paid' };
    const can = hasMethod && !paused;
    if (last?.status === 'pending') return { ...out, state: 'pending', action: 'poll' };
    if (last?.status === 'failed') {
      if (last.attempt >= MAX_ATTEMPTS) return { ...out, state: 'failed' };
      const due = last.next_retry_on ? String(last.next_retry_on).slice(0, 10) : null;
      return due && due <= today && can ? { ...out, state: 'retry', action: 'charge', attempt: last.attempt + 1 } : { ...out, state: 'retry' };
    }
    if (!s.falls) return { ...out, state: 'waiting' };
    if (s.falls > today) return { ...out, state: 'scheduled', notice: can && addDays(s.falls, -NOTICE_DAYS) <= today };
    return can ? { ...out, state: 'due', action: 'charge', attempt: 1 } : { ...out, state: 'due' };
  });
}

export function createAutopay(d) {
  const { pool, proc, stripe = null, getSetting = async () => null, money, draftInvoices = null, reload = null, sendHubEmail = async () => false, hubEmailShell = (t, b) => b, hubButton = () => '', emailEscape = s => String(s), notifyStaff = async () => false,
    secret = 'dev', publicUrl = 'https://hub.thefuturebasics.com', workUrl = 'https://work.thefuturebasics.com', log = console, env = process.env } = d;
  const first = n => String(n || '').trim().split(/\s+/)[0] || 'there', iso = x => (x instanceof Date ? x.toISOString().slice(0, 10) : x ? String(x).slice(0, 10) : null);
  const ev = (id, kind, { actor = 'autopay', detail = '', meta = {} } = {}) => pool.query('insert into contract_events(contract_id,kind,actor,detail,meta) values($1,$2,$3,$4,$5::jsonb)', [id, kind, actor, String(detail).slice(0, 500), JSON.stringify(meta)]).catch(() => {});
  const linkOf = r => `${publicUrl}/sign/${signToken(secret, r.id, r.token_version)}`;
  const email = (r, subject, title, body, attachments) => sendHubEmail({ to: r.content.client.signerEmail, subject, html: hubEmailShell(title, `<p>Hi ${emailEscape(first(r.content.client.signerName))},</p>${body}`), ...(attachments ? { attachments } : {}) }).catch(() => false);
  const signedOn = r => iso(r.client_signature?.at || r.executed_at) || todayISO();
  // On a product contract, what falls due on an event (the final sample approved, production ready to ship) waits for staff to record it: the estimated
  // date in the timeline is only an estimate, and the card is never charged before the goods are ready. Other contracts fall due on the estimate as before.
  const sched = r => schedule(r.content.plan, { signedOn: signedOn(r), deliveryOn: iso(r.delivered_on) || (isProduct(r.content.kind) ? null : r.content.timeline?.completionOn) || null }).map((p, i) => ({ ...p, seq: i + 1 }));
  const activeMethod = async id => (await pool.query(`select * from contract_payment_methods where contract_id=$1 and status='active'`, [id])).rows[0] || null;

  // Which processor takes new details: QuickBooks Payments (the default) or Stripe. Set in Contracts, Settings (or AUTOPAY_PROCESSOR=stripe on the service). Details already on file stay with the processor that holds them.
  const chosen = async () => { const set = await getSetting('autopayProcessor').catch(() => null), name = set?.processor || env.AUTOPAY_PROCESSOR; return name === 'stripe' ? 'stripe' : 'quickbooks'; }, procOf = name => (name === 'stripe' ? stripe : proc);
  // Ready to take payments? Through QuickBooks Payments the connection has to have been made with the payments permission. Through Stripe the keys have to be set;
  // QuickBooks is still the books, so a payment taken while it is down is booked on a later run (and an invoice is put there before anything is charged).
  async function readiness(name = null) {
    name = name || await chosen();
    const ctx = await money.qbContext().catch(() => null);
    if (name === 'stripe') {
      if (!stripe?.configured()) return { ready: false, ctx, why: 'Stripe is not set up: add STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET to the service (AUTOPAY_PROCESSOR=stripe).' };
      return { ready: true, ctx, why: '' };
    }
    if (!ctx) return { ready: false, ctx: null, why: 'QuickBooks is not connected yet (Money, Settings).' };
    if (!ctx.cfg.payments) return { ready: false, ctx, why: 'Payments are not switched on: set QUICKBOOKS_PAYMENTS=on on the service, then connect QuickBooks again.' };
    if (!String(ctx.row?.scope || '').includes('payment')) return { ready: false, ctx, why: 'QuickBooks was connected before payments were switched on: connect it again in Money, Settings.' };
    return { ready: true, ctx, why: '' };
  }

  // ---- the client's card or bank account ----
  // `token` is the one-time token the browser got from Intuit; the number itself never reached us.
  async function saveMethod(r, { kind, token, ip = '', ua = '' }) {
    const plan = r.content.plan, sig = r.client_signature;
    if (!plan.autopay || !sig?.autopay) return { error: 'This agreement does not have automatic payments', status: 409 };
    if (!['signed_by_client', 'executed'].includes(r.status)) return { error: 'Sign the agreement first', status: 409 };
    const want = (plan.method === 'either' ? sig.method : plan.method) === 'card' ? 'card' : 'bank';
    if (kind !== want) return { error: want === 'bank' ? 'This agreement is paid by bank account (ACH)' : 'This agreement is paid by card', status: 422 };
    if (await chosen() === 'stripe') return { error: 'Payment details are added on the secure payment page', status: 409 };
    const k = kind === 'card' ? 'card' : 'bank', rd = await readiness('quickbooks');
    if (!rd.ready) return { error: 'Payment details cannot be taken just yet. We have been told and will email you the moment they can.', status: 503, notReady: rd.why };
    const c = r.content.client;
    let cust; try { cust = await ensureCustomer(rd.ctx, { company: c.company, contact_name: c.signerName, contact_email: c.signerEmail, address: c.address }); } catch (e) { await money.qbFailed(e); return { error: 'Could not reach the payment service. Try again in a minute.', status: 502 }; }
    let inst; try { inst = await proc.saveInstrument(rd.ctx, { customerId: cust.id, kind: k, token, requestId: `fb-pm-${r.id}-${randomUUID()}` }); }
    catch (e) {
      log.warn?.({ payments: true, err: String(e.message).slice(0, 200), code: e.code, intuit_tid: e.tid }, 'saving payment details failed');
      // what Intuit said goes on the contract's trail and to staff (never the client's details: Intuit's message does not contain them), so the cause can be seen without digging in logs
      await ev(r.id, 'payment_method_failed', { actor: sig.name, detail: `${String(e.message).replace(/^QuickBooks Payments: /, '').slice(0, 300)}${e.code ? ` [${e.code}]` : ''}${e.tid ? ` (intuit_tid ${e.tid})` : ''}`, meta: { kind: k, status: e.status || null } });
      await notifyStaff(`Saving payment details failed for ${r.number} (${c.company})`, `<p>${emailEscape(String(e.message).slice(0, 400))}${e.code ? ` <code>${emailEscape(e.code)}</code>` : ''}${e.tid ? ` (intuit_tid ${emailEscape(e.tid)})` : ''}</p>${hubButton(`${workUrl}/contracts?open=${r.id}`, 'Open the contract')}`);
      const said = String(e.detail || '').replace(/\s+/g, ' ').trim().slice(0, 160); // Intuit's own words (never the client's numbers) help the client fix a typo and us find the cause
      return { error: e.status === 400 || e.status === 422 ? `Those payment details were not accepted${said ? ` (${said.replace(/\.$/, '')})` : ''}. Check them and try again.` : 'Could not save the payment details. Try again in a minute.', status: e.status === 400 || e.status === 422 ? 422 : 502 }; }
    return store(r, { processor: 'quickbooks', k, customerId: cust.id, inst, by: sig.name, at: new Date().toISOString(), ip, ua, rd });
  }
  // Keep a saved card or bank account against the contract (replacing any earlier one) and tell everyone. Shared by every processor.
  async function store(r, { processor, k, customerId, inst, by, at, ip = '', ua = '', rd = null }) {
    const c = r.content.client, authorization = { by, at, ip, ua: String(ua).slice(0, 300), contractHash: r.doc_hash, text: authorizationText(k, r.content.provider?.name || 'Future Basics') };
    const db = await pool.connect(); let old = null, same = false;
    try {
      await db.query('begin'); await db.query('select pg_advisory_xact_lock(hashtext($1))', [String(r.id)]);
      const cur = (await db.query(`select * from contract_payment_methods where contract_id=$1 and status='active'`, [r.id])).rows[0];
      if (cur && cur.processor === processor && cur.instrument_id === inst.id) same = true;
      else {
        old = (await db.query(`update contract_payment_methods set status='removed', removed_at=now() where contract_id=$1 and status='active' returning *`, [r.id])).rows[0] || null;
        await db.query(`insert into contract_payment_methods(contract_id,processor,kind,customer_id,instrument_id,label,last4,exp,consent) values($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb)`, [r.id, processor, k, customerId, inst.id, inst.label, inst.last4, inst.exp, JSON.stringify(authorization)]);
      }
      await db.query('commit');
    } catch (e) { await db.query('rollback').catch(() => {}); throw e; } finally { db.release(); }
    const method = { kind: k, label: inst.label, last4: inst.last4, exp: inst.exp };
    if (same) return { ok: true, method, already: true };
    if (old && !(old.processor === processor && old.instrument_id === inst.id)) procOf(old.processor)?.removeInstrument(rd?.ctx || null, { customerId: old.customer_id, kind: old.kind === 'card' ? 'card' : 'bank', id: old.instrument_id }).catch(() => {});
    await ev(r.id, 'payment_method_saved', { actor: by, detail: inst.label, meta: { kind: k, replaced: Boolean(old), processor } });
    await email(r, `Payment details saved for ${r.content.title}`, 'Payment details saved', `<p>We have saved your <b>${emailEscape(inst.label)}</b> for the automatic payments in <b>${emailEscape(r.content.title)}</b> (${emailEscape(r.number)}). We charge each payment on its due date and email a receipt each time, with a few days' notice before.</p><p>You can change the ${k === 'card' ? 'card' : 'bank account'} any time from your agreement link:</p>${hubButton(linkOf(r), 'Open your agreement')}`);
    await notifyStaff(`Payment details received for ${r.number} (${c.company})`, `<p>${emailEscape(by)} saved a ${emailEscape(inst.label)} for <b>${emailEscape(r.content.title)}</b>.</p>${hubButton(`${workUrl}/contracts?open=${r.id}`, 'Open the contract')}`);
    return { ok: true, method };
  }

  // ---- Stripe: the client adds the card (Apple Pay and Google Pay come with it) or bank account in Stripe's form on our page, or on Stripe's own page ----
  const wantKind = r => ((r.content.plan.method === 'either' ? r.client_signature?.method : r.content.plan.method) === 'card' ? 'card' : 'bank');
  // embedded: the Payment Element on our signing page (a SetupIntent its page confirms) instead of Stripe's hosted page (a Checkout session).
  async function startStripeSetup(r, { returnUrl = '', kind = null, ip = '', embedded = false, domain = '' }) {
    const plan = r.content.plan, sig = r.client_signature, rd = await readiness('stripe');
    if (!plan.autopay || !sig?.autopay) return { error: 'This agreement does not have automatic payments', status: 409 };
    if (!['signed_by_client', 'executed'].includes(r.status)) return { error: 'Sign the agreement first', status: 409 };
    const want = wantKind(r); if (kind && kind !== want) return { error: want === 'bank' ? 'This agreement is paid by bank account (ACH)' : 'This agreement is paid by card', status: 422 };
    if (!rd.ready) return { error: 'Payment details cannot be taken just yet. We have been told and will email you the moment they can.', status: 503, notReady: rd.why };
    const c = r.content.client; let sess;
    const metadata = { contract: r.id, kind: want, consent_by: String(sig.name || '').slice(0, 120), consent_at: new Date().toISOString(), consent_ip: String(ip).slice(0, 64), consent_hash: String(r.doc_hash || '').slice(0, 64) };
    try {
      const prior = (await pool.query(`select customer_id from contract_payment_methods where contract_id=$1 and processor='stripe' order by created_at desc limit 1`, [r.id])).rows[0];
      const cust = await stripe.ensureCustomer({ id: prior?.customer_id || '', email: c.signerEmail, name: c.signerName || c.company, metadata: { contract: r.number, company: String(c.company || '').slice(0, 200) } });
      if (embedded) {
        if (want === 'card' && domain) await stripe.registerDomain(domain); // so Apple Pay shows on our own page
        sess = await stripe.startIntent({ customerId: cust.id, kind: want, metadata });
      } else {
        const sep = returnUrl.includes('?') ? '&' : '?';
        sess = await stripe.startSetup({ customerId: cust.id, kind: want, successUrl: `${returnUrl}${sep}pay=done&session_id={CHECKOUT_SESSION_ID}`, cancelUrl: `${returnUrl}${sep}pay=cancel`, metadata });
      }
    } catch (e) {
      log.warn?.({ payments: true, err: String(e.message).slice(0, 200), code: e.code }, 'starting the Stripe page failed');
      await ev(r.id, 'payment_method_failed', { actor: sig.name, detail: String(e.message).replace(/^Stripe: /, '').slice(0, 300), meta: { processor: 'stripe', step: 'start' } });
      await notifyStaff(`Could not open the payment page for ${r.number} (${c.company})`, `<p>${emailEscape(String(e.message).slice(0, 400))}</p>${hubButton(`${workUrl}/contracts?open=${r.id}`, 'Open the contract')}`);
      return { error: embedded ? 'Could not open the payment form. Try again in a minute.' : 'Could not open the payment page. Try again in a minute.', status: 502 };
    }
    await ev(r.id, 'payment_setup_started', { actor: sig.name, detail: want, meta: { processor: 'stripe', embedded } });
    return embedded ? { ok: true, clientSecret: sess.clientSecret, publishableKey: stripe.publishableKey(), kind: want } : { ok: true, url: sess.url };
  }
  // The client came back from Stripe's page (or Stripe told us): keep what they saved. `read` is { complete, verifying, customerId, metadata, instrument } from Stripe.
  async function finishStripeSetup(r, read, { ip = '', ua = '', by = '' } = {}) {
    const sig = r.client_signature; if (!sig?.autopay) return { error: 'This agreement does not have automatic payments', status: 409 };
    if (read.metadata?.contract !== r.id) return { error: 'This payment page belongs to a different agreement', status: 403 };
    if (read.verifying) return { pending: true, message: 'Your bank is confirming the account (it can take a day or two). We will email you as soon as it is ready.', status: 202 };
    if (!read.complete || !read.instrument) return { error: 'The payment details were not finished on the payment page. Try again.', status: 409 };
    const k = read.instrument.kind, want = wantKind(r); if (k !== want) return { error: want === 'bank' ? 'This agreement is paid by bank account (ACH)' : 'This agreement is paid by card', status: 422 };
    const out = await store(r, { processor: 'stripe', k, customerId: read.customerId, inst: read.instrument, by: by || read.metadata.consent_by || sig.name, at: read.metadata.consent_at || new Date().toISOString(), ip: ip || read.metadata.consent_ip || '', ua, rd: await readiness('stripe') });
    return out;
  }
  // The embedded form finished (or Stripe sent the client back after their bank or card asked them to confirm): keep what the SetupIntent saved.
  async function completeStripeIntent(r, intentId, meta = {}) {
    let read; try { read = await stripe.readIntent(intentId); } catch (e) { log.warn?.({ payments: true, err: String(e.message).slice(0, 200) }, 'reading the Stripe setup failed'); return { error: 'Could not confirm the payment details just yet. Refresh this page in a minute.', status: 502 }; }
    return finishStripeSetup(r, read, meta);
  }
  async function completeStripePage(r, sessionId, meta = {}) {
    let read; try { read = await stripe.readSetup(sessionId); } catch (e) { log.warn?.({ payments: true, err: String(e.message).slice(0, 200) }, 'reading the Stripe page failed'); return { error: 'Could not confirm the payment details just yet. Refresh this page in a minute.', status: 502 }; }
    return finishStripeSetup(r, read, meta);
  }
  // Stripe's webhook: details saved (also when the client never made it back to our page), a bank account confirmed, a debit settled or refused.
  async function stripeEvent(evt) {
    const o = evt?.data?.object || {}, type = evt?.type;
    if (type === 'checkout.session.completed' && o.mode === 'setup' && o.metadata?.contract) {
      const r = await reload(o.metadata.contract); if (!r) return { ignored: 'unknown contract' };
      const out = await finishStripeSetup(r, await stripe.readSetup(o.id)); if (out.ok && r.status === 'executed') await runFor(r.id).catch(() => {}); return out;
    }
    if (type === 'setup_intent.succeeded' && o.metadata?.contract) {
      const r = await reload(o.metadata.contract); if (!r) return { ignored: 'unknown contract' };
      const out = await finishStripeSetup(r, await stripe.readIntent(o.id)); if (out.ok && r.status === 'executed') await runFor(r.id).catch(() => {}); return out;
    }
    if (['payment_intent.succeeded', 'payment_intent.payment_failed', 'payment_intent.processing'].includes(type) && o.id) {
      const row = (await pool.query(`select contract_id from contract_charges where charge_id=$1`, [o.id])).rows[0]; if (!row) return { ignored: 'not ours' };
      await runFor(row.contract_id).catch(() => {}); return { ok: true };
    }
    return { ignored: type };
  }

  // ---- taking a payment ----
  async function book(r, row, inv, m, today = todayISO()) {
    // the money has been taken: put it in QuickBooks and the ledger. If QuickBooks is down this is tried again on the next run.
    try {
      const ctx = m.processor === 'quickbooks' ? (await readiness('quickbooks')).ctx : await money.qbContext().catch(() => null); if (!ctx) throw new Error('QuickBooks is not connected');
      let customerId = m.customer_id; // QuickBooks keeps its own customer: for a payment taken elsewhere it is found (or made) by the client's details
      if (m.processor !== 'quickbooks') { const c = r.content.client; customerId = (await ensureCustomer(ctx, { company: c.company, contact_name: c.signerName, contact_email: c.signerEmail, address: c.address })).id; }
      const b = await money.bookAutopay(ctx, inv, { customerId, amountCents: Number(row.amount_cents), method: m.kind === 'card' ? 'card' : 'ach', reference: row.charge_id || '', paidOn: today, note: `Automatic payment ${row.seq} of agreement ${r.number}${m.processor === 'stripe' ? ' (Stripe)' : ''}` });
      await pool.query(`update contract_charges set booked_at=now(), qb_payment_id=$2, book_error='' where id=$1`, [row.id, b.qbPaymentId]);
      return true;
    } catch (e) { await pool.query(`update contract_charges set book_error=$2 where id=$1`, [row.id, String(e.message).slice(0, 240)]); log.warn?.({ payments: true, err: String(e.message).slice(0, 200) }, 'a payment was taken but could not be put in QuickBooks yet'); return false; }
  }
  const invoiceFor = async (contractId, seq) => { const id = (await pool.query('select id from money_invoices where contract_id=$1 and contract_seq=$2', [contractId, seq])).rows[0]?.id; return id ? money.invoiceOne(id) : null; };

  async function succeed(r, row, chargeId, today = todayISO()) {
    const u = await pool.query(`update contract_charges set status='succeeded', charge_id=$2, settled_at=now(), error='' where id=$1 and status<>'succeeded' returning *`, [row.id, chargeId]);
    if (!u.rowCount) return; const fresh = u.rows[0], m = (await pool.query('select * from contract_payment_methods where id=$1', [fresh.method_id])).rows[0], inv = await invoiceFor(r.id, fresh.seq);
    await ev(r.id, 'autopay_paid', { detail: `${dollars(fresh.amount_cents, fresh.currency)} taken for payment ${fresh.seq}`, meta: { seq: fresh.seq, kind: fresh.kind, attempt: fresh.attempt } });
    if (inv && m) await book(r, fresh, inv, m, today);
    if (m && procOf(m.processor)?.fees) procOf(m.processor).fees(chargeId).then(f => f && pool.query('update contract_charges set fee_cents=$2, net_cents=$3 where id=$1', [fresh.id, f.feeCents, f.netCents])).catch(() => {});
    if (!fresh.receipt_sent_at) {
      const left = sched(r).length - (await pool.query(`select count(distinct seq)::int n from contract_charges where contract_id=$1 and status='succeeded'`, [r.id])).rows[0].n;
      // the branded receipt PDF (receipt-pdf.js) goes with it: made from the payment's invoice, with this payment on it even if QuickBooks has not booked it yet
      const rc = inv && money.receiptFor ? await money.receiptFor(inv.id, { extra: { paidOn: today, method: (m?.kind || fresh.kind) === 'card' ? 'card' : 'ach', reference: chargeId || '', amountCents: Number(fresh.amount_cents) }, relabel: chargeId && m?.label ? { [chargeId]: m.label } : {} }).catch(e => { log.warn?.({ payments: true, err: String(e.message).slice(0, 200) }, 'the receipt PDF could not be made'); return null; }) : null;
      const sent = await email(r, `Receipt: ${dollars(fresh.amount_cents, fresh.currency)} for ${r.content.title}`, 'Payment received', `<p>We received <b>${emailEscape(dollars(fresh.amount_cents, fresh.currency))}</b> for <b>${emailEscape(r.content.title)}</b> (${emailEscape(r.number)}), paid by ${emailEscape(m?.label || 'your payment method')}.</p><p>${left > 0 ? `${left} payment${left === 1 ? '' : 's'} left in the schedule.` : 'That was the last payment in the schedule. Thank you.'}</p>${rc ? `<p>Your receipt, ${emailEscape(rc.number)}, is attached as a PDF for your records.</p>` : ''}`, rc ? [{ filename: rc.email.filename, content: rc.pdf }] : undefined);
      await pool.query('update contract_charges set receipt_sent_at=now() where id=$1', [fresh.id]);
      // staff are told as well, once, with the client's receipt: which payment it was, and when the next one is taken (so nobody asks for it again)
      const s = sched(r), next = s.find(p => p.seq > fresh.seq), of = `payment ${fresh.seq} of ${s.length}`, amount = dollars(fresh.amount_cents, fresh.currency);
      await notifyStaff(`${amount} paid by ${r.content.client.company} (${r.number})`, `<p><b>${emailEscape(amount)}</b> was taken automatically from the ${emailEscape(m?.label || 'details on file')} for <b>${emailEscape(r.content.title)}</b>: ${emailEscape(of)}${inv ? `, invoice ${emailEscape(inv.number)}` : ''}. ${sent ? 'The client has their receipt.' : 'The receipt could not be emailed to the client.'}</p><p>${next ? `Next: ${emailEscape(dollars(next.amountCents, r.currency))}${next.falls ? ` on ${emailEscape(longDate(next.falls))}` : ', when it falls due'}. It is taken automatically, so there is nothing to send.` : 'That was the last payment in the schedule.'}</p>${hubButton(`${workUrl}/contracts?open=${r.id}`, 'Open the contract')}`);
      if (rc && sent && money.receiptSent) await money.receiptSent(inv.id, String(r.content.client.signerEmail || '').toLowerCase()).catch(() => {});
    }
  }
  async function fail(r, row, reason, today = todayISO()) {
    const final = row.attempt >= MAX_ATTEMPTS, retryOn = final ? null : addDays(today, RETRY_DAYS);
    const u = await pool.query(`update contract_charges set status='failed', error=$2, settled_at=now(), next_retry_on=$3 where id=$1 and status<>'failed' returning *`, [row.id, String(reason).slice(0, 240), retryOn]); if (!u.rowCount) return;
    const m = (await pool.query('select label from contract_payment_methods where id=$1', [row.method_id])).rows[0], inv = await invoiceFor(r.id, row.seq), amount = dollars(row.amount_cents, row.currency);
    await ev(r.id, 'autopay_failed', { detail: `${amount} for payment ${row.seq}: ${reason}`, meta: { seq: row.seq, attempt: row.attempt, final } });
    const payLine = inv?.pay_url ? hubButton(inv.pay_url, 'Pay this invoice now') : '';
    if (final) {
      await email(r, `We could not take ${amount} for ${r.content.title}`, 'Payment did not go through', `<p>We tried twice to take <b>${emailEscape(amount)}</b> from your ${emailEscape(m?.label || 'payment method')} and it did not go through (${emailEscape(reason)}). Nothing more will be charged automatically for this payment.</p><p>Please pay it another way${inv?.pay_url ? ' using the button below' : ', or reply to this email and we will help'}, or update your payment method from your agreement link.</p>${payLine}${hubButton(linkOf(r), 'Update payment method')}`);
      await notifyStaff(`Autopay failed twice: ${amount} for ${r.number} (${r.content.client.company})`, `<p>${emailEscape(reason)}</p><p>The invoice ${emailEscape(inv?.number || '')} stays open. Follow up with the client, or press Charge now on the contract once they have updated their details.</p>${hubButton(`${workUrl}/contracts?open=${r.id}`, 'Open the contract')}`);
    } else {
      await email(r, `Payment of ${amount} did not go through`, 'Payment did not go through', `<p>We tried to take <b>${emailEscape(amount)}</b> from your ${emailEscape(m?.label || 'payment method')} for <b>${emailEscape(r.content.title)}</b> and it did not go through (${emailEscape(reason)}).</p><p>We will try once more on <b>${emailEscape(longDate(retryOn))}</b>. To avoid that, you can update your payment method now:</p>${hubButton(linkOf(r), 'Update payment method')}${payLine}`);
      await notifyStaff(`Autopay declined: ${amount} for ${r.number} (${r.content.client.company})`, `<p>${emailEscape(reason)}. It is tried again on ${emailEscape(longDate(retryOn))}.</p>${hubButton(`${workUrl}/contracts?open=${r.id}`, 'Open the contract')}`);
    }
  }
  // Ask the processor for this attempt (the same request id every time, so asking again cannot take it twice) and settle what it answers.
  async function ask(r, row, m, rd, today = todayISO()) {
    const px = procOf(m.processor), plain = e => String(e.message).replace(/^(QuickBooks Payments|Stripe): /, '');
    try {
      const res = await px.charge(rd.ctx, { kind: row.kind, instrumentId: m.instrument_id, customerId: m.customer_id, amountCents: Number(row.amount_cents), currency: row.currency, requestId: row.request_id, description: `${r.number} payment ${row.seq}`, metadata: { contract: r.number, contract_id: r.id, seq: String(row.seq) } });
      if (res.status === 'succeeded') await succeed(r, row, res.id, today);
      else if (res.status === 'pending') await pool.query(`update contract_charges set charge_id=$2 where id=$1`, [row.id, res.id]);
      else await fail(r, row, res.reason || 'Declined', today);
      return res.status;
    } catch (e) {
      // a refusal from the processor is final for this attempt; anything else (no answer, too many requests) leaves it pending to be asked again with the same id
      if (e.status && e.status >= 400 && e.status < 500 && e.status !== 429 && !e.refused) { await fail(r, row, plain(e), today); return 'declined'; }
      if (e.refused && m.processor === 'quickbooks') await money.qbFailed(e);
      if (e.refused && m.processor === 'stripe') await notifyStaff('Stripe refused our key', `<p>${emailEscape(plain(e))}</p><p>Check STRIPE_SECRET_KEY on the service.</p>`);
      await pool.query(`update contract_charges set error=$2 where id=$1`, [row.id, String(e.message).slice(0, 240)]); return 'unknown';
    }
  }
  async function attempt(r, seq, attemptNo, trigger, today = todayISO()) {
    const m = await activeMethod(r.id); if (!m) return { skipped: 'no payment method on file' };
    const rd = await readiness(m.processor); if (!rd.ready) return { skipped: rd.why };
    let inv = await invoiceFor(r.id, seq); if (!inv) return { skipped: 'the invoice for this payment has not been drafted' };
    if (['paid', 'void'].includes(inv.status)) return { skipped: `the invoice is ${inv.status}` };
    // what the invoice asks for itself (its total less the other payments it takes off, src/money.js askedCents), and never more than the schedule says
    const owed = askedCents(inv) - Number(inv.paid_cents || 0), want = sched(r)[seq - 1]?.amountCents || owed, amount = Math.min(owed, want);
    if (amount <= 0) return { skipped: 'nothing is owed on the invoice' };
    if (!inv.qb_id) { if (!rd.ctx) return { skipped: 'QuickBooks is not connected, so the invoice cannot be put there before the payment is taken' }; try { await money.pushAndSave(rd.ctx, inv); inv = await invoiceFor(r.id, seq); } catch (e) { await money.qbFailed(e); return { skipped: `the invoice could not be put in QuickBooks: ${e.message}` }; } }
    const ins = await pool.query(`insert into contract_charges(contract_id,seq,attempt,invoice_id,method_id,kind,amount_cents,currency,request_id,due_on,triggered_by) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) on conflict do nothing returning *`,
      [r.id, seq, attemptNo, inv.id, m.id, m.kind, amount, r.currency || 'USD', `fb-ch-${r.id}-${seq}-${attemptNo}`, iso(sched(r)[seq - 1]?.falls), trigger]);
    if (!ins.rowCount) return { skipped: 'already tried' };
    return { tried: await ask(r, ins.rows[0], m, rd, today) };
  }
  async function poll(r, row, today = todayISO()) {
    const m = (await pool.query('select * from contract_payment_methods where id=$1', [row.method_id])).rows[0], rd = m ? await readiness(m.processor) : null; if (!m || !rd.ready) return;
    if (!row.charge_id) { await ask(r, row, m, rd, today); return; } // asked, but no answer came back: ask again with the same request id
    try { const res = await procOf(m.processor).status(rd.ctx, { kind: row.kind, chargeId: row.charge_id }); if (res.status === 'succeeded') await succeed(r, row, row.charge_id, today); else if (res.status === 'declined') await fail(r, row, res.reason || 'The bank did not accept the debit', today); } catch (e) { if (e.refused && m.processor === 'quickbooks') await money.qbFailed(e); }
  }

  async function notices(r, m, plan) {
    for (const p of plan) {
      if (!p.notice) continue; const s = sched(r)[p.seq - 1];
      if ((await pool.query(`select 1 from contract_events where contract_id=$1 and kind='autopay_upcoming' and meta->>'seq'=$2`, [r.id, String(p.seq)])).rowCount) continue;
      await ev(r.id, 'autopay_upcoming', { detail: `payment ${p.seq} on ${s.falls}`, meta: { seq: p.seq } });
      await email(r, `Upcoming payment: ${dollars(s.amountCents, r.currency)} on ${longDate(s.falls)}`, 'Upcoming payment', `<p>On <b>${emailEscape(longDate(s.falls))}</b> we will take <b>${emailEscape(dollars(s.amountCents, r.currency))}</b> (${emailEscape(s.label)}) for <b>${emailEscape(r.content.title)}</b> from your ${emailEscape(m.label)}, as set out in agreement ${emailEscape(r.number)}.</p><p>If something has changed, update your payment method before then, or contact us.</p>${hubButton(linkOf(r), 'Update payment method')}`);
    }
  }

  // Payment details still owed: the signer is emailed (an hour after signing, so nobody who is adding them right now gets one), then reminded every REMIND_DAYS days, at most REMIND_MAX times.
  // Staff asking by hand counts as one of them. Returns true when an email went out.
  async function askForDetails(r, now = new Date()) {
    if (!r.content.plan.autopay || !r.client_signature?.autopay || await activeMethod(r.id)) return false;
    const signedAt = new Date(r.client_signature.at || r.executed_at || 0); if (!(now - signedAt >= 3600_000)) return false;
    const asked = (await pool.query(`select coalesce(meta->>'asOf', at::text) at from contract_events where contract_id=$1 and kind='payment_details_requested' order by at desc, id desc`, [r.id])).rows;
    if (asked.length > REMIND_MAX || (asked.length && now - new Date(asked[0].at) < REMIND_DAYS * 86400_000)) return false;
    const c = r.content, bank = (c.plan.method === 'bank' || r.client_signature.method === 'bank'), again = asked.length > 0;
    const sent = await email(r, `${again ? 'Reminder: ' : ''}Add your payment details: ${c.title} (${r.number})`, 'Add your payment details',
      `<p>${again ? 'A reminder: to' : 'To'} finish setting up the automatic payments for <b>${emailEscape(c.title)}</b>, please add your ${bank ? 'bank account' : 'card'}. It takes a minute, and it goes straight to our payment provider: we never see or keep the number.</p>${hubButton(linkOf(r), 'Add payment details')}`);
    if (sent) await ev(r.id, 'payment_details_requested', { detail: c.client.signerEmail, meta: { auto: true, n: asked.length + 1, asOf: now.toISOString() } });
    return Boolean(sent);
  }

  // The whole picture for one contract (the staff page and the client's page both show it).
  async function overview(r, today = todayISO()) {
    const plan = r.content.plan; if (!plan.autopay) return null;
    const m = await activeMethod(r.id), charges = (await pool.query('select * from contract_charges where contract_id=$1 order by seq, attempt', [r.id])).rows, paused = Boolean(r.autopay_paused_at);
    const list = planDue({ sched: sched(r), charges, today, paused, hasMethod: Boolean(m) }), s = sched(r);
    return { enabled: true, method: m ? { kind: m.kind, label: m.label, last4: m.last4, exp: m.exp, since: m.created_at } : null, paused, pausedAt: r.autopay_paused_at || null, deliveredOn: iso(r.delivered_on),
      installments: list.map(p => ({ seq: p.seq, label: s[p.seq - 1].label, amountCents: s[p.seq - 1].amountCents, falls: s[p.seq - 1].falls || null, state: p.state, attempts: charges.filter(c => c.seq === p.seq).map(c => ({ attempt: c.attempt, status: c.status, error: c.error, at: c.created_at, notBooked: c.status === 'succeeded' && !c.booked_at, bookError: c.book_error })) })) };
  }

  // One contract's turn: invoices drafted if they are not yet, money taken but not booked is booked, notices go out, and every payment that is due is charged.
  async function processContract(r, today, out) {
    try {
      if (!r.invoices_at && draftInvoices && reload) { await draftInvoices(r); r = await reload(r.id); }
      const m = await activeMethod(r.id), charges = (await pool.query('select * from contract_charges where contract_id=$1 order by seq, attempt', [r.id])).rows;
      for (const c of charges.filter(x => x.status === 'succeeded' && !x.booked_at)) { const inv = await invoiceFor(r.id, c.seq), cm = (await pool.query('select * from contract_payment_methods where id=$1', [c.method_id])).rows[0]; if (inv && cm && await book(r, c, inv, cm, today)) out.booked++; }
      const plan = planDue({ sched: sched(r), charges, today, paused: Boolean(r.autopay_paused_at), hasMethod: Boolean(m) });
      if (!m && await askForDetails(r, today === todayISO() ? new Date() : new Date(`${today}T12:00:00Z`))) out.asked++;
      if (m) { const count = async () => (await pool.query(`select count(*)::int n from contract_events where contract_id=$1 and kind='autopay_upcoming'`, [r.id])).rows[0].n, before = await count(); await notices(r, m, plan); out.notices += (await count()) - before; }
      for (const p of plan) {
        if (p.action === 'poll') { await poll(r, p.last, today); out.polled++; }
        else if (p.action === 'charge') { const res = await attempt(r, p.seq, p.attempt, 'job', today); if (res.tried) out.charged++; else if (res.skipped) out.skipped.push(`${r.number} #${p.seq}: ${res.skipped}`); }
      }
    } catch (e) { out.skipped.push(`${r.number}: ${String(e.message).slice(0, 120)}`); log.warn?.({ payments: true, contract: r.number, err: String(e.message).slice(0, 200) }, 'autopay run failed for a contract'); }
  }
  // A contract with payment terms: each dated payment's invoice is emailed on its invoice date (its date in the schedule), showing that date and its
  // due date the terms later; with automatic payments it is taken on that due date by the run above. Once per invoice: only a draft is sent.
  async function issueDue(r, today, out) {
    if (!netDaysOf(r.content?.plan) || !money?.sendToClient) return;
    try {
      if (!r.invoices_at) { if (!draftInvoices || !reload) return; await draftInvoices(r); r = await reload(r.id); if (!r?.invoices_at) return; }
      const m = r.content.plan.autopay ? await activeMethod(r.id) : null;
      for (const s of sched(r)) {
        if (!s.issueOn || s.issueOn > today) continue;
        const inv = await invoiceFor(r.id, s.seq); if (!inv || inv.status !== 'draft') continue;
        const what = `This is the ${s.label.toLowerCase()} under agreement ${r.number}, ${dollars(s.amountCents, r.currency)}, due ${longDate(s.falls)}.`;
        const message = !r.content.plan.autopay ? what : m && !r.autopay_paused_at ? `${what} Nothing to do: we will take it from your ${m.label} on file on its due date.` : `${what} Add your payment details from the agreement link before then, or pay it with the button below.`;
        const res = await money.sendToClient(inv.id, { message });
        if (res.error) { out.skipped.push(`${r.number} #${s.seq}: the invoice was not sent: ${res.error}`); continue; }
        out.issued = (out.issued || 0) + 1;
        await ev(r.id, 'invoice_issued', { detail: `${inv.number} for payment ${s.seq}, due ${s.falls}`, meta: { seq: s.seq, invoiceId: inv.id } });
      }
    } catch (e) { out.skipped.push(`${r.number}: ${String(e.message).slice(0, 120)}`); log.warn?.({ payments: true, contract: r.number, err: String(e.message).slice(0, 200) }, 'an invoice due to go out was not sent'); }
  }
  // The hourly run: every signed contract with automatic payments. Safe to run any number of times and from several servers at once (only one gets the lock).
  async function run({ today = todayISO(), only = null } = {}) {
    const lock = await pool.connect(), out = { charged: 0, polled: 0, booked: 0, notices: 0, asked: 0, skipped: [] };
    try {
      if (!(await lock.query('select pg_try_advisory_lock($1) ok', [LOCK])).rows[0].ok) return { ...out, locked: true };
      const rows = (await pool.query(`select * from contracts where status='executed' and (content->'plan'->>'autopay')='true' ${only ? 'and id=$1' : ''} order by executed_at`, only ? [only] : [])).rows;
      for (const r of rows) await processContract(r, today, out);
      // invoices that go out on their own date (payment terms), with automatic payments or without
      const termed = (await pool.query(`select * from contracts where status='executed' and coalesce(content->'plan'->>'netDays','0')<>'0' ${only ? 'and id=$1' : ''} order by executed_at`, only ? [only] : [])).rows;
      for (const r of termed) await issueDue(r, today, out);
      return out;
    } finally { await lock.query('select pg_advisory_unlock($1)', [LOCK]).catch(() => {}); lock.release(); }
  }
  const runFor = id => run({ only: id });
  // Staff recorded the event a payment waits on (production ready to ship): the client is told the payment is being taken from the details on file,
  // since it had no date to warn of a few days ahead, and it is taken now rather than at the next hourly run. Without details on file, or while
  // paused, the run does what it always does (asks for the details; takes nothing). → the run's result, with noticed: the payments the client was told of
  async function takeOnEvent(r, today = todayISO()) {
    if (!r?.content?.plan?.autopay || r.status !== 'executed') return null;
    const m = await activeMethod(r.id), s = sched(r), noticed = [];
    if (m && !r.autopay_paused_at) {
      const charges = (await pool.query('select * from contract_charges where contract_id=$1 order by seq, attempt', [r.id])).rows;
      for (const p of planDue({ sched: s, charges, today, hasMethod: true })) {
        const x = s[p.seq - 1]; if (p.action !== 'charge' || p.attempt !== 1 || x.event !== 'delivery') continue;
        if ((await pool.query(`select 1 from contract_events where contract_id=$1 and kind='autopay_upcoming' and meta->>'seq'=$2`, [r.id, String(p.seq)])).rowCount) continue;
        await ev(r.id, 'autopay_upcoming', { detail: `payment ${p.seq} taken as it fell due`, meta: { seq: p.seq } });
        const w = dueWords(r.content.kind, r.content.plan);
        await email(r, `Payment being taken: ${dollars(x.amountCents, r.currency)} for ${r.content.title}`, 'Payment being taken', `<p>${emailEscape(w.done)} for <b>${emailEscape(r.content.title)}</b>. As set out in agreement ${emailEscape(r.number)}, the ${emailEscape(x.label.toLowerCase())} of <b>${emailEscape(dollars(x.amountCents, r.currency))}</b> is due ${emailEscape(w.when)}, and we are taking it now from your ${emailEscape(m.label)}.</p><p>Your receipt follows by email as soon as it goes through. Questions? Just reply to this email.</p>`).catch(() => false);
        noticed.push({ seq: p.seq, amountCents: x.amountCents });
      }
    }
    return { ...(await run({ only: r.id, today })), noticed };
  }

  // A signer takes one payment now: only one that has fallen due (or a failed one, after the client updated their details).
  async function chargeNow(r, seq, { today = todayISO() } = {}) {
    const plan = planDue({ sched: sched(r), charges: (await pool.query('select * from contract_charges where contract_id=$1 order by seq, attempt', [r.id])).rows, today, hasMethod: true }), p = plan[seq - 1];
    if (!p) return { error: 'There is no such payment in the schedule', status: 404 };
    if (p.state === 'paid') return { error: 'That payment has been taken', status: 409 };
    if (p.state === 'pending') return { error: 'That payment is with the bank already', status: 409 };
    if (p.state === 'scheduled') return { error: 'That payment is not due yet: the agreement lets us take it only on its due date', status: 409 };
    if (p.state === 'waiting') return { error: 'That payment falls due on delivery: record the delivery date first', status: 409 };
    const prior = (await pool.query('select coalesce(max(attempt),0) n from contract_charges where contract_id=$1 and seq=$2', [r.id, seq])).rows[0].n;
    const res = await attempt(r, seq, Number(prior) + 1, 'staff', today); return res.tried ? { ok: true, result: res.tried } : { error: res.skipped, status: 409 };
  }

  return { saveMethod, startStripeSetup, completeStripePage, completeStripeIntent, stripeEvent, chosen, run, runFor, takeOnEvent, chargeNow, overview, readiness, activeMethod, askForDetails, sched, linkOf };
}
