// The small line drawing that stands for a piece of a line plan before it has been designed: a sketch from the sketch pack, a library bag or a
// library shoe, picked from the piece's name and, failing that, from its category. Pure: no server, no database, nothing drawn here. The
// drawings are the libraries' own thumbnails (src/flat-templates/thumbs and its bag and footwear siblings), so a plan's tile on the Line plans
// page costs a few small cached pictures.
import { classify } from './lab-catalog.js';
import { detectStyle, defaultParams, renderSvg } from './lab-flats.js';
import { FLAT_TEMPLATES } from './lab-flat-templates.js';
import { BAG_TEMPLATES } from './lab-bag-templates.js';
import { FOOTWEAR_TEMPLATES } from './lab-footwear-templates.js';

const FLAT = new Set(FLAT_TEMPLATES.map(t => t.id)), BAG = new Set(BAG_TEMPLATES.map(t => t.id)), SHOE = new Set(FOOTWEAR_TEMPLATES.map(t => t.id));
const flat = id => (FLAT.has(id) ? `/lab/flat-templates/thumbs/${id}.webp` : null);
const bag = id => (BAG.has(id) ? `/lab/bag-templates/thumbs/${id}.webp` : null);
const shoe = id => (SHOE.has(id) ? `/lab/footwear-templates/thumbs/${id}.webp` : null);

// a style the flats draw from its measurements (a beanie, a tote): no sketch is kept for it, so its own drawing is made once and kept in memory
const DRAWN = new Map();
function drawn(style) {
  if (!DRAWN.has(style)) { let u = null; try { const p = defaultParams(style); u = p ? 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(renderSvg({ ...p, template: 'none' }, 'front', { plain: true, scale: 0, side: 'front' })) : null; } catch { u = null; } DRAWN.set(style, u && u.length < 60000 ? u : null); }
  return DRAWN.get(style);
}
// a library bag or shoe by the words of the name ("Chelsea boot" is the Chelsea boots): the one whose label shares the most words, or none
const wordsOf = t => String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').split(' ').filter(w => w.length > 2).map(w => w.replace(/(es|s)$/, ''));
function closest(list, name) {
  const want = new Set(wordsOf(name)); let best = null, n = 0;
  for (const t of list) { const k = wordsOf(`${t.label} ${t.type || ''}`).filter(w => want.has(w)).length; if (k > n) { n = k; best = t; } }
  return best;
}

// what a category is drawn as when the name says nothing a sketch matches. A category with no drawing of its own (a candle, a speaker) has none:
// the tile shows the piece's initial instead of a drawing of the wrong thing.
export const CATEGORY_ART = {
  tops: () => flat('tee-classic'), knitwear: () => flat('jk-button-cardigan'), outerwear: () => flat('jk-zip'), tailoring: () => flat('jk-blazer'),
  bottoms: () => flat('pt-straight-sweatpants'), dresses: () => flat('dr-slip-maxi-dress'), headwear: () => flat('cap-6panel'),
  footwear: () => shoe('footwear-lifestyle-court-low'), bags: () => bag('bag-backpack')
};

// → the drawing's address, or null when nothing fits
export function pieceArt({ name = '', category = '' } = {}) {
  const k = classify(name);
  if (k?.kind === 'shoe' && shoe(k.template)) return shoe(k.template);
  if (k?.kind === 'bag' && bag(k.template)) return bag(k.template);
  if (k?.kind === 'style') { if (k.template && flat(k.template)) return flat(k.template); const u = k.template ? null : drawn(k.style); if (u) return u; }
  if (k?.kind === 'new') return null; // a mug, socks, a poster: the library has no line drawing of it
  if (category === 'footwear' || category === 'bags') { const t = closest(category === 'bags' ? BAG_TEMPLATES : FOOTWEAR_TEMPLATES, name); if (t) return (category === 'bags' ? bag : shoe)(t.id); }
  let d = null; try { d = detectStyle({ name, category, spec: {} }); } catch { d = null; }
  if (d?.template && flat(d.template)) return flat(d.template);
  if (d?.style && !d.template && drawn(d.style)) return drawn(d.style);
  return CATEGORY_ART[category]?.() || null;
}

// a plan's pieces for its tile: the first `max` in the plan's own order, each with its drawing, and how far the whole plan has come
export const PROGRESS = ['planned', 'in_concept', 'approved', 'tech_pack'];
export function planPieces(lines, max = 12) {
  const live = (lines || []).filter(l => l.status !== 'dropped');
  const progress = Object.fromEntries(PROGRESS.map(s => [s, live.filter(l => l.status === s).length]));
  return { pieces: live.slice(0, max).map(l => ({ name: l.name, category: l.category, status: l.status, art: pieceArt(l), picture: l.picture || null })), more: Math.max(0, live.length - max), progress };
}
