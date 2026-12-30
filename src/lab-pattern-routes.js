// Design Lab patterns (the page is src/lab-pattern.html at /lab/pattern, inside Design; the drafting is src/lab-pattern.js, shared with the page):
//   GET  /v1/lab/concepts/:id/pattern            what the piece is cut from: a garment from its flats (saved, or worked out from the concept's words),
//                                                a plush from its choices; → { kind, flat?, spec?, options }
//   PUT  /v1/lab/concepts/:id/pattern            save {kind, spec} (a plush's choices; a garment's seam allowance and fabric width)
//   GET  /v1/lab/concepts/:id/pattern.svg        every piece laid out at real size (print at 100%), ?size=M&width=58
//   GET  /v1/lab/concepts/:id/pattern.dxf        the same as a DXF (R12, inches) on CUT, SEW, GRAIN, NOTCH and TEXT layers, for a pattern system
//   GET  /v1/lab/concepts/:id/pattern-proof.html the cut-and-sew proof for a garment or a bag (src/lab-pattern-check.js): its seams, measurements,
//                                                components and cutting table; GET and PUT /pattern carry the same check as `check`
//   GET|PUT|PATCH|DELETE /v1/lab/concepts/:id/pattern/underlays[/:view]   a paper sketch laid under a view of a shoe (its picture, and where it sits)
//   POST /v1/lab/concepts/from-scratch           {name?, category, style?, shape?} a concept with nothing drawn yet: a blank page in Design to draw on,
//                                                with a guide (the flat's outline for a garment, the plush's shape) → { concept, studio }
import { STYLES, SIZES, FITS, defaultParams, detectStyle, fitToTemplate, measurementsFor } from './lab-flats.js';
import { constructionCheck } from './lab-pattern-check.js';
import { proofCard, proofPage, proveSizes } from './lab-pattern-proof.js';
import { BUILD_SCHEMA, BUILD_SYSTEM, buildAsk } from './lab-trip.js';
import { cleanConstruction, constructionWords, SLEEVES, COLLARS, OPENINGS, POCKETS, WAISTS, LEGS, PANELS } from './lab-construction.js';
import { PLUSH_TYPE, PLUSH_SNOUTS, PLUSH_HORNS, PLUSH_MANES, PLUSH_TAILS, PLUSH_PARTS, garmentPattern, bagPattern, BAG_KINDS, applyEdits, cutWords, cleanPatternEdits, patternDxfAama, plushPattern, cleanPlush, plushDefaults, patternSvg, patternDxf, yardage, fillGrams, PLUSH_SHAPES, PLUSH_EARS, PLUSH_FABRICS, PLUSH_EYES, PLUSH_AGES } from './lab-pattern.js';
import { CATEGORIES, planLineOf, putOnLine } from './lab.js';
import { ARCHES } from './lab-assembly.js';
import { silhouette, readShoe, proposal } from './lab-shoe-read.js';
import { readPlush, plushProposal } from './lab-plush-read.js';
import { reviewShoe, openaiAsk, BAR as REVIEW_BAR } from './lab-shoe-review.js';
import { reviewPlush } from './lab-plush-review.js';
import { trackedFetch, timed } from './telemetry.js';
import { callJsonSchema } from './studio.js';
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { cadPng, sendDrawing } from './lab-cad.js';
import { readFileSync } from 'node:fs';
import { registerLabLastRoutes } from './lab-last-routes.js';
import { learnedGroups, allowanceFor, allowPattern, conceptFabric } from './lab-sample-learn.js';
import { loftLast, stlOf, orient } from './lab-last3d.js';
import { flatsSheet, viewsMarkup } from './lab-footwear-views.js';
import { plushSheet, plushViews } from './lab-plush-views.js';
import { footwearViews } from './lab-footwear-views.js';
import { imageConfig, openaiEdit } from './check.js';
import { makeViews } from './lab-views.js';
import { shoeDrawingOf } from './lab-shoe-draw-routes.js';
import { shoeSvg, drawingColours } from './lab-shoe-draw.js';
import { PLUSH_PRESETS, cleanBuild } from './lab-plush-parts.js';
import { PLUSH_FABRICS as PF, PLUSH_EYES as PE } from './lab-pattern.js';
import { VIEWS_OF } from './lab-sketch.js';
import { partLooks } from './lab-looks.js';
import { logoSvg } from './brand-kit.js';
import { MARKS } from './lab-logos.js';
import { partsFor } from './lab-materials-goods.js';
import { footwearPattern, cleanFootwear, fwDefaults, sizeRun, lastOf, lastSvg, hideArea, FW_STYLES, VARIANTS, TOES, SYSTEMS, WIDTHS as SHOE_WIDTHS, UPPERS, LININGS, SIZE_LIMITS } from './lab-footwear.js';
import { createLabLimits, counted } from './lab-limits.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const clip = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const WIDTHS = [36, 44, 54, 58, 60, 72];
// what kind of pattern a concept is cut from: plush has its own drafting; a garment needs a style the flats know; the rest is still to come
export const SOON = { toys: 'Toys and objects are engineered as 3D parts', electronics: 'Electronics are engineered as 3D parts with the board', home: 'Home and objects are engineered as 3D parts' }; // the page sends these to /lab/engineer (src/lab-assembly.js)
// a product type (a mug, a poster, a phone case: src/lab-goods.js) has no pattern, and the page says why
export const notSewn = flatStyle => (STYLES[flatStyle]?.kind === 'goods' ? `${/^[aeiou]/i.test(STYLES[flatStyle].label) ? 'An' : 'A'} ${STYLES[flatStyle].label.toLowerCase()} is printed or bought in, not cut and sewn, so it has no pattern and no size run. Its flat carries its measurements and its print area.` : '');
export function kindOf(c, flatStyle = null) {
  if (c.category === 'plush') return 'plush';
  if (c.category === 'footwear') return 'footwear';
  if (c.category === 'bags') return 'bag';
  if (flatStyle && STYLES[flatStyle]) return STYLES[flatStyle].kind === 'goods' ? 'none' : 'garment'; // a product type (src/lab-goods.js) is not cut and sewn
  if (SOON[c.category]) return 'soon';
  return detectStyle(c) ? 'garment' : 'none';
}
const cleanGarment = (s = {}) => ({ sa: [.25, .375, .5, .625].includes(Number(s.sa)) ? Number(s.sa) : null, width: WIDTHS.includes(Number(s.width)) ? Number(s.width) : 58 });
// the choices, and the pattern engineer's edits on top (src/lab-pattern.js applyEdits)
// a bag's choices: its kind and its body size (inches), the cloth's width; a kind not given is read from the concept's name
const bagNum = (v, a, z) => { const n = Number(v); return Number.isFinite(n) && n >= a && n <= z ? Math.round(n * 4) / 4 : null; };
export const cleanBagSpec = (s = {}, name = '') => { const t = BAG_KINDS.includes(s?.type) ? s.type : BAG_KINDS.find(k => new RegExp(k === 'drawstring' ? 'top.?loader|drawstring' : k === 'briefcase' ? 'brief|work bag|laptop' : k === 'pouch' ? 'pouch|crossbody' : k === 'waist' ? 'waist|belt bag|fanny|bum bag' : k, 'i').test(name)) || 'tote';
  return { type: t, ...(bagNum(s?.w, 2, 40) ? { w: bagNum(s.w, 2, 40) } : {}), ...(bagNum(s?.h, 2, 40) ? { h: bagNum(s.h, 2, 40) } : {}), ...(bagNum(s?.d, .5, 24) ? { d: bagNum(s.d, .5, 24) } : {}), width: WIDTHS.includes(Number(s?.width)) ? Number(s.width) : 58 }; };
export const cleanPatternSpec = (kind, s) => { const base = kind === 'bag' ? cleanBagSpec(s || {}) : kind === 'plush' ? cleanPlush(s || {}) : kind === 'footwear' ? cleanFootwear(s || {}) : (g => { const k = cleanConstruction(s?.construction); return Object.keys(k).length ? { ...g, construction: k } : g; })(cleanGarment(s || {})), edits = cleanPatternEdits(s?.edits), learn = kind === 'garment' && s?.learn === false ? { learn: false } : {}; return edits ? { ...base, ...learn, edits } : { ...base, ...learn }; };

// a footwear concept's style from its words, until it is chosen
export const guessShoe = c => { const t = [c.name, c.spec?.silhouette, c.spec?.description].join(' ').toLowerCase(); return /chelsea/.test(t) ? 'chelsea' : /hik(e|er|ing)/.test(t) ? 'hiker' : /high[- ]?top|basketball/.test(t) ? 'hightop' : /\bboots?\b/.test(t) ? 'boot' : /loafer|penny|moc/.test(t) ? 'loafer' : /derby|oxford|blucher|dress shoe/.test(t) ? 'derby' : /run|trainer|jog/.test(t) ? 'runner' : 'sneaker'; };
const footExtra = (spec, pat) => ({ last: { length: pat.last.length, foot: pat.last.foot, ballGirth: pat.last.ballGirth, instepGirth: pat.last.instepGirth, ballWidth: pat.last.ballWidth, heelWidth: pat.last.heelWidth, heelHeight: pat.last.heelHeight, toeSpring: pat.last.toeSpring, ballFromHeel: pat.last.ballFromHeel, measured: pat.last.measured || null }, sizeRun: sizeRun(spec), tooling: pat.tooling, components: pat.components, hide: hideArea(pat), checks: pat.checks, flat: pat.flat || null, pieces: pat.pieces.filter(q => q.cut > 0).map(q => ({ id: q.id, name: q.name })) });
export function registerLabPatternRoutes(app, d) {
  const { pool, authenticate, adminOnly, lab = null, env = process.env, askImpl = callJsonSchema, log = console } = d;
  const own = req => lab?.scope?.(req) || null, pre = [authenticate, adminOnly], bad = (reply, error, code = 422) => reply.code(code).send({ error });
  const actorOf = req => (UUID.test(String(req.auth?.sub || '')) ? req.auth.sub : null);
  const concept = async id => (UUID.test(String(id)) ? (await pool.query('select id, name, category, status, spec, client_id, product_id from lab_concepts where id=$1', [id])).rows[0] : null);
  // everything the page and the files need: the concept, its flat (for a garment), the saved choices
  async function load(id) {
    const c = await concept(id); if (!c) return null;
    const f = (await pool.query('select params from lab_flats where concept_id=$1', [c.id])).rows[0]?.params || null;
    const row = (await pool.query('select kind, spec, updated_at from lab_patterns where concept_id=$1', [c.id])).rows[0] || null;
    let flat = f, det = null;
    if (!flat && c.category !== 'plush') { det = c.spec?.style && STYLES[c.spec.style] ? { style: c.spec.style, fit: 'regular', options: {} } : detectStyle(c); if (det) { const tpl = det.template || (typeof c.spec?.template === 'string' ? c.spec.template : ''); flat = fitToTemplate({ ...defaultParams(det.style, det.fit, det.options), ...(tpl ? { template: tpl } : {}) }); } } // as the flats start it: fitted to its sketch
    const kind = kindOf(c, flat?.style);
    const spec0 = kind === 'bag' ? cleanBagSpec(row?.kind === 'bag' ? row.spec : c.spec?.bag, c.name) : kind === 'plush' ? cleanPlush(row?.kind === 'plush' ? row.spec : plushProposal(plushDefaults(c.spec?.plush?.shape || 'build'), null, c.spec?.plush).spec) : kind === 'footwear' ? cleanFootwear(row?.kind === 'footwear' ? row.spec : { ...fwDefaults(c.spec?.footwear?.style || guessShoe(c)), ...(c.spec?.footwear || {}) }) : cleanGarment(row?.spec);
    const ed = cleanPatternEdits(row?.spec?.edits), spec = ed ? { ...spec0, edits: ed } : spec0;
    if (kind === 'garment' && row?.spec?.learn === false) spec.learn = false;
    // what the samples in its fabric have taught (src/lab-sample-learn.js): the cut pattern allows for it unless it is switched off
    const learned = kind === 'garment' && flat ? allowanceFor(await learnedGroups(pool), conceptFabric(c), flat.style) : null;
    // a shoe drawn in the Studio: its colours come from the outside drawing when that was changed after the pattern was last saved (the last
    // edit wins), so recolouring a panel there recolours the pattern here
    let coloursFrom = null; // (and drawingColoursOf below gives them back for the reading)
    if (kind === 'footwear') {
      const dr = (await pool.query(`select drawing, updated_at from lab_shoe_drawings where concept_id=$1 and view='lateral' and status='ready' and drawing is not null`, [c.id])).rows[0];
      if (dr && (!row || new Date(dr.updated_at) > new Date(row.updated_at))) { const dc = drawingColours(dr.drawing); if (Object.keys(dc).length) { spec.colours = { ...(spec.colours || {}), ...dc }; coloursFrom = { source: 'drawing', at: dr.updated_at, parts: Object.keys(dc) }; } }
    }
    return { c, kind, flat, spec, learned, saved: Boolean(row), savedFlat: Boolean(f), updatedAt: row?.updated_at || null, coloursFrom };
  }
  const drawingColoursOf = L => Object.fromEntries((L.coloursFrom?.parts || []).map(k => [k, L.spec.colours?.[k]]).filter(([, v]) => v));
  const save = async (L, spec0, actor) => { const spec = cleanPatternSpec(L.kind, spec0); await pool.query(`insert into lab_patterns(concept_id, kind, spec, updated_by) values($1,$2,$3,$4) on conflict(concept_id) do update set kind=excluded.kind, spec=excluded.spec, updated_by=excluded.updated_by, updated_at=now()`, [L.c.id, L.kind, spec, actor]); return spec; };
  // a footwear concept's 3D lasts (imported or made by the 3D service), measured, and the shoe drafted on one (src/lab-last-routes.js)
  registerLabLastRoutes(app, { ...d, load, save });
  // the colours a plush or a shoe is drawn in: a material on a part wins over the colours read from its picture or its words
  // the pictures a shoe's or a plush's logos are drawn from: our marks, and library graphics (as PNGs), keyed as src/lab-logos.js looks them up
  const hrefsFor = async spec => { const out = {}; for (const l of spec?.logos || []) { if (l.mark && !out[`mark:${l.mark}`]) { out[`mark:${l.mark}`] = `data:image/svg+xml;base64,${Buffer.from(logoSvg(l.mark === 'cue' ? 'mark' : l.mark)).toString('base64')}`; out[`mark:${l.mark}:light`] = `data:image/svg+xml;base64,${Buffer.from(logoSvg(l.mark === 'cue' ? 'mark' : l.mark, { fill: '#ffffff' })).toString('base64')}`; }
    if (l.art && !out[`art:${l.art}`]) { const png = (await pool.query('select png from lab_art where id=$1', [l.art]).catch(() => ({ rows: [] }))).rows[0]?.png; if (png) out[`art:${l.art}`] = `data:image/png;base64,${Buffer.from(png).toString('base64')}`; } } return out; };
  const looksOf = L => { const m = partLooks(L.c.spec?.materials); return { colours: { ...(L.spec?.colours || {}), ...m.colours }, tex: m.tex }; };
  // the pattern as it is cut: as drafted, with its hand edits, and allowing for what the samples in its fabric taught (the check reads it as drafted)
  const allowOf = L => (L.learned && L.learned.scope !== 'waiting' && L.spec?.learn !== false ? L.learned : null);
  const patternOf = (L, size) => allowPattern(applyEdits(draft(L, size), L.spec.edits), allowOf(L));
  const learnedView = L => (L.learned ? { ...L.learned, on: L.spec?.learn !== false && L.learned.scope !== 'waiting' } : null);
  // does the pattern make the product? (src/lab-pattern-check.js) Run every time a garment or a bag's pattern is drafted for the page, saved or
  // exported: its seams walked, the made piece measured against its spec, every component its features call for, every outline clean, and the
  // same at each size of its run. Pieces edited by hand on the Pattern page are not walked (the check reads the pattern as drafted), so it says so.
  // → { ok, passed, made, size, sizes: [{size, ok, why}], problems: [string], edited } or null (a shoe, a hard good: checked their own way)
  const checkOf = (L, pat, { full = false } = {}) => {
    if (!pat || !['garment', 'bag', 'plush'].includes(pat.kind) || (pat.kind === 'garment' && !L.flat)) return null; // a plush is checked by its joins (built from parts) or its assembly (a fixed body type)
    const style = L.flat?.style, m = z => (pat.kind === 'garment' ? measurementsFor(L.flat, z) : null), c = constructionCheck(draftOnly(L, pat.size), { m: m(pat.size), style, edges: full });
    if (!c) return null;
    const run = pat.kind === 'garment' && !STYLES[style]?.oneSize ? SIZES : [], sizes = proveSizes(z => draftOnly(L, z), m, style, run);
    const problems = [...c.seams.filter(x => x.ok === false).map(x => `${x.name}: ${x.a} and ${x.b} in`), ...c.meas.filter(x => x.ok === false).map(x => `${x.name}: ${x.got} in, the spec ${x.want}`),
      ...c.cuts.map(x => `${x.piece}: ${x.why}`), ...c.missing.map(x => `Missing ${x.need} (${x.for})`), ...c.table.filter(t => !t.fits).map(t => `A piece is wider than the ${t.fabric}`)];
    const out = { ok: c.ok && sizes.every(z => z.ok), passed: c.passed, made: c.made, size: pat.size, sizes, problems, edited: Array.isArray(L.spec?.edits) && L.spec.edits.length > 0 };
    return full ? { ...out, detail: c } : out;
  };
  const draftOnly = (L, size) => draft(L, size);
  // the proof for one product: its block sewn on paper, its seams and measurements, what it is made with, its cutting table
  const proofOf = (L, pat) => { const k = checkOf(L, pat, { full: true }); if (!k) return null;
    const card = proofCard({ id: 'proof', label: L.c.name || 'Pattern', style: pat.kind === 'bag' ? 'Bag' : pat.kind === 'plush' ? `${pat.build ? 'Plush built from parts' : 'Plush'} · ${pat.size}` : STYLES[L.flat.style]?.label || L.flat.style, kind: pat.kind === 'bag' ? 'bag' : pat.kind === 'plush' ? 'plush' : STYLES[L.flat.style]?.kind, pat: draftOnly(L, pat.size), c: k.detail, sizes: k.sizes });
    return proofPage({ title: `${L.c.name || 'Pattern'}: cut and sew proof`, lede: `The pattern at size ${pat.size}, proved by measurement: every seam walked against the edge it is sewn to, the made piece measured against its spec, every component its features call for, every piece laid on its cloth.${k.edited ? ' Pieces edited by hand on the Pattern page are not walked here: check them on the sample.' : ''}`, totals: [[k.ok ? 'Passes' : 'Does not pass', k.sizes.length ? `at ${k.sizes.filter(z => z.ok).length} of ${k.sizes.length} sizes` : 'its one size'], [`${k.passed}/${k.made}`, `checks at ${pat.size}`]], cards: [card], filters: false }); };
  // what a drawing is built with, read by the vision model: the concept's picture and its drawn flats, front and back. Not saved: the pattern page
  // shows it to the designer, who keeps it (it then saves with the pattern). Without a vision model, the sketch's name and the style stand
  app.post('/v1/lab/concepts/:id/pattern/construction/read', { preHandler: pre }, async (req, reply) => {
    const L = await load(req.params.id); if (!L) return reply.code(404).send({ error: 'Not found' });
    if (L.kind !== 'garment' || !L.flat) return reply.code(409).send({ error: 'Only a garment with flats is read for how it is built' });
    if (!env.ANTHROPIC_API_KEY || env.AI_FIXTURE) return reply.code(503).send({ error: 'No vision model is connected, so the drawing cannot be read: set what it is built with by hand' });
    const imgs = [], pic = (await pool.query('select image from lab_concepts where id=$1', [L.c.id])).rows[0]?.image;
    if (pic) imgs.push(['The picture of the piece', pic]);
    for (const v of ['front', 'back']) { const art = L.flat?.drawn?.[v]; if (art) { const r = (await pool.query('select png from lab_art where id=$1', [art])).rows[0]; if (r?.png) imgs.push([`The flat, ${v}`, r.png]); } }
    if (!imgs.length) return reply.code(409).send({ error: 'There is no drawing to read yet: draw the flats or the picture first' });
    const content = []; for (const [label, b] of imgs.slice(0, 3)) { content.push({ type: 'text', text: label }, { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: (await sharp(b).resize({ width: 1100, height: 1100, fit: 'inside' }).flatten({ background: '#ffffff' }).jpeg({ quality: 82 }).toBuffer()).toString('base64') } }); }
    // the same read the flats make of a picture (src/lab-trip.js), so both say a piece is built the same way
    content.push({ type: 'text', text: buildAsk(L.flat.style) });
    try { const out = await askImpl(BUILD_SYSTEM, content, BUILD_SCHEMA, { maxTokens: 700 });
      const k = cleanConstruction(out); return { construction: k, words: constructionWords(k) }; }
    catch (e) { log.warn?.({ err: e.message }, 'construction read failed'); return reply.code(502).send({ error: `The drawing could not be read: ${String(e.message).slice(0, 160)}` }); }
  });
  const draft = (L, size) => L.kind === 'bag' ? bagPattern(L.spec) : L.kind === 'plush' ? plushPattern(L.spec) : L.kind === 'footwear' ? footwearPattern(L.spec, size !== '' && size != null && Number.isFinite(Number(size)) ? Number(size) : null) : L.kind === 'garment' && L.flat ? (p => p && L.spec.sa ? { ...p, sa: L.spec.sa } : p)(garmentPattern(L.spec?.construction ? { ...L.flat, options: { ...(L.flat.options || {}), construction: L.spec.construction } } : L.flat, SIZES.includes(size) ? size : L.flat.size || 'M')) : null;
  const options = { footwear: { styles: Object.fromEntries(Object.entries(FW_STYLES).map(([k, v]) => [k, v.label])), variants: Object.fromEntries(Object.entries(VARIANTS).map(([k, v]) => [k, Object.fromEntries(Object.entries(v).map(([a, b]) => [a, b.label]))])), toes: Object.fromEntries(Object.entries(TOES).map(([k, v]) => [k, v.label])), systems: SYSTEMS, widths: SHOE_WIDTHS, uppers: UPPERS, linings: LININGS, limits: SIZE_LIMITS }, plush: { shapes: PLUSH_SHAPES, types: PLUSH_TYPE, ears: PLUSH_EARS, fabrics: PLUSH_FABRICS, eyes: PLUSH_EYES, ages: PLUSH_AGES, snouts: PLUSH_SNOUTS, horns: PLUSH_HORNS, manes: PLUSH_MANES, tails: PLUSH_TAILS, parts: PLUSH_PARTS }, widths: WIDTHS, seamAllowances: [.25, .375, .5, .625], sizes: SIZES, fits: FITS,
    styles: Object.fromEntries(Object.entries(STYLES).map(([k, v]) => [k, { label: v.label, kind: v.kind, category: v.category }])), soon: SOON };

  app.get('/v1/lab/concepts/:id/pattern', { preHandler: pre }, async (req, reply) => {
    const L = await load(req.params.id); if (!L) return bad(reply, 'Not found', 404);
    const pat = patternOf(L, L.flat?.size), check = checkOf(L, pat), extra = pat ? { ...(check ? { check } : {}), yardage: yardage(pat, Number(L.spec.width) || 58), ...(pat.kind === 'plush' ? { fillGrams: fillGrams(pat) } : {}), ...(pat.kind === 'footwear' ? footExtra(L.spec, pat) : {}) } : {};
    const hasImage = L.kind === 'footwear' || L.kind === 'plush' ? Boolean((await pool.query('select image is not null h from lab_concepts where id=$1', [L.c.id])).rows[0]?.h) : false;
    const materials = (Array.isArray(L.c.spec?.materials) ? L.c.spec.materials : []).filter(p => p.part); // what goes on the product's parts, drawn on its flats
    return { concept: { id: L.c.id, name: L.c.name, category: L.c.category, status: L.c.status, hasImage, productId: L.c.product_id || null }, learned: learnedView(L), marks: L.kind === 'plush' || L.kind === 'footwear' ? Object.fromEntries(Object.keys(MARKS).flatMap(k => [[k, logoSvg(k === 'cue' ? 'mark' : k)], [`${k}:light`, logoSvg(k === 'cue' ? 'mark' : k, { fill: '#ffffff' })]])) : undefined, colourways: (Array.isArray(L.c.spec?.colourways) ? L.c.spec.colourways : []).filter(c => /^#[0-9a-f]{6}$/i.test(String(c?.hex || ''))).slice(0, 8).map(c => ({ name: clip(c.name, 60), hex: String(c.hex).toLowerCase() })), materials, allMaterials: (Array.isArray(L.c.spec?.materials) ? L.c.spec.materials : []).filter(p => p.kind === 'fabric' && !p.part), parts: partsFor(L.c.category), kind: L.kind, ...(L.kind === 'none' && notSewn(L.flat?.style) ? { why: notSewn(L.flat.style) } : {}), flat: L.flat, flatSaved: L.savedFlat, spec: L.spec, saved: L.saved, updatedAt: L.updatedAt, coloursFrom: L.coloursFrom || null, options, ...(L.kind === 'soon' ? { soon: SOON[L.c.category] } : {}), ...extra };
  });
  app.put('/v1/lab/concepts/:id/pattern', { preHandler: pre, bodyLimit: 4_000_000 }, async (req, reply) => {
    const L = await load(req.params.id); if (!L) return bad(reply, 'Not found', 404);
    if (!['plush', 'garment', 'footwear', 'bag'].includes(L.kind)) return bad(reply, L.kind === 'soon' ? SOON[L.c.category] : notSewn(L.flat?.style) || 'This piece has no pattern the Lab can draft yet');
    const spec = await save(L, req.body?.spec, actorOf(req));
    const pat = patternOf({ ...L, spec }, L.flat?.size);
    const check = checkOf({ ...L, spec }, pat);
    return { ok: true, spec, learned: learnedView({ ...L, spec }), ...(check ? { check } : {}), yardage: yardage(pat, Number(spec.width) || 58), ...(pat.kind === 'plush' ? { fillGrams: fillGrams(pat), checks: pat.checks } : {}), ...(pat.kind === 'footwear' ? footExtra(spec, pat) : {}) };
  });
  const file = ext => async (req, reply) => {
    const L = await load(req.params.id); if (!L) return bad(reply, 'Not found', 404);
    const pat = patternOf(L, String(req.query?.size || '')); if (!pat) return bad(reply, L.kind === 'soon' ? SOON[L.c.category] : 'This piece has no pattern the Lab can draft yet');
    const width = WIDTHS.includes(Number(req.query?.width)) ? Number(req.query.width) : Number(L.spec.width) || 58, name = `${(L.c.name || 'pattern').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || 'pattern'}-pattern-${String(pat.size).replace(/[^a-z0-9]+/gi, '').toLowerCase()}`;
    reply.header('content-disposition', `attachment; filename="${name}.${ext}"`).header('cache-control', 'no-store');
    if (ext === 'dxf' && req.query?.format === 'aama') {
      // the AAMA/ASTM file for a pattern system: one size, or every size of the run
      const all = req.query?.sizes === 'all', sizes = !all ? [null] : L.kind === 'garment' ? (STYLES[L.flat.style]?.oneSize ? [null] : SIZES) : L.kind === 'footwear' ? sizeRun(L.spec).map(r => r.size) : [null];
      const pats = sizes.map(z => z == null ? pat : patternOf(L, String(z))).filter(Boolean), units = req.query?.units === 'mm' ? 'mm' : 'in';
      reply.header('content-disposition', `attachment; filename="${name}${all ? '-all-sizes' : ''}-aama.dxf"`);
      return reply.type('application/dxf').send(patternDxfAama(pats, { width, units, style: L.c.name }));
    }
    return ext === 'svg' ? reply.type('image/svg+xml; charset=utf-8').send(patternSvg(pat, { width, title: L.c.name })) : reply.type('application/dxf').send(patternDxf(pat, { width }));
  };
  // the pattern files a factory cuts from (src/factory-package.js puts them in the package): every size of the run as one AAMA/ASTM DXF (inches),
  // the base size as a plain DXF and as a drawing; for a shoe also the last (drawn, and lofted to 3D in mm) and its tech flats; for a plush its sheet
  async function productionFiles(id) {
    const L = await load(id), out = [], notes = []; if (!L) return { files: out, notes };
    const pat = patternOf(L, ''); if (!pat) { if (L.kind === 'soon') notes.push(SOON[L.c.category] || 'The Lab does not draft a pattern for this kind of piece yet'); return { files: out, notes }; }
    const width = Number(L.spec?.width) || 58, sizes = L.kind === 'garment' ? (STYLES[L.flat?.style]?.oneSize ? [null] : SIZES) : L.kind === 'footwear' ? sizeRun(L.spec).map(r => r.size) : [null];
    const pats = sizes.map(z => z == null ? pat : patternOf(L, String(z))).filter(Boolean);
    out.push({ name: 'pattern/pattern-all-sizes-aama.dxf', data: Buffer.from(patternDxfAama(pats, { width, units: 'in', style: L.c.name })) });
    out.push({ name: `pattern/pattern-${String(pat.size).replace(/[^a-z0-9]+/gi, '').toLowerCase() || 'base'}.dxf`, data: Buffer.from(patternDxf(pat, { width })) });
    out.push({ name: 'pattern/pattern.svg', data: Buffer.from(patternSvg(pat, { width, title: L.c.name })) });
    // the proof that the pattern makes the product, for the factory's pattern room; and a note on the package when it does not
    { const k = checkOf(L, pat), proof = k && proofOf(L, pat); if (proof) out.push({ name: 'pattern/cut-and-sew-proof.html', data: Buffer.from(proof) });
      if (k && !k.ok) notes.push(`The pattern does not pass its construction check yet: ${[...k.problems, ...k.sizes.filter(z => !z.ok).map(z => `size ${z.size}: ${z.why}`)].slice(0, 4).join('; ')}`);
      if (k?.edited) notes.push('Pieces were edited by hand on the Pattern page: the construction check reads the pattern as drafted, so check the edited pieces on the sample'); }
    // the cut list and the trims, for the cutting room and purchasing: every piece cut (fabric, quantity, how), then what goes on besides cloth
    if (pat.kind === 'garment') { const c = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const rows = [['Piece', 'Fabric', 'Cut', 'Notes'].map(c).join(','), ...pat.pieces.filter(q => q.cut > 0).map(q => [q.name, q.fabric, cutWords(q).replace(/^Cut /, ''), q.notes.join(' · ')].map(c).join(',')),
        '', ['Trim', 'Specification', 'Quantity', 'Where'].map(c).join(','), ...(pat.trims || []).map(t => [t.item, t.spec, t.qty, t.where].map(c).join(','))];
      out.push({ name: 'pattern/cut-list-and-trims.csv', data: Buffer.from(rows.join('\r\n') + '\r\n') }); }
    if (L.kind === 'footwear' || L.kind === 'plush') {
      const hrefs = await hrefsFor(L.spec), looks = looksOf(L);
      const sheet = L.kind === 'plush' ? plushSheet(pat, { title: L.c.name, viewsMarkup, ...looks, hrefs }) : flatsSheet(pat, { title: L.c.name, ...looks, hrefs });
      out.push({ name: 'flats/tech-flats.png', data: await cadPng(sheet, { width: 3600 }) }, { name: 'flats/tech-flats.svg', data: Buffer.from(sheet) });
    }
    if (L.kind === 'footwear') {
      out.push({ name: 'last/last.svg', data: Buffer.from(lastSvg(L.spec, null)) });
      try { const l = lastOf(L.spec, null); out.push({ name: `last/last-${l.size}.stl`, data: Buffer.from(stlOf(orient(loftLast(L.spec, null), 1, { heelHeight: l.heelHeight }), { name: `Future Basics last ${l.size}` })) }); }
      catch (e) { notes.push(`The 3D last could not be lofted (${String(e.message).slice(0, 120)})`); }
    }
    return { files: out, notes };
  }
  app.get('/v1/lab/concepts/:id/pattern.svg', { preHandler: pre }, file('svg'));
  // the cut-and-sew proof for one garment or bag, as a page (src/lab-pattern-proof.js)
  app.get('/v1/lab/concepts/:id/pattern-proof.html', { preHandler: pre }, async (req, reply) => {
    const L = await load(req.params.id); if (!L) return bad(reply, 'Not found', 404);
    const pat = patternOf(L, String(req.query?.size || L.flat?.size || '')), page = pat && proofOf(L, pat);
    if (!page) return bad(reply, 'The construction check covers garments and bags; a shoe, a plush or a hard good is checked on its own page');
    return reply.header('cache-control', 'no-store').type('text/html; charset=utf-8').send(page);
  });
  // the last, drawn for the last maker: side and bottom with its length, girths, widths, heel and toe spring
  app.get('/v1/lab/concepts/:id/last.svg', { preHandler: pre }, async (req, reply) => {
    const L = await load(req.params.id); if (!L) return bad(reply, 'Not found', 404); if (L.kind !== 'footwear') return bad(reply, 'Only footwear has a last');
    const size = Number.isFinite(Number(req.query?.size)) && String(req.query?.size || '') !== '' ? Number(req.query.size) : null;
    return sendDrawing(reply.header('cache-control', 'no-store'), lastSvg(L.spec, size), { name: `${(L.c.name || 'last').replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-last-${size ?? L.spec.size}`, as: req.query?.as });
  });
  app.get('/v1/lab/concepts/:id/pattern.dxf', { preHandler: pre }, file('dxf'));
  // a shoe's tech flats: outside, inside, top and bottom, 1:1 (src/lab-footwear-views.js)
  app.get('/v1/lab/concepts/:id/flats.svg', { preHandler: pre }, async (req, reply) => {
    const L = await load(req.params.id); if (!L) return bad(reply, 'Not found', 404); if (L.kind !== 'footwear' && L.kind !== 'plush') return bad(reply, 'Tech flats from the pattern are drawn for footwear and plush');
    const pat = patternOf(L, String(req.query?.size || ''));
    const hrefs = await hrefsFor(L.spec), looks = looksOf(L), svg = L.kind === 'plush' ? plushSheet(pat, { title: L.c.name, viewsMarkup, ...looks, hrefs }) : flatsSheet(pat, { title: L.c.name, ...looks, hrefs });
    return sendDrawing(reply.header('cache-control', 'no-store'), svg, { name: `${(L.c.name || 'shoe').replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-tech-flats`, as: req.query?.as, width: 3600 });
  });

  // read the shoe from the concept's picture: its outline (no AI) and, when Claude is connected, what the eye sees part by part. Nothing is
  // saved: the page shows what would change, the picture over the shoe, and saves it when it is used. One reading per picture is kept.
  const shoeReads = new Map();
  app.post('/v1/lab/concepts/:id/pattern/from-picture', { preHandler: pre }, async (req, reply) => {
    const L = await load(req.params.id); if (!L) return bad(reply, 'Not found', 404); if (L.kind !== 'footwear' && L.kind !== 'plush') return bad(reply, 'Only a shoe or a plush is read from its picture here');
    let img = (await pool.query('select image from lab_concepts where id=$1', [L.c.id])).rows[0]?.image, from = 'picture'; if (!img) return bad(reply, 'This concept has no picture to read');
    // a shoe's concept picture is a three-quarter render, so its outline is read from its side profile (the flat front view), drawn from the picture first when it is not there yet
    // the designer's drawing of the outside (src/lab-shoe-draw.js), as edited in the Studio, comes first: the pattern follows the drawing
    const drawn = L.kind === 'footwear' ? await shoeDrawingOf(pool, L.c.id, 'lateral') : null;
    if (drawn) { img = await sharp(Buffer.from(shoeSvg(drawn, { width: 1024 }))).flatten({ background: '#ffffff' }).png().toBuffer(); from = 'drawing'; }
    else if (L.kind === 'footwear') {
      const side = (await pool.query(`select image from lab_concept_views where concept_id=$1 and kind='flat_front' and status='ready' and image is not null`, [L.c.id])).rows[0]?.image;
      if (side) { img = side; from = 'side'; }
      else {
        const cfg = (d.imageCfg || imageConfig)();
        if (cfg.configured && cfg.provider !== 'fixture') {
          const concept = { name: L.c.name, category: 'footwear', twist: L.c.twist, spec: L.c.spec || {} };
          const got = await makeViews({ concept, picture: img, kinds: ['flat_front'], cfg, edit: d.imageEdit || openaiEdit, onView: async (kind, r) => { if (r) await pool.query(`insert into lab_concept_views(concept_id,kind,status,image,thumb,model) values($1,$2,'ready',$3,$4,$5) on conflict (concept_id,kind) do update set status='ready', image=$3, thumb=$4, model=$5, note='', updated_at=now()`, [L.c.id, kind, r.image, r.thumb, r.model || '']); } });
          if (got.flat_front) { img = got.flat_front; from = 'side'; }
        }
      }
    }
    const key = createHash('sha1').update(img).digest('hex') + L.kind;
    if (L.kind === 'plush') {
      // a plush: the eye reads the shape, size, parts, pile, eyes and colours; the concept's own words go under what the picture shows
      let got = shoeReads.get(key);
      if (!got) {
        let vision = null;
        if (env.AI_FIXTURE || !env.ANTHROPIC_API_KEY) { try { const f = env.PLUSH_READ_FIXTURE || ''; vision = f ? JSON.parse(f.trim().startsWith('{') ? f : readFileSync(f, 'utf8')) : null; } catch { vision = null; } }
        else { try { vision = await readPlush(img, { ask: askImpl, name: L.c.name }); } catch (e) { log.warn?.({ err: e.message }, 'plush picture read failed'); } }
        got = { vision }; if (shoeReads.size > 300) shoeReads.clear(); shoeReads.set(key, got);
      }
      if (got.vision && got.vision.plush === false) return bad(reply, 'The picture does not show a plush');
      if (!got.vision && !L.c.spec?.plush) return bad(reply, 'The picture can only be read with Claude connected: set the plush by hand');
      const p = plushProposal(L.spec, got.vision, L.c.spec?.plush);
      return { spec: p.spec, changes: p.changes, source: got.vision ? 'vision' : 'words', why: p.why, view: got.vision?.view || 'other' };
    }
    let got = shoeReads.get(key);
    if (!got) {
      let sil = null, vision = null, source = 'shape';
      try { sil = await silhouette(img); } catch (e) { log.warn?.({ err: e.message }, 'shoe outline failed'); }
      if (env.AI_FIXTURE || !env.ANTHROPIC_API_KEY) { try { vision = env.SHOE_READ_FIXTURE ? JSON.parse(env.SHOE_READ_FIXTURE) : null; } catch { vision = null; } }
      else { try { vision = await readShoe(img, { ask: askImpl, name: L.c.name }); } catch (e) { log.warn?.({ err: e.message }, 'shoe picture read failed'); } }
      if (vision) source = 'vision';
      got = { sil, vision, source }; if (shoeReads.size > 300) shoeReads.clear(); shoeReads.set(key, got);
    }
    if (got.vision && got.vision.footwear === false) return bad(reply, 'The picture does not show a shoe');
    const p = proposal(L.spec, got.sil, got.vision);
    // colours the designer set on the Studio drawing stay: the eye's guess at the colours does not replace them
    if (L.coloursFrom) { p.spec.colours = { ...(p.spec.colours || {}), ...drawingColoursOf(L) }; p.changes = (p.changes || []).filter(ch => ch.key !== 'colours'); }
    if (p.spec.picture && from !== 'picture' && got.sil) p.spec.picture.src = from; // the page lays this picture under the shoe
    if (!p.side && !got.vision) return bad(reply, 'The picture is not a side view of the shoe, so its outline cannot be read: make or upload a side view, or set the shoe by hand');
    return { spec: p.spec, changes: p.changes, shape: p.shape, side: p.side, source: got.source, why: p.why, view: got.vision?.view || (p.side ? 'side' : 'other'), from };
  });

  // the developer's review: the shoe on the page (saved or not) checked against the concept's picture, round by round (src/lab-shoe-review.js).
  // It runs in the background and the page follows it; nothing is saved until the page uses the result. Reviews with the vision model are
  // capped a day (SHOE_REVIEW_DAILY, 40 by default) so they cannot run the bill up unseen.
  const reviews = new Map(), spent = { day: '', n: 0 };
  // the judges: Claude and, when OPENAI_API_KEY is set, an OpenAI vision model as a second opinion (SHOE_CHECKER=claude|openai|both, both by
  // default). SHOE_REVIEW_FIXTURE stands in for them in tests: an array of answers (one judge), or {name: [answers]} for several.
  // a plush is checked the same way (src/lab-plush-review.js); PLUSH_REVIEW_FIXTURE stands in for its judges in tests
  const reviewers = (fixture = 'SHOE_REVIEW_FIXTURE') => {
    if (env.AI_FIXTURE || (!env.ANTHROPIC_API_KEY && !env.OPENAI_API_KEY)) {
      let fx = null; try { const raw = String(env[fixture] || '').trim(); fx = !raw ? null : JSON.parse(/^[[{]/.test(raw) ? raw : readFileSync(raw, 'utf8')); } catch { fx = null; }
      if (!fx) return [];
      const sets = Array.isArray(fx) ? { Claude: fx } : fx;
      return Object.entries(sets).filter(([, v]) => Array.isArray(v) && v.length).map(([name, list]) => { let i = 0; return { name, ask: async () => { const r = list[Math.min(i, list.length - 1)]; i++; await new Promise(res => setTimeout(res, Number(env.AI_FIXTURE_DELAY_MS) || 0)); return r; } }; });
    }
    const m = String(env.SHOE_CHECKER || 'both').toLowerCase(), out = [];
    if (env.ANTHROPIC_API_KEY && (m !== 'openai' || !env.OPENAI_API_KEY)) out.push({ name: 'Claude', ask: (system, content, schema) => timed('anthropic', () => askImpl(system, content, schema, { maxTokens: 2500 })) });
    if (m !== 'claude' && env.OPENAI_API_KEY) out.push({ name: 'ChatGPT', ask: openaiAsk(env, (u, o) => trackedFetch('openai-check', u, o)) });
    return out;
  };
  app.post('/v1/lab/concepts/:id/pattern/review', { preHandler: pre }, async (req, reply) => {
    const L = await load(req.params.id); if (!L) return bad(reply, 'Not found', 404); if (L.kind !== 'footwear' && L.kind !== 'plush') return bad(reply, 'The developer review is for footwear and plush');
    const thing = L.kind === 'plush' ? 'toy' : 'shoe';
    const img = (await pool.query('select image from lab_concepts where id=$1', [L.c.id])).rows[0]?.image; if (!img) return bad(reply, `This concept has no picture to check the ${thing} against`);
    if ([...reviews.values()].some(r => r.conceptId === L.c.id && r.status === 'running')) return bad(reply, `A review of this ${thing} is already running`, 409);
    let judges = reviewers(L.kind === 'plush' ? 'PLUSH_REVIEW_FIXTURE' : 'SHOE_REVIEW_FIXTURE');
    const today = new Date().toISOString().slice(0, 10); if (spent.day !== today) Object.assign(spent, { day: today, n: 0 });
    const cap = Number(env.SHOE_REVIEW_DAILY) || 40, capped = judges.length > 0 && spent.n >= cap; if (capped) judges = []; else if (judges.length) spent.n++;
    const spec = req.body?.spec && typeof req.body.spec === 'object' ? (L.kind === 'plush' ? cleanPlush(req.body.spec) : { ...cleanFootwear(req.body.spec), ...(L.spec.edits ? { edits: L.spec.edits } : {}) }) : L.spec;
    const id = createHash('sha1').update(`${L.c.id}${Date.now()}${Math.random()}`).digest('hex').slice(0, 16), job = { id, conceptId: L.c.id, status: 'running', bar: REVIEW_BAR, rounds: [], outline: null, started: Date.now(), capped };
    if (reviews.size > 200) for (const [k, r] of reviews) if (r.status !== 'running' && Date.now() - r.started > 3600e3) reviews.delete(k);
    reviews.set(id, job);
    (L.kind === 'plush' ? reviewPlush : reviewShoe)({ spec, photo: img, name: L.c.name, judges, onRound: r => { if (r.n === 0) job.outline = r; else job.rounds = [...job.rounds, r]; } })
      .then(res => Object.assign(job, res, { result: res.status, status: 'done', note: capped ? `Today's ${cap} developer reviews are used: only the fixed checks ran. ${res.note}` : res.note }))
      .catch(e => { log.warn?.({ err: e.message }, `${thing} review failed`); Object.assign(job, { status: 'failed', error: 'The review could not finish: try again' }); });
    return reply.code(202).send({ id, reviewer: judges.length > 0, judges: judges.map(j => j.name), bar: REVIEW_BAR });
  });
  app.get('/v1/lab/concepts/:id/pattern/review/:rid', { preHandler: pre }, async (req, reply) => {
    const job = reviews.get(String(req.params.rid)); if (!job || job.conceptId !== req.params.id) return bad(reply, 'Not found', 404);
    return job;
  });

  // paper sketches under the views: a photo or scan of a hand drawing (or a picture from any drawing app) laid under one view of the shoe, to
  // trace on the page or keep beside the drafted lines. Kept straight away (not with Save); the picture is re-encoded, so nothing but pixels is kept.
  const VIEWS = ['lateral', 'medial', 'top', 'bottom', 'front', 'back', 'side'], cleanPlace = p => { const n = (v, a, b, d) => { const x = Number(v); return Number.isFinite(x) ? Math.round(Math.min(b, Math.max(a, x)) * 1000) / 1000 : d; }; return { x: n(p?.x, -30, 30, 0), y: n(p?.y, -30, 30, 0), w: n(p?.w, .5, 24, 11), opacity: n(p?.opacity, .05, 1, .55) }; };
  app.get('/v1/lab/concepts/:id/pattern/underlays', { preHandler: pre }, async (req, reply) => {
    const L = await load(req.params.id); if (!L) return bad(reply, 'Not found', 404);
    return { underlays: (await pool.query('select view, place, updated_at from lab_pattern_underlays where concept_id=$1 order by view', [L.c.id])).rows };
  });
  app.get('/v1/lab/concepts/:id/pattern/underlays/:view', { preHandler: pre }, async (req, reply) => {
    if (!UUID.test(String(req.params.id)) || !VIEWS.includes(req.params.view)) return bad(reply, 'Not found', 404);
    const r = (await pool.query('select image, mime from lab_pattern_underlays where concept_id=$1 and view=$2', [req.params.id, req.params.view])).rows[0]; if (!r) return bad(reply, 'Not found', 404);
    return reply.type(r.mime).header('cache-control', 'private, no-store').send(r.image);
  });
  app.put('/v1/lab/concepts/:id/pattern/underlays/:view', { preHandler: pre, bodyLimit: 16_000_000 }, async (req, reply) => {
    const L = await load(req.params.id); if (!L) return bad(reply, 'Not found', 404); if (!(VIEWS_OF[L.kind] || []).includes(req.params.view)) return bad(reply, L.kind === 'plush' ? 'Choose a view: front, back or side' : L.kind === 'footwear' ? 'Choose a view: outside, inside, top or bottom' : 'Paper sketches go under a shoe\'s or a plush\'s views');
    const m = /^data:image\/(png|jpe?g|webp|heic|heif|gif);base64,([A-Za-z0-9+/=\s]+)$/i.exec(String(req.body?.image || '')); if (!m) return bad(reply, 'Choose a picture of the sketch (PNG, JPEG, WebP or HEIC)');
    let out, mime;
    try { const img = sharp(Buffer.from(m[2], 'base64'), { limitInputPixels: 80e6 }).rotate(), meta = await img.metadata(); const sized = img.resize({ width: 2400, height: 2400, fit: 'inside', withoutEnlargement: true });
      if (meta.hasAlpha) { out = await sized.png().toBuffer(); mime = 'image/png'; } else { out = await sized.jpeg({ quality: 85 }).toBuffer(); mime = 'image/jpeg'; } } catch { return bad(reply, 'That picture could not be read'); }
    const place = cleanPlace(req.body?.place);
    await pool.query(`insert into lab_pattern_underlays(concept_id, view, image, mime, place) values($1,$2,$3,$4,$5) on conflict(concept_id, view) do update set image=excluded.image, mime=excluded.mime, place=excluded.place, updated_at=now()`, [L.c.id, req.params.view, out, mime, place]);
    return { view: req.params.view, place };
  });
  app.patch('/v1/lab/concepts/:id/pattern/underlays/:view', { preHandler: pre }, async (req, reply) => {
    if (!UUID.test(String(req.params.id)) || !VIEWS.includes(req.params.view)) return bad(reply, 'Not found', 404);
    const place = cleanPlace(req.body?.place), r = await pool.query('update lab_pattern_underlays set place=$3, updated_at=now() where concept_id=$1 and view=$2', [req.params.id, req.params.view, place]);
    return r.rowCount ? { view: req.params.view, place } : bad(reply, 'Not found', 404);
  });
  app.delete('/v1/lab/concepts/:id/pattern/underlays/:view', { preHandler: pre }, async (req, reply) => {
    if (!UUID.test(String(req.params.id)) || !VIEWS.includes(req.params.view)) return bad(reply, 'Not found', 404);
    await pool.query('delete from lab_pattern_underlays where concept_id=$1 and view=$2', [req.params.id, req.params.view]); return { ok: true };
  });

  // a photo-real picture of the plush or the shoe as it is patterned (the page's choices, saved or not, in the materials on its parts): its front (a
  // shoe's outside) drawn as tech flats goes to the image model, which draws the made sample from it. It becomes the concept's picture (an
  // approved concept goes back to draft, as when the picture changes in the studio); the old picture's views are dropped. LAB_DAILY_REDRAWS a day.
  const renders = createLabLimits({ env, lab }).tally('LAB_DAILY_REDRAWS');
  app.post('/v1/lab/concepts/:id/pattern/render', { preHandler: pre, bodyLimit: 4_000_000 }, async (req, reply) => {
    const L = await load(req.params.id); if (!L) return bad(reply, 'Not found', 404); if (L.kind !== 'plush' && L.kind !== 'footwear') return bad(reply, 'A photo-real picture is drawn from the pattern for a plush or a shoe');
    if (L.c.status === 'tech_pack') return bad(reply, 'This concept is already a tech pack', 409);
    const cfg = (d.imageCfg || imageConfig)(); if (!cfg.configured) return bad(reply, 'No image model is connected, so there is no picture to draw.', 503);
    const over = await renders.over(req); if (over) return bad(reply, over, 429);
    const spec = req.body?.spec ? cleanPatternSpec(L.kind, req.body.spec) : L.spec, L2 = { ...L, spec }, pat = patternOf(L2, null), looks = looksOf(L2);
    // drawn without the logos: an image model redraws lettering, so our marks are never sent to it (they are on the tech flats and the pack)
    const v = L.kind === 'plush' ? plushViews(pat, looks).front : footwearViews(pat, looks).lateral, b = v.box, pad = 1;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${b.x0 - pad} ${b.y0 - pad} ${b.x1 - b.x0 + 2 * pad} ${b.y1 - b.y0 + 2 * pad}" width="1024" height="${Math.round(1024 * (b.y1 - b.y0 + 2 * pad) / (b.x1 - b.x0 + 2 * pad))}"><rect x="${b.x0 - pad}" y="${b.y0 - pad}" width="${b.x1 - b.x0 + 2 * pad}" height="${b.y1 - b.y0 + 2 * pad}" fill="#fff"/>${v.svg}</svg>`;
    const flat = await sharp(Buffer.from(svg)).flatten({ background: '#ffffff' }).resize({ width: 1024, height: 1024, fit: 'contain', background: '#ffffff' }).png().toBuffer();
    const mats = (Array.isArray(L.c.spec?.materials) ? L.c.spec.materials : []).filter(m => m.part).map(m => `${m.part}: ${clip(m.name, 60)}${m.colour?.name ? ' in ' + clip(m.colour.name, 30) : ''}`).join('; ');
    const prompt = L.kind === 'plush'
      ? [`The attached picture is the technical flat of a plush soft toy, front view: ${clip(L.c.name, 80)}, ${pat.size}, ${PF[spec.fabric] || 'minky'}, ${(PE[spec.eyes] || 'embroidered').replace(/ \(.*$/, '').toLowerCase()} eyes.`, mats ? `Materials: ${mats}.` : '',
          'Draw it as a photorealistic studio photograph of the real sample, sewn from these pattern pieces and stuffed: the same shape, proportions, parts, face and colours as the flat, sitting upright, seen from the front and a little to one side, on a plain light-grey background with soft light. Real pile with its texture, the seams just visible, embroidery stitched.',
          'Leave out the flat\'s lines, dimension arrows, labels and lettering: they are drawing notes, not on the toy. No text, no logos, no people, no hands.'].filter(Boolean).join('\n')
      : [`The attached picture is the technical flat of a shoe, the outside in side profile: ${clip(L.c.name, 80)}, ${pat.label}, ${pat.size}.`, mats ? `Materials: ${mats}.` : '',
          'Draw it as a premium photoreal product render of the real shoe made from these pieces, the way a footwear designer presents a design: the same pieces, seams, stitching, sole and colours as the flat, in true side profile at eye level with the toe where the flat has it, the whole shoe in frame, on a seamless studio backdrop in one soft, even tone taken from the shoe\'s own colours, soft key light, a crisp rim light along the top line and a soft contact shadow. Real material texture, real stitching and edge finishing.',
          'Leave out the flat\'s construction lines, dimension marks, labels and lettering. No text, no logos, no feet, no people.'].filter(Boolean).join('\n');
    let out;
    try { out = cfg.provider === 'fixture' ? await sharp(flat).flatten({ background: '#e6e7ea' }).jpeg({ quality: 88 }).toBuffer() : await openaiEdit({ images: [flat], prompt, cfg: { ...cfg, size: env.HERO_SIZE || cfg.size || '1024x1024' } }); }
    catch (e) { return bad(reply, `The picture could not be drawn: ${clip(e.message, 160)}`, 502); }
    renders.add(req);
    const image = await sharp(out).rotate().resize({ width: 1400, height: 1400, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 90 }).toBuffer(), thumb = await sharp(image).resize({ width: 420, height: 420, fit: 'inside' }).jpeg({ quality: 72 }).toBuffer();
    const back = L.c.status === 'approved';
    await pool.query(`update lab_concepts set image=$2, thumb=$3, raw=$2, image_note='', status=case when $4 then 'draft' else status end, updated_at=now() where id=$1`, [L.c.id, image, thumb, back]);
    await pool.query('delete from lab_concept_views where concept_id=$1', [L.c.id]);
    return { ok: true, backToDraft: back, model: cfg.model || cfg.provider };
  });

  // a concept started from nothing: no plan, no AI, no sketch. A garment opens on a blank page with its flat's outline as a guide; a plush opens
  // on its shape; anything else on a plain page. With `picture` (a sketch or a photo they uploaded on the Create page) it opens on that picture.
  app.post('/v1/lab/concepts/from-scratch', { preHandler: pre, bodyLimit: 24_000_000 }, async (req, reply) => {
    const b = req.body || {}, line = b.lineId ? await planLineOf(pool, b.lineId, own(req)) : null; if (b.lineId && !line) return bad(reply, 'That piece is not on a line plan here', 404);
    const category = CATEGORIES.some(x => x.id === b.category) ? b.category : line && CATEGORIES.some(x => x.id === line.category) ? line.category : null; if (!category) return bad(reply, 'Choose what you are designing');
    // a piece on a line plan with no style chosen: its flat style read from its name ("Field Tee" → T-shirt), so the guide outline is that garment's
    const fits = k => STYLES[k] && (STYLES[k].category === category || (category === 'knitwear' && STYLES[k].category === 'tops'));
    const guessed = line && !b.style && category !== 'footwear' && category !== 'plush' ? detectStyle({ name: line.name, category, spec: { silhouette: line.name, description: '' } })?.style : null;
    const shoe = category === 'footwear' ? (FW_STYLES[b.style] ? b.style : 'sneaker') : null, style = !shoe && STYLES[b.style] ? b.style : !shoe && fits(guessed) ? guessed : null, shape = PLUSH_SHAPES[b.shape] ? b.shape : 'build', preset = Object.hasOwn(PLUSH_PRESETS, b.preset || '') ? b.preset : null; // a plush opens on one of the library's, built from parts; or on a fixed body type
    if (style && STYLES[style].category !== category && !(category === 'knitwear' && STYLES[style].category === 'tops')) return bad(reply, 'That style is not in that category');
    // a product that is engineered (electronics, toys and objects) says what it is: Engineering starts from that assembly, and the page's guide is its outline
    const arch = ['electronics', 'toys', 'home'].includes(category) && ARCHES[b.arch] && b.arch !== 'custom' ? b.arch : null;
    const label = shoe ? FW_STYLES[shoe].label : category === 'plush' ? (shape === 'build' ? `Plush ${PLUSH_PRESETS[preset || 'bear'].name.toLowerCase()}` : PLUSH_TYPE[shape]) : style ? STYLES[style].label : arch ? ARCHES[arch].label.split(' (')[0] : CATEGORIES.find(x => x.id === category).label;
    const name = clip(b.name, 120) || line?.name || `Untitled ${label.toLowerCase()}`;
    const plushStart = shape === 'build' ? { shape, build: cleanBuild(PLUSH_PRESETS[preset || 'bear'].build), ...(preset ? { animal: PLUSH_PRESETS[preset].name.toLowerCase() } : {}) } : { shape };
    let image = null, thumb = null; if (b.picture) { const m = /^data:image\/(?:png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/i.exec(String(b.picture)); if (!m) return bad(reply, 'Send the picture as a PNG, JPG or WebP');
      try { image = await sharp(Buffer.from(m[1], 'base64')).rotate().flatten({ background: '#ffffff' }).resize({ width: 2048, height: 2048, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 90 }).toBuffer(); thumb = await sharp(image).resize({ width: 420, height: 420, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 72 }).toBuffer(); } catch { return bad(reply, 'The picture could not be read'); } }
    const spec = { description: image ? 'From an uploaded sketch or photo.' : 'Started from scratch in Design.', silhouette: style ? STYLES[style].label : category === 'plush' || shoe || arch ? label : '', fabric: '', fit: '', details: [], trims: '', colors: [], ...(image ? {} : { scratch: true }), ...(style ? { style, ...(image ? {} : { template: 'none' }) } : {}), ...(arch ? { arch } : {}), ...(category === 'plush' ? { plush: plushStart } : {}), ...(shoe ? { footwear: { style: shoe } } : {}) };
    const r = (await pool.query(`insert into lab_concepts(name, category, role, spec, twist, created_by, client_id, image, thumb) values($1,$2,'core',$3,'',$4,$5,$6,$7) returning id`, [name, category, spec, actorOf(req), own(req), image, thumb])).rows[0];
    if (shoe) await pool.query(`insert into lab_patterns(concept_id, kind, spec, updated_by) values($1,'footwear',$2,$3) on conflict do nothing`, [r.id, fwDefaults(shoe), actorOf(req)]);
    if (category === 'plush') await pool.query(`insert into lab_patterns(concept_id, kind, spec, updated_by) values($1,'plush',$2,$3) on conflict do nothing`, [r.id, { ...plushDefaults(shape), ...plushStart }, actorOf(req)]);
    if (line) await putOnLine(pool, r.id, line); // a piece on a line plan: the concept is that piece's, on its plan and the board
    return reply.code(201).send({ concept: { id: r.id, name, category }, studio: `/lab/studio?concept=${r.id}${image ? '' : '&scratch=1'}` });
  });
  return { load, patternOf, productionFiles };
}
