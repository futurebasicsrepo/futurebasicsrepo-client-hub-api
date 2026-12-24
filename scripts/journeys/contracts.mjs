// Contracts for digital work, end to end over HTTP (server G, which keeps the emails it would send): built from a deal, sent, opened, signed from the private link,
// countersigned, turned into invoices; and everything that should be refused: edits after sending, a replaced link, a second signature, an expired contract.
import { createRequire } from 'node:module';
import { journey, ok, summary, api, jpeg, sleep, sql, stamp, forge, signWithFinger } from './lib.mjs';
let playwright = null; try { playwright = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || 'playwright'); } catch {}
import { buildPlan } from '../../src/contracts.js';
const BASE = 'http://127.0.0.1:3130', call = api(BASE);
const mk = async () => { const r = await call('/v1/public/start', { body: { email: `jc-${stamp}-${Math.random().toString(36).slice(2, 7)}@chaos.test`, name: 'Contract Admin', title: 'Contract runner', photos: [jpeg()] } }); return r.json; };
const room = await mk(), cid = sql(`select client_id from users where lower(email)='${room.email || ''}'`) || room.client?.id;
const clientId = room.client?.id || cid;
const staff = async email => sql(`select id from users where lower(email)='${email}'`).split('\n')[0] || sql(`insert into users(client_id,email,name,role) values('${clientId}','${email}','${email.split('@')[0]}','admin') returning id`).split('\n')[0];
const kyle = await forge({ sub: await staff('kyle@thefuturebasics.com'), clientId, role: 'admin', email: 'kyle@thefuturebasics.com' }), colby = await forge({ sub: await staff('colby@thefuturebasics.com'), clientId, role: 'admin', email: 'colby@thefuturebasics.com' });
const C = (path, o = {}) => call('/v1/contracts' + path, { token: colby, ...o }), K = (path, o = {}) => call('/v1/contracts' + path, { token: kyle, ...o });
const tokenOf = link => String(link).split('/sign/')[1];
const P = (token, path = '', o = {}) => call(`/v1/public/contracts/${token}${path}`, o);
const outbox = async to => (await call(`/v1/dev/outbox?to=${encodeURIComponent(to)}`)).json.emails || [];

const co = sql(`insert into sales_companies(name) values('Olive Salon ${stamp}') returning id`).split('\n')[0];
const ct = sql(`insert into sales_contacts(name,email,title,company_id) values('Olive Owner','olive-${stamp}@salon.test','Owner','${co}') returning id`).split('\n')[0];
const deal = sql(`insert into sales_deals(title,stage,value_cents,contact_id,company_id) values('Salon website and booking ${stamp}','proposal',1200000,'${ct}','${co}') returning id`).split('\n')[0];
const SIGNER = `olive-${stamp}@salon.test`;
const body = (over = {}, plan = null) => ({ title: `Salon website ${stamp}`, kind: 'website', client: { company: `Olive Salon ${stamp}`, address: '1 Main St, Norristown PA', signerName: 'Olive Owner', signerTitle: 'Owner', signerEmail: SIGNER }, project: { name: 'Salon website' }, scope: ['A five-page website', 'Online booking link', 'Contact form'], fee: { totalCents: 1200000 }, timeline: { effectiveOn: '2026-11-01', startOn: '2026-11-03', completionOn: '2026-12-15' }, plan: plan || buildPlan({ type: 'monthly', totalCents: 1200000, months: 6, firstDueOn: '2026-12-01', depositPct: 20, method: 'either', autopay: true }).plan, ...over });
const signBody = (o = {}) => ({ name: 'Olive Owner', title: 'Owner', agree: true, esign: true, autopay: true, method: 'ach', ...o });

await journey('J164', 'Contracts: a fixed-fee agreement is drafted from a deal, sent for signature, opened, signed from its private link, countersigned and turned into invoices, with every shortcut refused', async () => {
  ok((await call('/v1/contracts')).status === 401 && (await call('/v1/contracts', { token: room.token })).status === 403, 'contracts are staff only');
  const set = await C('/settings', { method: 'PUT', body: { providerName: 'Future Basics', providerAddress: '10 Studio Way, Norristown PA', signerName: 'Kyle Riggle', signerTitle: 'Founder', governingLaw: 'Pennsylvania' } });
  ok(set.status === 200 && (await C('/settings')).json.settings.governingLaw === 'Pennsylvania', 'the legal basics (who signs, the address, the governing law) are kept once');

  // drafting from the platform
  const src = (await C('/sources')).json; ok(src.deals.some(d => d.id === deal && d.valueCents === 1200000), 'the deal is offered as a source, with its value');
  const dr = await C(`/draft?deal=${deal}`); const dc = dr.json.content;
  ok(dr.status === 200 && dc.client.company === `Olive Salon ${stamp}` && dc.client.signerEmail === SIGNER && dc.client.signerName === 'Olive Owner' && dc.fee.totalCents === 1200000 && dc.plan.type === 'split' && dc.provider.signerName === 'Kyle Riggle' && dc.kind === 'website', 'a draft from the deal carries the client, the signer, the fee and a starting payment plan', JSON.stringify(dr.json).slice(0, 300));
  ok((await C('/draft')).status === 422 && (await C('/draft?deal=00000000-0000-4000-8000-000000000000')).status === 404, 'a draft needs a deal or a project, and a missing one is not found');

  // saving, and what is not ready
  const created = await C('', { body: { content: body(), dealId: deal } }); const id = created.json.contract?.id;
  ok(created.status === 201 && /^FB-C-\d{4}-\d{3}$/.test(created.json.contract.number) && created.json.contract.status === 'draft' && created.json.contract.totalCents === 1200000, 'a draft is saved with the next number', JSON.stringify(created.json).slice(0, 200));
  const second = await C('', { body: { content: body({ title: 'Second' }) } }); ok(second.status === 201 && Number(second.json.contract.number.slice(-3)) === Number(created.json.contract.number.slice(-3)) + 1, 'numbers count up');
  ok((await C('', { body: { content: { client: {} } } })).status === 422, 'a contract with no title is refused');
  const bad = await C('', { body: { content: body({ client: { company: 'X', signerName: 'A', signerEmail: 'nope' } }) } }); ok(bad.status === 201 && bad.json.problems.some(p => /email address/.test(p)), 'a half-finished draft can be saved and says what is missing', bad.json.problems);
  const noSend = await C(`/${bad.json.contract.id}/send`, { body: {} }); ok(noSend.status === 422 && /email address/.test(noSend.json.error), 'it cannot be sent until it is complete', noSend.json);
  const wrongPlan = await C('', { body: { content: body({ fee: { totalCents: 900000 } }) } }); const wp = await C(`/${wrongPlan.json.contract.id}/send`, { body: {} });
  ok(wp.status === 422 && /add up to/.test(wp.json.error), 'a payment plan that does not add up to the fee cannot be sent', wp.json.error);
  const rend = await C('/render', { body: { content: body() } }); ok(rend.json.rendered.sections.length >= 12 && rend.json.rendered.sections.find(s => s.kind === 'schedule').rows.length === 7 && rend.json.problems.length === 0, 'the finished text and the 7-payment schedule can be previewed without saving');
  ok((await C(`/${id}`, { method: 'PUT', body: { content: body({ scope: ['A five-page website', 'Online booking link', 'Contact form', 'Search basics'] }) } })).status === 200, 'a draft can be edited');

  // sending
  ok((await C(`/${id}/countersign`, { body: {} })).status === 409 || (await C(`/${id}/countersign`, { body: {} })).status === 403, 'nobody signs a draft');
  const sent = await C(`/${id}/send`, { body: { message: 'Looking forward to this one.' } }); const link = sent.json.link, token = tokenOf(link);
  ok(sent.status === 200 && sent.json.contract.status === 'sent' && sent.json.emailed === true && /\/sign\/[0-9a-f-]{36}\.\d+\./.test(link) && sent.json.contract.docHash.length === 64 && sent.json.contract.expiresAt, 'sending emails the link, fixes the text with a hash and sets an expiry', JSON.stringify(sent.json.contract));
  const mail = (await outbox(SIGNER)).find(e => /Please review and sign/.test(e.subject));
  ok(mail && mail.links.some(l => l.includes(token)) && /Looking forward/.test(mail.text) && /\$12,000\.00/.test(mail.text) && /monthly payments of \$1,600\.00/.test(mail.text), 'the email names the fee and the payments, carries the note and the link', mail?.text.slice(0, 260));
  const edit = await C(`/${id}`, { method: 'PUT', body: { content: body({ title: 'Changed after sending' }) } }); ok(edit.status === 409 && /Revise/.test(edit.json.error), 'what was sent cannot be edited');

  // the client opens it
  const anon = await P(token); const rr = anon.json;
  ok(anon.status === 200 && rr.canSign && rr.status === 'sent' && rr.rendered.sections.some(s => s.kind === 'schedule') && rr.plan.autopay && rr.signer.email === SIGNER && !JSON.stringify(rr).includes('docHash') , 'the link shows the whole agreement and nothing staff-only');
  ok((await P(token.slice(0, -2) + 'xx')).status === 404 && (await P('not-a-token')).status === 404 && (await P(token.replace(/^[0-9a-f-]{36}/, '00000000-0000-4000-8000-000000000000'))).status === 404, 'a wrong, mangled or borrowed link opens nothing');
  const seen = await C(`/${id}`); ok(seen.json.contract.viewCount >= 1 && seen.json.events.some(e => e.kind === 'viewed') && seen.json.events.some(e => e.kind === 'sent'), 'staff see that it was opened, and the trail so far');
  ok((await outbox('')).some(e => /opened/.test(e.subject) && new RegExp(created.json.contract.number).test(e.subject)), 'staff are told when it is first opened');
  const pdf = await fetch(`${BASE}/v1/public/contracts/${token}/pdf`); ok(pdf.status === 200 && Buffer.from(await pdf.arrayBuffer()).subarray(0, 5).toString() === '%PDF-', 'the client can download it as a PDF');

  // signing, and what is refused
  const rejects = [[{ name: 'O' }, /full name/], [{ agree: false }, /read and agree/], [{ esign: false }, /electronically/], [{ autopay: false }, /authorize the automatic payments/], [{ method: 'cheque' }, /ACH or card/]];
  for (const [o, re] of rejects) { const r = await P(token, '/sign', { body: signBody(o) }); ok(r.status === 422 && re.test(r.json.error), `signing without ${Object.keys(o)[0]} is refused: ${r.json.error}`); }
  const both = await Promise.all([P(token, '/sign', { body: signBody({ name: 'Olive Owner' }) }), P(token, '/sign', { body: signBody({ name: 'Someone Else' }) })]);
  ok(both.filter(r => r.status === 200).length === 1 && both.filter(r => r.status === 409).length === 1, 'two signatures at once: exactly one counts', both.map(r => r.status));
  const after = await C(`/${id}`); const cs = after.json.contract.clientSignature;
  ok(after.json.contract.status === 'signed_by_client' && cs.name && cs.ip && cs.method === 'ach' && cs.autopay === true && after.json.events.some(e => e.kind === 'signed_client'), 'the signature is kept with who, when, from where, the payment method and the autopay consent', JSON.stringify(cs));
  ok((await P(token, '/sign', { body: signBody() })).status === 409 && (await P(token, '/decline', { body: {} })).status === 409, 'a signed contract cannot be signed or declined again');
  ok((await outbox('')).some(e => /signed .*needs your signature/i.test(e.subject) && e.subject.includes(created.json.contract.number)), 'staff are told it needs their signature');
  ok((await P(token)).json.status === 'signed_by_client' && (await P(token)).json.canSign === false && (await P(token)).json.clientSignature.name === cs.name, 'the link now shows it as signed');
  ok(sql(`select count(*) from sales_activities where deal_id='${deal}' and text like '%signed agreement%'`) === '1', 'the signature is on the contact\'s timeline in the CRM');

  // countersign
  ok((await C(`/${id}/countersign`, { body: {} })).status === 403, 'only the people who sign for Future Basics can countersign');
  ok(sql(`select stage from sales_deals where id='${deal}'`) === 'proposal', 'the deal is not won until both have signed');
  const exec = await K(`/${id}/countersign`, { body: {} });
  ok(exec.status === 200 && exec.json.contract.status === 'executed' && exec.json.contract.providerSignature.name === 'Kyle Riggle' && exec.json.contract.executedAt, 'Future Basics signs and the agreement is final', JSON.stringify(exec.json.contract).slice(0, 200));
  ok(sql(`select stage from sales_deals where id='${deal}'`) === 'won', 'the deal moves to Won');
  ok((await K(`/${id}/countersign`, { body: {} })).status === 409, 'it cannot be countersigned twice');
  const signedMail = (await outbox(SIGNER)).find(e => /Signed by both parties/.test(e.subject));
  ok(signedMail && signedMail.attachments.some(a => / - Agreement .+ \(signed\)\.pdf$/.test(a.filename) && a.head === '%PDF-' && a.bytes > 20000) && /attached as a PDF/.test(signedMail.text), 'the client is sent their signed copy, with the signed PDF attached', signedMail && signedMail.attachments);
  const spdf = await fetch(`${BASE}/v1/contracts/${id}/pdf`, { headers: { authorization: `Bearer ${kyle}` } }); const sbuf = Buffer.from(await spdf.arrayBuffer());
  ok(spdf.status === 200 && sbuf.subarray(0, 5).toString() === '%PDF-' && (sbuf.toString('latin1').match(/\/Type \/Page\b/g) || []).length >= 4, 'staff download the signed PDF, certificate page included');
  const sname = decodeURIComponent((/filename\*=UTF-8''([^;]+)/.exec(spdf.headers.get('content-disposition') || '') || [])[1] || '');
  ok(/^.+ - Agreement FB-C-\d{4}-\d{3,}.* \(signed\)\.pdf$/.test(sname) && sname.startsWith(exec.json.contract.client?.company || sql(`select content->'client'->>'company' from contracts where id='${id}'`)), 'it is named for the client and the agreement number, so a phone saves it under that name, not "Unknown"', sname);
  ok((await C(`/${id}/void`, { body: { reason: 'x' } })).status === 409 && (await C(`/${id}/revise`, { body: {} })).status === 409, 'a fully signed contract cannot be voided or revised');

  // invoices from the schedule
  ok((await C(`/${id}/invoices`, { body: {} })).status === 403, 'only signers draft the invoices');
  // paid by ACH, so the invoices were drafted the moment it was fully signed: there is nothing left to press for
  ok((await K(`/${id}`)).json.contract.invoicesAt && (await K(`/${id}`)).json.events.some(e => e.kind === 'invoices_drafted'), 'an agreement paid by ACH has its invoices drafted when it is fully signed', (await K(`/${id}`)).json.contract?.invoicesAt);
  const rows = sql(`select number, total_cents, due_on, status, deal_id, contract_id, work_kind, contact_email from money_invoices where contract_id='${id}' order by contract_seq`).split('\n').map(l => l.split('|'));
  ok(rows.length === 7 && rows.reduce((s, r) => s + Number(r[1]), 0) === 1200000 && rows.every(r => r[3] === 'draft' && r[4] === deal && r[6] === 'software' && r[7] === SIGNER), 'the invoices add up to the fee, are drafts, and belong to the deal', JSON.stringify(rows.slice(0, 2)));
  // a schedule date already past is due today (an invoice is never drafted overdue), so the first monthly one is due on 1 Dec or today, whichever is later
  const dueFirst = ['2026-12-01', new Date().toISOString().slice(0, 10)].sort()[1];
  ok(rows[1][2] === dueFirst && rows[2][2] === ['2027-01-01', dueFirst].sort()[1] && rows[6][2] === '2027-05-01', 'monthly invoices fall on the schedule dates (or today, for one already past)', rows.map(r => r[2]).join(' '));
  ok((await K(`/${id}/invoices`, { body: {} })).status === 409, 'the invoices are drafted once');
  ok((await K(`/${id}`)).json.invoices.length === 7, 'the contract lists its invoices');

  // declining, replacing, expiring
  const d2 = (await C('', { body: { content: body({ title: 'Decline me' }, buildPlan({ type: 'full', totalCents: 1200000 }).plan) } })).json.contract.id; const l2 = (await C(`/${d2}/send`, { body: {} })).json.link, t2 = tokenOf(l2);
  const dec = await P(t2, '/decline', { body: { reason: 'Too slow' } }); ok(dec.status === 200 && (await C(`/${d2}`)).json.contract.status === 'declined' && (await P(t2, '/sign', { body: signBody() })).status === 409, 'declining is recorded and closes the link');
  ok((await outbox('')).some(e => /declined/.test(e.subject)), 'staff are told it was declined');
  const r3 = (await C('', { body: { content: body({ title: 'Revise me' }) } })).json.contract; const t3 = tokenOf((await C(`/${r3.id}/send`, { body: {} })).json.link);
  const rev = await C(`/${r3.id}/revise`, { body: {} }); ok(rev.status === 201 && rev.json.contract.status === 'draft' && rev.json.contract.version === 2 && rev.json.contract.number === `${r3.number}-v2` && (await C(`/${r3.id}`)).json.contract.status === 'void', 'revising makes version 2 and voids the one that was out');
  ok((await P(t3)).json.status === 'void' && (await P(t3, '/sign', { body: signBody() })).status === 409, 'the old link no longer signs anything');
  const r4 = (await C('', { body: { content: body({ title: 'Replace link' }) } })).json.contract; const first = tokenOf((await C(`/${r4.id}/send`, { body: {} })).json.link);
  ok(tokenOf((await C(`/${r4.id}/link`, { body: {} })).json.link) === first, 'asking for the link again gives the same one');
  const second2 = tokenOf((await C(`/${r4.id}/link`, { body: { replace: true } })).json.link); ok(second2 !== first && (await P(first)).status === 404 && (await P(second2)).status === 200, 'a replaced link kills the old one');
  const rem = await C(`/${r4.id}/remind`, { body: {} }); ok(rem.status === 200 && (await C(`/${r4.id}/remind`, { body: {} })).status === 429, 'a reminder goes once a day');
  sql(`update contracts set expires_at = now() - interval '1 day' where id='${r4.id}'`);
  const exp = await P(second2, '/sign', { body: signBody() }); ok(exp.status === 409 && /expired/.test(exp.json.error) && (await C(`/${r4.id}`)).json.contract.status === 'expired', 'an expired contract cannot be signed and shows as expired');
  ok((await C(`/${r4.id}/send`, { body: {} })).status === 409, 'and cannot be sent again (revise it)');

  // Future Basics signs first
  const r5 = (await C('', { body: { content: body({ title: 'We sign first' }, buildPlan({ type: 'split', totalCents: 1200000, method: 'invoice' }).plan) } })).json.contract;
  ok((await C(`/${r5.id}/send`, { body: { signNow: true } })).status === 403, 'only a signer can sign for Future Basics at sending');
  const s5 = await K(`/${r5.id}/send`, { body: { signNow: true } }); ok(s5.status === 200 && s5.json.contract.providerSignature?.name === 'Kyle Riggle', 'a signer can sign for Future Basics when sending');
  const sg5 = await P(tokenOf(s5.json.link), '/sign', { body: { name: 'Olive Owner', agree: true, esign: true } }); ok(sg5.status === 200 && sg5.json.executed === true && (await K(`/${r5.id}`)).json.contract.status === 'executed', 'then the client\'s signature makes it final at once');

  // many requests from one place
  let limited = false; for (let i = 0; i < 130 && !limited; i++) limited = (await fetch(`${BASE}/v1/public/contracts/0000`, { headers: { 'x-forwarded-for': '203.0.113.77' } })).status === 429; ok(limited, 'asking again and again from one place is slowed down'); // from its own address, so the other journeys are not slowed down too
});

await journey('J165', 'Contracts in a browser: staff draft one from a deal with a monthly plan, send it, the client reads and signs it on a phone, staff countersign and draft the invoices', async () => {
  if (!playwright) { ok(true, 'skipped: no browser here'); return; }
  await C('/settings', { method: 'PUT', body: { providerName: 'Future Basics', providerAddress: '10 Studio Way, Norristown PA', signerName: 'Kyle Riggle', signerTitle: 'Founder', governingLaw: 'Pennsylvania' } });
  const deal2 = sql(`insert into sales_deals(title,stage,value_cents,contact_id,company_id) values('Salon app ${stamp}','proposal',2400000,'${ct}','${co}') returning id`).split('\n')[0];
  const b = await playwright.chromium.launch(); const errs = [];
  try {
    const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } }); await ctx.addInitScript(t => { try { localStorage.setItem('fb.admin.token', t); } catch {} }, kyle);
    const page = await ctx.newPage(); page.on('pageerror', e => errs.push(String(e))); page.on('dialog', d => d.accept());
    await page.goto(`${BASE}/contracts`, { waitUntil: 'networkidle' }); await page.waitForSelector('#app:not(.hidden)', { timeout: 15000 });
    ok(await page.locator('.fbtabs a[href="/contracts"]').count() === 1 && /Contracts/.test(await page.innerText('.fbtabs a.on')), 'Contracts is a part of Clients in the console menu, marked');
    await page.click('#newBtn'); await page.waitForSelector(`[data-deal="${deal2}"]`); ok(true, 'new contract: the deal is offered');
    await page.click(`[data-deal="${deal2}"]`); await page.waitForSelector('#eBody [data-k="client.company"]');
    ok((await page.inputValue('[data-k="client.company"]')).startsWith('Olive Salon') && (await page.inputValue('[data-k="client.signerEmail"]')) === SIGNER && (await page.inputValue('#feeIn')) === '24000.00', 'the editor opens with the client, the signer and the fee from the deal');
    await page.waitForSelector('#pOut table tbody tr'); ok(await page.locator('#pOut table tbody tr').count() === 2, 'the starting plan (deposit and balance) shows its schedule');
    await page.fill('[data-k="scopeText"]', 'A booking app for clients\nAn admin screen for the owner\nPayments through the existing processor');
    await page.selectOption('#pType', 'monthly'); await page.fill('[data-p="months"]', '8'); await page.fill('[data-p="firstDueOn"]', '2026-12-01'); await page.fill('[data-p="depositPct"]', '10');
    await page.selectOption('#pMethod', 'either'); await page.check('#pAuto');
    await page.waitForFunction(() => document.querySelectorAll('#pOut table tbody tr').length === 9, null, { timeout: 8000 }); ok(/\$2,400\.00 on signing, then 8 monthly payments of \$2,700\.00/.test(await page.innerText('#pOut')), 'a monthly plan with a deposit: 9 payments that add up', (await page.innerText('#pOut')).slice(0, 160));
    await page.fill('#feeIn', '24000.50'); await page.waitForFunction(() => /add up|monthly payments/.test(document.querySelector('#pOut')?.innerText || ''), null, { timeout: 8000 }); await page.fill('#feeIn', '24000');
    await page.waitForFunction(() => /\$2,400\.00 on signing/.test(document.querySelector('#pOut')?.innerText || ''), null, { timeout: 8000 });
    await page.locator('#feeIn').scrollIntoViewIfNeeded(); await page.screenshot({ path: `${process.env.JOURNEY_SHOT_DIR || '/tmp'}/contract-editor.png` });
    await page.click('#ePrev'); await page.waitForSelector('#ePrevBox .preview'); ok(/Scope of work/.test(await page.innerText('#ePrevBox')) && /booking app/.test(await page.innerText('#ePrevBox')), 'Preview shows the agreement as the client will see it');
    await page.click('#eSave'); await page.waitForFunction(() => /Saved/.test(document.querySelector('#eMsg')?.textContent || ''), null, { timeout: 8000 }); ok(true, 'Save draft');
    await page.click('#eSend'); await page.waitForFunction(() => /Fix what is listed above/.test(document.querySelector('#eMsg')?.textContent || ''), null, { timeout: 8000 });
    ok(/client's address/.test(await page.innerText('#probs')) && await page.locator('#sGo').count() === 0, 'a contract that is missing the client\'s address says so and is not sent');
    await page.fill('[data-k="client.address"]', '1 Main St, Norristown PA 19401'); await page.click('#eSend'); await page.waitForSelector('#sGo'); ok(/Sign for Future Basics now/.test(await page.innerText('#dBody')), 'sending offers to sign for Future Basics now (this teammate is a signer)');
    await page.uncheck('#sNow'); await page.fill('#sNote', 'Here is the agreement for the app.'); await page.click('#sGo');
    await page.waitForSelector('#lnk', { timeout: 15000 }); const link = await page.inputValue('#lnk'); ok(/\/sign\//.test(link) && /Waiting for client/i.test(await page.innerText('#dBody')), 'sent: the contract shows the private link and “Waiting for client”');
    // Share: the phone's share sheet gets the words and the signing link (a stand-in share sheet records what it was handed)
    await page.evaluate(() => { window.__shared = null; navigator.share = async d => { window.__shared = d; }; });
    await page.click('#shr'); await page.waitForFunction(() => window.__shared, null, { timeout: 5000 }).catch(() => {});
    const shared = await page.evaluate(() => window.__shared);
    ok(shared && shared.url === link && /to review and sign:$/.test(shared.text) && /Shared/.test(await page.innerText('#dMsg')), '   Share hands the phone\'s share sheet the words and the signing link', shared);

    // the client, on a phone
    const phone = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }); const cp = await phone.newPage(); cp.on('pageerror', e => errs.push(String(e)));
    await cp.goto(link.replace(/^https?:\/\/[^/]+/, BASE), { waitUntil: 'networkidle' }); await cp.waitForSelector('.fee', { timeout: 15000 });
    ok(/\$24,000\.00/.test(await cp.innerText('.fee')) && await cp.locator('.pay tbody tr').count() === 9 && await cp.locator('.doc section').count() >= 12, 'the signing page shows the fee, every payment and the whole agreement');
    ok(await cp.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'and fits a phone with no sideways scroll');
    ok(await cp.isDisabled('#sGo'), 'the sign button waits for everything it needs');
    await cp.screenshot({ path: `${process.env.JOURNEY_SHOT_DIR || '/tmp'}/contract-phone.png`, fullPage: false });
    await cp.fill('#sName', 'Olive Owner'); await cp.check('#sAgree'); await cp.check('#sEsign'); ok(await cp.isDisabled('#sGo'), 'it stays off until the automatic-payment authorization and the payment method are chosen too');
    await cp.check('#sAuto'); await cp.check('input[name=m][value=card]'); ok(await cp.isDisabled('#sGo'), 'and until they sign in the box');
    // a tap is not a signature; a line drawn with a finger is
    await cp.locator('#sPad canvas').scrollIntoViewIfNeeded(); const pb = await cp.locator('#sPad canvas').boundingBox(); await cp.touchscreen.tap(pb.x + pb.width / 2, pb.y + pb.height / 2); ok(await cp.isDisabled('#sGo'), 'a tap on the pad does not count as a signature');
    const y0 = await cp.evaluate(() => scrollY); await signWithFinger(cp, '#sPad');
    ok(!(await cp.isDisabled('#sGo')), 'signing with a finger turns the button on'); ok(await cp.evaluate(() => scrollY) === y0, 'and the page does not scroll under the finger while signing');
    await cp.locator('#sign').screenshot({ path: `${process.env.JOURNEY_SHOT_DIR || '/tmp'}/contract-signform.png` });
    await cp.click('#sGo'); await cp.waitForSelector('.banner.ok', { timeout: 15000 }); ok(/You have signed/.test(await cp.innerText('.banner.ok')) && await cp.locator('#sign').count() === 0, 'signing shows a confirmation and removes the form');
    ok(await cp.locator(`img.ink[alt="Signature of Olive Owner"]`).count() === 1, 'and the client\'s signature shows in ink on the page');
    const inkId = sql(`select client_signature->>'ink' from contracts where title='Salon app ${stamp}' order by created_at desc limit 1`);
    ok(/^[0-9a-f-]{36}$/.test(inkId) && sql(`select count(*) from signature_marks where id='${inkId}' and user_id is null`) === '1', 'the drawing is kept as a mark of its own, in ink', inkId);
    const inkRes = await cp.request.get(`${BASE}/v1/public/signature-marks/${inkId}`); ok(inkRes.ok() && /image\/png/.test(inkRes.headers()['content-type'] || ''), 'and served as a picture by its id');

    // staff: countersign, invoices
    await page.reload({ waitUntil: 'networkidle' }); await page.waitForSelector('#rows tr.click'); const row = page.locator('#rows tr.click', { hasText: `Salon app ${stamp}` }).first();
    ok(/Needs our signature/i.test(await row.innerText()), 'the list shows it needs our signature'); await row.click(); await page.waitForSelector('[data-a]');
    ok(/pays by card/.test(await page.innerText('#dBody')) && /autopay on/.test(await page.innerText('#dBody')), 'the contract shows who signed, the payment method they chose and that autopay is on');
    ok(await page.locator('#dBody img.ink[alt="Signature of Olive Owner"]').count() === 1, 'with the client\'s signature in ink');
    await page.click('#acts button:has-text("Sign for Future Basics")'); await page.click('dialog[open] button:has-text("Sign it"), .modal button:has-text("Sign it"), button:has-text("Sign it")'); await page.waitForFunction(() => /fully signed/i.test(document.querySelector('#dBody')?.innerText || ''), null, { timeout: 15000 }); ok(true, 'Sign for Future Basics: the agreement is final');
    // paid by card, so the invoices are drafted on signing: nine, one per payment, with no button to press for them
    await page.waitForFunction(() => document.querySelectorAll('#dBody a[href^="/money?invoice="]').length === 9, null, { timeout: 15000 }); ok(await page.locator('#acts button:has-text("Draft the invoices")').count() === 0, 'fully signed, its nine invoices are drafted by themselves, one per payment');
    ok(sql(`select count(*) from sales_deals where id='${deal2}' and stage='won'`) === '1', 'the deal is Won');
    await cp.reload({ waitUntil: 'networkidle' }); await cp.waitForSelector('.banner.ok'); ok(/Signed by both parties/.test(await cp.innerText('.banner.ok')) && await cp.locator('a:has-text("Download the PDF")').count() === 1, 'the client\'s page now says it is signed by both and offers the PDF');
    await page.click('#acts button:has-text("Download PDF")').catch(() => {});
    ok(errs.length === 0, 'no script errors on any page', errs.join(' | '));
  } finally { await b.close(); }
});

await journey('J170', 'Contracts: when Future Basics\' own details are missing, the draft says so and they can be filled in right there (no trip to Settings), then the draft can be sent', async () => {
  if (!playwright) { ok(true, 'skipped: no browser here'); return; }
  await C('/settings', { method: 'PUT', body: { providerName: 'Future Basics', providerAddress: '', signerName: '', signerTitle: '', governingLaw: '' } });
  const made = await C('', { body: { content: body({ title: `Setup in place ${stamp}` }, buildPlan({ type: 'full', totalCents: 1200000, method: 'invoice' }).plan) } });
  ok(made.status === 201 && made.json.problems.length === 3 && made.json.problems.every(p => /Contracts, Settings/.test(p)), 'a draft made before the settings exist lists the three things that are missing', made.json.problems);
  ok((await C(`/${made.json.contract.id}/send`, { body: {} })).status === 422, 'and cannot be sent');
  const b = await playwright.chromium.launch(); const errs = [];
  try {
    const ctx = await b.newContext({ viewport: { width: 1100, height: 900 } }); await ctx.addInitScript(t => { try { localStorage.setItem('fb.admin.token', t); } catch {} }, kyle);
    const page = await ctx.newPage(); page.on('pageerror', e => errs.push(String(e)));
    await page.goto(`${BASE}/contracts?open=${made.json.contract.id}`, { waitUntil: 'networkidle' }); await page.waitForSelector('#setupBox #uAddr', { timeout: 10000 });
    const list = await page.locator('#probs li').allInnerTexts(); ok(list.length === 3 && list.every(t => !/Contracts, Settings/.test(t)), 'the editor lists them in plain words, with the form beside them', list);
    await page.fill('#uAddr', '10 Studio Way, Norristown PA 19401'); await page.fill('#uSigner', 'Kyle Riggle'); await page.fill('#uTitle', 'Founder'); await page.fill('#uLaw', 'Pennsylvania'); await page.click('#uSave');
    await page.waitForFunction(() => document.querySelector('#probs')?.classList.contains('hidden'), null, { timeout: 10000 }); ok(true, 'saving them clears the list');
    const st = (await C('/settings')).json.settings; ok(st.providerAddress.startsWith('10 Studio Way') && st.signerName === 'Kyle Riggle' && st.governingLaw === 'Pennsylvania', 'they are kept for every contract');
    const sent = await C(`/${made.json.contract.id}/send`, { body: {} }); ok(sent.status === 200 && sent.json.link, 'the same draft can now be sent', sent.json.error);
    // the Settings tab opens, and says so if something goes wrong
    const p2 = await ctx.newPage(); await p2.goto(`${BASE}/contracts`, { waitUntil: 'networkidle' }); await p2.click('.tab[data-t=settings]'); await p2.waitForSelector('#sAddr'); ok((await p2.inputValue('#sAddr')).startsWith('10 Studio Way'), 'the Settings tab shows what was saved');
    ok(errs.length === 0, 'no page errors', errs);
  } finally { await b.close(); }
});

await journey('J171', 'The client hub carries the agreement: a contract is tied to its client by the signer, shows in Waiting on you with its signing link for the signer only, moves along as it is signed, and a signed one stays in Your agreements', async () => {
  await C('/settings', { method: 'PUT', body: { providerName: 'Future Basics', providerAddress: '10 Studio Way, Norristown PA', signerName: 'Kyle Riggle', signerTitle: 'Founder', governingLaw: 'Pennsylvania' } });
  const dash = async (token = room.token) => (await call('/v1/dashboard', { token })).json;
  const hubClient = { company: 'Hub Co', address: '1 Main St, Norristown PA 19401', signerName: 'Hub Signer', signerTitle: 'Owner', signerEmail: room.email };
  const made = await C('', { body: { content: body({ title: `Hub agreement ${stamp}`, client: hubClient, fee: { totalCents: 500000 } }, buildPlan({ type: 'full', totalCents: 500000, method: 'invoice' }).plan) } }); const id = made.json.contract.id;
  ok(sql(`select client_id from contracts where id='${id}'`) === clientId, 'a contract with no project is tied to its client by the signer\'s own sign-in', sql(`select client_id from contracts where id='${id}'`));
  ok((await dash()).agreements.length === 0, 'a draft is not in the hub');
  const sent = await C(`/${id}/send`, { body: {} }); const tok = tokenOf(sent.json.link);
  let d = await dash(), a = d.agreements.find(x => x.id === id), w = d.waiting.find(x => x.kind === 'contract' && x.id === `ct-${id}`);
  ok(a && a.status === 'sent' && a.needs === 'sign' && a.youAreSigner === true && a.link === sent.json.link && a.totalCents === 500000, 'once sent it is in Your agreements, and the signer\'s own link is there', a);
  ok(w && w.needs === 'sign' && w.href === sent.json.link && /^Sign Hub agreement/.test(w.title), 'and in Waiting on you, with a button to sign', w);
  ok(a.payments?.length === 1 && a.payments[0].amountCents === 500000 && a.payments[0].state === 'upcoming' && a.paidCents === 0 && a.invoicedCents === 0, 'the hub\'s Invoices panel gets its payment plan: one payment, still to come', a.payments);
  // addressed by email: even a contract filed under no client at all reaches the person it is addressed to when they sign in
  sql(`update contracts set client_id=null where id='${id}'`); d = await dash(); ok(d.agreements.some(x => x.id === id && x.link === sent.json.link) && d.waiting.some(x => x.id === `ct-${id}`), 'a contract with no client still reaches the signer by the email they sign in with', d.agreements.length);
  sql(`update contracts set client_id='${clientId}' where id='${id}'`);
  // someone else at the same client sees it, but not the signing link; a staff preview of the hub gets no link either
  const otherId = sql(`insert into users(client_id,email,name,role) values('${clientId}','teammate-${stamp}@chaos.test','Teammate','client') returning id`).split('\n')[0];
  const other = await forge({ sub: otherId, clientId, role: 'client' }), od = await dash(other), oa = od.agreements.find(x => x.id === id);
  ok(oa && oa.link === null && oa.youAreSigner === false && !od.waiting.some(x => x.kind === 'contract'), 'a teammate sees the agreement but is not handed the signing link', oa);
  const pv = await dash(await forge({ sub: await staff('kyle@thefuturebasics.com'), clientId, role: 'client', preview: true }));
  ok(pv.agreements.every(x => x.link === null) && !pv.waiting.some(x => x.kind === 'contract'), 'a staff preview of the hub gets no signing links');
  // signing from that link moves it along
  ok((await P(tok, '/sign', { body: { name: 'Hub Signer', title: 'Owner', agree: true, esign: true } })).status === 200, 'the signer signs from the link');
  d = await dash(); a = d.agreements.find(x => x.id === id);
  ok(a.status === 'signed_by_client' && a.needs === null && !d.waiting.some(x => x.id === `ct-${id}`), 'it leaves Waiting on you and shows as signed by them');
  ok((await K(`/${id}/countersign`, { body: {} })).status === 200, 'Future Basics countersigns');
  d = await dash(); a = d.agreements.find(x => x.id === id);
  ok(a.status === 'executed' && a.link && /^\/v1\/public\/contracts\/.+\/pdf$/.test(a.pdfUrl) && a.summary, 'it stays in Your agreements as signed by both, with the signed PDF', a);
  const pdf = await fetch(BASE + a.pdfUrl); ok(pdf.status === 200 && Buffer.from(await pdf.arrayBuffer()).subarray(0, 5).toString() === '%PDF-', 'the PDF opens from the hub');
  // automatic payments: after signing, "Add payment details" waits in the hub
  const m2 = await C('', { body: { content: body({ title: `Hub autopay ${stamp}`, client: hubClient, fee: { totalCents: 300000 } }, buildPlan({ type: 'full', totalCents: 300000, method: 'card', autopay: true }).plan) } }); const id2 = m2.json.contract.id;
  const t2 = tokenOf((await C(`/${id2}/send`, { body: {} })).json.link);
  ok((await P(t2, '/sign', { body: { name: 'Hub Signer', title: 'Owner', agree: true, esign: true, autopay: true } })).status === 200 && (await K(`/${id2}/countersign`, { body: {} })).status === 200, 'a contract with automatic payments is signed by both');
  d = await dash(); const w2 = d.waiting.find(x => x.id === `ct-${id2}`);
  ok(w2 && w2.needs === 'details' && w2.title === 'Add your payment details' && w2.href.includes('/sign/'), 'the hub asks for the payment details, linking to the page where they are added', w2);
  // the hub page itself
  if (playwright) {
    const b = await playwright.chromium.launch();
    try { const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true }); await ctx.addInitScript(t => { try { localStorage.setItem('fb.client.token', t); } catch {} }, room.token);
      const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', e => errs.push(String(e))); await pg.goto(`${BASE}/`, { waitUntil: 'networkidle' });
      await pg.waitForSelector('#agreements:not(.hidden)', { timeout: 10000 }).catch(() => {}); const txt = await pg.locator('#agreements').innerText().catch(() => '');
      ok(/Hub agreement/i.test(txt) && /Hub autopay/i.test(txt), 'the hub page lists the agreements when signed in', txt.slice(0, 160));
      ok(/Add your payment details/i.test(await pg.locator('#waiting').innerText().catch(() => '')), 'and Waiting on you asks for the payment details');
      await pg.click('#hubMenu'); ok(await pg.locator('#navAgreements').isVisible(), 'the top menu (on a phone, behind Menu) has an Agreements link'); await pg.click('#navAgreements'); await sleep(900);
      ok(await pg.evaluate(() => { const r = document.getElementById('agreements').getBoundingClientRect(); return r.top < innerHeight && r.bottom > 0; }), 'and it takes them to the agreements');
      ok(errs.length === 0, 'no page errors on the hub', errs);
    } finally { await b.close(); }
  }
});

await journey('J174', 'Signing in to the work console with Google: the session is kept on the sign-in page, and the work home also keeps one that lands on it, instead of sending staff back to "Sign in first"', async () => {
  if (!playwright) { ok(true, 'skipped: no browser here'); return; }
  // work.localhost reaches this machine on its own, and /home is the work home on any host (the bare / only serves it on the real work.thefuturebasics.com name). (Mapping the real work.thefuturebasics.com name to 127.0.0.1 with --host-resolver-rules made the browser's connections for fonts, scripts and API calls reset in this sandbox, which failed the home page at random.)
  const b = await playwright.chromium.launch({ args: ['--no-proxy-server'] }); const errs = [];
  // each case is a fresh visit, like the redirect from Google: a new browser profile, a full page load
  const visit = async url => { const c = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true }), p = await c.newPage(); p.on('pageerror', e => errs.push(String(e)));
    for (let i = 0; i < 3; i++) { try { await p.goto(url, { waitUntil: 'load' }); break; } catch (e) { if (i === 2) throw e; await sleep(500); } } await sleep(1500); return p; };
  try {
    const home = 'http://work.localhost:3130', hash = `#google-session=${encodeURIComponent(kyle)}`;
    const none = await visit(`${home}/home`); ok(await none.locator('#needSignin').isVisible(), 'without a session the work home asks to sign in');
    const p1 = await visit(`${home}/home${hash}`); const st1 = { stored: (await p1.evaluate(() => localStorage.getItem('fb.admin.token'))) === kyle, url: p1.url().slice(0, 70), need: await p1.locator('#needSignin').isVisible() };
    ok(st1.stored && !st1.url.includes('google-session') && !st1.need, 'a Google session that lands on the work home is saved, removed from the address, and the home opens', st1);
    const p2 = await visit(`${home}/admin${hash}`); const st2 = { stored: (await p2.evaluate(() => localStorage.getItem('fb.admin.token'))) === kyle, url: p2.url().slice(0, 70) };
    ok(st2.stored && !st2.url.includes('google-session'), 'and the sign-in page keeps it too', st2);
    ok(errs.length === 0, 'no page errors', errs);
  } finally { await b.close(); }
});

await journey('J188', 'Contracts for a physical product (a hat): its own wording, chosen per customer, signed, and its payments read "on final sample approval" and bill as product work', async () => {
  await C('/settings', { method: 'PUT', body: { providerName: 'Future Basics', providerAddress: '10 Studio Way, Norristown PA', signerName: 'Kyle Riggle', signerTitle: 'Founder', governingLaw: 'Pennsylvania' } });
  const tpl = (await C('/template?kind=product')).json, dig = (await C('/template?kind=website')).json;
  ok(tpl.sections.some(s => s.id === 'samples') && tpl.sections.some(s => s.id === 'production') && tpl.product.production.mode === 'through_us' && !tpl.sections.some(s => s.id === 'hosting') && dig.sections.some(s => s.id === 'hosting') && !dig.product, 'the product template has samples and production clauses and no hosting; the digital one is unchanged');
  ok((await C('/template?kind=nope')).status === 422, 'an unknown kind is refused');

  const hCo = sql(`insert into sales_companies(name) values('Trail Hat Co ${stamp}') returning id`).split('\n')[0];
  const hCt = sql(`insert into sales_contacts(name,email,title,company_id) values('Hattie Ames','hattie-${stamp}@hats.test','Founder','${hCo}') returning id`).split('\n')[0];
  const hDeal = sql(`insert into sales_deals(title,stage,value_cents,contact_id,company_id) values('Trail hat and cap line ${stamp}','proposal',900000,'${hCt}','${hCo}') returning id`).split('\n')[0];
  const dr = (await C(`/draft?deal=${hDeal}`)).json, dc = dr.content;
  ok(dc.kind === 'product' && dc.product?.sampleRounds === 2 && dc.sections.some(s => s.id === 'samples') && !dc.sections.some(s => s.id === 'hosting'), 'a deal about hats drafts a product contract by itself', dc.kind);
  ok((await C(`/draft?deal=${deal}`)).json.content.kind === 'website', 'the website deal still drafts a website contract');

  const HSIGN = `hattie-${stamp}@hats.test`;
  const content = { ...dc, client: { ...dc.client, address: '5 Brim St, Portland OR' }, scope: ['A complete tech pack', 'Sourcing and quotes from up to three factories', 'Two rounds of samples'], product: { ...dc.product, categories: ['headwear', 'apparel'], production: { mode: 'through_us', depositPct: 40 } }, timeline: { effectiveOn: '2026-11-01', startOn: '2026-11-03', completionOn: '2027-01-15' }, plan: buildPlan({ type: 'split', totalCents: 900000 }).plan };
  const created = await C('', { body: { content, dealId: hDeal } }), id = created.json.contract?.id;
  ok(created.status === 201 && created.json.contract.kind === 'product' && created.json.contract.kindLabel === 'Physical product development', 'a product contract is saved with its kind', JSON.stringify(created.json).slice(0, 200));
  ok(!created.json.problems.length, 'nothing is missing from it', created.json.problems);
  const rend = (await C(`/${id}`)).json.rendered, txt = JSON.stringify(rend.sections);
  ok(/up to 2 rounds of samples/.test(txt) && /a 40% deposit before we place the order/.test(txt) && /flammability/.test(txt) && /small-part and lead rules/.test(txt) && !/hosting/i.test(rend.sections.map(s => s.title).join(' ')) && rend.sections.some(s => s.title === 'Factory introductions' && /For 24 months/.test(s.body)), 'the text carries the sample rounds, the production terms, the apparel and headwear rules and the factory introductions clause');
  const sch = rend.sections.find(s => s.kind === 'schedule'); ok(sch.rows[1].when === 'On final sample approval' && /on final sample approval/.test(sch.summary), 'the balance is due on final sample approval');

  const sent = await C(`/${id}/send`, { body: {} }); ok(sent.status === 200 && sent.json.contract.status === 'sent', 'it is sent', sent.json.error);
  const token = tokenOf(sent.json.link), mail = (await outbox(HSIGN)).find(e => /Please review and sign/.test(e.subject));
  ok(mail && /final sample approval/.test(mail.text), 'the email says when the payments fall', mail?.text.slice(0, 240));
  const sg = await P(token, '/sign', { body: { name: 'Hattie Ames', title: 'Founder', agree: true, esign: true } }); ok(sg.status === 200, 'the client signs', sg.json.error);
  ok((await K(`/${id}/countersign`, { body: {} })).status === 200, 'Future Basics countersigns');
  // paid by invoice with a deposit due on signing: both invoices are drafted the moment it is final, and the deposit is sent to be paid now
  ok(sql(`select count(*) from money_invoices where contract_id='${id}'`) === '2' && (await K(`/${id}/invoices`, { body: {} })).status === 409, 'two invoices are drafted as it becomes final (nothing left for Draft the invoices)');
  ok(sql(`select status||'|'||pay_with from money_invoices where contract_id='${id}' order by contract_seq`).split('\n').join() === 'sent|stripe,draft|stripe', 'the deposit due on signing is sent to be paid now on our pay page; the balance waits as a draft, set to be paid the same way (a product\'s balance no longer falls to a Shopify link)', sql(`select status||'|'||pay_with from money_invoices where contract_id='${id}' order by contract_seq`));
  const rows = sql(`select work_kind, notes from money_invoices where contract_id='${id}' order by contract_seq`).split('\n').map(l => l.split('|'));
  ok(rows.every(r => r[0] === 'product') && /final sample is approved/.test(rows[1][1]), 'the invoices bill as product work, and the balance says when it is due', JSON.stringify(rows));
  const dv = await K(`/${id}/delivered`, { body: { on: '2027-01-10' } }); ok(dv.status === 200 && dv.json.events.some(e => /Final sample approved on 2027-01-10/.test(e.detail || '')), 'recording the approval is worded for a product', JSON.stringify((dv.json.events || []).slice(-1)));
  const pr = await fetch(`${BASE}/v1/contracts/${id}/pdf`, { headers: { Authorization: 'Bearer ' + colby } }); ok(pr.status === 200 && /pdf/.test(pr.headers.get('content-type') || ''), 'the PDF can be made');

  // the same product contract with the balance due before production ships instead
  const shipPlan = await C('/plan', { body: { type: 'split', totalCents: 900000, depositPct: 50, kind: 'product', balanceOn: 'ship' } });
  ok(shipPlan.status === 200 && shipPlan.json.plan.balanceOn === 'ship' && shipPlan.json.summary === '$4,500.00 on signing, $4,500.00 before production ships', 'staff can set a product balance to fall due before production ships', shipPlan.json);
  ok((await C('/plan', { body: { type: 'split', totalCents: 900000, depositPct: 50, kind: 'website', balanceOn: 'ship' } })).json.plan.balanceOn === undefined, 'a digital contract has no such choice: it is paid on delivery');
  const sc = await C('', { body: { content: { ...content, plan: shipPlan.json.plan, timeline: { ...content.timeline, completionOn: '2027-03-01' } }, dealId: hDeal } }), sid = sc.json.contract?.id;
  const srend = (await C(`/${sid}`)).json.rendered, ssch = srend.sections.find(s => s.kind === 'schedule'), stl = srend.sections.find(s => s.kind === 'timeline');
  ok(ssch.rows[1].when === 'Before production ships' && /before production ships/.test(ssch.summary) && stl.rows.some(r => r[0] === 'Estimated ship date'), 'the agreement says the balance is due before production ships, with an estimated ship date', { rows: ssch.rows, tl: stl.rows });
  const ssent = await C(`/${sid}/send`, { body: {} }), stoken = tokenOf(ssent.json.link);
  ok(/before production ships/.test(((await outbox(HSIGN)).filter(e => /Please review and sign/.test(e.subject)).at(-1) || {}).text || ''), 'the email says so too');
  ok((await P(stoken)).json.rendered.sections.find(s => s.kind === 'schedule').rows[1].when === 'Before production ships', 'and the client\'s signing page');
  await P(stoken, '/sign', { body: { name: 'Hattie Ames', title: 'Founder', agree: true, esign: true } }); await K(`/${sid}/countersign`, { body: {} }); await K(`/${sid}/invoices`, { body: {} });
  ok(/before the production order ships/.test(sql(`select notes from money_invoices where contract_id='${sid}' and contract_seq=2`)), 'its balance invoice says it is due before the production order ships');
  const sdv = await K(`/${sid}/delivered`, { body: { on: '2027-02-20' } }); ok(sdv.status === 200 && sdv.json.events.some(e => /Production ready to ship on 2027-02-20: payments due on production being ready to ship fall due now/.test(e.detail || '')), 'staff record the order ready to ship, and the balance falls due that day', JSON.stringify((sdv.json.events || []).slice(-1)));
});

await journey('J317', 'The client\'s address fills itself in: from the account they set up in the hub, on a new contract and on a draft left without one; it can be changed for one contract without touching the account, and with nothing on the account the last contract\'s address is used', async () => {
  const r = await mk(), rc = sql(`select client_id from users where lower(email)='${r.email || ''}'`) || r.client?.id;
  sql(`update clients set onboarding = jsonb_build_object('address', jsonb_build_object('line1','12 Comet Lane','line2','Suite 4','city','Brooklyn','region','NY','postal','11201','country','United States')) where id='${rc}'`);
  const pid = sql(`insert into projects(client_id,name,status,kind) values('${rc}','Matchbooks ${stamp}','active','product') returning id`).split('\n')[0];
  const want = '12 Comet Lane, Suite 4, Brooklyn NY 11201, United States';
  const d = (await C(`/draft?project=${pid}`)).json;
  ok(d.content?.client?.address === want && d.addressFrom === "the client's account" && !(d.problems || []).some(x => /client's address/.test(x)), 'a contract started from the project has the account\'s address, and is not held up for one', [d.content?.client?.address, d.addressFrom]);
  ok((await C(`/account-address?project=${pid}`)).json.address === want, 'the editor can ask for it by project too');
  const edited = { ...d.content, client: { ...d.content.client, address: '99 Other St, Queens NY 11101' } };
  const made = (await C('', { body: { content: edited, projectId: pid } })).json;
  ok(made.content?.client?.address === '99 Other St, Queens NY 11101' && !made.accountAddress, 'changed in the contract, the contract keeps its own address', made.content?.client?.address);
  ok(sql(`select onboarding->'address'->>'line1' from clients where id='${rc}'`) === '12 Comet Lane', 'and the account is left as it was');
  const blank = (await C('', { body: { content: { ...d.content, client: { ...d.content.client, address: '' } }, projectId: pid } })).json;
  ok(blank.accountAddress?.address === want && blank.accountAddress.from === "the client's account", 'a draft saved without an address is offered the account\'s when it is opened', blank.accountAddress);
  sql(`update clients set onboarding = '{}'::jsonb where id='${rc}'`);
  const last = (await C(`/account-address?project=${pid}`)).json;
  ok(last.address === '99 Other St, Queens NY 11101' && last.from === 'their last contract', 'with no address on the account, the last contract\'s address is used', last);
  ok((await call(`/v1/contracts/account-address?project=${pid}`)).status === 401, 'and it needs a staff sign-in');
});

await journey('J318', 'A contract from an order quote is priced per unit: every product line, the setup and freight lines (a comp at $0, a discount below zero) and sales tax at the rate in Settings on the products only; its invoices tax only the products', async () => {
  const r = await mk(), rc = sql(`select client_id from users where lower(email)='${r.email || ''}'`) || r.client?.id;
  const pid = sql(`insert into projects(client_id,name,status,kind) values('${rc}','Cafe merchandise ${stamp}','active','product') returning id`).split('\n')[0];
  sql(`update clients set onboarding = jsonb_build_object('address', jsonb_build_object('line1','1 Bean St','city','Norristown','region','PA','postal','19401','country','United States')) where id='${rc}'`);
  const lines = JSON.stringify([{ title: 'Match Book', quantity: 6000, sizes: {}, unitCents: 65, totalCents: 390000 }]), extras = JSON.stringify([{ label: 'Setup · Match Book', cents: 18000 }, { label: 'Freight · Match Book', cents: 88000 }]);
  const qid = sql(`insert into order_quotes(client_id,project_id,number,title,status,lines,extras,subtotal_cents,total_cents,notes,accepted_at) values('${rc}','${pid}','Q-J318-${stamp}','Merch order, November','accepted','${lines}'::jsonb,'${extras}'::jsonb,390000,496000,'Lead time four weeks from approval',now()) returning id`).split('\n')[0];
  const st = await C('/settings', { method: 'PUT', body: { taxRatePct: 6 } });
  ok(st.json.settings?.taxRatePct === 6 && st.json.settings?.providerName, 'Settings keeps a sales tax rate for goods, and saving one field keeps the others', st.json.settings);
  const d = (await C(`/draft?quote=${qid}`)).json, f = d.content?.fee || {};
  ok(d.content?.kind === 'product' && f.charge === 'unit' && f.units?.length === 3, 'the quote becomes a product contract priced per unit, one line per product and per other line', f.units);
  ok(f.units?.[0]?.item === 'Match Book' && f.units[0].qty === 6000 && f.units[0].unitCents === 65 && f.units.some(u => u.item === 'Freight · Match Book' && u.qty === 1 && u.unitCents === 88000 && u.taxable === false) && f.units[0].taxable !== false, 'each at its quantity and price; setup and freight are one-off lines that are not taxed');
  ok(f.subtotalCents === 496000 && f.taxableCents === 390000 && f.taxRatePct === 6 && f.taxCents === 23400 && f.totalCents === 519400 && f.delivery?.state === 'PA' && /Norristown/.test(f.delivery.address), 'delivered to the client\'s address in Norristown, PA: 6% sales tax on the products only ($3,900) is added on top', [f.subtotalCents, f.taxCents, f.totalCents, f.delivery]);
  ok(d.content.scope.includes('6,000 × Match Book') && d.content.scope.includes('Lead time four weeks from approval') && d.content.plan?.installments?.reduce((a, x) => a + x.amountCents, 0) === 519400, 'the scope lists what is ordered and the quote\'s notes; the payment plan adds up to the total with tax', d.content.scope);
  ok((await C(`/draft?project=${pid}`)).json.content?.fee?.totalCents === 519400, 'started from the project, the contract takes the project\'s accepted quote');
  sql(`update order_quotes set invoice_adjust='{"comped":[1],"discount":{"label":"Launch discount","cents":5000}}'::jsonb where id='${qid}'`);
  const a = (await C(`/draft?quote=${qid}`)).json.content.fee;
  ok(a.units.some(u => u.item === 'Freight · Match Book (comped)' && u.unitCents === 0) && a.units.some(u => u.item === 'Launch discount' && u.unitCents === -5000) && a.subtotalCents === 403000 && a.taxCents === 23100, 'a comped line comes across at $0 and a discount as a line below zero, as on the invoice; the discount lowers what is taxed', a.units);
  const content = { ...d.content, client: { ...d.content.client, company: `Cafe ${stamp}`, address: '1 Bean St, Norristown PA', signerName: 'Cara Cafe', signerTitle: 'Owner', signerEmail: `cara-${stamp}@cafe.test` } };
  const made = (await C('', { body: { content, projectId: pid } })).json, id = made.contract?.id;
  const fee = made.rendered?.sections?.find(x => x.kind === 'fee');
  ok(id && fee?.title === 'Price' && fee.taxLabel === 'Sales tax, 6% (Pennsylvania), on $3,900.00 of products' && fee.taxText === '$234.00' && fee.totalText === '$5,194.00' && !(made.problems || []).some(x => /fee|price|plan/i.test(x)), 'saved, it reads as a price table with the sales tax line and nothing left to fix in the price', [fee?.taxText, made.problems]);
  const pdf = await call(`/v1/contracts/${id}/pdf`, { token: colby }); ok(pdf.status === 200, 'its PDF draws', pdf.status);
  // the tax follows where the goods are delivered: Philadelphia 8%, another state none, a certificate none, no state not ready to send
  const at = async delivery => (await C('/render', { body: { content: { ...content, fee: { ...content.fee, delivery } } } })).json;
  const phl = await at({ address: '1500 Market St, Philadelphia, PA 19102', state: 'PA', local: 'philadelphia' }), ny = await at({ address: '12 Comet Lane, Brooklyn NY 11201', state: 'NY' });
  ok(phl.content.fee.taxCents === 31200 && phl.content.fee.totalCents === 527200, 'delivered in Philadelphia, 8% (6% + 2% local)', phl.content.fee.taxCents);
  ok(ny.content.fee.taxCents === 0 && ny.content.fee.totalCents === 496000 && ny.rendered.sections.find(x => x.kind === 'fee').taxLabel === 'Sales tax (none: delivered to New York)', 'delivered to New York, no sales tax: we collect only in Pennsylvania', ny.content.fee);
  ok((await at({ state: 'PA', exempt: true })).content.fee.taxCents === 0, 'a resale or exemption certificate, no sales tax');
  ok((await at({ address: '', state: '' })).problems.some(x => /where the goods are delivered/.test(x)), 'with no delivery state it is not ready to send');
  const dl = (await C(`/delivery?address=${encodeURIComponent('1 Grant St, Pittsburgh PA')}`)).json; ok(dl.state === 'PA' && dl.local === 'allegheny', 'an address is read for its state and local tax', dl);
  sql(`update contracts set status='executed', executed_at=now() where id='${id}'`);
  const inv = await K(`/${id}/invoices`, { body: {} }); ok(inv.status === 200 && inv.json.made?.length === 2, 'the signers draft its invoices: a deposit and the balance', inv.json);
  // each invoice lists the whole order as it was priced and takes off the other payment, so its total is the order's and what it asks for is its payment
  const rows = sql(`select tax_rate, tax_cents, total_cents, greatest(0,total_cents-coalesce((select sum((c->>'amountCents')::bigint) from jsonb_array_elements(credits) c),0)) from money_invoices where contract_id='${id}' order by contract_seq`).split('\n').map(x => x.split('|').map(Number));
  ok(rows.length === 2 && rows.every(x => x[0] === 6 && x[1] === 23400 && x[2] === 519400) && rows.reduce((t, x) => t + x[3], 0) === 519400, 'each invoice lists the order with its sales tax as tax, and what the two ask for comes to the contract\'s total to the cent', rows);
  const il = JSON.parse(sql(`select lines from money_invoices where contract_id='${id}' order by contract_seq limit 1`));
  ok(il.length === 3 && il[0].qty === 6000 && il[0].rateCents === 65 && il[0].taxable !== false && il[1].taxable === false && il[1].rateCents === 18000 && il[2].taxable === false && il[2].rateCents === 88000, 'on each invoice the order is listed as priced: the products at their quantity and unit price, taxed; setup and freight, not taxed', il);
  const two = sql(`select number||'~'||due_now_label||'~'||credits::text from money_invoices where contract_id='${id}' order by contract_seq`).split('\n').map(x => { const [number, label, credits] = x.split('~'); return { number, label, credits: JSON.parse(credits) }; });
  ok(two[0].credits.length === 1 && two[0].credits[0].label.endsWith(`invoice ${two[1].number}, billed separately`) && two[1].credits.length === 1 && two[1].credits[0].label.endsWith(`invoice ${two[0].number}`) && two[0].credits[0].amountCents + two[1].credits[0].amountCents === 519400 && / due$/.test(two[0].label) && / due$/.test(two[1].label), 'the deposit invoice takes off the balance billed separately, and the balance invoice takes off the deposit, each naming the other invoice', two);
});

await journey('J319', 'Quotes turn into contracts from where they are: the room\'s quote card and the deal in Sales list them with Turn into a contract, then the contract made; a product quote drafts the same way; and Money stops asking to invoice a deal its quote\'s checkout or a closed-out contract already billed', async () => {
  const r = await mk(), rc = sql(`select client_id from users where lower(email)='${r.email || ''}'`) || r.client?.id;
  const pid = sql(`insert into projects(client_id,name,status,kind) values('${rc}','Shirts ${stamp}','active','product') returning id`).split('\n')[0];
  sql(`update clients set onboarding = jsonb_build_object('address', jsonb_build_object('line1','2 Knit Ave','city','Norristown','region','PA','postal','19401')) where id='${rc}'`);
  const deal = sql(`insert into sales_deals(title,stage,value_cents) values('Shirt order ${stamp}','won',212500) returning id`).split('\n')[0];
  const lines = JSON.stringify([{ title: 'Collared Knit Shirt', quantity: 100, sizes: { M: 60, L: 40 }, unitCents: 2005, totalCents: 200500 }]), extras = JSON.stringify([{ label: 'Freight · Collared Knit Shirt', cents: 12000 }]);
  const qid = sql(`insert into order_quotes(client_id,project_id,deal_id,number,title,status,lines,extras,subtotal_cents,total_cents,accepted_at) values('${rc}','${pid}','${deal}','Q-J319-${stamp}','Shirt order','accepted','${lines}'::jsonb,'${extras}'::jsonb,200500,212500,now()) returning id`).split('\n')[0];
  const room = async () => (await call(`/v1/admin/clients/${rc}/quote-builder`, { token: colby })).json.quotes.find(q => q.id === qid);
  ok((await room())?.contract === null, 'in the room the quote has no contract yet, so it offers to make one');
  const salesDeal = async () => (await call('/v1/sales/deals', { token: colby })).json.deals.find(d => d.id === deal);
  const sd = await salesDeal();
  ok(sd?.quotes?.length === 1 && sd.quotes[0].id === qid && sd.quotes[0].kind === 'order' && sd.quotes[0].totalCents === 212500 && sd.quotes[0].contract === null && sd.contract === null, 'Sales shows the deal\'s quote, its total and that no contract is made yet', sd?.quotes);
  ok((await call('/v1/money/overview', { token: kyle })).json.toInvoice?.some(t => t.id === deal), 'Money lists the won deal as not invoiced while nothing bills it');
  sql(`update order_quotes set shopify_draft_order_id='gid://shopify/DraftOrder/9', pay_url='https://pay.example/x' where id='${qid}'`);
  ok(!(await call('/v1/money/overview', { token: kyle })).json.toInvoice?.some(t => t.id === deal), 'once the quote\'s Shopify checkout is made, Money stops asking to invoice the deal');
  const d = (await C(`/draft?quote=${qid}`)).json;
  ok(d.quote?.id === qid && d.content.fee.units.some(u => /Collared Knit Shirt \(60 M, 40 L\)/.test(u.item)), 'Turn into a contract drafts from the quote, sizes named', d.content.fee.units);
  const content = { ...d.content, client: { ...d.content.client, company: `Shirts ${stamp}`, address: '2 Knit Ave, Austin TX', signerName: 'Sam Shirt', signerEmail: `sam-${stamp}@shirts.test` } };
  const made = (await C('', { body: { content, projectId: pid, dealId: deal, quoteId: qid } })).json, kid = made.contract?.id;
  ok(kid && made.contract.quoteId === qid, 'the contract keeps the quote it was made from', made.contract?.quoteId);
  ok((await room())?.contract?.id === kid && (await salesDeal())?.quotes?.[0]?.contract?.number === made.contract.number && (await salesDeal())?.contract?.id === kid, 'now the room\'s quote card and the deal in Sales open that contract instead of offering another');
  // a product quote, issued from the product's page, drafts the same way
  const prod = sql(`insert into products(client_id,project_id,title) values('${rc}','${pid}','Retro World Hat') returning id`).split('\n')[0];
  const deal2 = sql(`insert into sales_deals(title,stage,value_cents) values('Hat quote ${stamp}','won',500000) returning id`).split('\n')[0];
  const pq = sql(`insert into quotes(product_id,version,quantity,unit_cost_cents,wholesale_cents,tooling_cents,freight_cents,status,deal_id) values('${prod}',1,400,800,1150,20000,20000,'accepted','${deal2}') returning id`).split('\n')[0];
  const sd2 = await call('/v1/sales/deals', { token: colby }).then(x => x.json.deals.find(dd => dd.id === deal2));
  ok(sd2?.quotes?.[0]?.kind === 'product' && sd2.quotes[0].id === pq && sd2.quotes[0].totalCents === 500000, 'a product quote shows on its deal in Sales too', sd2?.quotes);
  const pd = (await C(`/draft?productQuote=${pq}`)).json.content?.fee;
  ok(pd?.units?.length === 3 && pd.units[0].qty === 400 && pd.units[0].unitCents === 1150 && pd.units.filter(u => u.taxable === false).length === 2 && pd.subtotalCents === 500000 && pd.taxCents === 27600, 'it drafts per unit at the client\'s price, tooling and freight untaxed, tax on the hats', pd);
  ok((await C(`/draft?deal=${deal2}`)).json.content?.fee?.totalCents === 527600, 'and Make a contract on the deal finds the product quote');
  // a closed-out contract bills its deal
  const deal3 = sql(`insert into sales_deals(title,stage,value_cents) values('Closed ${stamp}','won',100000) returning id`).split('\n')[0];
  ok((await call('/v1/money/overview', { token: kyle })).json.toInvoice?.some(t => t.id === deal3), 'a won deal with nothing billing it is listed');
  sql(`insert into contracts(number,kind,title,content,total_cents,currency,deal_id,status,closed_at,closed_from) values('FB-C-J319-${stamp}','product','Closed','{}'::jsonb,100000,'USD','${deal3}','closed',now(),'sent')`);
  ok(!(await call('/v1/money/overview', { token: kyle })).json.toInvoice?.some(t => t.id === deal3), 'a contract closed out on it takes it off the list');
});

await journey('J316', 'A contract paid but never signed: its invoice, made in Money on its own and paid, is linked to the contract, which is then closed out; the deal is won, and it can be reopened', async () => {
  await C('/settings', { method: 'PUT', body: { providerName: 'Future Basics', providerAddress: '10 Studio Way, Norristown PA', signerName: 'Kyle Riggle', signerTitle: 'Founder', governingLaw: 'Pennsylvania' } });
  const company = `Retro Hat Co ${stamp}`, rSign = `devon-${stamp}@retro.test`;
  const dc = (await C('/template?kind=product')).json;
  const content = { title: `Retro hats ${stamp}`, kind: 'product', client: { company, address: '1 Brim Way, Austin TX', signerName: 'Devon Retro', signerTitle: 'Brand lead', signerEmail: rSign }, project: { name: 'Retro hats' }, scope: ['400 hats'], fee: { totalCents: 500000 }, timeline: { effectiveOn: '2026-11-01', startOn: '2026-11-03', completionOn: '2027-01-15' }, plan: buildPlan({ type: 'split', totalCents: 500000 }).plan, sections: dc.sections, product: dc.product };
  const id = (await C('', { body: { content } })).json.contract?.id; ok(id && (await C(`/${id}/send`, { body: {} })).json.contract?.status === 'sent', 'the hat contract goes out for signature');
  // the invoice made in Money on its own, and paid (as a Shopify checkout would)
  const M = (p, o = {}) => call('/v1/money' + p, { token: kyle, ...o });
  const inv = (await M('/invoices', { body: { company, contactEmail: rSign, lines: [{ description: 'Retro World hats', qty: 400, rate: 12.5 }], taxRatePct: 0 } })).json.invoice;
  await M(`/invoices/${inv.id}/send`, { body: {} }); const paid = await M(`/invoices/${inv.id}/paid`, { body: { method: 'shopify', reference: '#1042', paidOn: '2026-11-17' } });
  ok(paid.status === 200 && (await M(`/invoices/${inv.id}`)).json.invoice.state === 'paid', 'the $5,000 invoice is paid', paid.json.error);
  ok((await C(`/${id}/invoices/candidates`)).status === 403, 'only the people who sign for Future Basics link invoices');
  const cand = (await K(`/${id}/invoices/candidates`)).json.invoices; ok(cand.some(i => i.id === inv.id && i.paidCents === 500000), 'the paid invoice is offered: same company, not on another contract', JSON.stringify(cand));
  const ln = await K(`/${id}/invoices/link`, { body: { invoiceId: inv.id } });
  ok(ln.status === 200 && ln.json.invoices.some(i => i.id === inv.id && i.linked && i.paidCents === 500000) && ln.json.money.paidCents === 500000 && ln.json.events.some(e => e.kind === 'invoice_linked'), 'linking puts it on the contract with what was paid, and on its trail', JSON.stringify(ln.json.money));
  ok((await M(`/invoices/${inv.id}`)).json.invoice.contractId === id, 'Money shows the invoice belongs to the contract');
  ok(!(await K(`/${id}/invoices/candidates`)).json.invoices.some(i => i.id === inv.id), 'a linked invoice is no longer offered');
  // close out
  ok((await C(`/${id}/close`, { body: {} })).status === 403, 'only a signer closes a contract out');
  const cl = await K(`/${id}/close`, { body: { note: 'Accepted by payment' } });
  ok(cl.status === 200 && cl.json.contract.status === 'closed' && cl.json.contract.closedFrom === 'sent' && cl.json.events.some(e => e.kind === 'closed' && /Not signed; \$5,000\.00 of \$5,000\.00 paid \(invoice /.test(e.detail) && /Accepted by payment/.test(e.detail)), 'it is closed out, and the trail says it was never signed and was paid in full', JSON.stringify(cl.json.events?.slice(-1)));
  const dealRow = sql(`select d.stage||'|'||d.value_cents from contracts k join sales_deals d on d.id=k.deal_id where k.id='${id}'`);
  ok(dealRow === 'won|500000', 'its deal in Sales is won at the contract\'s value', dealRow);
  ok((await K(`/${id}/close`, { body: {} })).status === 409 && (await K(`/${id}/revise`, { body: {} })).status === 409 && (await K(`/${id}/void`, { body: { reason: 'x' } })).status === 409 && (await K(`/${id}/invoices/unlink`, { body: { invoiceId: inv.id } })).status === 200, 'closed: not closed twice, revised or voided (an invoice can still be unlinked)');
  const ro = await K(`/${id}/reopen`, { body: {} }); ok(ro.status === 200 && ro.json.contract.status === 'sent' && ro.json.events.some(e => e.kind === 'reopened'), 'reopening puts it back where it was');
  ok((await C('?status=closed')).status === 200, 'the list filters by closed');
});

await journey('J189', 'Contracts in a browser: a physical product agreement is chosen per customer, shows its product options, and switching the type swaps the wording', async () => {
  if (!playwright) { ok(true, 'skipped: no browser here'); return; }
  await C('/settings', { method: 'PUT', body: { providerName: 'Future Basics', providerAddress: '10 Studio Way, Norristown PA', signerName: 'Kyle Riggle', signerTitle: 'Founder', governingLaw: 'Pennsylvania' } });
  const capDeal = sql(`insert into sales_deals(title,stage,value_cents,contact_id,company_id) values('Beanie and cap line ${stamp}','proposal',1500000,'${ct}','${co}') returning id`).split('\n')[0];
  const b = await playwright.chromium.launch(); const errs = [];
  try {
    const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } }); await ctx.addInitScript(t => { try { localStorage.setItem('fb.admin.token', t); } catch {} }, kyle);
    const page = await ctx.newPage(); page.on('pageerror', e => errs.push(String(e))); page.on('dialog', d => d.accept());
    await page.goto(`${BASE}/contracts`, { waitUntil: 'networkidle' }); await page.waitForSelector('#app:not(.hidden)', { timeout: 15000 });
    const legends = async () => (await page.locator('#eBody fieldset legend').allInnerTexts()).map(x => x.trim().toLowerCase());
    await page.click('#newBtn'); await page.waitForSelector(`[data-deal="${capDeal}"]`); ok(await page.locator('#dKind option').count() === 5, 'the chooser offers the type of agreement: digital kinds and a physical product');
    await page.click(`[data-deal="${capDeal}"]`); await page.waitForSelector('#eBody [data-k="client.company"]');
    let lg = await legends();
    ok(await page.inputValue('[data-k="kind"]') === 'product' && lg.includes('the product') && !lg.some(x => /hosting/.test(x)), 'a deal about caps opens as a physical product agreement, with product options and no hosting', lg.join(' | '));
    await page.check('[data-cat="electronics"]'); await page.selectOption('[data-k="product.production.mode"]', 'through_us'); await page.waitForSelector('[data-k="product.production.depositPct"]');
    await page.fill('[data-k="product.production.depositPct"]', '30'); await page.fill('[data-k="scopeText"]', 'A complete tech pack\nTwo rounds of samples');
    await page.waitForFunction(() => /on final sample approval/.test(document.querySelector('#pOut')?.innerText || ''), null, { timeout: 8000 }); ok(true, 'the schedule says "on final sample approval"');
    // when the balance falls due: on final sample approval, or before production ships
    ok(await page.locator('#pParams [data-p="balanceOn"]').count() === 1 && await page.inputValue('#pParams [data-p="balanceOn"]') === 'sample', 'a product\'s plan has a "Balance due" choice, on final sample approval to start with');
    await page.selectOption('#pParams [data-p="balanceOn"]', 'ship');
    await page.waitForFunction(() => /before production ships/.test(document.querySelector('#pOut')?.innerText || '') && /Before production ships/.test(document.querySelector('#pOut')?.innerText || ''), null, { timeout: 8000 }); ok(true, 'choosing "Before production ships" changes the schedule and its rows');
    ok(await page.evaluate(() => document.querySelector('[data-k="timeline.completionOn"]')?.closest('label')?.querySelector('span')?.textContent) === 'Estimated ship date', 'the timeline\'s estimated date is now the estimated ship date');
    await page.selectOption('#pParams [data-p="balanceOn"]', 'sample'); await page.waitForFunction(() => /on final sample approval/.test(document.querySelector('#pOut')?.innerText || ''), null, { timeout: 8000 });
    await page.click('#ePrev'); await page.waitForSelector('#ePrevBox .preview'); const pv = await page.innerText('#ePrevBox');
    ok(/Samples and approval/.test(pv) && /30% deposit/.test(pv) && /lithium batteries/.test(pv) && /Quality and inspection/.test(pv), 'Preview shows the product wording, the production deposit and the electronics rules', pv.slice(0, 120));
    await page.screenshot({ path: `${process.env.JOURNEY_SHOT_DIR || process.env.JOURNEY_TMP || '/tmp'}/contract-product.png` }).catch(() => {});

    ok(/Factory introductions/.test(await page.innerText('#ePrevBox')), 'the factory introductions clause is in by default');
    await page.uncheck('[data-circ]'); await page.click('#ePrev'); await page.waitForFunction(() => document.querySelector('#ePrevBox')?.innerText && !/Factory introductions/.test(document.querySelector('#ePrevBox').innerText), null, { timeout: 8000 }); ok(await page.locator('[data-k="product.circumventionMonths"]').count() === 0, 'switching it off takes it out of the contract and hides its months');
    await page.check('[data-circ]'); await page.waitForSelector('[data-k="product.circumventionMonths"]');
    await page.selectOption('[data-k="kind"]', 'website'); await page.waitForSelector('#hostOn'); lg = await legends();
    ok(!lg.includes('the product') && lg.some(x => /hosting/.test(x)) && (await page.inputValue('[data-k="scopeText"]')).startsWith('A complete tech pack'), 'switching to a website swaps the options back and keeps what was typed', lg.join(' | ') + ' // ' + await page.inputValue('[data-k="scopeText"]'));
    await page.click('#ePrev'); await page.waitForFunction(() => /Who owns the work/.test(document.querySelector('#ePrevBox')?.innerText || ''), null, { timeout: 8000 });
    ok(!/Samples and approval/.test(await page.innerText('#ePrevBox')), 'the website wording has no sample clauses');
    await page.selectOption('[data-k="kind"]', 'product'); await page.waitForSelector('[data-cat="apparel"]'); ok((await legends()).includes('the product'), 'and back to a physical product');

    await page.click('#eX'); await page.click('#newBtn'); await page.waitForSelector('#blank'); await page.selectOption('#dKind', 'product'); await page.click('#blank'); await page.waitForSelector('#eBody [data-k="client.company"]');
    ok(await page.inputValue('[data-k="kind"]') === 'product' && (await legends()).includes('the product'), 'a blank contract can start as a physical product agreement');
    ok(errs.length === 0, 'no page errors', errs);
  } finally { await b.close(); }
});

await journey('J325', "A signed contract is invoiced from the client's room: Invoices & payments and the contract's project both list the room's agreements with the invoices each brings; one signed by both and not yet invoiced is marked and has Invoice now, which drafts its invoices and sends the payment due on signing to the client to pay on our pay page; then it shows that invoice, sent, with its pay link", async () => {
  if (!playwright) { ok(true, 'skipped: no browser here'); return; }
  await C('/settings', { method: 'PUT', body: { providerName: 'Future Basics', providerAddress: '10 Studio Way, Norristown PA', signerName: 'Kyle Riggle', signerTitle: 'Founder', governingLaw: 'Pennsylvania' } });
  const pid = room.project?.id, R = (q = '') => K(`/room/${clientId}${q}`);
  const made = await C('', { body: { content: body({ title: `Room invoice ${stamp}`, client: { company: 'Room Co', address: '1 Main St, Norristown PA 19401', signerName: 'Room Signer', signerTitle: 'Owner', signerEmail: room.email }, fee: { totalCents: 50000 } }, buildPlan({ type: 'full', totalCents: 50000, method: 'invoice' }).plan) } });
  const id = made.json.contract.id; if (pid) sql(`update contracts set project_id='${pid}' where id='${id}'`);
  ok((await R()).json.agreements.every(a => a.id !== id), '1. a draft is left to Contracts: the room does not list it');
  const tok = tokenOf((await C(`/${id}/send`, { body: {} })).json.link);
  let a = (await R()).json.agreements.find(x => x.id === id);
  ok(a && a.status === 'sent' && a.needsInvoicing === false && a.dueOnSigningCents === 50000 && /\$500\.00 on signing/.test(a.plan), '2. once sent the room lists it, with its plan and what is due on signing', a);
  ok([401, 403].includes((await call(`/v1/contracts/room/${clientId}`, { token: room.token })).status), '   a client cannot ask for it');
  await P(tok, '/sign', { body: signBody({ autopay: false, method: undefined }) }); await K(`/${id}/countersign`, { body: {} });
  a = (await R()).json.agreements.find(x => x.id === id);
  ok(a.status === 'executed' && a.needsInvoicing === false && a.invoices.length === 1 && a.invoices[0].state === 'open' && /\/pay\//.test(a.invoices[0].payUrl), '3. signed by both today, it is invoiced at once: its invoice is sent, with our pay link', a.invoices);
  // one signed before this: no invoices; the room marks it and invoices it
  sql(`delete from money_invoices where contract_id='${id}'`); sql(`update contracts set invoices_at=null where id='${id}'`);
  a = (await R()).json.agreements.find(x => x.id === id); ok(a.needsInvoicing === true && a.invoices.length === 0 && a.payOnSigningReady === true, '4. one signed by both and never invoiced is marked as needing it', a);
  if (pid) ok((await R(`?project=${pid}`)).json.agreements.some(x => x.id === id && x.needsInvoicing), '   and is listed under its project too');
  const b = await playwright.chromium.launch(); const errs = [];
  try {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }); await ctx.addInitScript(t => { try { localStorage.setItem('fb.admin.token', t); } catch {} }, kyle);
    const page = await ctx.newPage(); page.on('pageerror', e => errs.push(String(e))); page.on('dialog', d => d.accept());
    await page.goto(`${BASE}/clients/${clientId}`, { waitUntil: 'networkidle' }); await page.waitForFunction(() => typeof window.selectRoom === 'function', null, { timeout: 15000 });
    await page.evaluate(() => window.selectRoom('invoices')); await page.waitForSelector(`#roomAgreements #ag-${id}`, { timeout: 15000 });
    const card = (await page.innerText(`#ag-${id}`)).replace(/\s+/g, ' ');
    ok(/Signed by both/i.test(card) && /Not invoiced yet/.test(card) && /\$500\.00 was due on signing/.test(card) && await page.locator(`#ag-${id} button:has-text("Invoice now")`).count() === 1, '5. on a phone, Invoices & payments leads with Agreements & invoices: the signed contract is marked not invoiced, with Invoice now', card.slice(0, 260));
    const order = await page.evaluate(() => { const a = document.getElementById('roomAgreements'), q = document.getElementById('roomQuotes'); return a && q && (a.compareDocumentPosition(q) & Node.DOCUMENT_POSITION_FOLLOWING) ? 'agreements first' : 'quotes first'; });
    ok(order === 'agreements first' && /to invoice/i.test(await page.innerText('#roomAgreements h2')) && await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), '   above the quotes, counted in its heading, and with no sideways scroll', order);
    await page.screenshot({ path: `${process.env.JOURNEY_SHOT_DIR || '/tmp'}/j325-room.png` }).catch(() => {});
    if (pid) {
      await page.evaluate(p => window.selectRoom('project', p), pid); await page.waitForSelector(`#pjAgree-${pid} #ag-${id} button:has-text("Invoice now")`, { timeout: 15000 });
      ok(true, '6. the contract\'s project shows the same card and Invoice now');
      await page.click(`#pjAgree-${pid} #ag-${id} button:has-text("Invoice now")`);
      await page.waitForFunction(i => !document.querySelector(`#ag-${i} button.primary`) && /Sent · unpaid/i.test(document.getElementById(`ag-${i}`)?.innerText || ''), id, { timeout: 15000 }).catch(() => {});
    } else { await page.click(`#ag-${id} button:has-text("Invoice now")`); await page.waitForFunction(i => /Sent · unpaid/i.test(document.getElementById(`ag-${i}`)?.innerText || ''), id, { timeout: 15000 }).catch(() => {}); }
    const after = (await page.innerText(`#ag-${id}`)).replace(/\s+/g, ' ');
    ok(/Invoice \w+ · \$500\.00/.test(after) && /Sent · unpaid/i.test(after) && /Copy pay link/.test(after) && !/Invoice now/.test(after) && /emailed a link to pay \$500\.00/.test(await page.innerText('#toast').catch(() => '')), '7. Invoice now: the invoice is made and sent to be paid on our pay page, the card shows it with its pay link, and says the client was emailed', after.slice(0, 260));
    ok(sql(`select status||'|'||pay_with from money_invoices where contract_id='${id}'`) === 'sent|stripe' && (await outbox(room.email)).some(e => /^Payment due:/.test(e.subject) && /Pay \$500\.00 now/.test(e.html)), '   the invoice is sent through our pay page, and the client has the Payment due email with Pay now');
    ok(errs.length === 0, '   no page errors', errs);
  } finally { await b.close(); }
});

await journey('J332', 'A quote the client accepts makes its agreement, and the payment link comes from the agreement: half on signing and the balance before production ships, never the whole quote in one Shopify link; the person who accepted is the signer and is sent it at once; the deposit is asked for when both have signed and the balance when production is ready to ship, through the same gateway; Settings can sign for Future Basics so the deposit is asked for the moment the client signs; a gateway that is not set up falls back to the other; with no address on file the agreement waits as a draft', async () => {
  await K('/settings', { method: 'PUT', body: { providerName: 'Future Basics', providerAddress: '10 Studio Way, Norristown PA', signerName: 'Kyle Riggle', signerTitle: 'Founder', governingLaw: 'Pennsylvania', payGateway: '', quoteContract: true, quoteAutoSign: false } });
  // a room with an order quote out: 500 beanies at $13.10 and a setup fee, $6,700.00, delivered to New York (no sales tax)
  const quoteRoom = async (tag, { address = true } = {}) => {
    const r = await mk(), rc = r.client.id, email = sql(`select email from users where client_id='${rc}' order by created_at limit 1`).split('\n')[0];
    const pid = sql(`insert into projects(client_id,name,status,kind) values('${rc}','Beanie order ${tag} ${stamp}','active','product') returning id`).split('\n')[0];
    if (address) sql(`update clients set onboarding = jsonb_build_object('address', jsonb_build_object('line1','12 Comet Lane','city','Brooklyn','region','NY','postal','11201','country','United States')) where id='${rc}'`);
    const lines = JSON.stringify([{ title: 'Agent Beanie', quantity: 500, sizes: {}, unitCents: 1310, totalCents: 655000 }]), extras = JSON.stringify([{ label: 'Setup · Agent Beanie', cents: 15000 }]);
    const qid = sql(`insert into order_quotes(client_id,project_id,number,title,status,lines,extras,subtotal_cents,total_cents,sent_at) values('${rc}','${pid}','Q-J332${tag}-${stamp}','Agent Beanie order ${tag}','sent','${lines}'::jsonb,'${extras}'::jsonb,655000,670000,now()) returning id`).split('\n')[0];
    return { r, rc, email, qid, accept: () => call(`/v1/order-quotes/${qid}/decision`, { token: r.token, body: { decision: 'accept', name: 'Devon Buyer' } }) };
  };
  const contractOf = qid => sql(`select id||'|'||status||'|'||coalesce(content->'plan'->>'gateway','')||'|'||coalesce(content->'plan'->>'balanceOn','')||'|'||total_cents||'|'||(content->'client'->>'signerEmail')||'|'||(content->'plan'->'installments'->0->>'amountCents')||'|'||(content->'plan'->'installments'->1->>'amountCents') from contracts where quote_id='${qid}' and status<>'void'`).split('\n')[0].split('|');
  // (the amount is what each invoice asks for itself: it lists the whole order and takes off the other payment)
  const invoicesOf = id => sql(`select contract_seq||':'||status||':'||pay_with||':'||pay_channel||':'||greatest(0,total_cents-coalesce((select sum((c->>'amountCents')::bigint) from jsonb_array_elements(credits) c),0)) from money_invoices where contract_id='${id}' order by contract_seq`).split('\n');
  const sign = tok => P(tok, '/sign', { body: { name: 'Devon Buyer', title: 'Buyer', agree: true, esign: true } });

  // ---- 1. accepting draws up the agreement and sends it: no payment link from the quote ----
  const a = await quoteRoom('a'), acc = await a.accept(), ag = acc.json?.agreement, k = contractOf(a.qid), id = k[0], tok = tokenOf(ag?.link || '');
  ok(acc.status === 200 && ag && /^FB-C-/.test(ag.number) && ag.status === 'sent' && /\/sign\//.test(ag.link || '') && acc.json.paymentLink == null, '1. accepting the quote gives back its agreement, ready to sign, and no payment link of its own', acc.json?.agreement || acc.json);
  ok(k[1] === 'sent' && k[2] === 'stripe' && k[3] === 'ship' && k[4] === '670000' && k[5] === a.email && k[6] === '335000' && k[7] === '335000', '   the agreement is the quote: $6,700.00, half on signing and half before production ships, on our pay page, with the person who accepted as signer', k);
  ok(sql(`select coalesce(pay_url,'')||'|'||coalesce(shopify_draft_order_id,'') from order_quotes where id='${a.qid}'`) === '|' && sql(`select count(*) from invoices where client_id='${a.rc}'`) === '0', '   the quote has no Shopify draft order for the whole amount, and the room has no invoice for it');
  const mail = (await outbox(a.email)).find(e => /^Please review and sign:/.test(e.subject));
  ok(mail && /accepting quote Q-J332a/.test(mail.html) && /\$3,350\.00 on signing, \$3,350\.00 before production ships/.test(mail.html) && mail.html.includes(tok), '   they are emailed the agreement to sign, with the terms: $3,350.00 on signing, $3,350.00 before production ships', mail?.subject);
  const pub = (await P(tok)).json, rows = pub.rendered?.sections?.find(s => s.kind === 'schedule')?.rows || [];
  ok(pub.canSign === true && pub.payChannel === 'stripe' && pub.dueOnSigningCents === 335000 && rows.length === 2 && rows[0].when === 'On signing' && rows[1].when === 'Before production ships', '   the signing page shows the two payments and what is due on signing', [pub.payChannel, pub.dueOnSigningCents, rows.map(x => x.when)]);
  ok((await a.accept()).status === 409, '2. accepting twice is refused');
  const link = await call(`/v1/admin/order-quotes/${a.qid}/payment-link`, { token: kyle, body: {} });
  ok(link.status === 409 && /agreement FB-C-/.test(link.json?.error || '') && sql(`select coalesce(pay_url,'') from order_quotes where id='${a.qid}'`) === '', '   and staff cannot make a second, whole-amount link from the quote: it says the agreement asks for the money', link.json);

  // ---- 3. both sign: the deposit, and only the deposit, is asked for ----
  const s1 = await sign(tok); ok(s1.status === 200 && s1.json.executed === false && invoicesOf(id).join() === '', '3. the client signs: nothing is asked for until Future Basics has signed too', s1.json);
  const cs = await K(`/${id}/countersign`, { body: {} }), inv = invoicesOf(id);
  ok(cs.status === 200 && inv.length === 2 && inv[0] === '1:sent:stripe:stripe:335000' && inv[1] === '2:draft:stripe::335000', '   signed by both: the deposit invoice is sent to be paid on our pay page, and the balance waits as a draft set to be paid the same way', inv);
  const done = (await outbox(a.email)).find(e => /^Signed by both parties:/.test(e.subject)), now = (await P(tok)).json;
  ok(done && /Pay \$3,350\.00 now/.test(done.html) && now.payNow?.amountCents === 335000 && now.payNow.channel === 'stripe' && /\/pay\//.test(now.payNow.invoices[0].url), '   the client is emailed Pay $3,350.00 now, and the signing page leads with it', now.payNow);

  // ---- 4. production is ready to ship: the balance is asked for, the same way ----
  sql(`update money_invoices set status='paid' where contract_id='${id}' and contract_seq=1`);
  const del = await K(`/${id}/delivered`, { body: {} }), inv2 = invoicesOf(id);
  ok(del.status === 200 && del.json.asked?.length === 1 && del.json.asked[0].amountCents === 335000 && del.json.asked[0].channel === 'stripe' && inv2[1] === '2:sent:stripe:stripe:335000', '4. recording production ready to ship asks for the balance, on the same gateway as the deposit', [del.json.asked, inv2]);
  const due = (await outbox(a.email)).find(e => /^Payment due:/.test(e.subject));
  ok(due && /production ready to ship/.test(due.html) && /before production ships/.test(due.html) && /Pay \$3,350\.00 now/.test(due.html), '   and the client is emailed that the balance is due before it ships, with Pay now', due?.subject);

  // ---- 5. Settings: signed for Future Basics automatically (a signer's to switch on); a gateway that is not set up falls back ----
  const no = await C('/settings', { method: 'PUT', body: { quoteAutoSign: true } });
  ok(no.json.settings?.quoteAutoSign === false && no.json.settings.quoteAutoSignBy == null, '5. someone who does not sign for Future Basics cannot switch on signing automatically', no.json.settings);
  const on = await K('/settings', { method: 'PUT', body: { quoteAutoSign: true, payGateway: 'shopify' } });
  ok(on.json.settings?.quoteAutoSign === true && on.json.settings.quoteAutoSignBy?.email === 'kyle@thefuturebasics.com' && on.json.settings.payGateway === 'shopify' && on.json.settings.signerName === 'Kyle Riggle', '   a signer can, it signs as them, and the other settings are kept', on.json.settings);
  ok((await K('/settings')).json.payments?.gateways?.stripe === true && (await K('/settings')).json.payments.gateways.shopify === false, '   Settings says which gateways are set up (here: our pay page, not Shopify)');
  const b = await quoteRoom('b'), accB = await b.accept(), kb = contractOf(b.qid), tokB = tokenOf(accB.json?.agreement?.link || '');
  const prov = sql(`select (provider_signature->>'by')||'|'||(provider_signature->>'auto')||'|'||(provider_signature->>'name') from contracts where id='${kb[0]}'`).split('|');
  ok(accB.json?.agreement?.status === 'sent' && kb[2] === 'shopify' && prov[0] === 'kyle@thefuturebasics.com' && /^quote Q-J332b.* accepted$/.test(prov[1]) && prov[2] === 'Kyle Riggle', '6. the next accepted quote goes out already signed for Future Basics, and the trail says it was automatic', [kb, prov]);
  ok(Number(sql(`select count(*) from contract_events where contract_id='${kb[0]}' and kind='signed_provider' and detail like '%signed automatically%'`)) === 1, '   (the audit trail has it once)');
  const s2 = await sign(tokB), invB = invoicesOf(kb[0]), nowB = (await P(tokB)).json;
  ok(s2.status === 200 && s2.json.executed === true && invB[0] === '1:sent:stripe:stripe:335000' && invB[1] === '2:draft:stripe::335000' && nowB.payNow?.amountCents === 335000, '   so it is final the moment the client signs, and the deposit is asked for there and then', [s2.json, invB]);
  ok(nowB.payNow?.channel === 'stripe' && Number(sql(`select count(*) from contract_events where contract_id='${kb[0]}' and kind='payment_asked' and detail like '%on our pay page%'`)) === 1, '   it named Shopify, which is not set up here, so it was asked for on our pay page instead: the client always has a way to pay', nowB.payNow);
  const off = await K('/settings', { method: 'PUT', body: { quoteAutoSign: false, payGateway: '' } });
  ok(off.json.settings?.quoteAutoSign === false && off.json.settings.quoteAutoSignBy == null && off.json.settings.payGateway === '', '   switched off again, nobody is named to sign automatically');

  // ---- 7. nothing on file to deliver to: the agreement waits as a draft, and nothing is asked for ----
  const c = await quoteRoom('c', { address: false }), accC = await c.accept(), kc = contractOf(c.qid);
  ok(accC.status === 200 && accC.json.agreement?.status === 'draft' && accC.json.agreement.link == null && accC.json.paymentLink == null && kc[1] === 'draft' && !JSON.stringify(accC.json).includes('address'), '7. with no address on file the agreement is drafted but not sent, and the client is not shown what staff still have to fill in', accC.json?.agreement);
  ok(sql(`select status from order_quotes where id='${c.qid}'`) === 'accepted' && !(await outbox(c.email)).some(e => /^Please review and sign:/.test(e.subject)), '   the quote is still accepted, and nothing went to the client to sign yet');
  const drafted = (await K(`/${kc[0]}`)).json;
  ok((drafted.problems || []).some(x => /client's address/.test(x)) && (drafted.problems || []).some(x => /where the goods are delivered/.test(x)), '   the draft says what is missing: the client\'s address, and where the goods are delivered', drafted.problems);

  // ---- 8. the quote's terms carry into the agreement: FOB by default, DDP when the quote says so ----
  const incotermOf = qid => sql(`select coalesce(content->'product'->>'incoterm','') from contracts where quote_id='${qid}' and status<>'void'`).split('\n')[0];
  const d = await quoteRoom('d');
  sql(`update order_quotes set terms='DDP' where id='${d.qid}'`);
  const waitD = ((await call('/v1/dashboard', { token: d.r.token })).json?.waiting || []).find(w => w.kind === 'order-quote' && w.id === d.qid);
  const accD = await d.accept();
  ok(accD.status === 200 && incotermOf(d.qid) === 'DDP' && incotermOf(a.qid) === 'FOB', '8. a DDP quote draws up a DDP agreement; a quote left at FOB stays FOB', [incotermOf(d.qid), incotermOf(a.qid)]);
  ok(waitD?.terms === 'DDP' && /DDP/.test(waitD.termsText || ''),'   the client\'s quote card says the prices are DDP', waitD && [waitD.terms, waitD.termsText]);

  // ---- 9. in a browser: the editor's Paid through, Settings' quote-to-payment panel, and the signing page on a phone ----
  if (!playwright) { ok(true, '9. skipped: no browser here'); return; }
  const br = await playwright.chromium.launch(), errs = [];
  try {
    const ctx = await br.newContext({ viewport: { width: 1280, height: 900 } }); await ctx.addInitScript(t => { try { localStorage.setItem('fb.admin.token', t); } catch {} }, kyle);
    const page = await ctx.newPage(); page.on('pageerror', e => errs.push(String(e))); page.on('dialog', d => d.accept());
    await page.goto(`${BASE}/contracts?quote=${c.qid}`, { waitUntil: 'networkidle' }); await page.waitForSelector('#eBody #pGateway', { timeout: 15000 });
    await page.waitForFunction(() => /before production ships/i.test(document.querySelector('#pOut')?.innerText || ''), null, { timeout: 8000 }).catch(() => {});
    const opts = await page.locator('#pGateway option').allInnerTexts();
    ok(/before production ships/i.test(await page.innerText('#pOut')) && opts.length === 3 && opts.some(x => /Shopify checkout/.test(x)) && opts.some(x => /Stripe/.test(x)), '9. a contract drafted from a quote opens with the balance before production ships, and Paid through offers our pay page or Shopify', opts);
    await page.selectOption('#pGateway', 'shopify'); await page.waitForFunction(() => E.c.plan && E.c.plan.gateway === 'shopify', null, { timeout: 8000 }).catch(() => {});
    ok(await page.evaluate(() => E.c.plan?.gateway) === 'shopify' && await page.evaluate(() => E.c.plan.installments.length) === 2, '   choosing Shopify is kept on the plan, and the schedule is unchanged');
    await page.goto(`${BASE}/contracts`, { waitUntil: 'networkidle' }); await page.waitForSelector('#app:not(.hidden)', { timeout: 15000 });
    await page.click('.tab[data-t="settings"]'); await page.waitForSelector('#sGateway', { timeout: 15000 });
    ok(await page.isChecked('#sQuote') && !(await page.isChecked('#sAuto')) && await page.isEnabled('#sAuto') && /not set up/.test(await page.innerText('#sGateway option[value="shopify"]')), '9. Settings has the quote-to-payment panel: agreements from quotes on, signing automatically off (a signer may change it), and Shopify marked as not set up here');
    await page.locator('#sGateway').scrollIntoViewIfNeeded().catch(() => {}); await page.locator('#qSave').locator('xpath=ancestor::div[contains(@class,"panel")]').screenshot({ path: `${process.env.JOURNEY_SHOT_DIR || '/tmp'}/j332-settings.png` }).catch(() => {});
    // what this save wrote is read from its own answer: the settings are shared with journeys running beside this one (J333 switches
    // agreements from quotes off and on), so reading them back afterwards could see another journey's change
    await page.selectOption('#sGateway', 'stripe');
    const [saved] = await Promise.all([page.waitForResponse(r => r.url().endsWith('/v1/contracts/settings') && r.request().method() === 'PUT', { timeout: 8000 }).then(r => r.json()).catch(() => null), page.click('#qSave')]);
    await page.waitForFunction(() => document.querySelector('#sGateway')?.value === 'stripe' && !document.querySelector('#qMsg')?.textContent, null, { timeout: 8000 }).catch(() => {});
    ok(saved?.settings?.payGateway === 'stripe' && saved.settings.quoteContract === true && saved.settings.signerName === 'Kyle Riggle', '   saving the gateway keeps it, and the rest of the settings', saved?.settings);
    await K('/settings', { method: 'PUT', body: { payGateway: '' } });
    const ph = await br.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }), sp = await ph.newPage(); sp.on('pageerror', e => errs.push(String(e)));
    await sp.goto(`${BASE}/sign/${tokB}`, { waitUntil: 'networkidle' }); await sp.waitForSelector('#payNow', { timeout: 15000 });
    const box = (await sp.innerText('#payNow')).replace(/\s+/g, ' ');
    ok(/Pay \$3,350\.00 now/.test(box) && /due now/.test(box) && /Apple Pay, a card or your bank/.test(box) && await sp.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), '10. on a phone the signed agreement leads with Pay $3,350.00 now, and fits the screen', box.slice(0, 200));
    await sp.screenshot({ path: `${process.env.JOURNEY_SHOT_DIR || '/tmp'}/j332-sign.png` }).catch(() => {});
    ok(errs.length === 0, '   no page errors', errs);
  } finally { await br.close(); }
});

const badCount = summary(); process.exit(badCount ? 1 : 0);
