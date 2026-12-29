// Design Lab technical flats: a piece drawn as a measured flat (front and back), the way a factory reads it, with every logo and graphic placed in inches
// from the points a sample room measures from (the high point of the shoulder, the centre front, the waistband, the brim). Nothing here is drawn by an
// image model. Each piece is drawn from a professional flat sketch (src/flat-templates, from the flat-sketch pack; see scripts/flat-templates/build.mjs),
// scaled so its chest or waist and its length match the piece's measurements; the checks, the placements and the measurement table work from
// the measurements themselves. A style with no sketch (beanie, tote), or "Simple outline", is drawn from its points of measure.
// The same file runs in the page (served as /lab/flats.js) and on the service (the check and the spec sheet), so it uses neither the DOM nor Node.
// All lengths are inches. On the front flat the viewer's right is the wearer's left.
import { FLAT_TEMPLATES } from './lab-flat-templates.js';
import { TEMPLATE_PROPORTIONS } from './lab-template-proportions.js';
import { TEMPLATE_CONSTRUCTION } from './lab-template-construction.js';
// sketches the pack's measuring script reads wrong, corrected by hand. Only the length a sketch suggests (its ratio) is corrected: how the
// sketch is laid over inches stays as it was measured, because colour blocks, stitch lines and graphics already placed on it are kept in
// inches, and moving the sketch under them would leave them off the drawing. The shearling aviator: its zip splits the hem band on the
// centre line and its collar hides the shoulder, so it read a third too long and pieces drawn from it came out 37 in long, not about 29
const SKETCH_FIXES = {
  'jk-shearling-aviator-jacket': { front: { ratio: 1.65 }, back: { ratio: 1.65 } },
};
for (const [id, f] of Object.entries(SKETCH_FIXES)) {
  const t = FLAT_TEMPLATES.find(x => x.id === id); if (!t || t.fixed) continue; t.fixed = true;
  for (const [view, fix] of Object.entries(f)) { const v = t.views[view]; if (v) { v.measuredRatio = v.ratio; Object.assign(v, fix); } }
}
import { FLAT_PARTS, PART_KINDS, PART_SHELVES, findParts } from './lab-flat-parts.js';
import { washSvg, cleanWash, cleanDistress } from './lab-wash.js';
import { necklineSvg, cleanNeckline, necklinePomName, NECKLINES } from './lab-neck.js';
import { GOODS, GOODS_POM, SURFACES, goodsGeom, goodsSides, hasWrap, backSideX } from './lab-goods.js';
export { FLAT_PARTS, PART_KINDS, PART_SHELVES, findParts };

export const SIZES = ['XS', 'S', 'M', 'L', 'XL', 'XXL'];
const TOP = { chest: 'Chest width, 1 in below the armhole', length: 'Body length from the high point of the shoulder', shoulder: 'Shoulder width, seam to seam', sleeve: 'Sleeve length from the shoulder point', sleeveOpening: 'Sleeve opening, flat', armhole: 'Armhole, straight', neckWidth: 'Neck width, seam to seam', neckDropFront: 'Front neck drop', neckDropBack: 'Back neck drop', hemRib: 'Hem rib height', cuffRib: 'Cuff rib height', neckRib: 'Neck rib width' };
const BOTTOM = { waist: 'Waist, flat, top edge', hip: 'Hip, flat, at 7 in below the waistband', rise: 'Front rise, waistband included', inseam: 'Inseam', thigh: 'Thigh, flat, 1 in below the crotch', legOpening: 'Leg opening, flat', waistband: 'Waistband height', sweep: 'Sweep (hem width), flat' };
export const POM_NAMES = { ...TOP, ...BOTTOM, length: TOP.length, crownWidth: 'Crown width, front, flat', crownHeight: 'Crown height', brimLength: 'Brim length from the crown seam', brimWidth: 'Brim width', width: 'Width, flat', height: 'Height', cuff: 'Cuff height', handleDrop: 'Handle drop', handleWidth: 'Handle width' };
// a style's own name for a point of measure where the general one does not fit it (a skirt's length, a bikini's top width)
export const pomName = (style, k) => STYLES[style]?.names?.[k] || POM_NAMES[k] || k;
const topBase = (o, extra = {}) => ({ kind: 'top', base: o, grade: { chest: 1, length: 1, shoulder: .75, sleeve: o.sleeve > 12 ? .5 : .25, sleeveOpening: .25, armhole: .5, neckWidth: .25, neckDropFront: .125, neckDropBack: 0, hemRib: 0, cuffRib: 0, neckRib: 0 }, ...extra });
// each style's size-M starting measurements, checked against published garment spec sheets (docs/measurement-sources.md)
export const STYLES = {
  tee: { label: 'T-shirt', category: 'tops', ...topBase({ chest: 20.5, length: 29, shoulder: 18.5, sleeve: 8.5, sleeveOpening: 7.25, armhole: 9, neckWidth: 7.25, neckDropFront: 3.5, neckDropBack: 1, hemRib: 0, cuffRib: 0, neckRib: .875 }) },
  longsleeve: { label: 'Long-sleeve tee', category: 'tops', ...topBase({ chest: 20.5, length: 29, shoulder: 18.5, sleeve: 26, sleeveOpening: 4, armhole: 9, neckWidth: 7.25, neckDropFront: 3.5, neckDropBack: 1, hemRib: 0, cuffRib: 2.5, neckRib: .875 }) },
  crewneck: { label: 'Crewneck sweatshirt', category: 'tops', ...topBase({ chest: 22, length: 28, shoulder: 19.5, sleeve: 24.5, sleeveOpening: 4, armhole: 10, neckWidth: 7.5, neckDropFront: 3.25, neckDropBack: 1, hemRib: 2.75, cuffRib: 2.75, neckRib: 1 }) },
  hoodie: { label: 'Pullover hoodie', category: 'tops', ...topBase({ chest: 22, length: 28, shoulder: 20, sleeve: 25, sleeveOpening: 4, armhole: 10.5, neckWidth: 8, neckDropFront: 3.5, neckDropBack: 1, hemRib: 2.75, cuffRib: 2.75, neckRib: 0 }), hood: true, pocket: 'kangaroo' },
  ziphoodie: { label: 'Zip hoodie', category: 'tops', ...topBase({ chest: 22, length: 28, shoulder: 20, sleeve: 25, sleeveOpening: 4, armhole: 10.5, neckWidth: 8, neckDropFront: 3, neckDropBack: 1, hemRib: 2.75, cuffRib: 2.75, neckRib: 0 }), hood: true, zip: true, pocket: 'split' },
  jacket: { label: 'Zip jacket', category: 'outerwear', ...topBase({ chest: 23, length: 27.5, shoulder: 20, sleeve: 25.5, sleeveOpening: 4.5, armhole: 11, neckWidth: 7.5, neckDropFront: 3, neckDropBack: 1, hemRib: 2.5, cuffRib: 2.5, neckRib: 1.5 }), zip: true, pocket: 'welt' },
  pants: { label: 'Pants', category: 'bottoms', kind: 'bottom', base: { waist: 16.5, hip: 21.5, rise: 12, inseam: 30, thigh: 13, legOpening: 8, waistband: 1.5 }, grade: { waist: 1, hip: 1, rise: .375, inseam: 0, thigh: .5, legOpening: .25, waistband: 0 } },
  shorts: { label: 'Shorts', category: 'bottoms', kind: 'bottom', base: { waist: 16.5, hip: 22, rise: 12, inseam: 7, thigh: 13.5, legOpening: 12, waistband: 1.5 }, grade: { waist: 1, hip: 1, rise: .375, inseam: 0, thigh: .5, legOpening: .5, waistband: 0 } },
  cap: { label: 'Six-panel cap', category: 'headwear', kind: 'cap', base: { crownWidth: 8.5, crownHeight: 4.5, brimLength: 2.75, brimWidth: 7.5 }, grade: {}, oneSize: true },
  beanie: { label: 'Cuffed beanie', category: 'headwear', kind: 'beanie', base: { width: 9, height: 10.5, cuff: 3 }, grade: {}, oneSize: true },
  tote: { label: 'Tote bag', category: 'bags', kind: 'tote', base: { width: 15, height: 16, handleDrop: 11, handleWidth: 1 }, grade: {}, oneSize: true },
  // the rest of the flat-sketch pack: woven shirts, polos, sleeveless tops, vests, coats, and the women's range
  shirt: { label: 'Button-up shirt', category: 'tops', ...topBase({ chest: 23, length: 31, shoulder: 19, sleeve: 25, sleeveOpening: 4.75, armhole: 10, neckWidth: 6.75, neckDropFront: 3, neckDropBack: .75, hemRib: 0, cuffRib: 2.5, neckRib: 0 }) },
  shirtss: { label: 'Short-sleeve shirt', category: 'tops', ...topBase({ chest: 23, length: 29, shoulder: 19, sleeve: 9.5, sleeveOpening: 7.5, armhole: 10, neckWidth: 6.75, neckDropFront: 3, neckDropBack: .75, hemRib: 0, cuffRib: 0, neckRib: 0 }) },
  polo: { label: 'Polo', category: 'tops', ...topBase({ chest: 21.5, length: 29.5, shoulder: 18.5, sleeve: 9, sleeveOpening: 6.5, armhole: 9, neckWidth: 7, neckDropFront: 3, neckDropBack: .75, hemRib: 0, cuffRib: 1, neckRib: 0 }) },
  tank: { label: 'Tank', category: 'tops', ...topBase({ chest: 20, length: 29, shoulder: 14, sleeve: 0, sleeveOpening: 0, armhole: 10, neckWidth: 8, neckDropFront: 4, neckDropBack: 1.5, hemRib: 0, cuffRib: 0, neckRib: .5 }) },
  vest: { label: 'Vest', category: 'outerwear', ...topBase({ chest: 22, length: 27.5, shoulder: 14.5, sleeve: 0, sleeveOpening: 0, armhole: 11, neckWidth: 7.5, neckDropFront: 8, neckDropBack: 1, hemRib: 0, cuffRib: 0, neckRib: 0 }) },
  coat: { label: 'Coat', category: 'outerwear', ...topBase({ chest: 24, length: 40, shoulder: 20, sleeve: 26, sleeveOpening: 5.5, armhole: 11, neckWidth: 7.5, neckDropFront: 3, neckDropBack: 1, hemRib: 0, cuffRib: 0, neckRib: 0 }), pocket: 'welt' },
  dress: { label: 'Dress', category: 'dresses', ...topBase({ chest: 18.5, length: 38, shoulder: 14, sleeve: 0, sleeveOpening: 0, armhole: 8.5, neckWidth: 8, neckDropFront: 4.5, neckDropBack: 2, hemRib: 0, cuffRib: 0, neckRib: 0 }) },
  bodysuit: { label: 'Bodysuit', category: 'tops', ...topBase({ chest: 16.5, length: 25, shoulder: 13, sleeve: 0, sleeveOpening: 0, armhole: 8, neckWidth: 7.5, neckDropFront: 4.5, neckDropBack: 2, hemRib: 0, cuffRib: 0, neckRib: 0 }), names: { length: 'Body length from the high point of the shoulder to the crotch' } },
  swimsuit: { label: 'Swimsuit', category: 'tops', ...topBase({ chest: 15.5, length: 24, shoulder: 12, sleeve: 0, sleeveOpening: 0, armhole: 8, neckWidth: 8, neckDropFront: 5.5, neckDropBack: 4, hemRib: 0, cuffRib: 0, neckRib: 0 }), names: { length: 'Body length from the top of the strap to the crotch' } },
  bikini: { label: 'Bikini', category: 'tops', ...topBase({ chest: 13, length: 20, shoulder: 10, sleeve: 0, sleeveOpening: 0, armhole: 6, neckWidth: 6, neckDropFront: 6, neckDropBack: 6, hemRib: 0, cuffRib: 0, neckRib: 0 }), names: { chest: 'Top width, flat, under the cups', length: 'Set height, top of the strap to the bottom of the brief', shoulder: 'Strap spread at the top', armhole: 'Side height of the top', neckWidth: 'Neck opening between the straps' } },
  bra: { label: 'Sports bra', category: 'tops', ...topBase({ chest: 14.5, length: 11, shoulder: 11, sleeve: 0, sleeveOpening: 0, armhole: 7, neckWidth: 7, neckDropFront: 4, neckDropBack: 4, hemRib: 1.5, cuffRib: 0, neckRib: 0 }), names: { hemRib: 'Underband height' } },
  cami: { label: 'Cami top', category: 'tops', ...topBase({ chest: 16.5, length: 20, shoulder: 11, sleeve: 0, sleeveOpening: 0, armhole: 8, neckWidth: 8, neckDropFront: 4, neckDropBack: 2.5, hemRib: 0, cuffRib: 0, neckRib: 0 }) },
  skirt: { label: 'Skirt', category: 'bottoms', kind: 'bottom', skirt: true, names: { length: 'Length from the top of the waistband' }, base: { waist: 16.5, hip: 21.5, length: 19.5, sweep: 24.5, waistband: 1.25 }, grade: { waist: 1, hip: 1, length: .25, sweep: 1, waistband: 0 } },
  leggings: { label: 'Leggings', category: 'bottoms', kind: 'bottom', base: { waist: 13.5, hip: 16.5, rise: 10.5, inseam: 28, thigh: 9.5, legOpening: 4.25, waistband: 3 }, grade: { waist: 1, hip: 1, rise: .375, inseam: 0, thigh: .5, legOpening: .25, waistband: 0 } },
  bucket: { label: 'Bucket hat', category: 'headwear', kind: 'cap', bucket: true, base: { crownWidth: 9.5, crownHeight: 3.75, brimLength: 2.25, brimWidth: 13 }, grade: {}, oneSize: true }
};
// the product types that are not garments (src/lab-goods.js): drinkware, wall art, home textiles, tech, paper, pet, sports and car products.
// Each is a style of kind 'goods': one size, drawn from its measurements with its print area; printed or bought in, so it has no pattern.
for (const [k, g] of Object.entries(GOODS)) STYLES[k] = { label: g.label, category: g.category, kind: 'goods', base: g.base, grade: {}, oneSize: true, names: { ...GOODS_POM, width: 'Width', height: 'Height' }, goods: g };
// the sides of a piece that are drawn: a garment's and a cap's front and back; a product type's second side when it has one
export const viewsOf = style => { const S = STYLES[style]; return !S ? ['front'] : S.kind === 'goods' ? goodsSides(S.goods) : ['top', 'bottom', 'cap'].includes(S.kind) ? ['front', 'back'] : ['front']; };
// Drinkware is printed on a wrap (src/lab-goods.js), so its two views are not a front and a back: the first is its sides (the cup seen from the
// front, and from the back beside it) and the second is its wrap laid flat. They are kept under the same two names every flat uses, 'front' and
// 'back', and are always called what they are: viewLabel is the name of a view, sideOf where one placement is.
export const wrapStyle = style => hasWrap(STYLES[style]?.goods);
export const viewLabel = (style, view) => (wrapStyle(style) ? (view === 'back' ? 'Wrap' : STYLES[style].goods.sides === 2 ? 'Sides' : 'Front') : view === 'back' ? 'Back' : 'Front');
export const sideOf = (q, p) => (!wrapStyle(p.style) ? (q.view === 'back' ? 'Back' : 'Front') : q.view === 'back' ? 'Wrap' : q.x > backSideX(STYLES[p.style].goods, p.m) / 2 && STYLES[p.style].goods.sides === 2 ? 'Back' : 'Front');
// A cup's second view was its other side until the wrap took its place. A graphic saved on that side (it carries no `wrap` mark, which every
// graphic saved on the wrap does: cleanFlat) is moved to the back drawn beside the front, the same distance from its centre line, so nothing a
// client placed is lost or lands somewhere else. Run on placements as they are read from where they are kept.
export function upgradePlacements(params, placements) {
  const list = Array.isArray(placements) ? placements : []; if (!params || !wrapStyle(params.style) || !list.some(q => q.view === 'back' && !q.wrap)) return list;
  const dx = backSideX(STYLES[params.style].goods, { ...STYLES[params.style].base, ...(params.m || {}) });
  return list.map(q => (q.view === 'back' && !q.wrap ? { ...q, view: 'front', x: r8(q.x + dx) } : q));
}
// what a piece is decorated on: cloth for everything cut and sewn, a product type's own surface (src/lab-goods.js SURFACES); a technique says
// which it is made on (none said: cloth, what the garment techniques were written for), and a piece offers the techniques made on its own
export const surfaceOf = style => (STYLES[style]?.kind === 'goods' ? STYLES[style].goods.surface || 'any' : 'cloth');
export const madeOn = t => (Array.isArray(t?.surfaces) && t.surfaces.length ? t.surfaces : ['cloth']);
export const techniqueFits = (t, style) => { const on = surfaceOf(style); return on === 'any' || madeOn(t).includes(on); };
export { SURFACES };
export const FITS = { slim: 'Slim', regular: 'Regular', relaxed: 'Relaxed', boxy: 'Boxy', oversized: 'Oversized', wide: 'Wide' };
// grading from the sample size, as published garment specs grade (Gildan, Bella+Canvas, Comfort Colors, Port & Company, Carhartt, Lands'
// End, QVC; checked against about 60 spec sheets): unisex and men's tops 2 in across the chest a size, the length 1; women's 1 and ½;
// men's trousers and shorts 1½ at the waist and the hip, women's 1
for (const [k, S] of Object.entries(STYLES)) {
  if (S.kind === 'top' && !['dress', 'bodysuit', 'swimsuit', 'bikini', 'bra', 'cami'].includes(k)) S.grade.chest = 2;
  if (['dress', 'bodysuit', 'swimsuit', 'bikini', 'bra', 'cami'].includes(k)) { S.grade.length = .5; S.grade.shoulder = .375; }
  if (k === 'pants' || k === 'shorts') { S.grade.waist = 1.5; S.grade.hip = 1.5; }
}
const FIT_TOP = { slim: { chest: -1.5, shoulder: -.5 }, regular: {}, relaxed: { chest: 1.5, shoulder: 1.5, drop: true }, boxy: { chest: 2.5, length: -1.5, shoulder: 3, drop: true }, oversized: { chest: 3.5, length: 1, shoulder: 3.5, drop: true, sleeve: .5 }, wide: { chest: 2.5, shoulder: 2.5, drop: true } };
const FIT_BOTTOM = { slim: { thigh: -1, legOpening: -1.5, hip: -.5 }, regular: {}, relaxed: { thigh: 1.5, legOpening: 1.5, hip: .5 }, boxy: { thigh: 1.5, legOpening: 2 }, oversized: { thigh: 2.5, legOpening: 3, hip: 1 }, wide: { thigh: 3, legOpening: 3.5, hip: 1 } };
const r8 = v => Math.round(v * 8) / 8;
export const fmt = v => { const n = r8(Math.abs(v)), w = Math.floor(n), f = n - w, fr = { 0: '', .125: '⅛', .25: '¼', .375: '⅜', .5: '½', .625: '⅝', .75: '¾', .875: '⅞' }[f] ?? ''; return `${w || !fr ? w : ''}${fr} in`; };
export const fmtCm = v => `${fmt(v)} (${(Math.abs(v) * 2.54).toFixed(1)} cm)`;

// ---- what the concept is: the style, the fit and the details, read from its words ----
// a piece that reads as footwear (a boot, a sneaker, a loafer) whatever line it sits in: there are no footwear flats, so it is not drawn as a
// pant because its line is Bottoms. Boot-cut and the like are cuts of a pant, not footwear.
export function looksLikeFootwear(c = {}) {
  const t = [c.name, c.spec?.silhouette, c.spec?.description].join(' ').toLowerCase();
  return c.category === 'footwear' || (/\b(boots?|sneakers?|trainers?|shoes?|loafers?|sandals?|mules?|clogs?|slides?|derbys?)\b/.test(t) && !/boot[- ]?cut|\b(pants?|trousers?|jeans?|chinos?|shorts?|skirts?|leggings?|joggers?|cargos?)\b/.test(t));
}
export function detectStyle(c = {}) {
  const t = [c.name, c.spec?.silhouette, c.spec?.description, ...(c.spec?.details || [])].join(' ').toLowerCase(), cat = c.category;
  const has = re => re.test(t);
  // a concept started from a catalogue product on a style drawn from its measurements (a beanie, a tote, a product type) names that style
  // (src/lab-catalog-routes.js): its name is a supplier's product name, not a description to read a garment from
  if (c.spec?.catalog && c.spec.template === 'none' && STYLES[c.spec.style]) return { style: c.spec.style, fit: 'regular', options: {}, template: 'none' };
  if (looksLikeFootwear(c)) return null;
  let style = null;
  if (cat === 'headwear') style = has(/beanie|knit hat|watch cap|toque/) ? 'beanie' : has(/bucket/) ? 'bucket' : 'cap';
  else if (cat === 'bags') style = 'tote';
  else if (has(/bikini|two[- ]piece swim/)) style = 'bikini';
  else if (has(/swimsuit|one[- ]piece|swimwear|bathing suit|maillot/)) style = 'swimsuit';
  else if (has(/bodysuit|leotard/)) style = 'bodysuit';
  else if (cat === 'bottoms' || (cat === 'tailoring' && has(/trouser|pant|short|skirt/))) style = has(/skirt|skort/) ? 'skirt' : has(/legging/) ? 'leggings' : has(/\bshorts?\b|jort/) ? 'shorts' : 'pants';
  else if (cat === 'dresses') style = has(/skirt|skort/) ? 'skirt' : 'dress';
  else if (has(/sports bra|bralette|bra top/)) style = 'bra';
  else if (has(/\bcami\b|camisole|tube top|corset|bustier/)) style = 'cami';
  else if (has(/\bvest\b|gilet|waistcoat/) && !has(/vest top/)) style = 'vest';
  // a jacket is a jacket whichever line it sits in: a trucker in a Tops line is not drawn as a sweatshirt
  else if (cat === 'outerwear' || cat === 'tailoring' || has(/\bjacket\b|trucker|bomber|chore coat|overshirt jacket|shacket|harrington|coach(?:es)? jacket|windbreaker|anorak|blouson|\bparka\b|overcoat|trench coat|peacoat/)) style = has(/\bcoat\b|overcoat|topcoat|parka|trench|\bmac\b/) ? 'coat' : has(/hood/) ? 'ziphoodie' : 'jacket';
  else if (['tops', 'knitwear'].includes(cat)) style = has(/zip/) && has(/hood/) ? 'ziphoodie' : has(/hood/) ? 'hoodie' : has(/polo|rugby|johnny collar/) ? 'polo' : has(/\bt-?shirts?\b|\btees?\b/) && !has(/sweatshirt|sweater|jumper|fleece/) ? (has(/long[- ]?sleeve|\bl\/s\b|longsleeve/) ? 'longsleeve' : has(/tank|sleeveless|singlet|muscle/) ? 'tank' : 'tee') : has(/crew|sweatshirt|sweater|jumper|fleece|knit/) ? 'crewneck' : has(/tank|sleeveless|singlet|muscle/) ? 'tank' : has(/(?<!t-)\bshirt\b|overshirt|shacket|button[- ]?(up|down)|camp collar|oxford|flannel|western/) ? (has(/short[- ]sleeve|camp|bowling|cuban/) ? 'shirtss' : 'shirt') : has(/long[- ]?sleeve|\bl\/s\b|longsleeve/) ? 'longsleeve' : has(/jacket|coach|bomber/) ? 'jacket' : 'tee';
  if (!style) return null;
  const fit = has(/oversiz/) ? 'oversized' : has(/boxy|cropped and wide|box fit/) ? 'boxy' : has(/wide[- ]leg|\bwide\b/) && STYLES[style].kind === 'bottom' ? 'wide' : has(/relaxed|loose|baggy/) ? 'relaxed' : has(/slim|fitted|tapered/) ? 'slim' : 'regular';
  const options = {
    cropped: has(/crop/), pleats: has(/double[- ]pleat/) ? 2 : has(/pleat/) ? 1 : 0, chestPocket: has(/chest pocket|patch pocket/), noPocket: has(/no pocket|pocketless/),
    rib: !has(/raw hem|cut[- ]off|no rib/), drawcord: !has(/no drawcord|without drawcord/) && STYLES[style].kind === 'top' ? has(/drawcord|drawstring/) || Boolean(STYLES[style].hood) : has(/drawcord|drawstring|elastic/)
  };
  return { style, fit, options, template: defaultTemplate(style, fit, t, [c.name, c.spec?.silhouette, c.spec?.fabric].join(' ')) };
}

// ---- the sketches: which one a piece is drawn from ----
// The concept's words (its name, silhouette, fabric, fit and details) are read for what they say about the piece: its family (jeans, chinos,
// sweatpants, track pants…), its silhouette (flared, straight, wide, slim…) and its features (cargo pockets, double knee, pleats…). Every sketch of
// the style is scored: a feature the sketch has that the concept never asked for counts against it, so a plain boot-cut twill pant is not drawn
// from a skinny double-knee cargo just because it shares a word. The routes then let the vision model confirm the pick from the concept's picture.
const SYN = [[/boot[- ]?cut|flare|bell[- ]?bottom/, 'flared'], [/skinny/, 'skinny'], [/\bslim\b|tapered|narrow/, 'slim'], [/straight[- ]leg|\bstraight\b/, 'straight'], [/wide[- ]leg|\bwide\b/, 'wide'], [/baggy|loose/, 'baggy'], [/balloon|barrel/, 'balloon'], [/relaxed/, 'relaxed'],
  [/denim|\bjeans?\b/, 'jeans'], [/chino|twill|khaki/, 'chinos'], [/sweatpant|fleece|jogger|french terry|loopback/, 'sweatpants'], [/track|nylon|shell|ripstop/, 'track'], [/\btrouser/, 'trousers'], [/jort/, 'jorts'],
  [/cargo/, 'cargo'], [/carpenter|hammer loop|tool pocket/, 'carpenter'], [/double[- ]knee|knee patch/, 'double-knee'], [/painter/, 'painter'], [/work ?(pant|wear|jean|short|trouser)|workwear/, 'work'], [/pleat/, 'pleated'], [/tailor|\bsuit\b/, 'tailored'], [/blazer|double[- ]breasted|single[- ]breasted|sport ?coat|suit jacket|(peak|notch)(ed)? lapel|\blapels?\b/, 'blazer'], [/elastic/, 'elastic-waist'], [/drawcord|drawstring/, 'drawcord'],
  [/distress|ripped|destroy/, 'distressed'], [/five[- ]pocket|5[- ]pocket/, 'five-pocket'], [/crop/, 'cropped'], [/raglan/, 'raglan'], [/hood/, 'hood'], [/\bzip/, 'zip'], [/bomber|varsity|ma-?1/, 'bomber'], [/trucker|chore|overshirt|denim jacket/, 'trucker'], [/funnel|mock neck/, 'funnel'], [/mesh/, 'mesh'], [/running|\brun\b/, 'running'], [/lined/, 'lined'], [/stripe/, 'stripe'], [/panel/, 'paneled'], [/cuff/, 'cuffed'], [/heavy/, 'heavy'], [/oversiz/, 'oversized'], [/boxy/, 'boxy'], [/v[- ]?neck/, 'v-neck'], [/\blong\b/, 'long'], [/curved hem/, 'curved'], [/split hem/, 'split'], [/bike/, 'bike'], [/lounge/, 'lounge'], [/boxer/, 'boxer'], [/retro/, 'retro'], [/contrast/, 'contrast'], [/zip pocket/, 'zip-pocket'], [/side stripe/, 'side-stripe'], [/three stripe|3 stripe/, 'three-stripe']];
const SYN_TOKENS = new Set(SYN.map(x => x[1]));
const FAMILY = new Set(['jeans', 'chinos', 'sweatpants', 'joggers', 'track', 'trousers', 'jorts', 'pants', 'shorts', 'tee', 'hoodie', 'jacket', 'cap', 'shirt', 'polo', 'tank', 'vest', 'coat', 'dress', 'skirt', 'leggings', 'bra', 'cami', 'bikini', 'swimsuit', 'bodysuit', 'briefs']);
const SILHOUETTE = new Set(['flared', 'skinny', 'slim', 'straight', 'wide', 'baggy', 'balloon', 'relaxed', 'tapered', 'cropped', 'oversized', 'boxy', 'long']);
const SAME = { joggers: 'sweatpants', sweat: 'sweatpants', jogger: 'sweatpants', jean: 'jeans', chino: 'chinos', trouser: 'trousers', 'wide-leg': 'wide', 'zip-pocket': 'zip', 'side-stripe': 'stripe', 'three-stripe': 'stripe', 'curved-hem': 'curved', 'split-hem': 'split', 'contrast-panel': 'paneled', 'elastic-waist': 'elastic-waist', 'v-waist': 'v-waist', 'double-knee': 'double-knee', 'five-pocket': 'five-pocket', 'six-panel': 'six-panel', 'training': 'running', 'basketball': 'mesh', 'crew': 'crewneck' };
const PLAIN = new Set(['classic', 'the', 'and', 'with', 'top', 'cut', 'leg', 'hem', 'waist']);
// the concept's words as the tokens the sketches are scored on
// `strong` is the part of the words that decides the family (the name, the silhouette and the fabric): a ripstop pocket lining in the description does not make a twill pant a track pant
export function conceptTokens(words = '', strong = null) {
  const t = String(words).toLowerCase(), st = strong == null ? t : String(strong).toLowerCase(), out = new Set();
  for (const [re, tok] of SYN) if (FAMILY.has(tok) ? re.test(st) : re.test(t)) out.add(tok);
  // a word the rules above govern (work, wide, cargo…) only counts through its rule, so "works for rain" is not workwear
  for (const w of t.split(/[^a-z-]+/)) { const k = SAME[w] || w; if (w.length > 3 && !COMMON.has(w) && !SYN_TOKENS.has(k)) out.add(k); }
  return out;
}
const labelTokens = label => label.toLowerCase().split(/\s+/).map(w => SAME[w] || w).filter(w => w && !PLAIN.has(w));
// [template, words in the concept that call for it, fits it suits]: strong hints, on top of the scoring
const TEMPLATE_PICK = [
  ['tee-raglan', /raglan/], ['tee-vneck', /v[- ]?neck/], ['tee-boxy', /boxy|crop/, ['boxy']], ['tee-oversized', /oversiz/, ['oversized', 'relaxed', 'wide']], ['tee-classic'],
  ['ls-crew'],
  ['crew-raglan', /raglan/], ['crew-heavy', /heavy|boxy|oversiz/, ['boxy', 'oversized', 'wide']], ['crew-classic'],
  ['hood-boxy', /boxy|oversiz|crop/, ['boxy', 'oversized', 'relaxed', 'wide']], ['hood-classic'],
  ['zip-cropped', /crop|boxy/, ['boxy']], ['zip-classic'],
  ['jk-bomber', /bomber|varsity|ma-?1/], ['jk-track', /track|windbreaker|anorak/], ['jk-trucker', /trucker|denim jacket|chore|overshirt|work jacket|collar/], ['jk-funnel', /funnel|mock neck|fleece/], ['jk-zip'],
  ['pt-jogger', /jogger|sweatpant|track pant|fleece/], ['pt-jean', /jean|denim|five[- ]pocket|5[- ]pocket/], ['pt-cargo', /cargo/], ['pt-pleat', /pleat|trouser|tailored/], ['pt-wide', /wide/, ['wide']], ['pt-chino'],
  ['sh-denim', /denim|jort/], ['sh-cargo', /cargo/], ['sh-pleat', /pleat/], ['sh-chino', /chino|twill|walk/], ['sh-sweat'],
  ['cap-6panel']
];
export const templatesFor = style => FLAT_TEMPLATES.filter(t => t.style === style).map(t => ({ id: t.id, label: t.label }));
// every sketch of the style with its score against the concept's words, best first
export function rankTemplates(style, fit = 'regular', words = '', strong = null) {
  const all = FLAT_TEMPLATES.filter(t => t.style === style); if (!all.length) return [];
  const said = conceptTokens(words, strong), hints = TEMPLATE_PICK.filter(([id]) => all.some(t => t.id === id)), saidFamily = [...said].find(w => FAMILY.has(w) && !['pants', 'shorts'].includes(w));
  return all.map((t, i) => {
    let score = 0; const why = [];
    const h = hints.find(([id]) => id === t.id); if (h) { if (h[1] && h[1].test(String(words).toLowerCase())) { score += 4; why.push('named'); } if (h[2] && h[2].includes(fit)) { score += 1; why.push('fit'); } if (!h[1] && !h[2]) score += .5; }
    for (const w of labelTokens(t.label)) {
      if (FAMILY.has(w)) { if (['pants', 'shorts'].includes(w)) continue; if (said.has(w)) { score += 2; why.push(w); } else if (saidFamily) { score -= 3; why.push('not ' + w); } continue; }
      if (said.has(w)) { score += SILHOUETTE.has(w) ? 3 : 4; why.push(w); } else { score -= 2; why.push('no ' + w); }
    }
    return { id: t.id, label: t.label, score, why, order: i };
  }).sort((a, b) => b.score - a.score || a.order - b.order);
}
// the sketches worth putting to the vision model: the best few, and any the words do not argue against
export const candidateTemplates = ranked => ranked.filter((t, i) => i < 4 || t.score >= 0).slice(0, 10);
export function defaultTemplate(style, fit = 'regular', words = '', strong = null) {
  const own = TEMPLATE_PICK.filter(([id]) => FLAT_TEMPLATES.some(t => t.id === id && t.style === style)), all = FLAT_TEMPLATES.filter(t => t.style === style); if (!all.length) return null;
  const ranked = rankTemplates(style, fit, words, strong);
  // nothing in the words says anything: the style's own default
  if (ranked[0] && ranked[0].score <= .5 && !ranked[0].why.some(w => !/^(no |not )/.test(w))) return (own.find(([, , fits]) => fits && fits.includes(fit)) || own.find(([, re, fits]) => !re && !fits) || own[0] || [all[0].id])[0];
  return ranked[0].id;
}
const COMMON = new Set(['with', 'from', 'shirt', 'tee', 'pants', 'shorts', 'jacket', 'dress', 'skirt', 'vest', 'coat', 'polo', 'tank', 'hoodie', 'classic', 'regular', 'that', 'this', 'line', 'future', 'basics', 'cotton', 'jersey', 'fleece', 'twill', 'piece']);
// a sketch's own proportions: a cropped tee, a maxi dress or a long short is drawn shorter or longer than the usual sketch of its style, so a
// piece drawn from it starts that much shorter or longer than the style's standard (the sketches are stylised, so the comparison is with the
// style's middle sketch, not with real inches), and the drawing is not stretched back to the standard
// a style's usual sketch proportion is the middle of its sketches' (below); a tee's is held where the library set it. Three jerseys measured to
// a panel line (scripts/flat-templates/chest-fixes.tsv) had stood at the top of the tees; corrected, they moved the middle enough to make nine
// tees nobody re-measured about 3 in longer. (The vests', the camis' and the dresses' moved because most of their sketches were measured wrong.)
const REF = { tee: 1.66 };
const refRatio = style => { if (!(style in REF)) { const r = FLAT_TEMPLATES.filter(t => t.style === style && t.views.front.ratio).map(t => t.views.front.measuredRatio ?? t.views.front.ratio).sort((a, b) => a - b); REF[style] = r.length ? r[Math.floor(r.length / 2)] : null; } return REF[style]; };
// asDrawn: the sketch's ratio as the pack measured it, which is what the drawing is laid over inches by (drawingOf), so a correction to the
// length a sketch suggests never moves what is already placed on it
// The sketch's own legs (trousers and shorts): read off its front drawing, at the piece's scale (the drawing is scaled by its waist), in
// inches laid flat: the hip across the front, and each leg on its own at the thigh (1½ in below the crotch), the knee and the hem. A sketch is
// drawn by hand: its widths are not measurements (most are drawn slimmer at the hip than a body is), but its proportions are the design: a leg
// that runs straight, tapers or widens. → { hip, thigh, knee, hem } or null (a skirt, or a sketch with no outline)
export function drawnLegs(p, size = p.size || 'M') {
  const S = STYLES[p.style]; if (!S || S.kind !== 'bottom' || S.skirt) return null;
  const d = drawingOf(p, 'front', size), clip = d?.v?.clip; if (!Array.isArray(clip) || clip.length < 6) return null;
  const m = measurementsFor(p, size), wb = m.waistband || 1.5, H = m.rise + m.inseam;
  const at = yIn => { const y = d.oy + yIn * d.sy, xs = []; for (let i = 0; i < clip.length; i++) { const [x1, y1] = clip[i], [x2, y2] = clip[(i + 1) % clip.length]; if ((y1 <= y) !== (y2 <= y)) xs.push(x1 + (y - y1) / (y2 - y1) * (x2 - x1)); }
    xs.sort((a, b) => a - b); const out = []; for (let i = 0; i + 1 < xs.length; i += 2) out.push([(xs[i] - d.ox) / d.sx, (xs[i + 1] - d.ox) / d.sx]); return out; };
  const leg = yIn => { const q = at(yIn).filter(s => s[0] < -.2).sort((a, b) => a[0] - b[0])[0]; const w = q ? Math.min(q[1], 0) - q[0] : 0; return w > .5 ? r8(w) : null; };
  // the hem where the drawing ends (a sketch is drawn to its own length; the measurements may make the piece longer or shorter), read 2 in
  // above it: a hem is often drawn on a slant
  const bottom = Math.min(H, (Math.max(...clip.map(q => q[1])) - d.oy) / d.sy), inseam = bottom - m.rise;
  const hip = at(wb + Math.min(7.5, (m.rise - wb) * .7)).reduce((a, s) => a + s[1] - s[0], 0), thigh = leg(m.rise + 1.5), hem = leg(bottom - 2), knee = inseam > 14 ? leg(m.rise + inseam * .48) : null;
  return thigh && hem ? { hip: r8(hip), thigh, knee, hem } : null;
}
// a leg opening and a knee as the sketch draws them: its hem (and knee) in proportion to its thigh, on the pattern's own thigh (about 0.46 of
// the hip across one front leg, as the pattern drafts it), so a straight sketch makes a straight leg and a slim one a slim leg
export function legsFromDrawing(p, size = p.size || 'M') {
  const L = drawnLegs(p, size); if (!L) return null; const m = measurementsFor(p, size), thigh = m.hip * .46, c = (v, a, b) => Math.min(Math.max(v, a), b);
  // a sketch drawn fuller than the body (relaxed joggers, running shorts) is cut as full: the hip raised to what the sketch shows across the hip
  // or through the thigh, whichever is fuller (the pattern is about 0.95 of the hip across the front, and 0.465 of it through one thigh), by
  // at most a fifth; a sketch drawn slimmer than the body keeps the measurement (a sketch is drawn slim)
  const room = Math.max(L.hip / (m.hip * .953), L.thigh / (m.hip * .465)), hip = room > 1.05 ? r8(Math.max(m.hip, Math.min(m.hip * room, m.hip * 1.2, L.hip / .953 * 1.04))) : null;
  return { legOpening: r8(c((hip || m.hip) * .46 * L.hem / L.thigh / .9, 4.5, 16)), kneeRatio: L.knee ? Math.round(c(L.knee / L.hem, .65, 1.7) * 100) / 100 : null, hip, drawn: L };
}
// a skirt's hem against its hip, read off its front drawing (30% and 96% of the way down): 1 is straight, about 1.2 an A-line. null when the
// sketch draws no outline, or draws something under it (a skort's shorts) that makes the hem read narrower than its hip
export function skirtFlare(p) {
  const S = STYLES[p.style]; if (!S?.skirt) return null; const t = templateOf(p), v = t?.views?.front, c = v?.clip;
  if (!Array.isArray(c) || c.length < 6 || !(v.hemY > v.topY)) return null; const H = v.hemY - v.topY;
  const across = y => { const xs = []; for (let i = 0; i < c.length; i++) { const [x1, y1] = c[i], [x2, y2] = c[(i + 1) % c.length]; if ((y1 <= y) !== (y2 <= y)) xs.push(x1 + (y - y1) / (y2 - y1) * (x2 - x1)); } return xs.length ? Math.max(...xs) - Math.min(...xs) : null; };
  const hip = across(v.topY + H * .3), hem = across(v.hemY - H * .04), r = hip && hem ? hem / hip : null;
  return r && r >= .9 ? Math.round(Math.min(r, 2.2) * 100) / 100 : null;
}
// the legs of a pair of trousers or shorts made as its sketch draws them (Follow the drawing on the Pattern page); the rest is kept
export function followDrawing(p) {
  const f = legsFromDrawing(p, 'M'); if (!f) return p;
  return { ...p, m: { ...p.m, legOpening: f.legOpening, ...(f.hip && !(p.m?.hip > f.hip) ? { hip: f.hip, ...(p.m?.thigh ? { thigh: r8(p.m.thigh * f.hip / p.m.hip) } : {}) } : {}) }, options: { ...(p.options || {}), legsDrawn: true, ...(f.kneeRatio ? { kneeRatio: f.kneeRatio } : {}) } }; // a fuller sketch: the thigh fuller with the hip
}
// A bodysuit's or a dress's body as its sketch draws it: the side seam from the underarm to the hem (a bodysuit: on round the leg to the
// crotch), read off the sketch's outline at 11 heights and given as each width against the width just below the bust, so a fitted body, an
// A-line or a column comes out as drawn, whatever the pack's chest line read. [[f, r]…]: f from the underarm (0) to the hem (1), r the half
// width over the half chest. Each kept within what a body can be; a sketch with no outline gives its style's usual body
export const BODY_STYLES = ['bodysuit', 'swimsuit', 'dress', 'cami'];
const BODY_DEFAULT = {
  bodysuit: [[0, 1], [.1, 1], [.2, .96], [.3, .98], [.4, 1.06], [.5, 1.13], [.6, .9], [.7, .55], [.8, .38], [.9, .28], [1, .22]],
  dress: [[0, 1], [.1, .98], [.2, .92], [.3, .96], [.4, 1.04], [.5, 1.08], [.6, 1.1], [.7, 1.12], [.8, 1.14], [.9, 1.16], [1, 1.18]],
  cami: [[0, 1], [.1, 1], [.2, 1], [.3, 1.01], [.4, 1.02], [.5, 1.03], [.6, 1.04], [.7, 1.05], [.8, 1.06], [.9, 1.07], [1, 1.08]],
};
BODY_DEFAULT.swimsuit = BODY_DEFAULT.bodysuit;
const BODY_BOUNDS = { // [up to f, low, high]
  bodysuit: [[.15, .9, 1.12], [.4, .85, 1.15], [.6, .9, 1.2], [1, .14, 1.2]],
  dress: [[.15, .85, 1.12], [.35, .8, 1.12], [.55, .92, 1.35], [1, .9, 2.2]],
  cami: [[.15, .85, 1.15], [.5, .8, 1.4], [1, .8, 1.8]],
};
BODY_BOUNDS.swimsuit = BODY_BOUNDS.bodysuit;
const BODY = {};
export function bodyProfile(style, templateId) {
  if (!BODY_STYLES.includes(style)) return null; const key = `${style}:${templateId}`; if (key in BODY) return BODY[key];
  const t = FLAT_TEMPLATES.find(x => x.id === templateId && x.style === style), v = t?.views?.front, B = STYLES[style].base;
  let out = BODY_DEFAULT[style];
  if (Array.isArray(v?.clip) && v.hemY > v.hpsY && v.chest > 0) {
    const H = v.hemY - v.hpsY, ua = (B.armhole + 1.25) / B.length, at = f => { const y = v.hpsY + H * (ua + (1 - ua) * f), sp = spanAt(v.clip, y, v.cf); return sp ? Math.max(v.cf - sp[0], sp[1] - v.cf) : null; };
    // a dress's hem read just above its rounded corners; a long sleeve hangs against the body to about the hip, so there the style's usual
    // body is kept and below it the sketch's widths are taken against its chest line
    const bust = [.1, .15, .2, .25].map(at).filter(Boolean), mn = Math.min(...bust); // the bust: the widest of these that a short sleeve is not part of
    const long = /long[- ]sleeve/.test(`${t.id} ${t.label}`.toLowerCase()), ref = long ? v.chest / 2 : bust.length ? Math.max(...bust.filter(w => w <= mn * 1.15)) : null;
    const raw = Array.from({ length: 11 }, (_, i) => [i / 10, at(i === 10 && (style === 'dress' || style === 'cami') ? .95 : i / 10)]);
    if (ref && raw.every(([, w]) => w)) {
      const lim = f => BODY_BOUNDS[style].find(([u]) => f <= u + 1e-9);
      out = raw.map(([f, w], i) => { const [, lo, hi] = lim(f); return [f, f === 0 ? 1 : long && f <= .5 ? BODY_DEFAULT[style][i][1] : Math.round(Math.min(Math.max(w / ref, lo), hi) * 100) / 100]; });
    }
  }
  return (BODY[key] = out);
}
// sleeves a bodysuit's or a dress's sketch draws (its style is sleeveless at the start): a long sleeve, a tee's, a cap
// (by the sketch's name; the models' read of it wins when it saw none: a cap sleeve is then cut in one with the body)
function drawnSleeve(t) {
  const n = `${t.id} ${t.label}`.toLowerCase(); if (!BODY_STYLES.includes(t.style) || /sleeveless/.test(n) || TEMPLATE_CONSTRUCTION[t.id]?.sleeve === 'none') return null;
  return /long[- ]sleeve/.test(n) ? { sleeve: 23, sleeveOpening: 4 } : /cap[- ]sleeve/.test(n) ? { sleeve: 3, sleeveOpening: 6.5 } : /\btee\b|t-shirt|short[- ]sleeve/.test(n) ? { sleeve: 6.5, sleeveOpening: 5.5 } : null;
}
// a sleeve the sketch's name gives against its style's: a long-sleeve polo or tee (the style is short-sleeved) gets a long sleeve and a rib
// cuff, and so does a sweatshirt drawn on a polo's collar (a rugby, a henley, a johnny collar); a short-sleeve one of a long-sleeved style a
// short sleeve
function namedSleeve(t, base) {
  const n = `${t.id} ${t.label}`.toLowerCase();
  if (base.sleeve > 0 && base.sleeve <= 12 && /long[- ]sleeve|sweatshirt/.test(n)) return { sleeve: 24.5, sleeveOpening: 4, cuffRib: Math.max(base.cuffRib || 0, 2.5) };
  if (base.sleeve > 12 && /short[- ]sleeve/.test(n)) return { sleeve: 9, sleeveOpening: 7, cuffRib: 0 };
  return null;
}
let FITTING = false; // fitting a sketch reads its drawing, and drawing a sketch fits it: once round is enough
export function fitToTemplate(p, asDrawn = false) {
  const t = templateOf(p), v = t?.views?.front, S = STYLES[p.style], ref = refRatio(p.style), base = defaultParams(p.style, p.fit, p.options)?.m; if (!v?.ratio || !S || !ref || !base) return p;
  let k = Math.min(Math.max((asDrawn ? v.measuredRatio ?? v.ratio : v.ratio) / ref, .45), 2.4); if (Math.abs(k - 1) < .08) k = 1;
  // the length the sketch suggests is trusted as far as the sketch says it is meant to go: a sketch's proportions are drawn by hand, and a
  // hem read in the wrong place made a T-shirt dress 20 in and a blazer 49 in long. A cropped sketch may shorten the piece, a long one
  // lengthen it; any other moves it at most about a tenth (the measurements can always be typed). The drawing itself is not moved (asDrawn)
  if (!asDrawn) { const n = `${t.id} ${t.label}`.toLowerCase(), mini = /\bmini\b/.test(n) && ['dress', 'skirt'].includes(p.style), crop = !mini && p.style !== 'bikini' && /crop|super|mini|micro|bralette|tube|bandeau/.test(n), long = /long|maxi|midi|gown|parka|overcoat|trench|duster|tunic/.test(n);
    const maxi = ['dress', 'skirt'].includes(p.style) && /maxi|gown/.test(n), midi = ['dress', 'skirt'].includes(p.style) && /midi/.test(n);
    k = mini ? Math.min(Math.max(k, .82), .9) : maxi ? Math.min(Math.max(k, 1.35), 1.6) : midi ? Math.min(Math.max(k, 1.1), 1.3) : Math.min(Math.max(k, crop ? .68 : long ? 1.02 : .92), crop ? .97 : long ? 1.7 : 1.1); } // a mini dress or skirt: above the knee, not cropped; a midi to mid-calf, a maxi or a gown to the ankle
  const m = { ...p.m };
  if (S.kind === 'top' && base.length) m.length = r8(base.length * k);
  else if (S.kind === 'bottom' && S.skirt) m.length = r8(base.length * k);
  else if (S.kind === 'bottom') m.inseam = r8(Math.max(1, (base.rise + base.inseam) * k - (m.rise || base.rise)));
  // a pair of trousers or shorts takes its sketch's legs: a straight sketch is not cut tapered, nor a wide one narrow
  // a top takes the widths and the sleeve its sketch draws (traced off it: scripts/pattern-read-proportions.mjs): its shoulder, armhole, sleeve
  // length and opening from the style's own plus the sketch's change, and the angle its sleeve is drawn at. Picking another sketch sets them again
  if (!asDrawn && S.kind === 'top') {
    const tp = TEMPLATE_PROPORTIONS[t.id] || {}, { sleeveAngle, ...o } = p.options || {}, b0 = { ...base, ...(base.sleeve === 0 ? drawnSleeve(t) || {} : namedSleeve(t, base) || {}) };
    if (b0.cuffRib !== base.cuffRib) m.cuffRib = b0.cuffRib;
    for (const k of ['shoulder', 'armhole', 'sleeve', 'sleeveOpening']) if (k in b0) m[k] = r8(b0[k] + (/^sleeve/.test(k) && !b0.sleeve ? 0 : tp[k] || 0)); // no sleeve at the start: none traced
    return { ...p, m, options: { ...o, ...(Number.isFinite(tp.sleeveAngle) && m.sleeve > 0 ? { sleeveAngle: tp.sleeveAngle } : {}) } };
  }
  // a skirt's sweep as its sketch draws it: its hem against its hip (a flared skirt is drawn flared as far as it is meant to be, an A-line
  // a little, a pencil skirt straight); never narrower than the hip, as the skirt has to walk
  if (!asDrawn && S.kind === 'bottom' && S.skirt) { const r = skirtFlare(p); if (r) return { ...p, m: { ...m, sweep: r8(Math.max(m.hip, m.hip * r)) }, options: { ...(p.options || {}), sweepDrawn: true } }; }
  if (!asDrawn && !FITTING && S.kind === 'bottom' && !S.skirt) { FITTING = true; try { const f = { ...p, m }, g = followDrawing(f); return g; } finally { FITTING = false; } }
  return { ...p, m };
}
// the sketch a piece is drawn from: the one it names, or its style's default; 'none' is the simple outline
export function templateOf(p) {
  if (p.template === 'none') return null;
  return FLAT_TEMPLATES.find(t => t.id === p.template && t.style === p.style) || FLAT_TEMPLATES.find(t => t.id === defaultTemplate(p.style, p.fit)) || null;
}
// how a sketch's view lines up with the piece: its origin (the HPS on the centre line, the top of the waistband, the brim seam) and its
// scale across (chest or waist) and down (length: at the start within 12% of the scale across, as the sketch was drawn; then following the length), in
// sketch units an inch; box is the view in inches
// where a horizontal line at y crosses a closed outline: the stretch of it that holds x, or null
function spanAt(poly, y, x) {
  if (!Array.isArray(poly) || poly.length < 3) return null; const xs = [];
  for (let i = 0; i < poly.length; i++) { const [x1, y1] = poly[i], [x2, y2] = poly[(i + 1) % poly.length]; if ((y1 <= y) !== (y2 <= y)) xs.push(x1 + (y - y1) / (y2 - y1) * (x2 - x1)); }
  xs.sort((a, b) => a - b); for (let i = 0; i + 1 < xs.length; i += 2) if (xs[i] <= x && x <= xs[i + 1]) return [xs[i], xs[i + 1]];
  return null;
}
export function drawingOf(p, view = 'front', size = p.size || 'M') {
  const t = templateOf(p), v = t?.views[view]; if (!v) return null;
  const m = measurementsFor(p, size), kind = STYLES[p.style].kind, clamp = (a, x) => Math.min(Math.max(a, x * .88), x * 1.12);
  // how tall the sketch is drawn. A piece starts either at its style's usual measurements or fitted to the sketch's own proportions
  // (fitToTemplate); at either start the height follows the width within 12%, as the sketch was drawn. A length moved from that start
  // (the recipe's Fit it together, a measurement typed in) then stretches the drawing that way only, so a shorter body looks shorter.
  const crop = kind === 'top' ? Math.max(0, Number(p.crop) || 0) : 0; // a body cut shorter: drawn at its full length, then the cut taken out (renderSvg)
  const lenOf = q => (kind === 'top' ? q.length : STYLES[p.style].skirt ? q.length : q.rise + q.inseam), d0 = { ...defaultParams(p.style, p.fit, { ...(p.options || {}), ...(crop ? { cropped: false } : {}) }), template: p.template, size };
  const H = kind === 'top' ? v.hemY - v.hpsY : v.hemY - v.topY, W = kind === 'top' ? v.chest : v.waist, wOf = q => (kind === 'top' ? q.chest : q.waist);
  let sx, sy, oy;
  if (kind === 'top' || kind === 'bottom') {
    const L = lenOf(m) + crop, starts = [measurementsFor(d0, size), measurementsFor(fitToTemplate(d0, true), size), measurementsFor(fitToTemplate(d0), size)].filter(q => lenOf(q) > 0);
    const ref = starts.sort((a, b) => Math.abs(Math.log(lenOf(a) / L)) - Math.abs(Math.log(lenOf(b) / L)))[0];
    sx = W / wOf(m); oy = kind === 'top' ? v.hpsY : v.topY;
    sy = ref && L > 0 ? clamp(H / lenOf(ref), W / wOf(ref)) * lenOf(ref) / L : clamp(H / L, sx);
    sy = Math.min(Math.max(sy, sx * .6), sx * 1.7);
  }
  else { sx = v.width / m.crownWidth; oy = v.seamY; sy = sx; }
  if (!(sx > 0 && sy > 0)) return null;
  const [bx, by, bw, bh] = v.box;
  // the cut: a band of the body above the hem band (its rib, or about an inch and a quarter of hem) is taken out and the hem moved up.
  // Long sleeves hang beside the body and keep their length, so only the body's width is cut; short sleeves end above it, so all of it is
  let cut = null, vb = v.box;
  if (crop && v.hemY) {
    const h = crop * sy, band = Math.max(m.hemRib || 0, 1.25) * sy, longSleeve = (m.sleeve || 0) > 14;
    // the body's own width, read off the sketch's outline across the hem band (the sleeves hang apart from it there), within reason of the chest
    const sp = spanAt(v.clip, v.hemY - band / 2, v.cf), lo = v.chest / 2 * .85, hi = v.chest / 2 * 1.15;
    const w = sp ? Math.max(v.cf - sp[0], sp[1] - v.cf) + 1.5 : 0, half = w && w <= hi ? Math.max(w, lo) : v.chest / 2; // wider: the sleeves touch the body there
    cut = { y: v.hemY - band - h, h, half: longSleeve ? half : Infinity };
    if (!longSleeve) vb = [bx, by, bw, bh - h];
  }
  return { t, v, sx, sy, ox: v.cf, oy, cut, vb, box: { x0: (bx - v.cf) / sx, y0: (by - oy) / sy, x1: (bx + bw - v.cf) / sx, y1: (by + vb[3] - oy) / sy } };
}
// What is drawn on the sketch (colour blocks, stitch lines, cover-ups, redrawn areas, parts, details) is kept in inches, but it belongs to the
// drawing: when the piece's measurements change how the sketch is laid over inches (a length typed in, the sketch picked again, the fit),
// each one is moved and sized so it stays on the same part of the drawing. Graphics (placements) keep their inches: those are the spec.
export function remapEdits(edits, from, to, size = 'M') {
  if (!Array.isArray(edits) || !edits.length) return edits || [];
  const maps = {};
  for (const view of ['front', 'back']) {
    const a = drawingOf(from, view, size), b = drawingOf(to, view, size);
    if (!a || !b || a.t.id !== b.t.id || (Math.abs(a.sx - b.sx) < 1e-9 && Math.abs(a.sy - b.sy) < 1e-9 && Math.abs(a.oy - b.oy) < 1e-9)) continue;
    maps[view] = { f: ([x, y]) => [Math.round((x * a.sx / b.sx) * 1000) / 1000, Math.round(((y * a.sy + a.oy - b.oy) / b.sy) * 1000) / 1000], kx: a.sx / b.sx, ky: a.sy / b.sy };
  }
  if (!Object.keys(maps).length) return edits;
  return edits.map(e => { const m = maps[e.view]; if (!m) return e; const o = { ...e };
    if (Array.isArray(e.pts)) o.pts = e.pts.map(m.f);
    if (Number.isFinite(e.x) && Number.isFinite(e.y)) { [o.x, o.y] = m.f([e.x, e.y]); if (Number.isFinite(e.w)) o.w = Math.round(e.w * m.kx * 1000) / 1000; if (Number.isFinite(e.h)) o.h = Math.round(e.h * m.ky * 1000) / 1000; }
    return o; });
}
export function defaultParams(style, fit = 'regular', options = {}) {
  const S = STYLES[style]; if (!S) return null;
  const m = { ...S.base }, mod = (S.kind === 'top' ? FIT_TOP : S.kind === 'bottom' ? FIT_BOTTOM : {})[fit] || {};
  for (const [k, v] of Object.entries(mod)) if (typeof v === 'number' && k in m) m[k] = r8(m[k] + v);
  if (S.kind === 'top' && options.cropped) m.length = r8(m.length - 4);
  if (S.kind === 'top' && options.rib === false) { m.hemRib = 0; if (style !== 'longsleeve') m.cuffRib = 0; }
  return { style, fit, size: 'M', m, options: { drop: Boolean(mod.drop), pleats: 0, chestPocket: false, noPocket: false, drawcord: Boolean(S.hood), ...options, ...(mod.drop ? { drop: true } : {}) } };
}
// the measurements of one size, graded from the sample size (M)
export function measurementsFor(p, size = 'M') {
  const S = STYLES[p.style], step = SIZES.indexOf(size) - SIZES.indexOf('M'), out = {};
  for (const [k, v] of Object.entries(p.m)) out[k] = v === 0 ? 0 : r8(v + (S.oneSize ? 0 : (S.grade[k] || 0) * step)); // what a piece has none of (a tank's sleeve) it has none of in every size
  return out;
}
export function pomTable(p) {
  const S = STYLES[p.style], sizes = S.oneSize ? ['One size'] : SIZES;
  return Object.keys(p.m).filter(k => !(['hemRib', 'cuffRib', 'neckRib', 'sleeve', 'sleeveOpening'].includes(k) && !p.m[k])).map((k, i) => ({
    code: String.fromCharCode(65 + i), key: k, name: necklinePomName(p.neckline, k) || pomName(p.style, k), tolerance: p.m[k] >= 10 ? .5 : p.m[k] >= 3 ? .25 : .125,
    values: sizes.map(s => ({ size: s, value: S.oneSize ? p.m[k] : measurementsFor(p, s)[k] }))
  }));
}

// ---- the drawing ----
const cubic = (a, c1, c2, b, n = 10) => Array.from({ length: n + 1 }, (_, i) => { const t = i / n, u = 1 - t; return [u * u * u * a[0] + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t * t * t * b[0], u * u * u * a[1] + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t * t * t * b[1]]; });
const mirror = pts => pts.map(([x, y]) => [-x, y]);
const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k];
// → { outline, parts: [{d, kind}], regions: {name: polygon}, keepouts: [{name, poly, why, level}], anchor, bounds, pom: [{key, from, to}] }
export function geometry(p, view = 'front', size = p.size || 'M', { side = null } = {}) { // side: one side of a cup alone ('front' | 'back'), where its sides are drawn together
  const S = STYLES[p.style], m = measurementsFor(p, size), o = p.options || {};
  if (S.kind === 'top') return topGeom(S, m, o, view);
  if (S.kind === 'bottom') return bottomGeom(S, m, o, view);
  if (S.kind === 'cap') return capGeom(m, view);
  if (S.kind === 'beanie') return beanieGeom(m, view);
  if (S.kind === 'goods') return goodsGeom(S.goods, m, view, { side });
  return toteGeom(m, view);
}
function topGeom(S, m, o, view) {
  const half = m.chest / 2, nw = m.neckWidth / 2, drop = o.drop ? 2.25 : 0, sh = Math.max(m.shoulder / 2, nw + 2), slope = o.drop ? .75 : 1.25;
  const nd = view === 'back' ? m.neckDropBack : m.neckDropFront, L = m.length;
  const SP = [sh, slope], long = m.sleeve > 12, th = (long ? 62 : 24) * Math.PI / 180, dir = [Math.cos(th), Math.sin(th)], nrm = [-Math.sin(th), Math.cos(th)];
  const ST = add(SP, dir, m.sleeve), SB = add(ST, nrm, m.sleeveOpening), UA = [half, slope + m.armhole + drop * .3];
  // the outline as one closed polygon: left hem, up the left side, the left sleeve, the left shoulder, the neckline, the right shoulder, the right sleeve, down to the right hem
  const poly = [[-half, L], [-UA[0], UA[1]], [-SB[0], SB[1]], [-ST[0], ST[1]], [-SP[0], SP[1]], [-nw, 0], ...mirror(cubic([nw, 0], [nw, nd * .65], [nw * .55, nd], [0, nd])).slice(1), ...cubic([0, nd], [nw * .55, nd], [nw, nd * .65], [nw, 0]).slice(1), SP, ST, SB, UA, [half, L]];
  const bodyPoly = [[-half, L], [-UA[0], UA[1]], [-SP[0], SP[1]], [-nw, 0], ...mirror(cubic([nw, 0], [nw, nd * .65], [nw * .55, nd], [0, nd])).slice(1), ...cubic([0, nd], [nw * .55, nd], [nw, nd * .65], [nw, 0]).slice(1), SP, UA, [half, L]];
  const sleeveR = [SP, ST, SB, UA], sleeveL = mirror(sleeveR);
  const parts = [], keepouts = [], P = pts => 'M' + pts.map(q => q.map(n => +n.toFixed(3)).join(' ')).join(' L');
  const seam = (pts, kind = 'seam') => parts.push({ d: P(pts), kind });
  // the hood lies behind the neck (drawn first, under the body)
  if (S.hood) {
    if (view === 'front') { parts.push({ d: P([[-nw - 1, .4], ...cubic([-nw - 1, .4], [-nw - 3.2, -5], [-nw - 1.8, -11], [0, -11.5]).slice(1), ...cubic([0, -11.5], [nw + 1.8, -11], [nw + 3.2, -5], [nw + 1, .4]).slice(1)]), kind: 'under' }); parts.push({ d: P([[-nw + .2, .3], ...cubic([-nw + .2, .3], [-nw - .4, -4.5], [-nw * .55, -8.6], [0, -8.8]).slice(1), ...cubic([0, -8.8], [nw * .55, -8.6], [nw + .4, -4.5], [nw - .2, .3]).slice(1)]), kind: 'seam' }); }
    else parts.push({ d: P([[-nw - .8, .3], ...cubic([-nw - .8, .3], [-nw - 2.6, -6], [-nw - 1.2, -12], [0, -12.6]).slice(1), ...cubic([0, -12.6], [nw + 1.2, -12], [nw + 2.6, -6], [nw + .8, .3]).slice(1)]), kind: 'under' }), seam([[0, -12.6], [0, .3]], 'seam');
  }
  parts.push({ d: P(poly) + ' Z', kind: 'outline' });
  seam([SP, UA]); seam([[-SP[0], SP[1]], [-UA[0], UA[1]]]);
  // neck rib, hem and cuffs
  if (m.neckRib && !S.hood) { const k = m.neckRib, a = add([nw, 0], [SP[0] - nw, SP[1]], k / Math.hypot(SP[0] - nw, SP[1])); seam(cubic([-a[0], a[1]], [-a[0], nd * .7 + k], [-nw * .55 - k * .3, nd + k], [0, nd + k]), 'seam'); seam(cubic([0, nd + k], [nw * .55 + k * .3, nd + k], [a[0], nd * .7 + k], a), 'seam'); }
  if (m.hemRib) { seam([[-half, L - m.hemRib], [half, L - m.hemRib]]); for (let x = -half + .5; x < half; x += .5) parts.push({ d: P([[x, L - m.hemRib + .2], [x, L - .2]]), kind: 'rib' }); }
  else seam([[-half + .1, L - .75], [half - .1, L - .75]], 'stitch');
  for (const sg of [1, -1]) {
    const st = [ST[0] * sg, ST[1]], sb = [SB[0] * sg, SB[1]], d = [dir[0] * sg, dir[1]];
    if (m.cuffRib) { const a = add(st, d, -m.cuffRib), b = add(sb, d, -m.cuffRib); seam([a, b]); for (let i = 1; i < 8; i++) { const q = add(a, [sb[0] - st[0], sb[1] - st[1]], i / 8); parts.push({ d: P([add(q, d, .15), add(q, d, m.cuffRib - .15)]), kind: 'rib' }); } keepouts.push({ name: 'the cuff rib', poly: [a, st, sb, b], why: 'cuff', level: 'fail' }); }
    else seam([add(st, d, -.75), add(sb, d, -.75)], 'stitch');
  }
  if (view === 'front') {
    if (S.zip) { seam([[-.12, S.hood ? 0 : nd], [-.12, L]], 'seam'); seam([[.12, S.hood ? 0 : nd], [.12, L]], 'seam'); for (let y = (S.hood ? 0 : nd) + .3; y < L - .2; y += .3) parts.push({ d: P([[-.12, y], [.12, y]]), kind: 'rib' }); parts.push({ d: P([[-.35, (S.hood ? 0 : nd) + .3], [.35, (S.hood ? 0 : nd) + .3], [.35, (S.hood ? 0 : nd) + 1.6], [-.35, (S.hood ? 0 : nd) + 1.6]]) + ' Z', kind: 'seam' }); keepouts.push({ name: 'the zip', poly: [[-.75, 0], [.75, 0], [.75, L], [-.75, L]], why: 'zip', level: 'fail' }); }
    if (S.hood && o.drawcord !== false) for (const sg of [1, -1]) { const x = sg * 1.4; parts.push({ d: `M${x} ${nd - .2} m-.18 0 a.18 .18 0 1 0 .36 0 a.18 .18 0 1 0 -.36 0`, kind: 'seam' }); parts.push({ d: P([[x, nd - .2], [x + sg * .3, nd + 9]]), kind: 'cord' }); parts.push({ d: P([[x + sg * .3 - .14, nd + 9], [x + sg * .3 + .14, nd + 9], [x + sg * .3 + .14, nd + 10.2], [x + sg * .3 - .14, nd + 10.2]]) + ' Z', kind: 'seam' }); }
    const pb = L - (m.hemRib || 0) - .5, pt = pb - 8;
    if (S.pocket === 'kangaroo' && !o.noPocket) { const pk = [[-5.5, pt], [5.5, pt], ...cubic([5.5, pt], [6.2, pt + 3], [7.6, pt + 4.5], [7.6, pb]).slice(1), [-7.6, pb], ...cubic([-7.6, pb], [-7.6, pt + 4.5], [-6.2, pt + 3], [-5.5, pt]).slice(1)]; parts.push({ d: P(pk) + ' Z', kind: 'seam' }); keepouts.push({ name: 'the kangaroo pocket', poly: pk, why: 'pocket', level: 'warn' }); }
    if (S.pocket === 'split' && !o.noPocket) for (const sg of [1, -1]) { const pk = [[sg * .9, pt], [sg * 6, pt + 1.2], [sg * 7.4, pb], [sg * .9, pb]]; seam(pk.concat([pk[0]])); keepouts.push({ name: 'a front pocket', poly: pk, why: 'pocket', level: 'warn' }); }
    if (S.pocket === 'welt') for (const sg of [1, -1]) { const y = L - (m.hemRib || 0) - 6.5, x = sg * (half * .55); parts.push({ d: P([[x - sg * .4, y - 2.6], [x + sg * .6, y + 2.6], [x + sg * 1.2, y + 2.5], [x + sg * .2, y - 2.7]]) + ' Z', kind: 'seam' }); keepouts.push({ name: 'a welt pocket', poly: [[x - sg * 1.2, y - 3.4], [x + sg * 2, y - 3.4], [x + sg * 2, y + 3.4], [x - sg * 1.2, y + 3.4]], why: 'pocket', level: 'warn' }); }
    if (o.chestPocket && !S.zip) { const pk = [[half * .28, 6.5], [half * .28 + 4.25, 6.5], [half * .28 + 4.25, 11.5], [half * .28 + 2.1, 12.2], [half * .28, 11.5]]; seam(pk.concat([pk[0]])); keepouts.push({ name: 'the chest pocket', poly: pk, why: 'pocket', level: 'warn' }); }
  } else {
    // the main label, sewn inside at the centre back neck, and a hang loop
    parts.push({ d: P([[-1.25, nd + .35], [1.25, nd + .35], [1.25, nd + 1.35], [-1.25, nd + 1.35]]) + ' Z', kind: 'label' });
  }
  keepouts.push({ name: 'the neck', poly: [...cubic([-nw - 1, -.2], [-nw - 1, nd + 1], [-nw * .5, nd + 1 + (m.neckRib || 0)], [0, nd + 1 + (m.neckRib || 0)]), ...cubic([0, nd + 1 + (m.neckRib || 0)], [nw * .5, nd + 1 + (m.neckRib || 0)], [nw + 1, nd + 1], [nw + 1, -.2]).slice(1)], why: 'neck', level: 'fail' });
  keepouts.push({ name: m.hemRib ? 'the hem rib' : 'the hem', poly: [[-half - 1, L - (m.hemRib || 0) - .75], [half + 1, L - (m.hemRib || 0) - .75], [half + 1, L + 1], [-half - 1, L + 1]], why: 'hem', level: m.hemRib ? 'fail' : 'warn' });
  const regions = { body: bodyPoly, 'left sleeve': sleeveR, 'right sleeve': sleeveL };
  const pom = [{ key: 'chest', from: [-half, UA[1] + 1], to: [half, UA[1] + 1] }, { key: 'length', from: [nw + .1, 0], to: [nw + .1, L] }, { key: 'shoulder', from: [-SP[0], -1.6], to: [SP[0], -1.6] }, { key: 'sleeve', from: SP, to: ST }];
  return { outline: poly, parts, regions, keepouts, pom, bounds: bounds([...poly, ...(S.hood ? [[0, view === 'front' ? -11.5 : -12.6], [nw + 3.2, -5], [-nw - 3.2, -5]] : [])]), anchorName: view === 'front' ? 'HPS' : 'HPS (back)' };
}
function bottomGeom(S, m, o, view) {
  if (S.skirt) return skirtGeom(m, view);
  const w = m.waist, wb = m.waistband, hipH = m.hip / 2, L = m.rise + m.inseam, cr = m.rise, lo = m.legOpening, out = hipH + .25;
  // each leg opening sits around the leg's middle; a wide short flares out past the hip rather than crossing the centre
  const mid = Math.max(out * .55, lo / 2 + .4), hemIn = mid - lo / 2, hemOut = mid + lo / 2;
  const right = [[w / 2, 0], [w / 2, wb], [out, 8], [hemOut, L], [hemIn, L], [Math.min(hemIn, 1) * .45, cr + .9], [0, cr]];
  const poly = [...mirror(right.slice().reverse()), ...right], legL = [[0, 0], ...right], legR = mirror(legL);
  const parts = [{ d: 'M' + poly.map(q => q.map(n => +n.toFixed(3)).join(' ')).join(' L') + ' Z', kind: 'outline' }], keepouts = [], P = pts => 'M' + pts.map(q => q.map(n => +n.toFixed(3)).join(' ')).join(' L');
  parts.push({ d: P([[-w / 2, wb], [w / 2, wb]]), kind: 'seam' });
  for (const x of [-w / 2 + 1.5, -w / 2 * .35, w / 2 * .35, w / 2 - 1.5]) parts.push({ d: P([[x - .2, -.1], [x + .2, -.1], [x + .2, wb + .4], [x - .2, wb + .4]]) + ' Z', kind: 'seam' });
  for (const sg of [1, -1]) parts.push({ d: P([[sg * hemOut, L - 1], [sg * hemIn, L - 1]]), kind: 'stitch' });
  if (view === 'front') {
    parts.push({ d: P([[-1.6, wb], ...cubic([-1.6, wb], [-1.6, wb + 5], [-1.4, wb + 6.8], [0, wb + 7.2]).slice(1)]), kind: 'stitch' });
    for (const sg of [1, -1]) { parts.push({ d: P(cubic([sg * (w / 2 - 3.6), wb], [sg * (w / 2 - 3.4), wb + 3], [sg * (out - 1), 5.5], [sg * (w / 2 + .6), 7])), kind: 'seam' }); keepouts.push({ name: 'a front pocket', poly: [[sg * (w / 2 - 3.8), wb], [sg * (w / 2 + 1), wb], [sg * (w / 2 + 1), 7.5], [sg * (w / 2 - 3.8), 4]], why: 'pocket', level: 'warn' }); }
    for (let i = 0; i < (o.pleats || 0); i++) for (const sg of [1, -1]) parts.push({ d: P([[sg * (w / 2 * (.45 + i * .2)), wb], [sg * (w / 2 * (.45 + i * .2) + sg * .2), wb + 3.5]]), kind: 'seam' });
    keepouts.push({ name: 'the fly', poly: [[-2.2, 0], [.4, 0], [.4, wb + 7.6], [-2.2, wb + 7.6]], why: 'fly', level: 'fail' });
  } else {
    for (const sg of [1, -1]) { const pk = [[sg * 1.8, wb + 1.8], [sg * 6.6, wb + 1.4], [sg * 6.4, wb + 7.4], [sg * 4.2, wb + 8.2], [sg * 2, wb + 7.6]]; parts.push({ d: P(pk) + ' Z', kind: 'seam' }); keepouts.push({ name: 'a back pocket', poly: pk, why: 'pocket', level: 'warn' }); }
    parts.push({ d: P([[0, wb], [0, cr]]), kind: 'seam' });
    parts.push({ d: P([[-1, wb + .3], [1, wb + .3], [1, wb + 1.1], [-1, wb + 1.1]]) + ' Z', kind: 'label' });
  }
  keepouts.push({ name: 'the waistband', poly: [[-w / 2 - 1, -1], [w / 2 + 1, -1], [w / 2 + 1, wb + .5], [-w / 2 - 1, wb + .5]], why: 'waistband', level: 'fail' }, { name: 'the crotch seam', poly: [[-1.4, cr - 2], [1.4, cr - 2], [1.4, L], [-1.4, L]], why: 'crotch', level: 'fail' });
  return { outline: poly, parts, regions: { 'left leg': legL, 'right leg': legR }, keepouts, pom: [{ key: 'waist', from: [-w / 2, -1.2], to: [w / 2, -1.2] }, { key: 'inseam', from: [.6, cr + .9], to: [hemIn + .4, L] }], bounds: bounds(poly), anchorName: 'top of the waistband' };
}
function skirtGeom(m, view) {
  const w = m.waist / 2, wb = m.waistband, L = m.length, sw = Math.max(m.sweep, m.hip) / 2, hip = m.hip / 2, P = pts => 'M' + pts.map(q => q.map(n => +n.toFixed(3)).join(' ')).join(' L');
  const poly = [[-w, 0], [w, 0], [w, wb], [hip, Math.min(7, L * .45)], [sw, L], [-sw, L], [-hip, Math.min(7, L * .45)], [-w, wb]];
  const parts = [{ d: P(poly) + ' Z', kind: 'outline' }, { d: P([[-w, wb], [w, wb]]), kind: 'seam' }, { d: P([[-sw + .1, L - .75], [sw - .1, L - .75]]), kind: 'stitch' }];
  if (view === 'back') parts.push({ d: P([[0, wb], [0, Math.min(8, L * .5)]]), kind: 'seam' }, { d: P([[-1, wb + .3], [1, wb + .3], [1, wb + 1.1], [-1, wb + 1.1]]) + ' Z', kind: 'label' });
  return { outline: poly, parts, regions: { skirt: poly }, keepouts: [{ name: 'the waistband', poly: [[-w - 1, -1], [w + 1, -1], [w + 1, wb + .5], [-w - 1, wb + .5]], why: 'waistband', level: 'fail' }, { name: 'the hem', poly: [[-sw - 1, L - 1], [sw + 1, L - 1], [sw + 1, L + 1], [-sw - 1, L + 1]], why: 'hem', level: 'warn' }], pom: [{ key: 'waist', from: [-w, -1.2], to: [w, -1.2] }, { key: 'length', from: [w + .6, 0], to: [w + .6, L] }], bounds: bounds(poly), anchorName: 'top of the waistband' };
}
function capGeom(m, view) {
  const w = m.crownWidth / 2, h = m.crownHeight, P = pts => 'M' + pts.map(q => q.map(n => +n.toFixed(3)).join(' ')).join(' L');
  const crown = [[-w, 0], ...cubic([-w, 0], [-w, -h * 1.15], [w, -h * 1.15], [w, 0]).slice(1)], parts = [{ d: P(crown) + ' Z', kind: 'outline' }], keepouts = [];
  if (view === 'front') { const bw = m.brimWidth / 2, bl = m.brimLength; parts.push({ d: P([[-w, 0], ...cubic([-w, 0], [-bw - .6, bl * .9], [bw + .6, bl * .9], [w, 0]).slice(1)]) + ' Z', kind: 'outline' }); parts.push({ d: P(cubic([-w + .3, .35], [-bw * .7, bl * .62], [bw * .7, bl * .62], [w - .3, .35])), kind: 'stitch' }); parts.push({ d: P(cubic([0, 0], [-.05, -h * .5], [0, -h * .8], [0, -h * .86])), kind: 'seam' }); keepouts.push({ name: 'the brim seam', poly: [[-w - 1, -.5], [w + 1, -.5], [w + 1, 2], [-w - 1, 2]], why: 'brim', level: 'fail' }); }
  else { parts.push({ d: P([[-1.6, 0], ...cubic([-1.6, 0], [-1.6, -1.6], [1.6, -1.6], [1.6, 0]).slice(1)]), kind: 'seam' }); parts.push({ d: P([[-.4, -1.1], [.4, -1.1]]), kind: 'seam' }); keepouts.push({ name: 'the back opening', poly: [[-2.1, -2.1], [2.1, -2.1], [2.1, .5], [-2.1, .5]], why: 'opening', level: 'fail' }); }
  parts.push({ d: `M0 ${-h * .86 - .15} m-.25 0 a.25 .2 0 1 0 .5 0 a.25 .2 0 1 0 -.5 0`, kind: 'seam' });
  for (const sg of [1, -1]) parts.push({ d: `M${sg * w * .62} ${-h * .62} m-.12 0 a.12 .12 0 1 0 .24 0 a.12 .12 0 1 0 -.24 0`, kind: 'seam' });
  return { outline: crown, parts, regions: { [view === 'front' ? 'front crown' : 'back crown']: crown }, keepouts: keepouts.concat([{ name: 'the top of the crown', poly: [[-w, -h * .75], [w, -h * .75], [w, -h * 1.3], [-w, -h * 1.3]], why: 'crown', level: 'warn' }]), pom: [{ key: 'crownWidth', from: [-w, .2], to: [w, .2] }, { key: 'crownHeight', from: [w + .6, 0], to: [w + .6, -h] }], bounds: bounds([...crown, [-m.brimWidth / 2 - .6, m.brimLength], [m.brimWidth / 2 + .6, m.brimLength]]), anchorName: 'the brim seam' };
}
function beanieGeom(m, view) {
  const w = m.width / 2, H = m.height, c = m.cuff, P = pts => 'M' + pts.map(q => q.map(n => +n.toFixed(3)).join(' ')).join(' L');
  const poly = [[-w, H], [-w, 1.2], ...cubic([-w, 1.2], [-w, -.4], [w, -.4], [w, 1.2]).slice(1), [w, H]];
  const parts = [{ d: P(poly) + ' Z', kind: 'outline' }, { d: P([[-w, H - c], [w, H - c]]), kind: 'seam' }];
  for (let x = -w + .35; x < w; x += .35) parts.push({ d: P([[x, x * x < w * w * .5 ? .9 : 1.4], [x, H - c - .1]]), kind: 'rib' });
  return { outline: poly, parts, regions: { cuff: [[-w, H - c], [w, H - c], [w, H], [-w, H]], body: [[-w, 1.2], [w, 1.2], [w, H - c], [-w, H - c]] }, keepouts: [{ name: 'the cuff fold', poly: [[-w - 1, H - c - .4], [w + 1, H - c - .4], [w + 1, H - c + .4], [-w - 1, H - c + .4]], why: 'fold', level: 'fail' }], pom: [{ key: 'width', from: [-w, H + .6], to: [w, H + .6] }, { key: 'height', from: [w + .6, 0], to: [w + .6, H] }], bounds: bounds(poly), anchorName: 'the top of the hat' };
}
function toteGeom(m, view) {
  const w = m.width / 2, H = m.height, d = m.handleDrop, hw = m.handleWidth, P = pts => 'M' + pts.map(q => q.map(n => +n.toFixed(3)).join(' ')).join(' L');
  const poly = [[-w, 0], [w, 0], [w, H], [-w, H]], parts = [{ d: P(poly) + ' Z', kind: 'outline' }, { d: P([[-w + .1, 1.25], [w - .1, 1.25]]), kind: 'stitch' }];
  // the handle is one strap: its outer edge over and its inner edge back, so it is filled as a band and the space inside the loop stays open
  const arc = off => cubic([-w * .45 + off, 0], [-w * .45 + off, -d * 1.25 + off], [w * .45 - off, -d * 1.25 + off], [w * .45 - off, 0], 32);
  parts.push({ d: P([...arc(0), ...arc(hw).reverse()]) + ' Z', kind: 'outline' });
  for (const sg of [1, -1]) parts.push({ d: P([[sg * w * .45 - hw / 2, .1], [sg * w * .45 + hw / 2, .1], [sg * w * .45 + hw / 2, 1.6], [sg * w * .45 - hw / 2, 1.6]]) + ' Z', kind: 'stitch' });
  return { outline: poly, parts, regions: { body: poly }, keepouts: [{ name: 'the top hem and handles', poly: [[-w - 1, -1], [w + 1, -1], [w + 1, 2.25], [-w - 1, 2.25]], why: 'hem', level: 'fail' }], pom: [{ key: 'width', from: [-w, H + .7], to: [w, H + .7] }, { key: 'height', from: [w + .7, 0], to: [w + .7, H] }], bounds: bounds([...poly, [0, -d * .95]]), anchorName: 'the top edge' };
}
function bounds(pts) { const xs = pts.map(q => q[0]), ys = pts.map(q => q[1]); return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) }; }

// ---- placements: where each logo and graphic sits, measured ----
// a placement: { id, name, view, x, y (its centre, inches), w, h (inches), art? (library art id), mark? (cue|word|lockup), techniqueId?, technique (on the tech pack) }
const inside = (pt, poly) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, yi] = poly[i], [xj, yj] = poly[j]; if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < (xj - xi) * (pt[1] - yi) / (yj - yi) + xi) c = !c; } return c; };
// a placement can be turned to match the picture: rot is in degrees, clockwise, about its centre (0 when it is straight)
export const rotOf = q => { const n = Number(q?.rot); return Number.isFinite(n) ? Math.round((((n % 360) + 540) % 360 - 180) * 2) / 2 : 0; };
const corners = q => { const a = rotOf(q) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), h = [[-q.w / 2, -q.h / 2], [q.w / 2, -q.h / 2], [q.w / 2, q.h / 2], [-q.w / 2, q.h / 2]];
  return h.map(([dx, dy]) => [q.x + dx * c - dy * s, q.y + dx * s + dy * c]); };
const segX = (a, b, c, d) => { const o = (p, q, r) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])); return o(a, b, c) !== o(a, b, d) && o(c, d, a) !== o(c, d, b); };
const overlaps = (box, poly) => box.some(c => inside(c, poly)) || poly.some(c => inside(c, box)) || box.some((a, i) => poly.some((c, j) => segX(a, box[(i + 1) % 4], c, poly[(j + 1) % poly.length])));
export function regionOf(q, g) { for (const [name, poly] of Object.entries(g.regions)) if (poly.length && inside([q.x, q.y], poly)) return name; return null; }
// the words a sample room uses for where it is
export function describe(q, p) { const at = describeAt(q, p), r = rotOf(q); return r ? `${at}, turned ${Math.abs(r)}° ${r > 0 ? 'clockwise' : 'anticlockwise'}` : at; }
function describeAt(q, p) {
  const g = geometry(p, q.view), S = STYLES[p.style], top = q.y - q.h / 2, reg = regionOf(q, g), side = q.x > 0 ? 'left' : 'right';
  const across = Math.abs(q.x) < .125 ? 'centred' : null;
  if (S.kind === 'top') {
    if (reg && /sleeve/.test(reg)) { const sp = [(reg === 'left sleeve' ? 1 : -1) * (g.regions[reg][0][0]), g.regions[reg][0][1]]; return `On the wearer's ${reg.split(' ')[0]} sleeve, ${fmtCm(Math.hypot(q.x - sp[0], top - sp[1]))} down from the shoulder point, centred on the sleeve`; }
    return `${fmtCm(top)} below the ${q.view === 'back' ? 'HPS on the back' : 'HPS'}, ${across ? `centred on the ${q.view === 'back' ? 'CB' : 'CF'}` : `centre ${fmtCm(q.x)} from the ${q.view === 'back' ? 'CB' : 'CF'} toward the wearer's ${q.view === 'back' ? (q.x > 0 ? 'right' : 'left') : side}`}`;
  }
  if (S.kind === 'bottom') return `${fmtCm(top)} below the top of the waistband, on the ${q.view === 'back' ? 'back' : 'front'} ${q.view === 'back' ? (q.x > 0 ? 'right' : 'left') : (q.x > 0 ? 'left' : 'right')} leg, centre ${fmtCm(Math.abs(q.x))} from the ${q.view === 'back' ? 'CB' : 'CF'}`;
  if (S.kind === 'cap') return `${across ? 'Centred' : `Centre ${fmtCm(q.x)} off centre`} on the ${q.view} crown, bottom edge ${fmtCm(-(q.y + q.h / 2))} above the brim seam`;
  if (S.kind === 'beanie') return `${across ? 'Centred' : `Centre ${fmtCm(q.x)} off centre`} on the ${reg === 'cuff' ? 'cuff' : 'crown'}, ${fmtCm(top - (reg === 'cuff' ? p.m.height - p.m.cuff : 0))} below its top edge`;
  // a cup: on the wrap, from the nearest centre marked on it (the front's, the back's) or from its middle; on a side, from that side's centre line
  if (S.kind === 'goods' && g.wrap) { const marks = (g.guides || []).filter(x => x.key !== 'handle'), k = [...marks, ...(marks.some(x => Math.abs(x.x) < .125) ? [] : [{ x: 0, label: 'middle of the wrap' }])].sort((a, b) => Math.abs(q.x - a.x) - Math.abs(q.x - b.x))[0], from = k.label.replace(/^C/, 'c'), dx = q.x - k.x;
    return `On the wrap, ${fmtCm(top)} below the top edge of the ${S.label.toLowerCase()}, ${Math.abs(dx) < .125 ? `at the ${from}` : `centre ${fmtCm(dx)} to the ${dx > 0 ? 'right' : 'left'} of the ${from}`}`; }
  if (S.kind === 'goods' && g.sides?.length > 1) { const sd = g.sides.slice().sort((a, b) => Math.abs(q.x - a.x) - Math.abs(q.x - b.x))[0], dx = q.x - sd.x;
    return `${sd.key === 'back' ? 'On the back, ' : ''}${fmtCm(top)} below the top edge, ${Math.abs(dx) < .125 ? 'centred' : `centre ${fmtCm(dx)} off centre`}`; }
  return `${fmtCm(top)} below the top edge, ${across ? 'centred' : `centre ${fmtCm(q.x)} off centre`}`;
}
// the checks that need only the drawing: on the piece, clear of seams, ribs, zips and pockets, inside what the technique can make
export function placementChecks(q, p, rules = {}, g = geometry(p, q.view)) { // g: the view's geometry, when the caller has it already (fixPlacement tries many spots)
  // a product type's print area ends at an edge, not a seam: artwork keeps an eighth inside it (a garment keeps the room a hoop or a pallet needs)
  const goods = STYLES[p.style].kind === 'goods', box = corners(q), out = [], reg = regionOf(q, g), clear = goods ? Math.min(rules.minClear ?? .75, .125) : rules.minClear ?? .75;
  // a technique made on something else (embroidery on a mug, a pad print on a towel) cannot make it, wherever it is put
  // (rules.madeOn: what the chosen technique is made on, given when it is one from the library)
  if (Array.isArray(rules.madeOn) && !techniqueFits({ surfaces: rules.madeOn }, p.style)) out.push({ level: 'fail', code: 'TECHNIQUE', text: `${q.name} is set to ${rules.techniqueName || 'a technique'}, which is not made on ${/^[aeiou]/i.test(STYLES[p.style].label) ? 'an' : 'a'} ${STYLES[p.style].label.toLowerCase()}. Choose a technique from its list.` });
  if (!reg) { out.push({ level: 'fail', code: 'OFF_PIECE', text: goods && !Object.keys(g.regions).length ? `${q.name} is on the ${q.view}, which is not printed on this product. Put it on the front.` : `${q.name} is not on the piece. Move it onto ${g.wrap ? 'the wrap' : g.sides?.length > 1 ? 'the front or the back' : `the ${q.view}`}.` }); return out; }
  // a product type's graphic may fill its print area exactly (a wrap from end to end): on the edge is not over it
  const poly = g.regions[reg]; if (!(goods ? corners({ ...q, w: q.w - .004, h: q.h - .004 }) : box).every(c => inside(c, poly))) out.push({ level: 'fail', code: 'OVER_EDGE', text: `${q.name} runs over the edge of the ${reg}${STYLES[p.style].kind === 'top' && reg === 'body' ? ' (a side or armhole seam)' : ''}. Make it smaller or move it in.` });
  else { const grown = { ...q, w: q.w + clear * 2, h: q.h + clear * 2 }; if (!corners(grown).every(c => inside(c, poly))) out.push({ level: 'warn', code: 'NEAR_SEAM', text: goods ? `${q.name} sits within ${fmt(clear)} of the edge of the ${reg}. Keep it that far inside, or it may be trimmed.` : `${q.name} sits within ${fmt(clear)} of a seam. Printers and embroiderers need that much room to hoop or pallet it.` }); }
  for (const k of g.keepouts) if (overlaps(box, k.poly)) out.push({ level: k.level, code: 'KEEPOUT_' + k.why.toUpperCase(), text: `${q.name} crosses ${k.name}. ${{ zip: 'A zip cannot be printed or embroidered across: split the graphic, or move it.', pocket: 'It has to go on before the pocket is sewn, which costs more and can misalign: move it, or accept that.', neck: 'Too close to the collar to print or hoop: move it down.', hem: 'Ribs and hems cannot be printed flat: move it up.', cuff: 'Ribbed cuffs stretch and cannot be printed: move it.', fly: 'The fly is several layers thick: move it to the side.', waistband: 'The waistband is too thick and curved: move it down.', crotch: 'Seams meet there: move it.', brim: 'It cannot cross the brim seam: move it up.', opening: 'That is the strap opening.', crown: 'Near the button, the panels meet and curve: keep it lower.', fold: 'The cuff folds there: keep it on the cuff.', waistband2: '' }[k.why] || 'Move it.'}` });
  if (rules.maxW && q.w > rules.maxW + 1e-6) out.push({ level: 'fail', code: 'TOO_WIDE', text: `${q.name} is ${fmt(q.w)} wide; ${rules.techniqueName || 'this technique'} goes up to ${fmt(rules.maxW)}.` });
  if (rules.maxH && q.h > rules.maxH + 1e-6) out.push({ level: 'fail', code: 'TOO_TALL', text: `${q.name} is ${fmt(q.h)} tall; ${rules.techniqueName || 'this technique'} goes up to ${fmt(rules.maxH)}.` });
  if (STYLES[p.style].kind === 'cap' && q.view === 'front' && (q.w > 4.75 || q.h > 2.5)) out.push({ level: 'warn', code: 'CAP_SIZE', text: `A cap front takes up to about 4¾ in × 2½ in; ${q.name} is ${fmt(q.w)} × ${fmt(q.h)}.` });
  return out;
}
// ---- one tap to fix what the check found ----
// What each finding's button says. A designer who is not a pattern maker reads "The logo sits over the side seam" and wants it moved, not
// told how far: the button moves it (or sizes it, or picks a technique that can make it) the least it takes, and the change can be undone.
export const FIX_LABEL = { OFF_PIECE: 'Move it onto the piece', OVER_EDGE: 'Fit it in', NEAR_SEAM: 'Move it clear', OVERLAP: 'Move it clear', TOO_WIDE: 'Make it fit', TOO_TALL: 'Make it fit',
  CAP_SIZE: 'Make it fit', TECHNIQUE: 'Use one that fits', TINY: 'Make it bigger', FINE_DETAIL: 'Make it bigger' };
export const fixLabel = f => FIX_LABEL[f?.code] || (/^KEEPOUT_/.test(f?.code || '') ? 'Move it clear' : null);
const FIX_OFFSETS = new Map(), fixOffsets = reach => { if (!FIX_OFFSETS.has(reach)) { const o = []; for (let x = -reach; x <= reach + 1e-9; x += .125) for (let y = -reach; y <= reach + 1e-9; y += .125) { const d = Math.hypot(x, y); if (d <= reach + 1e-9 && (d <= 3 || (Math.abs(x * 4 - Math.round(x * 4)) < 1e-9 && Math.abs(y * 4 - Math.round(y * 4)) < 1e-9))) o.push([x, y, d]); }
  o.sort((a, b) => a[2] - b[2] || Math.abs(a[0]) - Math.abs(b[0]) || a[1] - b[1]); FIX_OFFSETS.set(reach, o); } return FIX_OFFSETS.get(reach); };
const FIX_REACH = { OFF_PIECE: 14 }, FIX_SCALES = [1, .95, .9, .85, .8, .75, .7, .65, .6, .55, .5];
// → { set: { x, y, w, h } | { techniqueId, technique }, words } or null when nothing nearby fixes it (the designer is told to choose)
// q: the placement; finding: one of its findings ({ code, grow? }); rules: its technique's rules (as placementChecks takes them);
// others: the other placements on the piece (a fix does not land on one); techniques: [{ id, name, base, madeOn }] for a TECHNIQUE fix
export function fixPlacement(q, p, finding, { rules = {}, others = [], techniques = [] } = {}) {
  const code = finding?.code; if (!code || !fixLabel(finding)) return null;
  if (code === 'TECHNIQUE') { const t = techniques.find(x => techniqueFits({ surfaces: x.madeOn }, p.style)); return t ? { set: { techniqueId: t.id, technique: t.base }, words: `${q.name} is made as ${t.name} now.` } : null; }
  const g = geometry(p, q.view), same = others.filter(o => o.id !== q.id && o.view === q.view);
  const all = c => [...placementChecks(c, p, rules, g).filter(x => x.code !== 'TECHNIQUE'), ...same.filter(o => boxesMeet(c, o)).map(() => ({ level: 'warn', code: 'OVERLAP' }))];
  const count = (f, lv) => f.filter(x => x.level === lv).length, was = all(q), mine = was.filter(x => x.code === code);
  const roomF = count(was, 'fail') - count(mine, 'fail'), roomW = count(was, 'warn') - count(mine, 'warn');
  // a spot fixes it when the finding is gone and nothing else got worse: no more failures, no more warnings, than were left beside it
  const fixes = c => { const f = all(c); return !f.some(x => x.code === code) && count(f, 'fail') <= Math.max(0, roomF) && count(f, 'warn') <= Math.max(0, roomW); };
  // its size: as it is, else smaller (an edge, a seam, a technique's limit), else bigger (too small to read, detail too fine to hold)
  const maxW = rules.maxW || Infinity, maxH = rules.maxH || Infinity, cap = STYLES[p.style].kind === 'cap' && q.view === 'front' ? Math.min(4.75 / q.w, 2.5 / q.h) : Infinity;
  const fitK = Math.min(1, maxW / q.w, maxH / q.h, cap);
  const grow = code === 'TINY' ? Math.max(.75 / q.w, .3 / q.h) : code === 'FINE_DETAIL' && finding.grow > q.w ? finding.grow / q.w : 0;
  const scales = grow ? [Math.min(grow, maxW / q.w, maxH / q.h)].filter(k => k > 1) : ['TOO_WIDE', 'TOO_TALL', 'CAP_SIZE'].includes(code) ? [fitK] : FIX_SCALES.map(k => Math.min(k, fitK));
  const reach = FIX_REACH[code] || 8, home = regionOf(q, g);
  for (const k of [...new Set(scales)]) {
    const w = r8(q.w * k), h = r8(q.h * k); if (w < .25 || h < .25) continue;
    // the nearest spot first (an eighth of an inch apart close by, a quarter further out); a graphic on the body stays on the body
    // off the piece altogether: from where it is, else from the nearest spot inside each part of the piece (its own height kept where it can be)
    const from = [[q.x, q.y], ...(code === 'OFF_PIECE' ? Object.values(g.regions).filter(r => r.length).map(r => { const b = bounds(r); const cl = (v, lo, hi) => Math.min(Math.max(v, lo), Math.max(lo, hi)); return [r8(cl(q.x, b.x0 + q.w / 2, b.x1 - q.w / 2)), r8(cl(q.y, b.y0 + q.h / 2, b.y1 - q.h / 2))]; }).sort((a, b) => Math.hypot(a[0] - q.x, a[1] - q.y) - Math.hypot(b[0] - q.x, b[1] - q.y)) : [])];
    for (const [ox, oy] of from) for (const [dx, dy] of fixOffsets(ox === q.x && oy === q.y ? reach : 6)) {
      const c = { ...q, x: r8(ox + dx), y: r8(oy + dy), w, h };
      if (home && code !== 'OFF_PIECE' && regionOf(c, g) !== home) continue;
      if (fixes(c)) return { set: { x: c.x, y: c.y, w, h }, words: fixWords(q, c) };
    }
  }
  return null;
}
function fixWords(q, c) {
  const dx = c.x - q.x, dy = c.y - q.y, out = [];
  if (c.w !== q.w) out.push(`${c.w < q.w ? 'made smaller' : 'made bigger'}, to ${fmt(c.w)} × ${fmt(c.h)}`);
  const mv = [Math.abs(dy) > 1e-6 ? `${fmt(Math.abs(dy))} ${dy > 0 ? 'down' : 'up'}` : '', Math.abs(dx) > 1e-6 ? `${fmt(Math.abs(dx))} ${(dx > 0) === (q.view !== 'back') ? "toward the wearer's left" : "toward the wearer's right"}` : ''].filter(Boolean);
  if (mv.length) out.push(`moved ${mv.join(' and ')}`);
  return `${q.name} ${out.join(' and ') || 'stays where it is'}.`;
}
// two things placed on top of each other on the same side
export const boxesMeet = (a, b) => a.view === b.view && Math.abs(a.x - b.x) * 2 < a.w + b.w && Math.abs(a.y - b.y) * 2 < a.h + b.h;
export function overlapChecks(placements) {
  const out = {}; for (const a of placements) out[a.id] = placements.filter(b => b !== a && boxesMeet(a, b)).map(b => ({ level: 'warn', code: 'OVERLAP', text: `${a.name} overlaps ${b.name}. Move one, or say how they print together.` }));
  return out;
}
// where a concept's logo and graphics start out, from the words it was designed with
// a placement on a top that would run past the hem (a size read off the picture, a tall graphic) is scaled down, keeping its shape and its top
export function fitTall(q, p) {
  const S = STYLES[p.style], m = measurementsFor(p, p.size || 'M'); if (S?.kind !== 'top' || !m.length || !(q.h > 0)) return q;
  const top = q.y - q.h / 2, room = Math.min(16, m.length - (m.hemRib || 0) - 2 - top); if (q.h <= room || room <= 1) return q;
  const k = room / q.h; return { ...q, w: r8(q.w * k), h: r8(room), y: r8(top + room / 2) };
}
export function defaultPlacement(kind, p, { aspect = 1, label = '' } = {}) {
  const S = STYLES[p.style], m = measurementsFor(p, p.size || 'M'), t = String(label).toLowerCase();
  // a tall graphic (a route down the back, a stacked name) is sized by its height, so it ends clear of the hem (and no taller than a print runs, 16 in)
  const room = y => S.kind === 'top' && m.length ? Math.min(16, m.length - (m.hemRib || 0) - 2 - y) : Infinity;
  const box = (view, x, y, w) => { if (w / aspect > room(y)) w = Math.max(1, room(y)) * aspect; return { view, x: r8(x), y: r8(y + w / aspect / 2), w: r8(w), h: r8(w / aspect) }; };
  if (S.kind === 'top') {
    const nd = m.neckDropFront;
    if (/back yoke|back neck|nape/.test(t)) return box('back', 0, m.neckDropBack + 2.5, 3);
    if (/\bback\b|full back/.test(t)) return box('back', 0, 5, Math.min(11, m.chest * .5));
    if (/left sleeve|sleeve/.test(t)) { const g = geometry(p, 'front'), sp = g.regions['left sleeve']; return { view: 'front', ...(() => { const c = [(sp[0][0] + sp[1][0] + sp[2][0] + sp[3][0]) / 4, (sp[0][1] + sp[1][1] + sp[2][1] + sp[3][1]) / 4]; const w = m.sleeve > 12 ? 2.5 : 2.25; return { x: r8(c[0]), y: r8(c[1]), w, h: r8(w / aspect) }; })() }; }
    if (/hem|lower/.test(t)) return box('front', m.chest * .28, m.length - (m.hemRib || 0) - 4.5, 2.5);
    if (/left chest|chest left/.test(t) || kind === 'logo' && !/centre|center|full|front chest/.test(t)) return box('front', m.chest * .22, nd + 3.25, 3.5);
    if (/full front|large|oversized graphic/.test(t)) return box('front', 0, nd + 2.5, Math.min(12, m.chest * .55));
    if (/chest band|band/.test(t)) return box('front', 0, nd + 3, Math.min(13, m.chest * .6));
    return box('front', 0, nd + 3, Math.min(10, m.chest * .45));
  }
  if (S.kind === 'bottom') return /back/.test(t) ? box('back', -4, m.waistband + 9.5, 2.5) : box('front', m.hip / 2 - 3.6, m.waistband + Math.min(m.rise - 2.5, 9), 2.5);
  if (S.kind === 'cap') { const w = Math.min(3.25, 1.9 * aspect, m.crownWidth * .4), h = w / aspect; return /back/.test(t) ? { view: 'back', x: 0, y: r8(-2.2 - h / 2), w: r8(Math.min(w, 2.25)), h: r8(Math.min(w, 2.25) / aspect) } : { view: 'front', x: 0, y: r8(-.75 - h / 2), w: r8(w), h: r8(h) }; }
  if (S.kind === 'beanie') return box('front', 0, m.height - m.cuff + .5, Math.min(3, 2 * aspect));
  // a product type: in the middle of its print area (the back's, when the words say the back and it has one) at about half its size (10 in wide at most); where
  // that would cross something that cannot be printed (a clock's spindle, a zip), smaller, or higher or lower in the area
  // A cup (src/lab-goods.js): the words say the wrap, on the wrap at the centre of the front; the back, on the back drawn beside the front.
  if (S.kind === 'goods') { const cupS = hasWrap(S.goods), view = (cupS ? /wrap/.test(t) : /back/.test(t) && goodsSides(S.goods).length === 2) ? 'back' : 'front', g = geometry(p, view);
    const poly = (cupS && view === 'front' && /back/.test(t) && g.regions['back print area']) || Object.values(g.regions)[0];
    if (poly) { const b = bounds(poly), cy = poly.reduce((a, q) => a + q[1], 0) / poly.length, fx = g.wrap ? g.guides?.find(k => k.key === 'front')?.x : null, cx = fx ?? (b.x0 + b.x1) / 2, room = 2 * Math.min(cx - b.x0, b.x1 - cx);
      const at = (fy, k) => { const w = Math.max(.25, Math.min(room * k, (b.y1 - b.y0) * k * aspect, 10, 12 * aspect)); return { view, x: r8(cx), y: r8(fy == null ? cy : b.y0 + (b.y1 - b.y0) * fy), w: r8(w), h: r8(Math.max(.25, w / aspect)) }; };
      const tries = [at(null, .5), at(null, .3), at(.3, .3), at(.72, .3), at(null, .15), at(.05, .06)];
      return tries.find(q => !placementChecks({ name: '', ...q }, p).some(f => f.level === 'fail')) || tries[0]; } }
  return box('front', 0, 4, Math.min(10, m.width * .6));
}

// ---- labels on the garment ----
// Where each label chosen on a concept is sewn, in inches on a view, at its real size: tags = [{ id, name, spec (src/lab-tags.js), fill, href }].
// A label seen from that side (a neck label through the neck opening, a hem tag, a sleeve tag, a back pocket patch) is drawn; one on the inside
// (the neck label from the back, a care label in the side seam, a waistband label) is a dashed outline. Hang tags and stickers are not sewn in.
// A label dragged on the flats keeps where it was put (p.tagPos[id][view] = [x, y]).
export function tagMarks(p, tags = []) {
  const S = STYLES[p.style]; if (!S) return [];
  const m = measurementsFor(p, p.size || 'M'), out = [], seen = {};
  const at = (t, view, x, y, inside, label) => { const moved = p.tagPos?.[t.id]?.[view]; out.push({ id: t.id, name: t.name || '', href: t.href || '', fill: t.fill || '', view, x: r8(moved ? moved[0] : x), y: r8(moved ? moved[1] : y), w: t.w, h: t.h, inside, label, moved: Boolean(moved) }); };
  for (const t0 of tags) {
    const sp = t0.spec || {}, kind = sp.tagKind || 'neck', w = Math.max(.2, (Number(sp.widthMm) || 40) / 25.4), h = Math.max(.2, (Number(sp.heightMm) || 20) / 25.4), t = { ...t0, w: r8(w), h: r8(h) };
    const n = seen[kind] = (seen[kind] || 0) + 1, side = (n - 1) * (w + .15); // a second label of the same kind sits beside the first
    if (S.kind === 'top') {
      const nb = m.neckDropBack ?? 1, half = (m.chest || 20) / 2, hem = (m.length || 27) - (m.hemRib || 0);
      if (kind === 'neck') { at(t, 'front', side, nb + .3 + h / 2, false, 'Neck label'); at(t, 'back', side, nb + .3 + h / 2, true, 'Neck label, inside'); }
      else if (kind === 'size') { const nx = (seen.neck ? (Number(tags.find(z => z.spec?.tagKind === 'neck')?.spec?.widthMm) || 40) / 25.4 / 2 + .15 : 0) + w / 2 + side; at(t, 'front', nx, nb + .3 + h / 2, false, 'Size tab'); at(t, 'back', nx, nb + .3 + h / 2, true, 'Size tab, inside'); }
      else if (kind === 'care') at(t, 'front', -half + .35 + w / 2, hem - 3.5 - h / 2 - side, true, 'Care label, inside left side seam');
      else if (kind === 'hem') at(t, 'front', -half + 1.25 + w / 2 + side, hem - h / 2 + .05, false, 'Hem tag');
      else if (kind === 'sleeve') { const q = defaultPlacement('logo', p, { label: 'left sleeve' }); at(t, q.view, q.x, q.y + 2 + side, false, 'Sleeve tag'); }
      else if (kind === 'loop') at(t, 'back', side, nb + 2.5 + h / 2, false, 'Locker loop');
      else if (kind === 'pocket') at(t, 'front', half * .45 + side, hem - 6, false, 'Patch');
    } else if (S.kind === 'bottom') {
      const wb = m.waistband || 1.5, hip = (m.hip || 20) / 2;
      if (kind === 'waistband' || kind === 'neck') at(t, 'back', side, wb / 2, kind === 'neck', kind === 'waistband' ? 'Waistband label' : 'Label, inside back waistband');
      else if (kind === 'size') { const lw = (Number(tags.find(z => ['waistband', 'neck'].includes(z.spec?.tagKind))?.spec?.widthMm) || 0) / 25.4; at(t, 'back', (lw ? lw / 2 + .2 + w / 2 : 0) + side, wb / 2, true, 'Size tab, inside'); } // beside the waistband label, clear of it
      else if (kind === 'care') at(t, 'front', -hip + .35 + w / 2, wb + 4 + h / 2 + side, true, 'Care label, inside left side seam');
      else if (kind === 'pocket') at(t, 'back', hip * .5 + side, wb + 2.5 + h / 2, false, 'Back pocket patch');
      else if (kind === 'hem') at(t, 'front', -hip + 1 + w / 2, wb + (m.rise || 11) + 2 + side, false, 'Hem tag');
    } else if (S.kind === 'cap') {
      if (kind === 'sweatband' || kind === 'neck' || kind === 'care' || kind === 'size') at(t, 'back', side, -.6 - h / 2, true, 'Sweatband label, inside');
    } else if (kind !== 'hang' && kind !== 'sticker') at(t, 'front', side, 1 + h / 2, true, 'Label, inside');
  }
  return out;
}

// ---- the picture: one view as SVG, with the placements, their measurements and the points of measure ----
// ---- changing the drawing: the garment's colour, colour blocks, details, stitching, and areas an image model redraws ----
// Edits are kept in inches on one view, like placements: { id, type: 'detail' | 'stitch' | 'block' | 'ai', view, ... }.
//   detail: a pocket, pleat, drawcord, zip, placket, or a cover-up over something on the sketch: { kind, x, y, w, h, count, flip, stitch, thread, color }
//   stitch: a stitch line drawn along a seam or edge: { pts: [[x, y]...], stitch, thread, spi }
//   block:  a contrast colour panel: { pts: [[x, y]...] (a closed shape), color, name }
//   ai:     an area redrawn by the image model from a few words: { x, y, w, h, art (a lab_art id), prompt }
// The garment's colour (p.color) and each block recolour the sketch itself: white cloth takes the colour, its lines and shading stay.
export const DETAILS = {
  'pocket-patch': 'Patch pocket', 'pocket-flap': 'Flap pocket', 'pocket-welt': 'Welt pocket', 'pocket-cargo': 'Cargo pocket', 'pocket-kangaroo': 'Kangaroo pocket',
  'pocket-slant': 'Slant pocket', 'pocket-jean': 'Jean front pocket', 'pocket-zip': 'Zip pocket', pleat: 'Pleats', drawcord: 'Drawcord', zip: 'Zip', placket: 'Button placket', button: 'Button', erase: 'Cover up'
};
export const STITCHES = { single: 'Single needle', double: 'Double needle', triple: 'Triple needle', chain: 'Chain stitch', cover: 'Coverstitch', zigzag: 'Zigzag', bartack: 'Bartack', blind: 'Blind hem' };
const HEX = /^#[0-9a-f]{6}$/i, INK = '#141416';
export const hexOf = v => HEX.test(String(v || '')) ? String(v).toLowerCase() : '';
const rgbOf = h => { const n = parseInt(h.slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255].map(v => v / 255); };
const lumOf = h => { const c = rgbOf(h).map(v => v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); return .2126 * c[0] + .7152 * c[1] + .0722 * c[2]; };
const mixHex = (a, b, t) => '#' + rgbOf(a).map((v, i) => Math.round((v + (rgbOf(b)[i] - v) * t) * 255).toString(16).padStart(2, '0')).join('');
// the colour the drawing's lines take on a cloth: ink on light cloth, a light line on dark cloth so the drawing still reads
export const lineFor = fill => !fill || lumOf(fill) > .16 ? INK : mixHex(fill, '#ffffff', .62);
// recolours a black-and-white drawing: white → the cloth, black → its line colour, the greys between them
const tintFilter = (id, fill) => { const l = rgbOf(lineFor(fill)), c = rgbOf(fill), row = i => { const a = c[i] - l[i]; return `${(a * .2126).toFixed(4)} ${(a * .7152).toFixed(4)} ${(a * .0722).toFixed(4)} 0 ${l[i].toFixed(4)}`; };
  return `<filter id="${id}" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="${row(0)} ${row(1)} ${row(2)} 0 0 0 1 0"/></filter>`; };
const n3 = v => +(+v).toFixed(3);
const pathD = pts => 'M' + pts.map(q => `${n3(q[0])} ${n3(q[1])}`).join(' L');
const offsetPts = (pts, d) => pts.map((q, i) => { const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1; return [q[0] - dy / L * d, q[1] + dx / L * d]; });
// a zigzag along a line: a point every `step`, alternately either side
const zig = (pts, amp = .06, step = .12) => { const out = []; let k = 0; for (let i = 0; i < pts.length - 1; i++) { const [a, b] = [pts[i], pts[i + 1]], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.round(L / step)), nx = -(b[1] - a[1]) / (L || 1), ny = (b[0] - a[0]) / (L || 1);
  for (let j = 0; j < n; j++, k++) { const t = j / n, s = k % 2 ? amp : -amp; out.push([a[0] + (b[0] - a[0]) * t + nx * s, a[1] + (b[1] - a[1]) * t + ny * s]); } } out.push(pts[pts.length - 1]); return out; };
// a stitch line, drawn the way flats show each stitch type
export function stitchSvg(pts, type = 'single', thread = INK) {
  if (!pts || pts.length < 2) return '';
  const s = (d, w = .03, dash = '.12 .07') => `<path d="${d}" fill="none" stroke="${thread}" stroke-width="${w}"${dash ? ` stroke-dasharray="${dash}"` : ''} stroke-linecap="round" stroke-linejoin="round"/>`;
  switch (type) {
    case 'double': return s(pathD(offsetPts(pts, -.07))) + s(pathD(offsetPts(pts, .07)));
    case 'triple': return [-.13, 0, .13].map(o => s(pathD(offsetPts(pts, o)))).join('');
    case 'chain': return s(pathD(pts), .055, '.035 .07');
    case 'cover': return s(pathD(offsetPts(pts, -.12))) + s(pathD(offsetPts(pts, .12))) + s(pathD(zig(pts, .11, .1)), .014, '');
    case 'zigzag': return s(pathD(zig(pts)), .025, '');
    case 'bartack': return s(pathD(zig(pts, .05, .035)), .03, '');
    case 'blind': return s(pathD(pts), .02, '.03 .16');
    default: return s(pathD(pts));
  }
}
const bez = (a, c1, c2, b, n = 12) => Array.from({ length: n + 1 }, (_, i) => { const t = i / n, u = 1 - t; return [u * u * u * a[0] + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t * t * t * b[0], u * u * u * a[1] + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t * t * t * b[1]]; });
// one detail, drawn as flat-sketch line art in inches: { body: the shape (outline and cloth), stitch: its topstitching }
export function detailSvg(e, cloth = '#ffffff') {
  const fill = hexOf(e.color) || cloth, lc = lineFor(fill === '#ffffff' ? '' : fill), th = hexOf(e.thread) || lc, st = STITCHES[e.stitch] ? e.stitch : 'single';
  const x0 = e.x - e.w / 2, x1 = e.x + e.w / 2, y0 = e.y - e.h / 2, y1 = e.y + e.h / 2, f = e.flip ? -1 : 1, W = .06;
  const shape = (pts, close = true) => `<path d="${pathD(pts)}${close ? ' Z' : ''}" fill="${close ? fill : 'none'}" stroke="${lc}" stroke-width="${W}" stroke-linejoin="round" stroke-linecap="round"/>`;
  const line = (pts, w = W) => `<path d="${pathD(pts)}" fill="none" stroke="${lc}" stroke-width="${w}" stroke-linecap="round"/>`;
  const dot = (cx, cy, r = .17) => `<circle cx="${n3(cx)}" cy="${n3(cy)}" r="${r}" fill="${fill}" stroke="${lc}" stroke-width="${W * .8}"/>`;
  const ts = pts => stitchSvg(pts, st, th), rect = (a, b, c, d) => [[a, b], [c, b], [c, d], [a, d]], ins = .18;
  let body = '', stitch = '';
  switch (e.kind) {
    case 'pocket-patch': { const r = Math.min(.6, e.w * .15); body = shape([[x0, y0], ...bez([x0, y1 - r], [x0, y1], [x0, y1], [x0 + r, y1], 4), ...bez([x1 - r, y1], [x1, y1], [x1, y1], [x1, y1 - r], 4), [x1, y0]]);
      stitch = ts([[x0 + ins, y0], [x0 + ins, y1 - ins - r * .5], [x0 + ins + r * .5, y1 - ins], [x1 - ins - r * .5, y1 - ins], [x1 - ins, y1 - ins - r * .5], [x1 - ins, y0]]) + ts([[x0, y0 + .7], [x1, y0 + .7]]); break; }
    case 'pocket-flap': { const fy = y0 + e.h * .34; body = shape(rect(x0, y0 + e.h * .08, x1, y1)) + shape([[x0 - .1, y0], [x1 + .1, y0], [x1 + .1, fy], [e.x, fy + e.h * .1], [x0 - .1, fy]]) + dot(e.x, fy - .05);
      stitch = ts([[x0 + ins - .1, y0 + .15], [x0 + ins - .1, fy - .1], [e.x, fy + e.h * .1 - .22], [x1 - ins + .1, fy - .1], [x1 - ins + .1, y0 + .15]]) + ts([[x0 + ins, fy + .3], [x0 + ins, y1 - ins], [x1 - ins, y1 - ins], [x1 - ins, fy + .3]]); break; }
    case 'pocket-welt': body = shape(rect(x0, y0, x1, y1)) + line([[x0 + .1, e.y], [x1 - .1, e.y]], W * .8);
      stitch = ts([[x0 + .08, y0 + .08], [x1 - .08, y0 + .08], [x1 - .08, y1 - .08], [x0 + .08, y1 - .08], [x0 + .08, y0 + .08]]) + stitchSvg([[x0 + .05, y0], [x0 + .05, y1]], 'bartack', th) + stitchSvg([[x1 - .05, y0], [x1 - .05, y1]], 'bartack', th); break;
    case 'pocket-cargo': { const fy = y0 + e.h * .28; body = shape(rect(x0, y0 + .2, x1, y1)) + line([[e.x - e.w * .16, fy], [e.x - e.w * .16, y1]], W * .7) + line([[e.x + e.w * .16, fy], [e.x + e.w * .16, y1]], W * .7) + shape(rect(x0 - .1, y0, x1 + .1, fy)) + dot(e.x, fy - .3, .14);
      stitch = ts([[x0, fy - ins], [x1, fy - ins]]) + ts([[x0 + ins, fy + .2], [x0 + ins, y1 - ins], [x1 - ins, y1 - ins], [x1 - ins, fy + .2]]); break; }
    case 'pocket-kangaroo': { const R = bez([e.x + e.w * .3, y0], [e.x + e.w * .42, y0 + e.h * .35], [e.x + e.w * .5, y0 + e.h * .55], [x1, y1]), Lf = bez([x0, y1], [e.x - e.w * .5, y0 + e.h * .55], [e.x - e.w * .42, y0 + e.h * .35], [e.x - e.w * .3, y0]);
      body = shape([[e.x - e.w * .3, y0], ...R, ...Lf.slice(0, -1)]); stitch = ts(offsetPts(R, -ins)) + ts(offsetPts(Lf, -ins)) + ts([[e.x - e.w * .3 + .1, y0 + ins], [e.x + e.w * .3 - .1, y0 + ins]]); break; }
    case 'pocket-slant': { const a = f > 0 ? [x0, y0] : [x1, y0], b = f > 0 ? [x1, y1] : [x0, y1]; body = line([a, b]); stitch = ts(offsetPts([a, b], ins * f)) + stitchSvg([a, [a[0], a[1] + .35]], 'bartack', th) + stitchSvg([b, [b[0], b[1] - .35]], 'bartack', th); break; }
    case 'pocket-jean': { const a = f > 0 ? [x0, y0] : [x1, y0], b = f > 0 ? [x1, y1] : [x0, y1], cv = bez(a, [a[0], a[1] + e.h * .75], [a[0] + (b[0] - a[0]) * .35, b[1]], b);
      const cx0 = f > 0 ? x1 - e.w * .42 : x0 + e.w * .08, coin = rect(cx0, y0 + .15, cx0 + e.w * .34, y0 + e.h * .5);
      body = line(cv) + shape(coin); stitch = ts(offsetPts(cv, -ins * f)) + ts(offsetPts(cv, -ins * 1.8 * f)) + ts([[coin[0][0] + .1, coin[3][1] - .1], [coin[1][0] - .1, coin[3][1] - .1]]); break; }
    case 'pocket-zip': body = shape(rect(x0, e.y - .14, x1, e.y + .14)) + line([[x0 + .05, e.y], [x1 - .05, e.y]], .12).replace('stroke-linecap="round"', 'stroke-dasharray=".05 .05"') + shape(rect(x1 - .05, e.y - .1, x1 + .45, e.y + .1));
      stitch = ts([[x0, e.y - .26], [x1, e.y - .26]]) + ts([[x0, e.y + .26], [x1, e.y + .26]]); break;
    case 'pleat': { const n = Math.min(Math.max(Math.round(e.count || 1), 1), 3);
      for (let i = 0; i < n; i++) { const xi = e.x + i * .55 * f; body += line([[xi, y0], [xi, y0 + e.h * .32]]) + `<path d="${pathD([[xi, y0 + e.h * .32], [xi + .05 * f, y1]])}" fill="none" stroke="${lc}" stroke-width="${W * .5}" stroke-dasharray=".25 .14" opacity=".7"/>`; stitch += stitchSvg([[xi - .12 * f, y0 + .05], [xi - .12 * f, y0 + .5]], 'bartack', th); } break; }
    case 'drawcord': { const cord = (ex, dir) => { const pts = bez([ex, y0], [ex, y0 + e.h * .45], [ex + dir * .5, y0 + e.h * .7], [ex + dir * .35, y1]); const end = pts[pts.length - 1];
      return `<path d="${pathD(pts)}" fill="none" stroke="${lc}" stroke-width=".2" stroke-linecap="round"/><path d="${pathD(pts)}" fill="none" stroke="${fill}" stroke-width=".11" stroke-linecap="round"/>` + shape(rect(end[0] - .09, end[1] - .1, end[0] + .09, end[1] + .45)) + dot(ex, y0, .16); };
      body = cord(x0, -1) + cord(x1, 1); break; }
    case 'zip': body = shape(rect(e.x - .2, y0, e.x + .2, y1)) + line([[e.x, y0 + .1], [e.x, y1]], .14).replace('stroke-linecap="round"', 'stroke-dasharray=".06 .05"') + shape([[e.x - .14, y0 - .05], [e.x + .14, y0 - .05], [e.x + .1, y0 + .7], [e.x - .1, y0 + .7]]);
      stitch = ts([[e.x - .38, y0], [e.x - .38, y1]]) + ts([[e.x + .38, y0], [e.x + .38, y1]]); break;
    case 'placket': { const nb = Math.max(2, Math.round(e.h / 3)); body = shape(rect(x0, y0, x1, y1)); for (let i = 0; i < nb; i++) body += dot(e.x, y0 + (i + .5) * e.h / nb, Math.min(.22, e.w * .22));
      stitch = ts([[x0 + .12, y0], [x0 + .12, y1]]) + ts([[x1 - .12, y0], [x1 - .12, y1]]); break; }
    // one button (a button-down collar's point, a cuff): a disc with its two holes
    case 'button': { const r = Math.max(.08, Math.min(e.w, e.h) / 2); body = dot(e.x, e.y, n3(r)) + `<circle cx="${n3(e.x - r * .32)}" cy="${n3(e.y)}" r="${n3(r * .16)}" fill="${lc}"/><circle cx="${n3(e.x + r * .32)}" cy="${n3(e.y)}" r="${n3(r * .16)}" fill="${lc}"/>`; break; }
    case 'erase': body = `<rect x="${n3(x0)}" y="${n3(y0)}" width="${n3(e.w)}" height="${n3(e.h)}" rx=".15" fill="${fill}"/>`; break;
  }
  return { body, stitch };
}
// where a new detail starts on a piece, in inches (the sample size), so it lands somewhere sensible before it is dragged
export function defaultDetail(kind, p, view = 'front') {
  const S = STYLES[p.style], m = measurementsFor(p, 'M'), top = S.kind === 'top', bottom = S.kind === 'bottom', half = top ? m.chest / 2 : bottom ? m.waist / 2 : 4;
  const at = (x, y, w, h, extra = {}) => ({ kind, view, x: r8(x), y: r8(y), w: r8(w), h: r8(h), ...extra }), down = (x, top, w, h, extra) => at(x, top + h / 2, w, h, extra); // down: placed by its top edge
  if (kind === 'pleat') return down(bottom ? half * .35 : 0, bottom ? (m.waistband || 1.5) : 6, .1, bottom ? 9 : 6, { count: 2 });
  if (kind === 'drawcord') return bottom ? down(0, (m.waistband || 1.5) * .6, 1.6, 7) : down(0, (m.neckDropFront || 3) + .6, 3, 8);
  if (kind === 'zip') return bottom ? down(0, 1.5, .4, 7) : down(0, 1, .4, Math.max(8, (m.length || 26) - 2));
  if (kind === 'placket') return down(0, top ? (m.neckDropFront || 3) : 1.5, 1.25, top ? 7 : 6);
  if (kind === 'pocket-kangaroo') return at(0, top ? m.length * .66 : 10, Math.min(13, half * 1.15), 7);
  if (kind === 'pocket-welt') return at(bottom ? half * .55 : half * .45, bottom ? 4 : m.length * .66, 5.5, .6);
  if (kind === 'pocket-zip') return at(half * .45, top ? m.length * .4 : 6, 5, .3);
  if (kind === 'pocket-slant' || kind === 'pocket-jean') return at(half * .62, bottom ? (m.waistband || 1.5) + 2.2 : 12, half * .45, 4.5, { flip: false });
  if (kind === 'pocket-cargo') return at(bottom ? half * .8 : half * .5, bottom ? (m.rise || 12) + 3 : m.length * .55, 7, 8);
  if (kind === 'button') return at(0, top ? (m.neckDropFront || 3) + 1 : 1, .5, .5); // a button: on the centre front, under the neck (or on the waistband)
  if (kind === 'erase') return at(top ? 0 : half * .5, top ? m.length * .62 : 8, 6, 5);
  return at(half * (top ? .5 : .55), top ? 9.5 : bottom ? 6 : 3, top ? 4.5 : 6, top ? 5 : 6.5);
}
// a part from the add-on sheets, first placed where that kind of part usually goes, at its usual size
export function defaultPart(id, p, view = 'front') {
  const q = partOf(id); if (!q) return null;
  const S = STYLES[p.style], m = measurementsFor(p, 'M'), top = S.kind === 'top', bottom = S.kind === 'bottom', half = top ? m.chest / 2 : bottom ? m.waist / 2 : 4;
  const w = Math.min(q.width, half * 1.6), h = r8(w / (q.aspect || 1)), at = (x, y) => ({ type: 'part', part: id, view, x: r8(x), y: r8(y), w: r8(w), h, name: q.label });
  if (q.kind === 'zips') return q.sew ? at(0, (top ? (m.length || 26) : 9) / 2) : at(0, top ? 5 : 3);
  if (q.kind === 'hardware') return at(half * .45, top ? Math.max(6, m.length * .3) : bottom ? (m.waistband || 1.5) / 2 : 2);
  if (q.kind === 'collars') return at(0, h / 2 - .4);
  if (q.kind === 'buttons') return at(0, top ? 4 : 1);
  if (q.kind === 'pockets') return at(bottom ? half * .55 : half * .45, top ? Math.max(8, m.length * .35) : bottom ? (m.waistband || 1.5) + 4 : 3);
  return at(0, top ? m.length * .5 : bottom ? 8 : 2);
}
// what the edits say, the way the spec sheet and the tech pack write them
export function describeEdit(e, p) {
  const v = e.view === 'back' ? 'Back' : 'Front', thread = hexOf(e.thread) ? ` in ${hexOf(e.thread)} thread` : '';
  if (e.type === 'stitch') { const L = e.pts.slice(1).reduce((a, q, i) => a + Math.hypot(q[0] - e.pts[i][0], q[1] - e.pts[i][1]), 0); return `${v}: ${STITCHES[e.stitch] || 'Stitch'}${thread}${e.spi ? `, ${e.spi} stitches an inch` : ''}, ${fmt(L)} long`; }
  if (e.type === 'block') return `${v}: ${e.name || 'Colour block'} in ${hexOf(e.color) || 'the main colour'}`;
  if (e.type === 'rub') return `${v}: a line of the sketch rubbed out`;
  if (e.type === 'ai') return `${v}: redrawn: ${e.prompt || 'a change'} (${fmt(e.w)} × ${fmt(e.h)})`;
  if (e.type === 'part') { const q = partOf(e.part); return `${v}: ${e.name || q?.label || 'Part'} (${/^own-/.test(q?.id || '') ? 'our drawing' : 'from the add-on sheet'} ${q?.id || ''}), ${fmt(e.w)} × ${fmt(e.h)}, ${describe({ ...e, name: e.name || q?.label || 'the part' }, p)}${e.flip ? ', mirrored' : ''}`; }
  const name = e.kind === 'pleat' ? `${{ 1: 'Single', 2: 'Double', 3: 'Triple' }[Math.min(Math.max(Math.round(e.count || 1), 1), 3)]} pleat` : DETAILS[e.kind] || 'Detail';
  if (e.kind === 'erase') return `${v}: covered over (${fmt(e.w)} × ${fmt(e.h)})`;
  return `${v}: ${name}, ${fmt(e.w)} × ${fmt(e.h)}, ${describe({ ...e, name }, p)}; topstitch ${(STITCHES[e.stitch] || 'single needle').toLowerCase()}${thread}${hexOf(e.color) ? `; ${hexOf(e.color)}` : ''}`;
}
// a colour block can follow a whole panel's outline (traced from the sketch: src/lab-flat-panels.js), so it keeps more points, more finely
const r32 = v => Math.round(v * 32) / 32;
const cleanPts = (a, min, max = 60, round = r8) => { const pts = (Array.isArray(a) ? a : []).slice(0, max).map(q => [round(Math.min(Math.max(Number(q?.[0]) || 0, -60), 60)), round(Math.min(Math.max(Number(q?.[1]) || 0, -30), 80))]); return pts.length >= min ? pts : null; };
export function cleanEdits(list) {
  const num = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) ? r8(Math.min(Math.max(n, lo), hi)) : d; };
  return (Array.isArray(list) ? list : []).slice(0, 60).map((e, i) => {
    const base = { id: /^[a-z0-9-]{1,40}$/i.test(String(e?.id || '')) ? String(e.id) : 'e' + i, view: e?.view === 'back' ? 'back' : 'front' };
    if (e?.type === 'stitch') { const pts = cleanPts(e.pts, 2); return pts && { ...base, type: 'stitch', pts, stitch: STITCHES[e.stitch] ? e.stitch : 'single', thread: hexOf(e.thread), spi: Math.round(num(e.spi, 0, 20, 0)) }; }
    // a stroke of the eraser over the sketch itself (its own lines rubbed out, in the garment's colour): points in inches and the stroke's width
    if (e?.type === 'rub') { const pts = cleanPts(e.pts, 1, 240, r32); return pts && { ...base, type: 'rub', pts, w: num(e.w, .05, 6, .4) }; }
    if (e?.type === 'block') { const pts = cleanPts(e.pts, 3, 240, r32); return pts && hexOf(e.color) && { ...base, type: 'block', pts, color: hexOf(e.color), name: String(e.name || '').replace(/\s+/g, ' ').trim().slice(0, 40), ...(e.traced ? { traced: true } : {}) }; }
    const box = { x: num(e?.x, -60, 60, 0), y: num(e?.y, -30, 80, 0), w: num(e?.w, .1, 40, 1), h: num(e?.h, .1, 40, 1) };
    if (e?.type === 'ai') return /^[0-9a-f-]{36}$/i.test(String(e.art || '')) && { ...base, type: 'ai', ...box, art: e.art, prompt: String(e.prompt || '').replace(/\s+/g, ' ').trim().slice(0, 200) };
    if (e?.type === 'part' && partOf(e.part)) return { ...base, type: 'part', part: e.part, ...box, flip: Boolean(e.flip), name: String(e.name || '').replace(/\s+/g, ' ').trim().slice(0, 60) };
    if (e?.type === 'detail' && DETAILS[e.kind]) return { ...base, type: 'detail', kind: e.kind, ...box, count: Math.round(num(e.count, 1, 3, 1)), flip: Boolean(e.flip), stitch: STITCHES[e.stitch] ? e.stitch : 'single', thread: hexOf(e.thread), color: hexOf(e.color) };
    return null;
  }).filter(Boolean);
}

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// labels drawn by the server use the brand font, which has ½ ¼ ¾ but no eighths: those are written out ("3⅞" reads "3 7/8")
const EIGHTHS = { '⅛': '1/8', '⅜': '3/8', '⅝': '5/8', '⅞': '7/8' };
const eighths = t => String(t ?? '').replace(/(\d?)([⅛⅜⅝⅞])/g, (_, d, f) => `${d ? d + ' ' : ''}${EIGHTHS[f]}`);
// templateHref: where the page finds a sketch's file (the service passes data URLs, so a saved or printed sheet stands on its own)
// maskHref: where it finds the sketch's silhouette (src/lab-flat-mask.js): the colour fills the garment inside it and nothing outside it
export const MASK_URL = file => `/lab/flat-masks/${file.replace(/\.svg$/, '.png')}`;
export const TEMPLATE_URL = file => `/lab/flat-templates/${file}`;
export const PART_URL = file => `/lab/flat-parts/${file}`;
export const partOf = id => FLAT_PARTS.find(q => q.id === id) || null;
// a cropped body (drawingOf's cut): the sketch drawn twice, everything above the cut (and the long sleeves beside it) as it is, and the body
// below it (the hem band) moved up by the cut, so the hem, its stitching and the band are the sketch's own
// the sketch's silhouette as it is drawn, in inches (its outline, with a cropped body's cut taken out): what a wash and distressing are placed by
export function silhouetteOf(d) {
  if (!d?.v?.clip?.length) return null; const c = d.cut;
  return d.v.clip.map(([x, y]) => { if (c && y > c.y && Math.abs(x - d.ox) < c.half) y = y >= c.y + c.h ? y - c.h : c.y; return [(x - d.ox) / d.sx, (y - d.oy) / d.sy]; });
}
// where a wash and distressing go on a view of the flat: its edges as drawn (silhouetteOf, the drawn hem) and its neck, in inches (src/lab-wash.js washSvg)
export function washGeo(p, view = 'front', size = p.size || 'M') {
  const kd = STYLES[p.style]?.kind, mm = measurementsFor(p, size), d = drawingOf(p, view, size), b = d ? d.box : geometry(p, view, size).bounds, sil = silhouetteOf(d);
  const hemY = d?.v.hemY != null ? (d.v.hemY - d.oy) / d.sy - (d.cut ? d.cut.h / d.sy : 0) : b.y1, neck = ribNeck(p, d);
  if (kd === 'top' && mm.chest) return { kind: 'top', half: mm.chest / 2, neckY: view === 'back' ? (mm.neckDropBack ?? 1) : (mm.neckDropFront ?? 3), neckHalf: (mm.neckWidth || 7) / 2, neckRib: mm.neckRib || NECKLINES.find(q => q.id === p.neckline)?.rib || .75, neck: Boolean(neck), vNeck: neck === 'v' && view !== 'back', hemY: Math.min(hemY, b.y1), hemRib: mm.hemRib || 0, cuff: mm.cuffRib || 0, longSleeve: (mm.sleeve || 0) > 14, hood: Boolean(STYLES[p.style]?.hood), sil };
  if (kd === 'bottom' && mm.rise) return { kind: 'bottom', waistband: mm.waistband || 1.5, rise: mm.rise, hemY: b.y1, sil };
  return null;
}
// a round ribbed neck, which a wash darkens and distressing wears ('round' or 'v'): the neckline chosen in the Studio, or a crew-necked knit
// top's sketch. A hood, a collar, a stand, a placket or an open or strapless neck has none (null)
const CREW_STYLES = new Set(['tee', 'longsleeve', 'crewneck', 'tank', 'dress', 'bodysuit']);
const NOT_CREW = /v-?neck|collar|polo|zip|mock|turtle|scoop|square|plunge|halter|strapless|shoulder|henley|wrap|tie|cross|open|racer|slip|column|gown|maxi|jersey|cami|bustier|corset|tube|layered/;
function ribNeck(p, d) {
  if (p.neckline) return ['thin', 'regular'].includes(p.neckline) ? 'round' : p.neckline === 'vneck' ? 'v' : null;
  return CREW_STYLES.has(p.style) && !STYLES[p.style]?.hood && !NOT_CREW.test(d?.t?.id || p.template || '') ? 'round' : null;
}
function cutOut(d, pid, inner) {
  const c = d.cut; if (!c) return inner;
  const [bx, by, bw, bh] = d.v.box, big = bh * 3, x0 = bx - 1, x1 = bx + bw + 1, L = Number.isFinite(c.half) ? d.ox - c.half : x0, R = Number.isFinite(c.half) ? d.ox + c.half : x1;
  const r = (x, y, w, h) => (w > 0 && h > 0 ? `<rect x="${n3(x)}" y="${n3(y)}" width="${n3(w)}" height="${n3(h)}"/>` : '');
  return `<defs><g id="${pid}-k">${inner}</g><clipPath id="${pid}-kt">${r(x0, by - big, x1 - x0, c.y - (by - big))}${r(x0, c.y, L - x0, big)}${r(R, c.y, x1 - R, big)}</clipPath><clipPath id="${pid}-kb">${r(L, c.y + c.h, R - L, by + bh - (c.y + c.h))}</clipPath></defs>`
    + `<use href="#${pid}-k" clip-path="url(#${pid}-kt)"/><g transform="translate(0 ${n3(-c.h)})"><use href="#${pid}-k" clip-path="url(#${pid}-kb)"/></g>`;
}
export function renderSvg(p, view = 'front', { placements = [], hrefs = {}, size = p.size || 'M', showPom = false, showDims = true, selected = null, findings = {}, scale = 22, title = '', templateHref = TEMPLATE_URL, partHref = PART_URL, editHrefs = {}, editable = false, selectedEdit = null, overlay = '', plain = false, background = true, templateSvg = null, alloverHref = '', maskHref = null, withArt = false, texture = null, tags = [], side = null, raster = false, washOnly = false, washHref = '', washAt = null } = {} /* raster: for the service to turn into a picture (sharp), not for a browser: the wash is drawn the same, by filters librsvg runs fast (src/lab-wash.js);  washOnly: to make a picture of the wash and distressing, on a clear ground and not yet cut to the garment (empty when the piece has none): 'wash' the wash alone, drawn past its box, 'wear' the distressing over washHref (the picture of the wash, cut at its box; washAt), or 'mask' the garment alone, whose alpha cuts them;  washHref: otherwise, that picture, cut to the garment, laid where the wash and distressing go instead of drawing them;  washAt: { w, h }, the size in pixels washHref was drawn at from an SVG of this view (sharp fits the viewBox to it, xMidYMid meet): laid over the same, each of its pixels falls where it was drawn;  side: one side of a cup alone ('front' | 'back'), for a picture of that side;  texture: { href, w, h } the cloth's shading tile (w × h inches of drawing per tile), multiplied over the garment so its colour shows through;  withArt: with plain, the placed graphics drawn too (the Studio's board);  alloverHref: the all-over print's repeat tile, laid over the cloth; templateSvg: the sketch's own markup, to draw it inline (the service: much faster to rasterise than a picture of the whole page); scale 0: no width and height, for nesting; editHrefs: the pictures of areas redrawn by the image model; plain: the drawing alone, no guides or labels */) {
  const g = geometry(p, view, size, { side }), d = drawingOf(p, view, size), b = d ? d.box : g.bounds, pad = 3.2, x0 = b.x0 - pad, y0 = b.y0 - pad - (title ? 1.2 : 0), W = b.x1 - b.x0 + pad * 2, H = b.y1 - b.y0 + pad * 2 + (title ? 1.2 : 0);
  const k = Math.max(1, Math.max(W, H) / 30), fs = .34 * k; // labels grow with the drawing, so they read at the size it is shown
  const sw = { outline: .07, seam: .035, stitch: .03, rib: .018, under: .05, cord: .05, label: .03 }, dash = { stitch: '.18 .12', label: '.15 .1' };
  const drawnArt = d && p.drawn?.template === d.t.id ? p.drawn[view] : null, drawnHref = drawnArt ? editHrefs[drawnArt] : null; // a view drawn from the picture, in its own colours
  const pid = `fb-${view}-${d ? d.t.id : p.style}`, clipDef = d?.v.clip ? `<clipPath id="${pid}-v"><polygon points="${d.v.clip.map(q => q.join(',')).join(' ')}"/></clipPath>` : '';
  const parts = d && drawnHref ? `<image href="${esc(drawnHref)}" x="${b.x0.toFixed(3)}" y="${b.y0.toFixed(3)}" width="${(b.x1 - b.x0).toFixed(3)}" height="${(b.y1 - b.y0).toFixed(3)}" preserveAspectRatio="none"/>` : d ? `<svg x="${b.x0.toFixed(3)}" y="${b.y0.toFixed(3)}" width="${(b.x1 - b.x0).toFixed(3)}" height="${(b.y1 - b.y0).toFixed(3)}" viewBox="${d.vb.join(' ')}" preserveAspectRatio="none" overflow="hidden">${clipDef}${cutOut(d, pid, (() => { const tpl = templateSvg ? `<g${clipDef ? ` clip-path="url(#${pid}-v)"` : ''}><svg x="${d.t.page[0]}" y="${d.t.page[1]}" width="${d.t.page[2]}" height="${d.t.page[3]}" viewBox="${d.t.page.join(' ')}">${templateSvg(d.t.file)}</svg></g>` : `<image href="${esc(templateHref(d.t.file))}" x="${d.t.page[0]}" y="${d.t.page[1]}" width="${d.t.page[2]}" height="${d.t.page[3]}"${clipDef ? ` clip-path="url(#${pid}-v)"` : ''}/>`; const mh = maskHref ? maskHref(d.t.file) : null; if (!mh) return tpl; const r = `x="${d.t.page[0]}" y="${d.t.page[1]}" width="${d.t.page[2]}" height="${d.t.page[3]}" preserveAspectRatio="none"`; return `<mask id="${pid}-m" maskUnits="userSpaceOnUse" ${r.replace(' preserveAspectRatio="none"', '')}><image href="${esc(mh)}" ${r}/></mask><g mask="url(#${pid}-m)"><image href="${esc(mh)}" ${r}${clipDef ? ` clip-path="url(#${pid}-v)"` : ''}/>${tpl}</g>`; })())}</svg>` : g.parts.map(pt => `<path d="${pt.d}" fill="${pt.kind === 'outline' || pt.kind === 'under' ? '#ffffff' : 'none'}" stroke="#141416" stroke-width="${sw[pt.kind] || .035}"${dash[pt.kind] ? ` stroke-dasharray="${dash[pt.kind]}"` : ''} stroke-linejoin="round" stroke-linecap="round"/>`).join('');
  // the edits: the sketch, its cover-ups and redrawn areas are one drawing, recoloured as a whole (the garment's colour) and again inside
  // each colour block; details and stitch lines are drawn on top in their own colours
  const edits = (p.edits || []).filter(e => e.view === view), cloth = drawnHref ? '' : hexOf(p.color), blocks = edits.filter(e => e.type === 'block');
  const clothAt = e => { const bl = [...blocks].reverse().find(q => inside([e.x, e.y], q.pts)); return bl ? bl.color : cloth || '#ffffff'; };
  const hit = (e, inner) => editable ? `<g data-ed="${esc(e.id)}">${inner}</g>` : inner;
  const box = e => `<rect x="${n3(e.x - e.w / 2 - .15)}" y="${n3(e.y - e.h / 2 - .15)}" width="${n3(e.w + .3)}" height="${n3(e.h + .3)}" fill="#ffffff" fill-opacity="0"${e.id === selectedEdit ? ' stroke="#2a6df4" stroke-width=".05" stroke-dasharray=".18 .1"' : ''}/>`;
  // a neckline chosen to replace the sketch's (src/lab-neck.js): its cover goes under with the sketch, the new one is drawn over
  const nk = p.neckline ? necklineSvg(p, view, measurementsFor(p, size), { cloth: cloth || '#ffffff', line: lineFor(cloth) }) : { under: '', over: '' };
  const under = edits.filter(e => (e.type === 'detail' && e.kind === 'erase') || (e.type === 'ai' && editHrefs[e.art]) || (e.type === 'part' && partOf(e.part))).map(e => e.type === 'ai' || e.type === 'part'
    ? `<image href="${esc(e.type === 'ai' ? editHrefs[e.art] : partHref(partOf(e.part).file))}" x="${n3(e.x - e.w / 2)}" y="${n3(e.y - e.h / 2)}" width="${n3(e.w)}" height="${n3(e.h)}" preserveAspectRatio="none"${e.flip ? ` transform="translate(${n3(2 * e.x)} 0) scale(-1 1)"` : ''}/>`
    : `<rect x="${n3(e.x - e.w / 2)}" y="${n3(e.y - e.h / 2)}" width="${n3(e.w)}" height="${n3(e.h)}" rx=".15" fill="#ffffff"/>`).join('') + nk.under
    // the eraser on the sketch: its strokes go under with the sketch, so they take the garment's colour and its cloth like the rest of it
    // (inside the garment's outline only: rubbed past its edge, on the empty page, they would show as blobs of the garment's colour)
    + (edits.some(e => e.type === 'rub') ? `<g mask="url(#${pid}-rm)">${edits.filter(e => e.type === 'rub').map(e => `<path d="${e.pts.length > 1 ? pathD(e.pts) : `M ${n3(e.pts[0][0])} ${n3(e.pts[0][1])} l .001 0`}" fill="none" stroke="#ffffff" stroke-width="${n3(e.w)}" stroke-linecap="round" stroke-linejoin="round"/>`).join('')}</g>` : '');
  // the garment's own outline, as a mask: wherever the sketch is (its lines and its body), white
  const rubMask = edits.some(e => e.type === 'rub') ? `<g id="${pid}-s">${parts}</g><filter id="${pid}-rw" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 1 0"/></filter><mask id="${pid}-rm" maskUnits="userSpaceOnUse" x="-200" y="-200" width="400" height="400"><use href="#${pid}-s" filter="url(#${pid}-rw)"/></mask>` : '';
  const defs = `<defs>${rubMask}<g id="${pid}-b">${rubMask ? `<use href="#${pid}-s"/>` : parts}${under}</g>${cloth ? tintFilter(`${pid}-t`, cloth) : ''}${blocks.map((e, i) => tintFilter(`${pid}-t${i}`, e.color) + `<clipPath id="${pid}-c${i}"><path d="${pathD(e.pts)} Z"/></clipPath>`).join('')}</defs>`;
  // the cloth's own surface: a grey shading tile (the close-up spread around a light mean and mirrored to repeat without seams: photoShade in
  // src/lab-photo-tint.js), multiplied over the drawn colour
  // (and any colour blocks and pockets) inside the garment only, so a picked colour and a picked cloth show together
  function textureSvg() {
    if (!texture?.href || !(texture.w > 0) || !(texture.h > 0)) return '';
    return `<defs><pattern id="${pid}-tx" patternUnits="userSpaceOnUse" x="0" y="0" width="${n3(texture.w)}" height="${n3(texture.h)}"><image href="${esc(texture.href)}" x="-.01" y="-.01" width="${n3(texture.w + .02)}" height="${n3(texture.h + .02)}" preserveAspectRatio="none"/></pattern>`
      + `<filter id="${pid}-tw" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 1 0"/></filter><mask id="${pid}-tm" maskUnits="userSpaceOnUse" x="${x0}" y="${y0}" width="${W}" height="${H}"><use href="#${pid}-b" filter="url(#${pid}-tw)"/></mask></defs>`
      + `<g mask="url(#${pid}-tm)" style="mix-blend-mode:multiply" pointer-events="none"><rect x="${x0}" y="${y0}" width="${W}" height="${H}" fill="url(#${pid}-tx)"/></g>`;
  }
  // the wash and the distressing (src/lab-wash.js), inside the garment only. For a picture the service makes, they can come as a picture of
  // that layer alone, laid over the same box (washHref): drawn, the wash's filters and the garment's mask redraw the sketch and fill the
  // whole box, which is slow in librsvg. The service makes the picture once a view (washOnly), shared by the sheet and the flat pictures:
  // a soft wash at a lower resolution, then the distressing over it and the garment's outline that cuts both at the flats' own
  // (src/lab-flats-routes.js washPictures). The fringe a distressed hem hangs past the garment is drawn as it is either way.
  const washLayer = (layer, masked = true, bleed = null) => { const kd = STYLES[p.style]?.kind, geo = washGeo(p, view, size), ws = washSvg(p, { box: b, mask: masked ? `${pid}-gm` : null, pid, kind: kd, view, cloth: cloth || '#ffffff', geo, raster, layer, bleed });
    return ws && masked && layer !== 'fringe' ? `<defs><filter id="${pid}-gw" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 1 0"/></filter><mask id="${pid}-gm" maskUnits="userSpaceOnUse" x="${x0}" y="${y0}" width="${W}" height="${H}"><use href="#${pid}-b" filter="url(#${pid}-gw)"/></mask></defs>${ws}` : ws; };
  // a picture of this view w × h pixels, laid where it was drawn: over the box those pixels covered, the viewBox fitted in it and centred
  // (xMidYMid meet), so drawn at that size again each of its pixels falls on the one it was drawn from
  const picture = (href, { w, h }, extra = '') => { const vb = [x0, y0, W, H].map(n => +n.toFixed(2)), s = Math.min(w / vb[2], h / vb[3]);
    return `<image href="${esc(href)}" x="${vb[0] - (w / s - vb[2]) / 2}" y="${vb[1] - (h / s - vb[3]) / 2}" width="${w / s}" height="${h / s}" preserveAspectRatio="none"${extra}/>`; };
  if (washOnly) {
    const wear = washOnly === 'mask' ? `<use href="#${pid}-b"/>` : washOnly === 'wash' ? washLayer('wash', false, { x0, y0, x1: x0 + W, y1: y0 + H })
      : (() => { const dd = washLayer('distress', false); return washHref || dd ? `${washHref ? `<clipPath id="${pid}-wx"><rect x="${n3(b.x0)}" y="${n3(b.y0)}" width="${n3(b.x1 - b.x0)}" height="${n3(b.y1 - b.y0)}"/></clipPath>${picture(washHref, washAt, ` clip-path="url(#${pid}-wx)"`)}` : ''}${dd}` : ''; })();
    return wear ? `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="${x0.toFixed(2)} ${y0.toFixed(2)} ${W.toFixed(2)} ${H.toFixed(2)}"${scale ? ` width="${(W * scale).toFixed(0)}" height="${(H * scale).toFixed(0)}"` : ''}>${defs}${wear}</svg>` : '';
  }
  const washPart = washHref && washAt ? picture(washHref, washAt, ' pointer-events="none"') + washLayer('fringe') : washLayer('all');
  const drawing = `${defs}<use href="#${pid}-b"${cloth ? ` filter="url(#${pid}-t)"` : ''}/>${blocks.map((e, i) => `<g clip-path="url(#${pid}-c${i})"><use href="#${pid}-b" filter="url(#${pid}-t${i})"/></g>`).join('')}`
    // an all-over print: the repeat laid across the cloth (only where the sketch has cloth), then the sketch's lines again on top
    + (p.allover && alloverHref ? `<defs><pattern id="${pid}-ao" patternUnits="userSpaceOnUse" x="0" y="0" width="${n3(p.allover.w)}" height="${n3(p.allover.h)}"><image href="${esc(alloverHref)}" width="${n3(p.allover.w)}" height="${n3(p.allover.h)}" preserveAspectRatio="none"/></pattern>`
      + `<filter id="${pid}-aw" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 1 0"/></filter><mask id="${pid}-am" maskUnits="userSpaceOnUse" x="${x0}" y="${y0}" width="${W}" height="${H}"><use href="#${pid}-b" filter="url(#${pid}-aw)"/></mask>`
      + `<filter id="${pid}-al" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="${(() => { const l = rgbOf(lineFor(cloth)); return `0 0 0 0 ${l[0].toFixed(4)} 0 0 0 0 ${l[1].toFixed(4)} 0 0 0 0 ${l[2].toFixed(4)} -.2126 -.7152 -.0722 1 0`; })()}"/></filter></defs>`
      + `<rect x="${x0}" y="${y0}" width="${W}" height="${H}" fill="url(#${pid}-ao)" mask="url(#${pid}-am)"/><use href="#${pid}-b" filter="url(#${pid}-al)"/>` : '')
    + (editable ? blocks.map(e => hit(e, `<path d="${pathD(e.pts)} Z" fill="#ffffff" fill-opacity="0"${e.id === selectedEdit ? ' stroke="#2a6df4" stroke-width=".05" stroke-dasharray=".18 .1"' : ''}/>`)).join('') + edits.filter(e => e.type === 'ai' || e.type === 'part' || (e.type === 'detail' && e.kind === 'erase')).map(e => hit(e, box(e))).join('') : '')
    + edits.filter(e => e.type === 'detail' && e.kind !== 'erase').map(e => { const o = detailSvg(e, clothAt(e)); return hit(e, (editable ? box(e) : '') + o.body + o.stitch); }).join('')
    + nk.over
    + textureSvg()
    // the wash and the distressing (src/lab-wash.js), inside the garment only
    + washPart
    + edits.filter(e => e.type === 'stitch').map(e => hit(e, (editable ? `<path d="${pathD(e.pts)}" fill="none" stroke="#ffffff" stroke-opacity="0" stroke-width=".45"/>` : '') + stitchSvg(e.pts, e.stitch, hexOf(e.thread) || lineFor(cloth)) + (e.id === selectedEdit ? `<path d="${pathD(e.pts)}" fill="none" stroke="#2a6df4" stroke-width=".02"/>` : ''))).join('');
  const T = (x, y, s, t, a = 'middle', c = '#141416', wgt = 500) => `<text x="${x.toFixed(2)}" y="${y.toFixed(2)}" font-size="${s}" text-anchor="${a}" fill="${c}" font-family="Space Grotesk, Helvetica, Arial, sans-serif" font-weight="${wgt}">${esc(eighths(t))}</text>`;
  const arrow = (a, bb, label, col = '#2a6df4') => { const mx = (a[0] + bb[0]) / 2, my = (a[1] + bb[1]) / 2, vert = Math.abs(bb[1] - a[1]) > Math.abs(bb[0] - a[0]); return `<g pointer-events="none"><line x1="${a[0]}" y1="${a[1]}" x2="${bb[0]}" y2="${bb[1]}" stroke="${col}" stroke-width=".03" stroke-dasharray=".14 .08"/><circle cx="${a[0]}" cy="${a[1]}" r=".07" fill="${col}"/><circle cx="${bb[0]}" cy="${bb[1]}" r=".07" fill="${col}"/>${label ? `<rect x="${(vert ? mx + .15 : mx - label.length * fs * .3)}" y="${(vert ? my - fs * .9 : my - fs * 1.75)}" width="${label.length * fs * .6 + .1}" height="${fs * 1.35}" rx=".1" fill="#ffffff" opacity=".92"/>${T(vert ? mx + .2 + label.length * fs * .3 : mx, vert ? my + fs * .3 : my - fs * .75, fs, label, 'middle', col, 600)}` : ''}</g>`; };
  // what a cup's sides show of its wrap: each graphic placed on the wrap (the 'back' view), drawn where it falls on the side that faces it. The
  // wrap is cut into upright strips, each drawn as wide as that part of the round cup looks from the side (narrower toward the edges), and on
  // a cup that tapers in bands down it, each as wide as the cup is there. Not to be dragged here: it is moved on the wrap.
  const artOf = q => { const rt = rotOf(q); return `<g${rt ? ` transform="rotate(${rt} ${q.x} ${q.y})"` : ''}>${hrefs[q.id] ? `<image href="${esc(hrefs[q.id])}" x="${q.x - q.w / 2}" y="${q.y - q.h / 2}" width="${q.w}" height="${q.h}" preserveAspectRatio="none"/>` : `<rect x="${q.x - q.w / 2}" y="${q.y - q.h / 2}" width="${q.w}" height="${q.h}" fill="#4bff9a" opacity=".35"/>`}</g>`; };
  const onWrap = g.wrapOn ? placements.filter(z => z.view === 'back') : [];
  let wrapShown = '';
  if (onWrap.length) { const w = g.wrapOn, N = 28;
    wrapShown = `<defs><g id="${pid}-wa">${onWrap.map(artOf).join('')}</g></defs><g pointer-events="none" data-wrap-shown="${onWrap.length}">`;
    for (const c of w.centres) for (const j of [-1, 0, 1]) { // the wrap as it lies, and once round either way: its ends come round to the back
      const lo = Math.max(-w.W / 2 + j * w.C, c.s - w.C / 4), hi = Math.min(w.W / 2 + j * w.C, c.s + w.C / 4); if (hi - lo < 1e-3) continue; // the stretch of it within a quarter turn of this side's centre
      const n = Math.max(1, Math.ceil((hi - lo) / (w.C / 2) * N));
      for (let i = 0; i < n; i++) { const s0 = lo + (hi - lo) * i / n, s1 = lo + (hi - lo) * (i + 1) / n, a0 = (s0 - c.s) * 2 * Math.PI / w.C, a1 = (s1 - c.s) * 2 * Math.PI / w.C;
        for (const row of w.rows) { const x0 = c.x + row.half * Math.sin(a0), x1 = c.x + row.half * Math.sin(a1) + .004; if (x1 - x0 < .002) continue;
          wrapShown += `<svg x="${n3(x0)}" y="${n3(row.y0)}" width="${n3(x1 - x0)}" height="${n3(row.y1 - row.y0 + .004)}" viewBox="${n3(s0 - j * w.C)} ${n3(row.y0)} ${n3(s1 - s0)} ${n3(row.y1 - row.y0)}" preserveAspectRatio="none"><use href="#${pid}-wa"/></svg>`; } } }
    wrapShown += '</g>'; }
  // a cup's own words on its drawings: which side is which, the centres marked on the wrap and what is said under it (src/lab-goods.js)
  let marks = '';
  if (g.labels) marks += g.labels.map(l => T(l.x, l.y, fs * .9, l.text, 'middle', '#727278')).join('');
  if (g.wrap) { const r = bounds(g.outline), rowsUsed = [];
    for (const k of g.guides || []) { const wd = k.label.length * fs * .42, row = [0, 1, 2].find(i => !(rowsUsed[i] || []).some(x => Math.abs(x.x - k.x) < (x.wd + wd) / 2 + .2)) ?? 0; (rowsUsed[row] ||= []).push({ x: k.x, wd });
      marks += `<line x1="${n3(k.x)}" y1="${n3(r.y0 - .3 - row * fs * 1.25)}" x2="${n3(k.x)}" y2="${n3(r.y1 + .3)}" stroke="#2a6df4" stroke-width=".025" stroke-dasharray=".25 .12" pointer-events="none"/>${T(Math.min(Math.max(k.x, r.x0 + wd / 2 - .6), r.x1 - wd / 2 + .6), r.y0 - .45 - row * fs * 1.25, fs * .8, k.label, 'middle', '#2a6df4', 600)}`; }
    marks += (g.notes || []).map((nt, i) => T((r.x0 + r.x1) / 2, r.y1 + 1.75 + i * fs * 1.25, fs * .8, nt.t.replace('%', fmt(nt.v || 0)), 'middle', '#727278')).join(''); }
  let pl = '';
  const drawnX = side && g.bounds ? [g.bounds.x0 - .5, g.bounds.x1 + .5] : null; // one side of a cup alone: only what is placed on it
  for (const q of placements.filter(z => z.view === view && (!drawnX || (z.x >= drawnX[0] && z.x <= drawnX[1])))) {
    const lv = (findings[q.id] || []).some(f => f.level === 'fail') ? '#a02a20' : (findings[q.id] || []).some(f => f.level === 'warn') ? '#b07a00' : '#17603a';
    const rt = rotOf(q), turn = rt ? ` transform="rotate(${rt} ${q.x} ${q.y})"` : '', knob = q.id === selected ? `<line x1="${q.x}" y1="${q.y - q.h / 2}" x2="${q.x}" y2="${q.y - q.h / 2 - 1.1}" stroke="#17603a" stroke-width=".04" pointer-events="none"/><circle data-rot="${esc(q.id)}" cx="${q.x}" cy="${q.y - q.h / 2 - 1.1}" r=".38" fill="#4bff9a" stroke="#141416" stroke-width=".05" style="cursor:grab"><title>Drag to turn it</title></circle>`
      // the four corners: drag one to make it bigger or smaller (mouse, pen or finger), its shape kept and the opposite corner held still
      + [[-1, -1, 'nwse'], [1, -1, 'nesw'], [-1, 1, 'nesw'], [1, 1, 'nwse']].map(([sx, sy, c]) => { const hs = .2 * k; return `<rect data-rs="${esc(q.id)}" data-cx="${sx}" data-cy="${sy}" x="${n3(q.x + sx * q.w / 2 - hs)}" y="${n3(q.y + sy * q.h / 2 - hs)}" width="${n3(hs * 2)}" height="${n3(hs * 2)}" fill="#ffffff" stroke="#17603a" stroke-width="${n3(.04 * k)}" style="cursor:${c}-resize;touch-action:none"><title>Drag to resize</title></rect>`; }).join('') : '';
    pl += `<g data-pl="${esc(q.id)}"${turn}><rect x="${q.x - q.w / 2 - .3}" y="${q.y - q.h / 2 - .3}" width="${q.w + .6}" height="${q.h + .6}" fill="#ffffff" fill-opacity="0"/>${hrefs[q.id] ? `<image href="${esc(hrefs[q.id])}" x="${q.x - q.w / 2}" y="${q.y - q.h / 2}" width="${q.w}" height="${q.h}" preserveAspectRatio="none"/>` : `<rect x="${q.x - q.w / 2}" y="${q.y - q.h / 2}" width="${q.w}" height="${q.h}" fill="#4bff9a" opacity=".35"/>`}<rect x="${q.x - q.w / 2}" y="${q.y - q.h / 2}" width="${q.w}" height="${q.h}" fill="none" stroke="${lv}" stroke-width="${q.id === selected ? .07 : .04}"${q.id === selected ? '' : ' stroke-dasharray=".2 .12"'}/>${knob}</g>`;
    if (showDims) {
      const top = q.y - q.h / 2, S = STYLES[p.style];
      if (S.kind === 'top' && regionOf(q, g) === 'body') { pl += arrow([q.x, 0], [q.x, top], fmt(top)); if (Math.abs(q.x) >= .125) pl += arrow([0, q.y], [q.x, q.y], fmt(q.x)); }
      else if (S.kind === 'bottom' || S.kind === 'tote' || S.kind === 'beanie' || S.kind === 'goods') pl += arrow([q.x, 0], [q.x, top], fmt(top));
      else if (S.kind === 'cap') pl += arrow([q.x, 0], [q.x, q.y + q.h / 2], fmt(-(q.y + q.h / 2)));
      pl += `<g pointer-events="none">${T(q.x, q.y + q.h / 2 + fs * 1.3, fs * .9, `${fmt(q.w)} × ${fmt(q.h)}`, 'middle', '#141416', 600)}</g>`;
    }
  }
  // the labels sewn into it (tagMarks): a label seen from this side drawn at its size; one on the inside, as a dashed outline with what it is
  let tg = '';
  for (const t of tags.filter(z => z.view === view)) {
    const x = n3(t.x - t.w / 2), y = n3(t.y - t.h / 2);
    tg += `<g data-tag="${esc(t.id)}"${editable ? ' style="cursor:grab"' : ' pointer-events="none"'}>${editable ? `<rect x="${n3(t.x - t.w / 2 - .25)}" y="${n3(t.y - t.h / 2 - .25)}" width="${n3(t.w + .5)}" height="${n3(t.h + .5)}" fill="#ffffff" fill-opacity="0"/>` : ''}<title>${esc(t.name || 'Label')}${t.inside ? ' (inside)' : ''}</title>`
      + (t.inside ? `<rect x="${x}" y="${y}" width="${n3(t.w)}" height="${n3(t.h)}" fill="#ffffff" fill-opacity=".35" stroke="#141416" stroke-width=".03" stroke-dasharray="${dash.label}"/>`
        : (t.href ? `<image href="${esc(t.href)}" x="${x}" y="${y}" width="${n3(t.w)}" height="${n3(t.h)}" preserveAspectRatio="none"/>` : `<rect x="${x}" y="${y}" width="${n3(t.w)}" height="${n3(t.h)}" fill="${esc(t.fill || '#f7f6f2')}"/>`)
          + `<rect x="${x}" y="${y}" width="${n3(t.w)}" height="${n3(t.h)}" fill="none" stroke="#141416" stroke-width=".025"/>`)
      + (plain ? '' : T(t.x + t.w / 2 + .25, t.y + .1, fs * .75, t.label || '', 'start', '#5a5a60'))
      + '</g>';
  }
  // on a sketch only the points it was lined up to sit on it exactly; the table has the rest
  const pom = showPom ? g.pom.filter(q => !d || ['chest', 'length', 'waist', 'crownWidth'].includes(q.key)).map((d, i) => arrow(d.from, d.to, `${String.fromCharCode(65 + Object.keys(p.m).indexOf(d.key))} ${fmt(measurementsFor(p, size)[d.key])}`, '#7a3fd1')).join('') : '';
  // what was drawn on the view by hand, over the drawing and its graphics
  const mk = p.markup?.[view], mkHref = mk ? editHrefs[mk.art] : null, markupImg = mkHref ? `<image href="${esc(mkHref)}" x="${mk.x}" y="${mk.y}" width="${mk.w}" height="${mk.h}" preserveAspectRatio="none" pointer-events="none"/>` : '';
  const cf = STYLES[p.style].kind === 'top' || STYLES[p.style].kind === 'bottom' ? `<line x1="0" y1="${b.y0 - .6}" x2="0" y2="${b.y1 + .6}" stroke="#9a9aa0" stroke-width=".02" stroke-dasharray=".4 .15 .08 .15"/>${T(0, b.y1 + 1.1, .3, view === 'back' ? 'CB' : 'CF', 'middle', '#727278')}` : '';
  const hps = STYLES[p.style].kind === 'top' ? `<line x1="${b.x0 - 1}" y1="0" x2="${b.x1 + 1}" y2="0" stroke="#9a9aa0" stroke-width=".02" stroke-dasharray=".25 .15"/>${T(b.x1 + 1.1, .1, .28, 'HPS', 'start', '#727278')}` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="${x0.toFixed(2)} ${y0.toFixed(2)} ${W.toFixed(2)} ${H.toFixed(2)}"${scale ? ` width="${(W * scale).toFixed(0)}" height="${(H * scale).toFixed(0)}"` : ''} data-view="${view}">${background ? `<rect x="${x0}" y="${y0}" width="${W}" height="${H}" fill="#ffffff"/>` : ''}${plain ? drawing + (withArt ? wrapShown + tg + pl + markupImg : '') : `${title ? T(x0 + .4, y0 + .8, .5, title, 'start', '#141416', 600) : ''}${cf}${hps}${drawing}${wrapShown}${tg}${pl}${marks}${markupImg}${pom}${overlay}${T(x0 + W - .4, y0 + H - .4, .28, `${STYLES[p.style].label} · ${wrapStyle(p.style) ? (side || viewLabel(p.style, view)).toLowerCase() : view} · size ${STYLES[p.style].oneSize ? 'one size' : size}${cloth ? ` · ${cloth}` : ''}`, 'end', '#727278')}`}</svg>`;
}
// the picture's coordinates → inches, for dragging placements in the page
export function viewBoxOf(p, view, { title = '', size = p.size || 'M', side = null } = {}) { const b = drawingOf(p, view, size)?.box || geometry(p, view, size, { side }).bounds, pad = 3.2; return { x0: b.x0 - pad, y0: b.y0 - pad - (title ? 1.2 : 0), w: b.x1 - b.x0 + pad * 2, h: b.y1 - b.y0 + pad * 2 + (title ? 1.2 : 0) }; }

// an all-over print is made one of these ways; a placement can keep one artwork size per group of garment sizes, and its inks per colourway
export const ALLOVER_BASES = ['all-over sublimation', 'all-over screen print', 'jacquard knit'];
function cleanGrade(q) {
  if (!Array.isArray(q.grade) || !q.grade.length) return {}; const seen = new Set(), w0 = Math.max(.25, Number(q.w) || 1), h0 = Math.max(.25, Number(q.h) || 1);
  const grade = q.grade.slice(0, 4).map(g => ({ sizes: (Array.isArray(g?.sizes) ? g.sizes : []).filter(z => SIZES.includes(z) && !seen.has(z) && seen.add(z)), w: r8(Math.min(Math.max(Number(g?.w) || w0, .25), 40)) }))
    .filter(g => g.sizes.length).map(g => ({ ...g, h: r8(g.w * h0 / w0) }));
  return grade.length > 1 ? { grade } : {};
}
function cleanInks(inks) {
  if (!inks || typeof inks !== 'object') return {}; const out = {};
  for (const [cw, map] of Object.entries(inks).slice(0, 8)) { if (!HEX.test(cw) || !map || typeof map !== 'object') continue; const m = {};
    for (const [a, b] of Object.entries(map).slice(0, 12)) if (HEX.test(a) && HEX.test(String(b))) m[a.toLowerCase()] = String(b).toLowerCase();
    if (Object.keys(m).length) out[cw.toLowerCase()] = m; }
  return Object.keys(out).length ? { inks: out } : {};
}
// → clean, bounded params and placements (from the page)
// how a piece is built, kept on its flats (src/lab-construction.js cleans it again when it drafts): words and flags only, short
function keptConstruction(c) {
  if (!c || typeof c !== 'object' || Array.isArray(c)) return null; const out = {};
  for (const [k, v] of Object.entries(c).slice(0, 30)) { if (!/^[a-zA-Z]{1,20}$/.test(k)) continue;
    if (typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v))) out[k] = v; else if (typeof v === 'string' && v.length <= 24) out[k] = v;
    else if (Array.isArray(v)) out[k] = v.filter(x => typeof x === 'string' && x.length <= 24).slice(0, 8); else if (v && typeof v === 'object') out[k] = Object.fromEntries(Object.entries(v).filter(([a, b]) => /^[a-z]{1,12}$/.test(a) && typeof b === 'boolean').slice(0, 4)); }
  return Object.keys(out).length ? out : null;
}
export function cleanFlat(input = {}) {
  const style = STYLES[input.style] ? input.style : null; if (!style) return { error: 'Choose what the piece is' };
  const fit = FITS[input.fit] ? input.fit : 'regular', base = defaultParams(style, fit), m = {}, big = STYLES[style].kind === 'goods'; // a product type can be larger than a garment: a duvet is 88 in
  for (const k of Object.keys(base.m)) { const v = Number(input.m?.[k]); m[k] = Number.isFinite(v) ? r8(Math.min(Math.max(v, 0), big ? 120 : 80)) : base.m[k]; }
  const o = input.options || {}, options = { drop: Boolean(o.drop), cropped: Boolean(o.cropped), pleats: Math.min(Math.max(Math.round(Number(o.pleats) || 0), 0), 2), chestPocket: Boolean(o.chestPocket), noPocket: Boolean(o.noPocket), drawcord: o.drawcord !== false, rib: o.rib !== false, ...(o.legsDrawn ? { legsDrawn: true } : {}), ...(Number(o.kneeRatio) >= .8 && Number(o.kneeRatio) <= 1.7 ? { kneeRatio: Math.round(Number(o.kneeRatio) * 100) / 100 } : {}), ...(keptConstruction(o.construction) ? { construction: keptConstruction(o.construction) } : {}), ...(Number.isFinite(Number(o.sleeveAngle)) && o.sleeveAngle !== null && o.sleeveAngle !== '' && Number(o.sleeveAngle) >= 0 && Number(o.sleeveAngle) <= 85 ? { sleeveAngle: Math.round(Number(o.sleeveAngle)) } : {}) }; // the legs as the sketch draws them (followDrawing); how it is built, as the concept says or as read
  const template = input.template === 'none' ? 'none' : FLAT_TEMPLATES.some(t => t.id === input.template && t.style === style) ? input.template : defaultTemplate(style, fit);
  const ao = input.allover, allover = ao && /^[0-9a-f-]{36}$/i.test(String(ao.art || '')) ? { art: ao.art, w: r8(Math.min(Math.max(Number(ao.w) || 4, .5), 48)), h: r8(Math.min(Math.max(Number(ao.h) || 4, .5), 48)), type: String(ao.type || 'straight').slice(0, 20), name: String(ao.name || 'All-over print').replace(/\s+/g, ' ').trim().slice(0, 60),
    base: ALLOVER_BASES.includes(ao.base) ? ao.base : ALLOVER_BASES[0], ...(/^[0-9a-f-]{36}$/i.test(String(ao.techniqueId || '')) ? { techniqueId: ao.techniqueId } : {}) } : null;
  // drawn: the views the image model drew from the concept's picture, on the sketch's own frame (so inches still line up); kept only with
  // the sketch they were drawn on
  const dr = input.drawn && typeof input.drawn === 'object' && input.drawn.template === template ? input.drawn : null, drawn = dr ? Object.fromEntries(['front', 'back'].filter(v => /^[0-9a-f-]{36}$/i.test(String(dr[v] || ''))).map(v => [v, dr[v]])) : {};
  // markup: what was drawn on each view by hand (the Pencil, a brush, shapes, type), one picture per view laid over its own box in inches; kept
  // only with the sketch it was drawn on
  const mk = input.markup && typeof input.markup === 'object' && String(input.markup.template || 'none') === String(template || 'none') ? input.markup : null, nIn = (x, lo, hi) => r8(Math.min(Math.max(Number(x) || 0, lo), hi));
  const markup = mk ? Object.fromEntries(['front', 'back'].filter(v => mk[v] && /^[0-9a-f-]{36}$/i.test(String(mk[v].art || '')) && Number(mk[v].w) > 0 && Number(mk[v].h) > 0).map(v => [v, { art: mk[v].art, x: nIn(mk[v].x, -120, 120), y: nIn(mk[v].y, -120, 120), w: nIn(mk[v].w, .5, 240), h: nIn(mk[v].h, .5, 240) }])) : {};
  // where each label was dragged to on each view, in inches (tagMarks puts the rest where they are usually sewn)
  const tp = input.tagPos && typeof input.tagPos === 'object' ? input.tagPos : {}, tagPos = Object.fromEntries(Object.entries(tp).filter(([k, v]) => /^[0-9a-f-]{36}$/i.test(k) && v && typeof v === 'object').slice(0, 40)
    .map(([k, v]) => [k, Object.fromEntries(['front', 'back'].filter(w => Array.isArray(v[w]) && v[w].length === 2 && v[w].every(n => Number.isFinite(Number(n)))).map(w => [w, [r8(Math.min(Math.max(Number(v[w][0]), -60), 60)), r8(Math.min(Math.max(Number(v[w][1]), -30), 80))]]))]).filter(([, v]) => Object.keys(v).length));
  // crop: inches taken out of the body above the hem band, on a sketch that is not cropped itself (the sleeves keep their length)
  const crop = STYLES[style].kind === 'top' ? r8(Math.min(Math.max(Number(input.crop) || 0, 0), 12)) : 0;
  // a wash, distressing and a neckline are a garment's: a product type (a mug, a poster) keeps none, and its page offers none
  const sewn = !big, wash = sewn ? cleanWash(input.wash) : null, neckline = sewn ? cleanNeckline(input.neckline) : null, distress = sewn ? cleanDistress(input.distress) : null, onWrap = wrapStyle(style);
  const params = { style, fit, size: SIZES.includes(input.size) ? input.size : 'M', m, options, ...(crop ? { crop } : {}), ...(Object.keys(tagPos).length ? { tagPos } : {}), ...(wash ? { wash } : {}), ...(neckline ? { neckline } : {}), ...(distress ? { distress } : {}), ...(template ? { template } : {}), color: hexOf(input.color), edits: cleanEdits(input.edits), ...(allover ? { allover } : {}), ...(Object.keys(drawn).length ? { drawn: { template, ...drawn } } : {}), ...(Object.keys(markup).length ? { markup: { template: template || 'none', ...markup } } : {}) };
  const placements = (Array.isArray(input.placements) ? input.placements : []).slice(0, 12).map((q, i) => ({
    id: /^[a-z0-9-]{1,40}$/i.test(String(q.id || '')) ? String(q.id) : 'p' + i, name: String(q.name || 'Graphic').replace(/\s+/g, ' ').trim().slice(0, 60) || 'Graphic', view: q.view === 'back' ? 'back' : 'front',
    x: r8(Math.min(Math.max(Number(q.x) || 0, -60), 60)), y: r8(Math.min(Math.max(Number(q.y) || 0, -30), big ? 120 : 80)), w: r8(Math.min(Math.max(Number(q.w) || 1, .25), big ? 100 : 40)), h: r8(Math.min(Math.max(Number(q.h) || 1, .25), big ? 100 : 40)), ...(rotOf(q) ? { rot: rotOf(q) } : {}),
    ...(/^[0-9a-f-]{36}$/i.test(String(q.art || '')) ? { art: q.art } : {}), ...(['cue', 'mark', 'word', 'lockup'].includes(q.mark) ? { mark: q.mark === 'cue' ? 'mark' : q.mark } : {}),
    // a mark in its own colour (the lines and the lettering), and the cue dot too when it is one colour: a hex each, or the brand's own colours
    ...(q.mark && /^#[0-9a-f]{6}$/i.test(String(q.colour || '')) ? { colour: String(q.colour).toLowerCase() } : {}), ...(q.mark && /^#[0-9a-f]{6}$/i.test(String(q.dot || '')) ? { dot: String(q.dot).toLowerCase() } : {}),
    ...(/^[0-9a-f-]{36}$/i.test(String(q.techniqueId || '')) ? { techniqueId: q.techniqueId } : {}), technique: String(q.technique || 'screen print').slice(0, 40), source: ['logo', 'graphic', 'extra', 'studio'].includes(q.source) ? q.source : 'extra',
    ...(/^l[a-z0-9]{1,12}$/.test(String(q.layer || '')) ? { layer: String(q.layer) } : {}), ...(q.added === true && q.source !== 'studio' ? { added: true } : {}), ...cleanGrade(q), ...cleanInks(q.inks),
    ...(onWrap && q.view === 'back' ? { wrap: true } : {}) // a cup's second view is its wrap: marked, so it is never taken for a graphic saved on the cup's other side before the wrap (upgradePlacements)
  }));
  return { params, placements };
}
