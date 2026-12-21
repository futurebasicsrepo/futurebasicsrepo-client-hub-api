// Customs and landed cost: each product's HS code and duty rates, and the shipping, duties and tariffs per unit worked out from its factory cost.
//
//   classifyProduct   the assistant reads the product's name, description, materials and picture and proposes the HS code (and the US HTS code),
//                     the general (MFN) duty rate, the Section 301 list rate for goods from China, and the packed weight of one unit
//   landedOf          one tier's shipping, duties and tariffs per unit, from its factory cost:
//                       duty     factory cost × (MFN + for goods from China: the Section 301 list rate + the extra China rate)
//                       freight  packed weight × the freight rate per kg (sea, to our US facility)
//                       fees     factory cost × the customs fee rate (merchandise processing and harbour maintenance) + a per-unit share of the broker's entry
//                     A product made in the US has no duty, tariffs or customs fees: only its freight.
//   refreshLanded     puts that amount on every tier of a product whose amount is worked out (price_tiers.duties_auto); a tier set by hand is left alone
//
// Stored: product_customs (one row a product, staff only), price_tiers.duties_auto, and the rates every product uses in app_settings ('landedRates').
// The codes and rates are estimates for staff to confirm with a customs broker: the assistant says how sure it is and why, and staff can change any of it.
import { callJsonSchema } from './studio.js';
import { specFromTechPack, productPictureOf } from './product-sheet.js';

export const DEFAULT_RATES = { freightPerKgCents: 300, customsFeePct: 0.5, perUnitFeeCents: 20, chinaExtraPct: 12.5 };
const num = (v, lo, hi) => { const n = Number(v); return Number.isFinite(n) && n >= lo && n <= hi ? n : null; };

export function cleanRates(input = {}) {
  const r = { freightPerKgCents: num(input.freightPerKgCents, 0, 100000), customsFeePct: num(input.customsFeePct, 0, 20), perUnitFeeCents: num(input.perUnitFeeCents, 0, 100000), chinaExtraPct: num(input.chinaExtraPct, 0, 300) };
  for (const [k, v] of Object.entries(r)) if (v == null) return { error: { freightPerKgCents: 'Freight: an amount per kg', customsFeePct: 'Customs fees: a percentage of the factory cost', perUnitFeeCents: 'Broker share: an amount per unit', chinaExtraPct: 'Extra on goods from China: a percentage' }[k] };
  return { value: { ...r, freightPerKgCents: Math.round(r.freightPerKgCents), perUnitFeeCents: Math.round(r.perUnitFeeCents) } };
}
export async function ratesOf(pool) {
  const v = (await pool.query(`select value from app_settings where key='landedRates'`).catch(() => ({ rows: [] }))).rows[0]?.value;
  const c = cleanRates({ ...DEFAULT_RATES, ...(v && typeof v === 'object' ? v : {}) }); return c.value || { ...DEFAULT_RATES };
}

const COUNTRY = { china: 'CN', prc: 'CN', 'hong kong': 'HK', vietnam: 'VN', 'viet nam': 'VN', india: 'IN', bangladesh: 'BD', pakistan: 'PK', portugal: 'PT', italy: 'IT', turkey: 'TR', 'türkiye': 'TR', mexico: 'MX', 'united states': 'US', usa: 'US', us: 'US', germany: 'DE', japan: 'JP', 'south korea': 'KR', korea: 'KR', taiwan: 'TW', indonesia: 'ID', cambodia: 'KH', thailand: 'TH', 'sri lanka': 'LK', peru: 'PE', guatemala: 'GT', honduras: 'HN', 'el salvador': 'SV', canada: 'CA', 'united kingdom': 'GB', uk: 'GB', france: 'FR', spain: 'ES' };
export const countryCode = s => { const t = String(s || '').trim(); if (/^[A-Za-z]{2}$/.test(t)) return t.toUpperCase(); return COUNTRY[t.toLowerCase()] || ''; };

// Staff's edits, or the assistant's answer, made safe to store.
export function cleanCustoms(input = {}, { source = 'staff' } = {}) {
  const hs = String(input.hsCode || '').replace(/[^\d.]/g, ''), digits = hs.replace(/\./g, '');
  if (!/^\d{6,10}$/.test(digits)) return { error: 'HS code: at least the first six digits, like 6109.10' };
  const hts = String(input.htsCode || '').replace(/[^\d.]/g, ''), origin = countryCode(input.originCountry || 'CN');
  if (!origin) return { error: 'Made in: a country, like China or CN' };
  const mfn = num(input.mfnPct, 0, 100), s301 = num(input.section301Pct ?? 0, 0, 100), weight = num(input.packedWeightG, 1, 100000);
  if (mfn == null) return { error: 'Duty rate: a percentage, like 16.5' };
  if (s301 == null) return { error: 'Section 301 list rate: a percentage (0, 7.5 or 25), for goods from China' };
  if (weight == null) return { error: 'Packed weight: grams for one unit as shipped' };
  const fmt = d => d.length > 4 ? `${d.slice(0, 4)}.${d.slice(4, 6)}${d.length > 6 ? '.' + d.slice(6) : ''}` : d;
  return { value: { hsCode: fmt(digits.slice(0, 6)), htsCode: /^\d{8,10}$/.test(hts.replace(/\./g, '')) ? fmt(hts.replace(/\./g, '')) : (digits.length > 6 ? fmt(digits) : ''),
    description: String(input.description || '').replace(/\s+/g, ' ').trim().slice(0, 200), originCountry: origin, mfnPct: Math.round(mfn * 100) / 100, section301Pct: Math.round(s301 * 100) / 100,
    packedWeightG: Math.round(weight), source: source === 'ai' ? 'ai' : 'staff', confidence: ['low', 'medium', 'high'].includes(input.confidence) ? input.confidence : null,
    reason: String(input.reason || '').replace(/\s+/g, ' ').trim().slice(0, 600), at: new Date().toISOString() } };
}

// One unit's shipping, duties and tariffs, in cents, from its factory cost. null when the product has no customs data yet.
export function landedOf(costCents, customs, rates = DEFAULT_RATES) {
  if (!customs || !Number.isFinite(Number(costCents))) return null;
  const cost = Math.max(0, Number(costCents)), china = customs.originCountry === 'CN', home = customs.originCountry === 'US';
  // made in the US: nothing is imported, so no duty, tariffs or customs fees; only the freight to our facility
  const ratePct = home ? 0 : Number(customs.mfnPct || 0) + (china ? Number(customs.section301Pct || 0) + Number(rates.chinaExtraPct || 0) : 0);
  const duty = cost * ratePct / 100, freight = (Number(customs.packedWeightG) || 0) / 1000 * Number(rates.freightPerKgCents || 0), fees = home ? 0 : cost * Number(rates.customsFeePct || 0) / 100 + Number(rates.perUnitFeeCents || 0);
  return { cents: Math.round(duty + freight + fees), ratePct: Math.round(ratePct * 100) / 100, dutyCents: Math.round(duty), freightCents: Math.round(freight), feesCents: Math.round(fees) };
}

// Every tier of the product whose amount is worked out gets it again (after its cost, the product's customs data or the rates changed).
// → how many tiers changed
export const customsOf = async (pool, productId) => (await pool.query('select data from product_customs where product_id=$1', [productId])).rows[0]?.data || null;
export const saveCustoms = (pool, productId, data) => pool.query(`insert into product_customs(product_id,data) values($1,$2) on conflict(product_id) do update set data=excluded.data, updated_at=now()`, [productId, JSON.stringify(data)]);
export async function refreshLanded(pool, productId, rates = null) {
  const p = { customs: await customsOf(pool, productId) }; if (!p.customs) return 0;
  const r = rates || await ratesOf(pool); let n = 0;
  for (const t of (await pool.query('select id, unit_cost_cents, duties_cents from price_tiers where product_id=$1 and duties_auto', [productId])).rows) {
    const l = landedOf(t.unit_cost_cents, p.customs, r); if (!l || l.cents === Number(t.duties_cents)) continue;
    await pool.query('update price_tiers set duties_cents=$2, updated_at=now() where id=$1', [t.id, l.cents]); n++;
  }
  return n;
}
export async function refreshAllLanded(pool) {
  const rates = await ratesOf(pool); let n = 0;
  for (const r of (await pool.query(`select distinct t.product_id from price_tiers t join product_customs c on c.product_id=t.product_id where t.duties_auto`)).rows) n += await refreshLanded(pool, r.product_id, rates);
  return n;
}

// ---- classifying a product with the assistant ----
const SCHEMA = { type: 'object', additionalProperties: false, required: ['hsCode', 'htsCode', 'description', 'mfnPct', 'section301Pct', 'packedWeightG', 'confidence', 'reason'],
  properties: {
    hsCode: { type: 'string', description: 'The six-digit HS subheading, like 6109.10' },
    htsCode: { type: 'string', description: 'The ten-digit US HTS statistical number if you are reasonably sure of it, like 6109.10.0012; otherwise an empty string' },
    description: { type: 'string', description: 'The heading in plain words, like "T-shirts, knitted, of cotton"' },
    mfnPct: { type: 'number', description: 'The US general (column 1, MFN) ad valorem duty rate for that HTS line, in percent, like 16.5. Convert a specific or compound rate to an approximate ad valorem percentage of the factory cost.' },
    section301Pct: { type: 'number', description: 'For goods made in China only: the Section 301 list rate that applies to this HTS line (25 for lists 1-3, 7.5 for list 4A, 0 if not on a list). 0 for goods not made in China. Do not include any other China tariff.' },
    packedWeightG: { type: 'integer', description: 'The weight of one unit as shipped from the factory, with its poly bag, tag or retail box, in grams' },
    confidence: { type: 'string', enum: ['low', 'medium', 'high'] },
    reason: { type: 'string', description: 'In one or two plain sentences: why this heading (material, construction, use), and anything a customs broker should check' } } };
const SYSTEM = `You classify products for import into the United States, the way a licensed customs broker would on a first pass.
From the product's name, description, materials and picture, choose the HS subheading by the General Rules of Interpretation: what the item is, what it is made of (the material that gives it its essential character), how it is made (knitted or woven, for apparel), and what it is for.
Then give the US HTS line, its general (MFN) duty rate, and the Section 301 list rate for goods made in China. Estimate the packed weight of one unit.
Be honest about doubt: when the material, construction or use is unclear, say what would change the heading and lower your confidence. These figures are estimates for staff to confirm with a broker.`;

const stripHtml = s => String(s || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
// What the assistant is shown about a product: its words, and its picture (the card photo, the tech pack's first picture, else the store photo)
export async function productFacts(pool, productId, { fetchImpl = globalThis.fetch } = {}) {
  const p = (await pool.query(`select p.id, p.title, p.product_type, p.description_html, p.shopify_image_url, (select data from product_customs where product_id=p.id) customs,
      (select s.country from product_configurations pc join suppliers s on s.id=pc.supplier_id where pc.product_id=p.id) factory_country,
      (select to_jsonb(pc) from product_configurations pc where pc.product_id=p.id) config,
      (select coalesce(published_data, data) from tech_packs where product_id=p.id) pack,
      (select image from product_card_photos where product_id=p.id) card_photo
    from products p where p.id=$1`, [productId]).catch(async () => pool.query(`select p.id, p.title, p.product_type, p.description_html, p.shopify_image_url, null customs, null factory_country,
      (select to_jsonb(pc) from product_configurations pc where pc.product_id=p.id) config, (select coalesce(published_data, data) from tech_packs where product_id=p.id) pack, null card_photo from products p where p.id=$1`, [productId]))).rows[0];
  if (!p) return null;
  const spec = p.pack ? specFromTechPack(p.pack) : null, c = p.config || {};
  const lines = [`Name: ${p.title}`, p.product_type ? `Type: ${p.product_type}` : '', spec?.category ? `Category: ${spec.category}` : '',
    c.blank_name ? `Blank: ${c.blank_name}` : '', c.material ? `Material: ${c.material}` : '', c.construction ? `Construction: ${c.construction}` : '', c.decoration_method ? `Decoration: ${c.decoration_method}` : '',
    spec?.material && spec.material !== c.material ? `Material in the tech pack: ${spec.material.slice(0, 400)}` : '', spec?.construction && spec.construction !== c.construction ? `Construction in the tech pack: ${spec.construction.slice(0, 400)}` : '',
    spec?.description ? `Tech pack description: ${spec.description.slice(0, 600)}` : '',
    p.description_html ? `Description: ${stripHtml(p.description_html).slice(0, 1500)}` : ''].filter(Boolean);
  let image = p.card_photo ? Buffer.from(p.card_photo) : null, type = 'image/jpeg';
  if (!image) { const d = productPictureOf(p.pack); if (d) { const m = /^data:(image\/[a-z]+);base64,(.+)$/i.exec(d); if (m) { image = Buffer.from(m[2], 'base64'); type = m[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : m[1].toLowerCase(); } } }
  if (!image && /^https:\/\/[^/]*(shopify\.com|thefuturebasics\.com)\//i.test(String(p.shopify_image_url || '')) && fetchImpl) {
    try { const r = await fetchImpl(p.shopify_image_url, { signal: AbortSignal.timeout(8000) }); const t = r.headers.get('content-type') || ''; if (r.ok && /image\/(png|jpe?g|webp)/i.test(t)) { image = Buffer.from(await r.arrayBuffer()); type = t.split(';')[0].replace('jpg', 'jpeg'); } } catch {}
  }
  if (image && image.length > 4_500_000) image = null;
  return { title: p.title, text: lines.join('\n'), image, imageType: type, originCountry: countryCode(p.factory_country) || p.customs?.originCountry || 'CN' };
}

// Journeys run with stand-in assistants (AI_FIXTURE): a fixed answer by the kind of product, so nothing is sent to a model.
const FIXTURES = [
  [/hood|sweat|crew/i, { hsCode: '6110.20', htsCode: '6110.20.2079', description: 'Sweaters, pullovers and similar, knitted, of cotton', mfnPct: 16.5, section301Pct: 7.5, packedWeightG: 750 }],
  [/cap|hat/i, { hsCode: '6505.00', htsCode: '6505.00.2060', description: 'Hats and headgear, of cotton', mfnPct: 7.5, section301Pct: 7.5, packedWeightG: 100 }],
  [/bottle|tumbler/i, { hsCode: '3924.10', htsCode: '3924.10.4000', description: 'Tableware and kitchenware, of plastics', mfnPct: 3.4, section301Pct: 25, packedWeightG: 180 }],
  [/./, { hsCode: '6109.10', htsCode: '6109.10.0012', description: 'T-shirts, singlets and similar, knitted, of cotton', mfnPct: 16.5, section301Pct: 7.5, packedWeightG: 300 }]];
export async function classifyProduct(facts) {
  if (process.env.CUSTOMS_FIXTURE === 'fail') throw new Error('The assistant could not classify this product. Try again, or enter the HS code yourself.');
  if (process.env.AI_FIXTURE || process.env.CUSTOMS_FIXTURE) {
    const f = FIXTURES.find(([re]) => re.test(facts.text))[1];
    return { ...f, confidence: 'medium', reason: `Stand-in answer for ${facts.title}${facts.image ? ' (with its picture)' : ''}.`, originCountry: facts.originCountry };
  }
  if (!process.env.ANTHROPIC_API_KEY) throw new Error('No assistant is connected (ANTHROPIC_API_KEY), so the HS code cannot be worked out. Enter it yourself.');
  const content = [{ type: 'text', text: `Classify this product. It is made in ${facts.originCountry} and imported into the United States.\n\n${facts.text}` }];
  if (facts.image) content.push({ type: 'text', text: 'Its picture:' }, { type: 'image', source: { type: 'base64', media_type: facts.imageType || 'image/jpeg', data: facts.image.toString('base64') } });
  const r = await callJsonSchema(SYSTEM, content, SCHEMA, { maxTokens: 1200 });
  return { ...r, originCountry: facts.originCountry };
}
