// What a room has actually sold, for line planning. Pure functions: no web server, no database, no AI.
//
// Sales come in two ways: a file a client exports (Shopify's orders export or one of its sales reports, a point-of-sale item report, or any
// spreadsheet with a product and a quantity) and a read of the orders in a Shopify store the room has connected. Either way they are kept as
// small totals: units and revenue for one product, in one channel, in one month. No order, customer, email or address is kept.
//
//   parseSalesCsv(text, { channel })   a file → those totals, with what was read from which column and what was left out
//   shopifyOrdersToRows(orders)        Shopify orders (SHOPIFY_SALES_QUERY) → the same totals
//   salesRead(rows)                    the totals → what sold: by channel, by category, by month, the best sellers and the slow ones
//   salesDigest(read)                  that, cut down for the assistant that drafts a line plan
import { CATEGORIES, categoryLabel } from './lab.js';

export const CHANNELS = [
  { id: 'd2c', label: 'Online store', hint: 'Your own website (direct to consumer)' },
  { id: 'retail', label: 'Own retail', hint: 'Your shops, sold at the till' },
  { id: 'popup', label: 'Pop-ups', hint: 'Temporary shops and markets' },
  { id: 'event', label: 'Events', hint: 'Shows, festivals, drops in person' },
  { id: 'wholesale', label: 'Wholesale', hint: 'Sold to stockists, and invoiced orders' },
  { id: 'social', label: 'Social and marketplaces', hint: 'TikTok Shop, Instagram, Amazon, the Shop app' },
  { id: 'other', label: 'Other', hint: 'Anything else' }
];
export const CHANNEL_IDS = CHANNELS.map(c => c.id);
export const channelLabel = id => CHANNELS.find(c => c.id === id)?.label || 'Other';
export const MAX_ROWS = 20000; // totals kept from one file or one read

const clip = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const key = h => String(h ?? '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '');

// ---- which channel, which category -------------------------------------------------------------------------------------------------------------
// → a channel id from whatever a file or a store calls it, or null when it says nothing we know
export function channelOf(v) {
  const s = String(v ?? '').toLowerCase();
  if (!s.trim()) return null;
  if (/pop.?up|market stall|flea|night market/.test(s)) return 'popup';
  if (/event|festival|fair\b|show\b|convention|conference|concert|tour\b|booth|trunk/.test(s)) return 'event';
  if (/wholesale|b2b|stockist|draft.?order|invoice|trade/.test(s)) return 'wholesale';
  if (/tiktok|instagram|facebook|meta\b|amazon|etsy|ebay|depop|marketplace|shop app|^shop$|google|pinterest|youtube/.test(s)) return 'social';
  if (/point of sale|\bpos\b|retail|store\b|shop\b|flagship|boutique|till|in.?person/.test(s) && !/online/.test(s)) return 'retail';
  if (/online|web|e-?com|d2c|dtc|direct|site|checkout|iphone|android|mobile/.test(s)) return 'd2c';
  return null;
}
// → one of the Lab's categories from a product's name and whatever type the file gives it
const CATEGORY_WORDS = [
  ['footwear', /sneaker|shoe|boot|loafer|sandal|slide\b|trainer|runner\b|clog|mule\b|slipper/],
  ['headwear', /\bcap\b|\bhat\b|beanie|bucket|visor|snapback|trucker|balaclava/],
  ['bags', /\bbag\b|tote|backpack|duffel|duffle|pouch|crossbody|sling|rucksack|briefcase|weekender/],
  ['plush', /plush|stuffed|soft toy|teddy/],
  ['electronics', /charger|speaker|headphone|earbud|cable\b|power bank|lamp|\blight\b/],
  ['toys', /\btoy\b|figure\b|collectible|puzzle|skate ?board|fingerboard|\bdeck\b|yo-?yo|card game/],
  ['home', /\bmug\b|candle|blanket|towel|pillow|cushion|poster|\brug\b|glass\b|tumbler|bottle|incense|notebook|\bpen\b|pencil|sticker|lip balm|desk pad/],
  ['accessories', /sock|belt\b|scarf|glove|wallet|sunglass|eyewear|jewel|necklace|bracelet|\bring\b|keychain|key ring|lanyard|\bpin\b|patch\b|bandana|tie\b/],
  ['tailoring', /blazer|\bsuit\b|tailored|waistcoat|sport ?coat|dress pant/],
  ['knitwear', /cardigan|sweater|jumper|knit polo|merino|cashmere|\bknit\b|pullover knit/],
  ['outerwear', /jacket|coat\b|parka|puffer|\bvest\b|gilet|bomber|anorak|windbreaker|shacket|overshirt|trench/],
  ['dresses', /dress\b|jumpsuit|romper|\bset\b|co-?ord/],
  ['bottoms', /pant|trouser|jean|denim|short\b|shorts|skirt|legging|jogger|chino|cargo/],
  ['tops', /\btee\b|t-?shirt|shirt|polo|hoodie|hoody|sweatshirt|crew ?neck|\btank\b|\btop\b|jersey|henley|long ?sleeve|quarter.?zip/]
];
export function categoryOf(name, type = '') {
  for (const text of [String(name ?? '').toLowerCase(), String(type ?? '').toLowerCase()]) { if (!text.trim()) continue; for (const [id, re] of CATEGORY_WORDS) if (re.test(text)) return id; }
  const t = key(type); return CATEGORIES.find(c => key(c.label) === t || c.id === t)?.id || 'other';
}

// ---- a file ------------------------------------------------------------------------------------------------------------------------------------
function csvCells(text) {
  const rows = []; let row = [], cell = '', q = false; const s = String(text ?? '').replace(/^\uFEFF/, '');
  const sep = (s.split(/\r?\n/, 1)[0].match(/;/g) || []).length > (s.split(/\r?\n/, 1)[0].match(/,/g) || []).length ? ';' : s.split(/\r?\n/, 1)[0].includes('\t') && !s.split(/\r?\n/, 1)[0].includes(',') ? '\t' : ',';
  for (let n = 0; n < s.length; n++) {
    const c = s[n];
    if (q) { if (c === '"') { if (s[n + 1] === '"') { cell += '"'; n++; } else q = false; } else cell += c; }
    else if (c === '"') q = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && s[n + 1] === '\n') n++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(x => String(x).trim()));
}
// the columns a sales file may use for each thing, best first
const COLUMNS = {
  product: ['lineitemname', 'producttitle', 'productname', 'product', 'itemname', 'item', 'stylename', 'style', 'title', 'description', 'producttitleattimeofsale', 'variantsku', 'sku'],
  units: ['lineitemquantity', 'netitemssold', 'netquantity', 'quantitysold', 'unitssold', 'itemssold', 'quantity', 'qty', 'units', 'sold', 'count'],
  revenue: ['netsales', 'totalsales', 'grosssales', 'revenue', 'sales', 'lineitemtotal', 'extendedprice', 'amount', 'total'],
  price: ['lineitemprice', 'unitprice', 'averageprice', 'avgprice', 'price'],
  date: ['createdat', 'paidat', 'processedat', 'orderdate', 'saledate', 'date', 'day', 'month', 'period', 'week'],
  channel: ['saleschannel', 'saleschannelname', 'channel', 'source', 'poslocationname', 'poslocation', 'location', 'storename', 'store', 'outlet'],
  category: ['producttype', 'category', 'department', 'type', 'collection']
};
const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
// → 'YYYY-MM', or null
export function periodOf(v) {
  const s = String(v ?? '').trim(); if (!s) return null; let m;
  const ok = (y, mo) => (y >= 2000 && y <= 2100 && mo >= 1 && mo <= 12 ? `${y}-${String(mo).padStart(2, '0')}` : null);
  if ((m = /^(\d{4})[-/.](\d{1,2})/.exec(s))) return ok(+m[1], +m[2]);
  if ((m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/.exec(s))) return ok(+m[3], +m[1] > 12 ? +m[2] : +m[1]); // month first, as US exports write it, unless that cannot be
  if ((m = /^(\d{1,2})[-/.](\d{4})$/.exec(s))) return ok(+m[2], +m[1]);
  if ((m = /([a-z]{3})[a-z]*\.?,?\s+(?:\d{1,2},?\s+)?(\d{4})/i.exec(s)) && MONTHS[m[1].toLowerCase()]) return ok(+m[2], MONTHS[m[1].toLowerCase()]);
  if ((m = /(\d{1,2})\s+([a-z]{3})[a-z]*\.?,?\s+(\d{4})/i.exec(s)) && MONTHS[m[2].toLowerCase()]) return ok(+m[3], MONTHS[m[2].toLowerCase()]);
  return null;
}
export function moneyCents(v) {
  let s = String(v ?? '').trim(); if (!s) return null; const neg = /^\(.*\)$/.test(s) || /^-/.test(s);
  s = s.replace(/[^0-9.,]/g, ''); if (!s) return null;
  if (/,\d{1,2}$/.test(s) && !/\.\d/.test(s)) s = s.replace(/\./g, '').replace(',', '.'); else s = s.replace(/,/g, ''); // 1.234,50 and 1,234.50
  const n = Number(s); return Number.isFinite(n) ? Math.round(n * 100) * (neg ? -1 : 1) : null;
}
// "Boxy Tee - Black / M" is the Boxy Tee: a store's order export names each line by product and variant, and a plan is about the product
const SIZE = /^(xxs|xs|s|m|l|xl|xxl|xxxl|2xl|3xl|os|one size|default title|\d{1,2}(\.5)?)$/i;
export function productOf(name, { variantNamed = false } = {}) {
  const n = clip(name, 140), at = n.lastIndexOf(' - '); if (at < 1) return n;
  const tail = n.slice(at + 3).trim();
  return tail.includes('/') || SIZE.test(tail) || (variantNamed && tail.split(' ').length <= 2) ? n.slice(0, at).trim() : n;
}
const intOf = v => { const s = String(v ?? '').replace(/[^0-9.\-]/g, ''); const n = Number(s); return s && Number.isFinite(n) ? Math.round(n) : null; };

// add up many small sales into one total a product, a channel and a month
function totals() {
  const m = new Map();
  return { add(product, category, channel, period, units, revenueCents) { const k = `${product.toLowerCase()}|${channel}|${period || ''}`, e = m.get(k); if (e) { e.units += units; e.revenueCents += revenueCents; } else m.set(k, { product, category, channel, period: period || null, units, revenueCents }); },
    rows() { return [...m.values()].filter(r => r.units > 0 || r.revenueCents > 0); } };
}
const span = rows => { const p = rows.map(r => r.period).filter(Boolean).sort(); return { from: p[0] || null, to: p[p.length - 1] || null }; };

// A sales file → totals. channel: what the whole file is, used wherever a row does not say (a pop-up's till report has no channel column).
export function parseSalesCsv(text, { channel = '' } = {}) {
  const cells = csvCells(text); if (cells.length < 2) return { ok: false, error: 'That file has no rows. Export it as CSV with a header row and try again.' };
  const head = cells[0].map(key), find = list => { for (const k of list) { const i = head.indexOf(k); if (i >= 0) return i; } return -1; };
  const col = Object.fromEntries(Object.entries(COLUMNS).map(([k, list]) => [k, find(list)]));
  if (col.product < 0) return { ok: false, error: `No product column was found. The file needs a column named Product, Item, Title or Style (it has: ${cells[0].slice(0, 12).map(h => clip(h, 30)).join(', ')}).` };
  if (col.units < 0 && col.revenue < 0) return { ok: false, error: 'No quantity or sales column was found. The file needs a column named Quantity, Units, Net quantity, Net sales or Revenue.' };
  const fallback = CHANNEL_IDS.includes(channel) ? channel : 'other', t = totals(); let read = 0, skipped = 0;
  // a row may say where it sold in more than one column (Source: pos, Location: Union Square pop-up): a pop-up or an event named anywhere wins
  const places = COLUMNS.channel.map(k => head.indexOf(k)).filter(i => i >= 0), variantNamed = head[col.product] === 'lineitemname';
  const placeOf = r => { const said = places.map(i => channelOf(r[i])).filter(Boolean); return said.find(c => c === 'popup' || c === 'event') || said[0] || null; };
  for (const r of cells.slice(1)) {
    const product = productOf(r[col.product], { variantNamed }); if (!product || /^(total|totals|summary|grand total)$/i.test(product) || /^gift ?card/i.test(product)) { skipped++; continue; }
    let units = col.units >= 0 ? intOf(r[col.units]) : null; const rev = col.revenue >= 0 ? moneyCents(r[col.revenue]) : null, price = col.price >= 0 ? moneyCents(r[col.price]) : null;
    if (units == null && rev == null) { skipped++; continue; }
    if (units == null) units = price ? Math.max(1, Math.round(rev / price)) : 0;
    const revenueCents = rev != null ? rev : price != null ? price * units : 0;
    if (units < 0 || revenueCents < 0) { skipped++; continue; } // a return row: the sale it reverses is in another export's net figures, not here
    t.add(product, categoryOf(product, col.category >= 0 ? r[col.category] : ''), placeOf(r) || fallback, col.date >= 0 ? periodOf(r[col.date]) : null, units, revenueCents); read++;
  }
  const rows = t.rows(); if (!rows.length) return { ok: false, error: 'No sales were found in that file: every row was empty, a total or a return.' };
  if (rows.length > MAX_ROWS) return { ok: false, error: `That file has more than ${MAX_ROWS.toLocaleString('en-US')} product-months. Export a shorter period, or a report by product instead of by order.` };
  const named = k => (col[k] >= 0 ? clip(cells[0][col[k]], 40) : null);
  return { ok: true, rows, read, skipped, ...span(rows), columns: { product: named('product'), units: named('units'), revenue: named('revenue') || (col.price >= 0 ? `${named('price')} × quantity` : null), date: named('date'), channel: named('channel'), category: named('category') }, channelFrom: col.channel >= 0 ? 'the file' : fallback };
}

// ---- a Shopify store ---------------------------------------------------------------------------------------------------------------------------
// Orders, a page at a time, with only what a total needs: no customer, no address. Sized to stay inside one query's cost.
export const SHOPIFY_SALES_QUERY = `query LabSales($first: Int!, $after: String, $q: String!) { orders(first: $first, after: $after, query: $q, sortKey: CREATED_AT) { pageInfo { hasNextPage endCursor }
  nodes { createdAt cancelledAt test sourceName tags retailLocation { name } lineItems(first: 20) { nodes { title quantity currentQuantity isGiftCard discountedTotalSet { shopMoney { amount } } product { productType } } } } } }`;
export function shopifyChannel(o) {
  const src = String(o?.sourceName || '').toLowerCase(), tags = (o?.tags || []).join(' '), loc = o?.retailLocation?.name || '';
  const tagged = channelOf(tags); if (tagged === 'wholesale' || tagged === 'popup' || tagged === 'event') return tagged;
  if (src === 'pos' || loc) { const place = channelOf(loc); return place === 'popup' || place === 'event' ? place : 'retail'; }
  if (src === 'shopify_draft_order') return 'wholesale';
  if (src === 'web' || src === 'iphone' || src === 'android' || src === 'mobile_app' || src === 'checkout') return 'd2c';
  return channelOf(src) || (/^\d+$/.test(src) || !src ? 'other' : 'social'); // an app's own channel: a marketplace or a social shop
}
export function shopifyOrdersToRows(orders) {
  const t = totals(); let read = 0, skipped = 0;
  for (const o of orders || []) {
    if (!o || o.test || o.cancelledAt) { skipped++; continue; }
    const channel = shopifyChannel(o), period = periodOf(o.createdAt);
    for (const li of o.lineItems?.nodes || []) {
      const product = productOf(li?.title), units = Number(li?.currentQuantity ?? li?.quantity) || 0, q = Number(li?.quantity) || units;
      if (!product || li?.isGiftCard || units <= 0) continue;
      const total = Math.round(Number(li?.discountedTotalSet?.shopMoney?.amount || 0) * 100);
      t.add(product, categoryOf(product, li?.product?.productType), channel, period, units, q > 0 ? Math.round(total * units / q) : total);
    }
    read++;
  }
  const rows = t.rows(); return { rows: rows.slice(0, MAX_ROWS), read, skipped, ...span(rows) };
}

// ---- what sold -----------------------------------------------------------------------------------------------------------------------------------
const share = (n, of) => (of > 0 ? Math.round((n / of) * 1000) / 10 : 0);
export function salesRead(rows) {
  const live = (rows || []).filter(r => r && (r.units > 0 || r.revenueCents > 0));
  const units = live.reduce((n, r) => n + r.units, 0), revenueCents = live.reduce((n, r) => n + Number(r.revenueCents), 0);
  const by = (keyOf) => { const m = new Map(); for (const r of live) { const k = keyOf(r), e = m.get(k) || { units: 0, revenueCents: 0, rows: [] }; e.units += r.units; e.revenueCents += Number(r.revenueCents); e.rows.push(r); m.set(k, e); } return m; };
  const channels = [...by(r => r.channel)].map(([id, e]) => ({ id, label: channelLabel(id), units: e.units, revenueCents: e.revenueCents, share: share(e.revenueCents || e.units, revenueCents || units) })).sort((a, b) => b.revenueCents - a.revenueCents || b.units - a.units);
  const categories = [...by(r => r.category)].map(([id, e]) => ({ id, label: categoryLabel(id), units: e.units, revenueCents: e.revenueCents, share: share(e.revenueCents || e.units, revenueCents || units), avgPriceCents: e.units ? Math.round(e.revenueCents / e.units) : null })).sort((a, b) => b.revenueCents - a.revenueCents || b.units - a.units);
  const months = [...by(r => r.period || '')].filter(([p]) => p).map(([period, e]) => ({ period, units: e.units, revenueCents: e.revenueCents })).sort((a, b) => a.period.localeCompare(b.period));
  const products = [...by(r => r.product.toLowerCase())].map(([, e]) => { const ch = new Map(); for (const r of e.rows) ch.set(r.channel, (ch.get(r.channel) || 0) + r.units);
    return { product: e.rows[0].product, category: e.rows[0].category, units: e.units, revenueCents: e.revenueCents, avgPriceCents: e.units ? Math.round(e.revenueCents / e.units) : null, share: share(e.revenueCents || e.units, revenueCents || units), channels: [...ch].sort((a, b) => b[1] - a[1]).map(([id]) => id) }; })
    .sort((a, b) => b.revenueCents - a.revenueCents || b.units - a.units);
  // the months that sell most: by the calendar month across years, so two Decembers count as December
  const cal = new Map(); for (const m of months) { const k = Number(m.period.slice(5)); cal.set(k, (cal.get(k) || 0) + (m.revenueCents || m.units)); }
  const names = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const peak = months.length >= 4 ? [...cal].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([k]) => names[k - 1]) : [];
  return { units, revenueCents, products: products.length, from: months[0]?.period || null, to: months[months.length - 1]?.period || null, channels, categories, months,
    top: products.slice(0, 12), slow: products.length >= 12 ? products.slice(-5).reverse() : [], peak };
}
// what the assistant is told, in dollars and plain words, small enough to sit in a prompt
export function salesDigest(read) {
  if (!read || !read.units) return null; const usd = c => (c == null ? null : Math.round(c) / 100);
  return { period: read.from ? `${read.from} to ${read.to}` : 'undated', unitsSold: read.units, revenue: usd(read.revenueCents),
    channels: read.channels.map(c => ({ channel: c.label, sharePct: c.share, units: c.units })),
    categories: read.categories.slice(0, 10).map(c => ({ id: c.id, sharePct: c.share, units: c.units, averagePrice: usd(c.avgPriceCents) })),
    bestSellers: read.top.slice(0, 10).map(p => ({ name: p.product, category: p.category, units: p.units, averagePrice: usd(p.avgPriceCents), sharePct: p.share, soldIn: p.channels.map(channelLabel) })),
    slowest: read.slow.map(p => ({ name: p.product, category: p.category, units: p.units })), strongestMonths: read.peak };
}
