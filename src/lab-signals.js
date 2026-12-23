// What a line plan should know beyond what sold. Pure functions: no web server, no database, no AI.
//
// Two things a room tells the planner itself:
//   the calendar   when and where it sells in person or launches: pop-ups, events and shows, drops, wholesale dates
//   demand         what customers asked for and could not get: waitlists, pre-orders, back-in-stock requests, searches that found nothing
//
//   cleanEvent(body)                 a calendar entry as we keep it, or { error }
//   calendarRead(events, { today })  what is coming (soonest first), what has been, and the twelve months ahead
//   calendarDigest(read)             that, cut down for the assistant that drafts a line plan
//   parseDemandCsv(text, { kind, name })   a file of sign-ups, requests or searches → counts by product or by search (no email is read)
//   demandRead(rows)                 the counts → what is most wanted, and what people searched for and did not find
//   demandDigest(read)               that, for the assistant
import { categoryLabel } from './lab.js';
import { csvCells, categoryOf, productOf } from './lab-sales.js';

const clip = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const key = h => String(h ?? '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '');

// ---- the calendar --------------------------------------------------------------------------------------------------------------------------------
export const EVENT_KINDS = [
  { id: 'popup', label: 'Pop-up', hint: 'A temporary shop or market stall' },
  { id: 'event', label: 'Event or show', hint: 'A festival, a trade show, a convention, a tour date' },
  { id: 'drop', label: 'Drop or launch', hint: 'A release date for a product or a collection' },
  { id: 'retail', label: 'Retail', hint: 'A shop opening, a window, an in-store moment' },
  { id: 'wholesale', label: 'Wholesale date', hint: 'A buying appointment, a showroom week, an order deadline' },
  { id: 'other', label: 'Other', hint: 'Anything else the plan should be ready for' }
];
export const EVENT_KIND_IDS = EVENT_KINDS.map(k => k.id);
export const eventKindLabel = id => EVENT_KINDS.find(k => k.id === id)?.label || 'Other';
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
// → 'YYYY-MM-DD' when it is a real day, else null
export function dayOf(v) {
  const s = String(v ?? '').trim().slice(0, 10), m = DAY.exec(s); if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])); return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3] && +m[1] >= 2000 && +m[1] <= 2100 ? s : null;
}
const daysBetween = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);
export function cleanEvent(body) {
  const b = body || {}, name = clip(b.name, 100), startsOn = dayOf(b.startsOn), endsOn = b.endsOn ? dayOf(b.endsOn) : startsOn;
  if (!name) return { error: 'Give it a name: where or what it is.' };
  if (!startsOn) return { error: 'Give it a start date.' };
  if (!endsOn) return { error: 'That end date is not a date.' };
  if (endsOn < startsOn) return { error: 'It cannot end before it starts.' };
  if (daysBetween(startsOn, endsOn) > 366) return { error: 'That runs longer than a year. Put it in as shorter dates.' };
  const expected = b.expected === '' || b.expected == null ? null : Math.round(Number(b.expected));
  if (expected != null && !(expected >= 0 && expected <= 10_000_000)) return { error: 'Expected visitors is a number, or leave it empty.' };
  return { name, kind: EVENT_KIND_IDS.includes(b.kind) ? b.kind : 'other', city: clip(b.city, 80), startsOn, endsOn, expected, note: clip(b.note, 300) };
}
const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// events: [{ id, name, kind, city, startsOn, endsOn, expected, note }]. today: 'YYYY-MM-DD'.
// → { upcoming (soonest first, with daysAway and days), past (latest first), months: the twelve from this month, each with the events that touch it }
export function calendarRead(events, { today } = {}) {
  const now = dayOf(today) || new Date().toISOString().slice(0, 10);
  const all = (events || []).filter(e => e && dayOf(e.startsOn)).map(e => { const endsOn = dayOf(e.endsOn) || e.startsOn; return { ...e, endsOn, kindLabel: eventKindLabel(e.kind), days: daysBetween(e.startsOn, endsOn) + 1, daysAway: Math.max(0, daysBetween(now, e.startsOn)), on: e.startsOn <= now && endsOn >= now }; });
  const upcoming = all.filter(e => e.endsOn >= now).sort((a, b) => a.startsOn.localeCompare(b.startsOn)), past = all.filter(e => e.endsOn < now).sort((a, b) => b.startsOn.localeCompare(a.startsOn));
  const y0 = +now.slice(0, 4), m0 = +now.slice(5, 7) - 1, months = [];
  for (let i = 0; i < 12; i++) { const y = y0 + Math.floor((m0 + i) / 12), m = (m0 + i) % 12, period = `${y}-${String(m + 1).padStart(2, '0')}`;
    months.push({ period, label: MONTH[m], year: y, events: upcoming.filter(e => e.startsOn.slice(0, 7) <= period && e.endsOn.slice(0, 7) >= period).map(e => e.id) }); }
  return { today: now, upcoming, past: past.slice(0, 12), months, cities: [...new Set(upcoming.map(e => e.city).filter(Boolean))], expected: upcoming.reduce((n, e) => n + (e.expected || 0), 0) };
}
export function calendarDigest(read) {
  if (!read?.upcoming?.length) return null;
  return read.upcoming.slice(0, 12).map(e => ({ name: e.name, what: e.kindLabel, ...(e.city ? { city: e.city } : {}), from: e.startsOn, to: e.endsOn, ...(e.expected ? { expectedVisitors: e.expected } : {}), ...(e.note ? { note: e.note } : {}) }));
}

// ---- demand --------------------------------------------------------------------------------------------------------------------------------------
export const DEMAND_KINDS = [
  { id: 'waitlist', label: 'Waitlist', hint: 'People who signed up to hear when it is available' },
  { id: 'preorder', label: 'Pre-orders', hint: 'Ordered before it was made' },
  { id: 'restock', label: 'Back-in-stock requests', hint: 'Asked to be told when a sold-out product returns' },
  { id: 'request', label: 'Asked for', hint: 'Requests by message, in store, or from a stockist' },
  { id: 'search', label: 'Searches with no result', hint: 'What people typed into the store search and did not find' }
];
export const DEMAND_KIND_IDS = DEMAND_KINDS.map(k => k.id);
export const demandKindLabel = id => DEMAND_KINDS.find(k => k.id === id)?.label || 'Asked for';
export const MAX_DEMAND_ROWS = 2000;
const D_COLUMNS = {
  search: ['searchquery', 'searchterm', 'searchterms', 'query', 'term', 'keyword', 'search'],
  product: ['productname', 'producttitle', 'product', 'itemname', 'item', 'lineitemname', 'title', 'variantname', 'style', 'name'],
  count: ['searcheswithnoresults', 'noresults', 'noresultsearches', 'requests', 'signups', 'subscribers', 'waitlist', 'waitlistcount', 'preorders', 'count', 'searches', 'totalsearches', 'sessions', 'quantity', 'qty', 'units', 'orders', 'total']
};
const intOf = v => { const s = String(v ?? '').replace(/[^0-9.\-]/g, ''); const n = Number(s); return s && Number.isFinite(n) ? Math.round(n) : null; };
// A file of sign-ups, requests or searches → counts. A file with a count column is read as it is; a file with one row a person (a waitlist export)
// counts its rows a product. Whatever else is in it (emails, names, phone numbers) is never read.
export function parseDemandCsv(text, { kind = '', name = '' } = {}) {
  const cells = csvCells(text); if (cells.length < 2) return { ok: false, error: 'That file has no rows. Export it as CSV with a header row and try again.' };
  const head = cells[0].map(key), find = list => { for (const k of list) { const i = head.indexOf(k); if (i >= 0) return i; } return -1; };
  const sCol = find(D_COLUMNS.search), pCol = find(D_COLUMNS.product), cCol = find(D_COLUMNS.count), searching = sCol >= 0 && (pCol < 0 || kind === 'search'), col = searching ? sCol : pCol;
  if (col < 0) return { ok: false, error: `No product or search column was found. The file needs a column named Product, Item, Title or Search query (it has: ${cells[0].slice(0, 12).map(h => clip(h, 30)).join(', ')}).` };
  const said = `${name} ${cells[0].join(' ')}`.toLowerCase();
  const is = searching ? 'search' : DEMAND_KIND_IDS.includes(kind) && kind !== 'search' ? kind : /pre.?order/.test(said) ? 'preorder' : /back.?in.?stock|restock|notify/.test(said) ? 'restock' : 'waitlist';
  const m = new Map(); let read = 0, skipped = 0;
  for (const r of cells.slice(1)) {
    const raw = clip(r[col], 140), label = searching ? raw.toLowerCase() : productOf(raw, { variantNamed: head[col] === 'lineitemname' });
    if (!label || /^(total|totals|summary|grand total)$/i.test(label) || /@/.test(label)) { skipped++; continue; }
    const n = cCol >= 0 ? intOf(r[cCol]) : 1; if (!(n > 0)) { skipped++; continue; }
    const k = label.toLowerCase(), e = m.get(k); if (e) e.count += n; else m.set(k, { label, count: n, category: searching ? categoryOf(label) : categoryOf(label) }); read++;
  }
  const rows = [...m.values()].sort((a, b) => b.count - a.count); if (!rows.length) return { ok: false, error: 'Nothing to count was found in that file: every row was empty or a total.' };
  return { ok: true, kind: is, rows: rows.slice(0, MAX_DEMAND_ROWS), read, skipped, cut: Math.max(0, rows.length - MAX_DEMAND_ROWS), columns: { label: clip(cells[0][col], 40), count: cCol >= 0 ? clip(cells[0][cCol], 40) : 'one a row' } };
}
// rows: [{ kind, label, category, count }] → what is most wanted (everything but searches, added up a product), and the searches that found nothing
export function demandRead(rows) {
  const live = (rows || []).filter(r => r && r.label && r.count > 0), by = new Map(), searches = new Map();
  for (const r of live) {
    if (r.kind === 'search') { const k = r.label.toLowerCase(), e = searches.get(k); if (e) e.count += r.count; else searches.set(k, { label: r.label, category: r.category || categoryOf(r.label), count: r.count }); continue; }
    const k = r.label.toLowerCase(), e = by.get(k) || { label: r.label, category: r.category || categoryOf(r.label), count: 0, kinds: new Map() }; e.count += r.count; e.kinds.set(r.kind, (e.kinds.get(r.kind) || 0) + r.count); by.set(k, e);
  }
  const wanted = [...by.values()].sort((a, b) => b.count - a.count).map(e => ({ label: e.label, category: e.category, categoryLabel: categoryLabel(e.category), count: e.count, kinds: [...e.kinds].sort((a, b) => b[1] - a[1]).map(([id]) => id) }));
  const found = [...searches.values()].sort((a, b) => b.count - a.count), kinds = new Map(); for (const r of live) kinds.set(r.kind, (kinds.get(r.kind) || 0) + r.count);
  const cats = new Map(); for (const e of [...wanted, ...found]) if (e.category && e.category !== 'other') cats.set(e.category, (cats.get(e.category) || 0) + e.count);
  return { total: live.reduce((n, r) => n + r.count, 0), wanted: wanted.slice(0, 10), wantedTotal: wanted.reduce((n, e) => n + e.count, 0), searches: found.slice(0, 10), searchTotal: found.reduce((n, e) => n + e.count, 0),
    kinds: DEMAND_KINDS.filter(k => kinds.has(k.id)).map(k => ({ id: k.id, label: k.label, count: kinds.get(k.id) })), categories: [...cats].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([id, count]) => ({ id, label: categoryLabel(id), count })) };
}
export function demandDigest(read) {
  if (!read?.total) return null;
  return { ...(read.wanted.length ? { mostWanted: read.wanted.slice(0, 8).map(e => ({ name: e.label, category: e.category, people: e.count, how: e.kinds.map(demandKindLabel) })) } : {}),
    ...(read.searches.length ? { searchedAndNotFound: read.searches.slice(0, 8).map(e => ({ search: e.label, times: e.count })) } : {}) };
}
