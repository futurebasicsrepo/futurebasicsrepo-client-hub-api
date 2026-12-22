// The small line drawings on a line plan's tile (src/lab-plan-art.js): every piece gets the drawing of what it is, never of something else,
// and every drawing it names is a file the Lab really serves.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { pieceArt, planPieces, CATEGORY_ART, PROGRESS } from '../src/lab-plan-art.js';
import { CATEGORIES } from '../src/lab.js';

const served = a => (a.startsWith('data:image/svg+xml') ? a.length > 500 : existsSync(new URL('../src' + a.replace(/^\/lab/, ''), import.meta.url)));

test('a piece is drawn as what its name says', () => {
  for (const [name, category, want] of [
    ['Heavyweight boxy tee', 'tops', /flat-templates\/thumbs\/tee-/], ['Washed pullover hoodie', 'tops', /thumbs\/hood-/], ['Merino cardigan', 'knitwear', /cardigan/],
    ['Coach jacket', 'outerwear', /thumbs\/jk-/], ['Relaxed blazer', 'tailoring', /jk-blazer/], ['Wool overcoat', 'outerwear', /coat-/], ['Puffer vest', 'outerwear', /vest-/],
    ['Wide-leg cargo pant', 'bottoms', /pt-cargo/], ['Mesh short', 'bottoms', /thumbs\/sh-/], ['Slip dress', 'dresses', /thumbs\/dr-/],
    ['6-panel cap', 'headwear', /cap-6panel/], ['Bucket hat', 'headwear', /bucket-/],
    ['Low-top court sneaker', 'footwear', /footwear-templates\/thumbs\/footwear-/], ['Chelsea boot', 'footwear', /footwear-boots-chelsea/],
    ['Weekend duffel', 'bags', /bag-templates\/thumbs\/bag-duffel/]]) {
    const a = pieceArt({ name, category }); assert.match(String(a), want, `${name} → ${a}`); assert.ok(served(a), `${a} is served`);
  }
});

test('a style the flats draw from its measurements (a beanie, a tote) gets its own drawing, not a stand-in', () => {
  for (const name of ['Knit beanie', 'Canvas tote']) { const a = pieceArt({ name, category: name.includes('tote') ? 'bags' : 'headwear' }); assert.ok(a && a.startsWith('data:image/svg+xml'), `${name} → ${String(a).slice(0, 40)}`); assert.ok(a.includes('%3Csvg')); }
  assert.equal(pieceArt({ name: 'Knit beanie', category: 'headwear' }), pieceArt({ name: 'Beanie', category: 'headwear' }), 'drawn once and kept');
});

test('a name that says nothing falls back to its category; a thing with no line drawing has none (never the wrong one)', () => {
  for (const c of CATEGORIES) {
    const a = pieceArt({ name: 'Piece seven', category: c.id }), own = CATEGORY_ART[c.id];
    if (own) { assert.ok(a, `${c.id} has a drawing`); assert.ok(served(a), `${a} is served`); } else assert.equal(a, null, `${c.id} shows the piece's initial`);
  }
  for (const [name, category] of [['Crew socks', 'accessories'], ['Ceramic mug', 'home'], ['Slide sandal', 'footwear'], ['', ''], ['Leather belt', 'accessories']]) assert.equal(pieceArt({ name, category }), null, name);
  assert.equal(pieceArt(), null);
});

test('a plan\'s tile: its first pieces in order, how many more, and how far the plan has come (dropped pieces are not counted)', () => {
  const lines = [...Array.from({ length: 14 }, (_, i) => ({ name: `Tee ${i}`, category: 'tops', status: i === 0 ? 'tech_pack' : i < 3 ? 'approved' : i < 6 ? 'in_concept' : 'planned' })), { name: 'Old idea', category: 'tops', status: 'dropped' }];
  const t = planPieces(lines);
  assert.equal(t.pieces.length, 12); assert.equal(t.more, 2); assert.deepEqual(t.pieces.slice(0, 2).map(p => p.name), ['Tee 0', 'Tee 1']);
  assert.deepEqual(t.progress, { planned: 8, in_concept: 3, approved: 2, tech_pack: 1 }); assert.deepEqual(Object.keys(t.progress), PROGRESS);
  assert.ok(t.pieces.every(p => p.art && p.status && !('id' in p)), 'each has its drawing and status, and nothing a tile does not need');
  assert.deepEqual(planPieces([]), { pieces: [], more: 0, progress: { planned: 0, in_concept: 0, approved: 0, tech_pack: 0 } });
  assert.equal(planPieces(lines, 3).more, 11);
});
