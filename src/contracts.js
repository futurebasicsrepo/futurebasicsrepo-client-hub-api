// Contracts for digital work (websites, apps, software) and for physical product development (hats, shirts, shoes, electronics): a fixed-fee agreement that is built from what the platform already knows about the deal and
// the project, circulated by a private link, signed by typing a name, and kept with an audit trail. This file is the logic with no database and no
// web server in it: the payment plan, the clauses and their merge fields, the numbers, the tamper-evident hash. contracts-routes.js stores and serves it.
//
// Money is whole cents. A payment plan is a list of installments that must add up to the fixed fee to the cent; each one is due on a date, on signing,
// or on delivery. How the client pays (ACH or card on file, or just paying each invoice) is part of the plan and part of what they agree to.
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

export const KINDS = { website: 'Website', app: 'App or software', other: 'Other digital work', product: 'Physical product development' };
export const isProduct = kind => kind === 'product';
export const STATUSES = ['draft', 'sent', 'signed_by_client', 'executed', 'declined', 'void', 'expired'];
export const PLAN_TYPES = { full: 'Pay in full', split: 'Deposit and balance', monthly: 'Monthly payments', milestones: 'By milestone' };
export const METHODS = { invoice: 'Pay each invoice', ach: 'ACH bank debit on file', card: 'Card on file', either: 'ACH or card on file (client chooses)' };
export const EVENTS = { signing: 'On signing', delivery: 'On delivery' };
// Where a payment that is not taken automatically is paid (plan.gateway): our own pay page (Stripe) or a Shopify checkout. Every payment in the
// schedule goes through the same one, and both land on the same invoice in Money. It is not part of the wording, so it is not in the fingerprint.
export const GATEWAYS = { stripe: 'Our pay page (Stripe): Apple Pay, a card or the bank', shopify: 'Shopify checkout' };
// What a payment that waits for the work to be done is called. For digital work it is delivery. For a physical product the contract chooses
// (plan.balanceOn): the approved final sample (the default), or the production order being ready to ship, so the balance is paid before it ships.
// Either way it is the one moment staff record on the contract (delivered_on), and the payments that wait for it fall due that day.
export const BALANCE_ON = { sample: 'On final sample approval', ship: 'Before production ships' };
const DUE_WORDS = {
  digital: { on: 'On delivery', when: 'on delivery', record: 'Record delivery', prompt: 'Date the work was delivered', done: 'Delivered', moment: 'delivery', note: 'Due when the work is delivered.', est: 'Estimated completion' },
  sample: { on: 'On final sample approval', when: 'on final sample approval', record: 'Record final sample approval', prompt: 'Date the final sample was approved', done: 'Final sample approved', moment: 'final sample approval', note: 'Due when the final sample is approved.', est: 'Estimated final sample approval' },
  ship: { on: 'Before production ships', when: 'before production ships', record: 'Record production ready to ship', prompt: 'Date the production order is ready to ship', done: 'Production ready to ship', moment: 'production being ready to ship', note: 'Due before the production order ships.', est: 'Estimated ship date' },
};
export const dueWords = (kind, plan) => (isProduct(kind) ? DUE_WORDS[plan?.balanceOn === 'ship' ? 'ship' : 'sample'] : DUE_WORDS.digital);
export const eventLabel = (event, kind, plan) => (event === 'delivery' ? dueWords(kind, plan).on : EVENTS[event] || '');
export const MAX_INSTALLMENTS = 48;

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const clip = (v, n) => String(v ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, n);
const line = (v, n) => clip(v, n).replace(/\s+/g, ' ');
const isDate = s => ISO.test(String(s || '')) && !Number.isNaN(Date.parse(s + 'T00:00:00Z')) && new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s;

export const dollars = (cents, currency = 'USD') => new Intl.NumberFormat('en-US', { style: 'currency', currency: currency || 'USD' }).format(Number(cents || 0) / 100);
export const longDate = d => { if (!isDate(d)) return ''; return new Date(d + 'T00:00:00Z').toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' }); };
export const todayISO = (now = new Date()) => now.toISOString().slice(0, 10);

// The same day of the month, n months on, held to the end of a short month (31 January + 1 month = 28 February).
export function addMonths(date, n) {
  const [y, m, d] = date.split('-').map(Number), t = (m - 1) + n, yy = y + Math.floor(t / 12), mm = ((t % 12) + 12) % 12;
  const last = new Date(Date.UTC(yy, mm + 1, 0)).getUTCDate();
  return `${String(yy).padStart(4, '0')}-${String(mm + 1).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
}
export const addDays = (date, n) => new Date(Date.parse(date + 'T00:00:00Z') + n * 86400_000).toISOString().slice(0, 10);

// ---- payment plans ----------------------------------------------------------------------------------------------------------------------------
// An installment: { label, amountCents, dueOn: 'YYYY-MM-DD' | null, event: 'signing' | 'delivery' | null }. Exactly one of dueOn / event says when.
// a product priced per unit (apparel, headwear, bags, accessories…): each line an item, how many and the price of one; the total is their sum
// Rates instead of a fixed fee (fee.charge 'rates'): an agreement that bills by rate (a monthly fee, a fee per order, costs passed through, work
// quoted per product) lists its rates, and the agreement leads with them instead of a total. Its scheduled payments (the monthly fee, say) still
// make the contract's total, for the plan, Money and Sales, but the client is never shown that sum as a fee. [{ label, price, terms }]
export const MAX_RATES = 12;
export function cleanRates(list) {
  return (Array.isArray(list) ? list : []).map(r => ({ label: line(r?.label, 80), price: line(r?.price, 120), terms: line(r?.terms, 200) })).filter(r => r.label && r.price).slice(0, MAX_RATES);
}
export const isRates = fee => fee?.charge === 'rates' && Array.isArray(fee.rates) && fee.rates.length > 0;
export function cleanUnits(list) {
  return (Array.isArray(list) ? list : []).slice(0, 40).map(u => ({ item: String(u?.item ?? '').replace(/\s+/g, ' ').trim().slice(0, 160), qty: Math.round(Number(u?.qty)), unitCents: Math.round(Number(u?.unitCents)), ...(u?.taxable === false ? { taxable: false } : {}) }))
    .filter(u => u.item && Number.isFinite(u.qty) && u.qty > 0 && u.qty <= 1_000_000 && Number.isFinite(u.unitCents) && u.unitCents >= (u.qty === 1 ? -10_000_000 : 0) && u.unitCents <= 10_000_000);
}
// A one-off line (setup, freight) is an item of quantity 1; a discount is one with a negative price. Sales tax is a rate on the taxed lines only:
// products are taxed, and a line marked taxable: false (shipping, setup, a service fee) is not.
export const cleanTaxRate = v => { const n = Math.round(Number(v) * 1000) / 1000; return Number.isFinite(n) && n > 0 ? Math.min(30, n) : 0; };
export const taxableOf = units => units.reduce((a, u) => a + (u.taxable === false ? 0 : u.qty * u.unitCents), 0);
export const taxOf = (subtotalCents, ratePct) => (ratePct > 0 && subtotalCents > 0 ? Math.round(subtotalCents * ratePct / 100) : 0);
// ---- sales tax by where the goods are delivered ----------------------------------------------------------------------------------------------
// Tax on goods follows the delivery address. Future Basics is registered to collect sales tax in Pennsylvania only: goods delivered in PA are
// taxed at the state rate (Contracts → Settings, 6%) plus the local rate where there is one (Philadelphia +2%, Allegheny County +1%); goods
// delivered to any other state or outside the US are not taxed (any use tax there is the buyer's); a client with a resale or exemption
// certificate is not taxed. Not legal or tax advice: the rates and the registered states are the company's to confirm.
export const US_STATES = { AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware', DC: 'District of Columbia', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York', NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming', PR: 'Puerto Rico' };
export const OUTSIDE_US = 'INTL';
export const REGISTERED_STATES = ['PA'];
export const PA_LOCAL = { none: { label: 'No local tax', pct: 0 }, philadelphia: { label: 'Philadelphia', pct: 2 }, allegheny: { label: 'Allegheny County', pct: 1 } };
// the state in an address: "…, Brooklyn NY 11201", "…, Norristown, PA", or the state's name; a foreign country reads as outside the US
export function stateOf(address) {
  const a = String(address || ''); if (!a.trim()) return '';
  const code = /\b([A-Z]{2})\b,?\s*\d{5}(?:-\d{4})?\b/.exec(a)?.[1] || /,\s*([A-Z]{2})\s*(?:,\s*(?:USA?|United States(?: of America)?))?\s*$/i.exec(a.trim())?.[1]?.toUpperCase() || /\s([A-Z]{2})\s*(?:,\s*(?:USA?|United States(?: of America)?))?\s*$/.exec(a.trim())?.[1];
  if (code && US_STATES[code]) return code;
  const lower = a.toLowerCase();
  for (const [k, name] of Object.entries(US_STATES)) if (new RegExp(`\\b${name.toLowerCase()}\\b`).test(lower) && !(k === 'WA' && /washington,? d\.?c/.test(lower))) return k;
  if (/\b(canada|mexico|united kingdom|england|scotland|wales|ireland|france|germany|italy|spain|portugal|netherlands|belgium|sweden|norway|denmark|finland|switzerland|austria|australia|new zealand|japan|china|hong kong|taiwan|korea|singapore|india|brazil|uae|united arab emirates|israel)\b/i.test(a)) return OUTSIDE_US;
  return '';
}
export const localOf = address => (/\bphiladelphia\b/i.test(address) ? 'philadelphia' : /\b(pittsburgh|allegheny)\b/i.test(address) ? 'allegheny' : 'none');
export function cleanDelivery(d) {
  const state = String(d?.state || '').toUpperCase(), address = String(d?.address ?? '').trim().slice(0, 300);
  return { address, state: US_STATES[state] || state === OUTSIDE_US ? state : '', local: state === 'PA' && PA_LOCAL[d?.local] ? d.local : 'none', exempt: d?.exempt === true };
}
// → { ratePct, known, words, label } for a delivery; known is false until a state (or an exemption) is given
export function taxRule(delivery, paRatePct = 6) {
  const d = cleanDelivery(delivery), pa = Number.isFinite(Number(paRatePct)) ? Number(paRatePct) : 6;
  if (d.exempt) return { ratePct: 0, known: true, label: 'Sales tax (none: resale or exemption certificate)', words: 'No sales tax is charged: the Client has given Future Basics a resale or exemption certificate for these goods, and any tax due on them is the Client\'s.' };
  if (d.state === OUTSIDE_US) return { ratePct: 0, known: true, label: 'Sales tax (none: delivered outside the US)', words: 'No sales tax is charged: the goods are delivered outside the United States. Import duties and taxes there are the Client\'s.' };
  if (!d.state) return { ratePct: null, known: false, label: '', words: '' };
  const name = US_STATES[d.state];
  if (!REGISTERED_STATES.includes(d.state)) return { ratePct: 0, known: true, label: `Sales tax (none: delivered to ${name})`, words: `No sales tax is charged: the goods are delivered to ${name}, where Future Basics does not collect sales tax. Any use tax due there is the Client's.` };
  const local = d.state === 'PA' ? PA_LOCAL[d.local] : PA_LOCAL.none, rate = Math.round((pa + (local?.pct || 0)) * 1000) / 1000, where = local?.pct ? `${name}, ${local.label}` : name;
  return { ratePct: rate, known: true, label: `Sales tax, ${pctWords(rate)} (${where})`, words: `Sales tax is charged at ${pctWords(rate)} (${where}) on the products only`, where };
}

const pctWords = r => `${Number(r).toLocaleString('en-US', { maximumFractionDigits: 3 })}%`;
export const unitsTotal = units => units.reduce((a, u) => a + u.qty * u.unitCents, 0);
const PER_UNIT_FEE = 'The price is set per unit for the quantities below: the total is each quantity times its unit price. The unit prices hold for these quantities; ordering more or fewer units changes the total at the same unit prices, agreed in writing. Unless the scope says otherwise, the price does not include freight, duties or taxes.';
// the same clause when the lines carry their own one-off charges and sales tax: it says what the total holds
const perUnitFee = (fee, settings = {}) => {
  const rule = fee.delivery ? taxRule(fee.delivery, settings.taxRatePct) : null, start = 'The price is set per unit for the quantities below: each product line is its quantity times its unit price, and one-off lines (such as setup and freight) are charged as listed. The unit prices hold for these quantities; ordering more or fewer units changes the total at the same unit prices, agreed in writing.';
  if (fee.taxCents > 0) return `${start} ${rule?.known && rule.ratePct > 0 ? rule.words : `Sales tax is charged at ${pctWords(fee.taxRatePct)} on the products only`}${(fee.units || []).some(u => u.taxable === false) ? ' (the lines marked “no tax”, such as shipping, setup and service fees, are not taxed)' : ''}, by where the goods are delivered, and is part of the total. Import duties and anything not listed are not included unless the scope says otherwise.`;
  if (rule?.known) return `${start} ${rule.words} Import duties and anything not listed are not included unless the scope says otherwise.`;
  return PER_UNIT_FEE;
};
// Payment terms on a dated payment (plan.netDays): it is invoiced on its date and falls due that many days later, which is when an automatic payment
// is taken. 0 (none) is the default: a dated payment is due on its date. Payments on signing or on delivery are due at once whatever the terms.
export const MAX_NET_DAYS = 90;
export const netDaysOf = plan => { const n = Math.round(Number(plan?.netDays) || 0); return n > 0 && n <= MAX_NET_DAYS ? n : 0; };
export function buildPlan({ type = 'full', totalCents, depositCents = null, depositPct = null, months = 0, firstDueOn = null, deliveryOn = null, milestones = [], method = 'invoice', autopay = false, note = '', balanceOn = null, gateway = null, netDays = 0 } = {}) {
  const total = Math.round(Number(totalCents));
  if (!Number.isFinite(total) || total <= 0) return { error: 'Set the fixed fee first' };
  if (!PLAN_TYPES[type]) return { error: 'Choose how the fee is paid' };
  const dep = depositCents != null && depositCents !== '' ? Math.round(Number(depositCents)) : depositPct != null && depositPct !== '' ? Math.round(total * Number(depositPct) / 100) : null;
  let installments = [];
  if (type === 'full') installments = [{ label: 'Payment in full', amountCents: total, dueOn: null, event: 'signing' }];
  else if (type === 'split') {
    const d = dep ?? Math.round(total / 2);
    if (d <= 0 || d >= total) return { error: 'The deposit has to be more than nothing and less than the fee' };
    installments = [{ label: 'Deposit', amountCents: d, dueOn: null, event: 'signing' }, { label: 'Balance', amountCents: total - d, dueOn: deliveryOn || null, event: deliveryOn ? null : 'delivery' }];
  } else if (type === 'monthly') {
    const n = Math.round(Number(months));
    if (!Number.isInteger(n) || n < 2 || n > MAX_INSTALLMENTS) return { error: `Monthly payments run from 2 to ${MAX_INSTALLMENTS} months` };
    if (!isDate(firstDueOn)) return { error: 'Pick the date of the first monthly payment' };
    const d = dep ?? 0; if (d < 0 || d >= total) return { error: 'The deposit has to be less than the fee' };
    const rest = total - d, base = Math.floor(rest / n), extra = rest - base * n;
    if (d > 0) installments.push({ label: 'Deposit', amountCents: d, dueOn: null, event: 'signing' });
    for (let i = 0; i < n; i++) installments.push({ label: `Payment ${i + 1} of ${n}`, amountCents: base + (i === n - 1 ? extra : 0), dueOn: addMonths(firstDueOn, i), event: null });
  } else if (type === 'milestones') {
    if (!Array.isArray(milestones) || milestones.length < 2) return { error: 'Add at least two milestones' };
    let left = total;
    installments = milestones.map((m, i) => {
      const last = i === milestones.length - 1;
      const amt = m.amountCents != null && m.amountCents !== '' ? Math.round(Number(m.amountCents)) : last ? left : Math.round(total * Number(m.pct || 0) / 100);
      left -= amt;
      return { label: line(m.label, 80) || `Milestone ${i + 1}`, amountCents: amt, dueOn: isDate(m.dueOn) ? m.dueOn : null, event: isDate(m.dueOn) ? null : (EVENTS[m.event] ? m.event : 'delivery') };
    });
  }
  const net = Math.round(Number(netDays) || 0); if (net < 0 || net > MAX_NET_DAYS) return { error: `Payment terms run from 0 to ${MAX_NET_DAYS} days` };
  const plan = { type, method: METHODS[method] ? method : 'invoice', autopay: !!autopay, installments, note: clip(note, 600), ...(BALANCE_ON[balanceOn] ? { balanceOn } : {}), ...(GATEWAYS[gateway] ? { gateway } : {}), ...(net && installments.some(p => p.dueOn) ? { netDays: net } : {}) };
  const bad = checkPlan(plan, total); return bad ? { error: bad } : { plan };
}

// null when the plan is sound, else a sentence a person can act on.
export function checkPlan(plan, totalCents) {
  if (!plan || !PLAN_TYPES[plan.type]) return 'Choose how the fee is paid';
  if (!METHODS[plan.method]) return 'Choose how the client pays';
  const list = plan.installments;
  if (!Array.isArray(list) || !list.length) return 'The payment plan has no payments in it';
  if (list.length > MAX_INSTALLMENTS) return `A plan can have up to ${MAX_INSTALLMENTS} payments`;
  let sum = 0;
  for (const [i, p] of list.entries()) {
    if (!Number.isInteger(p.amountCents) || p.amountCents < 100) return `Payment ${i + 1} must be at least $1.00`;
    if (!!p.dueOn === !!p.event) return `Payment ${i + 1} needs either a date or “on signing” / “on delivery”`;
    if (p.dueOn && !isDate(p.dueOn)) return `Payment ${i + 1} has a date that is not a real date`;
    if (p.event && !EVENTS[p.event]) return `Payment ${i + 1} has an unknown trigger`;
    if (!line(p.label, 80)) return `Payment ${i + 1} needs a name`;
    sum += p.amountCents;
  }
  if (sum !== Number(totalCents)) return `The payments add up to ${dollars(sum)} but the fixed fee is ${dollars(totalCents)}`;
  const dated = list.filter(p => p.dueOn).map(p => p.dueOn);
  if (dated.some((d, i) => i && d < dated[i - 1])) return 'The payment dates must run in order';
  if (plan.autopay && !['ach', 'card', 'either'].includes(plan.method)) return 'Automatic payments need ACH or a card on file';
  if (plan.netDays != null && (!Number.isInteger(plan.netDays) || plan.netDays < 0 || plan.netDays > MAX_NET_DAYS)) return `Payment terms run from 0 to ${MAX_NET_DAYS} days`;
  return null;
}

// When each payment falls once the contract is signed on `signedOn`; a delivery payment falls on the estimated completion date (or stays open).
// With payment terms, a dated payment is invoiced on its date (issueOn) and falls due the terms later.
export function schedule(plan, { signedOn, deliveryOn = null } = {}) {
  const net = netDaysOf(plan);
  return plan.installments.map(p => ({ ...p, ...(p.dueOn && net ? { issueOn: p.dueOn } : {}), falls: p.dueOn ? addDays(p.dueOn, net) : (p.event === 'signing' ? signedOn : (deliveryOn || null)) }));
}
// "January 1, 2027", or with terms "invoiced January 1, 2027, due January 31, 2027"
export const datedWords = (plan, dueOn) => { const net = netDaysOf(plan); return net ? `invoiced ${longDate(dueOn)}, due ${longDate(addDays(dueOn, net))}` : longDate(dueOn); };

// Where one payment of a signed agreement stands, for the invoice it is on: which payment it is, when it falls due, and whether it is too soon to ask
// for it (its invoice date, or the day it falls due, has not come; or the event it waits on has not been recorded).
// c: { content, client_signature, executed_at, delivered_on }  → { seq, of, label, falls, early, waits } or null
export function paymentOf(c, seq, today = todayISO()) {
  const plan = c?.content?.plan; if (!Array.isArray(plan?.installments) || !(seq >= 1)) return null;
  const day = x => (x instanceof Date ? x.toISOString() : String(x || '')).slice(0, 10) || null, product = isProduct(c.content.kind);
  const list = schedule(plan, { signedOn: day(c.client_signature?.at || c.executed_at) || today, deliveryOn: day(c.delivered_on) || (product ? null : c.content.timeline?.completionOn) || null }), p = list[seq - 1]; if (!p) return null;
  const from = p.issueOn || p.falls;
  return { seq, of: list.length, label: p.label || '', falls: p.falls || null, early: !from || from > today, waits: p.falls ? '' : dueWords(c.content.kind, plan).when };
}

export function planWords(plan, currency = 'USD', kind = '') {
  const c = n => dollars(n, currency), list = plan.installments;
  const net = netDaysOf(plan), when = p => p.dueOn ? (net ? datedWords(plan, p.dueOn) : `on ${longDate(p.dueOn)}`) : p.event === 'signing' ? 'on signing' : dueWords(kind, plan).when;
  if (plan.type === 'monthly') {
    const monthly = list.filter(p => p.dueOn), dep = list.find(p => p.event === 'signing');
    return `${dep ? `${c(dep.amountCents)} on signing, then ` : ''}${monthly.length} monthly payments of ${c(monthly[0].amountCents)}${monthly.at(-1).amountCents !== monthly[0].amountCents ? ` (the last is ${c(monthly.at(-1).amountCents)})` : ''}, ${net ? 'invoiced ' : ''}from ${longDate(monthly[0].dueOn)} to ${longDate(monthly.at(-1).dueOn)}${net ? `, each due ${net} days after its invoice` : ''}`;
  }
  return list.map(p => `${c(p.amountCents)} ${when(p)}`).join(', ');
}

export function methodParagraph(plan, providerName) {
  const m = plan.method;
  const net = netDaysOf(plan), terms = net ? ` Each dated payment is invoiced on its date, and we email the invoice that day; it shows the date it was sent and its due date, ${net} days later (net ${net}).` : '';
  if (m === 'invoice') return net ? `We email an invoice for each payment, with a link to pay it online.${terms} A payment on signing or on delivery is due when it is invoiced.` : `We email an invoice for each payment on its due date, with a link to pay it online. Each invoice is due within the terms printed on it.`;
  const how = m === 'ach' ? 'bank account (ACH debit)' : m === 'card' ? 'card' : 'bank account (ACH debit) or card, whichever the Client chooses when signing';
  const set = `The Client gives the details on a secure payment form shown right after signing (and again from the agreement link). The number goes straight to the payment processor, and ${providerName} does not keep card or bank numbers on its own systems.`;
  if (!plan.autopay) return `The Client pays by ${how}. ${set}${terms} Each payment is requested on its due date and the Client approves it then.`;
  return `The Client authorizes ${providerName} to charge the ${how} on file for each payment in this schedule on the date it falls due, and for no other amount.${net ? ` Each dated payment is invoiced on its date, and we email the invoice that day; it shows the date it was sent and its due date, ${net} days later (net ${net}), and the payment is taken on that due date.` : ''} ${set} We email a notice a few days before each payment and a receipt after it. The Client can cancel this authorization or change the payment method by writing to ${providerName} at least three business days before the next payment is due. A payment that fails is tried again once, three days later; if it still fails the Client agrees to pay that installment by another method within ten days.`;
}

// ---- physical product development ---------------------------------------------------------------------------------------------------------------
// Hats, shirts, shoes, electronics: the fixed fee pays for our development work (design, tech pack, sampling, sourcing). Production is a separate order,
// confirmed with us in writing (mode 'through_us', the default: we order from the factory and the client only ever sees its own price), placed with the factory
// by the client (mode 'direct'), or not covered at all ('none').
export const PRODUCT_CATEGORIES = {
  apparel: { label: 'Apparel (shirts, hoodies, outerwear)', rules: 'fibre content, care and country-of-origin labels, and for children\'s clothing the safety rules on flammability, drawcords and small parts' },
  headwear: { label: 'Headwear (hats, caps)', rules: 'fibre content and country-of-origin labels, and for children\'s products the small-part and lead rules' },
  footwear: { label: 'Footwear', rules: 'material, size and country-of-origin labels, and the chemical limits for materials that touch the skin' },
  electronics: { label: 'Electronics', rules: 'electrical-safety and radio-frequency approvals for each market it is sold in (for example FCC, UL, CE and UKCA), restricted-substance rules such as RoHS, and the packing and shipping rules for lithium batteries' },
  accessories: { label: 'Bags and accessories', rules: 'material and country-of-origin labels and, where they apply, children\'s product safety labels and tests' },
  other: { label: 'Other product', rules: '' }
};
export const INCOTERMS = {
  EXW: 'ex works (the Client collects the goods at the factory)',
  FOB: 'FOB (free on board: the goods are the Client\'s responsibility once loaded at the port of departure)',
  DDP: 'DDP (delivered duty paid: the goods are delivered to the Client\'s address with duties and taxes paid)'
};
export const PRODUCTION_MODES = { through_us: 'We order from the factory and supply the goods (the client does not see factory prices)', direct: 'The client orders from the factory directly', none: 'Not covered by this agreement' };
// circumventionMonths 0 leaves the Factory introductions clause out of the contract
export const defaultProduct = () => ({ categories: [], sampleRounds: 2, circumventionMonths: 24, incoterm: 'FOB', aql: '2.5 for major defects and 4.0 for minor defects', production: { mode: 'through_us', depositPct: 50 } });
export function cleanProduct(input) {
  const i = input || {}, d = defaultProduct();
  const categories = [...new Set((Array.isArray(i.categories) ? i.categories : []).map(String).filter(k => PRODUCT_CATEGORIES[k]))];
  const rounds = Math.round(Number(i.sampleRounds ?? d.sampleRounds)), dep = Math.round(Number(i.production?.depositPct ?? d.production.depositPct));
  const hold = Math.round(Number(i.circumventionMonths ?? d.circumventionMonths));
  return { categories, sampleRounds: Math.min(10, Math.max(0, Number.isFinite(rounds) ? rounds : d.sampleRounds)), circumventionMonths: Math.min(120, Math.max(0, Number.isFinite(hold) ? hold : d.circumventionMonths)), incoterm: INCOTERMS[i.incoterm] ? i.incoterm : d.incoterm, aql: line(i.aql, 80) || d.aql,
    production: { mode: PRODUCTION_MODES[i.production?.mode] ? i.production.mode : d.production.mode, depositPct: Math.min(100, Math.max(1, Number.isFinite(dep) ? dep : d.production.depositPct)) } };
}
// The words of the production clause, which depend on who places the orders.
export function productionWords(product, map, perUnit = false) {
  const mode = product?.production?.mode;
  // priced per unit, the contract is itself the order for the run it prices; later runs are ordered the usual way
  if (perUnit && mode === 'through_us') return productionWords(product, map).replace('Production runs are not part of the fixed fee. Future Basics places each production order with the factory itself', 'The goods priced above are a production run: Future Basics orders them from the factory itself and supplies them to the Client, and this agreement is the order for that run. Any further run works the same way: Future Basics places each production order with the factory itself');
  if (mode === 'direct') return 'Production runs are not part of the fixed fee. When the Client is ready to produce, the Client places each order directly with the factory on the factory\'s written quotation and pays the factory directly under the factory\'s terms. Future Basics is not the manufacturer and is not a party to the factory\'s contract. As part of this agreement we give the factory the approved tech pack and the approved sample requirements, follow each order through production, arrange the inspection described below, and act for the Client in good faith to settle any problem that comes up. We do not guarantee the factory\'s work, prices or dates.';
  if (mode === 'through_us') return `Production runs are not part of the fixed fee. Future Basics places each production order with the factory itself and supplies the goods to the Client. Each run is confirmed by a written order that we send and the Client approves in writing (email is fine). It states the quantity, the unit price the Client pays, the deposit, the lead time and the shipping terms, and once approved it forms part of this agreement. Unless the order says otherwise, the Client pays a ${map.production_deposit_pct}% deposit before we place the order with the factory and the balance before the goods ship. The goods become the Client's when it has paid for them in full. Goods made to the Client's design cannot be cancelled or changed once materials are ordered or cutting has begun: the Client pays for the materials bought and the work done up to the time we are told. A quoted price can change if materials, tariffs or exchange rates move before the order is approved.

The Client pays the price on the order and deals only with us. What we pay the factory, our factory quotations and our margin are our own business and are not shown to the Client, and the Client has no right to see them.

Because we supply the goods, we answer to the Client for them: goods that do not match the approved sample and the order are reworked, replaced or credited by us, whatever arrangement we have with the factory. For goods we supply, our total liability for a defect is limited to the price the Client paid for the goods affected, in place of the limit under Limit of liability.`;
  return '';
}
const complianceDetails = product => { const rules = (product?.categories || []).map(k => PRODUCT_CATEGORIES[k]?.rules).filter(Boolean); return rules.length ? rules.join('; ') : 'any labelling, safety, testing and certification rules that apply to the product where it is sold'; };

// ---- clauses ------------------------------------------------------------------------------------------------------------------------------------
// kind 'text' is the clause's own words (with {{merge fields}}); the others are drawn from the structured parts of the contract so the numbers cannot drift.
export const TERMS = { governingLaw: '', warrantyDays: 30, cureDays: 10, reviewDays: 5, pauseDays: 10, expiresDays: 14 };

export function defaultSections(kind = 'website') {
  const t = (id, title, body) => ({ id, title, kind: 'text', body });
  if (isProduct(kind)) return productSections(t);
  return [
    t('parties', 'Parties', 'This agreement is made on {{effective_date}} between {{provider_name}} ("Future Basics"), {{provider_address}}, and {{client_company}} (the "Client"), {{client_address}}. It covers the project described below (the "Project"): {{project_name}}.'),
    { id: 'scope', title: 'Scope of work', kind: 'scope', body: 'Future Basics will design, build and deliver the following for the Client. Anything not listed here is outside this agreement and can be added through a change request.' },
    { id: 'timeline', title: 'Timeline', kind: 'timeline', body: 'The dates below are our best plan, not a guarantee. They hold as long as the Client provides content, access, feedback and approvals within {{review_days}} business days of each request. Time the Client takes beyond that moves the dates by the same amount.' },
    { id: 'fee', title: 'Fixed fee', kind: 'fee', body: 'The fee for the Project is a fixed price. It covers the scope above and no more, and it does not change because the work takes us more or less time than we planned.' },
    { id: 'schedule', title: 'Payment schedule', kind: 'schedule', body: '' },
    t('changes', 'Changes to the scope', 'If the Client wants something that is not in the scope, either party can propose a change in writing (email is fine). We say what it adds in price and time, and the change only counts once the Client agrees to it in writing. Work already done on an agreed scope is not redone for free because a preference changed.'),
    t('client', 'What the Client provides', 'The Client provides the content, images, logins and decisions we ask for, on time, and confirms that it has the right to use everything it gives us. The Client names one person who can approve work on its behalf. If the Client goes quiet for more than {{pause_days}} days, or a payment is more than {{pause_days}} days late, we may pause the work until things are back on track and we will tell the Client in writing first.'),
    t('ownership', 'Who owns the work', 'When the Client has paid every payment in this agreement, it owns the custom designs, text, images and code we create for it under this agreement. Future Basics keeps ownership of its own tools, templates and code libraries that existed before the Project or are used across clients, and gives the Client a permanent license to use them as part of the finished work. Third-party and open-source components stay under their own licenses. Until the final payment is made the Client has a license to use the work only as agreed here. Future Basics may show the finished work in its portfolio unless the Client asks us not to in writing.'),
    { id: 'hosting', title: 'Hosting and maintenance', kind: 'hosting', body: '' },
    t('confidential', 'Confidentiality', 'Each party keeps the other\'s non-public business information private, uses it only for this Project, and returns or deletes it on request when the Project ends. This does not cover information that is already public, that the party already knew, or that the law requires it to disclose.'),
    t('warranty', 'Our promise, and its limits', 'We will do the work with the care and skill expected of a professional studio. If the Client reports a defect in what we delivered within {{warranty_days}} days of delivery, we fix it at no charge. After that, fixes are quoted as new work. Apart from this, the work is provided as it is: we do not promise results such as traffic, search ranking, sales or uptime of services we do not run, and we are not responsible for third-party services the work relies on.'),
    t('liability', 'Limit of liability', 'Neither party is liable to the other for lost profits, lost data or any indirect or consequential loss. Each party\'s total liability under this agreement is limited to the fees the Client has paid under it. This does not limit anything the law does not allow to be limited.'),
    t('termination', 'Ending the agreement', 'Either party can end this agreement by writing to the other if the other breaks it in a serious way and does not fix it within {{cure_days}} days of being told. The Client can also end it at any time by writing to us. In either case the Client pays for the work done up to the date of ending, and fees already paid for work done are not refunded. Sections on ownership, confidentiality, liability and payment of money owed continue after the agreement ends.'),
    t('general', 'General', 'This is the whole agreement between us about the Project and replaces anything said or written before it. It can only be changed in writing that both parties accept. Neither party can hand this agreement to someone else without the other\'s written consent, except to a successor of its whole business. If a part of it cannot be enforced, the rest still applies. It is governed by the laws of {{governing_law}}. Both parties agree that signing electronically has the same effect as signing on paper, that this agreement can be signed in separate copies, and that the signed electronic copy is the original.')
  ];
}

function productSections(t) {
  return [
    t('parties', 'Parties', 'This agreement is made on {{effective_date}} between {{provider_name}} ("Future Basics"), {{provider_address}}, and {{client_company}} (the "Client"), {{client_address}}. It covers the product development project described below (the "Project"): {{project_name}}.'),
    { id: 'scope', title: 'Scope of work', kind: 'scope', body: 'Future Basics will carry out the following development work for the Client. Anything not listed here is outside this agreement and can be added through a change request.' },
    { id: 'timeline', title: 'Timeline', kind: 'timeline', body: 'The dates below are our best plan, not a guarantee. They hold as long as the Client gives content, approvals and feedback within {{review_days}} business days of each request. They also depend on factory sampling and production times, materials, customs and freight, which are outside our control. Time the Client takes, or a delay outside our control, moves the dates by the same amount.' },
    { id: 'fee', title: 'Fixed fee', kind: 'fee', body: 'The fee is a fixed price for our development work described in the scope above: design, tech packs, sampling management and sourcing. It does not include the cost of samples, materials, tooling, production, inspection, testing, certification, freight, duties or taxes unless the scope says it does, and it does not change because the work takes us more or less time than we planned.' },
    { id: 'schedule', title: 'Payment schedule', kind: 'schedule', body: '' },
    t('changes', 'Changes to the scope', 'If the Client wants something that is not in the scope, either party can propose a change in writing (email is fine). We say what it adds in price and time, and the change only counts once the Client agrees to it in writing. Work already done on an approved design or sample is not redone for free because a preference changed.'),
    t('samples', 'Samples and approval', 'The fixed fee includes up to {{sample_rounds}} rounds of samples. A round is one set of samples made from the tech pack and the Client\'s feedback on the round before it. Extra rounds, and the cost of the samples themselves, materials and shipping, are quoted before we order them unless the scope says they are included. The Client approves each sample, or lists the changes it wants, in writing within {{review_days}} business days. The sample the Client approves in writing, together with the tech pack, is the standard that production is made and inspected against (the "approved sample"). Production does not start until the Client has approved a pre-production sample, and a change after that approval can change the price and the dates.'),
    { id: 'production', title: 'Production runs', kind: 'production', body: '' },
    t('quality', 'Quality and inspection', 'Production is checked against the approved sample and the tech pack. Unless an order says otherwise, finished goods are inspected before they ship, to an acceptable quality level of {{aql}}. We arrange the inspection, either ourselves or through a third-party inspector whose cost we quote first, and we share the report. Goods that fail are reworked or remade by the factory before they ship, unless the Client approves the difference in writing. A defect the inspection report did not show must be reported in writing, with photos, within {{warranty_days}} days of the goods arriving. Who answers to the Client for defects in the goods is set out under Production runs.'),
    t('client', 'What the Client provides', 'The Client provides the artwork, logos, content, specifications and decisions we ask for, on time, and confirms that it has the right to use everything it gives us. The Client names one person who can approve work and samples on its behalf. If the Client goes quiet for more than {{pause_days}} days, or a payment is more than {{pause_days}} days late, we may pause the work until things are back on track and we will tell the Client in writing first.'),
    t('compliance', 'Where the product is sold', 'The Client decides where the product will be sold and is responsible for it meeting the legal requirements there. That includes {{compliance_details}}. We flag requirements we know of, and we put what the Client tells us on the tech pack and on the factory\'s order, but we are not a testing laboratory or a certification body and we do not give legal advice. Testing and certification are paid for by the Client, and a product is not approved for sale just because it was made or shipped.'),
    t('ownership', 'Who owns the work', 'When the Client has paid every payment in this agreement, it owns the designs, patterns, tech packs, artwork and other custom work we create for it under this agreement. Future Basics keeps ownership of its own tools, templates, base patterns and know-how, and of anything that existed before the Project or is used across clients, and gives the Client a permanent license to use them as part of the finished product. Tooling, molds and lasts paid for by the Client belong to the Client, even when the factory holds them, and we will help arrange their transfer. Samples belong to the Client once they are paid for. The Client confirms that it owns or may use the logos, names and artwork it gives us, and covers claims that this material infringes someone else\'s rights. Future Basics may show photos of the finished product in its portfolio unless the Client asks us not to in writing.'),
    t('shipping', 'Shipping, duties and risk', 'Unless an order says otherwise, goods are shipped on {{incoterm_text}} terms. Freight, insurance, import duties, taxes and customs fees are the Client\'s cost unless an order says they are included, and the Client is the importer of record unless we agree otherwise in writing. Risk of loss or damage passes at the point named in those terms, and we recommend that the Client insures the goods in transit. Dates for production and shipping are estimates: delays by factories, carriers, customs, weather or other causes outside our control are not a breach by us.'),
    t('confidential', 'Confidentiality', 'Each party keeps the other\'s non-public business information private, uses it only for this Project, and returns or deletes it on request when the Project ends. The Client\'s designs and plans are shared with factories only as far as needed to make samples and goods, and we ask factories to keep them private. Our supplier details and prices are our confidential information too. This does not cover information that is already public, that the party already knew, or that the law requires it to disclose.'),
    { id: 'circumvention', title: 'Factory introductions', kind: 'circumvention', body: 'The factories we use, and what we pay them, are our confidential information. For {{circumvention_months}} months after the date of this agreement (or after the last order under it, if that is later), the Client will not, directly or through anyone else, contact a factory we have introduced or named to it in connection with the Project, or order the products covered by this agreement, or a substantially similar product, from that factory, except through us. This does not apply to a factory the Client already worked with before we introduced it and told us about in writing before the introduction. If the Client breaks this section, we may recover our losses, including the margin we would have earned on those orders.' },
    t('warranty', 'Our promise, and its limits', 'We will do the work with the care and skill expected of a professional product development studio. If the Client reports a defect in what we delivered (tech packs, patterns, specifications) within {{warranty_days}} days of delivery, we fix it at no charge. After that, fixes are quoted as new work. We do not promise sales or other commercial results, that a product will pass any test, approval or certification, that it can be sold in any particular country, or that a factory will meet its dates. Factories are independent businesses: our part is to choose them carefully, brief them well, follow the order and inspect the goods, and who answers to the Client for the goods is set out under Production runs.'),
    t('liability', 'Limit of liability', 'Neither party is liable to the other for lost profits, lost sales, lost data or any indirect or consequential loss. Each party\'s total liability under this agreement is limited to the fees the Client has paid us under it for development work. This does not limit anything the law does not allow to be limited. The Client is responsible for the product it sells under its own name, including claims from its customers, recalls and action by regulators, except to the extent they are caused by our breach of this agreement, and should carry product liability insurance before it sells the product.'),
    t('termination', 'Ending the agreement', 'Either party can end this agreement by writing to the other if the other breaks it in a serious way and does not fix it within {{cure_days}} days of being told. The Client can also end it at any time by writing to us. In either case the Client pays for the work done up to the date of ending, for samples and materials already ordered, and for any production order already placed or in progress, and fees already paid for work done are not refunded. Sections on ownership, confidentiality, liability and payment of money owed continue after the agreement ends.'),
    t('general', 'General', 'This is the whole agreement between us about the Project and replaces anything said or written before it. It can only be changed in writing that both parties accept. Neither party can hand this agreement to someone else without the other\'s written consent, except to a successor of its whole business. If a part of it cannot be enforced, the rest still applies. It is governed by the laws of {{governing_law}}. Both parties agree that signing electronically has the same effect as signing on paper, that this agreement can be signed in separate copies, and that the signed electronic copy is the original.')
  ];
}

export const SECTION_KINDS = ['text', 'scope', 'timeline', 'fee', 'schedule', 'hosting', 'production', 'circumvention'];

// The facts a clause can use, from the contract itself.
export function mergeMap(c, settings = {}) {
  const terms = { ...TERMS, ...(c.terms || {}) }, p = c.provider || {}, cl = c.client || {};
  return {
    provider_name: p.name || settings.providerName || 'Future Basics', provider_address: p.address || settings.providerAddress || '', provider_signer: p.signerName || '', provider_title: p.signerTitle || '',
    client_company: cl.company || '', client_address: cl.address || '', client_name: cl.signerName || '', client_title: cl.signerTitle || '', client_email: cl.signerEmail || '',
    project_name: c.project?.name || c.title || '', effective_date: longDate(c.timeline?.effectiveOn) || '', start_date: longDate(c.timeline?.startOn) || '', completion_date: longDate(c.timeline?.completionOn) || '',
    total_fee: dollars(c.fee?.totalCents, c.fee?.currency), governing_law: terms.governingLaw || settings.governingLaw || '', warranty_days: String(terms.warrantyDays), cure_days: String(terms.cureDays),
    review_days: String(terms.reviewDays), pause_days: String(terms.pauseDays),
    sample_rounds: String(c.product?.sampleRounds ?? defaultProduct().sampleRounds), aql: c.product?.aql || defaultProduct().aql, incoterm_text: INCOTERMS[c.product?.incoterm] || INCOTERMS.FOB,
    production_deposit_pct: String(c.product?.production?.depositPct ?? defaultProduct().production.depositPct), circumvention_months: String(c.product?.circumventionMonths ?? defaultProduct().circumventionMonths), compliance_details: complianceDetails(c.product)
  };
}
export function fill(text, map) {
  const missing = new Set();
  const out = String(text ?? '').replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (m, k) => { if (!(k in map)) { missing.add(k); return m; } if (map[k] === '') { missing.add(k); return m; } return map[k]; });
  return { text: out, missing: [...missing] };
}

// The finished document: every clause with its words filled in and the structured parts drawn. This, and nothing else, is what is hashed, shown, signed and printed.
export function renderContract(c, settings = {}) {
  const map = mergeMap(c, settings), missing = new Set(), out = [];
  // priced per unit there is no fixed fee: the standard samples wording says "the price" instead
  const perUnit = c.fee?.charge === 'unit' && (c.fee.units || []).length > 0;
  // billed by rates there is no fixed fee either: the standard wording that names one says the development fee instead
  const rated = isRates(c.fee), words = t => rated ? String(t ?? '').replace('The fixed fee includes up to', 'Each product\'s development fee includes up to').replace(/not part of the fixed fee/g, 'not part of the development fee') : t;
  const say = s => { const r = fill(perUnit ? String(s ?? '').replace('The fixed fee includes up to', 'The price includes up to') : words(s), map); r.missing.forEach(k => missing.add(k)); return r.text; };
  for (const s of c.sections || []) {
    const body = say(s.body);
    if (s.kind === 'text') out.push({ id: s.id, title: s.title, kind: 'text', body });
    else if (s.kind === 'scope') out.push({ id: s.id, title: s.title, kind: 'scope', body, items: (c.scope || []).slice(), notIncluded: (c.notIncluded || []).slice() });
    else if (s.kind === 'timeline') out.push({ id: s.id, title: s.title, kind: 'timeline', body, rows: [['Agreement date', longDate(c.timeline?.effectiveOn)], ['Work begins', longDate(c.timeline?.startOn)], [dueWords(c.kind, c.plan).est, longDate(c.timeline?.completionOn)]].filter(r => r[1]) });
    else if (s.kind === 'fee') {
      // priced per unit: the lines, and the clause in per-unit words unless it was rewritten by hand
      const units = c.fee.charge === 'unit' && Array.isArray(c.fee.units) ? c.fee.units : [], std = defaultSections(c.kind).find(x => x.kind === 'fee');
      const rule = units.length && c.fee.delivery ? taxRule(c.fee.delivery, settings.taxRatePct) : null, on = units.some(u => u.taxable === false) ? `, on ${dollars(c.fee.taxableCents ?? taxableOf(units), c.fee.currency)} of products` : ', on products';
      const tax = units.length && (c.fee.taxCents > 0 || rule?.known) ? { subtotalText: dollars(c.fee.subtotalCents ?? unitsTotal(units), c.fee.currency), taxLabel: c.fee.taxCents > 0 ? (rule?.known && rule.ratePct > 0 ? rule.label + on : `Sales tax, ${pctWords(c.fee.taxRatePct)}${on}`) : rule.label, taxText: dollars(c.fee.taxCents || 0, c.fee.currency) } : {};
      if (isRates(c.fee)) { out.push({ id: s.id, title: s.title === std?.title ? 'Fees' : s.title, kind: 'fee', body, rates: c.fee.rates.map(r => ({ ...r })), currency: c.fee.currency }); continue; }
      out.push({ id: s.id, title: units.length && s.title === std?.title ? 'Price' : s.title, kind: 'fee', body: units.length && s.body === std?.body ? say(perUnitFee(c.fee, settings)) : body, totalCents: c.fee.totalCents, currency: c.fee.currency, totalText: dollars(c.fee.totalCents, c.fee.currency),
        ...(units.length ? { units: units.map(u => ({ item: u.item + (u.taxable === false && c.fee.taxCents > 0 ? ' (no tax)' : ''), qty: u.qty, unitText: dollars(u.unitCents, c.fee.currency), amountText: dollars(u.qty * u.unitCents, c.fee.currency) })) } : {}), ...tax });
    }
    else if (s.kind === 'schedule') out.push({ id: s.id, title: s.title, kind: 'schedule', body: [say(s.body), methodParagraph(c.plan, map.provider_name), c.plan.note].filter(Boolean).join('\n\n'), summary: planWords(c.plan, c.fee.currency, c.kind),
      rows: c.plan.installments.map(p => ({ label: p.label, amountCents: p.amountCents, amountText: dollars(p.amountCents, c.fee.currency), when: p.dueOn ? (w => w[0].toUpperCase() + w.slice(1))(datedWords(c.plan, p.dueOn)) : eventLabel(p.event, c.kind, c.plan) })), method: c.plan.method, autopay: !!c.plan.autopay });
    else if (s.kind === 'circumvention') { if (c.product?.circumventionMonths > 0) out.push({ id: s.id, title: s.title, kind: 'text', body }); }
    else if (s.kind === 'production') { const w = words(productionWords(c.product, map, c.fee?.charge === 'unit' && (c.fee.units || []).length > 0)); if (w) out.push({ id: s.id, title: s.title, kind: 'text', body: [say(s.body), w].filter(Boolean).join('\n\n') }); }
    else if (s.kind === 'hosting') { if (c.hosting?.included && c.hosting.monthlyCents > 0) out.push({ id: s.id, title: s.title, kind: 'text', body: [say(s.body) || `After launch, Future Basics hosts and maintains the finished work for ${dollars(c.hosting.monthlyCents, c.fee.currency)} a month, billed monthly, starting the month after delivery. It covers hosting, security updates, backups and monitoring. Either party can end hosting with 30 days' written notice, and on request we hand over the files so the Client can host elsewhere.`, c.hosting.note].filter(Boolean).join('\n\n') }); }
  }
  return { number: c.number || '', title: c.title, kind: c.kind, parties: { provider: { name: map.provider_name, address: map.provider_address, signerName: map.provider_signer, signerTitle: map.provider_title }, client: { company: map.client_company, address: map.client_address, signerName: map.client_name, signerTitle: map.client_title, signerEmail: map.client_email } }, fee: c.fee, sections: out, missing: [...missing] };
}

// ---- checking what staff type ------------------------------------------------------------------------------------------------------------------
export function cleanContent(input, { settings = {}, lenient = false } = {}) {
  const i = input || {}, errors = [];
  const kind = KINDS[i.kind] ? i.kind : 'other';
  const title = line(i.title, 160); if (!title) errors.push('Give the contract a title');
  const provider = { name: line(i.provider?.name || settings.providerName || 'Future Basics', 120), address: clip(i.provider?.address || settings.providerAddress, 300), signerName: line(i.provider?.signerName || settings.signerName, 120), signerTitle: line(i.provider?.signerTitle || settings.signerTitle, 120) };
  const cl = i.client || {};
  const client = { company: line(cl.company, 160), address: clip(cl.address, 300), signerName: line(cl.signerName, 120), signerTitle: line(cl.signerTitle, 120), signerEmail: line(cl.signerEmail, 200).toLowerCase() };
  if (!client.company) errors.push('Who is the contract with? Add the client\'s company');
  if (!client.signerName) errors.push('Add the name of the person who will sign for the client');
  if (!EMAIL.test(client.signerEmail)) errors.push('Add the signer\'s email address: that is where the signing link goes');
  // priced per unit (a product): the total is the lines' sum, whatever was sent as the total
  const units = isProduct(kind) && i.fee?.charge === 'unit' ? cleanUnits(i.fee?.units) : [];
  const rates = i.fee?.charge === 'rates' ? cleanRates(i.fee?.rates) : [];
  if (i.fee?.charge === 'rates' && !rates.length) errors.push('Add at least one rate: what it is for and its price');
  if (isProduct(kind) && i.fee?.charge === 'unit' && !units.length) errors.push('Add at least one item with its quantity and unit price');
  // the rate follows where the goods are delivered (taxRule); a contract saved before deliveries were recorded keeps the rate it was given
  const delivery = units.length && i.fee?.delivery ? cleanDelivery(i.fee.delivery) : null, rule = delivery ? taxRule(delivery, settings.taxRatePct) : null;
  const subtotal = units.length ? unitsTotal(units) : null, taxRatePct = units.length ? (rule?.known ? rule.ratePct : delivery ? 0 : cleanTaxRate(i.fee?.taxRatePct)) : 0, taxable = units.length ? taxableOf(units) : 0, taxCents = units.length ? taxOf(taxable, taxRatePct) : 0;
  const total = units.length ? subtotal + taxCents : Math.round(Number(i.fee?.totalCents));
  if (!Number.isFinite(total) || total <= 0) errors.push(units.length ? 'The unit prices add up to nothing: set a price for each item' : 'Set the fixed fee'); else if (total > 5_000_000_00) errors.push('That fee looks too large to be right');
  const currency = String(i.fee?.currency || 'USD').toUpperCase().slice(0, 3);
  const scope = (Array.isArray(i.scope) ? i.scope : String(i.scope || '').split('\n')).map(s => line(s, 400)).filter(Boolean).slice(0, 60);
  if (!scope.length) errors.push('List what is being delivered under Scope of work');
  const notIncluded = (Array.isArray(i.notIncluded) ? i.notIncluded : String(i.notIncluded || '').split('\n')).map(s => line(s, 400)).filter(Boolean).slice(0, 30);
  const tl = i.timeline || {};
  const timeline = { effectiveOn: isDate(tl.effectiveOn) ? tl.effectiveOn : todayISO(), startOn: isDate(tl.startOn) ? tl.startOn : '', completionOn: isDate(tl.completionOn) ? tl.completionOn : '' };
  if (timeline.startOn && timeline.completionOn && timeline.completionOn < timeline.startOn) errors.push('The estimated completion is before the start');
  const plan = i.plan ? { type: i.plan.type, ...(i.plan.unset === true ? { unset: true } : {}), ...(kind === 'product' && BALANCE_ON[i.plan.balanceOn] ? { balanceOn: i.plan.balanceOn } : {}), ...(GATEWAYS[i.plan.gateway] ? { gateway: i.plan.gateway } : {}), ...(netDaysOf(i.plan) ? { netDays: netDaysOf(i.plan) } : {}), method: i.plan.method, autopay: !!i.plan.autopay, note: clip(i.plan.note, 600), installments: (Array.isArray(i.plan.installments) ? i.plan.installments : []).map(p => ({ label: line(p.label, 80), amountCents: Math.round(Number(p.amountCents)), dueOn: isDate(p.dueOn) ? p.dueOn : null, event: p.event && EVENTS[p.event] ? p.event : null })) } : null;
  if (plan && Number.isFinite(total) && total > 0) { const bad = checkPlan(plan, total); if (bad) errors.push(bad); } else if (!plan) errors.push('Choose how the fee is paid');
  const hosting = { included: !isProduct(kind) && !!i.hosting?.included, monthlyCents: Math.max(0, Math.round(Number(i.hosting?.monthlyCents) || 0)), note: clip(i.hosting?.note, 600) };
  if (hosting.included && hosting.monthlyCents <= 0) errors.push('Hosting is included: set its monthly price, or turn it off');
  const t = i.terms || {}, terms = { governingLaw: line(t.governingLaw || settings.governingLaw, 120), warrantyDays: Math.min(365, Math.max(0, Math.round(Number(t.warrantyDays ?? TERMS.warrantyDays)))), cureDays: Math.min(90, Math.max(1, Math.round(Number(t.cureDays ?? TERMS.cureDays)))), reviewDays: Math.min(30, Math.max(1, Math.round(Number(t.reviewDays ?? TERMS.reviewDays)))), pauseDays: Math.min(90, Math.max(1, Math.round(Number(t.pauseDays ?? TERMS.pauseDays)))), expiresDays: Math.min(90, Math.max(1, Math.round(Number(t.expiresDays ?? TERMS.expiresDays)))) };
  const product = isProduct(kind) ? cleanProduct(i.product) : null;
  let sections = Array.isArray(i.sections) && i.sections.length ? i.sections : defaultSections(kind);
  if (sections.length > 30) errors.push('A contract can have up to 30 clauses');
  const seen = new Set();
  sections = sections.slice(0, 30).map((s, n) => {
    const kind2 = SECTION_KINDS.includes(s.kind) ? s.kind : 'text', id = String(s.id || `c${n + 1}`).toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 40) || `c${n + 1}`;
    if (seen.has(id)) errors.push(`Two clauses share the id “${id}”`); seen.add(id);
    return { id, title: line(s.title, 120), kind: kind2, body: clip(s.body, 8000) };
  });
  if (sections.some(s => !s.title)) errors.push('Every clause needs a title');
  for (const need of ['scope', 'fee', 'schedule']) if (!sections.some(s => s.kind === need)) errors.push(`The contract needs its ${need === 'schedule' ? 'payment schedule' : need === 'fee' ? 'fixed fee' : 'scope of work'} clause`);
  if (errors.length && !lenient) return { error: errors[0], errors };
  return { errors, value: { title, kind, provider, client, project: { name: line(i.project?.name || title, 160) }, scope, notIncluded, timeline, fee: { totalCents: Number.isFinite(total) && total > 0 ? total : 0, currency, ...(units.length ? { charge: 'unit', units, subtotalCents: subtotal, taxableCents: taxable, taxRatePct, taxCents, ...(delivery ? { delivery } : {}) } : rates.length ? { charge: 'rates', rates } : {}) }, plan: plan || { type: 'full', unset: true, method: 'invoice', autopay: false, note: '', installments: [{ label: 'Payment in full', amountCents: Math.max(100, Number.isFinite(total) ? total : 0), dueOn: null, event: 'signing' }] }, hosting, terms, sections, ...(product ? { product } : {}) } };
}

// What still has to be filled in before a contract can go out (empty merge fields, unset legal terms).
export function sendProblems(c, settings = {}) {
  const r = renderContract(c, settings), p = [];
  // a draft saved before its payment plan could be worked out holds a stand-in (payment in full): it is never sent as if it were chosen
  if (c.plan?.unset) p.push('Choose how the fee is paid: the payment plan was never set');
  if (!(c.provider?.signerName)) p.push('Add who signs for Future Basics (Contracts, Settings)');
  if (r.missing.includes('governing_law')) p.push('Say which state\'s law governs the contract (Contracts, Settings)');
  if (r.missing.includes('provider_address')) p.push('Add Future Basics\' address (Contracts, Settings)');
  if (r.missing.includes('client_address')) p.push('Add the client\'s address');
  if (c.fee?.charge === 'unit' && (c.fee.units || []).some(u => u.taxable !== false && u.qty * u.unitCents > 0) && !taxRule(c.fee.delivery, settings.taxRatePct).known) p.push('Say where the goods are delivered (the state, or outside the US): the sales tax depends on it');
  for (const k of r.missing) if (!['governing_law', 'provider_address', 'client_address'].includes(k)) p.push(`The wording uses {{${k}}}, which has no value`);
  return p;
}

// ---- trust: a hash of what was signed, a link nobody can guess ----------------------------------------------------------------------------
const stable = v => Array.isArray(v) ? `[${v.map(stable).join(',')}]` : v && typeof v === 'object' ? `{${Object.keys(v).sort().map(k => `${JSON.stringify(k)}:${stable(v[k])}`).join(',')}}` : JSON.stringify(v ?? null);
export const docHash = rendered => createHash('sha256').update(stable({ ...rendered, missing: undefined })).digest('hex');
// The signing link carries the contract's id and a signature made with the server's secret (and the link's version, so a link can be replaced): nothing is
// stored, a link can be sent again unchanged, and nobody can make one for another contract.
const mac = (secret, id, v) => createHmac('sha256', String(secret)).update(`contract-link:${id}:${v}`).digest('base64url');
export const signToken = (secret, id, version = 1) => `${id}.${version}.${mac(secret, id, version)}`;
export function readToken(secret, token) {
  const m = String(token || '').match(/^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.(\d{1,6})\.([A-Za-z0-9_-]{43})$/i); if (!m) return null;
  const want = Buffer.from(mac(secret, m[1].toLowerCase(), m[2])), got = Buffer.from(m[3]);
  return want.length === got.length && timingSafeEqual(want, got) ? { id: m[1].toLowerCase(), version: Number(m[2]) } : null;
}
export const nextNumber = (existing, year = new Date().getUTCFullYear()) => {
  const used = existing.map(n => String(n).match(new RegExp(`^FB-C-${year}-(\\d+)$`))).filter(Boolean).map(m => Number(m[1]));
  return `FB-C-${year}-${String((used.length ? Math.max(...used) : 0) + 1).padStart(3, '0')}`;
};

// What the client may type to sign. The typed name is the signature; the checkboxes are the consent that makes it one.
export function checkSignature(body, c) {
  const name = line(body?.name, 120), title = line(body?.title, 120);
  if (name.length < 2 || !/\p{L}/u.test(name)) return { error: 'Type your full name to sign' };
  if (body?.agree !== true) return { error: 'Tick the box to say you have read and agree to this contract' };
  if (body?.esign !== true) return { error: 'Tick the box to agree to sign electronically' };
  const out = { name, title };
  if (c.plan.autopay) { if (body?.autopay !== true) return { error: 'Tick the box to authorize the automatic payments, or ask us to remove them' }; out.autopay = true; }
  if (c.plan.method === 'either') { if (!['ach', 'card'].includes(body?.method)) return { error: 'Choose ACH or card for the payments' }; out.method = body.method; }
  else if (['ach', 'card'].includes(c.plan.method)) out.method = c.plan.method;
  return { value: out };
}
