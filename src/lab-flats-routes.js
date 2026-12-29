// Design Lab flats and placement (the page is src/lab-flats.html at /lab/flats; the drawing is src/lab-flats.js, shared with the page):
//   GET  /v1/lab/concepts/:id/flats             the piece as flats: saved, or worked out from the concept (style, fit, where its logo and graphics go)
//   PUT  /v1/lab/concepts/:id/flats             save {style, fit, m, options, placements} and check it
//   POST /v1/lab/concepts/:id/flats/check       check without saving
//   GET  /v1/lab/concepts/:id/flats/sheet.svg   the spec sheet: front and back flats, every placement measured, points of measure graded, the check
//   POST /v1/lab/concepts/:id/flats/tech-pack   send the flats to the concept's tech pack: the spec sheet and flats as files, the flats as its front and back
//                                               sketches, the graded measurements, every detail, stitch and placement, the colour, and the plan's numbers
//   POST /v1/lab/concepts/:id/flats/redraw      {…the flats, view, box:{x,y,w,h} in inches, prompt} the image model redraws that area of the flat sketch
//   POST /v1/lab/concepts/:id/flats/suggest     {…the flats, placementId} artwork sizes per group of garment sizes, and the inks for each colourway
//   GET  /v1/lab/concepts/:id/ready             what it still needs before the tech pack (the Design checklist)
//   POST /v1/lab/concepts/:id/studio/graphics   {layers:[{layer, name, image|art, widthIn, heightIn, placement, techniqueId?}]} the studio's placed
//                                               layers become the concept's graphics, and placements on its flats at their size
//   GET|POST /v1/lab/decor/quotes, DELETE /v1/lab/decor/quotes/:id   what factories really charged, against the estimate: it calibrates the costs
//   GET  /v1/lab/concepts/:id/downloads         every file the piece has (picture, turns, flats, sheets, each graphic's artwork, vector, separations
//                                               or stitch files, the pattern), one at a time at …/downloads/:file, or all at …/downloads.zip
// The check ("can it be made"): every placement is on the piece and clear of seams, ribs, zips, pockets and collars (the drawing alone); within the
// technique's size; and its artwork, at the size it is placed, holds the technique's finest line, needs no more inks than the technique is priced for,
// has no smooth shading a screen cannot print, and, for embroidery, how many stitches it takes.
import { learnedGroups, allowanceFor, allowanceWords, conceptFabric } from './lab-sample-learn.js';
import { footwearChecks, footwearPattern, sizeRun } from './lab-footwear.js';
import { plushPattern, followTheDrawing, garmentPattern } from './lab-pattern.js';
import { constructionCheck } from './lab-pattern-check.js';
import { footwearViews, flatsSheet, viewsMarkup } from './lab-footwear-views.js';
import { plushViews, plushSheet } from './lab-plush-views.js';
import { partLooks } from './lab-looks.js';
import { logoWords } from './lab-logos.js';
import { cadPng, clearPage, sendDrawing } from './lab-cad.js';
import sharp from 'sharp';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { maskFor } from './lab-flat-mask.js';
import { logoSvg } from './brand-kit.js';
import { cleanRules, cleanSurfaces, SURFACE_FIRST, MARK_FIRST } from './lab-library.js';
import { jobFile } from './lab-jobfile.js';
import { zip } from './zip.js';
import { VIEW_KINDS, isKind as isViewKind } from './lab-views.js';
import { traceVector } from './lab-vector.js';
import { shoeSvg, withArt, SHOE_VIEWS, BAG_VIEWS } from './lab-shoe-draw.js';
import { BAG_TYPES } from './lab-bags.js';
import { ensureBranding } from './lab-concepts.js';
import { GRAPHICS_SCHEMA, cleanFound, cutGraphic } from './lab-picture-graphics.js';
import { STYLES, FITS, SIZES, DETAILS, ALLOVER_BASES, templateOf, fitToTemplate, detectStyle, defaultTemplate, looksLikeFootwear, defaultParams, defaultPlacement, fitTall, cleanFlat, cleanEdits, describeEdit, placementChecks, overlapChecks, boxesMeet, describe, renderSvg, pomTable, measurementsFor, fmt, fmtCm, drawingOf, viewBoxOf } from './lab-flats.js';
import { packRows, cleanColourways, costOf, FREIGHT_DUTY_PCT } from './lab-materials.js';
import { artColours } from './art.js';
import './pantone-c.js';
import { decorationCost, decorationLine, gradeArt, suggestInks, calibrationOf, PLACEMENTS, DECOR_COST } from './lab-decor.js';
const DECOR_BASES = () => DECOR_COST;
import { brandDoc, fact, table, safe, INK, DIM, LINE } from './brand-pdf.js';
import { imageConfig, openaiEdit } from './check.js';
import { callJsonSchema, nearestName } from './studio.js';
import { FLAT_TEMPLATES } from './lab-flat-templates.js';
import { cookRecipe } from './lab-recipe.js';
import { hexOf } from './lab-flats.js';
import { rankTemplates, candidateTemplates, tagMarks, viewsOf, viewLabel, sideOf, wrapStyle, upgradePlacements, techniqueFits, surfaceOf } from './lab-flats.js';
import { tagFaceSvg } from './lab-tags.js';
import { washWords, washPrompt, cleanWash, washShrink, washSoft } from './lab-wash.js';
import { necklineWords, necklineOf } from './lab-neck.js';
import { flatDetails, pictureFromFlatsPrompt, auditOf, auditResult, BUILD_SCHEMA, BUILD_SYSTEM, LOOK_SCHEMA, buildAsk, buildEdits, applyLook, readContribution } from './lab-trip.js';
import { recordCheck, recordRead, recordCorrection } from './lab-trip-routes.js';
import { cleanConstruction, constructionOf, constructionWords } from './lab-construction.js';
import { brandHits } from './lab-concepts.js';
import { readiness } from './lab-ready.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const clip = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// the logo's way of being made, in the words the concept uses, → the technique family it belongs to
const LOGO_BASE = { embroidered: 'embroidery', 'woven patch': 'woven jacquard', 'screen print': 'screen print', 'rubber print': 'rubber print', 'heat transfer': 'heat transfer', debossed: 'debossed', 'metal plaque': 'debossed' };
const PREFERRED = { embroidery: 'satin-embroidery', 'screen print': 'plastisol', 'puff print': 'puff-print', 'heat transfer': 'glossy-transfer', 'woven jacquard': 'woven-patch', 'chenille patch': 'chenille', 'rubber print': 'rubber-patch', debossed: 'deboss' };

// ---- the artwork, measured at the size it is placed ----
// opening (erode then dilate) with a square of side 2r+1: what disappears is finer than about 2r+1 pixels
function opened(mask, W, H, r) {
  const run = (src, horiz, keepIf) => { const out = new Uint8Array(W * H), n = horiz ? W : H, m = horiz ? H : W;
    for (let j = 0; j < m; j++) { const pre = new Int32Array(n + 1); for (let i = 0; i < n; i++) pre[i + 1] = pre[i] + src[horiz ? j * W + i : i * W + j];
      for (let i = 0; i < n; i++) { const a = Math.max(0, i - r), b = Math.min(n - 1, i + r), s = pre[b + 1] - pre[a]; out[horiz ? j * W + i : i * W + j] = keepIf(s, b - a + 1, i - r < 0 || i + r > n - 1) ? 1 : 0; } }
    return out; };
  const erode = s => run(run(s, true, (sum, len, edge) => sum === len && !edge), false, (sum, len, edge) => sum === len && !edge);
  const dilate = s => run(run(s, true, sum => sum > 0), false, sum => sum > 0);
  return dilate(erode(mask));
}
export async function artInfo(buf, wIn, hIn, rules) {
  const mmPerPx = Math.max(.2, (wIn * 25.4) / 900), W = Math.max(8, Math.round(wIn * 25.4 / mmPerPx)), H = Math.max(8, Math.round(hIn * 25.4 / mmPerPx));
  const { data } = await sharp(buf).ensureAlpha().resize(W, H, { fit: 'fill' }).raw().toBuffer({ resolveWithObject: true });
  const mask = new Uint8Array(W * H), bins = new Map(); let ink = 0;
  for (let i = 0; i < W * H; i++) if (data[i * 4 + 3] > 127) { mask[i] = 1; ink++; const k = (data[i * 4] >> 4) << 8 | (data[i * 4 + 1] >> 4) << 4 | (data[i * 4 + 2] >> 4); bins.set(k, (bins.get(k) || 0) + 1); }
  if (!ink) return { coverage: 0, inks: 0, gradient: false, fine: 0, holds: null, mmPerPx };
  const shares = [...bins.values()].map(n => n / ink).sort((a, b) => b - a), inks = shares.filter(s => s >= .02).length;
  // smooth shading: flat inks change only at their edges, a gradient or a photo changes a little almost everywhere (compared a few pixels apart)
  let soft = 0, pairs = 0; const st = 3;
  for (let y = 0; y < H; y += 2) for (let x = 0; x + st < W; x += 2) { const i = y * W + x, j = i + st; if (!mask[i] || !mask[j]) continue; pairs++; const dd = Math.max(Math.abs(data[i * 4] - data[j * 4]), Math.abs(data[i * 4 + 1] - data[j * 4 + 1]), Math.abs(data[i * 4 + 2] - data[j * 4 + 2])); if (dd >= 2 && dd <= 40) soft++; }
  const gradient = pairs > 50 && soft / pairs > .3;
  const lostAt = r => { const o = opened(mask, W, H, r); let lost = 0; for (let i = 0; i < W * H; i++) if (mask[i] && !o[i]) lost++; return lost / ink; };
  const need = Math.max(1, Math.round(rules.minLineMm / 2 / mmPerPx)), fine = lostAt(need);
  let holds = null; // the finest line the artwork keeps at this size, in mm
  if (fine > .03) { for (let r = need - 1; r >= 1; r--) if (lostAt(r) <= .03) { holds = (2 * r + 1) * mmPerPx; break; } if (holds == null) holds = mmPerPx; }
  return { coverage: ink / (W * H), inks, gradient, fine, holds, mmPerPx };
}
const pct = x => `${Math.round(x * 100)}%`;
export function artFindings(q, info, rules, tech) {
  const out = [], name = q.name, emb = tech.base === 'embroidery';
  if (info.fine > .03) {
    const scale = info.holds ? rules.minLineMm / info.holds : 2, bigger = Math.min(q.w * scale, rules.maxW);
    out.push({ level: info.fine > .15 ? 'fail' : 'warn', code: 'FINE_DETAIL', ...(bigger > q.w * 1.05 && bigger <= rules.maxW ? { grow: Math.round(bigger * 8) / 8 } : {}), text: `About ${pct(info.fine)} of ${name} is finer than ${rules.minLineMm} mm at ${fmt(q.w)} wide, so it will ${emb ? 'not hold stitches' : 'fill in or break up'}. ${bigger > q.w * 1.05 && bigger <= rules.maxW ? `Make it at least ${fmt(bigger)} wide, ` : ''}thicken the thin lines, or choose a technique that holds finer detail${emb ? ' (a woven patch or a print)' : ' (a heat transfer)'}.` });
  }
  if (rules.maxColors && info.inks > rules.maxColors) out.push({ level: 'warn', code: 'INKS', text: `${name} has about ${info.inks} ${emb ? 'thread' : 'ink'} colours; ${tech.name} is usually priced for up to ${rules.maxColors}. Each extra ${emb ? 'thread is another change' : 'ink is another screen'} and costs more.` });
  if (info.gradient && tech.base === 'screen print' && tech.finish?.effect !== 'halftone') out.push({ level: 'warn', code: 'GRADIENT', text: `${name} has smooth shading or many tones. A screen prints flat colours, so it needs halftone dots (the Halftone print technique) or a heat transfer.` });
  if (emb) { const st = Math.round(info.coverage * q.w * q.h * (rules.density || 1800) / 100) * 100; out.push({ level: st > 30000 ? 'warn' : 'info', code: 'STITCHES', text: `About ${st.toLocaleString('en-US')} stitches${st > 30000 ? ': heavy and stiff on a garment. Lower the fill or the size.' : '.'}` }); }
  if (q.w < .75 || q.h < .3) out.push({ level: 'warn', code: 'TINY', text: `${name} is very small (${fmt(q.w)} × ${fmt(q.h)}). Check it reads at that size.` });
  return out;
}

// what the image model is asked when it redraws an area of a flat
// the whole view drawn from the concept's picture: the sketch gives the frame (pose, size, where the shoulders and hem sit, so the inches still
// line up), the picture gives everything the garment really is
export const flatDrawPrompt = (view, words = '') => [
  `Image 1 is a technical flat sketch of a garment, ${view} view. Image 2 is a photograph of the real garment${words ? ` (${words})` : ''}.`,
  `Redraw image 1 as the professional technical flat of the garment in image 2, ${view} view, the way a factory tech pack shows it.`,
  'Keep the canvas, the scale, the pose and the centre line of image 1, and the neck where image 1 has it, so the drawing still measures in the same inches. Everything else is traced from image 2, not from image 1: the shoulder line (an extended, dropped or strong shoulder is drawn so), how the sleeves are set and their width, the length, the hem and the silhouette. Do not keep a line of image 1 that image 2 does not have.',
  'A double-breasted garment is drawn double-breasted: its wide overlap, both rows of buttons in the number and place image 2 shows, and its lapels (peak or notch) at the width image 2 shows.',
  `Draw every construction detail image 2 shows on the ${view}: collar and lapel shape, closures and buttons or snaps, pockets and flaps, yokes, panels and seams, linings and quilting that show, cuffs, hems, waistbands, drawcords and their tips, stripes and contrast bands that are part of the cloth, topstitching as dashed lines.`,
  'Flat colour fills in the garment\'s real colours from image 2 (main cloth, contrast, lining, trims), clean black outlines of even weight, no photographic texture, no shading or gradients, no shadows, plain white background.',
  'Leave out logos, patches, printed graphics and text: they are placed separately. No people, no hangers, no labels, no measurements.',
  view === 'back' ? 'If image 2 does not show the back, draw the back that goes with that front: the same body, sleeves, hem, cuffs and colours, with the back yoke and seams such a garment has.' : ''
].filter(Boolean).join('\n');
// RGB (3 channels) → RGBA: near-white pixels joined to the edge of the picture become clear, the rest (the garment) stays as drawn
export function clearBackground(rgb, w, h, light = 236) {
  const out = Buffer.alloc(w * h * 4), seen = new Uint8Array(w * h), stack = [];
  const white = i => rgb[i * 3] >= light && rgb[i * 3 + 1] >= light && rgb[i * 3 + 2] >= light;
  for (let x = 0; x < w; x++) { stack.push(x, (h - 1) * w + x); } for (let y = 0; y < h; y++) { stack.push(y * w, y * w + w - 1); }
  while (stack.length) { const i = stack.pop(); if (seen[i] || !white(i)) continue; seen[i] = 1; const x = i % w, y = (i - x) / w;
    if (x > 0) stack.push(i - 1); if (x < w - 1) stack.push(i + 1); if (y > 0) stack.push(i - w); if (y < h - 1) stack.push(i + w); }
  for (let i = 0; i < w * h; i++) { out[i * 4] = rgb[i * 3]; out[i * 4 + 1] = rgb[i * 3 + 1]; out[i * 4 + 2] = rgb[i * 3 + 2]; out[i * 4 + 3] = seen[i] ? 0 : 255; }
  return out;
}
export const flatEditPrompt = prompt => [
  'This is a black-and-white technical flat sketch of a garment: clean vector line art the way a factory reads it, white cloth, black outlines, dashed lines for topstitching.',
  `Redraw only the transparent area of the mask: ${prompt}`,
  'Match the drawing exactly: the same line weight, the same flat-sketch style, white fill, black lines, dashed lines for stitching. No colour, no shading, no texture, no text, no logos, no people. The change joins the lines around it seamlessly, and everything outside the area stays exactly as it is.'
].join('\n');

// a picture of each view's wash and distressing, for the pictures made of the flats (renderSvg washHref; the SVG a browser opens keeps the
// filters). Drawn by librsvg the wash's filters and the garment's mask take seconds a view, and longer again in the sheet, where libvips
// draws the page in tiles and each tile draws all of it: made once, shared by the sheet and the flat pictures. A soft wash is drawn at half
// the flats' resolution and past its box, then laid in at the full, cut at the box, under the distressing, and all of it is cut to the
// garment. Each is drawn as a flat picture is (flatPng: sharp draws it straight at FLAT_PX across), on the very same pixels, so the
// garment's edges, the hem and the holes are as sharp as before, and the wash's noise, which librsvg draws on its device pixels, falls
// where it did. `o`: renderSvg's options for the drawing (templateSvg, partHref, maskHref, editHrefs). → { view: { washHref, washAt } }
export const FLAT_PX = 1800, FLAT_SCALE = 60;
const dataPng = b => `data:image/png;base64,${b.toString('base64')}`;
export const flatPng = (svg, width = FLAT_PX) => sharp(Buffer.from(svg), { density: 150 }).resize({ width });
const drawWash = async (svg, width) => { const { data, info } = await flatPng(svg, width).png().toBuffer({ resolveWithObject: true }); return { washHref: dataPng(data), washAt: { w: info.width, h: info.height }, png: data }; };
export const washPictures = async (p, views, o = {}, width = FLAT_PX) => Object.fromEntries((await Promise.all(views.map(async v => {
  const svg = (washOnly, more = {}) => renderSvg(p, v, { ...o, washOnly, raster: true, scale: FLAT_SCALE, ...more }), wash = svg('wash');
  const under = wash ? await drawWash(wash, washSoft(p) ? width / 2 : width) : null, wear = svg('wear', under ? { washHref: under.washHref, washAt: under.washAt } : {}); if (!wear) return null;
  const [layer, mask] = await Promise.all([drawWash(wear, width), drawWash(svg('mask'), width)]);
  return [v, { washHref: dataPng(await sharp(layer.png).composite([{ input: mask.png, blend: 'dest-in' }]).png().toBuffer()), washAt: layer.washAt }];
}))).filter(Boolean));

import { createPackSync, packSig } from './lab-pack-sync.js';
import { pomBaseOf } from './lab-handoff.js';
import { createProgress } from './progress.js';

export function registerLabFlatsRoutes(app, d) {
  const { pool, authenticate, adminOnly, attachArtwork, applyHandoff, log = console, env = process.env, imageCfg = () => imageConfig(env), editImpl = openaiEdit , pickImpl = callJsonSchema, lab = null, extraFiles = null } = d; // extraFiles(id): the pattern and engineering files, for the piece's downloads
  const own = req => lab?.scope?.(req) || null, charge = async (req, o) => (lab ? lab.charge(req, o) : null); // a client's room: its own quotes, its AI meter
  const pre = [authenticate, adminOnly], bad = (reply, error, code = 422, extra = {}) => reply.code(code).send({ error, ...extra });
  const actorOf = req => (UUID.test(String(req.auth?.sub || '')) ? req.auth.sub : null);
  const concept = async id => (UUID.test(String(id)) ? (await pool.query('select c.id, c.name, c.category, c.status, c.spec, c.twist, c.product_id, c.price_cents, c.cost_cents, c.qty, c.updated_at, c.client_id, c.pack_stale_at, c.pack_sync, p.name plan_name, (select name from clients where id=c.client_id) brand from lab_concepts c left join lab_plans p on p.id=c.plan_id where c.id=$1', [id])).rows[0] : null);
  // the techniques a piece may be made with: a Future Basics piece, all of ours; a client's piece, its room's own plus the built-in starter set
  // (each with what it is made on: cloth where it says nothing; a piece offers the ones made on its own surface, src/lab-flats.js techniqueFits)
  const techniques = async (cid = null) => (await pool.query('select id, key, kind, name, base, finish, rules, surfaces from lab_techniques where not archived and ((client_id is null and ($1::uuid is null or builtin)) or client_id=$1) order by builtin desc, name', [UUID.test(String(cid || '')) ? cid : null])).rows.map(t => ({ ...t, rules: cleanRules(t.rules || {}, t.base), surfaces: cleanSurfaces(t.surfaces) || ['cloth'] }));
  // the technique a placement is made with: the one it names; else, of those made on this piece (style), the usual one for the words it carries
  // ("embroidery", "screen print"), then the one a graphic on that surface starts with (a mug: sublimation, not a garment's screen print)
  const techFor = (list, q, style = null) => { const named = list.find(t => t.id === q.techniqueId); if (named) return named;
    const fit = style && STYLES[style] ? list.filter(t => techniqueFits(t, style)) : list;
    return fit.find(t => t.key === PREFERRED[q.technique]) || fit.find(t => t.base === q.technique) || (style ? fit.find(t => t.key === SURFACE_FIRST[surfaceOf(style)]) : null) || fit.find(t => t.key === 'plastisol') || (style && surfaceOf(style) !== 'cloth' ? fit[0] : null) || { name: q.technique || 'screen print', base: q.technique || 'screen print', rules: cleanRules({}, q.technique) }; };
  // the technique a new graphic starts with on each surface, for the page (it places graphics before anything is saved)
  const firstTechniques = list => Object.fromEntries([...Object.entries(SURFACE_FIRST), ['mark', MARK_FIRST]].map(([s, key]) => [s, list.find(t => t.key === key)?.id]).filter(x => x[1])); // by surface, and `mark`: a brand mark on cloth
  const marks = new Map();
  // a brand mark as a picture, in the colours its placement chose (the lines and lettering, and the cue dot), or in the brand's own
  const markPng = async (mark, colour = '', dot = '') => { const k = `${mark}|${colour}|${dot}`; if (!marks.has(k)) marks.set(k, await sharp(Buffer.from(logoSvg(mark, { ...(colour ? { fill: colour } : {}), ...(dot ? { dot } : {}) }))).resize({ width: 1200 }).png().toBuffer()); return marks.get(k); };
  // a brand mark is drawn from itself in its colours, even once the studio has kept a picture of it (the colour may have changed since)
  const artPng = async id => (await pool.query('select png from lab_art where id=$1', [id])).rows[0]?.png || null;
  const pngOf = async q => q.mark ? markPng(q.mark, q.colour || '', q.dot || '') : q.art ? (await pool.query('select png from lab_art where id=$1', [q.art])).rows[0]?.png || null : null;
  const aspectOf = async q => { const b = await pngOf(q); if (!b) return 1; const m = await sharp(b).metadata(); return (m.width || 1) / (m.height || 1); };

  // the sketch the piece is drawn from: scored from the words, then confirmed from the concept's picture by the vision model (cached per picture)
  const picks = new Map();
  async function pickTemplate(c, det) {
    const ranked = rankTemplates(det.style, det.fit, [c.name, c.spec?.silhouette, c.spec?.fabric, c.spec?.fit, c.spec?.description, ...(c.spec?.details || [])].join(' '), [c.name, c.spec?.silhouette, c.spec?.fabric].join(' '));
    if (ranked.length < 2 || !env.ANTHROPIC_API_KEY || env.AI_FIXTURE) return det.template;
    const key = c.id + ':' + String(c.updated_at || ''); if (picks.has(key)) return picks.get(key);
    const img = (await pool.query('select image from lab_concepts where id=$1', [c.id])).rows[0]?.image; if (!img) return det.template;
    // every sketch of the style when there are not too many (the model reads their names, which costs little), so a sketch the words missed
    // (a blazer named only "double-breasted") is still in front of it; the best by the words first
    const cands = ranked.length <= 60 ? ranked : candidateTemplates(ranked);
    // the library as it has grown: sketches drawn from earlier pieces of this style (this room's and ours), offered beside the stock sketches;
    // one chosen starts the flats as it is (its drawings copied over), so a piece like one made before is not drawn again
    if (!c.spec?.drawnStart) { const g = (await pool.query(`select id, label, words from lab_sketches where not hidden and style=$1 and (client_id is null or client_id=$2) order by created_at desc limit 30`, [det.style, c.client_id || null])).rows;
      for (const r of g) cands.push({ id: 'lib:' + r.id, label: `${r.label} (drawn from an earlier piece: ${clip(r.words, 120)})`, score: 0 }); }
    try {
      const jpeg = await sharp(img).resize({ width: 900, height: 900, fit: 'inside' }).jpeg({ quality: 80 }).toBuffer();
      const out = await pickImpl('You are a garment technologist choosing which professional flat sketch a product picture should be drawn from. Judge the silhouette (leg or body shape, rise, width, length), the construction (pockets, panels, knees, pleats, closures) and the fabric family. Prefer the sketch that adds nothing the garment does not have.',
        [{ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: jpeg.toString('base64') } }, { type: 'text', text: `The concept: ${clip([c.name, c.spec?.silhouette, c.spec?.fabric, c.spec?.description].filter(Boolean).join(' · '), 500)}\nThe sketches to choose from:\n${cands.map(t => `- id "${t.id}": ${t.label}`).join('\n')}\nAnswer with the id of the closest sketch.` }],
        { type: 'object', additionalProperties: false, required: ['id', 'why'], properties: { id: { type: 'string', enum: cands.map(t => t.id) }, why: { type: 'string' } } }, { maxTokens: 300 });
      let id = cands.some(t => t.id === out?.id) ? out.id : det.template;
      if (String(id).startsWith('lib:')) { const d = await startFrom(c, id.slice(4), null).catch(() => null); id = d?.template || det.template; }
      if (picks.size > 500) picks.clear(); picks.set(key, id); return id;
    } catch (e) { log.warn?.({ err: e.message }, 'flats sketch pick by picture failed'); return det.template; }
  }
  // what the concept's picture shows: the garment it is, its fit and its main colour, read by the vision model (cached per picture). The flat is
  // drawn from this, so a trucker jacket in the picture is never drawn as the sweatshirt its line's category suggests. FLAT_READ_FIXTURE (JSON)
  // stands in for the model where the assistant runs on fixtures.
  const reads = new Map();
  // FLAT_TRIP_FIXTURE (tests): a JSON file of stand-ins for the vision model, by a word in the concept's name: { "<name>": { read: what
  // readPicture answers, build: what readBuild answers, missing: the detail keys checkPicture finds left out } }
  const tripFixture = c => { if (!env.FLAT_TRIP_FIXTURE) return null; try { const all = JSON.parse(readFileSync(env.FLAT_TRIP_FIXTURE, 'utf8')); return Object.entries(all).find(([k]) => String(c?.name || '').includes(k))?.[1] || null; } catch { return null; } };
  async function readPicture(c) {
    const img = (await pool.query('select image from lab_concepts where id=$1', [c.id])).rows[0]?.image; if (!img) return null;
    const key = createHash('sha1').update(img).digest('hex'); if (reads.has(key)) return reads.get(key);
    let out = null;
    if (env.AI_FIXTURE || !env.ANTHROPIC_API_KEY) { try { out = tripFixture(c)?.read || (env.FLAT_READ_FIXTURE ? JSON.parse(env.FLAT_READ_FIXTURE) : null); } catch { out = null; } }
    else {
      try {
        const jpeg = await sharp(img).resize({ width: 900, height: 900, fit: 'inside' }).jpeg({ quality: 80 }).toBuffer(), styles = Object.keys(STYLES).filter(k => STYLES[k].kind !== 'goods'); // the picture is read for a garment; a product type is chosen, not read
        out = await pickImpl('You are a garment technologist. Say which garment a product picture shows, so its technical flat is drawn from the right sketch: the garment type, its fit, and the colour of its main cloth.',
          [{ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: jpeg.toString('base64') } }, { type: 'text', text: `The garment types:\n${styles.map(k => `- "${k}": ${STYLES[k].label}`).join('\n')}\n- "other": none of these (footwear, accessories, anything else)\nThe concept is called "${clip(c.name, 80)}". If the picture shows several views of one garment, judge that garment. Then say how it is built, from what the picture shows (not what such a garment usually has): its sleeves, collar, opening, pockets (each one you see), waist, panels and the rest; and how it is finished: its neckline, wash, wear, whether it is cropped, and the colour of contrast pockets and trims.` }],
          { type: 'object', additionalProperties: false, required: ['style', 'fit', 'color', 'why', 'build', 'look'], properties: { style: { type: 'string', enum: [...styles, 'other'] }, fit: { type: 'string', enum: Object.keys(FITS) }, color: { type: 'string', description: 'the main cloth colour as #rrggbb' }, why: { type: 'string' }, build: BUILD_SCHEMA, look: LOOK_SCHEMA } }, { maxTokens: 1100 });
      } catch (e) { log.warn?.({ err: e.message }, 'flats picture read failed'); return null; }
    }
    // how it is built, as the picture shows it: the flats keep it (the pattern drafts it and the tech pack lists it), so a pocket or a zip in the
    // picture is not only drawn but made
    const build = out?.build ? cleanConstruction(out.build) : null;
    const r = out && STYLES[out.style] ? { style: out.style, fit: FITS[out.fit] ? out.fit : null, color: /^#[0-9a-f]{6}$/i.test(String(out.color || '')) ? String(out.color).toLowerCase() : null, ...(build && Object.keys(build).length ? { build } : {}), ...(out.look && typeof out.look === 'object' ? { look: out.look } : {}) } : null;
    if (r) r.ref = key.slice(0, 16); // which picture was read: a read is counted once per picture (src/lab-trip-routes.js)
    if (reads.size > 500) reads.clear(); reads.set(key, r); return r;
  }
  // A piece opened from a product that was not made in the Lab (a client's mock-up, a store photo) already shows its own graphic. It is
  // lifted off the picture once (src/lab-picture-graphics.js): the vision model says where each graphic sits, it is cut off the cloth and
  // kept as the concept's own graphic, so the flats carry it where the picture has it, not a Future Basics logo. FLAT_TRIP_FIXTURE
  // (`graphics`, by a word in the name) or FLAT_GRAPHICS_FIXTURE (JSON) stands in for the model.
  const lifting = new Map(), liftFailed = new Map(), flatsProgress = createProgress();
  async function pictureGraphics(c) {
    if (!c?.spec?.fromProduct || (c.status === 'tech_pack' && !c.product_id) || (c.spec.graphics || []).some(g => g?.art)) return c;
    if (lifting.has(c.id)) return lifting.get(c.id);
    const job = (async () => {
      const img = (await pool.query('select image from lab_concepts where id=$1', [c.id])).rows[0]?.image; if (!img) return c;
      const ref = createHash('sha1').update(img).digest('hex').slice(0, 16); if (c.spec.pictureGraphics?.ref === ref || Date.now() - (liftFailed.get(ref) || 0) < 600000) return c;
      let out = null;
      if (env.AI_FIXTURE || !env.ANTHROPIC_API_KEY) { try { out = tripFixture(c)?.graphics ? { graphics: tripFixture(c).graphics } : env.FLAT_GRAPHICS_FIXTURE ? JSON.parse(env.FLAT_GRAPHICS_FIXTURE) : null; } catch { out = null; } if (!out) return c; }
      else {
        try {
          const jpeg = await sharp(img).resize({ width: 1200, height: 1200, fit: 'inside' }).jpeg({ quality: 82 }).toBuffer();
          out = await pickImpl('You are a garment technologist reading a product picture for its decoration, so the technical flat carries the same graphics the picture shows.',
            [{ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: jpeg.toString('base64') } }, { type: 'text', text: `The product is called "${clip(c.name, 80)}". List each graphic on the outside of the product: artwork, lettering or a logo that is printed, embroidered or applied. Leave out the cloth's own pattern or colour blocking, care and size labels, the blank maker's own small label or sticker, hang tags, hardware and anything that is not on the product. For each one draw a box round the whole graphic (every letter and shape of it, and no more of the cloth than needed), as fractions of the picture, say where on the product it sits and how wide it is on the real product in inches. If the picture shows several views, read the front view. A product with no graphic answers with an empty list.` }],
            GRAPHICS_SCHEMA, { maxTokens: 700 });
        } catch (e) { log.warn?.({ err: e.message }, 'picture graphics read failed'); liftFailed.set(ref, Date.now()); return c; }
      }
      const graphics = [];
      for (const g of cleanFound(out)) {
        let cut = null; try { cut = await cutGraphic(img, g.box); } catch { cut = null; } if (!cut) continue;
        const P = PLACEMENTS[g.placement]; let w = g.widthIn, h = w * cut.height / cut.width; if (P.h[1] && h > P.h[1]) { w *= P.h[1] / h; h = P.h[1]; }
        const thumb = await sharp(cut.png).resize({ width: 256, height: 256, fit: 'inside' }).png().toBuffer();
        const art = (await pool.query(`insert into lab_art(concept_id,name,png,thumb,source,in_library) values($1,$2,$3,$4,'picture',false) returning id`, [c.id, g.name, cut.png, thumb])).rows[0].id;
        graphics.push({ name: g.name, kind: 'icon', idea: 'Lifted from the picture', placement: P.label.toLowerCase(), technique: g.technique, art, fromPicture: ref, widthIn: Math.round(w * 100) / 100, heightIn: Math.round(h * 100) / 100 });
      }
      const spec = { ...(c.spec || {}), graphics: [...(c.spec?.graphics || []), ...graphics].slice(0, 4), pictureGraphics: { ref, found: graphics.length, at: new Date().toISOString() } };
      await pool.query('update lab_concepts set spec=$2 where id=$1', [c.id, spec]);
      const fresh = (await concept(c.id)) || { ...c, spec };
      // flats saved before the graphic was lifted take it too, at its spot
      const r = graphics.length ? (await pool.query('select params, placements from lab_flats where concept_id=$1', [c.id])).rows[0] : null;
      if (r) try {
        const list = await techniques(c.client_id), old = upgradePlacements(r.params, r.placements), add = [];
        for (const g of graphics) { const t = techFor(list, { technique: g.technique }, r.params.style);
          add.push({ id: 'g' + spec.graphics.findIndex(x => x.art === g.art), name: g.name, source: 'graphic', art: g.art, technique: t.base, techniqueId: t.id, ...sizedAt(defaultPlacement('graphic', r.params, { aspect: g.widthIn / g.heightIn, label: g.placement }), g, r.params) }); }
        const { params: p2, placements } = cleanFlat({ ...r.params, placements: [...old.filter(q => !add.some(a => a.id === q.id)), ...add] }), ck = await check(p2, placements, c.client_id);
        await pool.query('update lab_flats set placements=$2, check_result=$3, checked_at=now(), updated_at=now() where concept_id=$1', [c.id, JSON.stringify(placements), ck]);
      } catch (e) { log.warn?.({ err: e.message }, 'picture graphics: the saved flats were not updated'); }
      return fresh;
    })().finally(() => lifting.delete(c.id));
    lifting.set(c.id, job); return job;
  }
  const rgb = h => [1, 3, 5].map(i => parseInt(String(h).slice(i, i + 2), 16)), far = (a, b) => { const [x, y] = [rgb(a), rgb(b)]; return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]) > 70; };
  async function mismatch(c, params) {
    if (params.drawn?.front && params.drawn.template === params.template) return null; // already drawn from the picture
    const hasPicture = (await pool.query('select image is not null h from lab_concepts where id=$1', [c.id])).rows[0]?.h; if (!hasPicture) return null;
    const stock = { style: params.style, label: STYLES[params.style]?.label || params.style, color: null, reasons: ['it is still a stock sketch, not drawn from the picture'] };
    const read = await readPicture(c); if (!read) return stock;
    const reasons = [], sketchName = (style, template) => templateOf({ style, template })?.label || STYLES[style].label;
    if (read.style !== params.style) reasons.push(`the picture shows a ${STYLES[read.style].label.toLowerCase()}, the flat is a ${STYLES[params.style]?.label.toLowerCase() || params.style}`);
    else if (params.template && params.template !== 'none') {
      const words = [c.name, c.spec?.silhouette, c.spec?.fabric, c.spec?.fit, c.spec?.description].join(' '), fit = read.fit || params.fit;
      const best = await pickTemplate(c, { style: read.style, fit, template: defaultTemplate(read.style, fit, words, [c.name, c.spec?.silhouette, c.spec?.fabric].join(' ')) });
      if (best && best !== params.template) reasons.push(`the picture is closest to the “${sketchName(read.style, best)}” sketch, the flat is drawn from “${sketchName(params.style, params.template)}”`);
    }
    if (read.color && (!params.color || far(read.color, params.color))) reasons.push(`the cloth in the picture is ${read.color}, the flat is ${params.color || 'white'}`);
    return { style: read.style, label: STYLES[read.style].label, color: read.color, reasons: reasons.length ? reasons : stock.reasons };
  }
  // a graphic measured in the studio keeps its size: the spot's top edge stays where the spot puts it
  const sized = (box, g, params) => { const w = Number(g.widthIn), h = Number(g.heightIn); if (!(w > 0 && h > 0)) return box; const top = box.y - box.h / 2; return fitTall({ ...box, w: Math.round(w * 8) / 8, h: Math.round(h * 8) / 8, y: Math.round((top + h / 2) * 8) / 8 }, params); };
  // a graphic lifted from the picture keeps the size read from it; on a cap it stays above the brim seam (its bottom edge holds), elsewhere its top does
  const sizedAt = (box, g, params) => { const w = Number(g.widthIn), h = Number(g.heightIn); if (!(w > 0 && h > 0) || STYLES[params.style]?.kind !== 'cap') return sized(box, g, params); const bottom = box.y + box.h / 2; return { ...box, w: Math.round(w * 8) / 8, h: Math.round(h * 8) / 8, y: Math.round((bottom - h / 2) * 8) / 8 }; };
  // where the piece starts: its style, fit and details from its words, and its logo and graphics where the concept said they go
  async function initial(c, read = undefined) {
    if (read === undefined) { c = await pictureGraphics(c); read = await readPicture(c); }
    // a concept started from scratch names its style, and is drawn as a plain outline to draw over, not from a sketch
    let det = c.spec?.scratch && STYLES[c.spec.style] ? { style: c.spec.style, fit: 'regular', options: {}, template: 'none' } : detectStyle(c);
    // the picture wins over the words: the flat is drawn as the garment the picture shows
    if (read && read.style !== det?.style && !(looksLikeFootwear(c) && !det)) { const words = [c.name, c.spec?.silhouette, c.spec?.fabric, c.spec?.fit, c.spec?.description].join(' '), fit = read.fit || det?.fit || 'regular';
      det = { style: read.style, fit, options: det?.options || {}, template: defaultTemplate(read.style, fit, words, [c.name, c.spec?.silhouette, c.spec?.fabric].join(' ')) }; }
    if (!det) return null;
    // a sketch chosen by the person (started from the sketch pack) is the sketch, whatever the name or the picture suggests
    const chosen = c.spec?.template && c.spec.template !== 'none' ? FLAT_TEMPLATES.find(t => t.id === c.spec.template) || null : null;
    if (chosen) det = { style: chosen.style, fit: det.fit || 'regular', options: det.options || {}, template: chosen.id };
    else if (det.template !== 'none' || !(c.spec?.scratch || c.spec?.catalog)) det.template = await pickTemplate(c, det); // (a catalogue product on a style with no sketch keeps none)
    // what the concept's own words say of how a tailored piece closes (double-breasted, a peak lapel): kept on the flats, so the pattern drafts it
    { const w = ` ${[c.name, c.spec?.silhouette, c.spec?.description, ...(c.spec?.details || [])].join(' ').toLowerCase().replace(/[^a-z]+/g, ' ')} `, k = {};
      if (/ double breasted /.test(w)) k.breasted = 'double'; else if (/ single breasted /.test(w)) k.breasted = 'single';
      if (/ peak(ed)? lapel/.test(w)) k.lapel = 'peak'; else if (/ notch(ed)? lapel/.test(w)) k.lapel = 'notch';
      if (Object.keys(k).length) det.options = { ...(det.options || {}), construction: { ...(det.options?.construction || {}), ...k } }; }
    let params = fitToTemplate({ ...defaultParams(det.style, det.fit, det.options), ...(det.template ? { template: det.template } : {}), ...(read?.color ? { color: read.color } : /^#[0-9a-f]{6}$/.test(String(c.spec?.color || '')) ? { color: c.spec.color } : {}) }), spec = ensureBranding(c.spec || {}, c.category), placements = [], list = await techniques(c.client_id);
    // a piece started from a grown library sketch (picked for its picture, or chosen in the sketch pack) starts as that sketch: its frame,
    // its drawings and what it is built with; no AI
    const ds = c.spec?.drawnStart; if (ds?.front && ds.style === params.style) params = { ...fitToTemplate({ ...params, template: ds.template }), drawn: { template: ds.template, front: ds.front, ...(ds.back ? { back: ds.back } : {}) }, options: { ...(params.options || {}), construction: { ...(ds.construction || {}), ...(params.options?.construction || {}) } } };
    // the picture says how the piece is built: the flats keep it (it wins over the sketch's own and the words), and a detail the stock sketch
    // does not draw (a chest pocket on a plain tee, a zip on a crew) is drawn on it, where that detail usually goes, until the flat is drawn
    // from the picture itself
    const unread = read && read.style === params.style ? flatDetails(params) : null; // the flats before the read's build and look, to count what the read put on them
    if (read?.build && read.style === params.style && ['top', 'bottom'].includes(STYLES[params.style]?.kind)) {
      const add = params.drawn?.front ? [] : buildEdits(read.build, params);
      params = { ...params, options: { ...(params.options || {}), construction: { ...(params.options?.construction || {}), ...read.build } }, edits: [...(params.edits || []), ...add] };
    }
    // and how it is finished: the neckline, the wash and wear, cropped, contrast pockets
    if (read?.look && read.style === params.style) params = applyLook(params, read.look);
    if (unread) await recordRead(pool, { conceptId: c.id, ref: read.ref, params, details: readContribution(unread, flatDetails(params)), log });
    const logo = spec.branding?.logo || {};
    if (logo.mark && logo.mark !== 'none') { const mark = logo.mark === 'cue' ? 'mark' : logo.mark, base = LOGO_BASE[logo.technique] || 'embroidery', aspect = await aspectOf({ mark }); const t = techFor(list, { technique: base }, params.style);
      placements.push({ id: 'logo', name: 'Future Basics logo', source: 'logo', mark, technique: base, techniqueId: t.id, ...defaultPlacement('logo', params, { aspect, label: logo.placement || '' }) }); }
    // the branding pass keeps a graphic's words; what the studio measured (its layer and size) is read from the concept as saved
    const raw = Array.isArray(c.spec?.graphics) ? c.spec.graphics : [];
    for (const [i, g0] of (spec.graphics || []).entries()) { if (!g0.art) continue; const r0 = raw.find(x => x.art === g0.art && (x.studioLayer || x.fromPicture)) || {}, g = { ...g0, ...(r0.studioLayer || r0.fromPicture ? { placement: r0.placement || g0.placement } : {}), studioLayer: r0.studioLayer, widthIn: r0.widthIn, heightIn: r0.heightIn }; const aspect = await aspectOf({ art: g.art }), t = techFor(list, { techniqueId: g.finish?.id, technique: g.technique }, params.style);
      placements.push({ id: g.studioLayer ? 's-' + g.studioLayer : 'g' + i, name: g.name || `Graphic ${i + 1}`, source: g.studioLayer ? 'studio' : 'graphic', ...(g.studioLayer ? { layer: g.studioLayer } : {}), art: g.art, technique: t.base, techniqueId: t.id, ...(r0.fromPicture ? sizedAt : sized)(defaultPlacement('graphic', params, { aspect, label: g.placement || '' }), g, params) }); }
    // a logo that would sit on a graphic goes to the back neck instead
    const lg = placements.find(q => q.source === 'logo');
    if (lg && placements.some(q => q !== lg && boxesMeet(lg, q))) Object.assign(lg, defaultPlacement('logo', params, { aspect: lg.w / lg.h, label: 'back neck' }));
    return { ...params, placements };
  }
  // the check: { findings: {placementId: [..]}, summary: {fail, warn}, at }
  async function check(params, placements, cid = null) {
    const list = await techniques(cid), findings = {}, over = overlapChecks(placements); let fail = 0, warn = 0;
    for (const q of placements) {
      const t = techFor(list, q, params.style), rules = { ...t.rules, techniqueName: t.name, ...(t.id ? { madeOn: t.surfaces } : {}) }, f = [...placementChecks(q, params, rules), ...(over[q.id] || [])];
      try { const b = await pngOf(q); if (b) f.push(...artFindings(q, await artInfo(b, q.w, q.h, rules), rules, t)); } catch (e) { log.warn?.({ err: e.message }, 'flats artwork check failed'); }
      findings[q.id] = f; fail += f.filter(x => x.level === 'fail').length; warn += f.filter(x => x.level === 'warn').length;
    }
    return { findings, summary: { fail, warn, placements: placements.length }, at: new Date().toISOString() };
  }
  // each placement priced: its colours read from its artwork (a mark is one ink), its coverage, its size and how it is made, at the planned quantity
  const colourCache = new Map();
  async function coloursOf(q) {
    // a mark is measured from its own drawing like any artwork: the cue mark is ink and the green dot, two threads or two screens, not one
    const key = q.art || (q.mark ? `mark:${q.mark}:${q.colour || ''}:${q.dot || ''}` : ''); if (colourCache.has(key)) return colourCache.get(key);
    const b = await pngOf(q); const list = b ? (await artColours(b, { max: 12 })).filter(c => c.share >= .02).map(c => ({ hex: c.hex, name: c.name, pantone: c.code || '', share: c.share })) : [];
    if (colourCache.size > 300) colourCache.clear(); colourCache.set(key, list); return list;
  }
  // the factories' quotes, per technique (and per base technique for those with none of their own)
  async function calibrations() {
    const rows = (await pool.query('select technique_id, base, actual_cents, estimate_cents from lab_decor_quotes order by created_at desc limit 2000').catch(() => ({ rows: [] }))).rows, byT = {}, byB = {};
    for (const r of rows) { const q = { actualCents: r.actual_cents, estimateCents: r.estimate_cents }; if (r.technique_id) (byT[r.technique_id] ||= []).push(q); (byB[r.base] ||= []).push(q); }
    return { byTechnique: Object.fromEntries(Object.entries(byT).map(([k, v]) => [k, calibrationOf(v)])), byBase: Object.fromEntries(Object.entries(byB).map(([k, v]) => [k, calibrationOf(v)])) };
  }
  const calFor = (cal, t) => (t.id && cal.byTechnique[t.id]) || cal.byBase[t.base] || null;
  // the cloth an all-over print covers, front, back and sleeves: in square inches, from the sample size
  function panelArea(p) {
    const m = measurementsFor(p, 'M');
    if (m.chest && m.length) return Math.round(m.chest * m.length * 2 + (m.sleeve || 0) * (m.armhole || 9) * 2);
    if (m.hip && m.inseam) return Math.round(m.hip * (m.inseam + (m.rise || 11)) * 2);
    if (m.width && m.height) return Math.round(m.width * m.height * 2);
    if (m.crownWidth) return Math.round(m.crownWidth * (m.crownHeight || 6) * 3);
    return 600;
  }
  async function decorationsOf(c, params, placements) {
    const list = await techniques(c.client_id), out = [], cal = await calibrations();
    for (const q of placements) {
      const t = techFor(list, q, params.style), cols = await coloursOf(q); let coverage = .6;
      try { const b = await pngOf(q); if (b) coverage = (await artInfo(b, q.w, q.h, t.rules)).coverage || .6; } catch { /* the usual coverage */ }
      const cost = decorationCost({ base: t.base, rules: t.rules, widthIn: q.w, heightIn: q.h, colours: Math.max(1, cols.length), coverage, qty: c.qty || 300, calibration: calFor(cal, t) });
      out.push({ id: q.id, ...decorationLine({ name: q.name, technique: t.name, base: t.base, widthIn: q.w, heightIn: q.h, colours: Math.max(1, cols.length), pantones: cols.map(x => x.pantone || x.hex), cost, view: q.view, placement: describe(q, params) }),
        techniqueId: t.id || null, ...(q.grade ? { grade: q.grade } : {}), ...(q.inks ? { inks: q.inks } : {}) });
    }
    const ao = params.allover;
    if (ao) { const t = (ao.techniqueId && list.find(x => x.id === ao.techniqueId)) || { id: null, name: ao.base.replace(/^./, ch => ch.toUpperCase()), base: ao.base, rules: {} }, cols = await coloursOf({ art: ao.art }), area = panelArea(params);
      const cost = decorationCost({ base: ao.base, rules: t.rules, widthIn: area, heightIn: 1, colours: Math.max(1, cols.length), coverage: 1, qty: c.qty || 300, calibration: calFor(cal, { id: t.id, base: ao.base }) });
      out.push({ id: 'allover', ...decorationLine({ name: ao.name || 'All-over print', technique: t.name, base: ao.base, widthIn: ao.w, heightIn: ao.h, colours: Math.max(1, cols.length), pantones: cols.map(x => x.pantone || x.hex), cost, view: 'front', placement: `All over the piece, a ${ao.type} repeat of ${fmt(ao.w)} × ${fmt(ao.h)}, about ${area} sq in of cloth` }), techniqueId: t.id || null, allover: true }); }
    return out;
  }
  // the all-over print's repeat tile, for drawing it on the flats
  const alloverHrefOf = async p => { if (!p.allover) return ''; const r = (await pool.query('select png from lab_art where id=$1', [p.allover.art])).rows[0]; return r ? `data:image/png;base64,${r.png.toString('base64')}` : ''; };
  // the concept carries its decorations, so its costing and the plan's margin count them
  async function keepDecorations(c, decorations) {
    const spec = { ...(c.spec || {}), decorations }, picks = Array.isArray(spec.materials) ? spec.materials : [], k = spec.costing || {};
    const cost = costOf(picks, { category: c.category, priceCents: c.price_cents, makingCents: Number.isFinite(Number(k.makingCents)) ? Number(k.makingCents) : null, freightPct: Number.isFinite(Number(k.freightPct)) ? Number(k.freightPct) : FREIGHT_DUTY_PCT, decorations });
    await pool.query('update lab_concepts set spec=$2, cost_cents=$3 where id=$1', [c.id, spec, picks.length || decorations.length ? cost.landedCents : c.cost_cents]);
    return cost;
  }
  const shape = (c, row, extra = {}) => ({ concept: { id: c.id, name: c.name, brand: c.brand || '', category: c.category, status: c.status, productId: c.product_id, locked: c.status === 'tech_pack' && !c.product_id }, colourways: cleanColourways(c.spec?.colourways), alloverBases: ALLOVER_BASES, decorations: Array.isArray(c.spec?.decorations) && c.spec.decorations.length ? c.spec.decorations : null, ...extra,
    styles: Object.fromEntries(Object.entries(STYLES).map(([k, v]) => [k, { label: v.label, kind: v.kind, oneSize: Boolean(v.oneSize) }])), fits: FITS, sizes: SIZES, flat: row,
    sides: row?.style && STYLES[row.style] ? Object.fromEntries((row.placements || []).map(q => [q.id, sideOf(q, row)])) : {} }); // where each graphic is, in the piece's own words: Front, Back, or a cup's Wrap

  // What the open below is on right now, for the page waiting on it (src/progress.js, src/wait.js): the first open of an uploaded piece
  // reads its picture two or three times with the assistant and can take most of a minute; every later open is quick and shows nothing.
  app.get('/v1/lab/concepts/:id/flats/progress', { preHandler: pre }, async req => flatsProgress.read(`flats:${req.params.id}`));
  app.get('/v1/lab/concepts/:id/flats', { preHandler: pre }, async (req, reply) => {
    let c = await concept(req.params.id); if (!c) return bad(reply, 'Not found', 404);
    return flatsProgress.during(`flats:${c.id}`, 'Fetching the piece', step => openFlats(c, reply, step));
  });
  async function openFlats(c, reply, step) {
    step('Reading the picture for its graphics');
    c = await pictureGraphics(c); // a client's own piece: its graphic, lifted off its picture the first time the flats are opened
    const r = (await pool.query('select style, params, placements, check_result, checked_at, updated_at from lab_flats where concept_id=$1', [c.id])).rows[0];
    if (r) r.placements = upgradePlacements(r.params, r.placements); // a graphic saved on a cup's other side before its wrap: on the back beside the front
    const all = await techniques(c.client_id), list = all.map(t => ({ id: t.id, name: t.name, kind: t.kind, base: t.base, rules: t.rules, surfaces: t.surfaces }));
    // a saved flat that does not match its picture (another garment, another sketch, or a cloth colour far from the picture's) says so, and
    // offers to redraw it from the picture
    // madeAs: the technique each graphic is made with when it names none of its own, so the page shows what the sheets will say
    const madeAs = (style, pl) => Object.fromEntries((pl || []).filter(q => !q.techniqueId).map(q => [q.id, techFor(all, q, style).id]).filter(x => x[1]));
    if (r) { step('Comparing the saved flat with the picture'); return shape(c, { ...r.params, placements: r.placements, check: r.check_result, saved: true, updatedAt: r.updated_at }, { techniques: list, firstTechnique: firstTechniques(all), madeAs: madeAs(r.params.style, r.placements), picture: await mismatch(c, r.params) }); }
    step('Reading the picture for the garment, its fit and its colour');
    const init = await initial(c);
    if (!init) return shape(c, null, { techniques: list, firstTechnique: firstTechniques(all), unsupported: looksLikeFootwear(c) && c.category !== 'footwear' ? `This piece reads as footwear, but it sits in a ${c.category} line, so it is not drawn as ${c.category}. A shoe is drawn in panels when it sits in a footwear line: move it there, or change the concept's words.` : `Flats are not drawn for ${c.category} yet. They cover tops, hoodies, sweatshirts, jackets, pants, shorts, caps, beanies and totes.` });
    step('Checking the drawing against the factory rules');
    const checked = await check(init, init.placements, c.client_id);
    step('Comparing the flat with the picture');
    return shape(c, { ...init, check: checked, saved: false }, { techniques: list, firstTechnique: firstTechniques(all), madeAs: madeAs(init.style, init.placements), picture: await mismatch(c, init) });
  }
  // the flat drawn again from the picture (not saved): the garment, fit and colour the picture shows; the graphics come along, the ones added
  // on the flats alone included
  app.get('/v1/lab/concepts/:id/flats/from-picture', { preHandler: pre }, async (req, reply) => {
    const c = await concept(req.params.id); if (!c) return bad(reply, 'Not found', 404);
    const init = await initial(c); if (!init) return bad(reply, 'The picture does not show a garment the flats can draw yet');
    const was = (await pool.query('select params, placements from lab_flats where concept_id=$1', [c.id])).rows[0], old = upgradePlacements(was?.params, was?.placements);
    const extra = old.filter(q => !init.placements.some(x => x.id === q.id || (q.layer && x.layer === q.layer)) && q.source !== 'logo'); // measured from the centre front, so they keep their spots on the new sketch
    const { params, placements } = cleanFlat({ ...init, placements: [...init.placements, ...extra] });
    return { flat: { ...params, placements, check: await check(params, placements, c.client_id), saved: false } };
  });
  // what the concept still needs before it becomes a tech pack: the Design workspace's checklist (src/lab-ready.js)
  app.get('/v1/lab/concepts/:id/ready', { preHandler: pre }, async (req, reply) => {
    if (!UUID.test(String(req.params.id))) return bad(reply, 'Not found', 404);
    const c = (await pool.query('select id, status, category, spec, twist, closeness, product_id, client_verdict, (image is not null) has_image from lab_concepts where id=$1', [req.params.id])).rows[0]; if (!c) return bad(reply, 'Not found', 404);
    const doc = (await pool.query('select doc from lab_studio_docs where concept_id=$1', [c.id])).rows[0]?.doc || null, f = (await pool.query(`select check_result, style, params->>'fit' fit from lab_flats where concept_id=$1`, [c.id])).rows[0];
    // a shoe or a plush is made from its pattern: whether it is saved, its checks, and the material on its main part
    let pattern = null;
    if (c.category === 'footwear' || c.category === 'plush') {
      const row = (await pool.query('select kind, spec from lab_patterns where concept_id=$1', [c.id])).rows[0], foot = c.category === 'footwear';
      let checks = []; try { checks = row ? (foot ? footwearChecks(row.spec) : plushPattern(row.spec).checks) : []; } catch { checks = []; }
      pattern = { saved: Boolean(row), checks, main: foot ? 'upper' : 'body', mainLabel: foot ? 'upper\'s material' : 'body\'s pile' };
    }
    return readiness({ concept: c, studioDoc: doc, flat: f ? { check: f.check_result, style: f.style || '', fit: f.fit || '' } : null, pattern });
  });
  const take = async (req, reply) => {
    const c = await concept(req.params.id); if (!c) return bad(reply, 'Not found', 404), null;
    const { params, placements, error } = cleanFlat(req.body || {}); if (error) return bad(reply, error), null;
    for (const q of placements) if (q.art && !(await pool.query('select 1 from lab_art where id=$1', [q.art])).rowCount) return bad(reply, `${q.name}: that graphic is not in the library`, 422), null;
    for (const e of params.edits) if (e.type === 'ai' && !(await pool.query('select 1 from lab_art where id=$1', [e.art])).rowCount) return bad(reply, 'A redrawn area is missing its picture', 422), null;
    for (const v of ['front', 'back']) if (params.markup?.[v] && !(await pool.query('select 1 from lab_art where id=$1', [params.markup[v].art])).rowCount) return bad(reply, `What was drawn on the ${v} is missing its picture`, 422), null;
    return { c, params, placements };
  };
  app.post('/v1/lab/concepts/:id/flats/check', { preHandler: pre }, async (req, reply) => { const t = await take(req, reply); if (!t) return; const ck = await check(t.params, t.placements, t.c.client_id); return { check: ck, where: Object.fromEntries(t.placements.map(q => [q.id, describe(q, t.params)])) }; });
  // the legs of a pair of trousers or shorts made as its sketch draws them (the Pattern page's Follow the drawing): the leg opening and the
  // knee from the sketch's proportions; every other measurement, the placements and the drawing are kept
  app.post('/v1/lab/concepts/:id/flats/follow-drawing', { preHandler: pre }, async (req, reply) => {
    const c = await concept(req.params.id); if (!c) return bad(reply, 'Not found', 404);
    if (c.status === 'tech_pack' && !c.product_id) return bad(reply, 'This concept is already a tech pack', 409);
    const r = (await pool.query('select params from lab_flats where concept_id=$1', [c.id])).rows[0]; if (!r?.params) return bad(reply, 'Save the flats first', 409);
    const next = followTheDrawing(r.params); if (next === r.params) return bad(reply, 'Only trousers and shorts drawn from a sketch follow their drawing', 422);
    await pool.query('update lab_flats set params=$2, updated_by=$3, updated_at=now() where concept_id=$1', [c.id, next, actorOf(req)]);
    return { ok: true, params: next, legOpening: next.m.legOpening, kneeRatio: next.options?.kneeRatio ?? null };
  });
  // ---- the sketch library as it grows (lab_sketches) ----
  // a flat drawn from its concept's picture is kept in the library when it is saved: the sketch it was drawn on (its frame and inches), its
  // drawings, what it is built with and its measurements, named as the concept; saved again, the entry follows. A client's stays in its room
  async function keepInLibrary(c, params, req) {
    const d = params.drawn; if (!d?.front || d.template !== params.template || !params.template || params.template === 'none') return;
    // a sketch joins the library only when its pattern makes the garment at every size (src/lab-pattern-check.js): whoever starts from it starts
    // from a pattern that sews together, measures to its spec and has everything it is made with
    if (['top', 'bottom', 'cap', 'beanie', 'tote'].includes(STYLES[params.style]?.kind)) { const fails = (STYLES[params.style].oneSize ? ['M'] : SIZES).filter(z => { try { const pat = garmentPattern(params, z); return !pat || !constructionCheck(pat, { m: measurementsFor(params, z), style: params.style }).ok; } catch { return true; } });
      if (fails.length) { log.info?.({ concept: c.id, sizes: fails }, 'not kept in the sketch library: its pattern does not pass the construction check'); return; } }
    const art = async id => (UUID.test(String(id || '')) ? (await pool.query('select png from lab_art where id=$1', [id])).rows[0]?.png || null : null);
    const front = await art(d.front), back = await art(d.back); if (!front) return;
    const thumb = await sharp(front).resize({ width: 360, height: 360, fit: 'contain', background: { r: 255, g: 255, b: 255, alpha: 0 } }).png().toBuffer();
    const words = clip([c.name, c.spec?.silhouette, c.spec?.fabric, c.spec?.fit].filter(Boolean).join(' · '), 300);
    await pool.query(`insert into lab_sketches(client_id, source_concept, style, template, label, words, construction, m, front, back, thumb, created_by) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
      on conflict (source_concept) do update set style=excluded.style, template=excluded.template, label=excluded.label, words=excluded.words, construction=excluded.construction, m=excluded.m, front=excluded.front, back=excluded.back, thumb=excluded.thumb, updated_at=now()`,
    [c.client_id || null, c.id, params.style, params.template, clip(c.name, 120), words, params.options?.construction || {}, params.m || {}, front, back, thumb, actorOf(req)]);
  }
  // the grown sketches a room may use: its own and ours (Future Basics staff see every one)
  const grown = async (req, style = null) => (await pool.query(`select id, client_id, style, template, label, words, construction, (back is not null) has_back, created_at from lab_sketches where not hidden
    and ($1::uuid is null or client_id is null or client_id=$1) and ($2::text is null or style=$2) order by created_at desc limit 400`, [own(req), style])).rows;
  app.get('/v1/lab/library/sketches', { preHandler: pre }, async req => ({ canAdd: !own(req), styles: Object.entries(STYLES).map(([id, st]) => ({ id, label: st.label })), sketches: (await grown(req)).map(r => ({ id: r.id, style: r.style, styleLabel: STYLES[r.style]?.label || r.style, template: r.template, label: r.label, words: r.words, construction: r.construction, hasBack: r.has_back, ours: !r.client_id, at: r.created_at })) }));
  app.get('/v1/lab/library/sketches/:sid/:view', { preHandler: pre }, async (req, reply) => {
    if (!UUID.test(req.params.sid) || !['front', 'back', 'thumb'].includes(req.params.view)) return bad(reply, 'Not found', 404);
    const r = (await pool.query(`select ${req.params.view} img from lab_sketches where id=$1 and ($2::uuid is null or client_id is null or client_id=$2)`, [req.params.sid, own(req)])).rows[0];
    if (!r?.img) return bad(reply, 'Not found', 404); return reply.header('content-type', 'image/png').header('cache-control', 'private, max-age=300').send(r.img);
  });
  // taken out of the library: by Future Basics staff, or by the room it belongs to (its pieces keep their flats)
  app.delete('/v1/lab/library/sketches/:sid', { preHandler: pre }, async (req, reply) => {
    if (!UUID.test(req.params.sid)) return bad(reply, 'Not found', 404);
    const r = await pool.query(`update lab_sketches set hidden=true, updated_at=now() where id=$1 and ($2::uuid is null or client_id=$2) returning id`, [req.params.sid, own(req)]);
    return r.rowCount ? { ok: true } : bad(reply, 'Not found', 404);
  });
  // a sketch added to the library from words (Add a sketch on the sketch pack): the image model draws the front and back technical flats of
  // what is described, on the type's own sketch (its frame and inches), and they join the library; Future Basics staff only (ours, everyone's);
  // two AI generations
  app.post('/v1/lab/library/sketches/generate', { preHandler: pre }, async (req, reply) => {
    if (own(req)) return bad(reply, 'Only Future Basics adds sketches to the library from words', 403);
    const style = String(req.body?.style || ''), label = clip(req.body?.label, 120), words = clip(req.body?.words, 400);
    if (!STYLES[style]) return bad(reply, 'Choose the kind of piece it is'); if (!label) return bad(reply, 'Give the sketch a name');
    const cfg = imageCfg(); if (!cfg.configured) return bad(reply, 'No image model is connected', 503);
    if ((redraws.get(dayOf()) || 0) + 2 > redrawCap()) return bad(reply, `The daily limit of ${redrawCap()} AI redraws of flats is reached. Raise LAB_DAILY_FLAT_AI.`, 429);
    const fit = 'regular', template = defaultTemplate(style, fit, `${label} ${words}`, label), base = fitToTemplate({ ...defaultParams(style, fit), template }), plainP = { ...base, color: '', drawn: undefined, edits: [] }, N = 1024, out = {};
    for (const view of ['front', 'back']) {
      if (!drawingOf(plainP, view)) continue;
      const b = drawingOf(plainP, view).box, w = b.x1 - b.x0, h = b.y1 - b.y0, side = Math.max(w, h), cx0 = (b.x0 + b.x1) / 2 - side / 2, cy0 = (b.y0 + b.y1) / 2 - side / 2;
      const svg = renderSvg(plainP, view, { plain: true, scale: 0, templateSvg, partHref, background: true, raster: true }).replace(/^<svg ([^>]*?)viewBox="[^"]*"/, `<svg $1viewBox="${cx0} ${cy0} ${side} ${side}" width="${N}" height="${N}"`);
      const sketch = await sharp(Buffer.from(svg)).flatten({ background: '#ffffff' }).png().toBuffer();
      const prompt = [`Image 1 is a technical flat sketch of a ${STYLES[style].label.toLowerCase()}, ${view} view.`, `Redraw it as the professional technical flat of this piece, ${view} view, the way a factory tech pack shows it: ${label}${words ? `. ${words}` : ''}.`,
        'Keep the canvas, the scale, the pose and the centre line of image 1, and the neck where image 1 has it, so the drawing still measures in the same inches; draw the shoulders, sleeves, length, hem and silhouette as the piece described has them.',
        `Draw every construction detail the piece has on the ${view}: collar and lapel shape, closures and buttons, pockets and flaps, yokes, panels and seams, cuffs, hems, waistbands, drawcords, topstitching as dashed lines.`,
        'Clean black outlines of even weight on white cloth, flat light grey only where the inside shows, no texture, no shading, no shadows, plain white background. No logos, no text, no people, no labels, no measurements.'].join('\n');
      let img; try { img = cfg.provider === 'fixture' ? sketch : await editImpl({ images: [sketch], prompt, cfg: { ...cfg, size: '1024x1024' } }); } catch (e) { return bad(reply, `The image model could not draw the ${view}: ${clip(e.message, 200)}`, 502); }
      redraws.set(dayOf(), (redraws.get(dayOf()) || 0) + 1);
      const px = v => Math.round(v / side * N), left = Math.max(0, px(b.x0 - cx0)), top = Math.max(0, px(b.y0 - cy0)), bw = Math.min(N - left, px(w)), bh = Math.min(N - top, px(h));
      const rgb = await sharp(img).resize(N, N, { fit: 'fill' }).extract({ left, top, width: bw, height: bh }).removeAlpha().raw().toBuffer();
      out[view] = await sharp(clearBackground(rgb, bw, bh), { raw: { width: bw, height: bh, channels: 4 } }).png().toBuffer();
    }
    if (!out.front) return bad(reply, 'This kind of piece has no front sketch to draw on');
    const thumb = await sharp(out.front).resize({ width: 360, height: 360, fit: 'contain', background: { r: 255, g: 255, b: 255, alpha: 0 } }).png().toBuffer();
    const k = {}, lw = ` ${`${label} ${words}`.toLowerCase().replace(/[^a-z]+/g, ' ')} `; if (/ double breasted /.test(lw)) k.breasted = 'double'; if (/ peak(ed)? lapel/.test(lw)) k.lapel = 'peak';
    const r = await pool.query(`insert into lab_sketches(client_id, style, template, label, words, construction, m, front, back, thumb, created_by) values(null,$1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning id`, [style, template, label, words, k, base.m || {}, out.front, out.back || null, thumb, actorOf(req)]);
    return reply.code(201).send({ id: r.rows[0].id, style, template, label });
  });
  // a grown sketch's drawings, copied onto a concept as its flats' starting drawings (the flats then start as that sketch, with no AI)
  async function startFrom(c, sid, req) {
    const s = (await pool.query(`select * from lab_sketches where id=$1 and not hidden and ($2::uuid is null or client_id is null or client_id=$2)`, [sid, req ? own(req) : (c.client_id || null)])).rows[0]; if (!s) return null;
    const put = async (b, v) => (b ? (await pool.query(`insert into lab_art(concept_id,name,png,thumb,prompt,model,source,in_library) values($1,$2,$3,$4,'','library','flat',false) returning id`, [c.id, clip(`Flat ${v}: from the sketch library (${s.label})`, 80), b, await sharp(b).resize({ width: 256, height: 256, fit: 'inside' }).png().toBuffer()])).rows[0].id : null);
    const drawnStart = { template: s.template, front: await put(s.front, 'front'), back: await put(s.back, 'back'), sketch: s.id, construction: s.construction || {}, style: s.style };
    await pool.query(`update lab_concepts set spec = coalesce(spec,'{}'::jsonb) || jsonb_build_object('drawnStart', $2::jsonb), updated_at=now() where id=$1`, [c.id, JSON.stringify(drawnStart)]);
    c.spec = { ...(c.spec || {}), drawnStart }; return drawnStart;
  }
  app.post('/v1/lab/concepts/:id/flats/from-library-sketch', { preHandler: pre }, async (req, reply) => {
    const c = await concept(req.params.id); if (!c) return bad(reply, 'Not found', 404); if (own(req) && c.client_id !== own(req)) return bad(reply, 'Not found', 404);
    if (c.status === 'tech_pack' && !c.product_id) return bad(reply, 'This concept is already a tech pack', 409);
    if (!UUID.test(String(req.body?.sketch || ''))) return bad(reply, 'Choose a sketch from the library');
    const d = await startFrom(c, req.body.sketch, req); if (!d) return bad(reply, 'That sketch is not in the library', 404);
    await pool.query('delete from lab_flats where concept_id=$1', [c.id]); // the flats start again, as the sketch
    return { ok: true, studio: `/lab/studio?concept=${c.id}&view=front` };
  });

  app.put('/v1/lab/concepts/:id/flats', { preHandler: pre }, async (req, reply) => {
    const t = await take(req, reply); if (!t) return;
    if (t.c.status === 'tech_pack' && !t.c.product_id) return bad(reply, 'This concept is already a tech pack', 409);
    const ck = await check(t.params, t.placements, t.c.client_id);
    await pool.query(`insert into lab_flats(concept_id, style, params, placements, check_result, checked_at, updated_by) values($1,$2,$3,$4,$5,now(),$6)
      on conflict(concept_id) do update set style=excluded.style, params=excluded.params, placements=excluded.placements, check_result=excluded.check_result, checked_at=now(), updated_by=excluded.updated_by, updated_at=now()`,
    [t.c.id, t.params.style, t.params, JSON.stringify(t.placements), ck, actorOf(req)]);
    await recordCorrection(pool, { conceptId: t.c.id, params: t.params, by: actorOf(req), log }); // what of a picture's read was taken off by hand
    let decorations = [], cost = null; try { decorations = await decorationsOf(t.c, t.params, t.placements); cost = await keepDecorations(t.c, decorations); } catch (e) { log.warn?.({ err: e.message }, 'flats decoration costing failed'); }
    thumbSoon(t.c); keepInLibrary(t.c, t.params, req).catch(e => log.warn?.({ err: e.message }, 'sketch library keep failed'));
    return { ok: true, check: ck, where: Object.fromEntries(t.placements.map(q => [q.id, describe(q, t.params)])), decorations, cost: cost ? { decorationCents: cost.decorationCents, landedCents: cost.landedCents, marginPct: cost.marginPct } : null };
  });

  // ---- the spec sheet ----
  // the sketch goes inside the sheet as a data URL, so the saved file, the print and the tech-pack picture all stand on their own
  const sketches = new Map(), templateHref = file => { if (!sketches.has(file)) sketches.set(file, `data:image/svg+xml;base64,${readFileSync(new URL(`./flat-templates/${file}`, import.meta.url)).toString('base64')}`); return sketches.get(file); };
  // the sketch's own markup, drawn inline when the service turns a flat into a picture: a picture of the whole page would be rasterised at
  // the zoom of the frame, which takes half a minute for a close-up
  // the add-on parts as pictures inside the sheet (a data URL, so the sheet stands alone and rasterises without fetching)
  const partData = new Map(), partHref = file => { if (!partData.has(file)) { try { partData.set(file, `data:image/${/\.png$/.test(file) ? 'png' : 'webp'};base64,${readFileSync(new URL(`./flat-parts/${file}`, import.meta.url)).toString('base64')}`); } catch { partData.set(file, ''); } } return partData.get(file); };
  // each sketch's silhouette, as a data URL for the sheet, the PDF and the files: made before drawing (it takes a moment the first time), then kept
  const masks = new Map(), maskHref = file => masks.get(file) || null;
  const prepMasks = async p => { for (const v of ['front', 'back']) { const d = drawingOf(p, v, p.size || 'M'); if (!d || masks.has(d.t.file)) continue;
    try { masks.set(d.t.file, `data:image/png;base64,${(await maskFor(d.t.file, file => readFileSync(new URL(`./flat-templates/${file}`, import.meta.url)), file => readFileSync(new URL(`./flat-templates/masks/${file}`, import.meta.url)))).toString('base64')}`); } catch (e) { log.warn?.({ err: e.message, file: d.t.file }, 'flat silhouette not made'); } } };
  const inline = new Map(), templateSvg = file => { if (!inline.has(file)) { const t = readFileSync(new URL(`./flat-templates/${file}`, import.meta.url), 'utf8'); inline.set(file, t.slice(t.indexOf('>', t.indexOf('<svg')) + 1, t.lastIndexOf('</svg>'))); } return inline.get(file); };
  // the areas the image model redrew, as data URLs for the same reason
  const editHrefsOf = async params => { const ids = [...new Set([...(params.edits || []).filter(e => e.type === 'ai').map(e => e.art), ...['front', 'back'].map(v => params.drawn?.[v]).filter(Boolean), ...['front', 'back'].map(v => params.markup?.[v]?.art).filter(Boolean)])]; if (!ids.length) return {};
    return Object.fromEntries((await pool.query('select id, png from lab_art where id = any($1::uuid[])', [ids])).rows.map(r => [r.id, `data:image/png;base64,${r.png.toString('base64')}`])); };

  // a CAD flat from picks alone, before anything is saved (the Create page): { base, addons, parts, colour: { name, hex }, view } → a PNG at
  // print size with no background, or ?as=svg the vector. No AI, so nothing is charged; nothing is kept until the piece is opened
  app.post('/v1/lab/recipe/cad', { preHandler: pre }, async (req, reply) => {
    const b = req.body || {}, hex = hexOf(b.colour?.hex), r = cookRecipe({ base: b.base, addons: b.addons, parts: b.parts, system: hex ? { name: 'Colour', colours: [{ name: clip(b.colour?.name, 40) || hex, hex }] } : null }); if (r.error) return bad(reply, r.error);
    if (r.start) return bad(reply, 'This one opens as its own drawing. Open it in the Studio and download it there.', 409);
    const view = b.view === 'back' ? 'back' : 'front'; await prepMasks(r.params);
    const svg = renderSvg(r.params, view, { maskHref, scale: FLAT_SCALE, templateSvg, partHref, showDims: false, plain: true, raster: true });
    return sendDrawing(reply.header('cache-control', 'no-store'), req.query?.as === 'svg' ? clearPage(svg) : svg, { name: `${dlSlugOf(b.name || r.name)}-cad-${view}`, as: req.query?.as === 'svg' ? '' : 'png', clear: true });
  });

  // ---- an area of the flat redrawn by the image model ----
  const redraws = new Map(), dayOf = () => new Date().toISOString().slice(0, 10), redrawCap = () => Math.max(0, Number(env.LAB_DAILY_FLAT_AI ?? 60) || 0);
  app.post('/v1/lab/concepts/:id/flats/redraw', { preHandler: pre }, async (req, reply) => {
    const t = await take(req, reply); if (!t) return;
    if (t.c.status === 'tech_pack' && !t.c.product_id) return bad(reply, 'This concept is already a tech pack', 409);
    const b = req.body || {}, view = b.view === 'back' ? 'back' : 'front', prompt = clip(b.prompt, 300);
    if (prompt.length < 3) return bad(reply, 'Say what to change in the area');
    const hits = brandHits(prompt, (await pool.query('select name from lab_brands')).rows.map(r => r.name));
    if (hits.length) return bad(reply, `Leave other brands out of the prompt (${hits.slice(0, 3).join(', ')}). Describe the detail in your own words.`);
    const box = cleanEdits([{ type: 'detail', kind: 'erase', view, ...(b.box || {}) }])[0]; if (!box || box.w < .5 || box.h < .5) return bad(reply, 'Select an area at least half an inch across');
    const cfg = imageCfg(); if (!cfg.configured) return bad(reply, 'No image model is connected', 503);
    if ((redraws.get(dayOf()) || 0) >= redrawCap()) return bad(reply, `The daily limit of ${redrawCap()} AI redraws of flats is reached. Raise LAB_DAILY_FLAT_AI.`, 429);
    try { await charge(req, { kind: 'flat', conceptId: t.c.id }); } catch (e) { return bad(reply, e.message, e.status || 500, e.meter ? { code: e.code, meter: e.meter } : {}); }
    // the view as it stands, in black and white (the model draws line art; the colour goes back on afterwards), framed on the area with room
    // around it so the model sees how the change joins the rest
    const N = 1024, side = Math.max(box.w, box.h) * 2.2, cx0 = box.x - side / 2, cy0 = box.y - side / 2;
    const plainP = { ...t.params, color: '', edits: t.params.edits.filter(e => e.type !== 'block') }, hrefs = await editHrefsOf(plainP);
    const frame = background => Buffer.from(renderSvg(plainP, view, { plain: true, scale: 0, templateSvg, partHref, editHrefs: hrefs, background, raster: true }).replace(/^<svg ([^>]*?)viewBox="[^"]*"/, `<svg $1viewBox="${cx0} ${cy0} ${side} ${side}" width="${N}" height="${N}"`));
    const before = await sharp(frame(true)).flatten({ background: '#ffffff' }).png().toBuffer();
    const cloth = await sharp(frame(false)).ensureAlpha().extractChannel('alpha').raw().toBuffer();
    const px = v => Math.round(v / side * N), bx = px(box.x - box.w / 2 - cx0), by = px(box.y - box.h / 2 - cy0), bw = Math.max(1, Math.min(N - bx, px(box.w))), bh = Math.max(1, Math.min(N - by, px(box.h)));
    const m = Buffer.alloc(N * N * 4, 255); for (let y = by; y < by + bh; y++) for (let x = bx; x < bx + bw; x++) m[(y * N + x) * 4 + 3] = 0;
    const mask = await sharp(m, { raw: { width: N, height: N, channels: 4 } }).png().toBuffer();
    let out;
    try {
      out = cfg.provider === 'fixture'
        ? await sharp(before).composite([{ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${N}" height="${N}"><ellipse cx="${bx + bw / 2}" cy="${by + bh / 2}" rx="${bw * .35}" ry="${bh * .35}" fill="none" stroke="#141416" stroke-width="6"/></svg>`) }]).png().toBuffer()
        : await editImpl({ images: [before], mask, prompt: flatEditPrompt(prompt), cfg: { ...cfg, size: '1024x1024' } });
    } catch (e) { return bad(reply, `The image model could not do it: ${clip(e.message, 200)}`, 502); }
    redraws.set(dayOf(), (redraws.get(dayOf()) || 0) + 1);
    // the area alone, grey, clear outside the cloth unless the model drew a line there, so the garment's colour goes back on over it
    const grey = await sharp(out).resize(N, N, { fit: 'fill' }).greyscale().extract({ left: bx, top: by, width: bw, height: bh }).raw().toBuffer();
    const rgba = Buffer.alloc(bw * bh * 4);
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) { const g = grey[y * bw + x], i = (y * bw + x) * 4; rgba[i] = rgba[i + 1] = rgba[i + 2] = g; rgba[i + 3] = cloth[(by + y) * N + bx + x] > 0 || g < 200 ? 255 : 0; }
    const png = await sharp(rgba, { raw: { width: bw, height: bh, channels: 4 } }).png().toBuffer(), thumb = await sharp(png).resize({ width: 256, height: 256, fit: 'inside' }).png().toBuffer();
    const art = (await pool.query(`insert into lab_art(concept_id,name,png,thumb,prompt,model,source,in_library,created_by) values($1,$2,$3,$4,$5,$6,'flat',false,$7) returning id`, [t.c.id, clip(`Flat: ${prompt}`, 80), png, thumb, prompt, cfg.model || cfg.provider, actorOf(req)])).rows[0].id;
    return { edit: { id: 'ai' + art.slice(0, 8), type: 'ai', view, x: box.x, y: box.y, w: box.w, h: box.h, art, prompt }, left: Math.max(0, redrawCap() - (redraws.get(dayOf()) || 0)) };
  });
  // ---- the concept picture drawn from the flats ----
  // A piece started from the recipe menu or a sketch has measured, coloured flats but no picture. The front flat, in its colour and with its
  // details, goes to the image model as the reference for a product photograph of that garment; the answer becomes the concept's picture
  // (the one before is kept as a version in the studio). One AI generation, counted with the flats' redraws.
  app.post('/v1/lab/concepts/:id/flats/picture', { preHandler: pre }, async (req, reply) => {
    const c = await concept(req.params.id); if (!c) return bad(reply, 'Not found', 404);
    if (c.status === 'tech_pack') return bad(reply, 'This concept is already a tech pack', 409);
    const row = (await pool.query('select params, placements, (select image is not null from lab_concepts where id=$1) has_image from lab_flats where concept_id=$1', [c.id])).rows[0];
    if (!row) return bad(reply, 'Save the flats first: the picture is drawn from them', 409);
    if (row.has_image && !req.body?.replace) return bad(reply, 'This concept already has a picture. Send replace to draw a new one from the flats.', 409);
    const cfg = imageCfg(); if (!cfg.configured) return bad(reply, 'No image model is connected', 503);
    if ((redraws.get(dayOf()) || 0) >= redrawCap()) return bad(reply, `The daily limit of ${redrawCap()} AI drawings from flats is reached. Raise LAB_DAILY_FLAT_AI.`, 429);
    try { await charge(req, { kind: 'flat', conceptId: c.id }); } catch (e) { return bad(reply, e.message, e.status || 500, e.meter ? { code: e.code, meter: e.meter } : {}); }
    const p = row.params; await prepMasks(p);
    // the front flat, and the back flat beside it: the model sees every detail the flats draw, back pockets and back yokes included
    const flatPng = async v => sharp(Buffer.from(renderSvg(p, v, { plain: true, scale: 40, templateSvg, partHref, maskHref, editHrefs: await editHrefsOf(p), alloverHref: await alloverHrefOf(p), raster: true })), { density: 150 })
      .resize({ width: 1024, height: 1024, fit: 'contain', background: '#ffffff' }).flatten({ background: '#ffffff' }).png().toBuffer();
    const flat = await flatPng('front'), back = viewsOf(p.style).includes('back') && drawingOf(p, 'back') ? await flatPng('back') : null;
    const fab = (Array.isArray(c.spec?.materials) ? c.spec.materials : []).find(m => m.kind === 'fabric' && m.role === 'main'), cw = (c.spec?.colourways || [])[0];
    const cloth = fab ? [fab.spec?.weightGsm ? fab.spec.weightGsm + ' gsm' : '', fab.spec?.construction || fab.name].filter(Boolean).join(' ') : '';
    const words = [cloth ? `in ${cloth}` : '', cw?.name ? `colour ${cw.name}` : '', necklineWords(p) ? `with a ${necklineOf(p.neckline).label.toLowerCase()}` : '', washPrompt(p)].filter(Boolean).join(', ');
    // every detail of the flats in words (src/lab-trip.js), and, when it is drawn again, the ones the last picture left out
    const details = flatDetails(p, { placements: upgradePlacements(p, row.placements), fabric: cloth, colourName: cw?.hex === p.color ? cw.name : '' });
    const insist = Array.isArray(req.body?.insist) ? req.body.insist.map(String).slice(0, 40) : [];
    const prompt = pictureFromFlatsPrompt({ details, words, back: Boolean(back), insist });
    let out; try { out = cfg.provider === 'fixture' ? await sharp(flat).flatten({ background: '#e9e9e6' }).png().toBuffer() : await editImpl({ images: back ? [flat, back] : [flat], prompt, cfg: { ...cfg, size: '1024x1024' } }); }
    catch (e) { return bad(reply, `The image model could not draw it: ${clip(e.message, 200)}`, 502); }
    redraws.set(dayOf(), (redraws.get(dayOf()) || 0) + 1);
    const image = await sharp(out).flatten({ background: '#ffffff' }).resize({ width: 2048, height: 2048, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 90 }).toBuffer();
    const thumb = await sharp(image).resize({ width: 420, height: 420, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 72 }).toBuffer();
    // the picture before, if any, is kept once so it can be put back from the studio
    await pool.query(`insert into lab_studio_docs(concept_id, doc, original, applied_at, updated_by) select id, '{}'::jsonb, image, now(), $2 from lab_concepts where id=$1 and image is not null
      on conflict(concept_id) do update set original=coalesce(lab_studio_docs.original, (select image from lab_concepts where id=$1))`, [c.id, actorOf(req)]);
    // the picture is checked against the flats: each detail that can be seen from the front, kept or missing (one vision call; none without one)
    const check = await checkPicture(c, image, details);
    await recordCheck(pool, { conceptId: c.id, params: p, check, insist, by: actorOf(req), log }); // counted on the Flats ↔ picture page (/lab/trip)
    await pool.query(`update lab_concepts set image=$2, thumb=$3, raw=null, image_note='Drawn from the flats', spec = coalesce(spec,'{}'::jsonb) || jsonb_build_object('pictureCheck', $4::jsonb), updated_at=now() where id=$1`, [c.id, image, thumb, JSON.stringify(check ? { ...check, at: new Date().toISOString() } : null)]);
    await pool.query('delete from lab_concept_views where concept_id=$1', [c.id]); // views drawn from an older picture
    // the Studio opens its saved layers before the concept's picture: the old base (often a blank page) comes off them, so the new picture is the
    // base and what was laid over it (a logo, type, graphics from the flats) stays on top
    await pool.query(`update lab_studio_docs set doc = jsonb_set(doc, '{layers}', coalesce((select jsonb_agg(l) from jsonb_array_elements(doc->'layers') l where l->>'kind' is distinct from 'base'), '[]'::jsonb))
      where concept_id=$1 and jsonb_typeof(doc->'layers')='array'`, [c.id]);
    return { ok: true, left: Math.max(0, redrawCap() - (redraws.get(dayOf()) || 0)), check, details: details.map(d => ({ key: d.key, view: d.view, label: d.label, layer: Boolean(d.layer) })) };
  });
  // the picture drawn from the flats, checked: a yes or no for each detail that shows from the front (FLAT_TRIP_FIXTURE stands in for it in tests)
  async function checkPicture(c, image, details) {
    const a = auditOf(details); if (!a.checked.length) return null;
    if (env.AI_FIXTURE || !env.ANTHROPIC_API_KEY) { const f = tripFixture(c); if (!f?.missing) return null; return auditResult(Object.fromEntries(a.checked.map((d, i) => [`d${i}`, f.missing.some(k => d.key.startsWith(k)) ? 'no' : 'yes'])), a.checked); }
    try { const jpeg = await sharp(image).resize({ width: 1024, height: 1024, fit: 'inside' }).jpeg({ quality: 85 }).toBuffer();
      return auditResult(await pickImpl(a.system, [{ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: jpeg.toString('base64') } }, { type: 'text', text: a.text }], a.schema, { maxTokens: 900 }), a.checked); }
    catch (e) { log.warn?.({ err: e.message }, 'picture check failed'); return null; }
  }
  // how a piece is built and finished, read from its picture and its drawn flats (one vision call; FLAT_TRIP_FIXTURE stands in for it in tests)
  async function readBuild(c, drawn, style) {
    if (env.AI_FIXTURE || !env.ANTHROPIC_API_KEY) { const f = tripFixture(c)?.build; return f ? { build: cleanConstruction(f.build || {}), look: f.look || null } : null; }
    const imgs = [], pic = (await pool.query('select image from lab_concepts where id=$1', [c.id])).rows[0]?.image; if (pic) imgs.push(['The picture of the piece', pic]);
    for (const v of ['front', 'back']) { const r = drawn?.[v] ? (await pool.query('select png from lab_art where id=$1', [drawn[v]])).rows[0] : null; if (r?.png) imgs.push([`Its technical flat, ${v}`, r.png]); }
    if (!imgs.length) return null; const content = [];
    for (const [label, b] of imgs.slice(0, 3)) content.push({ type: 'text', text: label }, { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: (await sharp(b).resize({ width: 1100, height: 1100, fit: 'inside' }).flatten({ background: '#ffffff' }).jpeg({ quality: 82 }).toBuffer()).toString('base64') } });
    content.push({ type: 'text', text: `${buildAsk(style)} Then say how it is finished: its neckline, wash, wear, whether it is cropped, and the colour of contrast pockets and trims.` });
    try { const out = await pickImpl(BUILD_SYSTEM, content, { type: 'object', additionalProperties: false, required: ['build', 'look'], properties: { build: BUILD_SCHEMA, look: LOOK_SCHEMA } }, { maxTokens: 1000 }); return { build: cleanConstruction(out?.build), look: out?.look || null }; }
    catch (e) { log.warn?.({ err: e.message }, 'flats build read failed'); return null; }
  }
  // ---- the flat drawn from the picture ----
  // Each view: the sketch as it stands (framed square on its own box) and the concept's picture go to the image model, which draws the flat
  // of the garment in the picture on the sketch's frame and in its colours. The result replaces the sketch inside the same box, so every
  // placement, dimension and point of measure stays in inches; its outline (everything not joined to the white background) is the cloth.
  // what was drawn on a view by hand (the Pencil, a brush, shapes, type): kept as a picture, which the flat then lays over that view in inches
  app.post('/v1/lab/concepts/:id/flats/markup', { preHandler: pre, bodyLimit: 20_000_000 }, async (req, reply) => {
    const c = await concept(req.params.id); if (!c) return bad(reply, 'Not found', 404);
    const view = req.body?.view === 'back' ? 'back' : 'front', m = /^data:image\/png;base64,(.+)$/.exec(String(req.body?.png || '')); if (!m) return bad(reply, 'Send the drawing as a PNG');
    let png; try { png = await sharp(Buffer.from(m[1], 'base64')).png().toBuffer(); const meta = await sharp(png).metadata(); if (!(meta.width <= 4096 && meta.height <= 4096)) return bad(reply, 'The drawing is too large'); } catch { return bad(reply, 'That drawing could not be read'); }
    const thumb = await sharp(png).resize({ width: 256, height: 256, fit: 'inside' }).png().toBuffer();
    const art = (await pool.query(`insert into lab_art(concept_id,name,png,thumb,prompt,source,in_library,created_by) values($1,$2,$3,$4,$5,'flat',false,$6) returning id`, [c.id, `Flat ${view}: drawn on`, png, thumb, 'drawn by hand', actorOf(req)])).rows[0].id;
    return { art };
  });
  app.post('/v1/lab/concepts/:id/flats/draw', { preHandler: pre }, async (req, reply) => {
    const t = await take(req, reply); if (!t) return;
    if (t.c.status === 'tech_pack' && !t.c.product_id) return bad(reply, 'This concept is already a tech pack', 409);
    const img = (await pool.query('select image from lab_concepts where id=$1', [t.c.id])).rows[0]?.image; if (!img) return bad(reply, 'The concept has no picture to draw from yet');
    const views = (Array.isArray(req.body?.views) ? req.body.views : ['front', 'back']).filter(v => v === 'front' || v === 'back');
    if (!views.length || !views.every(v => drawingOf(t.params, v))) return bad(reply, 'This sketch has no such view to draw over');
    const cfg = imageCfg(); if (!cfg.configured) return bad(reply, 'No image model is connected', 503);
    if ((redraws.get(dayOf()) || 0) + views.length > redrawCap()) return bad(reply, `The daily limit of ${redrawCap()} AI redraws of flats is reached. Raise LAB_DAILY_FLAT_AI.`, 429);
    try { await charge(req, { kind: 'flat', conceptId: t.c.id, units: views.length }); } catch (e) { return bad(reply, e.message, e.status || 500, e.meter ? { code: e.code, meter: e.meter } : {}); }
    const photo = await sharp(img).resize({ width: 1024, height: 1024, fit: 'inside' }).jpeg({ quality: 88 }).toBuffer();
    const words = clip([t.c.name, t.c.spec?.silhouette, t.c.spec?.fabric].filter(Boolean).join(' · '), 200);
    const plainP = { ...t.params, color: '', drawn: undefined, edits: [] }, N = 1024, drawn = { template: t.params.template };
    for (const view of views) {
      const b = drawingOf(plainP, view).box, w = b.x1 - b.x0, h = b.y1 - b.y0, side = Math.max(w, h), cx0 = (b.x0 + b.x1) / 2 - side / 2, cy0 = (b.y0 + b.y1) / 2 - side / 2;
      const svg = renderSvg(plainP, view, { plain: true, scale: 0, templateSvg, partHref, background: true, raster: true }).replace(/^<svg ([^>]*?)viewBox="[^"]*"/, `<svg $1viewBox="${cx0} ${cy0} ${side} ${side}" width="${N}" height="${N}"`);
      const sketch = await sharp(Buffer.from(svg)).flatten({ background: '#ffffff' }).png().toBuffer();
      let out;
      try {
        out = cfg.provider === 'fixture'
          ? await sharp(sketch).composite([{ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${N}" height="${N}"><rect x="${N * .3}" y="${N * .3}" width="${N * .4}" height="${N * .4}" fill="#3d5a80" stroke="#141416" stroke-width="6"/></svg>`) }]).png().toBuffer()
          : await editImpl({ images: [sketch, photo], prompt: flatDrawPrompt(view, words), cfg: { ...cfg, size: '1024x1024' } });
      } catch (e) { return bad(reply, `The image model could not draw the ${view}: ${clip(e.message, 200)}`, 502); }
      redraws.set(dayOf(), (redraws.get(dayOf()) || 0) + 1);
      // the view's own box, cut back out of the square, with the white joined to the edges made clear: what is left is the garment
      const px = v => Math.round(v / side * N), left = Math.max(0, px(b.x0 - cx0)), top = Math.max(0, px(b.y0 - cy0)), bw = Math.min(N - left, px(w)), bh = Math.min(N - top, px(h));
      const rgb = await sharp(out).resize(N, N, { fit: 'fill' }).extract({ left, top, width: bw, height: bh }).removeAlpha().raw().toBuffer();
      const png = await sharp(clearBackground(rgb, bw, bh), { raw: { width: bw, height: bh, channels: 4 } }).png().toBuffer(), thumb = await sharp(png).resize({ width: 256, height: 256, fit: 'inside' }).png().toBuffer();
      drawn[view] = (await pool.query(`insert into lab_art(concept_id,name,png,thumb,prompt,model,source,in_library,created_by) values($1,$2,$3,$4,$5,$6,'flat',false,$7) returning id`, [t.c.id, clip(`Flat ${view}: drawn from the picture`, 80), png, thumb, 'flat from the picture', cfg.model || cfg.provider, actorOf(req)])).rows[0].id;
    }
    // the drawing shows how the piece is built; the flats keep it in words too (the page puts it on the flats it saves), so the pattern drafts
    // what the picture has and the tech pack lists it
    const got = ['top', 'bottom'].includes(STYLES[t.params.style]?.kind) ? await readBuild(t.c, drawn, t.params.style) : null, build = got?.build;
    // the look as flat fields the page sets (only what the read found)
    const lk = got?.look ? applyLook({ ...t.params, edits: [], neckline: null, wash: null, distress: null, options: { ...(t.params.options || {}), cropped: false } }, got.look) : null;
    const look = lk ? { ...(lk.neckline ? { neckline: lk.neckline } : {}), ...(lk.wash ? { wash: lk.wash } : {}), ...(lk.distress ? { distress: lk.distress } : {}), ...(lk.options.cropped ? { cropped: true } : {}) } : null;
    return { drawn, left: Math.max(0, redrawCap() - (redraws.get(dayOf()) || 0)), ...(build && Object.keys(build).length ? { construction: build, words: constructionWords(constructionOf({ ...t.params, edits: [], options: { ...(t.params.options || {}), construction: build } })) } : {}), ...(look && Object.keys(look).length ? { look } : {}) };
  });
  const gradeWords = q => (q.grade || []).map(g => `${g.sizes[0]}${g.sizes.length > 1 ? '–' + g.sizes[g.sizes.length - 1] : ''} ${fmt(g.w)} × ${fmt(g.h)}`).join(' · ');
  // the labels chosen on the concept (its materials), each with its face drawn at size, for tagMarks
  // the labels chosen on the concept, as they are in the library now (with a face designed in the studio), each with its face for tagMarks
  const labelsOf = async c => {
    const picks = (Array.isArray(c.spec?.materials) ? c.spec.materials : []).filter(m => m.kind === 'tag'); if (!picks.length) return [];
    const now = new Map((await pool.query(`select id, spec from lab_materials where id = any($1::uuid[])`, [picks.map(m => m.id).filter(id => UUID.test(String(id)))])).rows.map(r => [r.id, r.spec || {}]));
    return Promise.all(picks.map(async m => {
      const spec = { ...(m.spec || {}), ...(now.get(m.id) || {}) }, fill = m.colour?.hex || '';
      const face = UUID.test(String(spec.face || '')) ? (await pool.query('select png from lab_art where id=$1', [spec.face])).rows[0]?.png : null;
      return { id: m.id, name: m.name, spec, fill, href: face ? `data:image/png;base64,${face.toString('base64')}` : `data:image/svg+xml;base64,${Buffer.from(tagFaceSvg(spec, { pxPerMm: 6, fill, brand: c.brand || '' })).toString('base64')}` };
    }));
  };
  async function sheet(c, { size, raster = false } = {}) { // raster: for a picture of the sheet (the tech pack's files), not the SVG a browser opens
    const r = (await pool.query('select params, placements, check_result from lab_flats where concept_id=$1', [c.id])).rows[0]; if (!r) return null;
    const p = { ...r.params, size: SIZES.includes(size) ? size : r.params.size || 'M' }, pl = upgradePlacements(r.params, r.placements), list = await techniques(c.client_id), hrefs = {};
    for (const q of pl) { const b = await pngOf(q); if (b) hrefs[q.id] = `data:image/png;base64,${(await sharp(b).resize({ width: 600, height: 600, fit: 'inside', withoutEnlargement: true }).png().toBuffer()).toString('base64')}`; }
    const ck = r.check_result || { findings: {}, summary: { fail: 0, warn: 0 } };
    const views = viewsOf(p.style);
    await prepMasks(p);
    const tags = tagMarks(p, await labelsOf(c));
    const editHrefs = await editHrefsOf(p), alloverHref = await alloverHrefOf(p), washHrefs = raster ? await washPictures(p, views, { maskHref, templateSvg, partHref, editHrefs }) : {}, svgs = views.map(v => renderSvg(p, v, { maskHref, placements: pl, hrefs, findings: ck.findings, showPom: true, scale: 0, templateHref, partHref, editHrefs, alloverHref, tags, raster, ...washHrefs[v] }));
    // one page, 17 × 11 in at 100 units an inch: the flats across the top, the placements and the measurements under them
    const W = 1700, T = (x, y, s, t, o = {}) => `<text x="${x}" y="${y}" font-size="${s}" font-family="Space Grotesk, Helvetica, Arial, sans-serif" font-weight="${o.w || 400}" fill="${o.c || '#141416'}"${o.a ? ` text-anchor="${o.a}"` : ''}>${esc(t)}</text>`;
    const colW = (W - 120) / svgs.length; let y = 150;
    let body = svgs.map((s, i) => s.replace('<svg ', `<svg x="${60 + i * colW}" y="120" width="${colW - 20}" height="520" preserveAspectRatio="xMidYMid meet" `)).join('');
    y = 680; body += T(60, y, 20, 'Placements', { w: 600 }); y += 12;
    const lv = q => (ck.findings[q.id] || []).some(f => f.level === 'fail') ? ['Cannot be made as drawn', '#a02a20'] : (ck.findings[q.id] || []).some(f => f.level === 'warn') ? ['Check', '#8a5a00'] : ['Ready', '#17603a'];
    pl.forEach((q, i) => { const t = techFor(list, q, p.style); y += 30; body += T(60, y, 14, `${i + 1}. ${q.name}`, { w: 600 }) + T(360, y, 14, `${t.name} · ${fmtCm(q.w)} × ${fmtCm(q.h)}`) + T(1640, y, 13, lv(q)[0], { a: 'end', c: lv(q)[1], w: 600 }); y += 20; body += T(76, y, 13, `${sideOf(q, p)}: ${describe(q, p)}`, { c: '#45454c' });
      if (q.grade) { y += 18; body += T(76, y, 13, `Artwork by size: ${gradeWords(q)}`, { c: '#45454c' }); } });
    if (p.allover) { y += 30; body += T(60, y, 14, `All over: ${p.allover.name}`, { w: 600 }) + T(360, y, 14, `${p.allover.base} · a ${p.allover.type} repeat of ${fmt(p.allover.w)} × ${fmt(p.allover.h)}`); }
    if (!pl.length) { y += 30; body += T(60, y, 14, 'Nothing placed on this piece.', { c: '#727278' }); }
    // the colour, the details and the stitching changed on the sketch, in words the factory reads
    const eds = (p.edits || []).filter(e => views.includes(e.view));
    if (p.color || eds.length || washWords(p).length || necklineWords(p)) { y += 44; body += T(60, y, 20, 'Colour, wash, details and stitching', { w: 600 }); y += 6;
      const wrap = t => { const out = ['']; for (const w of t.split(' ')) { if ((out[out.length - 1] + ' ' + w).length > 120) out.push(''); out[out.length - 1] += (out[out.length - 1] ? ' ' : '') + w; } return out; };
      for (const line of [...(p.color ? [`Main colour ${p.color}`] : []), ...(necklineWords(p) ? [`Neckline: ${necklineWords(p)}`] : []), ...washWords(p), ...eds.map(e => describeEdit(e, p))]) wrap(line).forEach((part, i) => { y += i ? 17 : 22; body += T(i ? 90 : 76, y, 13, part, { c: '#45454c' }); }); }
    const pom = pomTable(p), cols = pom[0].values.map(v => v.size), cx = 1040; let py = 680;
    body += T(cx, py, 20, `Points of measure (inches) · sample size ${STYLES[p.style].oneSize ? 'one size' : 'M'}${washShrink(p) ? ' · finished, after wash' : ''}`, { w: 600 }); py += 30;
    body += T(cx, py, 12, 'Point', { w: 600, c: '#727278' }) + cols.map((s, i) => T(cx + 330 + i * 52, py, 12, s, { w: 600, c: s === 'M' ? '#141416' : '#727278', a: 'end' })).join('') + T(cx + 330 + cols.length * 52 + 20, py, 12, 'Tol ±', { w: 600, c: '#727278', a: 'end' });
    for (const row of pom) { py += 22; body += T(cx, py, 12, `${row.code} ${row.name}`.slice(0, 48)) + row.values.map((v, i) => T(cx + 330 + i * 52, py, 12, String(v.value), { a: 'end', w: v.size === 'M' ? 600 : 400 })).join('') + T(cx + 330 + cols.length * 52 + 20, py, 12, String(row.tolerance), { a: 'end', c: '#727278' }); }
    const head = `${T(60, 62, 30, c.name, { w: 600 })}${T(60, 92, 15, `${STYLES[p.style].label}${STYLES[p.style].kind === 'goods' ? '' : ` · ${FITS[p.fit] || p.fit} fit`} · Future Basics Design Lab · ${new Date().toISOString().slice(0, 10)}`, { c: '#727278' })}${T(1640, 62, 15, ck.summary.fail ? `${ck.summary.fail} problem${ck.summary.fail === 1 ? '' : 's'} to fix before it can be made` : ck.summary.warn ? `${ck.summary.warn} thing${ck.summary.warn === 1 ? '' : 's'} to check` : 'Ready to make', { a: 'end', w: 600, c: ck.summary.fail ? '#a02a20' : ck.summary.warn ? '#8a5a00' : '#17603a' })}`;
    const H = Math.max(y, py) + 60;
    return { editHrefs, alloverHref, washHrefs, svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="${W}" height="${H}" fill="#ffffff"/><rect x="0" y="0" width="${W}" height="6" fill="#4bff9a"/>${head}${body}</svg>`, p, pl, hrefs, svgs, views, tags };
  }
  app.get('/v1/lab/concepts/:id/flats/sheet.svg', { preHandler: pre }, async (req, reply) => {
    const c = await concept(req.params.id); if (!c) return bad(reply, 'Not found', 404);
    const s = await sheet(c, { size: req.query?.size }); if (!s) return bad(reply, 'Save the flats first', 404);
    return reply.header('content-type', 'image/svg+xml; charset=utf-8').header('cache-control', 'private, no-cache').header('content-disposition', `inline; filename="${c.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-spec.svg"`).send(s.svg);
  });
  // the decoration sheet: one page per placement, for the factory's decoration department (or the print or embroidery shop)
  async function decorationPdf(c, { factory = false } = {}) { // factory: the copy a factory gets, without our cost estimates (its quote sets them)
    const s = await sheet(c); if (!s) return null;
    const list = await techniques(c.client_id), notes = new Map((await pool.query('select id, factory_note, art_guide, summary from lab_techniques')).rows.map(r => [r.id, r])), decos = await decorationsOf(c, s.p, s.pl), ck = (await pool.query('select check_result from lab_flats where concept_id=$1', [c.id])).rows[0]?.check_result || { findings: {} };
    const b = brandDoc({ title: `${c.name} · decorations`, kind: 'Decoration sheet', ref: `${s.pl.length} placement${s.pl.length === 1 ? '' : 's'}`, footerNote: (factory ? 'Future Basics · decoration sheet · ' : 'Future Basics · decoration sheet · costs are estimates, the factory\'s quote confirms them · ') + 'colours as Pantone C, matched from the artwork: confirm each against a swatch book' });
    const { doc, L, CW } = b;
    if (!s.pl.length && !s.p.allover) { doc.fillColor(INK).font('SG-B').fontSize(18).text(safe(c.name), L, b.bodyTop); doc.fillColor(DIM).font('SG').fontSize(11).text('Nothing is placed on this piece yet.', L, doc.y + 8); return b.finish(); }
    // a section that would not fit with its first rows starts on the next page, so a heading is never left alone at the bottom
    const room = (y, need) => { if (y + need <= b.bodyBottom) return y; doc.addPage(); return b.bodyTop; };
    for (const [i, q] of s.pl.entries()) {
      if (i) doc.addPage();
      const t = techFor(list, q, s.p.style), n = notes.get(t.id) || {}, dd = decos.find(x => x.id === q.id), y0 = b.bodyTop;
      doc.fillColor(DIM).font('MONO').fontSize(8.5).text(safe(`${String(i + 1).padStart(2, '0')} / ${String(s.pl.length).padStart(2, '0')}  ·  ${sideOf(q, s.p).toUpperCase()}`), L, y0, { characterSpacing: 1 });
      doc.fillColor(INK).font('SG-B').fontSize(20).text(safe(q.name), L, doc.y + 4, { width: CW });
      doc.fillColor(DIM).font('SG').fontSize(10.5).text(safe(`${c.name} · made as ${t.name}`), L, doc.y + 2, { width: CW });
      let y = doc.y + 12; const col = CW / 4;
      fact(b, 'Width', fmtCm(q.w), L, y, col); fact(b, 'Height', fmtCm(q.h), L + col, y, col); fact(b, 'Colours', String(dd?.colours ?? '—'), L + col * 2, y, col); (factory ? fact(b, 'Side', sideOf(q, s.p), L + col * 3, y, col) : fact(b, 'Cost per piece', dd?.unpriced ? 'No estimate yet' : dd ? `$${(dd.perPieceCents / 100).toFixed(2)}` : '—', L + col * 3, y, col)); y += 46;
      // the artwork, and the flat with the placement on it
      const art = s.hrefs[q.id] ? Buffer.from(s.hrefs[q.id].split(',')[1], 'base64') : null, bw = CW * .48, bh = 140; // low enough that a placement with several threads and a check still fits its one page
      doc.rect(L, y, bw, bh).fill('#f3f2ee'); if (art) { try { doc.image(art, L + 10, y + 10, { fit: [bw - 20, bh - 20], align: 'center', valign: 'center' }); } catch { /* left blank */ } } doc.rect(L, y, bw, bh).lineWidth(.6).strokeColor(LINE).stroke();
      try { const flat = await sharp(Buffer.from(renderSvg(s.p, q.view, { maskHref, placements: s.pl, hrefs: s.hrefs, selected: q.id, scale: 40, templateSvg, partHref, editHrefs: s.editHrefs, alloverHref: s.alloverHref, raster: true }))).resize({ width: 900, height: 900, fit: 'inside' }).flatten({ background: '#ffffff' }).png().toBuffer();
        doc.image(flat, L + bw + 12, y, { fit: [CW - bw - 12, bh], align: 'center', valign: 'center' }); } catch { /* no flat picture */ }
      y += bh + 14;
      doc.fillColor(INK).font('SG-B').fontSize(11).text('Where it goes', L, y); doc.fillColor(INK).font('SG').fontSize(10).text(safe(describe(q, s.p)), L, doc.y + 3, { width: CW }); y = doc.y + 12;
      const cols = (await coloursOf(q));
      if (cols.length) { y = room(y, 40 + cols.length * 16); doc.fillColor(INK).font('SG-B').fontSize(11).text(t.base === 'embroidery' ? 'Threads' : 'Inks and colours', L, y); table(b, [{ h: '#', w: .08, mono: true }, { h: 'Pantone C', w: .52, mono: true }, { h: 'Share of the artwork', w: .4, align: 'right', mono: true }], cols.map((x, k) => [String(k + 1), { t: x.pantone || x.name, swatch: x.hex }, `${Math.round(x.share * 100)} %`]), { y: doc.y + 6, fontSize: 9.5 }); y = doc.y + 12; }
      if (q.grade) { y = room(y, 40 + q.grade.length * 16); doc.fillColor(INK).font('SG-B').fontSize(11).text('Artwork size by garment size', L, y); table(b, [{ h: 'Garment sizes', w: .4 }, { h: 'Width', w: .3, mono: true }, { h: 'Height', w: .3, mono: true }], q.grade.map(g => [g.sizes.join(', '), fmtCm(g.w), fmtCm(g.h)]), { y: doc.y + 6, fontSize: 9.5 }); y = doc.y + 12; }
      const cws = cleanColourways(c.spec?.colourways);
      if (cws.length && cols.length) { y = room(y, 40 + cws.length * 22); doc.fillColor(INK).font('SG-B').fontSize(11).text(t.base === 'embroidery' ? 'Threads on each colourway' : 'Inks on each colourway', L, y);
        table(b, [{ h: 'Colourway', w: .3 }, { h: t.base === 'embroidery' ? 'Threads' : 'Inks', w: .7, mono: true }], cws.map(cw => [{ t: `${cw.name}${cw.pantone ? ` · ${cw.pantone}` : ''}`, swatch: cw.hex }, cols.map(x => { const to = q.inks?.[cw.hex]?.[x.hex] || x.hex; return to === x.hex ? (x.pantone || x.hex) : `${x.pantone || x.hex}, changed to ${pantoneOf(to)}`; }).join(' · ')]), { y: doc.y + 6, fontSize: 9 }); y = doc.y + 12; }
      const rows = [['How it is made', t.name], ['Factory note', n.factory_note || ''], ['Artwork guide', n.art_guide || ''], ['Rules', `finest line ${t.rules.minLineMm} mm, up to ${t.rules.maxColors || 'any'} colours, up to ${t.rules.maxW} × ${t.rules.maxH} in`], ...(dd && !factory ? [['Cost', `$${(dd.unitCents / 100).toFixed(2)} a piece + $${(dd.setupCents / 100).toFixed(2)} setup over ${dd.qty} pieces = $${(dd.perPieceCents / 100).toFixed(2)} a piece${dd.basis ? ` (${dd.basis})` : ''}; before the factory's quote`]] : [])].filter(r => r[1]);
      y = room(y, 120); table(b, [{ h: 'Item', w: .22, mono: true }, { h: '', w: .78 }], rows, { y, fontSize: 9.5, head: false }); y = doc.y + 10;
      const f = (ck.findings[q.id] || []).filter(x => x.level !== 'info');
      if (f.length) { y = room(y, 30 + f.length * 14); doc.fillColor('#a02a20').font('SG-B').fontSize(10).text('Check before it is made', L, y); doc.fillColor(INK).font('SG').fontSize(9.5); for (const x of f) doc.text(safe('• ' + x.text), L, doc.y + 3, { width: CW }); }
    }
    // the all-over print: the repeat, how it is made, and the piece covered in it
    const ao = s.p.allover;
    if (ao) {
      if (s.pl.length) doc.addPage(); const dd = decos.find(x => x.id === 'allover'), y0 = b.bodyTop, cols = await coloursOf({ art: ao.art });
      doc.fillColor(DIM).font('MONO').fontSize(8.5).text('ALL OVER', L, y0, { characterSpacing: 1 }); doc.fillColor(INK).font('SG-B').fontSize(20).text(safe(ao.name), L, doc.y + 4, { width: CW });
      doc.fillColor(DIM).font('SG').fontSize(10.5).text(safe(`${c.name} · ${ao.base}, a ${ao.type} repeat`), L, doc.y + 2, { width: CW });
      let y = doc.y + 12; const col = CW / 4;
      fact(b, 'Repeat width', fmtCm(ao.w), L, y, col); fact(b, 'Repeat height', fmtCm(ao.h), L + col, y, col); fact(b, 'Colours', String(cols.length || '—'), L + col * 2, y, col); (factory ? fact(b, 'Side', 'All over', L + col * 3, y, col) : fact(b, 'Cost per piece', dd?.unpriced ? 'No estimate yet' : dd ? `$${(dd.perPieceCents / 100).toFixed(2)}` : '—', L + col * 3, y, col)); y += 46;
      const bw = CW * .48, bh = 220, tile = s.alloverHref ? Buffer.from(s.alloverHref.split(',')[1], 'base64') : null;
      doc.rect(L, y, bw, bh).fill('#f3f2ee'); if (tile) { try { const t3 = await sharp({ create: { width: 900, height: 900, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).composite([{ input: await sharp(tile).resize(300, 300, { fit: 'fill' }).png().toBuffer(), tile: true, left: 0, top: 0 }]).png().toBuffer(); doc.image(t3, L + 10, y + 10, { fit: [bw - 20, bh - 20], align: 'center', valign: 'center' }); } catch { /* left blank */ } }
      doc.rect(L, y, bw, bh).lineWidth(.6).strokeColor(LINE).stroke();
      try { const flat = await sharp(Buffer.from(renderSvg(s.p, 'front', { maskHref, scale: 40, templateSvg, partHref, editHrefs: s.editHrefs, alloverHref: s.alloverHref, raster: true }))).resize({ width: 900, height: 900, fit: 'inside' }).flatten({ background: '#ffffff' }).png().toBuffer(); doc.image(flat, L + bw + 12, y, { fit: [CW - bw - 12, bh], align: 'center', valign: 'center' }); } catch { /* no flat picture */ }
      y += bh + 14;
      if (cols.length) { doc.fillColor(INK).font('SG-B').fontSize(11).text('Colours', L, y); table(b, [{ h: '#', w: .08, mono: true }, { h: 'Pantone C', w: .52, mono: true }, { h: 'Share', w: .4, align: 'right', mono: true }], cols.map((x, k) => [String(k + 1), { t: x.pantone || x.name, swatch: x.hex }, `${Math.round(x.share * 100)} %`]), { y: doc.y + 6, fontSize: 9.5 }); y = doc.y + 12; }
      table(b, [{ h: 'Item', w: .22, mono: true }, { h: '', w: .78 }], [['How it is made', ao.base], ['The repeat', `${ao.type}, ${fmtCm(ao.w)} across, ${fmtCm(ao.h)} down; the tile file repeats without a seam`], ['Before cutting', 'Print the panels before they are cut and sewn; line the repeat up at the centre front and keep its direction on every panel.'], ...(dd && !factory ? [['Cost', `$${(dd.perPieceCents / 100).toFixed(2)} a piece${dd.basis ? ` (${dd.basis})` : ''}; before the factory's quote`]] : [])], { y, fontSize: 9.5, head: false });
    }
    return b.finish();
  }
  const pantoneOf = hex => (globalThis.FBPantone ? globalThis.FBPantone.code(hex) : '') || hex;
  app.get('/v1/lab/concepts/:id/flats/decorations.pdf', { preHandler: pre }, async (req, reply) => {
    const c = await concept(req.params.id); if (!c) return bad(reply, 'Not found', 404);
    const pdf = await decorationPdf(c); if (!pdf) return bad(reply, 'Save the flats first', 404);
    return reply.header('content-type', 'application/pdf').header('content-disposition', `inline; filename="${c.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-decorations.pdf"`).header('cache-control', 'private, no-store').send(pdf);
  });
  // the files that go on a tech pack: the spec sheet and each flat, as pictures
  async function files(c) {
    const s = await sheet(c, { raster: true }); if (!s) return [];
    const flat = (v, o = {}) => png(renderSvg(s.p, v, { maskHref, placements: s.pl, hrefs: s.hrefs, scale: FLAT_SCALE, templateSvg, partHref, editHrefs: s.editHrefs, alloverHref: s.alloverHref, tags: s.tags, raster: true, ...s.washHrefs[v], ...o }), FLAT_PX);
    // a cup (src/lab-goods.js): each side as its own picture, with what the wrap puts on it, and the wrap laid flat, named as what it is
    const two = wrapStyle(s.p.style) && STYLES[s.p.style].goods.sides === 2;
    const pics = wrapStyle(s.p.style) ? [{ name: 'Technical flat · front', v: 'front', o: { side: 'front' } }, ...(two ? [{ name: 'Technical flat · back', v: 'front', o: { side: 'back' } }] : []), { name: 'Technical flat · wrap, laid flat', v: 'back', wrap: true }]
      : s.views.map(v => ({ name: `Technical flat · ${v}`, v }));
    // the sheet and the flats are drawn at once (each is its own picture; sharp draws them side by side)
    const [sheetPng, ...flats] = await Promise.all([png(s.svg, 2400), ...pics.map(q => flat(q.v, q.o))]);
    return [{ name: 'Spec sheet · flats, placements and measurements', image: sheetPng }, ...pics.map((q, i) => ({ name: q.name, image: flats[i], ...(q.wrap ? { wrap: true } : {}) }))];
  }
  const png = async (svg, width) => dataPng(await flatPng(svg, width).flatten({ background: '#ffffff' }).png().toBuffer());
  // everything the tech pack takes from the flats (src/lab-handoff.js lays it into the pack)
  async function handoff(c, { clearMaterials = false } = {}) {
    const items = await files(c);
    // what the concept is made of goes with it, flats or no flats. A piece whose materials were all taken off sends none, so the rows the
    // library put in the pack last time come out of it (clearMaterials: it had some then); a piece that never had any leaves the pack's own alone
    const picks = Array.isArray(c.spec?.materials) ? c.spec.materials : [], materials = picks.length ? packRows(picks, c.category) : clearMaterials ? { bom: [], labels: [] } : null, colourways = cleanColourways(c.spec?.colourways);
    // each label whose face was designed in the studio goes in as its own picture, so the factory sees the artwork
    const labelSketches = [];
    for (const pk of picks.filter(x => x.kind === 'tag')) {
      const face = (await pool.query("select coalesce(spec->>'face','') face from lab_materials where id=$1", [pk.id]).catch(() => ({ rows: [] }))).rows[0]?.face;
      const art = UUID.test(String(face || '')) ? (await pool.query('select png from lab_art where id=$1', [face])).rows[0]?.png : null; if (!art) continue;
      labelSketches.push({ id: `lab-label-${pk.id}`.slice(0, 60), view: 'detail', label: `Label · ${pk.name}`.slice(0, 120), image: `data:image/png;base64,${(await sharp(art).flatten({ background: '#ffffff' }).png().toBuffer()).toString('base64')}` });
    }
    // a bag drawn in panels goes as its drawings, even when an older garment-style flat was saved for it
    const bagDrawn = c.category === 'bags' && (await pool.query(`select 1 from lab_shoe_drawings where concept_id=$1 and status='ready' limit 1`, [c.id])).rowCount > 0;
    if (!items.length || bagDrawn) {
      // a shoe or a plush has no flats: its tech flats are drawn from its pattern (src/lab-footwear-views.js, src/lab-plush-views.js), each view a
      // sketch on the pack (a shoe's outside and inside are the pack's lateral and medial), the sheet as a file, the pattern's notes as construction
      const fromPattern = await patternHandoff(c, picks).catch(e => { log.warn?.({ err: e.message }, 'pattern tech flats for the pack failed'); return null; });
      const sketches = [...(fromPattern?.sketches || []), ...labelSketches];
      return materials || colourways.length || sketches.length ? { files: fromPattern?.files || [], lab: { materials, colourways, sketches, ...(fromPattern ? { construction: fromPattern.construction, sizes: fromPattern.sizes } : {}), priceCents: c.price_cents, costCents: c.cost_cents, qty: c.qty, planName: c.plan_name } } : null;
    }
    const r = (await pool.query('select params, placements from lab_flats where concept_id=$1', [c.id])).rows[0], p = r.params, pl = upgradePlacements(p, r.placements), list = await techniques(c.client_id);
    const S = STYLES[p.style], tpl = templateOf(p), edits = p.edits || [];
    const pom = pomTable(p).map(row => ({ code: row.code, name: row.name, how: washShrink(p) ? `From the flats; finished, after the wash (allow ${washShrink(p)}% shrinkage)` : 'From the flats', tolerance: String(row.tolerance), values: Object.fromEntries(row.values.map(v => [v.size, String(v.value)])) }));
    const goods = S.kind === 'goods'; // a product type has no fit and one size, and is not cut from cloth: the pack does not say it is
    // how it is built (src/lab-construction.js): as set on the Pattern page, else as the flats say (the picture's read, the sketch, the details added)
    const set = ['top', 'bottom'].includes(S.kind) ? (await pool.query(`select spec->'construction' k from lab_patterns where concept_id=$1 and kind='garment'`, [c.id]).catch(() => ({ rows: [] }))).rows[0]?.k : null;
    // what the samples in its fabric taught (src/lab-sample-learn.js), unless switched off on the Pattern page: the line the factory cuts by
    const learnOff = ['top', 'bottom'].includes(S.kind) ? (await pool.query(`select spec->'learn' k from lab_patterns where concept_id=$1 and kind='garment'`, [c.id]).catch(() => ({ rows: [] }))).rows[0]?.k === false : true;
    const learned = !learnOff ? allowanceFor(await learnedGroups(pool), conceptFabric(c), p.style) : null, allowLine = learned && learned.scope !== 'waiting' ? allowanceWords(learned) : '';
    const built = ['top', 'bottom'].includes(S.kind) ? constructionWords(constructionOf(set && typeof set === 'object' ? { ...p, options: { ...(p.options || {}), construction: set } } : p)) : [];
    const construction = [{ area: 'Drawing', detail: goods ? `${S.label}, drawn from its measurements; one size.` : `${FITS[p.fit] || p.fit} fit ${S.label.toLowerCase()}, drawn from the ${tpl ? `"${tpl.label}" flat sketch` : 'measurements'}; sample size M.` },
      ...(built.length ? [{ area: 'How it is built', detail: `${built.join('; ')}.` }] : []),
      ...(allowLine ? [{ area: 'Pattern allowance', detail: allowLine }] : []),
      ...pl.map(q => ({ area: `${sideOf(q, p)} · ${q.name}`, detail: `${techFor(list, q, p.style).name}, ${fmtCm(q.w)} × ${fmtCm(q.h)}: ${describe(q, p)}.${q.grade ? ` Artwork by size: ${gradeWords(q)}.` : ''}` })),
      ...pl.filter(q => q.inks).map(q => ({ area: `Inks by colourway · ${q.name}`, detail: Object.entries(q.inks).map(([cw, m]) => `on ${(cleanColourways(c.spec?.colourways).find(x => x.hex === cw)?.name) || cw}: ${Object.entries(m).filter(([a, b2]) => a !== b2).map(([a, b2]) => `${pantoneOf(a)} changed to ${pantoneOf(b2)}`).join(', ') || 'as drawn'}`).join('; ') })),
      ...(p.crop ? [{ area: 'Cropped body', detail: `Cropped ${fmtCm(p.crop)} shorter than the sketch's body, taken out above the hem band so the band and hem finish stay as drawn; the sleeves keep their length. Body length (sample M) ${fmtCm(p.m.length)}.` }] : []),
      ...(necklineWords(p) ? [{ area: 'Neckline', detail: necklineWords(p) }] : []),
      ...washWords(p).map(t => ({ area: /^Distressed/.test(t) ? 'Distressing' : /^Measurements in this pack/.test(t) ? 'Wash shrinkage' : 'Wash', detail: t })),
      ...(p.allover ? [{ area: `All over · ${p.allover.name}`, detail: `${p.allover.base}, a ${p.allover.type} repeat of ${fmtCm(p.allover.w)} × ${fmtCm(p.allover.h)}, printed on the panels before cutting.` }] : []),
      ...edits.map(e => ({ area: e.type === 'stitch' ? 'Stitching' : e.type === 'block' ? 'Colour block' : e.type === 'ai' ? 'Redrawn area' : e.type === 'part' ? (e.name || 'Add-on part') : (DETAILS[e.kind] || 'Detail'), detail: describeEdit(e, p) }))];
    const threads = new Map(); for (const e of edits) if (e.thread) threads.set(e.thread, [...(threads.get(e.thread) || []), e.type === 'stitch' ? 'stitch line' : (DETAILS[e.kind] || 'detail').toLowerCase()]);
    const decos = await decorationsOf(c, p, pl).catch(() => []), decoOf = q => decos.find(x => x.id === q.id);
    const bom = [...pl.map(q => { const dd = decoOf(q); return { component: `Decoration · ${q.name}`, material: techFor(list, q, p.style).name, spec: dd ? `${q.grade ? gradeWords(q) : `${fmtCm(q.w)} × ${fmtCm(q.h)}`}, ${dd.colours} colour${dd.colours === 1 ? '' : 's'}${dd.basis ? `; ${dd.basis}` : ''}`.slice(0, 200) : '', color: dd ? dd.pantones.join(', ').slice(0, 120) : '', placement: describe(q, p).slice(0, 160), qty: '1', unit: 'pc', ...(dd && !dd.unpriced ? { cost: (dd.perPieceCents / 100).toFixed(2) } : {}) }; }),
      ...decos.filter(d2 => d2.allover).map(d2 => ({ component: `All-over print · ${d2.name}`, material: d2.technique, spec: `${d2.placement}; ${d2.colours} colour${d2.colours === 1 ? '' : 's'}${d2.basis ? `; ${d2.basis}` : ''}`.slice(0, 200), color: d2.pantones.join(', ').slice(0, 120), placement: 'All panels', qty: '1', unit: 'pc', cost: (d2.perPieceCents / 100).toFixed(2) })),
      ...[...threads].map(([hex, where]) => ({ component: 'Contrast thread', material: 'Polyester sewing thread', color: hex, placement: [...new Set(where)].join(', ').slice(0, 160), qty: '1', unit: 'cone' })),
      ...edits.filter(e => e.type === 'block').map(e => ({ component: `Colour block · ${e.name || 'panel'}`, material: goods && surfaceOf(p.style) !== 'cloth' ? 'Same material' : 'Self fabric', color: e.color, placement: viewLabel(p.style, e.view).toLowerCase() }))];
    return {
      files: items,
      lab: { pom, sizes: S.oneSize ? ['One size'] : SIZES, construction, bom, materials, colourways, color: p.color ? { hex: p.color, name: 'Main colour' } : null,
        // the wrap is the pack's 'flat' view under its own name (the pack's front and back are the cup's two sides)
        sketches: [...items.filter(i => /^Technical flat · /.test(i.name)).map(i => (i.wrap ? { id: 'lab-flat-wrap', view: 'flat', label: i.name, image: i.image } : { view: i.name.endsWith('back') ? 'back' : 'front', label: i.name, image: i.image })), ...labelSketches],
        priceCents: c.price_cents, costCents: c.cost_cents, qty: c.qty, planName: c.plan_name, style: { sampleSize: S.oneSize ? 'One size' : 'M', fitBlock: goods ? S.label : `${FITS[p.fit] || p.fit} ${S.label.toLowerCase()}${tpl ? ` (${tpl.label})` : ''}` } }
    };
  }
  // the shoe's drawn views on one sheet: each view's own SVG nested in a cell, named under it
  const drawnSheet = (title, cells) => { const W = 2400, cw = 1150, ch = 640, cols = 2, rows = Math.ceil(cells.length / cols), H = 140 + rows * (ch + 70);
    const nest = (svg, x, y) => svg.replace('<svg ', `<svg x="${x}" y="${y}" width="${cw}" height="${ch}" preserveAspectRatio="xMidYMid meet" `);
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}"><rect width="${W}" height="${H}" fill="#fff"/><text x="40" y="80" font-family="Helvetica, Arial, sans-serif" font-size="44" font-weight="700" fill="#141416">${String(title).replace(/[<&>]/g, '')} · technical flats</text>${cells.map((c, i) => { const x = 40 + (i % cols) * (cw + 60), y = 120 + Math.floor(i / cols) * (ch + 70); return `${nest(c.svg, x, y)}<text x="${x}" y="${y + ch + 40}" font-family="Helvetica, Arial, sans-serif" font-size="26" letter-spacing="3" fill="#727278">${c.label.toUpperCase()}</text>`; }).join('')}</svg>`; };
  async function patternHandoff(c, picks) {
    // a bag drawn in panels in the Studio (src/lab-shoe-draw.js): its views are its technical flats, all of them on one sheet
    if (c.category === 'bags') {
      const rows = (await pool.query(`select view, drawing from lab_shoe_drawings where concept_id=$1 and status='ready' and drawing is not null`, [c.id])).rows, by = new Map(rows.map(r => [r.view, r.drawing]));
      for (const [k, dw] of by) by.set(k, await withArt(dw, artPng));
      const views = BAG_VIEWS.filter(v => by.has(v.id)); if (!views.length) return null;
      const sketches = []; for (const v of views) sketches.push({ id: `lab-bag-${v.id}`, view: v.id === 'back' ? 'back' : v.id === 'front' ? 'front' : 'detail', label: `Technical flat · ${v.label}`, image: await png(shoeSvg(by.get(v.id)), 1600) });
      const b = c.spec?.bag || {}, t = BAG_TYPES[b.type];
      return { sketches, files: [{ name: 'Tech flats · every view', image: await png(drawnSheet(c.name, views.map(v => ({ label: v.label, svg: shoeSvg(by.get(v.id)) }))), 2400) }],
        construction: t ? [{ area: 'Bag', detail: `${t.label}, about ${b.w || t.w} × ${b.h || t.h} × ${b.d || t.d} in (${b.litres || t.l} L); ${t.carry}; ${t.closure}.` }] : [], sizes: ['One size'] };
    }
    if (c.category !== 'footwear' && c.category !== 'plush') return null;
    const row = (await pool.query('select spec from lab_patterns where concept_id=$1', [c.id])).rows[0]; if (!row) return null;
    const foot = c.category === 'footwear', pat = foot ? footwearPattern(row.spec) : plushPattern(row.spec), m = partLooks(picks), looks = { colours: { ...(pat.spec.colours || {}), ...m.colours }, tex: m.tex };
    // our logos and library graphics, drawn on the views as they are placed (src/lab-logos.js)
    const hrefs = {}; for (const l of pat.spec.logos || []) { if (l.mark) { hrefs[`mark:${l.mark}`] = `data:image/svg+xml;base64,${Buffer.from(logoSvg(l.mark === 'cue' ? 'mark' : l.mark)).toString('base64')}`; hrefs[`mark:${l.mark}:light`] = `data:image/svg+xml;base64,${Buffer.from(logoSvg(l.mark === 'cue' ? 'mark' : l.mark, { fill: '#ffffff' })).toString('base64')}`; } if (l.art && !hrefs[`art:${l.art}`]) { const png = (await pool.query('select png from lab_art where id=$1', [l.art]).catch(() => ({ rows: [] }))).rows[0]?.png; if (png) hrefs[`art:${l.art}`] = `data:image/png;base64,${Buffer.from(png).toString('base64')}`; } }
    const views = foot ? footwearViews(pat, { ...looks, hrefs }) : plushViews(pat, { ...looks, hrefs }), keys = foot ? [['lateral', 'lateral', 'Outside'], ['medial', 'medial', 'Inside'], ['top', 'top', 'Top'], ['bottom', 'outsole', 'Bottom']] : [['front', 'front', 'Front'], ['back', 'back', 'Back'], ['side', 'side', 'Side']];
    const one = async v => { const b = v.box, pad = .8, w = b.x1 - b.x0 + 2 * pad, h = b.y1 - b.y0 + 2 * pad; return png(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${b.x0 - pad} ${b.y0 - pad} ${w} ${h}" width="${Math.round(w * 100)}" height="${Math.round(h * 100)}"><rect x="${b.x0 - pad}" y="${b.y0 - pad}" width="${w}" height="${h}" fill="#fff"/>${v.svg}</svg>`, 1600); };
    // a shoe drawn in the Studio (src/lab-shoe-draw.js) goes to the pack as the designer drew it: those views are its technical flats
    const drawn = foot ? (await pool.query(`select view, drawing from lab_shoe_drawings where concept_id=$1 and status='ready' and drawing is not null`, [c.id])).rows : [];
    const byView = new Map(drawn.map(r => [r.view, r.drawing])), useDrawn = byView.has('lateral'); for (const [k, dw] of byView) byView.set(k, await withArt(dw, artPng)); // the graphics placed on the drawings, in them
    const sketches = []; for (const [k, view, label] of keys) { const dw = useDrawn ? byView.get(k === 'bottom' ? 'bottom' : k) : null; if (useDrawn && !dw) continue; sketches.push({ id: `lab-pattern-${k}`, view, label: `Technical flat · ${label}`, image: dw ? await png(shoeSvg(dw), 1600) : await one(views[k]) }); }
    if (useDrawn && byView.has('back')) sketches.push({ id: 'lab-pattern-back', view: 'back', label: 'Technical flat · Heel', image: await png(shoeSvg(byView.get('back')), 1600) });
    const sheet = useDrawn ? drawnSheet(c.name, SHOE_VIEWS.filter(v => byView.has(v.id)).map(v => ({ label: v.label, svg: shoeSvg(byView.get(v.id)) }))) : foot ? flatsSheet(pat, { title: c.name, ...looks, hrefs }) : plushSheet(pat, { title: c.name, viewsMarkup, ...looks, hrefs });
    return { sketches, files: [{ name: 'Tech flats · every view', image: await png(sheet, 2400) }], construction: [{ area: 'Pattern', detail: `${pat.label}, ${pat.size}: drafted in the Design Lab.` }, ...(pat.spec.logos || []).map(l => ({ area: `Logo · ${l.name}`, detail: logoWords(pat, l) })), ...pat.notes.map(n => ({ area: foot ? 'Footwear' : 'Plush', detail: String(n).slice(0, 400) }))].slice(0, 40),
      sizes: foot ? sizeRun(pat.spec).map(r => String(r.size)).slice(0, 14) : ['One size'] };
  }
  // Lay the design into the pack's draft: the flats (or a shoe's, a bag's, a plush's tech flats), the materials and colourways, and the
  // engineering where the piece has any. `auto` is the pack keeping up by itself after a save (src/lab-pack-sync.js): a measurement changed in
  // the pack since the last time stays unless the flats changed it too. Sent by hand, the flats' measurements are the pack's again.
  // What went is recorded on the concept (pack_sync), so the next time can tell what changed where.
  const sendToPack = async (c, productId = c.product_id, { auto = false } = {}) => {
    const was = c.pack_sync || {}, eng = d.engineering ? await d.engineering(c.id).catch(e => { log.warn?.({ err: e.message }, 'engineering for the pack failed'); return null; }) : null;
    const h0 = await handoff(c, { clearMaterials: Boolean(was.hadMaterials) }), h = h0 || (eng ? { files: [], lab: {} } : null); if (!h) return null;
    if (eng) h.lab.engineering = eng;
    if (auto && was.pom) h.lab.pomBase = was.pom;
    const sent = await applyHandoff(productId, h, { by: auto ? was.by || null : null }); if (!sent) return null;
    const mats = h.lab.materials;
    await pool.query(`update lab_concepts set pack_sync = coalesce(pack_sync, '{}'::jsonb) || $2::jsonb where id = $1`, [c.id, JSON.stringify({ pom: pomBaseOf(h.lab.pom) || was.pom || null, hadMaterials: Boolean(mats && (mats.bom.length || mats.labels.length)), at: new Date().toISOString(), error: null, tries: 0 })]).catch(e => log.warn?.({ err: e.message }, 'what went to the pack was not recorded'));
    return sent;
  };
  // ---- the pack keeps up with the design by itself ----
  // everything the pack takes from the design, as one string: the concept's own words and numbers, and when each of its drawings was last saved
  const packSignature = async c => {
    const one = async (q, a = [c.id]) => (await pool.query(q, a).catch(() => ({ rows: [] }))).rows[0] || null, picks = (Array.isArray(c.spec?.materials) ? c.spec.materials : []).map(m => m.id).filter(x => UUID.test(String(x)));
    return packSig([c.name, c.category, c.spec, c.price_cents, c.cost_cents, c.qty, c.plan_name,
      await one('select updated_at from lab_flats where concept_id=$1'), await one('select updated_at from lab_patterns where concept_id=$1'), await one('select updated_at from lab_assemblies where concept_id=$1'),
      await one(`select count(*)::int n, max(updated_at) at from lab_shoe_drawings where concept_id=$1 and status='ready'`),
      await one(`select md5(coalesce(string_agg(row_to_json(q)::text, '' order by q.id), '')) h from lab_decor_quotes q where concept_id=$1`),
      picks.length ? await one(`select md5(coalesce(string_agg(m.id::text || coalesce(m.spec::text, ''), '' order by m.id), '')) h from lab_materials m where m.id = any($1::uuid[])`, [picks]) : null]);
  };
  const packSync = applyHandoff ? createPackSync({ pool, log, load: concept, signature: packSignature, send: c => sendToPack(c, c.product_id, { auto: true }),
    // the assistant is drafting the pack: it merges its draft into the same row, so the design waits its turn
    busy: async c => (await pool.query(`select 1 from tech_packs where product_id=$1 and ai_status='pending'`, [c.product_id]).catch(() => ({ rowCount: 0 }))).rowCount > 0,
    idleMs: Number(env.PACK_SYNC_IDLE_MS) || 20000, maxWaitMs: Number(env.PACK_SYNC_MAX_MS) || 120000, sweepMs: env.PACK_SYNC_SWEEP_MS === '0' ? 0 : Number(env.PACK_SYNC_SWEEP_MS) || 60000 }) : null;
  const packStale = (id, by = null) => (packSync && UUID.test(String(id || '')) ? packSync.stale(id, by).catch(e => { log.warn?.({ err: e.message }, 'the tech pack was not marked as behind'); return false; }) : Promise.resolve(false));
  // Every saved change to a piece goes through a request under /v1/lab/concepts/:id/, so one hook marks its pack as behind: a new kind of
  // design save is covered the day it is written. A request that changed nothing the pack takes (a comment, a share link) costs one comparison
  // when the pause comes (packSignature). Sending, and the pack's own routes, are not design changes; nor is the Studio's layers document, which
  // saves every few seconds while someone paints and reaches the pack only as the picture, when it is used (pictureToPack).
  if (packSync) app.addHook('onResponse', async (req, reply) => {
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS' || reply.statusCode >= 300) return;
    const m = /^\/v1\/lab\/concepts\/([0-9a-f-]{36})\/(?!flats\/tech-pack|assembly\/tech-pack|tech-pack|pack-sync|comments|share|studio(?:$|\?|\/versions|\/restore|\/apply))/i.exec(req.url || ''); if (!m) return;
    await packStale(m[1], actorOf(req));
  });
  // where the pack stands against the design, for the page: behind (a save has not reached it yet), working, and once it is published, what
  // has changed since the version the factory has
  const packState = async c => {
    const st = await packSync.status(c.id), tp = c.product_id ? (await pool.query('select version, published_at from tech_packs where product_id=$1 order by created_at desc limit 1', [c.product_id])).rows[0] : null;
    const changes = tp?.published_at && d.packChanges && !st.behind ? await d.packChanges(c.product_id).catch(() => null) : null;
    return { ...st, productId: c.product_id || null, published: Boolean(tp?.published_at), version: tp?.published_at ? tp.version : null, changes: (changes || []).slice(0, 12).map(x => `${x.section}: ${x.label}`), changed: changes ? changes.length : null };
  };
  app.get('/v1/lab/concepts/:id/pack-sync', { preHandler: pre }, async (req, reply) => {
    const c = await concept(req.params.id); if (!c) return bad(reply, 'Not found', 404); // a room reaches only its own concepts (src/lab-access.js)
    if (!packSync) return { hasPack: Boolean(c.product_id), behind: false, working: false, at: null, error: null, productId: c.product_id || null, published: false, version: null, changes: [], changed: null };
    return packState(c);
  });
  // bring it up to date now: the designer is about to open the pack, or send it
  app.post('/v1/lab/concepts/:id/pack-sync', { preHandler: pre }, async (req, reply) => {
    const c = await concept(req.params.id); if (!c) return bad(reply, 'Not found', 404); // a room reaches only its own concepts (src/lab-access.js)
    if (!c.product_id) return bad(reply, 'This concept has no tech pack yet. Approve it and send it to a tech pack first.', 409);
    if (!packSync) return bad(reply, 'Tech packs are not kept up to date on this service', 501);
    const r = await packSync.now(c.id); if (r?.error) return bad(reply, `The tech pack could not be brought up to date: ${r.error}`, 502);
    return packState(await concept(c.id));
  });
  app.post('/v1/lab/concepts/:id/flats/tech-pack', { preHandler: pre }, async (req, reply) => {
    const c = await concept(req.params.id); if (!c) return bad(reply, 'Not found', 404);
    if (!c.product_id) return bad(reply, 'This concept has no tech pack yet. Approve it and send it to a tech pack first.', 409);
    if (!applyHandoff) return bad(reply, 'Flats cannot be sent to tech packs on this service', 501);
    const sent = await sendToPack(c); if (!sent) return bad(reply, c.category === 'footwear' || c.category === 'plush' ? 'Save the pattern first' : 'Save the flats first', 409);
    // a tech pack already published keeps that version as it was: the flats go out as the next version, which the factory sees with what changed
    const tp = (await pool.query('select version, published_at from tech_packs where product_id=$1 order by created_at desc limit 1', [c.product_id])).rows[0];
    const changes = tp?.published_at && d.packChanges ? await d.packChanges(c.product_id) : null;
    if (tp?.published_at) tp.same = Boolean(changes && !changes.length); // nothing a factory reads changed: no new version
    let version = null, publishError = null;
    if (tp?.published_at && !tp.same) {
      const note = `Flats updated in the Design Lab (${c.name})`;
      const res = await app.inject({ method: 'POST', url: `/v1/admin/products/${c.product_id}/tech-pack/publish`, headers: { authorization: req.headers.authorization || '' }, payload: { note, override: `${note}; v${tp.version} stays as it was`, notify: { email: false, thread: true } } });
      const body = (() => { try { return JSON.parse(res.body); } catch { return {}; } })();
      if (res.statusCode < 300) version = body.techPack?.version || null; else publishError = body.error || `The next version could not be published (${res.statusCode})`;
    }
    return { ok: true, ...sent, productId: c.product_id, version, previousVersion: tp?.published_at ? tp.version : null, unchanged: Boolean(tp?.published_at && tp.same), changes: (changes || []).slice(0, 12).map(x => `${x.section}: ${x.label}`), publishError };
  });
  // ---- suggestions for one placement: its artwork size per group of garment sizes, and its inks on each colourway ----
  // the garment width the artwork follows: the chest on tops, the hip (or waist) on bottoms, the width of a tote; caps and beanies are one size
  const gradeKey = p => (p.m.chest ? 'chest' : p.m.hip ? 'hip' : p.m.waist ? 'waist' : p.m.width ? 'width' : null);
  app.post('/v1/lab/concepts/:id/flats/suggest', { preHandler: pre }, async (req, reply) => {
    const t = await take(req, reply); if (!t) return;
    const q = t.placements.find(x => x.id === String(req.body?.placementId || '')) || t.placements[0]; if (!q) return bad(reply, 'Place a graphic first');
    const S = STYLES[t.params.style], key = gradeKey(t.params), measures = key && !S.oneSize ? Object.fromEntries(SIZES.map(z => [z, measurementsFor(t.params, z)[key]])) : null;
    const grade = measures ? { follows: key, measures, two: gradeArt({ w: q.w, h: q.h, measures, breaks: 2 }), three: gradeArt({ w: q.w, h: q.h, measures, breaks: 3 }) } : null;
    const cols = (await coloursOf(q)).map(x => x.hex), cws = cleanColourways(t.c.spec?.colourways);
    const inks = cws.map(cw => ({ colourway: cw, inks: suggestInks(cols, cw.hex).map(x => ({ ...x, fromPantone: pantoneOf(x.from), toPantone: pantoneOf(x.to) })) }));
    return { placementId: q.id, grade, inks, oneSize: Boolean(S.oneSize) };
  });

  // ---- the studio's placed layers: the concept's graphics, and placements on its flats at the size they were measured ----
  const LAYER = /^l[a-z0-9]{1,12}$/;
  app.post('/v1/lab/concepts/:id/studio/graphics', { preHandler: pre, bodyLimit: 40_000_000 }, async (req, reply) => {
    const c = await concept(req.params.id); if (!c) return bad(reply, 'Not found', 404);
    if (c.status === 'tech_pack' && !c.product_id) return bad(reply, 'This concept is already a tech pack', 409);
    const list = await techniques(c.client_id), given = Array.isArray(req.body?.layers) ? req.body.layers.slice(0, 8) : [], graphics = [], arts = {};
    for (const l of given) {
      if (!LAYER.test(String(l.layer || '')) || !PLACEMENTS[l.placement]) continue;
      const w = Number(l.widthIn), h = Number(l.heightIn); if (!(w > 0 && w < 40 && h > 0 && h < 40)) return bad(reply, `${clip(l.name, 40) || 'A layer'}: measure it first`);
      let art = UUID.test(String(l.art || '')) && (await pool.query('select 1 from lab_art where id=$1', [l.art])).rowCount ? l.art : null;
      const m = /^data:image\/(png|jpeg|webp);base64,(.+)$/.exec(String(l.image || ''));
      if (m) { const png = await sharp(Buffer.from(m[2], 'base64')).png().toBuffer(), thumb = await sharp(png).resize({ width: 256, height: 256, fit: 'inside' }).png().toBuffer();
        art = (await pool.query(`insert into lab_art(concept_id,name,png,thumb,source,in_library,created_by) values($1,$2,$3,$4,'studio',false,$5) returning id`, [c.id, clip(l.name, 80) || 'Studio layer', png, thumb, actorOf(req)])).rows[0].id; }
      if (!art) return bad(reply, `${clip(l.name, 40) || 'A layer'}: send its picture`);
      const tech = UUID.test(String(l.techniqueId || '')) ? list.find(x => x.id === l.techniqueId) : null;
      arts[l.layer] = art;
      const hx = v => (/^#[0-9a-f]{6}$/i.test(String(v || '')) ? String(v).toLowerCase() : undefined), brand = ['mark', 'word', 'lockup'].includes(l.brand?.mark) ? { mark: l.brand.mark, colour: hx(l.brand.colour), dot: hx(l.brand.dot) } : null;
      graphics.push({ ...(brand ? { brand } : {}), ...(/^[a-z0-9-]{1,40}$/i.test(String(l.fromFlat || '')) ? { fromFlat: String(l.fromFlat) } : {}), name: clip(l.name, 80) || 'Studio graphic', kind: 'icon', idea: 'Placed and measured in the studio', placement: PLACEMENTS[l.placement].label.toLowerCase(), technique: tech?.base || 'screen print', art, ...(tech ? { finish: { id: tech.id, name: tech.name } } : {}), studioLayer: l.layer, widthIn: Math.round(w * 100) / 100, heightIn: Math.round(h * 100) / 100 });
    }
    const spec = { ...(c.spec || {}), graphics: [...(c.spec?.graphics || []).filter(g => !g.studioLayer), ...graphics.map(({ fromFlat, brand, ...g }) => g)].slice(0, 8) };
    await pool.query('update lab_concepts set spec=$2, updated_at=now() where id=$1', [c.id, spec]);
    // the flats already saved take the studio's graphics too: kept where they were moved to, resized, new ones at their spot, removed ones gone
    const r = (await pool.query('select params, placements from lab_flats where concept_id=$1', [c.id])).rows[0]; let flats = null;
    if (r) {
      // a layer put on the picture from the flats (fromFlat) takes that placement over: same spot, from then on one record drawn on both
      const params = r.params, old = upgradePlacements(r.params, r.placements), claimed = new Set(graphics.map(g => g.fromFlat).filter(Boolean)), keep = old.filter(q => q.source !== 'studio' && !claimed.has(q.id)), studio = [];
      for (const g of graphics) {
        const prev = old.find(q => q.source === 'studio' && q.layer === g.studioLayer) || (g.fromFlat ? old.find(q => q.id === g.fromFlat && q.source !== 'studio') : null), t = techFor(list, { techniqueId: g.finish?.id, technique: g.technique }, params.style);
        const base = prev ? { view: prev.view, x: prev.x, y: prev.y - prev.h / 2 + g.heightIn / 2, w: g.widthIn, h: g.heightIn } : sized(defaultPlacement('graphic', params, { aspect: g.widthIn / g.heightIn, label: g.placement }), g, params);
        // a brand mark stays one (its colours too), so the flats keep offering its colour; anything else is the studio's picture
        studio.push({ ...(prev || {}), mark: g.brand?.mark, colour: g.brand?.colour, dot: g.brand?.dot, added: undefined, id: 's-' + g.studioLayer, name: g.name, source: 'studio', layer: g.studioLayer, art: g.art, technique: t.base, techniqueId: t.id, ...base });
      }
      const { params: p2, placements } = cleanFlat({ ...params, placements: [...keep, ...studio] }), ck = await check(p2, placements, c.client_id);
      await pool.query('update lab_flats set placements=$2, check_result=$3, checked_at=now(), updated_at=now() where concept_id=$1', [c.id, JSON.stringify(placements), ck]);
      const fresh = await concept(c.id); let cost = null; try { cost = await keepDecorations(fresh, await decorationsOf(fresh, p2, placements)); } catch { /* the costing waits for the next save */ }
      flats = { placements: placements.filter(q => q.source === 'studio').length, check: ck.summary, landedCents: cost?.landedCents ?? null };
    }
    return { graphics: graphics.length, arts, flats };
  });

  // ---- what factories really charged ----
  const quoteRow = r => ({ id: r.id, techniqueId: r.technique_id, techniqueName: r.technique_name || null, base: r.base, supplier: r.supplier, widthIn: Number(r.width_in), heightIn: Number(r.height_in), colours: r.colours, qty: r.qty, unitCents: r.unit_cents, setupCents: r.setup_cents, actualCents: r.actual_cents, estimateCents: r.estimate_cents, conceptId: r.concept_id, conceptName: r.concept_name || null, placement: r.placement, note: r.note, createdAt: r.created_at });
  app.get('/v1/lab/decor/quotes', { preHandler: pre }, async req => {
    const tid = UUID.test(String(req.query?.techniqueId || '')) ? req.query.techniqueId : null;
    const rows = (await pool.query(`select q.*, t.name technique_name, c.name concept_name from lab_decor_quotes q left join lab_techniques t on t.id=q.technique_id left join lab_concepts c on c.id=q.concept_id where ($1::uuid is null or q.client_id=$1) ${tid ? 'and q.technique_id=$2' : ''} order by q.created_at desc limit 200`, tid ? [own(req), tid] : [own(req)])).rows;
    return { quotes: rows.map(quoteRow), calibration: await calibrations() };
  });
  app.post('/v1/lab/decor/quotes', { preHandler: pre }, async (req, reply) => {
    const b = req.body || {}, list = await techniques(own(req)), t = UUID.test(String(b.techniqueId || '')) ? list.find(x => x.id === b.techniqueId) : null;
    const base = t?.base || (Object.keys(DECOR_BASES()).includes(b.base) ? b.base : null); if (!base) return bad(reply, 'Say how it is made: a technique from the library');
    const w = Number(b.widthIn), h = Number(b.heightIn), colours = Math.round(Number(b.colours) || 1), qty = Math.round(Number(b.qty) || 0), unit = Math.round(Number(b.unitCents)), setup = Math.round(Number(b.setupCents) || 0);
    if (!(w > 0 && w <= 2000 && h > 0 && h <= 60)) return bad(reply, 'Give the size the factory quoted for, in inches');
    if (!(qty >= 1 && qty <= 1e6)) return bad(reply, 'Give the quantity the factory quoted for');
    if (!(unit >= 0 && unit <= 1e6) || !(setup >= 0 && setup <= 1e7) || !(colours >= 1 && colours <= 20)) return bad(reply, 'Give the price a piece and the setup, in dollars');
    // the estimate for exactly what was quoted, before any calibration, so the factor measures the starting figures themselves
    const est = decorationCost({ base, rules: t?.rules || {}, widthIn: w, heightIn: h, colours, coverage: Number(b.coverage) > 0 ? Number(b.coverage) : .6, qty });
    const actual = Math.round(unit + setup / qty), cid = UUID.test(String(b.conceptId || '')) ? b.conceptId : null;
    const r = (await pool.query(`insert into lab_decor_quotes(technique_id, base, supplier, width_in, height_in, colours, qty, unit_cents, setup_cents, actual_cents, estimate_cents, concept_id, placement, note, created_by, client_id)
      values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) returning *`, [t?.id || null, base, clip(b.supplier, 80), w, h, colours, qty, unit, setup, actual, Math.max(1, est.perPieceCents), cid, clip(b.placement, 80), clip(b.note, 300), actorOf(req), own(req)])).rows[0];
    return reply.code(201).send({ quote: quoteRow(r), estimate: est, calibration: await calibrations() });
  });
  app.delete('/v1/lab/decor/quotes/:id', { preHandler: pre }, async (req, reply) => {
    if (!UUID.test(String(req.params.id))) return bad(reply, 'Not found', 404);
    const n = (await pool.query('delete from lab_decor_quotes where id=$1', [req.params.id])).rowCount; if (!n) return bad(reply, 'Not found', 404);
    return { ok: true, calibration: await calibrations() };
  });

  // the production files the flats give a factory (src/factory-package.js puts them in the package): the spec sheet as a vector, the decoration
  // sheet, and for each placement its job folder at the size it is placed: the separations and films for a print, the stitch files (.dst, .exp),
  // thread list and sew-out for embroidery, the job sheet, and the artwork traced to vector. A placement whose job file fails is listed, not dropped silently.
  async function productionFiles(c) {
    const s = await sheet(c); if (!s) return { files: [], notes: [] };
    const out = [{ name: 'flats/spec-sheet.png', data: await cadPng(s.svg, { width: 3600 }) }, { name: 'flats/spec-sheet.svg', data: Buffer.from(s.svg) }], notes = [], list = await techniques(c.client_id);
    const extra = new Map((await pool.query('select id, factory_note, art_guide from lab_techniques')).rows.map(r => [r.id, r]));
    const pdf = await decorationPdf(c, { factory: true }); if (pdf) out.push({ name: 'decorations/decoration-sheet.pdf', data: pdf });
    const slug = v => String(v || 'graphic').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'graphic';
    for (const [i, q] of s.pl.entries()) {
      const png = await pngOf(q), dir = `decorations/${String(i + 1).padStart(2, '0')}-${slug(q.name)}`; if (!png) { notes.push(`${q.name}: no artwork file to make it from`); continue; }
      const t0 = techFor(list, q, s.p.style), x = extra.get(t0.id) || {}, t = { ...t0, kind: t0.kind || (/embroid/i.test(t0.base || '') ? 'embroidery' : 'print'), factoryNote: x.factory_note || '', artGuide: x.art_guide || '' };
      try {
        const r = await jobFile(png, { name: q.name, technique: t, widthIn: Number(q.w) || 4, garmentColour: /^#[0-9a-f]{6}$/i.test(String(s.p.color || '')) ? s.p.color : '' });
        for (const f of r.files) out.push({ name: `${dir}/${f.name}`, data: f.data });
        const v = await traceVector(png, { widthIn: Number(q.w) || 4, name: q.name }).catch(() => null); if (v?.svg) out.push({ name: `${dir}/artwork-vector.svg`, data: Buffer.from(v.svg) });
      } catch (e) { notes.push(`${q.name}: the job file could not be made (${String(e.message).slice(0, 120)})`); }
    }
    // a graphic of the concept not placed on the flats yet still gets its job files, at a working width, so the factory can sample it
    const placed = new Set(s.pl.map(q => q.art).filter(Boolean)), spec = ensureBranding(c.spec || {}, c.category);
    for (const [i, g] of (spec.graphics || []).entries()) {
      if (g.art && placed.has(g.art)) continue;
      const png = g.art ? (await pool.query('select png from lab_art where id=$1', [g.art])).rows[0]?.png : g.svg ? await sharp(Buffer.from(g.svg), { density: 300 }).resize({ width: 3000, withoutEnlargement: true }).png().toBuffer().catch(() => null) : null;
      if (!png) continue;
      const t0 = techFor(list, { technique: g.technique }, s.p.style), x = extra.get(t0.id) || {}, t = { ...t0, kind: t0.kind || (/embroid/i.test(t0.base || '') ? 'embroidery' : 'print'), factoryNote: x.factory_note || '', artGuide: x.art_guide || '' }, dir = `decorations/not-placed-${String(i + 1).padStart(2, '0')}-${slug(g.name)}`;
      try { const r = await jobFile(png, { name: g.name, technique: t, widthIn: 10, garmentColour: /^#[0-9a-f]{6}$/i.test(String(s.p.color || '')) ? s.p.color : '' }); for (const f of r.files) out.push({ name: `${dir}/${f.name}`, data: f.data }); notes.push(`${g.name}: not placed on the flats yet, so its files are made at 10 in wide; the size on the garment comes with the next version`); }
      catch (e) { notes.push(`${g.name}: the job file could not be made (${String(e.message).slice(0, 120)})`); }
    }
    return { files: out, notes };
  }

  // the saved flat's front as the concept's card picture: drawn a moment after a save (saves come quickly while drawing), off the request
  const thumbTimers = new Map();
  // the saved flat, or the flat the piece starts as when none is saved; a piece with no flat keeps an empty thumbnail, so it is not tried again
  async function flatThumb(c) {
    const r = (await pool.query('select params, placements from lab_flats where concept_id=$1', [c.id])).rows[0], init = r ? null : await initial(c, null).catch(() => null); // no picture read (that is an AI call): the flat as it starts shows only when there is no picture
    const p = r ? { ...r.params } : init ? { ...init } : null, pl = r ? upgradePlacements(r.params, r.placements) : init?.placements || [];
    if (!p || !STYLES[p.style]) { await pool.query('update lab_concepts set flat_thumb=$2 where id=$1', [c.id, Buffer.alloc(0)]); return null; }
    p.size = p.size || 'M'; const hrefs = {}; for (const q of pl) { const b = await pngOf(q).catch(() => null); if (b) hrefs[q.id] = `data:image/png;base64,${(await sharp(b).resize({ width: 600, height: 600, fit: 'inside', withoutEnlargement: true }).png().toBuffer()).toString('base64')}`; }
    await prepMasks(p);
    const svg = renderSvg(p, 'front', { maskHref, placements: pl, hrefs, scale: 45, templateSvg, partHref, editHrefs: await editHrefsOf(p), alloverHref: await alloverHrefOf(p), tags: tagMarks(p, await labelsOf(c)), showDims: false, plain: true, raster: true, ...(wrapStyle(p.style) ? { side: 'front' } : {}) }); // a cup's card is its front, as every card is
    const thumb = await sharp(Buffer.from(svg), { density: 96 }).resize({ width: 720, height: 720, fit: 'contain', background: '#ffffff' }).flatten({ background: '#ffffff' }).jpeg({ quality: 76 }).toBuffer();
    await pool.query('update lab_concepts set flat_thumb=$2 where id=$1', [c.id, thumb]); return thumb;
  }
  function thumbSoon(c, ms = 1500) { clearTimeout(thumbTimers.get(c.id)); thumbTimers.set(c.id, setTimeout(() => { thumbTimers.delete(c.id); flatThumb(c).catch(e => log.warn?.({ err: e.message }, 'flat thumbnail not made')); }, ms).unref?.() ?? null); }
  // the check of a concept's flats as they would start (for approving a concept whose flats were never saved)
  const startCheck = async id => { const c = await concept(id); const init = c && await initial(c); return init ? check(init, init.placements) : null; };
  // the saved flats as pictures (front and back, with their colours, blocks and graphics, no measurements): what the turns are drawn from;
  // with them, `graphics`: every placed graphic's art and its place in words, which every turn has to show
  async function flatPictures(c) {
    const s = await sheet(c); if (!s) return null; const out = {};
    // a cup's two pictures are its two sides, each with what the wrap puts on it (its second view is the wrap laid flat, not a side to turn)
    const cupS = wrapStyle(s.p.style), has = v => (cupS ? v === 'front' || STYLES[s.p.style].goods.sides === 2 : s.views.includes(v));
    for (const v of ['front', 'back']) { if (!has(v)) continue; out[v] = await sharp(Buffer.from(renderSvg(s.p, cupS ? 'front' : v, { maskHref, placements: s.pl, hrefs: s.hrefs, scale: FLAT_SCALE, templateSvg, partHref, editHrefs: s.editHrefs, alloverHref: s.alloverHref, tags: s.tags, showDims: false, plain: true, raster: true, ...(cupS ? { side: v } : {}) })), { density: 150 }).resize({ width: 1024, height: 1024, fit: 'contain', background: '#ffffff' }).flatten({ background: '#ffffff' }).png().toBuffer(); }
    if (!out.front) return null;
    // each placed graphic, its art on the garment colour (so white art still shows) and where it goes, so no turn leaves one out
    const list = await techniques(c.client_id), ground = /^#[0-9a-f]{6}$/i.test(String(s.p.color || '')) ? s.p.color : '#c8c8c8';
    out.graphics = [];
    for (const q of s.pl.slice(0, 8)) {
      const b = await pngOf(q).catch(() => null); if (!b) continue;
      const art = await sharp(b).ensureAlpha().resize({ width: 640, height: 640, fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).extend({ top: 64, bottom: 64, left: 64, right: 64, background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer().then(x => sharp(x).flatten({ background: ground }).png().toBuffer()).catch(() => null); if (!art) continue; // sharp flattens before it resizes, so the ground goes on after
      const where = sideOf(q, s.p).toLowerCase(), view = where === 'back' ? 'back' : 'front'; // a graphic on a cup's wrap goes with the front picture; its words say the wrap
      out.graphics.push({ view, name: String(q.name || 'Graphic').slice(0, 80), art, words: `${q.name || 'Graphic'}: ${techFor(list, q, s.p.style).name}, ${fmt(q.w)} wide × ${fmt(q.h)} tall, on the ${where}, ${describe(q, s.p)}` });
      // the art itself (on clear), for placing it on a turn by hand
      (out.placed = out.placed || []).push({ id: q.id, view, name: String(q.name || 'Graphic').slice(0, 80), technique: techFor(list, q, s.p.style).name, png: b, aspect: q.w && q.h ? q.w / q.h : 1 });
    }
    // the parts in their own colour (a belt loop, a pocket, a yoke coloured on the Garment tab): named, with their colour and side, so every turn
    // that faces them keeps them in that colour
    out.details = (s.p.edits || []).filter(e => e.type === 'block' && /^#[0-9a-f]{6}$/i.test(String(e.color || ''))).slice(0, 12).map(e => {
      const xs = (e.pts || []).map(q => q[0]), cx = xs.length ? (Math.min(...xs) + Math.max(...xs)) / 2 : 0, side = Math.abs(cx) < 1 ? 'at the centre' : cx < 0 ? 'on the left as seen' : 'on the right as seen';
      return { view: e.view === 'back' ? 'back' : 'front', name: String(e.name || 'Part').slice(0, 60), color: e.color, words: `${e.name || 'A coloured part'} on the ${e.view === 'back' ? 'back' : 'front'} ${side}: ${nearestName(e.color)} (${e.color}), not the garment colour` };
    });
    return out;
  }
  // ---- Downloads: every file a piece has, one at a time or all together, without going through its tech pack ----------------------------------
  //   GET /v1/lab/concepts/:id/downloads         what there is now, in groups: the design (the picture and its turns), the sketch (the flats as
  //                                              SVG and PNG, the spec sheet, the decoration sheet), each graphic (its artwork, the artwork as a
  //                                              vector, and its separations and films for a print or its stitch files for embroidery), and the
  //                                              pattern; each item with its URL and file name, and the URL of the zip of all of it
  //   GET /v1/lab/concepts/:id/downloads/:file   one of them, made when it is asked for (the job files are the same ones the tech pack carries)
  //   GET /v1/lab/concepts/:id/downloads.zip     all of it in one folder
  // A client's room only reaches its own pieces (the Lab gate scopes /v1/lab/concepts/:id); nothing here uses an AI generation.
  const dlSlugOf = v => String(v || 'graphic').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'graphic';
  const dlKindOf = t => t.kind || (/embroid/i.test(t.base || '') ? 'embroidery' : 'print');
  // the piece's graphics: those placed on the flats, at the size they are placed, then any not placed yet, at a working width of 10 in
  async function dlGraphicsOf(c, s) {
    const list = await techniques(c.client_id), style = s?.p?.style || null, out = [], seen = new Set();
    const extra = new Map((await pool.query('select id, factory_note, art_guide from lab_techniques')).rows.map(r => [r.id, r]));
    const full = t0 => { const x = extra.get(t0.id) || {}; return { ...t0, kind: dlKindOf(t0), factoryNote: x.factory_note || '', artGuide: x.art_guide || '' }; };
    for (const q of s?.pl || []) { if (!q.mark && !q.art) continue; out.push({ name: q.name || 'Graphic', src: q, widthIn: Number(q.w) || 4, t: full(techFor(list, q, style)), placed: true }); if (q.art) seen.add(q.art); }
    for (const g of ensureBranding(c.spec || {}, c.category).graphics || []) {
      if ((!g.art && !g.svg) || (g.art && seen.has(g.art))) continue;
      out.push({ name: g.name || 'Graphic', src: { art: g.art, svg: g.svg }, widthIn: 10, t: full(techFor(list, { technique: g.technique }, style)), placed: false });
    }
    return out.map((g, i) => ({ ...g, n: i + 1, slug: dlSlugOf(g.name), kind: g.t.kind }));
  }
  const dlGraphicPng = async g => (g.src.mark || g.src.art ? pngOf(g.src) : g.src.svg ? sharp(Buffer.from(g.src.svg), { density: 300 }).resize({ width: 3000, withoutEnlargement: true }).png().toBuffer().catch(() => null) : null);
  const dlGarmentOf = s => (/^#[0-9a-f]{6}$/i.test(String(s?.p?.color || '')) ? s.p.color : '');
  // the views the flats draw (a cup's are its sides, drawn as its front with the side named)
  const dlFlatViews = s => { if (!s) return []; const cupS = wrapStyle(s.p.style); return ['front', 'back'].filter(v => (cupS ? v === 'front' || STYLES[s.p.style].goods.sides === 2 : s.views.includes(v))); };
  const dlFlatSvg = (s, v) => { const cupS = wrapStyle(s.p.style); return renderSvg(s.p, cupS ? 'front' : v, { maskHref, placements: s.pl, hrefs: s.hrefs, scale: FLAT_SCALE, templateSvg, partHref, editHrefs: s.editHrefs, alloverHref: s.alloverHref, tags: s.tags, showDims: false, plain: true, raster: true, ...(cupS ? { side: v } : {}) }); };
  const dlFlatPng = (s, v) => cadPng(dlFlatSvg(s, v), { clear: true });

  async function downloadList(c) {
    const base = `/v1/lab/concepts/${c.id}/downloads`, name = dlSlugOf(c.name), groups = [];
    const item = (file, label, hint = '') => ({ id: file, label, hint, url: `${base}/${encodeURIComponent(file)}`, filename: `${name}-${file}` });
    const pic = (await pool.query('select image is not null has from lab_concepts where id=$1', [c.id])).rows[0]?.has;
    const turns = (await pool.query(`select kind from lab_concept_views where concept_id=$1 and status='ready' and image is not null`, [c.id])).rows.map(r => r.kind);
    const design = [...(pic ? [item('picture.jpg', 'The picture', 'JPEG')] : []), ...VIEW_KINDS.filter(k => turns.includes(k.id)).map(k => item(`view-${k.id}.jpg`, k.label, 'JPEG'))];
    if (design.length) groups.push({ key: 'design', title: 'Design', items: design });
    const s = await sheet(c).catch(() => null);
    if (s) {
      const sk = [];
      for (const v of dlFlatViews(s)) { const w = v === 'front' ? 'Front' : 'Back'; sk.push(item(`flat-${v}.png`, `${w} CAD`, 'PNG, 3000 px, no background')); }
      sk.push(item('spec-sheet.png', 'Spec sheet', 'PNG: front and back, every placement measured, points of measure'));
      if (s.pl.length) sk.push(item('decoration-sheet.pdf', 'Decoration sheet', 'A page per graphic for the decorator'));
      for (const v of dlFlatViews(s)) sk.push(item(`flat-${v}.svg`, `${v === 'front' ? 'Front' : 'Back'} CAD as a vector`, 'SVG'));
      sk.push(item('spec-sheet.svg', 'Spec sheet as a vector', 'SVG'));
      groups.push({ key: 'sketch', title: 'CAD flats', items: sk });
    }
    for (const g of await dlGraphicsOf(c, s)) {
      const its = [item(`art-${g.n}-${g.slug}.png`, 'Artwork', `PNG, ${g.placed ? `${fmt(g.widthIn)} wide as placed` : 'not placed yet'}`), item(`vector-${g.n}-${g.slug}.svg`, 'Artwork as a vector', 'SVG, one path per ink')];
      if (g.kind === 'embroidery') its.push(item(`stitch-${g.n}-${g.slug}.dst`, 'Stitch file (.dst)', 'Tajima: every commercial machine reads it'), item(`stitch-${g.n}-${g.slug}.exp`, 'Stitch file (.exp)', 'Melco'));
      its.push(item(`job-${g.n}-${g.slug}.zip`, g.kind === 'print' ? 'Separations and films' : g.kind === 'embroidery' ? 'Everything to stitch it' : 'Job file', g.kind === 'print' ? 'A plate per ink with its Pantone, film positives, the job sheet' : g.kind === 'embroidery' ? 'The stitch files, thread list, sew-out preview and job sheet' : `The artwork at size and the job sheet (${g.t.name})`));
      groups.push({ key: `graphic-${g.n}`, title: g.name, sub: `${g.t.name}${g.placed ? '' : ' · not on the flats yet'}`, items: its });
    }
    if (extraFiles && s) groups.push({ key: 'pattern', title: 'Pattern', items: [item('pattern.dxf', 'Pattern for CAD', 'DXF (AAMA), every size: Gerber, Lectra, Optitex, CLO'), item('pattern.zip', 'All pattern files', 'The DXFs, cut list and trims, the cut-and-sew proof')] });
    return { groups, zip: { url: `${base}.zip`, filename: `${name}-files.zip` }, count: groups.reduce((n, g) => n + g.items.length, 0) };
  }

  // one file → { data, type } or { error, code }
  async function downloadFile(c, file) {
    const m = /^(picture|view|flat|spec|decoration|art|vector|stitch|job|pattern)(?:-([a-z0-9_]+))?(?:-([a-z0-9-]+))?\.(jpg|svg|png|pdf|dst|exp|zip|dxf)$/.exec(String(file));
    if (!m) return { error: 'Not found', code: 404 };
    const [, what, a, , ext] = m;
    if (what === 'picture') { const r = (await pool.query('select image from lab_concepts where id=$1', [c.id])).rows[0]; return r?.image ? { data: r.image, type: 'image/jpeg' } : { error: 'There is no picture yet', code: 404 }; }
    if (what === 'view') { if (!isViewKind(a)) return { error: 'Not found', code: 404 }; const r = (await pool.query(`select image from lab_concept_views where concept_id=$1 and kind=$2 and status='ready'`, [c.id, a])).rows[0]; return r?.image ? { data: r.image, type: 'image/jpeg' } : { error: 'That view is not made yet', code: 404 }; }
    if (what === 'pattern') { if (!extraFiles) return { error: 'Not found', code: 404 }; const x = await extraFiles(c.id); if (!x.files.length) return { error: x.notes[0] || 'There is no pattern for this piece yet', code: 404 }; if (ext === 'dxf') { const d = x.files.find(f => /aama\.dxf$/.test(f.name)); return d ? { data: d.data, type: 'application/dxf' } : { error: 'There is no pattern for this piece yet', code: 404 }; } return { data: zip(x.files.map(f => ({ name: f.name, data: f.data }))), type: 'application/zip' }; }
    const s = await sheet(c).catch(() => null);
    if (what === 'flat' || what === 'spec' || what === 'decoration') {
      if (!s) return { error: 'Save the flats first', code: 404 };
      if (what === 'spec') return ext === 'png' ? { data: await cadPng(s.svg, { width: 3600 }), type: 'image/png' } : { data: Buffer.from(s.svg), type: 'image/svg+xml' };
      if (what === 'decoration') { const pdf = await decorationPdf(c); return pdf ? { data: pdf, type: 'application/pdf' } : { error: 'Place a graphic on the flats first', code: 404 }; }
      if (!dlFlatViews(s).includes(a)) return { error: 'This piece has no such view', code: 404 };
      return ext === 'svg' ? { data: Buffer.from(dlFlatSvg(s, a)), type: 'image/svg+xml' } : { data: await dlFlatPng(s, a), type: 'image/png' };
    }
    const g = (await dlGraphicsOf(c, s))[Number(a) - 1]; if (!g) return { error: 'That graphic is not on the piece any more', code: 404 };
    const png = await dlGraphicPng(g); if (!png) return { error: `${g.name} has no artwork file to make it from`, code: 404 };
    if (what === 'art') return { data: png, type: 'image/png' };
    if (what === 'vector') { const v = await traceVector(png, { widthIn: g.widthIn, name: g.name }); return { data: Buffer.from(v.svg), type: 'image/svg+xml' }; }
    if (what === 'stitch' && g.kind !== 'embroidery') return { error: `${g.name} is not embroidered, so it has no stitch file`, code: 404 };
    const r = await jobFile(png, { name: g.name, technique: g.t, widthIn: g.widthIn, garmentColour: dlGarmentOf(s) });
    if (what === 'stitch') { const f = r.files.find(x => x.name.toLowerCase().endsWith('.' + ext)); return f ? { data: f.data, type: 'application/octet-stream' } : { error: 'The stitch file could not be made', code: 422 }; }
    return { data: zip(r.files.map(f => ({ name: `${g.slug}/${f.name}`, data: f.data }))), type: 'application/zip' };
  }

  const dlSendFile = (reply, data, type, filename, inline = false) => reply.header('content-type', type).header('cache-control', 'private, no-store').header('content-disposition', `${inline ? 'inline' : 'attachment'}; filename="${filename.replace(/[^\w.-]+/g, '-')}"`).send(data);
  app.get('/v1/lab/concepts/:id/downloads', { preHandler: pre }, async (req, reply) => {
    const c = await concept(req.params.id); if (!c) return bad(reply, 'Not found', 404);
    return downloadList(c);
  });
  app.get('/v1/lab/concepts/:id/downloads/:file', { preHandler: pre }, async (req, reply) => {
    const c = await concept(req.params.id); if (!c) return bad(reply, 'Not found', 404);
    try { const r = await downloadFile(c, req.params.file); if (r.error) return bad(reply, r.error, r.code); return dlSendFile(reply, r.data, r.type, `${dlSlugOf(c.name)}-${req.params.file}`); }
    catch (e) { log.warn?.({ err: e.message, file: req.params.file }, 'download not made'); return bad(reply, `The file could not be made (${String(e.message).slice(0, 120)})`); }
  });
  // everything: the design, the flats, every graphic's job folder (as the tech pack carries them) and the pattern; what could not be made is
  // listed in READ-ME.txt rather than left out without a word
  app.get('/v1/lab/concepts/:id/downloads.zip', { preHandler: pre }, async (req, reply) => {
    const c = await concept(req.params.id); if (!c) return bad(reply, 'Not found', 404);
    const out = [], notes = [], add = (name, data) => { if (data) out.push({ name, data }); };
    const r = (await pool.query('select image from lab_concepts where id=$1', [c.id])).rows[0]; add('design/picture.jpg', r?.image);
    for (const v of (await pool.query(`select kind, image from lab_concept_views where concept_id=$1 and status='ready' and image is not null order by kind`, [c.id])).rows) add(`design/${v.kind}.jpg`, v.image);
    const s = await sheet(c).catch(() => null);
    if (s) for (const v of dlFlatViews(s)) { try { add(`flats/flat-${v}.png`, await dlFlatPng(s, v)); add(`flats/flat-${v}.svg`, Buffer.from(dlFlatSvg(s, v))); } catch (e) { notes.push(`The ${v} flat could not be drawn (${String(e.message).slice(0, 120)})`); } }
    else notes.push('The flats are not saved yet, so there is no sketch, spec sheet or decoration sheet.');
    try { const p = await productionFiles(c); for (const f of p.files) out.push({ name: f.name, data: f.data }); notes.push(...p.notes); } catch (e) { notes.push(`The graphics' files could not be made (${String(e.message).slice(0, 120)})`); }
    if (!s) for (const g of await dlGraphicsOf(c, null)) { const png = await dlGraphicPng(g).catch(() => null); if (png) add(`decorations/${String(g.n).padStart(2, '0')}-${g.slug}/artwork.png`, png); }
    if (extraFiles) { try { const x = await extraFiles(c.id); out.push(...x.files.map(f => ({ name: f.name, data: f.data }))); notes.push(...x.notes); } catch (e) { notes.push(`The pattern could not be made (${String(e.message).slice(0, 120)})`); } }
    if (!out.length) return bad(reply, 'There is nothing to download yet: make the picture, or save the flats', 404);
    out.push({ name: 'READ-ME.txt', data: Buffer.from([`${c.name}: the files from the Future Basics Design Lab, as they stood on ${new Date().toISOString().slice(0, 10)}.`, '', 'design/       the picture and its views', 'flats/        the CAD flats, front and back: PNG with no background, and the same as a vector (SVG)', 'decorations/  the spec sheet and decoration sheet, and a folder per graphic: its artwork, the artwork as a vector, and its separations and films (a print) or stitch files (embroidery)', 'pattern/      the pattern: DXF for every size, SVG, cut list and trims', '', ...(notes.length ? ['Notes:', ...notes.map(n => `- ${n}`)] : [])].join('\r\n') + '\r\n') });
    return dlSendFile(reply, zip(out), 'application/zip', `${dlSlugOf(c.name)}-files.zip`);
  });

  return { flatThumb: async id => { const c = await concept(id); return c ? flatThumb(c) : null; }, thumbSoonById: async id => { const c = await concept(id).catch(() => null); if (c) thumbSoon(c, 200); }, flatPictures: async id => { const c = await concept(id); return c ? flatPictures(c) : null; }, startCheck, productionFiles: async id => { const c = await concept(id); return c ? productionFiles(c) : { files: [], notes: [] }; }, sheetSvg: async id => { const c = await concept(id); const sh = c && await sheet(c); return sh?.svg || null; }, files: async id => { const c = await concept(id); return c ? files(c) : []; }, sendToPack: async (id, productId) => { const c = await concept(id); return c ? sendToPack(c, productId) : null; }, packStale, packNow: async id => (packSync ? packSync.now(id) : null), packSyncStop: () => packSync?.stop() };
}
