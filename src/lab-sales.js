// What a room has actually sold, for line planning. Pure functions: no web server, no database, no AI.
//
// Sales come in two ways: a file a client exports (Shopify's orders export or one of its sales reports, a point-of-sale item report, or any
// spreadsheet with a product and a quantity) and a read of the orders in a Shopify store the room has connected. Either way they are kept as
// small totals: units and revenue for one product, in one channel, in one month. No order, customer, email or address is kept.
//
//   parseSalesCsv(text, { channel })   a file → those totals, with what was read from which column and what was left out
//   shopifyOrdersToRows(orders)        Shopify orders (SHOPIFY_SALES_QUERY) → the same totals
//   shopifyStockRows(products)         a store's products (SHOPIFY_STOCK_QUERY) → what is on hand now
//   salesRead(rows, { sizes, stock })  the totals → what sold: by channel, by category, by month, the best sellers and the slow ones,
//                                      the sizes that sell, what comes back, and what sold out or is sitting
//   salesDigest(read)                  that, cut down for the assistant that drafts a line plan
//   matchCost(name, costs)             the hub product a sold product is, by name, for what it costs
//   sizeSplit(qty, curve)              a piece's quantity shared out across sizes the way the room's own sales run
//
// Beside the totals a read keeps three small things, each a total too: units by category and size (the size curve), units that came back
// (returned or taken off an order), and what is on hand for each product now. Sold against on hand is sell-through: a product that sold out
// sold less than it could have, and one that is sitting should not be planned deeper.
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
export function csvCells(text) {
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
  category: ['producttype', 'category', 'department', 'type', 'collection'],
  size: ['size', 'varianttitle', 'variant', 'lineitemvariant', 'option1value', 'optionvalue', 'variantname'],
  returned: ['returnedquantity', 'quantityreturned', 'returnedunits', 'unitsreturned', 'itemsreturned', 'returneditems', 'refundedquantity', 'returnqty', 'returnsqty'] // a count, never the money column a sales report calls Returns
};
// what is on hand: Shopify's inventory export says "On hand (current)" and "Available (not editable)", a stock sheet says anything
const STOCK_COLUMN = [/^onhand/, /^stockonhand/, /^qtyonhand|^quantityonhand/, /^instock/, /^available/, /^inventoryquantity|^inventoryqty/, /^currentstock/, /^inventory$/, /^stock$/];
// → a size as the Lab writes it (S, M, XL, 32, 10.5, OS) from a size cell or a variant ("Black / M"), or null
const LETTER_SIZES = ['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', '3XL', '4XL'];
export function sizeOf(v) {
  for (const part of String(v ?? '').split(/\s*[/,|]\s*|\s+-\s+/)) {
    const t = part.trim().toLowerCase().replace(/[\s-]+/g, ' '); if (!t) continue; let m;
    if (/^(xxs|2xs|xx small)$/.test(t)) return 'XXS'; if (/^(xs|x small|extra small)$/.test(t)) return 'XS'; if (/^(s|sm|small)$/.test(t)) return 'S'; if (/^(m|md|med|medium)$/.test(t)) return 'M';
    if (/^(l|lg|large)$/.test(t)) return 'L'; if (/^(xl|x large|extra large)$/.test(t)) return 'XL'; if (/^(xxl|2xl|2x|xx large)$/.test(t)) return 'XXL'; if (/^(xxxl|3xl|3x)$/.test(t)) return '3XL'; if (/^(xxxxl|4xl|4x)$/.test(t)) return '4XL';
    if (/^(os|o s|one size|onesize|osfa|one size fits all)$/.test(t)) return 'OS';
    if ((m = /^(?:us|uk|eu|w|size|men'?s|women'?s)? ?(\d{1,2}(?:\.5)?)$/.exec(t)) && Number(m[1]) <= 60) return m[1];
  }
  return null;
}
const sizeRank = z => { const i = LETTER_SIZES.indexOf(z); return i >= 0 ? i : z === 'OS' ? 1000 : 100 + Number(z); };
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
// the text after a product's name in an order export ("Boxy Tee - Black / M" → "Black / M"), where the size is
const variantOf = name => { const n = String(name ?? ''), at = n.lastIndexOf(' - '); return at < 1 ? '' : n.slice(at + 3); };
const NOT_A_PRODUCT = /^(total|totals|summary|grand total|refunds?|returns?|adjustments?|discounts?|shipping|tips?|tax|taxes)$/i;

// add up many small sales into one total a product, a channel and a month; beside it, units by category and size, and what is on hand a product
function totals() {
  const m = new Map(), sz = new Map(), st = new Map();
  const row = (product, category, channel, period) => { const k = `${product.toLowerCase()}|${channel}|${period || ''}`; let e = m.get(k); if (!e) m.set(k, e = { product, category, channel, period: period || null, units: 0, revenueCents: 0, returned: 0 }); return e; };
  return { add(product, category, channel, period, units, revenueCents) { const e = row(product, category, channel, period); e.units += units; e.revenueCents += revenueCents; },
    back(product, category, channel, period, units) { row(product, category, channel, period).returned += units; },
    size(category, size, units) { if (!size || units <= 0) return; const k = `${category}|${size}`; sz.set(k, (sz.get(k) || 0) + units); },
    stock(product, category, onHand) { const k = product.toLowerCase(), e = st.get(k); if (e) e.onHand += onHand; else st.set(k, { product, category, onHand }); },
    rows() { return [...m.values()].filter(r => r.units > 0 || r.revenueCents > 0 || r.returned > 0); },
    sizes() { return [...sz].map(([k, units]) => ({ category: k.split('|')[0], size: k.split('|')[1], units })); },
    stocks() { return [...st.values()].map(x => ({ ...x, onHand: Math.max(0, x.onHand) })); } };
}
const span = rows => { const p = rows.map(r => r.period).filter(Boolean).sort(); return { from: p[0] || null, to: p[p.length - 1] || null }; };

// A sales file → totals. channel: what the whole file is, used wherever a row does not say (a pop-up's till report has no channel column).
export function parseSalesCsv(text, { channel = '' } = {}) {
  const cells = csvCells(text); if (cells.length < 2) return { ok: false, error: 'That file has no rows. Export it as CSV with a header row and try again.' };
  const head = cells[0].map(key), find = list => { for (const k of list) { const i = head.indexOf(k); if (i >= 0) return i; } return -1; };
  const col = Object.fromEntries(Object.entries(COLUMNS).map(([k, list]) => [k, find(list)]));
  if (col.product < 0) return { ok: false, error: `No product column was found. The file needs a column named Product, Item, Title or Style (it has: ${cells[0].slice(0, 12).map(h => clip(h, 30)).join(', ')}).` };
  const stockCol = (() => { for (const re of STOCK_COLUMN) { const i = head.findIndex(h => re.test(h)); if (i >= 0) return i; } return -1; })();
  if (col.units < 0 && col.revenue < 0 && stockCol < 0) return { ok: false, error: 'No quantity or sales column was found. The file needs a column named Quantity, Units, Net quantity, Net sales or Revenue (or, for a stock file, On hand or Available).' };
  const fallback = CHANNEL_IDS.includes(channel) ? channel : 'other', t = totals(); let read = 0, skipped = 0;
  // a row may say where it sold in more than one column (Source: pos, Location: Union Square pop-up): a pop-up or an event named anywhere wins
  const places = COLUMNS.channel.map(k => head.indexOf(k)).filter(i => i >= 0), variantNamed = head[col.product] === 'lineitemname';
  const placeOf = r => { const said = places.map(i => channelOf(r[i])).filter(Boolean); return said.find(c => c === 'popup' || c === 'event') || said[0] || null; };
  const selling = col.units >= 0 || col.revenue >= 0; let stocked = 0, returned = 0;
  for (const r of cells.slice(1)) {
    const product = productOf(r[col.product], { variantNamed }); if (!product || NOT_A_PRODUCT.test(product) || /^gift ?card/i.test(product)) { skipped++; continue; }
    const category = categoryOf(product, col.category >= 0 ? r[col.category] : ''), onHand = stockCol >= 0 ? intOf(r[stockCol]) : null;
    if (onHand != null) { t.stock(product, category, onHand); stocked++; }
    if (!selling) { if (onHand == null) skipped++; continue; }
    let units = col.units >= 0 ? intOf(r[col.units]) : null; const rev = col.revenue >= 0 ? moneyCents(r[col.revenue]) : null, price = col.price >= 0 ? moneyCents(r[col.price]) : null;
    if (units == null && rev == null) { if (onHand == null) skipped++; continue; }
    if (units == null) units = price ? Math.max(1, Math.round(rev / price)) : 0;
    const revenueCents = rev != null ? rev : price != null ? price * units : 0, channelId = placeOf(r) || fallback, period = col.date >= 0 ? periodOf(r[col.date]) : null;
    if (units < 0 || revenueCents < 0) { if (units < 0) { t.back(product, category, channelId, period, -units); returned += -units; } else skipped++; continue; } // a return row: units that came back
    const back = col.returned >= 0 ? Math.max(0, intOf(r[col.returned]) || 0) : 0; if (back) { t.back(product, category, channelId, period, back); returned += back; }
    t.add(product, category, channelId, period, units, revenueCents); t.size(category, sizeOf(col.size >= 0 ? r[col.size] : variantNamed ? variantOf(r[col.product]) : ''), units); read++;
  }
  const rows = t.rows(), stock = t.stocks(); if (!rows.some(r => r.units > 0 || r.revenueCents > 0) && !stock.length) return { ok: false, error: 'No sales were found in that file: every row was empty, a total or a return.' };
  if (rows.length > MAX_ROWS) return { ok: false, error: `That file has more than ${MAX_ROWS.toLocaleString('en-US')} product-months. Export a shorter period, or a report by product instead of by order.` };
  const named = k => (col[k] >= 0 ? clip(cells[0][col[k]], 40) : null);
  return { ok: true, rows, sizes: t.sizes(), stock, stocked, returned, read, skipped, ...span(rows), columns: { size: col.size >= 0 ? named('size') : variantNamed && t.sizes().length ? `${named('product')} (the variant)` : null, returned: named('returned'), stock: stockCol >= 0 ? clip(cells[0][stockCol], 40) : null, product: named('product'), units: named('units'), revenue: named('revenue') || (col.price >= 0 ? `${named('price')} × quantity` : null), date: named('date'), channel: named('channel'), category: named('category') }, channelFrom: col.channel >= 0 ? 'the file' : fallback };
}

// ---- a Shopify store ---------------------------------------------------------------------------------------------------------------------------
// Orders, a page at a time, with only what a total needs: no customer, no address. Sized to stay inside one query's cost.
export const SHOPIFY_SALES_QUERY = `query LabSales($first: Int!, $after: String, $q: String!) { orders(first: $first, after: $after, query: $q, sortKey: CREATED_AT) { pageInfo { hasNextPage endCursor }
  nodes { createdAt cancelledAt test sourceName tags retailLocation { name } lineItems(first: 20) { nodes { title variantTitle quantity currentQuantity isGiftCard discountedTotalSet { shopMoney { amount } } product { productType } } } } } }`;
// what the store holds now: a page of products at a time (the ones it counts stock for)
export const SHOPIFY_STOCK_QUERY = `query LabStock($first: Int!, $after: String) { products(first: $first, after: $after, query: "status:active") { pageInfo { hasNextPage endCursor } nodes { title productType totalInventory tracksInventory } } }`;
export function shopifyStockRows(products) {
  const t = totals(); for (const p of products || []) { const product = clip(p?.title, 140); if (!product || p?.tracksInventory === false || /^gift ?card/i.test(product)) continue; t.stock(product, categoryOf(product, p?.productType), Number(p?.totalInventory) || 0); }
  return t.stocks();
}
export function shopifyChannel(o) {
  const src = String(o?.sourceName || '').toLowerCase(), tags = (o?.tags || []).join(' '), loc = o?.retailLocation?.name || '';
  const tagged = channelOf(tags); if (tagged === 'wholesale' || tagged === 'popup' || tagged === 'event') return tagged;
  if (src === 'pos' || loc) { const place = channelOf(loc); return place === 'popup' || place === 'event' ? place : 'retail'; }
  if (src === 'shopify_draft_order') return 'wholesale';
  if (src === 'web' || src === 'iphone' || src === 'android' || src === 'mobile_app' || src === 'checkout') return 'd2c';
  return channelOf(src) || (/^\d+$/.test(src) || !src ? 'other' : 'social'); // an app's own channel: a marketplace or a social shop
}
export function shopifyOrdersToRows(orders) {
  const t = totals(); let read = 0, skipped = 0, returned = 0;
  for (const o of orders || []) {
    if (!o || o.test || o.cancelledAt) { skipped++; continue; }
    const channel = shopifyChannel(o), period = periodOf(o.createdAt);
    for (const li of o.lineItems?.nodes || []) {
      const product = productOf(li?.title), units = Number(li?.currentQuantity ?? li?.quantity) || 0, q = Number(li?.quantity) || units, back = Math.max(0, q - units);
      if (!product || li?.isGiftCard || q <= 0) continue;
      const category = categoryOf(product, li?.product?.productType); if (back) { t.back(product, category, channel, period, back); returned += back; } // returned, or taken off the order
      if (units <= 0) continue;
      const total = Math.round(Number(li?.discountedTotalSet?.shopMoney?.amount || 0) * 100);
      t.add(product, category, channel, period, units, q > 0 ? Math.round(total * units / q) : total); t.size(category, sizeOf(li?.variantTitle), units);
    }
    read++;
  }
  const rows = t.rows(); return { rows: rows.slice(0, MAX_ROWS), sizes: t.sizes(), returned, read, skipped, ...span(rows) };
}

// ---- what sold -----------------------------------------------------------------------------------------------------------------------------------
const share = (n, of) => (of > 0 ? Math.round((n / of) * 1000) / 10 : 0);
// ---- what a product costs: the room's own products on the hub, matched to what sold by name ----------------------------------------------------
// costs: [{ title, tiers: [{ minQuantity, costCents }] }] (what one unit costs the room at each quantity). A sold product is the hub product of
// the same name, or failing that the one whose words overlap most (a store's "Heavyweight Boxy Tee" is the hub's "Boxy Tee - Heavyweight").
const NOISE = new Set(['the', 'a', 'and', 'of', 'in', 'with', 'for', 'by']);
const wordsOf = t => new Set(String(t ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').split(' ').filter(w => w && !NOISE.has(w)).map(w => w.replace(/(?<=[a-z]{3})s$/, '')));
export function matchCost(name, costs) {
  const k = key(name), mine = wordsOf(name); if (!k || !mine.size) return null; let best = null, top = 0;
  for (const c of costs || []) { if (!c?.title) continue; if (key(c.title) === k) return c;
    const theirs = wordsOf(c.title), both = [...mine].filter(w => theirs.has(w)).length, score = both / (mine.size + theirs.size - both);
    if (score > top) { top = score; best = c; } }
  return top >= 0.6 ? best : null;
}
// what one unit cost at the quantity that sold: the tier that quantity reaches, else the smallest run
export function costFor(units, tiers) {
  const list = (tiers || []).filter(t => t && t.costCents > 0).sort((a, b) => a.minQuantity - b.minQuantity); if (!list.length) return null;
  return ([...list].reverse().find(t => t.minQuantity <= units) || list[0]).costCents;
}
const median = a => { const v = [...a].sort((x, y) => x - y); return v.length ? (v.length % 2 ? v[(v.length - 1) / 2] : Math.round((v[v.length / 2 - 1] + v[v.length / 2]) / 2)) : null; };
export const THIN_MARGIN = 50; // below this share of the selling price, a product is flagged as thin
export function salesRead(rows, { sizes = [], stock = [], costs = [] } = {}) {
  const all = (rows || []).filter(Boolean), live = all.filter(r => r.units > 0 || r.revenueCents > 0);
  const units = live.reduce((n, r) => n + r.units, 0), revenueCents = live.reduce((n, r) => n + Number(r.revenueCents), 0);
  const by = (keyOf) => { const m = new Map(); for (const r of live) { const k = keyOf(r), e = m.get(k) || { units: 0, revenueCents: 0, rows: [] }; e.units += r.units; e.revenueCents += Number(r.revenueCents); e.rows.push(r); m.set(k, e); } return m; };
  const channels = [...by(r => r.channel)].map(([id, e]) => ({ id, label: channelLabel(id), units: e.units, revenueCents: e.revenueCents, share: share(e.revenueCents || e.units, revenueCents || units) })).sort((a, b) => b.revenueCents - a.revenueCents || b.units - a.units);
  const categories = [...by(r => r.category)].map(([id, e]) => ({ id, label: categoryLabel(id), units: e.units, revenueCents: e.revenueCents, share: share(e.revenueCents || e.units, revenueCents || units), avgPriceCents: e.units ? Math.round(e.revenueCents / e.units) : null })).sort((a, b) => b.revenueCents - a.revenueCents || b.units - a.units);
  const months = [...by(r => r.period || '')].filter(([p]) => p).map(([period, e]) => ({ period, units: e.units, revenueCents: e.revenueCents })).sort((a, b) => a.period.localeCompare(b.period));
  const products = [...by(r => r.product.toLowerCase())].map(([, e]) => { const ch = new Map(); for (const r of e.rows) ch.set(r.channel, (ch.get(r.channel) || 0) + r.units);
    return { product: e.rows[0].product, category: e.rows[0].category, units: e.units, revenueCents: e.revenueCents, avgPriceCents: e.units ? Math.round(e.revenueCents / e.units) : null, share: share(e.revenueCents || e.units, revenueCents || units), channels: [...ch].sort((a, b) => b[1] - a[1]).map(([id]) => id) }; })
    .sort((a, b) => b.revenueCents - a.revenueCents || b.units - a.units);
  // what came back: a product's returned units against everything that went out of the door
  const backBy = new Map(); for (const r of all) if (r.returned > 0) backBy.set(r.product.toLowerCase(), (backBy.get(r.product.toLowerCase()) || 0) + r.returned);
  const returned = [...backBy.values()].reduce((n, v) => n + v, 0), rateOf = (back, sold) => (back + sold > 0 ? Math.round((back / (back + sold)) * 1000) / 10 : 0);
  for (const p of products) { const back = backBy.get(p.product.toLowerCase()) || 0; if (back) { p.returned = back; p.returnRate = rateOf(back, p.units); } }
  const comesBack = products.filter(p => p.returned >= 2 && p.units + p.returned >= 10 && p.returnRate >= 10).sort((a, b) => b.returnRate - a.returnRate).slice(0, 5).map(p => ({ product: p.product, category: p.category, units: p.units, returned: p.returned, returnRate: p.returnRate }));
  // the size curve of each category that sells in sizes: the share of its units each size took
  const bySize = new Map(); for (const z of sizes || []) { if (!z?.size || !(z.units > 0)) continue; const e = bySize.get(z.category) || new Map(); e.set(z.size, (e.get(z.size) || 0) + z.units); bySize.set(z.category, e); }
  const sizeCurves = [...bySize].map(([id, m]) => { const total = [...m.values()].reduce((n, v) => n + v, 0); return { id, label: categoryLabel(id), units: total, sizes: [...m].map(([size, u]) => ({ size, units: u, share: share(u, total) })).sort((a, b) => sizeRank(a.size) - sizeRank(b.size)) }; })
    .filter(c => c.sizes.length >= 2 && c.units >= 10).sort((a, b) => b.units - a.units);
  // what is on hand now, against what sold: a product that sold out sold less than it could have; one that is sitting should not go deeper
  const held = new Map((stock || []).filter(x => x?.product).map(x => [x.product.toLowerCase(), x])); let stockRead = null;
  if (held.size) {
    for (const p of products) { const h = held.get(p.product.toLowerCase()); if (h) { p.onHand = h.onHand; p.sellThrough = p.units + h.onHand > 0 ? Math.round((p.units / (p.units + h.onHand)) * 100) : null; } }
    const known = products.filter(p => p.onHand != null), sold = known.reduce((n, p) => n + p.units, 0), onHand = [...held.values()].reduce((n, x) => n + x.onHand, 0), unsold = [...held.values()].filter(x => x.onHand > 0 && !products.some(p => p.product.toLowerCase() === x.product.toLowerCase()));
    stockRead = { products: held.size, onHand, sellThrough: sold + known.reduce((n, p) => n + p.onHand, 0) > 0 ? Math.round((sold / (sold + known.reduce((n, p) => n + p.onHand, 0))) * 100) : null,
      soldOut: known.filter(p => p.onHand <= 0 && p.units > 0).sort((a, b) => b.units - a.units).slice(0, 6).map(p => ({ product: p.product, category: p.category, units: p.units })),
      sitting: [...known.filter(p => p.onHand >= 10 && p.sellThrough != null && p.sellThrough < 40).map(p => ({ product: p.product, category: p.category, units: p.units, onHand: p.onHand, sellThrough: p.sellThrough })), ...unsold.filter(x => x.onHand >= 10).map(x => ({ product: x.product, category: x.category, units: 0, onHand: x.onHand, sellThrough: 0 }))].sort((a, b) => b.onHand - a.onHand).slice(0, 6) };
  }
  // the months that sell most: by the calendar month across years, so two Decembers count as December
  const cal = new Map(); for (const m of months) { const k = Number(m.period.slice(5)); cal.set(k, (cal.get(k) || 0) + (m.revenueCents || m.units)); }
  const names = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const peak = months.length >= 4 ? [...cal].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([k]) => names[k - 1]) : [];
  // margin and profit, for the products that are on the hub with a cost: revenue less what the units cost
  let margin = null;
  if (costs?.length) {
    for (const p of products) { const hit = matchCost(p.product, costs), unit = hit ? costFor(p.units, hit.tiers) : null; if (!unit || !(p.revenueCents > 0) || !(p.units > 0)) continue;
      p.costCents = unit; p.profitCents = p.revenueCents - unit * p.units; p.marginPct = Math.round((p.profitCents / p.revenueCents) * 1000) / 10; }
    const known = products.filter(p => p.costCents != null), rev = known.reduce((n, p) => n + p.revenueCents, 0), profit = known.reduce((n, p) => n + p.profitCents, 0), small = p => ({ product: p.product, category: p.category, units: p.units, profitCents: p.profitCents, marginPct: p.marginPct, costCents: p.costCents });
    const cats = new Map(); for (const p of known) { const e = cats.get(p.category) || { rev: 0, profit: 0, costs: [] }; e.rev += p.revenueCents; e.profit += p.profitCents; e.costs.push(p.costCents); cats.set(p.category, e); }
    if (known.length) margin = { products: known.length, covered: share(rev, revenueCents), revenueCents: rev, profitCents: profit, marginPct: rev > 0 ? Math.round((profit / rev) * 1000) / 10 : null,
      mostProfit: [...known].sort((a, b) => b.profitCents - a.profitCents).slice(0, 5).map(small), thin: known.filter(p => p.marginPct < THIN_MARGIN && p.units >= 5).sort((a, b) => a.marginPct - b.marginPct).slice(0, 5).map(small),
      categories: [...cats].map(([id, e]) => ({ id, label: categoryLabel(id), marginPct: Math.round((e.profit / e.rev) * 1000) / 10, unitCostCents: median(e.costs), products: e.costs.length })).sort((a, b) => b.products - a.products) };
  }
  return { units, revenueCents, products: products.length, from: months[0]?.period || null, to: months[months.length - 1]?.period || null, channels, categories, months,
    top: products.slice(0, 12), slow: products.length >= 12 ? products.slice(-5).reverse() : [], peak,
    returned, returnRate: rateOf(returned, units), comesBack, sizeCurves, stock: stockRead, margin };
}
// what the assistant is told, in dollars and plain words, small enough to sit in a prompt
export function salesDigest(read) {
  if (!read || !read.units) return null; const usd = c => (c == null ? null : Math.round(c) / 100);
  return { period: read.from ? `${read.from} to ${read.to}` : 'undated', unitsSold: read.units, revenue: usd(read.revenueCents),
    channels: read.channels.map(c => ({ channel: c.label, sharePct: c.share, units: c.units })),
    categories: read.categories.slice(0, 10).map(c => ({ id: c.id, sharePct: c.share, units: c.units, averagePrice: usd(c.avgPriceCents) })),
    bestSellers: read.top.slice(0, 10).map(p => ({ name: p.product, category: p.category, units: p.units, averagePrice: usd(p.avgPriceCents), sharePct: p.share, soldIn: p.channels.map(channelLabel), ...(p.marginPct != null ? { marginPct: p.marginPct } : {}) })),
    slowest: read.slow.map(p => ({ name: p.product, category: p.category, units: p.units })), strongestMonths: read.peak,
    ...(read.sizeCurves?.length ? { sizeCurves: read.sizeCurves.slice(0, 5).map(c => ({ category: c.id, sharePctBySize: Object.fromEntries(c.sizes.map(z => [z.size, z.share])) })) } : {}),
    ...(read.margin ? { marginPct: read.margin.marginPct, mostProfit: read.margin.mostProfit.map(p => ({ name: p.product, category: p.category, profit: usd(p.profitCents), marginPct: p.marginPct })), thinMargin: read.margin.thin.map(p => ({ name: p.product, category: p.category, marginPct: p.marginPct, unitCost: usd(p.costCents) })),
      unitCostByCategory: Object.fromEntries(read.margin.categories.map(c => [c.id, usd(c.unitCostCents)])) } : {}),
    ...(read.returned ? { returnRatePct: read.returnRate, comesBackMost: read.comesBack.map(p => ({ name: p.product, category: p.category, returnRatePct: p.returnRate })) } : {}),
    ...(read.stock ? { sellThroughPct: read.stock.sellThrough, soldOut: read.stock.soldOut.map(p => ({ name: p.product, category: p.category, unitsSoldBeforeItRanOut: p.units })), sittingInStock: read.stock.sitting.map(p => ({ name: p.product, category: p.category, onHand: p.onHand, sellThroughPct: p.sellThrough })) } : {}) };
}
// A piece's quantity shared out across sizes the way its category sold (largest remainders, so the sizes add up to the quantity).
// curve: [{ size, share }] from salesRead().sizeCurves. → [{ size, qty }], or [] when there is nothing to go on.
export function sizeSplit(qty, curve) {
  const n = Math.round(Number(qty) || 0), sizes = (curve || []).filter(z => z?.size && z.share > 0); if (n <= 0 || sizes.length < 2) return [];
  const total = sizes.reduce((a, z) => a + z.share, 0), raw = sizes.map(z => ({ size: z.size, exact: (n * z.share) / total })), out = raw.map(r => ({ size: r.size, qty: Math.floor(r.exact), rest: r.exact - Math.floor(r.exact) }));
  let left = n - out.reduce((a, r) => a + r.qty, 0); for (const r of [...out].sort((a, b) => b.rest - a.rest)) { if (left <= 0) break; r.qty++; left--; }
  return out.map(({ size, qty }) => ({ size, qty })).filter(r => r.qty > 0);
}
