// Staff API for the Money hub. Only the admins named in MONEY_ACCESS_EMAILS (default: Danielle and Kyle) can use any of it.
//   GET  /v1/money/me                          200 for someone allowed, 403 for anyone else (the menu uses it to show or hide Money)
//   GET  /v1/money/overview                    cash in, what is owed and late, ageing, by source, top clients, recent invoices
//   GET  /v1/money/invoices   POST /v1/money/invoices   GET|PUT|DELETE /v1/money/invoices/:id   GET /v1/money/invoices/:id/pdf
//   POST /v1/money/invoices/:id/send | paid | unpaid | void      POST /v1/money/invoices/:id/payments      DELETE /v1/money/payments/:id
//   POST /v1/money/import                      a CSV of past invoices: { csv, apply } (apply:false only previews)
//   GET  /v1/money/payments                    the ledger: money received from every source, newest first
//   GET  /v1/money/sources                     won deals and live projects, with the invoices already made for each      GET /v1/money/draft?deal=|project=   an invoice filled in from one
//   GET  /v1/money/payouts   POST /v1/money/payouts/sync     Shopify Payments payouts and the fees Shopify kept
//   GET|PUT /v1/money/settings                 the payment instructions printed on invoices
//   GET  /v1/money/invoices/:id/receipt.pdf   POST /v1/money/invoices/:id/receipt { to?, message? }   the receipt for what was paid (src/receipt-pdf.js),
//                                              downloaded, or emailed to the client with the PDF attached
//   GET /v1/money/quickbooks/status   POST .../connect | test | sync | disconnect   GET .../callback (Intuit sends the browser back here)   POST /v1/money/invoices/:id/quickbooks
import { createHmac, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { payoutRow, payoutTotals, needsScope } from './shopify-payouts.js';
import { createStripe } from './stripe-payments.js';
import { moneyAllowed, cleanInvoice, nextInvoiceNumber, invoiceState, aging, parseInvoiceCsv, METHODS, PAY_WITH, payChannelOf, askedSql } from './money.js';
import { moneyInvoicePdf } from './money-pdf.js';
import { paymentOf, longDate } from './contracts.js';
import { receiptPdf, receiptEmail, receiptNumber } from './receipt-pdf.js';
import { pdfName, disposition } from './pdf-name.js';
import { qbConfig, signState, readState, authUrl, endpoints, exchangeCode, revoke, companyInfo, pushInvoice, invoiceLink, paymentsSince, methodOf, recordPayment as qbRecordPayment, ensureCustomer as qbEnsureCustomer, SCOPE, PAYMENT_SCOPE } from './quickbooks.js';

import { dealCandidates, matchDeal } from './deal-money.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const today = () => new Date().toISOString().slice(0, 10);
const iso = d => (d instanceof Date ? d.toISOString().slice(0, 10) : d ? String(d).slice(0, 10) : null);
const clip = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

export function registerMoneyRoutes(app, d) {
  const { pool, authenticate, adminOnly, getSetting, setSetting, env = process.env, onChange = async () => {}, tokenSeal, stateSecret = 'money', workUrl = 'https://work.thefuturebasics.com', fetchImpl = fetch, log = console, shopifyInvoiceLink = null, shopifyDraftStatus = null, shopifyPayouts = null, shopifyReady = () => Boolean(shopifyPayouts) , sendHubEmail = null, hubEmailShell = (t, b) => b, emailEscape = v => String(v), hubButton = (href, label) => `<p><a href="${href}">${label}</a></p>`, publicUrl = env.CLIENT_HUB_URL || 'https://hub.thefuturebasics.com' } = d;
  const stripe = d.stripe || createStripe({ env, log }), hubUrl = String(publicUrl).replace(/\/$/, '');
  const bad = (reply, error, code = 422) => reply.code(code).send({ error });
  async function moneyOnly(req, reply) {
    const u = (await pool.query('select email from users where id=$1', [req.auth?.sub]).catch(() => ({ rows: [] }))).rows[0];
    if (!u || !moneyAllowed(u.email, env)) return reply.code(403).send({ error: 'Money is only open to the people named for it' });
    req.money = { email: u.email };
  }
  const pre = [authenticate, adminOnly, moneyOnly], actorOf = req => (UUID.test(String(req.auth?.sub || '')) ? req.auth.sub : null);
  const needId = (req, reply) => UUID.test(req.params.id) || (bad(reply, 'Not found', 404), false);

  const SELECT = `select i.*, coalesce((select sum(p.amount_cents) from money_payments p where p.invoice_id=i.id), 0)::bigint paid_cents, (select pr.name from projects pr where pr.id=i.project_id) project_name, (select d.title from sales_deals d where d.id=i.deal_id) deal_title, (select k.number from contracts k where k.id=i.contract_id) contract_number from money_invoices i`;
  const view = r => {
    const paid = Number(r.paid_cents || 0), st = invoiceState({ ...r, due_on: iso(r.due_on) }, paid, today());
    return { id: r.id, number: r.number, company: r.company, contactName: r.contact_name, contactEmail: r.contact_email, address: r.address, issuedOn: iso(r.issued_on), terms: r.terms, dueOn: iso(r.due_on), lines: r.lines, taxRatePct: Number(r.tax_rate), chargeTax: r.charge_tax,
      credits: r.credits, dueNowLabel: r.due_now_label, dueNowCents: r.due_now_cents == null ? null : Number(r.due_now_cents), subtotalCents: Number(r.subtotal_cents), taxCents: Number(r.tax_cents), totalCents: Number(r.total_cents), notes: r.notes, currency: r.currency,
      status: r.status, source: r.source, state: st.state, owedCents: st.owedCents, overdue: st.overdue, daysOverdue: st.daysOverdue, paidCents: paid, sentAt: r.sent_at, paidAt: r.paid_at, createdAt: r.created_at,
      workKind: r.work_kind || '', projectId: r.project_id || null, projectName: r.project_name || '', dealId: r.deal_id || null, dealTitle: r.deal_title || '', payUrl: r.pay_url || '', payChannel: r.pay_channel || '', payWith: r.pay_with || '', payVia: payChannelOf(r.pay_with, r.work_kind),
      qb: r.qb_id ? { id: r.qb_id, docNumber: r.qb_doc_number, link: r.qb_link, syncedAt: r.qb_synced_at } : null, receiptSentAt: r.receipt_sent_at || null, receiptSentTo: r.receipt_sent_to || '', contractId: r.contract_id || null, contractNumber: r.contract_number || '' };
  };
  // What is still owed by the numbers alone, whatever status the invoice has (a paid invoice reads 0 otherwise).
  const rawOwed = r => invoiceState({ ...r, status: 'sent', due_on: iso(r.due_on) }, Number(r.paid_cents), today()).owedCents;
  const one = async id => (await pool.query(`${SELECT} where i.id=$1`, [id])).rows[0];
  // An invoice for one payment of a signed agreement: which payment it is, when it falls due, whether it is too soon to ask for it, and, with automatic
  // payments, what it will be taken from. Money shows it and asks before sending one early; the email says there is nothing to do.
  async function agreementOf(r) {
    if (!r?.contract_id || !r.contract_seq || ['paid', 'void'].includes(r.status)) return null;
    const c = (await pool.query(`select status, content, client_signature, executed_at, delivered_on, autopay_paused_at from contracts where id=$1`, [r.contract_id])).rows[0]; if (c?.status !== 'executed') return null;
    const p = paymentOf(c, Number(r.contract_seq), today()); if (!p) return null;
    const auto = Boolean(c.content.plan.autopay), m = auto ? (await pool.query(`select label from contract_payment_methods where contract_id=$1 and status='active'`, [r.contract_id])).rows[0] : null;
    return { ...p, auto, from: m?.label || '', paused: Boolean(c.autopay_paused_at) };
  }
  const instructions = async () => String(((await getSetting('moneyPayment').catch(() => null)) || {}).instructions || '');
  const insertParams = (v, extra) => [v.number, v.company, v.contactName, v.contactEmail, v.address, v.issuedOn, v.terms, v.dueOn, JSON.stringify(v.lines), v.taxRatePct, v.chargeTax, JSON.stringify(v.credits), v.dueNowLabel, v.dueNowCents === v.balanceCents ? null : v.dueNowCents, v.subtotalCents, v.taxCents, v.totalCents, v.notes, v.currency, extra.status, extra.source, extra.by];
  const INSERT = `insert into money_invoices(number,company,contact_name,contact_email,address,issued_on,terms,due_on,lines,tax_rate,charge_tax,credits,due_now_label,due_now_cents,subtotal_cents,tax_cents,total_cents,notes,currency,status,source,created_by)
    values($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10,$11,$12::jsonb,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22) returning id`;
  const numbers = async () => (await pool.query('select number from money_invoices')).rows.map(r => r.number);

  // The kind of work (product or software development) decides the payment link. A project, when one is chosen, decides the kind and the client.
  async function setWork(id, v) {
    let kind = v.workKind || '', clientId = null;
    if (v.projectId) { const p = (await pool.query('select client_id, kind from projects where id=$1', [v.projectId])).rows[0]; if (p) { kind = p.kind === 'software' ? 'software' : 'product'; clientId = p.client_id; } else v.projectId = null; }
    const before = (await pool.query('select work_kind, pay_with, pay_channel, shopify_draft_id from money_invoices where id=$1', [id])).rows[0] || {};
    // a Shopify link was made for the old amount or kind, or the invoice is now paid another way: the link is made again on request
    const payWith = PAY_WITH[v.payWith] ? v.payWith : '', stale = before.pay_channel === 'shopify' || (before.pay_channel && before.pay_channel !== payChannelOf(payWith, kind));
    await pool.query(`update money_invoices set work_kind=$2, project_id=$3, client_id=coalesce($4, client_id), pay_with=$6, pay_url=case when $5 then '' else pay_url end, pay_channel=case when $5 then '' else pay_channel end, shopify_draft_id=case when $5 then '' else shopify_draft_id end where id=$1`, [id, kind, v.projectId || null, clientId, !!stale, payWith]);
  }
  // The won deal an invoice bills (so a deal is not billed twice by accident, and Money can say which won deals still need an invoice).
  async function setDeal(id, dealId) {
    const ok = UUID.test(String(dealId || '')) && (await pool.query('select 1 from sales_deals where id=$1', [dealId])).rowCount;
    await pool.query('update money_invoices set deal_id=$2 where id=$1', [id, ok ? dealId : null]);
  }
  app.get('/v1/money/me', { preHandler: pre }, async req => ({ ok: true, email: req.money.email, payWith: { stripe: stripe.embedded(), quickbooks: true, shopify: Boolean(shopifyInvoiceLink) } }));

  // ---------- invoices ----------
  app.get('/v1/money/invoices', { preHandler: pre }, async req => {
    const q = req.query || {}, rows = (await pool.query(`${SELECT} order by i.issued_on desc, i.number desc limit 1000`)).rows.map(view), text = clip(q.q, 80).toLowerCase();
    const status = String(q.status || '');
    const list = rows.filter(r => (!text || `${r.number} ${r.company} ${r.lines.map(l => l.description).join(' ')}`.toLowerCase().includes(text)) && (!status || (status === 'open' ? ['open', 'part-paid', 'overdue'].includes(r.state) : status === 'overdue' ? r.state === 'overdue' : r.state === status)));
    return { invoices: list, nextNumber: nextInvoiceNumber(await numbers()), counts: { all: rows.length, open: rows.filter(r => ['open', 'part-paid', 'overdue'].includes(r.state)).length, overdue: rows.filter(r => r.state === 'overdue').length, draft: rows.filter(r => r.state === 'draft').length, paid: rows.filter(r => r.state === 'paid').length, unrecorded: rows.filter(r => r.state === 'unrecorded').length } };
  });
  app.post('/v1/money/invoices', { preHandler: pre }, async (req, reply) => {
    const c = cleanInvoice(req.body); if (c.error) return bad(reply, c.error); const v = c.value, num = v.number || nextInvoiceNumber(await numbers());
    try { const id = (await pool.query(INSERT, insertParams({ ...v, number: num }, { status: 'draft', source: 'app', by: actorOf(req) }))).rows[0].id; await setWork(id, v); await setDeal(id, req.body?.dealId); return reply.code(201).send({ invoice: view(await one(id)) }); }
    catch (e) { if (e.code === '23505') return bad(reply, `Invoice ${num} already exists`, 409); throw e; }
  });
  app.get('/v1/money/invoices/:id', { preHandler: pre }, async (req, reply) => {
    if (!needId(req, reply)) return; const r = await one(req.params.id); if (!r) return bad(reply, 'Not found', 404);
    const payments = (await pool.query('select id, source, method, amount_cents, paid_on, reference, note from money_payments where invoice_id=$1 order by paid_on, created_at', [r.id])).rows.map(p => ({ id: p.id, source: p.source, method: p.method, amountCents: Number(p.amount_cents), paidOn: iso(p.paid_on), reference: p.reference, note: p.note }));
    return { invoice: { ...view(r), agreement: await agreementOf(r) }, payments };
  });
  app.put('/v1/money/invoices/:id', { preHandler: pre }, async (req, reply) => {
    if (!needId(req, reply)) return; const cur = await one(req.params.id); if (!cur) return bad(reply, 'Not found', 404);
    if (['paid', 'void'].includes(cur.status)) return bad(reply, `A ${cur.status} invoice cannot be edited${cur.status === 'paid' ? ': take the payment off first' : ''}`, 409);
    const c = cleanInvoice({ ...req.body, number: req.body?.number || cur.number }); if (c.error) return bad(reply, c.error); const v = c.value;
    try {
      await pool.query(`update money_invoices set number=$2, company=$3, contact_name=$4, contact_email=$5, address=$6, issued_on=$7, terms=$8, due_on=$9, lines=$10::jsonb, tax_rate=$11, charge_tax=$12, credits=$13::jsonb, due_now_label=$14, due_now_cents=$15, subtotal_cents=$16, tax_cents=$17, total_cents=$18, notes=$19, currency=$20, updated_at=now() where id=$1`,
        [cur.id, v.number, v.company, v.contactName, v.contactEmail, v.address, v.issuedOn, v.terms, v.dueOn, JSON.stringify(v.lines), v.taxRatePct, v.chargeTax, JSON.stringify(v.credits), v.dueNowLabel, v.dueNowCents === v.balanceCents ? null : v.dueNowCents, v.subtotalCents, v.taxCents, v.totalCents, v.notes, v.currency]);
    } catch (e) { if (e.code === '23505') return bad(reply, `Invoice ${v.number} already exists`, 409); throw e; }
    await setWork(cur.id, v); if (req.body && 'dealId' in req.body) await setDeal(cur.id, req.body.dealId); await onChange('edited', cur.id); return { invoice: view(await one(cur.id)) };
  });
  app.delete('/v1/money/invoices/:id', { preHandler: pre }, async (req, reply) => {
    if (!needId(req, reply)) return; const cur = await one(req.params.id); if (!cur) return bad(reply, 'Not found', 404);
    if (cur.status !== 'draft') return bad(reply, 'Only a draft can be deleted. Void an invoice that was sent.', 409);
    await pool.query('delete from money_invoices where id=$1', [cur.id]); return { ok: true };
  });
  app.get('/v1/money/invoices/:id/pdf', { preHandler: pre }, async (req, reply) => {
    if (!needId(req, reply)) return; const r = await one(req.params.id); if (!r) return bad(reply, 'Not found', 404);
    const st = invoiceState({ ...r, due_on: iso(r.due_on) }, Number(r.paid_cents), today());
    const buf = await moneyInvoicePdf({ ...r, issued_on: iso(r.issued_on), due_on: iso(r.due_on), pay_url: ['paid', 'void'].includes(r.status) ? '' : r.pay_url }, { instructions: await instructions() }, st);
    return reply.type('application/pdf').header('content-disposition', disposition(pdfName(r.company, `Invoice ${r.number}`))).send(buf);
  });

  // ---------- sending an invoice to the client: the PDF, and a Pay now button to our pay page (Apple Pay first, then a card or the bank) ----------
  // The pay link is ours (Stripe) unless the invoice was set to QuickBooks or Shopify and already has that link; with Stripe not set up, the link
  // it has (if any) goes. The invoice is marked sent.
  // Email an invoice to the client with its PDF and a pay button, and mark it sent: the console's Send, and an invoice going out on its own date
  // (a contract with payment terms, from the payments job). → { invoice, sentTo, payUrl } or { error, status }
  async function sendToClient(id, { to: toIn = '', message: messageIn = '', replyTo = undefined } = {}) {
    let r = await one(id); if (!r) return { error: 'Not found', status: 404 };
    if (['paid', 'void'].includes(r.status)) return { error: r.status === 'paid' ? 'This invoice is paid: send the receipt instead' : 'A void invoice is not sent', status: 409 };
    if (invoiceState({ ...r, due_on: iso(r.due_on) }, Number(r.paid_cents), today()).owedCents <= 0) return { error: 'Nothing is owed on this invoice', status: 409 };
    const to = clip(toIn || r.contact_email, 200).toLowerCase(), message = String(messageIn ?? '').trim().slice(0, 1500);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return { error: 'Add the client\'s email to the invoice, or type where to send it', status: 422 };
    if (!sendHubEmail) return { error: 'Email is not set up on this server', status: 503 };
    const keep = ['quickbooks', 'shopify'].includes(r.pay_with) && r.pay_url;
    let url = keep ? r.pay_url : (stripe.embedded() ? await stripePayLink(r.id) : r.pay_url || '');
    if (!url || keep || !stripe.embedded()) await pool.query(`update money_invoices set status=case when status in ('draft','unrecorded') then 'sent' else status end, sent_at=coalesce(sent_at, now()), updated_at=now() where id=$1`, [r.id]);
    r = await one(r.id); const st = invoiceState({ ...r, due_on: iso(r.due_on) }, Number(r.paid_cents), today()), ours = /\/pay\//.test(url || '');
    const money = c => (Number(c) / 100).toLocaleString('en-US', { style: 'currency', currency: r.currency || 'USD' }), due = r.due_now_cents == null ? st.owedCents : Math.min(Number(r.due_now_cents), st.owedCents);
    const first = String(r.contact_name || '').trim().split(/\s+/)[0] || 'there', name = pdfName(r.company, `Invoice ${r.number}`);
    const pdf = await moneyInvoicePdf({ ...r, issued_on: iso(r.issued_on), due_on: iso(r.due_on) }, { instructions: await instructions() }, st);
    const a = await agreementOf(r), taken = a?.early && a.auto && a.from && !a.paused; // sent ahead of its day, and the card or account on file will pay it
    const html = `<p>Hi ${emailEscape(first)},</p>${message ? `<p style="white-space:pre-wrap">${emailEscape(message)}</p>` : ''}<p>Here is invoice <b>${emailEscape(r.number)}</b> from Future Basics: <b>${emailEscape(money(due))}</b> ${r.due_on ? `due ${emailEscape(iso(r.due_on))}` : 'due now'}. The invoice is attached as a PDF.</p>${taken ? `<p><b>You do not need to do anything.</b> We will take it from your ${emailEscape(a.from)} ${a.falls ? `on ${emailEscape(longDate(a.falls))}` : emailEscape(a.waits)}. If you would rather pay it now, use the button.</p>` : ''}`
      + (url ? `${hubButton(url, `Pay ${money(due)} now`)}${ours ? '<p style="font-size:13px;color:#717177">Pay with Apple Pay, a card or your bank. The receipt comes by email as soon as it is paid.</p>' : ''}` : '') + '<p style="font-size:12px;color:#717177">Questions? Just reply to this email.</p>';
    const sent = await sendHubEmail({ to, subject: `Invoice ${r.number} from Future Basics: ${money(due)} due`, html: hubEmailShell(`Invoice ${r.number}`, html), replyTo, attachments: [{ filename: name, content: pdf }] });
    if (!sent) return { error: 'The invoice could not be emailed: email is not set up on this server', status: 503 };
    // the pay link marks it sent when one is made; an invoice that went out without one is marked here
    await pool.query(`update money_invoices set status=case when status in ('draft','unrecorded') then 'sent' else status end, sent_at=coalesce(sent_at, now()), updated_at=now() where id=$1`, [r.id]);
    await onChange('sent', r.id); return { invoice: view(await one(r.id)), sentTo: to, payUrl: url || '' };
  }
  app.post('/v1/money/invoices/:id/send-to-client', { preHandler: pre }, async (req, reply) => {
    if (!needId(req, reply)) return;
    const out = await sendToClient(req.params.id, { to: req.body?.to, message: req.body?.message, replyTo: req.money?.email });
    return out.error ? bad(reply, out.error, out.status) : out;
  });

  // ---------- the receipt: once something has been paid, what came in, on the same letterhead as the invoice ----------
  async function receiptInput(r) {
    const pays = (await pool.query('select amount_cents, paid_on, method, reference, note from money_payments where invoice_id=$1 order by paid_on, created_at', [r.id])).rows;
    return { invoiceNumber: r.number, company: r.company, contactName: r.contact_name, contactEmail: r.contact_email, address: r.address, issuedOn: iso(r.issued_on), currency: r.currency || 'USD',
      lines: r.lines || [], subtotalCents: Number(r.subtotal_cents), taxCents: Number(r.tax_cents), taxRatePct: Number(r.tax_rate), totalCents: Number(r.total_cents), credits: r.credits || [],
      payments: pays.map(p => ({ paidOn: iso(p.paid_on), method: p.method, reference: p.reference, note: p.note, amountCents: Number(p.amount_cents) })), notes: r.project_name ? `Project: ${r.project_name}` : '' };
  }
  // A receipt made by the server itself (a contract's payment came in): the PDF, its email and who it goes to. extra: a payment that was taken
  // but is not in the ledger yet (QuickBooks was busy), so the receipt still shows it. relabel: { [reference]: words } (a card's label for a charge id).
  async function receiptFor(id, { extra = null, relabel = {} } = {}) {
    const r = await one(id); if (!r || r.status === 'void') return null;
    const input = await receiptInput(r);
    if (extra && !input.payments.some(p => p.reference && p.reference === extra.reference)) input.payments.push(extra);
    input.payments = input.payments.map(p => (relabel[p.reference] ? { ...p, reference: relabel[p.reference] } : p));
    if (!input.payments.some(p => Number(p.amountCents) > 0)) return null;
    const signer = r.contract_id ? (await pool.query('select content from contracts where id=$1', [r.contract_id]).catch(() => ({ rows: [] }))).rows[0]?.content?.client?.signerEmail : '';
    return { invoice: r, input, number: receiptNumber(r.number), pdf: await receiptPdf(input), email: receiptEmail(input, { esc: emailEscape }), to: String(r.contact_email || signer || '').trim().toLowerCase() };
  }
  const receiptSent = (id, to) => pool.query('update money_invoices set receipt_sent_at=now(), receipt_sent_to=$2, updated_at=now() where id=$1', [id, to]);
  // A payment on a contract's invoice that came in on its own (the client paid the QuickBooks link): the client is sent the receipt with its PDF.
  // Only a payment from the last few days, so connecting QuickBooks again never mails receipts for old payments.
  async function autoReceipt(invoiceId, paidOn) {
    if (!sendHubEmail || !paidOn || paidOn < iso(new Date(Date.now() - 4 * 86400000))) return false;
    const inv = await one(invoiceId); if (!inv?.contract_id) return false;
    const rc = await receiptFor(invoiceId).catch(() => null); if (!rc || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rc.to)) return false;
    const sent = await sendHubEmail({ to: rc.to, subject: rc.email.subject, html: hubEmailShell('Payment received', rc.email.body), attachments: [{ filename: rc.email.filename, content: rc.pdf }] }).catch(() => false);
    if (sent) await receiptSent(invoiceId, rc.to); return Boolean(sent);
  }
  const receiptReady = r => (r.status === 'void' ? 'A void invoice has no receipt' : Number(r.paid_cents) > 0 ? '' : 'Nothing has been paid on this invoice yet: record the payment first');
  app.get('/v1/money/invoices/:id/receipt.pdf', { preHandler: pre }, async (req, reply) => {
    if (!needId(req, reply)) return; const r = await one(req.params.id); if (!r) return bad(reply, 'Not found', 404);
    const why = receiptReady(r); if (why) return bad(reply, why, 409);
    const input = await receiptInput(r);
    return reply.type('application/pdf').header('content-disposition', disposition(receiptEmail(input).filename)).send(await receiptPdf(input));
  });
  app.post('/v1/money/invoices/:id/receipt', { preHandler: pre }, async (req, reply) => {
    if (!needId(req, reply)) return; const r = await one(req.params.id); if (!r) return bad(reply, 'Not found', 404);
    const why = receiptReady(r); if (why) return bad(reply, why, 409);
    const to = clip(req.body?.to || r.contact_email, 200).toLowerCase(), message = String(req.body?.message ?? '').trim().slice(0, 1500);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return bad(reply, 'Add the client\'s email to the invoice, or type where to send the receipt');
    if (!sendHubEmail) return bad(reply, 'Email is not set up on this server', 503);
    const input = await receiptInput(r), e = receiptEmail(input, { message, esc: emailEscape }), pdf = await receiptPdf(input);
    const sent = await sendHubEmail({ to, subject: e.subject, html: hubEmailShell('Payment received', e.body), replyTo: req.money.email, attachments: [{ filename: e.filename, content: pdf }] });
    if (!sent) return bad(reply, 'The receipt could not be emailed: email is not set up on this server', 503);
    await pool.query('update money_invoices set receipt_sent_at=now(), receipt_sent_to=$2, updated_at=now() where id=$1', [r.id, to]);
    await onChange('receipt', r.id);
    return { invoice: view(await one(r.id)), sentTo: to };
  });

  // ---------- what happens to an invoice ----------
  async function recordPayment(inv, { amountCents, paidOn, method, reference, note, source = 'manual', by }) {
    await pool.query(`insert into money_payments(invoice_id, source, method, company, amount_cents, currency, paid_on, reference, note, created_by) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`, [inv.id, source, method, inv.company, amountCents, inv.currency, paidOn, reference, note, by]);
    const after = await one(inv.id);
    if (rawOwed(after) === 0 && after.status !== 'paid') await pool.query(`update money_invoices set status='paid', paid_at=now(), updated_at=now() where id=$1`, [inv.id]);
  }
  app.post('/v1/money/invoices/:id/:action', { preHandler: pre }, async (req, reply) => {
    if (!needId(req, reply)) return; const cur = await one(req.params.id); if (!cur) return bad(reply, 'Not found', 404);
    const b = req.body || {}, by = actorOf(req), action = req.params.action, paidSoFar = Number(cur.paid_cents), st = invoiceState({ ...cur, due_on: iso(cur.due_on) }, paidSoFar, today());
    switch (action) {
      case 'send': {
        if (['void', 'paid'].includes(cur.status)) return bad(reply, `A ${cur.status} invoice cannot be sent`, 409);
        await pool.query(`update money_invoices set status=case when status in ('draft','unrecorded') then 'sent' else status end, sent_at=coalesce(sent_at, now()), updated_at=now() where id=$1`, [cur.id]); await onChange('sent', cur.id); break;
      }
      case 'paid': {
        if (['void', 'draft'].includes(cur.status)) return bad(reply, cur.status === 'draft' ? 'Send the invoice first' : 'A void invoice cannot be paid', 409);
        const owed = st.owedCents; if (!owed) return bad(reply, 'Nothing is owed on this invoice', 409);
        const paidOn = (b.paidOn && /^\d{4}-\d{2}-\d{2}$/.test(String(b.paidOn)) && String(b.paidOn)) || today(), method = METHODS.includes(b.method) ? b.method : 'other';
        await recordPayment(cur, { amountCents: owed, paidOn, method, reference: clip(b.reference, 120), note: clip(b.note, 300), source: cur.source === 'history' ? 'history' : 'manual', by }); await onChange('paid', cur.id); break;
      }
      case 'unpaid': {
        if (!['paid', 'unrecorded'].includes(cur.status)) return bad(reply, 'Only a paid or unrecorded invoice can be put back to unpaid', 409);
        await pool.query('delete from money_payments where invoice_id=$1 and source in (\'manual\',\'history\')', [cur.id]); await pool.query(`update money_invoices set status='sent', paid_at=null, updated_at=now() where id=$1`, [cur.id]); break;
      }
      case 'void': {
        if (paidSoFar > 0) return bad(reply, 'It has payments against it. Take them off first, or leave it as it is.', 409);
        await pool.query(`update money_invoices set status='void', updated_at=now() where id=$1`, [cur.id]); await onChange('void', cur.id); break;
      }
      default: return bad(reply, 'Not found', 404);
    }
    return { invoice: view(await one(cur.id)) };
  });
  app.post('/v1/money/invoices/:id/payments', { preHandler: pre }, async (req, reply) => {
    if (!needId(req, reply)) return; const cur = await one(req.params.id); if (!cur) return bad(reply, 'Not found', 404); const b = req.body || {};
    if (['draft', 'void'].includes(cur.status)) return bad(reply, cur.status === 'draft' ? 'Send the invoice before recording a payment' : 'A void invoice cannot take a payment', 409);
    const amountCents = Math.round(Number(b.amountCents)), paidOn = String(b.paidOn || today());
    if (!Number.isFinite(amountCents) || amountCents <= 0) return bad(reply, 'Enter the amount received');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(paidOn)) return bad(reply, 'The date received is not a date');
    const owed = invoiceState({ ...cur, due_on: iso(cur.due_on) }, Number(cur.paid_cents), today()).owedCents;
    if (amountCents > owed) return bad(reply, `That is more than the ${(owed / 100).toFixed(2)} still owed`);
    await recordPayment(cur, { amountCents, paidOn, method: METHODS.includes(b.method) ? b.method : 'other', reference: clip(b.reference, 120), note: clip(b.note, 300), by: actorOf(req) }); await onChange('payment', cur.id);
    return reply.code(201).send({ invoice: view(await one(cur.id)) });
  });
  app.delete('/v1/money/payments/:id', { preHandler: pre }, async (req, reply) => {
    if (!needId(req, reply)) return; const p = (await pool.query('select * from money_payments where id=$1', [req.params.id])).rows[0]; if (!p) return bad(reply, 'Not found', 404);
    if (!['manual', 'history'].includes(p.source)) return bad(reply, 'Payments that came from QuickBooks or Shopify are changed there', 409);
    await pool.query('delete from money_payments where id=$1', [p.id]);
    if (p.invoice_id) { const inv = await one(p.invoice_id); if (inv && inv.status === 'paid' && rawOwed(inv) > 0) await pool.query(`update money_invoices set status='sent', paid_at=null, updated_at=now() where id=$1`, [inv.id]); }
    return { ok: true };
  });

  // ---------- past invoices from a CSV ----------
  app.post('/v1/money/import', { preHandler: pre, bodyLimit: 4_000_000 }, async (req, reply) => {
    const b = req.body || {}, parsed = parseInvoiceCsv(String(b.csv || ''), { today: today() }); if (!parsed.invoices.length && parsed.errors.length) return reply.code(422).send({ error: parsed.errors[0].error, errors: parsed.errors });
    const have = new Set(await numbers()), seen = new Set(), add = [], skipped = []; const counter = { n: have.size ? Number(nextInvoiceNumber([...have])) : 1001 };
    for (const r of parsed.invoices) {
      let num = r.value.number; if (!num) { while (have.has(String(counter.n))) counter.n++; num = String(counter.n++); }
      if (have.has(num) || seen.has(num)) { skipped.push({ number: num, company: r.value.company, reason: 'already in the list' }); continue; }
      seen.add(num); add.push({ ...r, value: { ...r.value, number: num } });
    }
    const summary = { toAdd: add.length, skipped, errors: parsed.errors, totalCents: add.reduce((a, r) => a + r.value.balanceCents + r.value.creditsCents, 0), byStatus: add.reduce((m, r) => ({ ...m, [r.status]: (m[r.status] || 0) + 1 }), {}), sample: add.slice(0, 5).map(r => ({ number: r.value.number, company: r.value.company, issuedOn: r.value.issuedOn, totalCents: r.value.totalCents, status: r.status })) };
    if (b.apply !== true) return { applied: false, ...summary };
    const client = await pool.connect();
    try {
      await client.query('begin');
      for (const r of add) {
        const id = (await client.query(INSERT, insertParams(r.value, { status: r.status, source: 'history', by: actorOf(req) }))).rows[0].id;
        if (r.status === 'paid') await client.query(`insert into money_payments(invoice_id, source, method, company, amount_cents, currency, paid_on, reference, note, created_by) values($1,'history','other',$2,$3,$4,$5,'imported','',$6)`, [id, r.value.company, r.value.totalCents - r.value.creditsCents, r.value.currency, r.paidOn || r.value.dueOn, actorOf(req)]);
        if (r.status === 'paid') await client.query(`update money_invoices set paid_at=$2 where id=$1`, [id, r.paidOn || r.value.dueOn]);
      }
      await client.query('commit');
    } catch (e) { await client.query('rollback'); throw e; } finally { client.release(); }
    return { applied: true, ...summary };
  });


  // ---------- QuickBooks Online ----------
  const cfg = () => qbConfig(env, workUrl), sealReady = () => Boolean(tokenSeal?.ready);
  const connRow = async () => (await pool.query(`select * from money_connections where provider='quickbooks'`)).rows[0] || null;
  // The connected company as a context for quickbooks.js, or null when not connected (or the sealing key changed, which means connect again).
  async function qbContext() {
    const row = await connRow(); if (!row || row.status !== 'connected') return null;
    const accessToken = tokenSeal.open(row.access_sealed), refreshToken = tokenSeal.open(row.refresh_sealed); if (!refreshToken) { await pool.query(`update money_connections set status='needs-reconnect', last_error='The saved sign-in can no longer be read: connect again' where provider='quickbooks'`); return null; }
    const conn = { realmId: row.realm_id, accessToken, refreshToken, accessExpiresAt: row.access_expires_at };
    return { cfg: cfg(), conn, row, fetchImpl, log: d.log, save: async t => { await pool.query(`update money_connections set access_sealed=$1, refresh_sealed=$2, access_expires_at=$3, refresh_expires_at=$4, updated_at=now() where provider='quickbooks'`, [tokenSeal.seal(t.accessToken), tokenSeal.seal(t.refreshToken), t.accessExpiresAt, t.refreshExpiresAt]); } };
  }
  const failed = async e => { d.log?.warn?.({ quickbooks: true, status: e.status, intuit_tid: e.tid, code: e.code, err: String(e.message).slice(0, 300) }, 'QuickBooks error'); await pool.query(`update money_connections set last_error=$1, status=case when $2 then 'needs-reconnect' else status end, updated_at=now() where provider='quickbooks'`, [(String(e.message).slice(0, 260) + (e.tid ? ` (intuit_tid ${e.tid})` : '')).slice(0, 300), Boolean(e.refused)]).catch(() => {}); };
  app.get('/v1/money/quickbooks/status', { preHandler: pre }, async () => {
    const c = cfg(), row = await connRow();
    return { configured: c.ready, sealing: sealReady(), mode: c.mode, redirectUri: c.redirectUri, connected: Boolean(row && row.status === 'connected'), needsReconnect: Boolean(row && row.status === 'needs-reconnect'), company: row?.company || '', realmId: row?.realm_id || '', connectedAt: row?.connected_at || null, lastSyncAt: row?.last_sync_at || null, lastError: row?.last_error || '', refreshExpiresAt: row?.refresh_expires_at || null,
      payments: { requested: c.payments, granted: Boolean(row && row.status === 'connected' && String(row.scope || '').includes(PAYMENT_SCOPE)), needsReconnect: Boolean(c.payments && row && !String(row.scope || '').includes(PAYMENT_SCOPE)) } };
  });
  app.post('/v1/money/quickbooks/connect', { preHandler: pre }, async (req, reply) => {
    const c = cfg(); if (!c.ready) return bad(reply, 'QuickBooks is not set up: add QUICKBOOKS_CLIENT_ID and QUICKBOOKS_CLIENT_SECRET to the service', 503);
    if (!sealReady()) return bad(reply, 'Saved sign-ins cannot be kept safely: set SHOPIFY_TOKEN_KEY on the service first', 503);
    return { url: authUrl(c, signState(stateSecret, actorOf(req)), await endpoints(c, fetchImpl)), redirectUri: c.redirectUri };
  });
  // Intuit sends the person's browser back here. There is no bearer token on this request: the signed state says who began it, and that person must still be allowed into Money.
  app.get('/v1/money/quickbooks/callback', async (req, reply) => {
    const q = req.query || {}, back = (k, why = '') => reply.redirect(`${workUrl.replace(/\/$/, '')}/money?qb=${k}${why ? `&why=${encodeURIComponent(why)}` : ''}#settings`);
    const st = readState(stateSecret, q.state); if (!st) return back('error', 'That sign-in link expired. Press Connect QuickBooks again.');
    const u = (await pool.query('select id, email, role from users where id=$1', [st.u])).rows[0]; if (!u || u.role !== 'admin' || !moneyAllowed(u.email, env)) return back('error', 'Money is not open to that person.');
    if (q.error) return back('error', q.error === 'access_denied' ? 'QuickBooks sign-in was cancelled.' : 'QuickBooks did not finish the sign-in.');
    const c = cfg(); if (!c.ready || !sealReady() || !q.code || !q.realmId) return back('error', 'The sign-in came back without what we need. Try again.');
    try {
      const t = await exchangeCode(c, String(q.code), fetchImpl), ctx = { cfg: c, conn: { realmId: String(q.realmId), accessToken: t.accessToken, refreshToken: t.refreshToken, accessExpiresAt: t.accessExpiresAt }, fetchImpl }, info = await companyInfo(ctx);
      await pool.query(`insert into money_connections(provider,realm_id,company,mode,access_sealed,refresh_sealed,access_expires_at,refresh_expires_at,status,last_error,connected_by,connected_at,sync_cursor,last_sync_at,scope) values('quickbooks',$1,$2,$3,$4,$5,$6,$7,'connected','',$8,now(),null,null,$9)
        on conflict (provider) do update set realm_id=$1, company=$2, mode=$3, access_sealed=$4, refresh_sealed=$5, access_expires_at=$6, refresh_expires_at=$7, status='connected', last_error='', connected_by=$8, connected_at=now(), sync_cursor=null, last_sync_at=null, scope=$9, updated_at=now()`,
        [String(q.realmId), info.name, c.mode, tokenSeal.seal(t.accessToken), tokenSeal.seal(t.refreshToken), t.accessExpiresAt, t.refreshExpiresAt, u.id, c.payments ? `${SCOPE} ${PAYMENT_SCOPE}` : SCOPE]);
      return back('connected');
    } catch (e) { return back('error', e.message); }
  });
  app.post('/v1/money/quickbooks/test', { preHandler: pre }, async (req, reply) => {
    const ctx = await qbContext(); if (!ctx) return bad(reply, cfg().ready ? 'QuickBooks is not connected yet: press Connect QuickBooks' : 'QuickBooks is not set up: add QUICKBOOKS_CLIENT_ID and QUICKBOOKS_CLIENT_SECRET', 409);
    const t0 = Date.now();
    try { const info = await companyInfo(ctx); await pool.query(`update money_connections set company=$1, last_error='', updated_at=now() where provider='quickbooks'`, [info.name || ctx.row.company]); return { ok: true, company: info.name, country: info.country, mode: ctx.cfg.mode, realmId: ctx.conn.realmId, ms: Date.now() - t0 }; }
    catch (e) { await failed(e); return bad(reply, e.message, 502); }
  });
  app.post('/v1/money/quickbooks/disconnect', { preHandler: pre }, async () => {
    const ctx = await qbContext(); if (ctx) await revoke(ctx.cfg, ctx.conn.refreshToken, fetchImpl);
    await pool.query(`delete from money_connections where provider='quickbooks'`); return { ok: true };
  });
  // Make the invoice in QuickBooks and remember where it is (and its online pay page for software work). → what QuickBooks answered.
  async function pushAndSave(ctx, cur, { send = false } = {}) {
    const r = await pushInvoice(ctx, { ...cur, issued_on: iso(cur.issued_on), due_on: iso(cur.due_on) }, { send, onlinePayments: (await getSetting('moneyPayment').catch(() => null))?.onlinePayments !== false });
    await pool.query(`update money_invoices set qb_id=$2, qb_doc_number=$3, qb_sync_token=$4, qb_link=$5, qb_synced_at=now(), status=case when status in ('draft','unrecorded') then 'sent' else status end, sent_at=coalesce(sent_at, now()), updated_at=now() where id=$1`, [cur.id, r.id, r.docNumber || cur.number, r.syncToken, `${ctx.cfg.appOrigin}/app/invoice?txnId=${encodeURIComponent(r.id)}`]);
    if (cur.work_kind === 'software' && !cur.pay_url) { try { const url = await invoiceLink(ctx, r.id); if (url) await pool.query(`update money_invoices set pay_url=$2, pay_channel='quickbooks' where id=$1`, [cur.id, url]); } catch { /* the payment link can be asked for from the invoice */ } }
    return r;
  }
  // A payment taken through QuickBooks Payments (autopay.js): put it against the invoice in QuickBooks so the books agree with the bank, then in our ledger once, and close the invoice when nothing is owed.
  // The ledger row carries the same key the payment sync uses, so reading the payment back from QuickBooks later never counts it twice.
  async function bookAutopay(ctx, inv, { customerId, amountCents, method, reference, paidOn, note = '' }) {
    const p = await qbRecordPayment(ctx, { customerId, invoiceId: inv.qb_id, amountCents, paidOn, reference, note });
    await pool.query(`insert into money_payments(invoice_id, source, method, company, amount_cents, currency, paid_on, reference, note, qb_id) values($1,'quickbooks',$2,$3,$4,$5,$6,$7,$8,$9) on conflict (qb_id) where qb_id is not null do nothing`,
      [inv.id, method, inv.company, amountCents, inv.currency, paidOn, reference, note, `${p.id}:${inv.qb_id}`]);
    const after = await one(inv.id); if (after && after.status !== 'paid' && after.status !== 'void' && rawOwed(after) === 0) await pool.query(`update money_invoices set status='paid', paid_at=now(), updated_at=now() where id=$1`, [inv.id]);
    await onChange('quickbooks', inv.id);
    return { qbPaymentId: p.id };
  }
  // Make (and optionally email) one invoice in QuickBooks. An invoice already there is not made twice.
  app.post('/v1/money/invoices/:id/quickbooks', { preHandler: pre }, async (req, reply) => {
    if (!needId(req, reply)) return; const cur = await one(req.params.id); if (!cur) return bad(reply, 'Not found', 404);
    if (cur.qb_id) return bad(reply, `This invoice is already in QuickBooks (${cur.qb_doc_number || cur.qb_id})`, 409);
    if (['void', 'paid'].includes(cur.status)) return bad(reply, `A ${cur.status} invoice is not sent to QuickBooks`, 409);
    const send = req.body?.send === true; if (send && !cur.contact_email) return bad(reply, 'Add their email to the invoice first, so QuickBooks knows where to send it');
    const ctx = await qbContext(); if (!ctx) return bad(reply, 'QuickBooks is not connected yet. Connect it in Money → Settings.', 409);
    try {
      const r = await pushAndSave(ctx, cur, { send });
      await onChange('quickbooks', cur.id); return reply.code(201).send({ invoice: view(await one(cur.id)), emailed: r.emailed, customerCreated: r.customerCreated });
    } catch (e) { await failed(e); return bad(reply, e.message, 502); }
  });
  // ---------- start an invoice from a won deal or a project ----------
  // Won deals (not yet billed first) and the live projects, each with the invoice numbers already made for it.
  app.get('/v1/money/sources', { preHandler: pre }, async () => {
    const deals = (await pool.query(`select d.id, d.title, d.value_cents, d.closed_at, d.updated_at, co.name company, ct.name contact_name, ct.email contact_email,
        coalesce((select array_agg(i.number order by i.created_at) from money_invoices i where i.deal_id=d.id and i.status<>'void'), '{}') numbers
      from sales_deals d left join sales_companies co on co.id=d.company_id left join sales_contacts ct on ct.id=d.contact_id where d.stage='won'
      order by (exists(select 1 from money_invoices i where i.deal_id=d.id and i.status<>'void')), coalesce(d.closed_at, d.updated_at) desc limit 100`)).rows;
    const projects = (await pool.query(`select p.id, p.name, p.kind, c.name client_name, coalesce((select array_agg(i.number order by i.created_at) from money_invoices i where i.project_id=p.id and i.status<>'void'), '{}') numbers
      from projects p join clients c on c.id=p.client_id where p.archived_at is null and p.status not in ('archive','archived') order by c.name, p.name limit 300`)).rows;
    return { deals: deals.map(r => ({ id: r.id, title: r.title, company: r.company || r.contact_name || '', contactName: r.contact_name || '', valueCents: Number(r.value_cents), closedAt: r.closed_at || r.updated_at, invoices: r.numbers })),
      projects: projects.map(r => ({ id: r.id, name: r.name, kind: r.kind === 'software' ? 'software' : 'product', client: r.client_name, invoices: r.numbers })) };
  });
  // The invoice to start from (filled in, not saved): the editor opens on it and Save draft makes it.
  app.get('/v1/money/draft', { preHandler: pre }, async (req, reply) => {
    const dealId = String(req.query?.deal || ''), projectId = String(req.query?.project || '');
    if (dealId) {
      if (!UUID.test(dealId)) return bad(reply, 'Not found', 404);
      const r = (await pool.query(`select d.id, d.title, d.value_cents, d.stage, co.name company, ct.name contact_name, ct.email contact_email, cl.name client_name, cl.contact_name client_contact, cl.contact_email client_email
        from sales_deals d left join sales_companies co on co.id=d.company_id left join sales_contacts ct on ct.id=d.contact_id left join clients cl on cl.id=ct.client_id where d.id=$1`, [dealId])).rows[0];
      if (!r) return bad(reply, 'That deal is not there', 404);
      const billed = (await pool.query(`select number from money_invoices where deal_id=$1 and status<>'void' order by created_at`, [dealId])).rows.map(x => x.number);
      return { draft: { dealId: r.id, company: r.company || r.client_name || r.contact_name || '', contactName: r.contact_name || r.client_contact || '', contactEmail: r.contact_email || r.client_email || '',
        lines: [{ description: r.title, qty: 1, rateCents: Number(r.value_cents) || null }], notes: '' }, billed, stage: r.stage };
    }
    if (projectId) {
      if (!UUID.test(projectId)) return bad(reply, 'Not found', 404);
      const r = (await pool.query('select p.id, p.name, p.kind, c.name client_name, c.contact_name, c.contact_email from projects p join clients c on c.id=p.client_id where p.id=$1', [projectId])).rows[0];
      if (!r) return bad(reply, 'That project is not there', 404);
      const billed = (await pool.query(`select number from money_invoices where project_id=$1 and status<>'void' order by created_at`, [projectId])).rows.map(x => x.number);
      return { draft: { projectId: r.id, workKind: r.kind === 'software' ? 'software' : 'product', company: r.client_name, contactName: r.contact_name || '', contactEmail: r.contact_email || '', lines: [{ description: r.name, qty: 1, rateCents: null }], notes: '' }, billed };
    }
    return bad(reply, 'Say which deal or project to start from');
  });
  // ---------- the payment link: Shopify for product development, QuickBooks for software development ----------
  app.get('/v1/money/projects', { preHandler: pre }, async req => {
    const q = clip(req.query?.q, 60).toLowerCase();
    const rows = (await pool.query(`select p.id, p.name, p.kind, c.name client_name, c.id client_id from projects p join clients c on c.id=p.client_id where p.archived_at is null and p.status not in ('archive','archived') order by c.name, p.name limit 600`)).rows;
    return { projects: rows.filter(r => !q || `${r.name} ${r.client_name}`.toLowerCase().includes(q)).map(r => ({ id: r.id, name: r.name, kind: r.kind === 'software' ? 'software' : 'product', client: r.client_name, clientId: r.client_id })).slice(0, 200) };
  });
  app.post('/v1/money/invoices/:id/pay-link', { preHandler: pre }, async (req, reply) => {
    if (!needId(req, reply)) return; const cur = await one(req.params.id); if (!cur) return bad(reply, 'Not found', 404);
    if (['paid', 'void'].includes(cur.status)) return bad(reply, `A ${cur.status} invoice needs no payment link`, 409);
    if (cur.pay_url && req.body?.refresh !== true) return { invoice: view(cur), made: false };
    const channel = payChannelOf(cur.pay_with, cur.work_kind);
    if (!channel) return bad(reply, 'Choose how the client pays (our pay page, QuickBooks or Shopify), or say what kind of work this is: product development pays through Shopify, software development through QuickBooks', 409);
    if (channel === 'stripe') {
      if (!stripe.embedded()) return bad(reply, 'Stripe is not set up for invoices: add STRIPE_SECRET_KEY and STRIPE_PUBLISHABLE_KEY to the service', 409);
      await pool.query(`update money_invoices set pay_url=$2, pay_channel='stripe', status=case when status in ('draft','unrecorded') then 'sent' else status end, sent_at=coalesce(sent_at, now()), updated_at=now() where id=$1`, [cur.id, `${hubUrl}/pay/${payToken(cur.id)}`]);
      await onChange('pay-link', cur.id); return reply.code(201).send({ invoice: view(await one(cur.id)), made: true });
    }
    const balance = rawOwed(cur), due = cur.due_now_cents == null ? balance : Math.min(Number(cur.due_now_cents), balance);
    if (due <= 0) return bad(reply, 'Nothing is owed on this invoice', 409);
    try {
      if (channel === 'quickbooks') {
        const ctx = await qbContext(); if (!ctx) return bad(reply, 'This invoice is paid through QuickBooks, and it is not connected. Connect it in Money → Settings.', 409);
        if (!cur.contact_email) return bad(reply, 'Add the client\'s email to the invoice first: QuickBooks only gives a payment link to an invoice it can email', 409);
        let qbId = cur.qb_id;
        if (!qbId) {
          const r = await pushInvoice(ctx, { ...cur, issued_on: iso(cur.issued_on), due_on: iso(cur.due_on) }, { send: false, onlinePayments: true });
          qbId = r.id; await pool.query(`update money_invoices set qb_id=$2, qb_doc_number=$3, qb_sync_token=$4, qb_link=$5, qb_synced_at=now(), status=case when status in ('draft','unrecorded') then 'sent' else status end, sent_at=coalesce(sent_at, now()), updated_at=now() where id=$1`, [cur.id, r.id, r.docNumber || cur.number, r.syncToken, `${ctx.cfg.appOrigin}/app/invoice?txnId=${r.id}`]);
        }
        const url = await invoiceLink(ctx, qbId);
        if (!url) return bad(reply, 'QuickBooks gave no payment link. Online payments must be on for the invoice (Money → Settings) and QuickBooks Payments turned on in your books.', 409);
        await pool.query(`update money_invoices set pay_url=$2, pay_channel='quickbooks', updated_at=now() where id=$1`, [cur.id, url]);
      } else {
        if (!shopifyInvoiceLink) return bad(reply, 'Shopify is not set up for payment links', 409);
        const r = await shopifyInvoiceLink({ title: `Invoice ${cur.number}: ${cur.company}`, amountCents: due, currency: cur.currency, email: cur.contact_email, note: `Future Basics invoice ${cur.number}`, number: cur.number });
        await pool.query(`update money_invoices set pay_url=$2, pay_channel='shopify', shopify_draft_id=$3, status=case when status in ('draft','unrecorded') then 'sent' else status end, sent_at=coalesce(sent_at, now()), updated_at=now() where id=$1`, [cur.id, r.url, r.draftId || '']);
      }
    } catch (e) { if (channel === 'quickbooks') await failed(e); return bad(reply, e.message || 'The payment link could not be made', 502); }
    await onChange('pay-link', cur.id); return reply.code(201).send({ invoice: view(await one(cur.id)), made: true });
  });
  // A Shopify payment link whose checkout has been paid: record the payment once and settle the invoice.
  async function syncShopifyLinks() {
    if (!shopifyDraftStatus) return { checked: 0, added: 0 };
    const rows = (await pool.query(`${SELECT} where i.pay_channel='shopify' and i.shopify_draft_id<>'' and i.status not in ('paid','void') order by i.created_at limit 50`)).rows; let added = 0;
    for (const r of rows) {
      try {
        const d = await shopifyDraftStatus(r.shopify_draft_id); if (!d?.paid) continue;
        const ref = `shopify:${r.shopify_draft_id}`; if ((await pool.query('select 1 from money_payments where invoice_id=$1 and reference=$2', [r.id, ref])).rowCount) continue;
        const owed = rawOwed(r), amount = d.amountCents && d.amountCents > 0 ? Math.min(d.amountCents, owed) : owed;
        const paidOn = iso(d.paidAt) || today();
        await recordPayment(r, { amountCents: amount, paidOn, method: 'shopify', reference: ref, note: `Paid through the Shopify link${d.orderName ? ` (${d.orderName})` : ''}`, source: 'shopify', by: null }); added++;
        // the client's receipt with its PDF, as a payment on our pay page gets one: Shopify's own order email has neither our letterhead nor the invoice.
        // Only for a payment from the last few days, so a link paid long ago and found late does not mail a receipt out of the blue.
        if (sendHubEmail && paidOn >= iso(new Date(Date.now() - 4 * 86400000))) try {
          const rc = await receiptFor(r.id, { relabel: { [ref]: d.orderName ? `Shopify order ${d.orderName}` : 'Shopify checkout' } });
          if (rc && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rc.to)) { const sent = await sendHubEmail({ to: rc.to, subject: rc.email.subject, html: hubEmailShell('Payment received', rc.email.body), attachments: [{ filename: rc.email.filename, content: rc.pdf }] }).catch(() => false); if (sent) await receiptSent(r.id, rc.to); }
        } catch (e) { log.warn?.({ money: true, err: String(e.message).slice(0, 200) }, 'the receipt for a Shopify payment was not sent'); }
      } catch (e) { log.warn?.({ err: e.message, invoiceId: r.id }, 'Shopify payment link not checked'); }
    }
    return { checked: rows.length, added };
  }
  app.post('/v1/money/shopify-links/sync', { preHandler: pre }, async () => ({ ok: true, ...(await syncShopifyLinks()) }));
  // Read payments QuickBooks has recorded and match them to our invoices (by the QuickBooks invoice id). Safe to run again: each payment is kept once.
  async function syncQuickBooks() {
    const ctx = await qbContext(); if (!ctx) return { skipped: 'not connected', added: 0 };
    const since = ctx.row.sync_cursor ? new Date(ctx.row.sync_cursor) : new Date(Date.now() - 90 * 86400000), startedAt = new Date(), connectedOn = iso(ctx.row.connected_at);
    try {
      let added = 0, kept = 0; const list = await paymentsSince(ctx, since.toISOString().replace(/\.\d+Z$/, '-00:00'));
      for (const p of list) for (const a of p.applied) {
        const inv = (await pool.query('select * from money_invoices where qb_id=$1', [a.invoiceId])).rows[0];
        if (!inv && p.paidOn < connectedOn) continue; // money QuickBooks took before we were connected, for invoices we never made: leave it out of our ledger
        const r = await pool.query(`insert into money_payments(invoice_id, source, method, company, amount_cents, currency, paid_on, reference, note, qb_id) values($1,'quickbooks',$2,$3,$4,$5,$6,$7,$8,$9) on conflict (qb_id) where qb_id is not null do nothing`,
          [inv?.id || null, methodOf(p.method), inv?.company || p.customer, a.amountCents, inv?.currency || 'USD', p.paidOn || iso(new Date()), p.reference, inv ? '' : `QuickBooks invoice ${a.invoiceId}`, `${p.id}:${a.invoiceId}`]);
        if (r.rowCount) { added++; if (inv) { const after = await one(inv.id); if (after && after.status !== 'paid' && after.status !== 'void' && rawOwed(after) === 0) await pool.query(`update money_invoices set status='paid', paid_at=now(), updated_at=now() where id=$1`, [inv.id]); await autoReceipt(inv.id, p.paidOn).catch(() => false); } } else kept++;
      }
      await pool.query(`update money_connections set last_sync_at=now(), sync_cursor=$1, last_error='', updated_at=now() where provider='quickbooks'`, [new Date(startedAt.getTime() - 5 * 60_000)]);
      return { added, kept, seen: list.length };
    } catch (e) { await failed(e); throw e; }
  }
  app.post('/v1/money/quickbooks/sync', { preHandler: pre }, async (req, reply) => {
    if (!(await connRow())) return bad(reply, 'QuickBooks is not connected yet', 409);
    try { return { ok: true, ...(await syncQuickBooks()) }; } catch (e) { return bad(reply, e.message, 502); }
  });
  void log;

  // ---------- an invoice paid on our own pay page (pay.html), through Stripe ----------
  // The invoice's link is /pay/<id>.<signature>: anyone with it can see what is owed and pay it, and nothing else. The page shows the invoice,
  // Apple Pay (Google Pay on Android and Chrome) first, and the card or bank form behind "More payment options". Stripe takes the money; here it is
  // recorded once against the invoice, put in QuickBooks when connected, and the client is emailed the receipt with its PDF.
  function payToken(id) { return `${id}.${createHmac('sha256', String(stateSecret)).update(`invoice-pay:${id}`).digest('base64url').slice(0, 32)}`; }
  async function byPayToken(req, reply) {
    const [id, sig] = String(req.params.token || '').split('.'), want = UUID.test(id || '') ? payToken(id).split('.')[1] : '';
    if (!want || !sig || sig.length !== want.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(want))) { bad(reply, 'This payment link is not valid. Ask us for a new one.', 404); return null; }
    const r = await one(id); if (!r) { bad(reply, 'This invoice is no longer open. Ask us for a new link.', 404); return null; }
    return r;
  }
  const hits = new Map();
  const slow = (key, limit) => { const now = Date.now(), h = (hits.get(key) || []).filter(t => now - t < 3600_000); h.push(now); hits.set(key, h); if (hits.size > 5000) hits.clear(); return h.length > limit; };
  const dueNow = r => { const owed = rawOwed(r); return r.due_now_cents == null ? owed : Math.min(Number(r.due_now_cents), owed); };
  const PAY_CSP = () => `upgrade-insecure-requests; default-src 'self'; script-src 'self' 'unsafe-inline'${stripe.publishableKey() ? ' https://js.stripe.com https://*.js.stripe.com' : ''}; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob: https:; connect-src 'self'${stripe.publishableKey() ? ' https://api.stripe.com https://*.stripe.com' : ''}${stripe.publishableKey() ? '; frame-src https://js.stripe.com https://*.js.stripe.com https://hooks.stripe.com https://*.stripe.com' : ''}; frame-ancestors 'none'; base-uri 'self'; form-action 'self'`;
  app.get('/pay/:token', (_req, reply) => reply.header('cache-control', 'no-store, max-age=0').header('referrer-policy', 'no-referrer').header('content-security-policy', PAY_CSP())
    .header('permissions-policy', `camera=(), microphone=(), geolocation=()${stripe.publishableKey() ? ', payment=(self "https://js.stripe.com" "https://*.js.stripe.com")' : ''}`).type('text/html').send(readFileSync(new URL('./pay.html', import.meta.url), 'utf8')));
  const publicInvoice = async r => {
    const st = invoiceState({ ...r, due_on: iso(r.due_on) }, Number(r.paid_cents), today()), open = r.pay_channel === 'stripe' && !['paid', 'void', 'draft'].includes(r.status) && dueNow(r) > 0;
    let pending = false; if (open && r.stripe_pi) { try { pending = (await stripe.readPayment(r.stripe_pi)).status === 'pending'; } catch { /* asked again on the next visit */ } }
    if (open && !pending && stripe.embedded()) stripe.registerDomain(new URL(hubUrl).host).catch(() => {}); // Apple Pay shows only on a domain Stripe knows
    return { number: r.number, company: r.company, contactName: r.contact_name, issuedOn: iso(r.issued_on), dueOn: iso(r.due_on), terms: r.terms, currency: r.currency || 'USD', status: r.status === 'void' ? 'void' : st.state, overdue: st.overdue,
      lines: (r.lines || []).map(l => ({ description: l.description, qty: Number(l.qty), rateCents: Number(l.rateCents), amountCents: Math.round(Number(l.qty) * Number(l.rateCents)) })), subtotalCents: Number(r.subtotal_cents), taxCents: Number(r.tax_cents), taxRatePct: Number(r.tax_rate),
      totalCents: Number(r.total_cents), credits: r.credits || [], paidCents: Number(r.paid_cents), dueNowCents: dueNow(r), dueNowLabel: r.due_now_label || 'Total due', notes: r.notes || '', instructions: await instructions(),
      pay: { open: open && !pending, pending, channel: r.pay_channel || '', otherUrl: r.pay_channel && r.pay_channel !== 'stripe' ? r.pay_url : '', publishableKey: open ? stripe.publishableKey() || null : null, testMode: !stripe.live() }, receipt: Number(r.paid_cents) > 0 };
  };
  app.get('/v1/public/invoices/:token', async (req, reply) => {
    if (slow(`inv-view:${req.ip}`, 300)) return bad(reply, 'Too many tries from here. Please wait a few minutes.', 429);
    const r = await byPayToken(req, reply); if (!r) return; return reply.header('cache-control', 'no-store').send(await publicInvoice(r));
  });
  app.get('/v1/public/invoices/:token/pdf', async (req, reply) => {
    const r = await byPayToken(req, reply); if (!r) return; const st = invoiceState({ ...r, due_on: iso(r.due_on) }, Number(r.paid_cents), today());
    const buf = await moneyInvoicePdf({ ...r, issued_on: iso(r.issued_on), due_on: iso(r.due_on), pay_url: ['paid', 'void'].includes(r.status) ? '' : r.pay_url }, { instructions: await instructions() }, st);
    return reply.type('application/pdf').header('cache-control', 'no-store').header('content-disposition', disposition(pdfName(r.company, `Invoice ${r.number}`), { inline: req.query?.dl !== '1' })).send(buf);
  });
  app.get('/v1/public/invoices/:token/receipt.pdf', async (req, reply) => {
    const r = await byPayToken(req, reply); if (!r) return; if (!(Number(r.paid_cents) > 0)) return bad(reply, 'Nothing has been paid on this invoice yet', 409);
    const input = await receiptInput(r); return reply.type('application/pdf').header('cache-control', 'no-store').header('content-disposition', disposition(receiptEmail(input).filename, { inline: req.query?.dl !== '1' })).send(await receiptPdf(input));
  });
  // The page asks for a payment for what is due now. One PaymentIntent per invoice is kept (stripe_pi) and reused while it is still open,
  // so pressing twice or coming back later never makes a second charge; a bank payment already on its way is not started again.
  app.post('/v1/public/invoices/:token/payment-intent', async (req, reply) => {
    if (slow(`inv-pay:${req.ip}`, 40)) return bad(reply, 'Too many tries from here. Please wait a few minutes.', 429);
    const r = await byPayToken(req, reply); if (!r) return;
    if (r.pay_channel !== 'stripe') return bad(reply, 'This invoice is paid another way: use the link on the invoice', 409);
    if (['paid', 'void', 'draft'].includes(r.status) || dueNow(r) <= 0) return bad(reply, 'Nothing is owed on this invoice', 409);
    if (!stripe.embedded()) return bad(reply, 'Online payment is not available just yet. Please use the payment details on the invoice.', 503);
    const amount = dueNow(r);
    try {
      if (r.stripe_pi) {
        const was = await stripe.readPayment(r.stripe_pi);
        if (was.status === 'pending') return bad(reply, 'Your bank payment is already on its way. We email your receipt when it clears.', 409);
        if (was.status === 'succeeded') { await settle(r, was); return bad(reply, 'This invoice has just been paid. Refresh the page for your receipt.', 409); }
        if (was.raw.startsWith('requires_') && was.metadata?.invoice === r.id) {
          const same = was.amountCents === amount ? was : await stripe.updatePaymentAmount(was.id, amount);
          return { clientSecret: same.clientSecret || was.clientSecret, amountCents: amount };
        }
      }
      const cust = await stripe.ensureCustomer({ id: r.stripe_customer_id || '', email: r.contact_email || '', name: r.contact_name || r.company, metadata: { company: String(r.company || '').slice(0, 200) } });
      const pi = await stripe.startPayment({ amountCents: amount, currency: r.currency || 'USD', customerId: cust.id, description: `Future Basics invoice ${r.number}`, metadata: { invoice: r.id, number: String(r.number) }, idempotencyKey: `fb-inv-${r.id}-${amount}-${Number(r.paid_cents)}-${Date.now() >> 16}` });
      await pool.query('update money_invoices set stripe_pi=$2, stripe_customer_id=$3, updated_at=now() where id=$1', [r.id, pi.id, cust.id]);
      return { clientSecret: pi.clientSecret, amountCents: amount };
    } catch (e) { log.warn?.({ money: true, err: String(e.message).slice(0, 200) }, 'starting an invoice payment failed'); return bad(reply, 'The payment could not be started. Try again in a minute.', 502); }
  });
  app.post('/v1/public/invoices/:token/complete', async (req, reply) => {
    if (slow(`inv-done:${req.ip}`, 60)) return bad(reply, 'Too many tries from here. Please wait a few minutes.', 429);
    const r = await byPayToken(req, reply); if (!r) return; const piId = String(req.body?.paymentIntentId || '');
    if (!/^pi_\w{1,200}$/.test(piId)) return bad(reply, 'The payment form did not say what happened. Try again.');
    let pi; try { pi = await stripe.readPayment(piId); } catch { return bad(reply, 'Could not confirm the payment just yet. Refresh this page in a minute.', 502); }
    if (pi.metadata?.invoice !== r.id) return bad(reply, 'This payment belongs to a different invoice', 403);
    const out = await settle(r, pi); if (out.error) return bad(reply, out.error, out.status || 409);
    return { ok: true, ...out, invoice: await publicInvoice(await one(r.id)) };
  });
  // Stripe said what happened: record a payment that succeeded (the bank payments that settle days later come this way), once.
  async function settle(r, pi) {
    if (pi.status === 'pending') { await pool.query('update money_invoices set stripe_pi=$2 where id=$1', [r.id, pi.id]); return { pending: true, message: 'Your bank payment is on its way. It takes a few business days to clear, and we email your receipt when it does.' }; }
    if (pi.status !== 'succeeded') return { error: pi.reason || 'The payment did not go through. Try again, or use another card.', status: 402 };
    const label = pi.instrument?.label || 'Stripe', method = pi.instrument?.kind === 'bank' ? 'ach' : 'card', paidOn = today();
    const ins = await pool.query(`insert into money_payments(invoice_id, source, method, company, amount_cents, currency, paid_on, reference, note) select $1,'stripe',$2,$3,$4,$5,$6,$7,$8 where not exists (select 1 from money_payments where source='stripe' and reference=$7) returning id`,
      [r.id, method, r.company, pi.amountCents, pi.currency || r.currency || 'USD', paidOn, pi.id, `Paid online through Stripe (${label})`]);
    if (!ins.rowCount) return { already: true };
    const after = await one(r.id); if (after && after.status !== 'paid' && after.status !== 'void' && rawOwed(after) === 0) await pool.query(`update money_invoices set status='paid', paid_at=now(), updated_at=now() where id=$1`, [r.id]);
    await pool.query(`update money_invoices set stripe_pi='' where id=$1 and stripe_pi=$2`, [r.id, pi.id]);
    // the books: the invoice and the payment go into QuickBooks when it is connected (the payment sync then knows it by the same key and never counts it twice)
    try {
      const ctx = await qbContext();
      if (ctx) {
        let inv = await one(r.id); if (!inv.qb_id) { await pushAndSave(ctx, inv); inv = await one(r.id); }
        const cust = await qbEnsureCustomer(ctx, { company: inv.company, contact_name: inv.contact_name, contact_email: inv.contact_email, address: inv.address });
        const p = await qbRecordPayment(ctx, { customerId: cust.id, invoiceId: inv.qb_id, amountCents: pi.amountCents, paidOn, reference: pi.id.slice(0, 21), note: `Paid online through Stripe (${label}), invoice ${inv.number}` });
        await pool.query('update money_payments set qb_id=$2 where id=$1', [ins.rows[0].id, `${p.id}:${inv.qb_id}`]);
      }
    } catch (e) { await pool.query(`update money_payments set note=note || ' (not in QuickBooks yet: record it there)' where id=$1`, [ins.rows[0].id]); log.warn?.({ money: true, err: String(e.message).slice(0, 200) }, 'a Stripe invoice payment could not be put in QuickBooks'); }
    // the client's receipt, with its PDF
    try {
      const rc = await receiptFor(r.id, { relabel: { [pi.id]: label } });
      if (rc && sendHubEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rc.to)) { const sent = await sendHubEmail({ to: rc.to, subject: rc.email.subject, html: hubEmailShell('Payment received', rc.email.body), attachments: [{ filename: rc.email.filename, content: rc.pdf }] }).catch(() => false); if (sent) await receiptSent(r.id, rc.to); }
    } catch (e) { log.warn?.({ money: true, err: String(e.message).slice(0, 200) }, 'the receipt for a Stripe invoice payment was not sent'); }
    await onChange('paid', r.id);
    return { paid: true, method: label };
  }
  async function stripeInvoiceEvent(evt) {
    const o = evt?.data?.object || {}, id = o.metadata?.invoice; if (!UUID.test(String(id || '')) || !String(evt?.type || '').startsWith('payment_intent.')) return { ignored: 'not an invoice payment' };
    const r = await one(id); if (!r) return { ignored: 'unknown invoice' };
    const out = await settle(r, await stripe.readPayment(o.id)); return { invoice: r.number, ...(out.paid ? { paid: true } : out.pending ? { pending: true } : out.already ? { already: true } : { declined: true }) };
  }

  // ---------- the ledger and the overview ----------
  async function ledger(limit = 400) {
    const mine = (await pool.query(`select p.id, p.source, p.method, coalesce((select c.name from clients c where c.id=i.client_id), p.company) company, p.amount_cents, p.currency, p.paid_on, p.reference, p.note, i.number invoice_number from money_payments p left join money_invoices i on i.id=p.invoice_id order by p.paid_on desc, p.created_at desc limit $1`, [limit])).rows
      .map(r => ({ id: r.id, source: r.source, method: r.method, company: r.company, amountCents: Number(r.amount_cents), currency: r.currency, paidOn: iso(r.paid_on), reference: r.reference, note: r.note, invoice: r.invoice_number || '' }));
    const shop = (await pool.query(`select py.id, py.kind, py.title, py.amount_cents, py.currency, py.paid_at, py.shopify_order_name, c.name client_name from payments py left join clients c on c.id=py.client_id order by py.paid_at desc limit $1`, [limit]).catch(() => ({ rows: [] }))).rows
      .map(r => ({ id: `shopify:${r.id}`, source: 'shopify', method: 'shopify', company: r.client_name || '', amountCents: Number(r.amount_cents), currency: r.currency || 'USD', paidOn: iso(r.paid_at), reference: r.shopify_order_name || '', note: r.title || r.kind || '', invoice: '' }));
    return [...mine, ...shop].sort((a, b) => String(b.paidOn).localeCompare(String(a.paidOn)));
  }
  // ---------- a won deal and what already paid it (src/deal-money.js) ----------
  // { invoiceId } or { paymentId } (a store order), with remove: true to take the match off. A link only: nothing about the money changes,
  // so a paid invoice can be matched. The deal's timeline in Sales says what was matched.
  app.post('/v1/money/deals/:id/match', { preHandler: pre }, async (req, reply) => {
    if (!needId(req, reply)) return; const b = req.body || {};
    const r = await matchDeal(pool, { dealId: req.params.id, invoiceId: b.invoiceId || null, paymentId: b.paymentId || null, remove: b.remove === true });
    if (r.error) return bad(reply, r.error, r.status);
    if (r.deal.contact_id) await pool.query(`insert into sales_activities(contact_id,deal_id,kind,text,meta,actor_id) values($1,$2,'system',$3,$4::jsonb,$5)`,
      [r.deal.contact_id, r.deal.id, r.what ? `${b.remove === true ? 'No longer matched to' : 'Matched to'} ${r.what} (${(r.amountCents / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' })}) in Money` : '', JSON.stringify({ match: { invoiceId: b.invoiceId || null, paymentId: b.paymentId || null, remove: b.remove === true } }), actorOf(req)]).catch(e => log.warn?.({ err: e.message }, 'deal match not logged'));
    return { ok: true, matched: b.remove !== true, what: r.what };
  });
  app.get('/v1/money/payments', { preHandler: pre }, async req => {
    const q = req.query || {}, text = clip(q.q, 80).toLowerCase(), src = String(q.source || ''); const all = await ledger();
    const rows = all.filter(r => (!src || r.source === src) && (!text || `${r.company} ${r.reference} ${r.note} ${r.invoice}`.toLowerCase().includes(text)));
    return { payments: rows.slice(0, 300), totalCents: rows.reduce((a, r) => a + r.amountCents, 0), count: rows.length };
  });
  app.get('/v1/money/overview', { preHandler: pre }, async () => {
    const t = today(), invs = (await pool.query(`${SELECT}`)).rows.map(view), all = await ledger(2000);
    const since = n => { const x = new Date(); x.setUTCDate(x.getUTCDate() - n); return x.toISOString().slice(0, 10); };
    const within = n => all.filter(r => r.paidOn >= since(n)), sum = rows => rows.reduce((a, r) => a + r.amountCents, 0);
    const open = invs.filter(i => ['open', 'part-paid', 'overdue'].includes(i.state)), late = open.filter(i => i.overdue);
    // won deals in the last year that nothing bills yet: no Money invoice (on the deal or on one of its contracts), no contract out, signed or
    // closed out, no accepted order quote with its Shopify checkout made, no product quote with a hub invoice, no store order matched to it.
    // The first few carry what looks like it already paid them (src/deal-money.js), so a deal billed outside the deal is matched, not billed twice.
    const toInvoice = (await pool.query(`select d.id, d.title, d.value_cents, coalesce(d.closed_at, d.updated_at) won_at, coalesce(co.name, ct.name, '') company from sales_deals d left join sales_companies co on co.id=d.company_id left join sales_contacts ct on ct.id=d.contact_id
      where d.stage='won' and coalesce(d.closed_at, d.updated_at) > now() - interval '365 days'
        and not exists (select 1 from money_invoices i where (i.deal_id=d.id or i.contract_id in (select k.id from contracts k where k.deal_id=d.id)) and i.status<>'void')
        and not exists (select 1 from contracts k where k.deal_id=d.id and k.status in ('sent','signed_by_client','executed','closed'))
        and not exists (select 1 from order_quotes q where q.deal_id=d.id and q.status='accepted' and (q.shopify_draft_order_id is not null or coalesce(q.pay_url,'')<>''))
        and not exists (select 1 from quotes pq where pq.deal_id=d.id and (pq.shopify_draft_order_id is not null or exists (select 1 from invoices hi where hi.quote_id=pq.id and hi.status<>'void')))
        and not exists (select 1 from payments py where py.deal_id=d.id)
        order by won_at desc limit 50`).catch(() => pool.query(`select d.id, d.title, d.value_cents, coalesce(d.closed_at, d.updated_at) won_at, coalesce(co.name, ct.name, '') company from sales_deals d left join sales_companies co on co.id=d.company_id left join sales_contacts ct on ct.id=d.contact_id where d.stage='won' and coalesce(d.closed_at, d.updated_at) > now() - interval '365 days' and not exists (select 1 from money_invoices i where i.deal_id=d.id and i.status<>'void') order by won_at desc limit 50`))).rows
      .map(r => ({ id: r.id, title: r.title, company: r.company, valueCents: Number(r.value_cents), wonAt: r.won_at }));
    await Promise.all(toInvoice.slice(0, 6).map(async x => { x.candidates = await dealCandidates(pool, { id: x.id, value_cents: x.valueCents }).catch(e => { log.warn?.({ err: e.message, deal: x.id }, 'deal candidates not read'); return []; }); }));
    const contracts = await underContract(), stripeOn = ((await getSetting('autopayProcessor').catch(() => null))?.processor || env.AUTOPAY_PROCESSOR) === 'stripe';
    for (const k of contracts) k.processor = k.method === 'invoice' ? 'invoice' : stripeOn ? 'stripe' : 'quickbooks';
    const bySource = {}; for (const r of within(30)) bySource[r.source] = (bySource[r.source] || 0) + r.amountCents;
    // one row per client however an invoice spelled it ("Harbor Roofing" and "Harbor roofing" are one client): the first spelling seen names the row
    const byCompany = {}, spelled = {}; for (const r of within(90)) if (r.company) { const k = r.company.trim().toLowerCase().replace(/\s+/g, ' '); spelled[k] ||= r.company; byCompany[spelled[k]] = (byCompany[spelled[k]] || 0) + r.amountCents; }
    return { today: t, cashIn30: sum(within(30)), cashIn90: sum(within(90)), outstandingCents: open.reduce((a, i) => a + i.owedCents, 0), openCount: open.length, overdueCents: late.reduce((a, i) => a + i.owedCents, 0), overdueCount: late.length,
      aging: aging(open.map(i => ({ owedCents: i.owedCents, daysOverdue: i.daysOverdue })), t), bySource: Object.entries(bySource).map(([source, cents]) => ({ source, cents })).sort((a, b) => b.cents - a.cents),
      topClients90: Object.entries(byCompany).map(([company, cents]) => ({ company, cents })).sort((a, b) => b.cents - a.cents).slice(0, 6), lateInvoices: late.sort((a, b) => b.daysOverdue - a.daysOverdue).slice(0, 8),
      recent: invs.filter(i => i.status !== 'void').slice().sort((a, b) => String(b.issuedOn).localeCompare(String(a.issuedOn)) || String(b.number).localeCompare(String(a.number))).slice(0, 8), toInvoice, toInvoiceCount: toInvoice.length, toInvoiceCents: toInvoice.reduce((n, x) => n + x.valueCents, 0), unrecorded: invs.filter(i => i.state === 'unrecorded').length, drafts: invs.filter(i => i.state === 'draft').length,
      contracts, contractsCount: contracts.length, contractsCents: contracts.reduce((n, k) => n + k.toComeCents, 0), contractsSignedCents: contracts.filter(k => k.status === 'executed').reduce((n, k) => n + k.toComeCents, 0) };
  });
  // Contracts out for signature or signed, and what of each no sent invoice carries yet: the money that is coming. Each links to its contract, and to the invoices
  // drafted from it (money_invoices.contract_id). An invoice once sent counts in what is owed instead, so nothing is counted twice.
  async function underContract() {
    const rows = (await pool.query(`select c.id, c.number, c.title, c.status, c.total_cents, c.currency, c.sent_at, c.executed_at, c.invoices_at, c.content->'client'->>'company' company, c.content->'plan' plan, c.client_signature->>'method' signed_method,
        coalesce((select sum(${askedSql('i')}) from money_invoices i where i.contract_id=c.id and i.status not in ('void','draft')), 0)::bigint invoiced_cents,
        coalesce((select sum(p.amount_cents) from money_payments p join money_invoices i on i.id=p.invoice_id where i.contract_id=c.id and i.status<>'void'), 0)::bigint paid_cents,
        (select count(*) from money_invoices i where i.contract_id=c.id and i.status='draft')::int drafts
      from contracts c where c.status in ('sent','signed_by_client','executed') and (c.expires_at is null or c.expires_at > now() or c.status='executed') order by coalesce(c.executed_at, c.sent_at, c.created_at) desc limit 100`).catch(() => ({ rows: [] }))).rows;
    return rows.map(r => {
      const plan = r.plan || {}, method = plan.method === 'either' ? (['ach', 'card'].includes(r.signed_method) ? r.signed_method : 'either') : (plan.method || 'invoice'), total = Number(r.total_cents), invoiced = Number(r.invoiced_cents);
      const next = (Array.isArray(plan.installments) ? plan.installments : [])[0] || null;
      return { id: r.id, number: r.number, title: r.title, company: r.company || '', status: r.status, currency: r.currency || 'USD', totalCents: total, invoicedCents: invoiced, paidCents: Number(r.paid_cents), toComeCents: Math.max(0, total - invoiced),
        method, autopay: Boolean(plan.autopay), payments: Array.isArray(plan.installments) ? plan.installments.length : 0, first: next ? { label: next.label || '', amountCents: Number(next.amountCents) || 0, dueOn: next.dueOn || null, event: next.event || null } : null,
        invoicesDrafted: Boolean(r.invoices_at), draftInvoices: r.drafts, sentAt: r.sent_at, executedAt: r.executed_at };
    }).filter(k => k.toComeCents > 0);
  }

  // ---------- Shopify Payments payouts: what reached the bank, and what Shopify kept ----------
  const PAYOUT_STATE = 'moneyPayouts';
  const payoutState = async () => ({ lastSyncAt: null, lastAttemptAt: null, lastError: '', needsScope: false, noAccount: false, ...((await getSetting(PAYOUT_STATE).catch(() => null)) || {}) });
  async function syncPayouts() {
    if (!shopifyPayouts) return { ok: false, skipped: 'Shopify is not set up' };
    const prev = await payoutState(), at = new Date().toISOString(); let after = null, seen = 0, added = 0, noAccount = false;
    try {
      for (let page = 0; page < 8; page++) {
        const r = await shopifyPayouts({ after }); if (!r) return { ok: false, skipped: 'Shopify is not set up' };
        if (r.noAccount) { noAccount = true; break; }
        for (const n of r.nodes || []) {
          const p = payoutRow(n); if (!p.shopifyId || !p.issuedOn) continue; seen++;
          const res = await pool.query(`insert into money_payouts(shopify_id,issued_on,status,kind,currency,net_cents,gross_cents,charges_cents,refunds_cents,fee_cents) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
            on conflict (shopify_id) do update set issued_on=excluded.issued_on, status=excluded.status, kind=excluded.kind, currency=excluded.currency, net_cents=excluded.net_cents, gross_cents=excluded.gross_cents, charges_cents=excluded.charges_cents, refunds_cents=excluded.refunds_cents, fee_cents=excluded.fee_cents, synced_at=now()
            returning (xmax = 0) as inserted`, [p.shopifyId, p.issuedOn, p.status, p.kind, p.currency, p.netCents, p.grossCents, p.chargesCents, p.refundsCents, p.feeCents]);
          if (res.rows[0]?.inserted) added++;
        }
        if (!r.pageInfo?.hasNextPage) break; after = r.pageInfo.endCursor;
      }
      await setSetting(PAYOUT_STATE, { lastSyncAt: at, lastAttemptAt: at, lastError: '', needsScope: false, noAccount });
      return { ok: true, seen, added, noAccount };
    } catch (e) {
      const scope = needsScope(e.message), msg = scope ? `Shopify says this app cannot read payouts yet: add the read_shopify_payments_payouts access scope to the Shopify app and approve it. Shopify said: ${String(e.message).slice(0, 220)}` : String(e.message || 'Shopify did not answer').slice(0, 200);
      await setSetting(PAYOUT_STATE, { ...prev, lastAttemptAt: at, lastError: msg, needsScope: scope, noAccount: false });
      log.warn?.({ err: e.message }, 'Shopify payouts not read'); return { ok: false, error: msg, needsScope: scope };
    }
  }
  app.get('/v1/money/payouts', { preHandler: pre }, async () => {
    const rows = (await pool.query(`select shopify_id, issued_on, status, kind, currency, net_cents, gross_cents, charges_cents, refunds_cents, fee_cents from money_payouts order by issued_on desc, shopify_id desc limit 200`)).rows
      .map(r => ({ id: r.shopify_id, issuedOn: iso(r.issued_on), status: r.status, kind: r.kind, currency: r.currency, netCents: Number(r.net_cents), grossCents: Number(r.gross_cents), chargesCents: Number(r.charges_cents), refundsCents: Number(r.refunds_cents), feeCents: Number(r.fee_cents) }));
    const st = await payoutState(), t = today();
    return { payouts: rows, totals: { d30: payoutTotals(rows, t, 30), d90: payoutTotals(rows, t, 90) }, scheduledCents: rows.filter(r => r.status === 'scheduled').reduce((a, r) => a + r.netCents, 0), configured: Boolean(shopifyPayouts) && shopifyReady(), ...st };
  });
  app.post('/v1/money/payouts/sync', { preHandler: pre }, async () => ({ ...(await syncPayouts()) }));

  // ---------- settings ----------
  app.get('/v1/money/settings', { preHandler: pre }, async () => ({ instructions: await instructions() }));
  app.put('/v1/money/settings', { preHandler: pre }, async (req, reply) => {
    const lines = String(req.body?.instructions ?? '').replace(/\r/g, '').split('\n').map(s => s.replace(/[\u0000-\u0008\u000B-\u001F]/g, ' ').trim()).filter(Boolean);
    if (lines.length > 12 || lines.some(l => l.length > 120)) return bad(reply, 'Payment instructions are at most 12 lines of 120 characters');
    await setSetting('moneyPayment', { instructions: lines.join('\n') }); return { ok: true, instructions: lines.join('\n') };
  });
  // A contract's payment due on signing is asked for at once on our pay page (src/contracts-routes.js askForPayment): the invoice is set to be paid
  // through Stripe and sent, and its pay link is given back. null when Stripe is not set up for invoices, or there is nothing to pay on it.
  async function stripePayLink(id) {
    if (!stripe.embedded()) return null; const cur = await one(id); if (!cur || ['paid', 'void'].includes(cur.status)) return null;
    const url = `${hubUrl}/pay/${payToken(cur.id)}`;
    await pool.query(`update money_invoices set pay_with='stripe', pay_url=$2, pay_channel='stripe', status=case when status in ('draft','unrecorded') then 'sent' else status end, sent_at=coalesce(sent_at, now()), updated_at=now() where id=$1`, [cur.id, url]);
    await onChange('pay-link', cur.id); return url;
  }
  // The same, through a Shopify checkout: a contract whose payments go through Shopify (plan.gateway) gets a draft order for what is owed on
  // this one invoice, so the deposit and the balance are each their own checkout for their own amount. A link already made for it is kept.
  // null when Shopify is not connected or nothing is owed. The checkout being paid is found by syncShopifyLinks.
  async function shopifyPayLink(id) {
    if (!shopifyInvoiceLink || !shopifyReady()) return null; const cur = await one(id); if (!cur || ['paid', 'void'].includes(cur.status)) return null;
    if (cur.pay_channel === 'shopify' && cur.pay_url && cur.shopify_draft_id) return cur.pay_url;
    const balance = rawOwed(cur), due = cur.due_now_cents == null ? balance : Math.min(Number(cur.due_now_cents), balance); if (due <= 0) return null;
    const r = await shopifyInvoiceLink({ title: `Invoice ${cur.number}: ${cur.company}`, amountCents: due, currency: cur.currency, email: cur.contact_email, note: `Future Basics invoice ${cur.number}`, number: cur.number });
    await pool.query(`update money_invoices set pay_with='shopify', pay_url=$2, pay_channel='shopify', shopify_draft_id=$3, status=case when status in ('draft','unrecorded') then 'sent' else status end, sent_at=coalesce(sent_at, now()), updated_at=now() where id=$1`, [cur.id, r.url, r.draftId || '']);
    await onChange('pay-link', cur.id); return r.url;
  }
  return { sendToClient, shopifyPayLink, shopifyLinkReady: () => Boolean(shopifyInvoiceLink) && shopifyReady(), syncQuickBooks, syncShopifyLinks, syncPayouts, qbContext, qbFailed: failed, pushAndSave, bookAutopay, invoiceOne: one, receiptFor, receiptSent, stripeInvoiceEvent, payToken, stripePayLink, stripeReady: () => stripe.embedded() };
}
