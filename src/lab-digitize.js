// Embroidery digitizing: a graphic turned into a stitch file an embroidery machine sews, the way a digitiser builds one.
//   digitize(png, opts)   → { plan, objects, stats, threads, widthMm, heightMm, settings }   units 0.1 mm, the design centred on 0,0
//   dstOf(d, name)        → a Tajima .dst (every commercial machine reads it)        expOf(d) → a Melco .exp
//   readDst(buf)          → the moves back out of a .dst, to check one
//   stitchSvg(d, opts)    → the stitches drawn as thread, for a look before it goes out
//   Each plan point is { p: [x, y] } plus what it is: jump, trim, tie (a lock stitch), u (underlay), run (a travel run inside a shape), and o
//   (the index of its shape in `objects`); the sew-out render and the review (src/lab-sewout.js) read these.
// How a design is built:
//   0. The artwork is cleaned the way a digitiser redraws it (`smoothMm`, 0 turns it off): each pixel goes to the thread most of its neighbourhood
//      belongs to, so a distressed or scanned graphic's nicked, grainy edges sew as clean straight lines; cracks and slivers under 0.45 mm in a
//      colour that covers a real area elsewhere are folded into their neighbour, and specks under 1.5 mm² go. A colour the clean-up would mostly
//      erase is a fine detail of its own and is kept.
//   1. The graphic is separated into thread colours (src/lab-separate.js): every colour that fills an area of its own, however small, keeps its
//      thread; soft edges go to the nearer thread; a thread the colour of the garment is left unsewn (the garment shows through). Specks under
//      0.6 mm² are folded into what surrounds them.
//   2. Each colour is cut into shapes. A shape too wide for satin keeps its body as fill and gives its thin strokes (1 to 3 mm, three times as long
//      as wide: a border joined to a block) satin parts of their own, so no fill row ends in a staircase along a thin border (splitStrokes). A shape no wider than `satinMaxMm` (lettering, outlines, thin marks) is sewn as satin: stitches that cross the
//      shape from edge to edge, with a centre-walk underlay and pull compensation on both edges. A straight stroke takes one angle, the one that
//      crosses it shortest. Where rows at one angle would run along the stroke (a ring, an O, script, an arc) the satin turns with it: the shape is
//      thinned to its centre line, traced into columns (split at junctions, where strokes that run straight through stay one column and the others
//      stop at its edge, and at sharp corners, where one column runs through the corner and the next starts at its edge), and each column is walked with every stitch square to the line, its ends found by
//      casting out to the shape's edge. The rows are spaced on the outside of a curve; on the inside, a needle point that would land on the last
//      one is pulled in to a short stitch. When the centre line cannot be traced cleanly, the one angle is kept.
//      The ends of neighbouring rows (fill and one-angle satin) are eased into a line, never more than 0.3 mm, so straight edges sew straight.
//      Wider shapes are sewn as tatami fill: rows `rowMm` apart at `fillAngle`, needle points staggered row to row by the golden ratio so the fill shows no
//      lines, over a tatami underlay at right angles, and the edges pushed out by the pull compensation.
//   3. Thin satin outlines between their own colour and one sewn later are sewn last, over it, so its row ends tuck under them.
//   4. Shapes are cut into sections that can be sewn without crossing open ground, sewn nearest-first, each started and ended with a lock
//      stitch; a move over 1 mm is a jump, over `trimMm` a trim. Colours are sewn largest first, so the details sit on top.
// It is a production-grade starting file: a digitiser still looks it over (lettering under 5 mm, very dense overlaps) before a big run.
import sharp from 'sharp';
import { separate } from './lab-separate.js';

// thread colours that read at a width (in): small areas of a colour barely show under 3.5 in, and hardly at all under 2 in
export const threadsFor = widthIn => (widthIn < 2 ? 3 : widthIn < 3.5 ? 6 : 9);
export const DIGITIZE_DEFAULTS = { widthIn: 4, rowMm: .4, satinSpacingMm: .2, minColumnMm: 1, smoothMm: .3, stitchMm: 3.5, satinMaxMm: 6, splitMm: 7, pullMm: .2, underlay: true, fillAngle: 45, trimMm: 3, maxThreads: 12, garment: '' };

// Is this a photograph rather than artwork? Artwork (a logo, a drawing, even saved as a JPG) is a few flat colours plus their soft edges; a photo
// has hundreds of tones, so it sews as a blur of thread colours and is better redrawn as flat artwork first. Counted on a small copy, colours
// grouped coarsely (16 steps a channel, which also absorbs JPG noise; sampled, not averaged, so shrinking it invents no tones): how many groups it takes to cover 90% of the subject. A plain background
// (the colour round the edge: a product shot on white, a logo on paper) is left out first, since it is not sewn either.
export async function photoLike(png) {
  const { data, info } = await sharp(png).ensureAlpha().resize(160, 160, { fit: 'inside', kernel: 'nearest' }).raw().toBuffer({ resolveWithObject: true });
  const W = info.width, H = info.height, bin = i => ((data[i] >> 4) << 8) | ((data[i + 1] >> 4) << 4) | (data[i + 2] >> 4);
  const edge = new Map(); let ne = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { if (x && y && x < W - 1 && y < H - 1) continue; const i = (y * W + x) * 4; if (data[i + 3] < 128) continue; ne++; const k = bin(i); edge.set(k, (edge.get(k) || 0) + 1); }
  const ground = new Set(); for (const [k, c] of edge) if (c >= ne * .3) for (let dr = -1; dr <= 1; dr++) for (let dg = -1; dg <= 1; dg++) for (let db = -1; db <= 1; db++) ground.add(k + (dr << 8) + (dg << 4) + db);
  const counts = new Map(); let n = 0;
  for (let i = 0; i < data.length; i += 4) { if (data[i + 3] < 128) continue; const k = bin(i); if (ground.has(k)) continue; n++; counts.set(k, (counts.get(k) || 0) + 1); }
  if (n < 40) return { likely: false, tones: 0 };
  const sorted = [...counts.values()].sort((a, b) => b - a); let acc = 0, tones = 0; while (acc < n * .9 && tones < sorted.length) acc += sorted[tones++];
  return { likely: tones > 40, tones };
}

// per-thread edits from a request: { '#rrggbb' (a thread the artwork separates into): 'skip' (leave it unsewn) or '#rrggbb' (sew it as
// that thread: one already in the design merges the two, any other recolours it) }
export function cleanInkMap(m) {
  if (!m || typeof m !== 'object') return undefined; const hex = v => (/^#[0-9a-f]{6}$/i.test(String(v)) ? String(v).toLowerCase() : null);
  const out = Object.fromEntries(Object.entries(m).slice(0, 15).map(([k, v]) => [hex(k), v === 'skip' ? 'skip' : hex(v)]).filter(([k, v]) => k && v && k !== v));
  return Object.keys(out).length ? out : undefined;
}

// the settings from a request, each held to what a machine can sew
export function digitizeOptions(b = {}) {
  const n = (v, a, z) => { const x = Number(v); return Number.isFinite(x) && v !== '' && v !== null ? Math.min(z, Math.max(a, x)) : undefined; };
  return Object.fromEntries(Object.entries({ fillAngle: n(b.fillAngle, 0, 179), rowMm: n(b.rowMm, .25, 1), satinSpacingMm: n(b.satinSpacingMm, .12, .6), minColumnMm: n(b.minColumnMm, 0, 2), inkMap: cleanInkMap(b.inkMap), smoothMm: n(b.smoothMm, 0, 1), satinMaxMm: n(b.satinMaxMm, 2, 10), pullMm: n(b.pullMm, 0, .6), stitchMm: n(b.stitchMm, 2, 6), maxThreads: n(b.maxThreads, 1, 15), trimMm: n(b.trimMm, 1, 12), underlay: b.underlay === undefined ? undefined : Boolean(b.underlay) }).filter(([, v]) => v !== undefined));
}

// ---- shapes ----
// 4-connected regions of one colour: [{ c, px: Int32Array of pixel indexes, n }]
function regionsOf(hard, W, H) {
  const seen = new Uint8Array(W * H), out = [], stack = new Int32Array(W * H);
  for (let s = 0; s < W * H; s++) {
    const c = hard[s]; if (c < 0 || seen[s]) continue;
    let top = 0, n = 0; stack[top++] = s; seen[s] = 1; const px = [];
    while (top) { const p = stack[--top]; px.push(p); n++; const x = p % W, y = (p - x) / W;
      if (x > 0 && !seen[p - 1] && hard[p - 1] === c) { seen[p - 1] = 1; stack[top++] = p - 1; }
      if (x < W - 1 && !seen[p + 1] && hard[p + 1] === c) { seen[p + 1] = 1; stack[top++] = p + 1; }
      if (y > 0 && !seen[p - W] && hard[p - W] === c) { seen[p - W] = 1; stack[top++] = p - W; }
      if (y < H - 1 && !seen[p + W] && hard[p + W] === c) { seen[p + W] = 1; stack[top++] = p + W; } }
    out.push({ c, px: Int32Array.from(px), n });
  }
  return out;
}
// specks too small to sew go to the colour around them (or to nothing)
function despeck(hard, W, H, minPx) {
  for (const r of regionsOf(hard, W, H)) {
    if (r.n >= minPx) continue; const votes = new Map();
    for (const p of r.px) { const x = p % W; for (const q of [p - 1, p + 1, p - W, p + W]) { if (q < 0 || q >= W * H || (q === p - 1 && x === 0) || (q === p + 1 && x === W - 1)) continue; const c = hard[q]; if (c !== r.c) votes.set(c, (votes.get(c) || 0) + 1); } }
    let best = -1, bv = 0; for (const [c, v] of votes) if (v > bv) { bv = v; best = c; }
    for (const p of r.px) hard[p] = best;
  }
}
// each pixel goes to the thread most of its neighbourhood belongs to (a majority over a soft round window, `r` px): a distressed or
// scanned graphic has cracks, grain and nicks along its edges that a machine would sew as a ragged line; this leaves the edges clean and
// straight where the artwork means them to be, and keeps any mark wider than about 2r
// the long thin lines of each colour (an outline drawn round a cloud, a hairline rule): pixels of a colour too thin for a disc of radius
// rPx to sit in, in connected lines at least minLenPx long. The clean-up below takes every mark thinner than about 0.5 mm for a crack or a
// speck and paints it over with its neighbour, which wiped out the grey outline round a client's clouds; a line that long is drawn on
// purpose, so it is put back after. → [[pixel, colour]]
function thinLines(hard, W, H, rPx, minLenPx) {
  const N = W * H, out = [], d = new Float32Array(N), seen = new Uint8Array(N), st = new Int32Array(N), a = 1, b = Math.SQRT2;
  for (const c of new Set(hard)) { if (c < 0) continue;
    for (let i = 0; i < N; i++) d[i] = hard[i] === c ? 1e6 : 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; if (!d[i]) continue; d[i] = Math.min(d[i], x ? d[i - 1] + a : 1, y ? d[i - W] + a : 1, x && y ? d[i - W - 1] + b : 1, y && x < W - 1 ? d[i - W + 1] + b : 1); }
    for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) { const i = y * W + x; if (!d[i]) continue; d[i] = Math.min(d[i], x < W - 1 ? d[i + 1] + a : 1, y < H - 1 ? d[i + W] + a : 1, x < W - 1 && y < H - 1 ? d[i + W + 1] + b : 1, y < H - 1 && x ? d[i + W - 1] + b : 1); }
    // thin: no deeper point of the colour within reach (the body of a thick shape and its own edge are not a line)
    const core = new Uint8Array(N); for (let i = 0; i < N; i++) if (d[i] > rPx) core[i] = 1;
    const near = new Float32Array(N); for (let i = 0; i < N; i++) near[i] = core[i] ? 0 : 1e6;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; if (x) near[i] = Math.min(near[i], near[i - 1] + 1); if (y) near[i] = Math.min(near[i], near[i - W] + 1); }
    for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) { const i = y * W + x; if (x < W - 1) near[i] = Math.min(near[i], near[i + 1] + 1); if (y < H - 1) near[i] = Math.min(near[i], near[i + W] + 1); }
    seen.fill(0);
    for (let s0 = 0; s0 < N; s0++) {
      if (hard[s0] !== c || seen[s0] || near[s0] <= rPx * 2 + 1) continue;
      let top = 0, n = 0, sd = 0, attached = 0, ground = 0; const px = [], beside = new Map(); st[top++] = s0; seen[s0] = 1;
      while (top) { const p = st[--top]; px.push(p); n++; sd += d[p]; const x = p % W;
        for (const q of [x ? p - 1 : -1, x < W - 1 ? p + 1 : -1, p - W, p + W, x ? p - W - 1 : -1, x < W - 1 ? p - W + 1 : -1, x ? p + W - 1 : -1, x < W - 1 ? p + W + 1 : -1]) {
          if (q < 0 || q >= N) { ground++; continue; } if (hard[q] !== c) { if (hard[q] >= 0) beside.set(hard[q], (beside.get(hard[q]) || 0) + 1); else ground++; continue; }
          if (near[q] <= rPx * 2 + 1) { attached++; continue; } if (!seen[q]) { seen[q] = 1; st[top++] = q; } } }
      // a thin band where two other colours meet is the blend between them in the picture (a dark seam a JPG leaves round a white
      // border), not a line: a line drawn round a shape has that shape on one side and the ground, or the same colour, on the other
      // and an outline is round something: the cloth lies along one side of it. A hairline with one colour on both sides (a crack through
      // a block of print) is distress, left to the clean-up
      const sides = [...beside.values()].sort((a, b) => b - a), all = sides.reduce((a, b) => a + b, 0);
      if (sides.length > 1 && sides[1] >= all * .25) continue;
      if (ground < (all + ground) * .15) continue;
      // its length: a strip w wide has a mean depth of about w/4, so it is n / (4 × mean depth) long. A line drawn on its own stands free of
      // any thick shape of its colour; the ragged spikes and cracks along a shape's edge (distress) run off it, so a piece joined to one
      // along more than a short stretch is left to the clean-up
      const len = n / Math.max(.5, 4 * (sd / n));
      if (len >= minLenPx && attached <= rPx * 8 + n * .02) for (const p of px) out.push([p, c]);
    }
  }
  return out;
}
// a mask closed by r (dilated then eroded, square): gaps up to about 2r across are filled, nothing else grows
function closeMask(m, W, H, r) {
  const pass = (src, horiz, grow) => { const out = new Uint8Array(W * H), len = horiz ? W : H, lines = horiz ? H : W;
    for (let l = 0; l < lines; l++) { const at = i => (horiz ? l * W + i : i * W + l); let run = 0;
      // the count of set cells in the window [i - r, i + r], slid along the line
      for (let i = -r; i < len + r; i++) { if (i + r < len && i + r >= 0 && src[at(i + r)]) run++; if (i - r - 1 >= 0 && i - r - 1 < len && src[at(i - r - 1)]) run--;
        if (i >= 0 && i < len) { const win = Math.min(len - 1, i + r) - Math.max(0, i - r) + 1; out[at(i)] = grow ? (run > 0 ? 1 : 0) : (run === win ? 1 : 0); } } }
    return out; };
  return pass(pass(pass(pass(m, true, true), false, true), true, false), false, false);
}
function smoothLabels(hard, W, H, r) {
  if (r < 1) return; const N = W * H, labels = [...new Set(hard)], best = new Float32Array(N).fill(-1), bestL = new Int16Array(N), a = new Float32Array(N), b = new Float32Array(N);
  const blur = (src, dst, horiz) => { const len = horiz ? W : H, lines = horiz ? H : W, st = horiz ? 1 : W, ls = horiz ? W : 1, k = 2 * r + 1;
    for (let l = 0; l < lines; l++) { const base = l * ls; let sum = 0; for (let i = -r; i <= r; i++) sum += src[base + Math.min(len - 1, Math.max(0, i)) * st];
      for (let i = 0; i < len; i++) { dst[base + i * st] = sum / k; sum += src[base + Math.min(len - 1, i + r + 1) * st] - src[base + Math.max(0, i - r) * st]; } } };
  for (const L of labels) {
    for (let p = 0; p < N; p++) a[p] = hard[p] === L ? 1 : 0;
    blur(a, b, true); blur(b, a, false); blur(a, b, true); blur(b, a, false); // two box passes: close to a gaussian, so corners round only a little
    for (let p = 0; p < N; p++) { const v = a[p] + (hard[p] === L ? 1e-4 : 0); if (v > best[p]) { best[p] = v; bestL[p] = L; } }
  }
  // a colour the clean-up would mostly erase is a fine detail of its own (small lettering, a pinstripe), not grain: it keeps its pixels, and the
  // review says if it is too small to sew
  const before = new Map(), after = new Map(); for (let p = 0; p < N; p++) { before.set(hard[p], (before.get(hard[p]) || 0) + 1); after.set(bestL[p], (after.get(bestL[p]) || 0) + 1); }
  const keep = new Set(labels.filter(L => (after.get(L) || 0) < .75 * before.get(L)));
  for (let p = 0; p < N; p++) if (!keep.has(hard[p])) hard[p] = bestL[p];
}
// a sliver narrower than `minPx` (a crack, or grain left where two colours meet) cannot be sewn: it goes to the colour that borders it most,
// as a digitiser would fold it into its neighbour. A colour with less than `bigPx` in all is a detail of its own and is left for the review
function desliver(hard, W, H, minPx, bigPx) {
  const regs = regionsOf(hard, W, H), total = new Map(); for (const r of regs) total.set(r.c, (total.get(r.c) || 0) + r.n);
  for (const r of regs) {
    // only the cracks and grain of a colour that covers a real area elsewhere
    if (r.c < 0 || total.get(r.c) < bigPx || widthOf(r, W).width >= minPx) continue; const votes = new Map();
    for (const p of r.px) { const x = p % W; for (const q of [p - 1, p + 1, p - W, p + W]) { if (q < 0 || q >= W * H || (q === p - 1 && x === 0) || (q === p + 1 && x === W - 1)) continue; const c = hard[q]; if (c !== r.c) votes.set(c, (votes.get(c) || 0) + 1); } }
    let best = r.c, bv = 0; for (const [c, v] of votes) if (v > bv) { bv = v; best = c; }
    for (const p of r.px) hard[p] = best;
  }
}
// the ends of neighbouring rows eased into a line: a row's end moves to the median of the five around it, then the mean of three, but never
// further than `maxPx`, so a straight edge sews straight and a real corner stays a corner
function easeRows(rows, maxPx, reach = 2) {
  if (rows.length < 3) return;
  for (const k of [0, 1]) {
    const v = rows.map(q => q.r[k]), md = v.map((_, i) => { const w = v.slice(Math.max(0, i - reach), i + reach + 1).sort((x, y) => x - y); return w[w.length >> 1]; });
    const mn = md.map((_, i) => { const w = md.slice(Math.max(0, i - reach + 1), i + reach); return w.reduce((x, y) => x + y, 0) / w.length; });
    rows.forEach((q, i) => { const t = Math.abs(mn[i] - v[i]) <= maxPx ? mn[i] : v[i] + Math.sign(mn[i] - v[i]) * maxPx; q.r = k ? [q.r[0], t] : [t, q.r[1]]; });
  }
  for (const q of rows) if (q.r[1] < q.r[0]) q.r = [(q.r[0] + q.r[1]) / 2, (q.r[0] + q.r[1]) / 2];
}
// the widest point of a shape (twice its deepest inside distance), in pixels: a two-pass chamfer distance inside the shape's box
function widthOf(r, W) {
  let x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1; for (const p of r.px) { const x = p % W, y = (p - x) / W; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  const w = x1 - x0 + 3, h = y1 - y0 + 3, d = new Float32Array(w * h); // a ring of empty round the box
  for (const p of r.px) { const x = p % W, y = (p - x) / W; d[(y - y0 + 1) * w + (x - x0 + 1)] = 1e6; }
  const a = 1, b = Math.SQRT2;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; if (!d[i]) continue; d[i] = Math.min(d[i], d[i - 1] + a, d[i - w] + a, d[i - w - 1] + b, d[i - w + 1] + b); }
  let max = 0;
  for (let y = h - 2; y > 0; y--) for (let x = w - 2; x > 0; x--) { const i = y * w + x; if (!d[i]) continue; d[i] = Math.min(d[i], d[i + 1] + a, d[i + w] + a, d[i + w + 1] + b, d[i + w - 1] + b); if (d[i] > max) max = d[i]; }
  return { width: 2 * max, box: [x0, y0, x1, y1], dt: { d, w, h, x0: x0 - 1, y0: y0 - 1 } };
}

// a wide shape with thin strokes running off it (a border joined to a solid block, a frame round a panel, a bar out of a letter) is split the
// way a digitiser splits it: the body, what a disc `rPx` across fits inside, is sewn as fill; each thin stroke that runs on from it (at least
// three times as long as it is wide, from `minPx`, 1 mm, to `maxPx`, 3 mm, wide: thinner is the fringe of an edge, wider sews cleanly as fill) is a part of its own, sewn as satin along the stroke. Sewn as one fill, rows at the fill angle would
// cross a thin stroke and end in a staircase along both its edges. Bits the disc cannot reach that are not strokes (a rounded-off corner)
// stay with the body. → [region], the shape unchanged when it has no such strokes
function splitStrokes(r, W, rPx, minPx, maxPx = rPx) {
  const { dt } = widthOf(r, W), { d, w, h, x0, y0 } = dt, n = w * h, near = new Float32Array(n);
  let core = 0; for (let i = 0; i < n; i++) { near[i] = d[i] > rPx ? 0 : 1e6; if (!near[i]) core++; }
  if (!core) return [r];
  const a = 1, b = Math.SQRT2;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; near[i] = Math.min(near[i], near[i - 1] + a, near[i - w] + a, near[i - w - 1] + b, near[i - w + 1] + b); }
  for (let y = h - 2; y > 0; y--) for (let x = w - 2; x > 0; x--) { const i = y * w + x; near[i] = Math.min(near[i], near[i + 1] + a, near[i + w] + a, near[i + w + 1] + b, near[i + w - 1] + b); }
  // body: within the disc's reach of where it fits; the rest is stroke, in 4-connected pieces
  const at = p => { const x = p % W, y = (p - x) / W; return (y - y0) * w + (x - x0); }, body = [], rest = new Map();
  for (const p of r.px) (near[at(p)] <= rPx + 1.5 ? body : (rest.set(p, 1), null)) && body.push(p);
  if (!rest.size) return [r];
  const pieces = [], seen = new Set();
  for (const s of rest.keys()) { if (seen.has(s)) continue; const px = [], st = [s]; seen.add(s);
    while (st.length) { const p = st.pop(); px.push(p); const x = p % W; for (const q of [x > 0 ? p - 1 : -1, x < W - 1 ? p + 1 : -1, p - W, p + W]) if (q >= 0 && rest.has(q) && !seen.has(q)) { seen.add(q); st.push(q); } }
    pieces.push({ c: r.c, px: Int32Array.from(px), n: px.length }); }
  const strokes = [];
  for (const q of pieces) { const wd = Math.max(1, widthOf(q, W).width); if (q.n >= 3 * wd * wd && wd >= minPx && wd <= maxPx) strokes.push(q); else for (const p of q.px) body.push(p); }
  if (!strokes.length) return [r];
  return [{ c: r.c, px: Int32Array.from(body), n: body.length }, ...strokes];
}

// ---- runs: where lines at an angle cross a shape ----
// lines along `ang` (degrees), `step` px apart; each crossing is a run [t0, t1] along the line. → [{ o, runs: [[t0, t1]] }] in line order
// `bridge` (px): runs closer than that join up, and shorter ones drop, for a fill: a gap or a run a few pixels long is a speck at a ragged
// edge, too small for a needle to sew round or into, and each one left in became a section of its own and another jump
function scan(mask, W, H, box, ang, step, h = .5, bridge = 0) {
  const th = ang * Math.PI / 180, dx = Math.cos(th), dy = Math.sin(th), nx = -dy, ny = dx, [x0, y0, x1, y1] = box;
  const cs = [[x0, y0], [x1 + 1, y0], [x0, y1 + 1], [x1 + 1, y1 + 1]], os = cs.map(([x, y]) => x * nx + y * ny), ts = cs.map(([x, y]) => x * dx + y * dy);
  const oMin = Math.min(...os), oMax = Math.max(...os), tMin = Math.min(...ts) - 1, tMax = Math.max(...ts) + 1, lines = [];
  const at = (x, y) => { const xi = Math.floor(x), yi = Math.floor(y); return xi >= x0 && yi >= y0 && xi <= x1 && yi <= y1 && mask[yi * W + xi] === 1; };
  for (let o = oMin + step / 2; o < oMax; o += step) {
    const runs = []; let start = null;
    for (let t = tMin; t <= tMax; t += h) { const on = at(o * nx + t * dx, o * ny + t * dy); if (on && start === null) start = t; if (!on && start !== null) { runs.push([start, t - h]); start = null; } }
    if (start !== null) runs.push([start, tMax]);
    if (bridge) { for (let i = runs.length - 1; i > 0; i--) if (runs[i][0] - runs[i - 1][1] < bridge) { runs[i - 1][1] = runs[i][1]; runs.splice(i, 1); } }
    lines.push({ o, runs: runs.filter(r => r[1] - r[0] >= Math.max(h, bridge)) });
  }
  return { lines, dir: [dx, dy], nrm: [nx, ny] };
}
// runs grouped into sections: runs on next-door lines that overlap belong to one section, which can be sewn back and forth without a jump.
// Where a line splits round a hole or into two arms, the section carries on into the arm it overlaps most and only the other starts a new
// section; where two meet, the one that overlaps most carries on (ending both and starting a third cut a shape with a ragged edge into a
// hundred sections of a row or two, each its own jump). It carries on only while the row ends on the side the needle turns at stay within
// `maxShift` of each other, so the stitch from one row to the next never runs back over the row before (a 13 mm stitch on top). `both`: a
// satin, whose rows may be sewn in either order, keeps both ends within it
function sections(sc, maxShift = Infinity, both = false) {
  const done = [], open = [], over = (a, b) => Math.min(a[1], b[1]) - Math.max(a[0], b[0]);
  sc.lines.forEach((ln, k) => {
    const claim = new Map();
    for (const s of open) { const side = s.rows.length % 2; let best = null, bo = 0;
      for (const r of ln.runs) { const ov = over(s.last, r); if (ov > 0 && ov > bo && Math.abs(r[side] - s.last[side]) <= maxShift && (!both || Math.abs(r[1 - side] - s.last[1 - side]) <= maxShift)) { bo = ov; best = r; } }
      if (best && (!claim.has(best) || claim.get(best).ov < bo)) claim.set(best, { s, ov: bo }); }
    const next = [];
    for (const r of ln.runs) { const c = claim.get(r);
      if (c) { c.s.rows.push({ o: ln.o, r, k }); c.s.last = r; next.push(c.s); }
      else next.push({ rows: [{ o: ln.o, r, k }], last: r }); }
    for (const s of open) if (!next.includes(s)) done.push(s);
    open.length = 0; open.push(...next);
  });
  done.push(...open);
  return done.filter(s => s.rows.length);
}
const pt = (sc, o, t) => [o * sc.nrm[0] + t * sc.dir[0], o * sc.nrm[1] + t * sc.dir[1]];
// the angle whose lines cross the shape shortest (for satin: stitches go across the stroke)
function crossAngle(mask, W, H, box, stepPx) {
  let best = 0, bl = Infinity;
  for (let a = 0; a < 180; a += 15) { const sc = scan(mask, W, H, box, a, stepPx * 4, 1); let n = 0, s = 0; for (const l of sc.lines) for (const r of l.runs) { s += r[1] - r[0]; n++; } const mean = n ? s / n : Infinity; if (mean < bl - .01) { bl = mean; best = a; } }
  return best;
}

// ---- turning satin: the stroke's centre line, and stitches square to it as it curves ----
// the shape thinned to a line one pixel wide (Zhang-Suen), on the distance grid's box (an empty ring round it)
function thin({ d, w }) {
  const m = new Uint8Array(d.length); let list = []; for (let i = 0; i < d.length; i++) if (d[i]) { m[i] = 1; list.push(i); }
  const del = []; let changed = true;
  while (changed) {
    changed = false;
    for (let pass = 0; pass < 2; pass++) {
      del.length = 0;
      for (const i of list) {
        if (!m[i]) continue; const n = [m[i - w], m[i - w + 1], m[i + 1], m[i + w + 1], m[i + w], m[i + w - 1], m[i - 1], m[i - w - 1]];
        let b = 0, a = 0; for (let k = 0; k < 8; k++) { b += n[k]; if (!n[k] && n[(k + 1) % 8]) a++; }
        if (b < 2 || b > 6 || a !== 1) continue;
        if (pass ? n[0] && n[2] && n[6] || n[0] && n[4] && n[6] : n[0] && n[2] && n[4] || n[2] && n[4] && n[6]) continue;
        del.push(i);
      }
      for (const i of del) m[i] = 0; if (del.length) changed = true;
    }
    list = list.filter(i => m[i]);
  }
  return { m, list };
}
// the centre line as columns: the skeleton traced into branches between its ends and junctions, short spurs pruned, and at each junction the
// branches that run on straight through it joined. → [{ pts: [[x, y]] px on the shape's grid, closed, cut: [start, end] (ends at a junction
// another column covers, trimmed back by its half width), free: [start, end] (a stroke end, run on to the edge) }]
function centreLines(dt) {
  const { d, w } = dt, { m, list } = thin(dt), N8 = [-w, -w + 1, 1, w + 1, w, w - 1, -1, -w - 1];
  const cross = i => { let a = 0; for (let k = 0; k < 8; k++) if (!m[i + N8[k]] && m[i + N8[(k + 1) % 8]]) a++; return a; };
  const node = new Int32Array(m.length).fill(-1), nodes = [];
  for (const i of list) { if (node[i] >= 0 || cross(i) === 2) continue; const id = nodes.length, px = [i], st = [i]; node[i] = id; // a cluster of junction (or end) pixels
    while (st.length) { const p = st.pop(); for (const o of N8) { const q = p + o; if (m[q] && node[q] < 0 && cross(q) !== 2) { node[q] = id; px.push(q); st.push(q); } } }
    nodes.push({ px, r: Math.max(...px.map(p => d[p])) }); }
  const seen = new Uint8Array(m.length), edges = [];
  const walk = (from, s) => { const pts = [from, s]; seen[s] = 1; let p = s, prev = from;
    for (;;) { if (node[p] >= 0) return { a: node[from], b: node[p], pts };
      let nx = -1; for (const k of [0, 2, 4, 6, 1, 3, 5, 7]) { const q = p + N8[k]; if (q === prev || !m[q]) continue; if (node[q] >= 0 && node[q] !== node[from]) { nx = q; break; } if (node[q] >= 0 && pts.length > 3) { nx = q; break; } if (!seen[q] && node[q] < 0 && nx < 0) nx = q; }
      if (nx < 0) return { a: node[from], b: -1, pts }; if (node[nx] < 0) seen[nx] = 1; pts.push(nx); prev = p; p = nx; } };
  nodes.forEach(nd => { for (const p of nd.px) for (const o of N8) { const q = p + o; if (m[q] && node[q] < 0 && !seen[q]) edges.push(walk(p, q)); } });
  for (const i of list) if (!seen[i] && node[i] < 0) { seen[i] = 1; const e = walk(i, i); e.pts.shift(); e.loop = true; edges.push(e); } // a ring: no ends at all
  const ok = edges.filter(e => e.pts.length > 2 && e.b >= 0 || e.loop && e.pts.length > 8);
  // prune spurs: a branch from a loose end to a junction no longer than the stroke is deep there
  for (let round = 0; round < 3; round++) {
    const deg = new Int32Array(nodes.length); for (const e of ok) { if (e.loop) continue; deg[e.a]++; deg[e.b]++; }
    const cut = ok.filter(e => !e.loop && e.a !== e.b && (deg[e.a] === 1 && deg[e.b] >= 3 || deg[e.b] === 1 && deg[e.a] >= 3) && e.pts.length < 1.6 * nodes[deg[e.a] === 1 ? e.b : e.a].r + 3);
    if (!cut.length) break; for (const e of cut) ok.splice(ok.indexOf(e), 1);
  }
  const deg = new Int32Array(nodes.length); for (const e of ok) if (!e.loop) { deg[e.a]++; deg[e.b]++; } // a node left with one branch is a stroke end
  // join branches through each node: two always; at a junction the pairs that run on nearly straight
  const xy = i => [(i % w) + dt.x0 + .5, Math.floor(i / w) + dt.y0 + .5], ends = new Map(); // node → [{ e, at: 0 | 1, dir }]
  ok.forEach(e => { if (e.loop) return; const P = e.pts.map(xy); e.P = P; const k = Math.min(P.length - 1, Math.max(2, Math.round(nodes[e.a].r * 1.5)));
    for (const [at, nd, a, b] of [[0, e.a, P[0], P[k]], [1, e.b, P.at(-1), P.at(-1 - k)]]) { const v = [b[0] - a[0], b[1] - a[1]], L = Math.hypot(...v) || 1; if (!ends.has(nd)) ends.set(nd, []); ends.get(nd).push({ e, at, dir: [v[0] / L, v[1] / L] }); } });
  const link = new Map(), key = (e, at) => `${ok.indexOf(e)}:${at}`;
  for (const [nd, es] of ends) {
    const pairs = []; for (let i = 0; i < es.length; i++) for (let j = i + 1; j < es.length; j++) pairs.push([es[i].dir[0] * es[j].dir[0] + es[i].dir[1] * es[j].dir[1], i, j]);
    pairs.sort((a, b) => a[0] - b[0]); const used = new Set();
    for (const [dot, i, j] of pairs) if (!used.has(i) && !used.has(j) && (!used.size || dot < -.6)) { used.add(i); used.add(j); link.set(key(es[i].e, es[i].at), es[j]); link.set(key(es[j].e, es[j].at), es[i]); }
    es.forEach((x, i) => { if (!used.has(i)) x.e[x.at ? 'cutB' : 'cutA'] = es.length > 1 ? nodes[nd].r : 0; });
  }
  const out = [], done = new Set();
  for (const e of ok) {
    if (done.has(e)) continue;
    if (e.loop) { done.add(e); out.push({ pts: e.pts.map(xy), closed: true, cut: [0, 0], free: [false, false], joins: [] }); continue; }
    // run back to the start of the chain, then forward along it
    let cur = { e, at: 0 }; for (let g = 0; g < ok.length; g++) { const nx = link.get(key(cur.e, cur.at)); if (!nx || nx.e === e) break; cur = { e: nx.e, at: 1 - nx.at }; }
    const chain = []; let c = { e: cur.e, at: cur.at }, closed = false;
    for (let g = 0; g <= ok.length; g++) { done.add(c.e); chain.push(c); const nx = link.get(key(c.e, 1 - c.at)); if (!nx) break; if (nx.e === chain[0].e && nx.at === chain[0].at) { closed = true; break; } if (done.has(nx.e)) break; c = { e: nx.e, at: nx.at }; }
    const pts = []; for (const { e: q, at } of chain) { const P = at ? q.P.slice().reverse() : q.P; pts.push(...(pts.length ? P.slice(1) : P)); }
    const f = chain[0], l = chain.at(-1), s = f.at ? 'B' : 'A', t = l.at ? 'A' : 'B';
    const joins = [...new Set(chain.flatMap(({ e: q }) => [q.a, q.b]))].filter(nd => deg[nd] >= 3).map(nd => ({ p: xy(nodes[nd].px[0]), r: nodes[nd].r })); // the junctions it runs through or stops at
    out.push({ pts, closed, cut: [f.e['cut' + s] || 0, l.e['cut' + t] || 0], free: [!closed && deg[f.at ? f.e.b : f.e.a] === 1, !closed && deg[l.at ? l.e.a : l.e.b] === 1], joins });
  }
  return out;
}
// a column cut where its centre line turns a sharp corner (over ~55° within the stroke's depth): the piece before runs on to the corner's
// outer edge and the piece after starts at its side, the way a digitiser butts two columns at a square corner instead of fanning round it
function corners(cl, depth) {
  const P = cl.pts, n = P.length, cyc = cl.closed, at = i => P[cyc ? (i % n + n) % n : Math.max(0, Math.min(n - 1, i))], ang = new Float32Array(n);
  for (let i = 0; i < n; i++) { const k = Math.max(3, Math.round(depth(P[i]))); if (!cyc && (i < k || i > n - 1 - k)) continue; const a = at(i - k), b = P[i], c = at(i + k);
    const u = [b[0] - a[0], b[1] - a[1]], v = [c[0] - b[0], c[1] - b[1]]; ang[i] = Math.acos(Math.max(-1, Math.min(1, (u[0] * v[0] + u[1] * v[1]) / (Math.hypot(...u) * Math.hypot(...v) || 1)))); }
  const cuts = []; for (let i = 0; i < n; i++) { if (ang[i] < .96) continue; let j = i; while (j + 1 < n && ang[j + 1] >= .96) j++; let best = i; for (let q = i; q <= j; q++) if (ang[q] > ang[best]) best = q; cuts.push(best); i = j; }
  if (!cuts.length) return [cl];
  const out = [], seq = cyc ? [...cuts, cuts[0] + n] : [0, ...cuts, n - 1];
  for (let c = 0; c < seq.length - 1; c++) { const pts = []; for (let i = seq[c]; i <= seq[c + 1]; i++) pts.push(at(i));
    const atCorner = cyc || c > 0; // the piece before runs on through the corner square; this one starts at its edge, so the corner is sewn once
    out.push({ pts, closed: false, cut: [atCorner ? depth(pts[0]) : cl.cut[0], !cyc && c === seq.length - 2 ? cl.cut[1] : 0], free: [!atCorner && cl.free[0], cyc || c < seq.length - 2 || cl.free[1]], joins: cl.joins }); }
  return out;
}
// one column of turning satin as needle points (px): its centre line smoothed and walked, at each step a ray out to either edge along the
// normal, a row each time an edge has moved on by `step`; the needle alternates edges. With the underlay, a walk along the centre line first
// and the satin back over it. → { pts, nu (the underlay's points, first) } or null
function turningColumn(cl, inside, depth, { step, pullPx, widenPx = 0, under = null, probePx = 1.5, splitPx, underlay, walkPx, gapPx, easePx = step * 4 }) {
  let P = cl.pts; if (P.length < 3) return null;
  const n0 = P.length, cyc = cl.closed, r = Math.max(2, Math.round(Math.min(12, depth(P[n0 >> 1]) * .7))), fs = step / 3;
  for (let pass = 0; pass < 2; pass++) P = P.map((_, i) => { let sx = 0, sy = 0, c = 0; const k = cyc ? r : Math.min(r, i, n0 - 1 - i); for (let j = -k; j <= k; j++) { const q = P[cyc ? (i + j + n0) % n0 : i + j]; sx += q[0]; sy += q[1]; c++; } return [sx / c, sy / c]; });
  if (cyc) P = [...P, P[0]];
  // resampled finely by length, trimmed back where another column covers the junction; a thinned line bends off toward a corner in its last
  // half-width before a stroke end, so that part is dropped and the column runs on straight to the edge (below)
  const acc = [0]; for (let i = 1; i < P.length; i++) acc.push(acc[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
  const total = acc.at(-1), hw = Math.min(depth(P[n0 >> 1]) * 1.25, total * .3), s0 = cl.cut[0] * .8 + (cl.free[0] ? hw : 0), s1 = total - cl.cut[1] * .8 - (cl.free[1] ? hw : 0); if (s1 - s0 < step * 3) return null;
  const C = []; for (let s = s0, j = 0; s <= s1 + 1e-6; s += fs) { while (j < P.length - 2 && acc[j + 1] < s) j++; const u = (s - acc[j]) / (acc[j + 1] - acc[j] || 1); C.push([P[j][0] + (P[j + 1][0] - P[j][0]) * u, P[j][1] + (P[j + 1][1] - P[j][1]) * u]); }
  if (cyc) while (C.length > 2 && Math.hypot(C.at(-1)[0] - C[0][0], C.at(-1)[1] - C[0][1]) < fs * .9) C.pop();
  const n = C.length, kt = Math.max(1, Math.round(r / fs)), at = i => C[cyc ? (i + n) % n : Math.max(0, Math.min(n - 1, i))];
  const T = C.map((_, i) => { const a = at(i - kt), b = at(i + kt), L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / L, (b[1] - a[1]) / L]; });
  // from the centre out to either edge along the normal, no further than the stroke is deep there (so a ray does not run off along a join)
  const ray = (c, v, cap) => { let t = 0; while (t < cap && inside(c[0] + v[0] * (t + .5), c[1] + v[1] * (t + .5))) t += .5; return t; };
  const cast = (c, t, cap) => { const nv = [-t[1], t[0]], dc = 1.5 * depth(c) + 2; return [ray(c, nv, cap ? cap[0] : dc), ray(c, [-nv[0], -nv[1]], cap ? cap[1] : dc)]; };
  const AB = C.map((c, i) => cast(c, T[i])), med = k => { const v = AB.map(q => q[k]).sort((a, b) => a - b); return v[v.length >> 1] * 1.15 + 1; }, cap = [med(0), med(1)];
  // where it crosses or meets another column the column keeps its own width (a ray there would run off along the other stroke)
  for (const jn of cl.joins) for (let i = 0; i < n; i++) if (Math.hypot(C[i][0] - jn.p[0], C[i][1] - jn.p[1]) < jn.r * 2 + 2) AB[i] = cast(C[i], T[i], cap);
  // a stroke end (or a corner the column was cut at): the centre line runs on to the edge, the column keeping its own width there too. The
  // far end first, so the near end's indexes still hold
  for (const [k, end] of [[1, n - 1], [0, 0]]) { if (cyc || !cl.free[k]) continue; const t = T[end], sg = k ? 1 : -1, ext = [], near = depth(C[end]) * 1.2;
    for (let i = 0; i < n; i++) { const j = k ? n - 1 - i : i; if (Math.hypot(C[j][0] - C[end][0], C[j][1] - C[end][1]) > near) break; AB[j] = cast(C[j], T[j], cap); }
    for (let s = fs; s < 60; s += fs) { const q = [C[end][0] + t[0] * s * sg, C[end][1] + t[1] * s * sg]; if (!inside(q[0], q[1])) break; ext.push(q); }
    const ab = ext.map(q => cast(q, t, cap));
    if (k) { C.push(...ext); T.push(...ext.map(() => t)); AB.push(...ab); } else { C.unshift(...ext.reverse()); T.unshift(...ext.map(() => t)); AB.unshift(...ab.reverse()); } }
  // the edges eased along the column (the shape's edge is a staircase of pixels), then the rows: the next one where either edge has moved on
  // by the satin spacing, so the outside of a curve is as dense as a straight column
  // over about 0.8 mm each way: a median first, so a nick in the artwork's edge does not pull the column in, then a mean, so the edge runs smooth
  const N = C.length, kw = Math.max(4, Math.round(easePx / fs)), win = (arr, i, f) => { const v = []; for (let j = -kw; j <= kw; j++) { const q = arr[cyc ? (i + j + N) % N : i + j]; if (q) v.push(f(q)); } return v; };
  const mdAB = AB.map((_, i) => [0, 1].map(k => { const v = win(AB, i, q => q[k]).sort((x, y) => x - y); return v[v.length >> 1]; }));
  const sm = mdAB.map((_, i) => [0, 1].map(k => { const v = win(mdAB, i, q => q[k]); return v.reduce((x, y) => x + y, 0) / v.length; }));
  const edges = [], mix = (p, q, f) => [p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f], adv = (e, k) => Math.max(Math.hypot(e.L[0] - k.L[0], e.L[1] - k.L[1]), Math.hypot(e.R[0] - k.R[0], e.R[1] - k.R[1]));
  let kept = null, pv = null;
  for (let i = 0; i < N; i++) { const c = C[i], nv = [-T[i][1], T[i][0]], [a, b] = sm[i]; if (a + b < 1) continue;
    // no pull on a side whose neighbour is sewn first (it already reaches under this edge): only the widening of a thin column
    const pa = under && under(c[0] + nv[0] * (a + probePx), c[1] + nv[1] * (a + probePx)) ? widenPx : pullPx, pb = under && under(c[0] - nv[0] * (b + probePx), c[1] - nv[1] * (b + probePx)) ? widenPx : pullPx;
    const e = { c, t: T[i], L: [c[0] + nv[0] * (a + pa), c[1] + nv[1] * (a + pa)], R: [c[0] - nv[0] * (b + pb), c[1] - nv[1] * (b + pb)] };
    if (!kept) { edges.push(kept = pv = e); continue; }
    // a row exactly the spacing on: between this sample and the one before
    while (adv(e, kept) >= step) { const a0 = adv(pv, kept), f = Math.max(0, Math.min(1, (step - a0) / (adv(e, kept) - a0 || 1))), r = { c: mix(pv.c, e.c, f), t: e.t, L: mix(pv.L, e.L, f), R: mix(pv.R, e.R, f) }; edges.push(kept = pv = r); }
    pv = e; }
  if (pv !== kept && adv(pv, kept) > step * .4) edges.push(pv);
  if (edges.length < 3) return null;
  const pts = [];
  if (underlay) { const u = [edges[0].c]; let s = 0; for (let i = 1; i < edges.length; i++) { s += Math.hypot(edges[i].c[0] - edges[i - 1].c[0], edges[i].c[1] - edges[i - 1].c[1]); if (s >= walkPx || i === edges.length - 1) { u.push(edges[i].c); s = 0; } } pts.push(...u); pts.nu = u.length; edges.reverse(); }
  // the zig-zag; on the inside of a turn a needle point that would not move on by `gapPx` from the last one on that edge is pulled in halfway
  // (a short stitch), so the inside does not bunch
  const last = [null, null], sg = underlay ? -1 : 1; let prev = null;
  edges.forEach((e, k) => {
    const side = k % 2, q = side ? e.R : e.L, lp = last[side]; let p = q;
    if (lp && sg * ((q[0] - lp[0]) * e.t[0] + (q[1] - lp[1]) * e.t[1]) < gapPx) p = [e.c[0] + (q[0] - e.c[0]) * .5, e.c[1] + (q[1] - e.c[1]) * .5];
    else last[side] = q;
    if (prev) { const L = Math.hypot(p[0] - prev[0], p[1] - prev[1]); if (L > splitPx) { const m = Math.ceil(L / splitPx); for (const f of splitAt(m, side)) pts.push([prev[0] + (p[0] - prev[0]) * f, prev[1] + (p[1] - prev[1]) * f]); } }
    pts.push(p); prev = p;
  });
  return { pts, nu: pts.nu || 0 };
}
// a shape's turning satin as parts, or null when the centre line cannot be traced or the result covers the shape worse than one angle would
function turning(dt, opts, oneAngle) {
  const { d, w, h, x0, y0 } = dt, li = (x, y) => { const xi = Math.floor(x) - x0, yi = Math.floor(y) - y0; return xi >= 0 && yi >= 0 && xi < w && yi < h ? yi * w + xi : -1; };
  const inside = (x, y) => { const i = li(x, y); return i >= 0 && d[i] > 0; }, depth = q => { const i = li(q[0], q[1]); return i >= 0 ? d[i] : 0; };
  const cols = []; let longest = 0;
  for (const cl of centreLines(dt).flatMap(q => corners(q, depth))) {
    const col = turningColumn(cl, inside, depth, opts); if (!col) continue;
    for (let i = Math.max(1, col.nu); i < col.pts.length; i++) longest = Math.max(longest, Math.hypot(col.pts[i][0] - col.pts[i - 1][0], col.pts[i][1] - col.pts[i - 1][1]));
    // its width: the middle length of its stitches across
    const L = []; for (let i = col.nu + 1; i < col.pts.length; i++) L.push(Math.hypot(col.pts[i][0] - col.pts[i - 1][0], col.pts[i][1] - col.pts[i - 1][1])); L.sort((a, b) => a - b);
    cols.push({ ...col, width: L.length ? L[L.length >> 1] : 0 });
  }
  if (!cols.length || longest >= oneAngle) return null;
  // where two columns of the shape cross (a band over the fine rules that run across it), the wider is sewn through and the other stops
  // at its edges, as a digitiser butts a line into the band it passes under: the stitches of a later column that would land on an earlier
  // one are left out, and what is left of it is sewn in pieces. Both sewn through laid two satins across each other at two angles, a
  // ragged knot of thread at every crossing
  cols.sort((a, b) => b.width - a.width);
  const laid = new Uint8Array(w * h), parts = [];
  const lay = (a, b) => { const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1])) + 1; for (let j = 0; j <= n; j++) { const x = a[0] + (b[0] - a[0]) * j / n, y = a[1] + (b[1] - a[1]) * j / n; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const k = li(x + dx, y + dy); if (k >= 0) laid[k] = 1; } } };
  const onLaid = (a, b) => { let hit = 0, n = 0; for (let j = 1; j < 4; j++) { const k = li(a[0] + (b[0] - a[0]) * j / 4, a[1] + (b[1] - a[1]) * j / 4); n++; if (k >= 0 && laid[k]) hit++; } return hit >= 2; };
  for (const col of cols) {
    const keep = []; let run = []; const T = col.pts.slice(col.nu);
    for (let i = 1; i < T.length; i++) { if (onLaid(T[i - 1], T[i])) { if (run.length > 3) keep.push(run); run = []; } else { if (!run.length) run.push(T[i - 1]); run.push(T[i]); } }
    if (run.length > 3) keep.push(run);
    if (keep.length === 1 && keep[0].length === T.length) { const pts = col.pts; pts.nu = col.nu; parts.push({ pts, under: false, rev: !col.nu, nu: col.nu }); }
    else { if (col.nu > 1) parts.push({ pts: col.pts.slice(0, col.nu), under: true, rev: true }); for (const pts of keep) parts.push({ pts, under: false, rev: true, nu: 0 }); }
    for (let i = 1; i < T.length; i++) lay(T[i - 1], T[i]);
  }
  // the stitches must cover the shape: each laid as thread 0.4 mm wide over the shape's grid
  const cov = new Uint8Array(d.length), rad = Math.max(1, opts.step);
  for (const { pts, nu } of parts) for (let i = Math.max(1, nu); i < pts.length; i++) { const a = pts[i - 1], b = pts[i], n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1])) + 1;
    for (let j = 0; j <= n; j++) { const x = a[0] + (b[0] - a[0]) * j / n, y = a[1] + (b[1] - a[1]) * j / n; for (let dy = -rad; dy <= rad; dy++) for (let dx = -rad; dx <= rad; dx++) { const k = li(x + dx, y + dy); if (k >= 0) cov[k] = 1; } } }
  let all = 0, hit = 0; for (let i = 0; i < d.length; i++) if (d[i]) { all++; hit += cov[i]; }
  return hit >= all * .97 ? parts : null;
}

// ---- stitches for one shape, as needle points (px, not yet 0.1 mm) ----
// a fill section: rows back and forth, needle points on a staggered grid so neighbouring rows interlock
// an edge run: a running stitch just inside a fill section's outline, sewn first (with the tatami underlay), so the fill's row ends land on a
// laid edge and the outline sews crisp instead of stepped, the way a digitiser lays an edge walk under every fill
function edgeRun(sec, sc, { insetPx, lenPx, maxStep = Infinity }) {
  const rows = sec.rows.filter(r => r.r[1] - r.r[0] > insetPx * 2.5); if (rows.length < 3) return [];
  // the run along a line of points: a stitch every lenPx and at each corner, none longer than lenPx
  const walk = line => {
    const out = [line[0]]; let acc = 0;
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1], b = line[i], c = line[i + 1]; acc += Math.hypot(b[0] - a[0], b[1] - a[1]);
      const turn = c ? Math.abs(Math.atan2(c[1] - b[1], c[0] - b[0]) - Math.atan2(b[1] - a[1], b[0] - a[0])) : 0, corner = turn > .5 && turn < 2 * Math.PI - .5;
      if (acc >= lenPx || corner || i === line.length - 1) { out.push(b); acc = 0; }
    }
    const even = [out[0]]; for (let i = 1; i < out.length; i++) { const a = out[i - 1], b = out[i], n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / lenPx); for (let k = 1; k <= n; k++) even.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]); }
    return even;
  };
  // a section that carries on past a split has row ends that jump on a side: the run is cut there into pieces along each side, where one
  // loop would cut across the hole or the notch between them, on top of bare cloth
  const jump = k => Math.abs(rows[k].r[0] - rows[k - 1].r[0]) > maxStep || Math.abs(rows[k].r[1] - rows[k - 1].r[1]) > maxStep;
  if (!rows.some((_, k) => k && jump(k))) { const loop = [...rows.map(r => pt(sc, r.o, r.r[0] + insetPx)), ...rows.slice().reverse().map(r => pt(sc, r.o, r.r[1] - insetPx))]; loop.push(loop[0]); return [walk(loop)]; }
  const pieces = [];
  for (const side of [0, 1]) { let cur = [];
    rows.forEach((r, k) => { if (k && Math.abs(r.r[side] - rows[k - 1].r[side]) > maxStep) { if (cur.length > 2) pieces.push(walk(cur)); cur = []; } cur.push(pt(sc, r.o, r.r[side] + (side ? -insetPx : insetPx))); });
    if (cur.length > 2) pieces.push(walk(cur)); }
  return pieces;
}
function fillSection(sec, sc, { lenPx, pullPx, inset = 0, under = null }) {
  const pts = [], reach = (o, t, d) => (under && under(...pt(sc, o, t + d * 1.5)) ? 0 : pullPx); // no pull into a neighbour sewn first
  sec.rows.forEach((row, k) => {
    let [a, b] = row.r; a -= reach(row.o, a, -1) - inset; b += reach(row.o, b, 1) - inset; if (b - a < 1) return;
    // back and forth within the section. The needle points are staggered row to row by the golden ratio (each row's offset as far as can be
    // from those before it), not in a repeating 1/3 step that lines the points up into visible diagonals, and keyed to the row's own line
    // across the whole shape (row.k), so two sections of one shape carry one pattern and no seam shows where they meet
    const fwd = k % 2 === 0, off = (((row.k ?? k) * .6180339887) % 1) * lenPx, xs = [a];
    for (let g = Math.ceil((a - off) / lenPx) * lenPx + off; g < b; g += lenPx) if (g > a + lenPx * .3 && g < b - lenPx * .3) xs.push(g);
    xs.push(b); if (!fwd) xs.reverse(); for (const t of xs) pts.push(pt(sc, row.o, t));
  });
  return pts;
}
// where a stitch split into n pieces is cut (fractions along it): at 1/n, 2/n … or, on alternate rows, at the half points between them
const splitAt = (n, odd) => (odd ? Array.from({ length: n }, (_, i) => (i + .5) / n) : Array.from({ length: n - 1 }, (_, i) => (i + 1) / n));
// a satin section: the needle crosses the column from edge to edge, alternating sides; a stitch longer than the split length is split
function satinSection(sec, sc, { pullPx, widenPx = 0, under = null, splitPx, underlay, walkPx }) {
  const reach = (o, t, d) => (under && under(...pt(sc, o, t + d * 1.5)) ? widenPx : pullPx); // no pull into a neighbour sewn first
  const pts = [], rows = sec.rows;
  if (underlay && rows.length > 2) { // centre walk to the far end first, then the satin comes back over it
    const mids = rows.map(r => pt(sc, r.o, (r.r[0] + r.r[1]) / 2)), u = [mids[0]]; let acc = 0;
    for (let i = 1; i < mids.length; i++) { acc += Math.hypot(mids[i][0] - mids[i - 1][0], mids[i][1] - mids[i - 1][1]); if (acc >= walkPx || i === mids.length - 1) { u.push(mids[i]); acc = 0; } }
    pts.push(...u); pts.nu = u.length; rows.reverse();
  }
  rows.forEach((row, k) => {
    const a = row.r[0] - reach(row.o, row.r[0], -1), b = row.r[1] + reach(row.o, row.r[1], 1), from = k % 2 ? b : a, to = k % 2 ? a : b, L = Math.abs(to - from);
    pts.push(pt(sc, row.o, from));
    // split stitches staggered row to row like brickwork: every other row splits at the half points (one piece more), so no piece is longer
    // than the split length (shifting the splits by half a piece had made one piece in two rows half as long again: 9 mm floats)
    if (L > splitPx) { const n = Math.ceil(L / splitPx); for (const f of splitAt(n, k % 2)) pts.push(pt(sc, row.o, from + (to - from) * f)); }
    pts.push(pt(sc, row.o, to));
  });
  return pts;
}

// → the design
// the clear margin round artwork on a transparent ground is not part of the design: cut away (to a 1% border), so the width set is the
// artwork's own and the hoop is chosen for what is sewn. A PNG saved square round a wide logo had measured 11 × 11 in for 11 × 5 in of
// thread. Cut where artwork comes into the embroidery routes, so the stitches, the review (which lays them back over the artwork) and the
// redraws all work on the same picture
const trimmed = new WeakMap();
export async function trimClear(png) {
  if (!Buffer.isBuffer(png)) return png; if (trimmed.has(png)) return trimmed.get(png);
  let out = png;
  try {
    const meta = await sharp(png).metadata();
    if (meta.hasAlpha && meta.width && meta.height) {
      const { data, info } = await sharp(png).ensureAlpha().extractChannel(3).raw().toBuffer({ resolveWithObject: true }), W = info.width, H = info.height;
      let x0 = W, y0 = H, x1 = -1, y1 = -1; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (data[y * W + x] > 24) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      if (x1 >= x0) { const pad = Math.round(Math.max(W, H) * .01), l = Math.max(0, x0 - pad), t = Math.max(0, y0 - pad), w = Math.min(W, x1 + pad + 1) - l, h = Math.min(H, y1 + pad + 1) - t;
        if (w * h < W * H * .96) out = await sharp(png).extract({ left: l, top: t, width: w, height: h }).png().toBuffer(); }
    }
  } catch { out = png; }
  trimmed.set(png, out); return out;
}
export async function digitize(png, opts = {}) {
  const o = { ...DIGITIZE_DEFAULTS, ...Object.fromEntries(Object.entries(opts).filter(([, v]) => v !== undefined && v !== null && v !== '')) };
  // unless a number is set, as many thread colours as read at the size (the review's own limit): the nearest colours join first
  if (!(Number(opts.maxThreads) > 0)) o.maxThreads = threadsFor(o.widthIn);
  const meta = await sharp(png).metadata(), wMm = Math.max(10, Math.min(16 * 25.4, o.widthIn * 25.4)), hMm = wMm * (meta.height || 1) / (meta.width || 1);
  const pxMm = Math.max(.1, wMm / 2400), W = Math.max(8, Math.round(wMm / pxMm)), H = Math.max(8, Math.round(hMm / pxMm)), mmPx = 1 / pxMm;
  const { data } = await sharp(png).ensureAlpha().resize(W, H, { fit: 'fill' }).raw().toBuffer({ resolveWithObject: true });
  const sep = separate(data, W, H, { max: o.maxThreads, garment: o.garment, softPx: 2 });
  // per-thread edits: a thread left out is unsewn like a knockout; a thread sewn as another one already in the design joins it; any other
  // colour recolours the thread (the same shapes in a different thread)
  if (o.inkMap) { const idx = new Map(sep.inks.map((k, i) => [String(k.hex).toLowerCase(), i]));
    for (const [from, to] of Object.entries(o.inkMap)) { const i = idx.get(from); if (i === undefined) continue; const ink = sep.inks[i];
      if (to === 'skip') { ink.knockout = true; ink.skipped = true; continue; }
      const j = idx.get(to); if (j !== undefined && j !== i) { for (let p = 0; p < W * H; p++) if (sep.hard[p] === i) sep.hard[p] = j; } else { ink.hex = to; ink.rgb = [1, 3, 5].map(k => parseInt(to.slice(k, k + 2), 16)); } } }
  const hard = sep.hard; for (let p = 0; p < W * H; p++) if (hard[p] >= 0 && sep.inks[hard[p]].knockout) hard[p] = -1;
  const lines = o.smoothMm && o.keepLines !== false ? thinLines(hard, W, H, .5 * mmPx, 5 * mmPx) : [];
  smoothLabels(hard, W, H, Math.round((o.smoothMm || 0) * mmPx));
  despeck(hard, W, H, Math.round((o.smoothMm ? 1.5 : .6) * mmPx * mmPx)); // with the clean-up on, specks of distress and grain under 1.5 mm² go too
  if (o.smoothMm) desliver(hard, W, H, .45 * mmPx, 50 * mmPx * mmPx);
  // long thin lines drawn on purpose come back (thinLines), their small breaks (where a scanned or anti-aliased line fades) closed up
  // over about 0.3 mm, so a cloud's outline sews as one line round it, not as short fuzzy dashes
  if (lines.length) { const byC = new Map(); for (const [p, c] of lines) { if (!byC.has(c)) byC.set(c, new Uint8Array(W * H)); byC.get(c)[p] = 1; }
    const r = Math.max(1, Math.round(.3 * mmPx));
    for (const [c, m] of byC) { const shut = closeMask(m, W, H, r); for (let p = 0; p < W * H; p++) if (shut[p] && (m[p] || hard[p] < 0 || hard[p] !== c)) hard[p] = c; } }
  // shapes too wide for satin lose their thin strokes to satin parts of their own (splitStrokes); `strokes: false` turns that off
  const regs = regionsOf(hard, W, H).flatMap(r => o.strokes !== false && widthOf(r, W).width * pxMm > o.satinMaxMm ? splitStrokes(r, W, o.satinMaxMm / 2 * mmPx, mmPx, Math.min(3, o.satinMaxMm / 2) * mmPx) : [r]), area = new Array(sep.inks.length).fill(0), label = new Int32Array(W * H).fill(-1);
  regs.forEach((r, i) => { area[r.c] += r.n; for (const p of r.px) label[p] = i; });
  const order = sep.inks.map((_, j) => j).filter(j => area[j] > 0).sort((a, b) => area[b] - area[a]);
  const mask = new Uint8Array(W * H), objects = [];
  // outlines last: a thin satin (up to 3 mm) that borders a colour sewn after its own is held back and sewn at the end, over that colour, as
  // a digitiser sews outlines last: the other colour's row ends tuck under it instead of showing on top of it as a ragged edge. An outline
  // lies between two areas, so between 15% and 85% of its edge meets the later colour. It costs a colour change, so it is done only where
  // it covers something. Decided before the stitches, so each shape knows which of its neighbours are sewn before it (below)
  const rank = new Map(order.map((c, i) => [c, i])), lateR = new Set();
  if (o.outlinesLast !== false) regs.forEach((r, rid) => { const wmm = Math.round(widthOf(r, W).width * pxMm * 10) / 10; if (wmm > 3 || wmm > o.satinMaxMm) return;
    let edge = 0, over = 0; for (const p of r.px) { const x = p % W; for (const q of [x > 0 ? p - 1 : -1, x < W - 1 ? p + 1 : -1, p - W, p + W]) { if (q < 0 || q >= W * H) continue; const l = label[q]; if (l === rid) continue; edge++; if (l >= 0 && rank.get(regs[l].c) > rank.get(r.c)) over++; } }
    if (edge && over >= edge * .15 && over <= edge * .85) lateR.add(rid); }); // all round one later colour is a counter (the hole in an O), not an outline
  // pull compensation on one side of a shared edge only: the shape sewn first reaches under its neighbour by the pull, and the one sewn over
  // it stops at the edge, as a digitiser overlaps two shapes once. Both reaching into each other doubled the overlap, and with each edge's
  // needle holes in it the thread built up four and five deep along every edge where two colours meet
  const sewRank = rid => (lateR.has(rid) ? order.length : 0) + rank.get(regs[rid].c);
  const sewnBefore = rid => (x, y) => { const xi = Math.floor(x), yi = Math.floor(y); if (xi < 0 || yi < 0 || xi >= W || yi >= H) return false; const l = label[yi * W + xi]; return l >= 0 && l !== rid && regs[l].c !== regs[rid].c && sewRank(l) < sewRank(rid); };
  const sewRegion = (r, c, rid) => {
    const under = sewnBefore(rid);
    for (const p of r.px) mask[p] = 1;
    const { width, box, dt } = widthOf(r, W), widthMm = width * pxMm; let satin = widthMm <= o.satinMaxMm;
    // a column thinner than the smallest a satin holds (1 mm) is sewn that wide, as a digitiser sets a minimum column width: the stitches
    // reach past both edges by the difference, so a thin outline or line holds in the cloth without making the whole design bigger
    const widen = satin && o.minColumnMm > widthMm ? (o.minColumnMm - widthMm) / 2 : 0, pullC = o.pullMm + widen;
    const shape = { rid, colour: c, kind: satin ? 'satin' : 'fill', widthMm: Math.round(widthMm * 10) / 10, sewnMm: Math.round((widthMm + 2 * widen) * 10) / 10, areaMm2: Math.round(r.n * pxMm * pxMm), box: [box[0], box[1], box[2] + 1, box[3] + 1].map((v, k) => Math.round((v - (k % 2 ? H : W) / 2) * pxMm * 10)), pbox: box, parts: [] };
    if (satin) {
      // auto spacing, as digitising software sets it: a narrow column sews more open (its short stitches cover and they bunch when packed),
      // half as open again at 1 mm and under, easing to the set spacing at 4 mm
      const sw = widthMm + 2 * widen, spMm = o.satinSpacingMm * (1 + .5 * Math.min(1, Math.max(0, (4 - sw) / 3)));
      const ang = crossAngle(mask, W, H, box, spMm * mmPx), sc = scan(mask, W, H, box, ang, spMm * mmPx, .5, .3 * mmPx);
      // one angle serves a straight stroke; where its rows run along the stroke (a curve, a ring) the satin turns with the stroke instead
      let longest = 0; for (const l of sc.lines) for (const q of l.runs) longest = Math.max(longest, q[1] - q[0]);
      const turn = longest > 1.5 * width + 2 && turning(dt, { step: spMm * mmPx, pullPx: pullC * mmPx, widenPx: widen * mmPx, under, probePx: 1.5, splitPx: o.splitMm * mmPx, underlay: o.underlay && widthMm > 1.2, walkPx: 2 * mmPx, gapPx: (o.shortMm ?? .15) * mmPx, easePx: (o.smoothMm ? .8 : .27) * mmPx }, longest);
      // a curved stroke the satin cannot turn with, whose rows at one angle run on past the split length along it, sews as fill: long
      // floats (or a column split along its length) snag, and a fill follows the curve
      // a shape the satin cannot turn with (a network of strokes: a band with fine lines running off it, a sun with its rays) has its thin
      // strokes, under 2 mm across, taken off first as columns of their own, as a digitiser would sew them; each piece then turns on its
      // own. Sewn whole at one angle, the rows of a crest's white band and its fine lines ran every way across it
      if (!turn && longest > 1.5 * width + 2 && !r.whole && o.strokes !== false) { const bits = splitStrokes(r, W, mmPx, .4 * mmPx, 2.2 * mmPx);
        if (bits.length > 1) { for (const p of r.px) mask[p] = 0; bits[0].whole = true; regs[rid] = bits[0];
          const ids = bits.slice(1).map(q => { const nid = regs.push(q) - 1; for (const p of q.px) label[p] = nid; return nid; });
          sewRegion(bits[0], c, rid); bits.slice(1).forEach((q, i) => sewRegion(q, c, ids[i])); return; } }
      // a curved stroke the satin still cannot turn with, whose rows at one angle run on past the split length along it, sews as fill
      if (!turn && longest * pxMm > o.splitMm && longest > 2 * width) { satin = false; shape.kind = 'fill'; shape.sewnMm = shape.widthMm; }
      else if (turn) { shape.parts.push(...turn); shape.turning = true; }
      else for (const s of sections(sc, 1.5 * mmPx, true)) { easeRows(s.rows, .3 * mmPx); const ul = o.underlay && widthMm > 1.2 && s.rows.length > 2, pts = satinSection(s, sc, { pullPx: pullC * mmPx, widenPx: widen * mmPx, under, splitPx: o.splitMm * mmPx, underlay: ul, walkPx: 2 * mmPx }); if (pts.length > 1) shape.parts.push({ pts, under: false, rev: !ul, nu: pts.nu || 0 }); }
      if (satin) shape.angle = ang;
    }
    if (!satin) {
      if (o.underlay) { const sc = scan(mask, W, H, box, o.fillAngle + 90, 2 * mmPx, .5, .3 * mmPx); for (const s of sections(sc, 2 * mmPx)) { easeRows(s.rows, .3 * mmPx); const pts = fillSection(s, sc, { lenPx: 3 * mmPx, pullPx: 0, inset: .5 * mmPx }); if (pts.length > 1) shape.parts.push({ pts, under: true, rev: true }); } }
      const sc = scan(mask, W, H, box, o.fillAngle, o.rowMm * mmPx, .5, .3 * mmPx), secs = sections(sc, .6 * o.stitchMm * mmPx); for (const s of secs) easeRows(s.rows, .3 * mmPx);
      if (o.underlay && o.edgeRun !== false) for (const s of secs) for (const pts of edgeRun(s, sc, { insetPx: .35 * mmPx, lenPx: 2.5 * mmPx, maxStep: mmPx })) if (pts.length > 3) shape.parts.unshift({ pts, under: true, rev: true });
      for (const s of secs) { const pts = fillSection(s, sc, { lenPx: o.stitchMm * mmPx, pullPx: o.pullMm * .75 * mmPx, under }); if (pts.length > 1) shape.parts.push({ pts, under: false, rev: true }); }
      shape.angle = o.fillAngle;
    }
    for (const p of r.px) mask[p] = 0;
    if (shape.parts.length) objects.push(shape);
  };
  for (const c of order) for (const r of regs.filter(x => x.c === c)) sewRegion(r, c, regs.indexOf(r));
  // ---- sew it: colour by colour, the nearest shape next; in a shape its underlay, then its top, each section nearest-first. A move inside the same
  // shape runs there in small stitches, routed through the part not yet sewn so the top covers them (never across finished stitching, where
  // they would show); any other move over 1 mm jumps with a lock stitch either side, and trims when long ----
  const to01 = ([x, y]) => [Math.round((x - W / 2) * pxMm * 10), Math.round((y - H / 2) * pxMm * 10)];
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  // the next part of a shape: of the nearest few that can be reached by running through the part of the shape not yet sewn, the one that
  // strands the fewest of the parts still to sew once it is sewn (each start it leaves out of reach is a trim); only when none can be
  // reached is it the nearest, and a jump
  const reachable = (list, from, sh) => {
    const cand = []; list.forEach((q, i) => { cand.push({ i, rev: false, d: dist(from, q.pts[0]) }); if (q.rev) cand.push({ i, rev: true, d: dist(from, q.pts.at(-1)) }); });
    cand.sort((a, b) => a.d - b.d); let ch = cand[0], best = -1;
    const here = flood(from, sh.rid, sh.pbox); // one search from here answers for every part, where a route to each was a search each
    const ok = cand.slice(0, 16).filter(c => { const q = list[c.i], at = c.rev ? q.pts.at(-1) : q.pts[0]; return c.d <= mmPx || clear(from, at, sh.rid) || here(at); });
    if (ok.length > 1 && list.length > 1) for (const c of ok.slice(0, 8)) {
      const q = list[c.i], end = c.rev ? q.pts[0] : q.pts.at(-1), was = mark(q.pts, true), reach = flood(end, sh.rid, sh.pbox);
      let n = 0; list.forEach((r, j) => { if (j !== c.i && (reach(r.pts[0]) || (r.rev && reach(r.pts.at(-1))))) n++; });
      for (const k of was) sewn[k] = 0;
      if (n > best) { best = n; ch = c; } if (best === list.length - 1) break;
    } else if (ok.length) ch = ok[0];
    const q = list.splice(ch.i, 1)[0]; return { pts: ch.rev ? q.pts.slice().reverse() : q.pts, under: q.under, nu: ch.rev ? 0 : q.nu || 0 };
  };
  const nearest = (list, from) => { let bi = 0, bd = Infinity, rev = false; list.forEach((q, i) => { const da = dist(from, q.pts[0]); if (da < bd) { bd = da; bi = i; rev = false; } if (q.rev) { const dz = dist(from, q.pts.at(-1)); if (dz < bd) { bd = dz; bi = i; rev = true; } } }); const q = list.splice(bi, 1)[0]; return { pts: rev ? q.pts.slice().reverse() : q.pts, under: q.under, nu: rev ? 0 : q.nu || 0 }; };
  // what the top stitching has covered so far, and a travel path that stays inside the shape and off it (bar the first and last mm)
  const sewn = new Uint8Array(W * H);
  const markR = Math.max(1, Math.ceil(Math.max(o.rowMm, .4) * .6 * mmPx)); // each stitch marked as wide as a row of thread, so the rows join up
  const mark = (pts, undo = false) => { const was = []; for (let k = 1; k < pts.length; k++) { const a = pts[k - 1], b = pts[k], L = dist(a, b), n = Math.max(1, Math.ceil(L)), ux = L ? -(b[1] - a[1]) / L : 0, uy = L ? (b[0] - a[0]) / L : 0;
    for (let i = 0; i <= n; i++) { const cx = a[0] + (b[0] - a[0]) * i / n, cy = a[1] + (b[1] - a[1]) * i / n; for (let j = -markR; j <= markR; j++) { const x = Math.floor(cx + ux * j), y = Math.floor(cy + uy * j); if (x >= 0 && y >= 0 && x < W && y < H && !sewn[y * W + x]) { sewn[y * W + x] = 1; if (undo) was.push(y * W + x); } } } } return was; };
  const clear = (a, b, rid) => { const L = dist(a, b), n = Math.max(1, Math.ceil(L / .7)); for (let i = 0; i <= n; i++) { const s = L * i / n, x = Math.floor(a[0] + (b[0] - a[0]) * i / n), y = Math.floor(a[1] + (b[1] - a[1]) * i / n); if (x < 0 || y < 0 || x >= W || y >= H || label[y * W + x] !== rid) return false; if (s > mmPx && s < L - mmPx && sewn[y * W + x]) return false; } return true; };
  // the grid the travel searches walk: half-mm cells, coarser on a big shape (at most 250 cells across), so they stay quick at jacket-back size
  const cellOf = (bx0, by0, bx1, by1) => Math.max(2, Math.round(.5 * mmPx), Math.ceil(Math.max(bx1 - bx0, by1 - by0) / 250));
  // the cells of the shape not yet sewn that can be reached from a point (the first mm round it may be sewn) → (point) => bool. A rough
  // look ahead, on a coarser grid than the travel itself (1 mm cells, at most 150 across), run for a few parts each time a part is picked
  const flood = (a, rid, [bx0, by0, bx1, by1]) => {
    const c = Math.max(2, Math.round(mmPx), Math.ceil(Math.max(bx1 - bx0, by1 - by0) / 150)), gw = Math.floor((bx1 - bx0) / c) + 1, gh = Math.floor((by1 - by0) / c) + 1, n = gw * gh;
    const cell = q => Math.min(gh - 1, Math.max(0, Math.floor((q[1] - by0) / c))) * gw + Math.min(gw - 1, Math.max(0, Math.floor((q[0] - bx0) / c)));
    const free = new Uint8Array(n), near = mmPx * mmPx;
    for (let k = 0; k < n; k++) { const px = bx0 + (k % gw) * c + c / 2, py = by0 + Math.floor(k / gw) * c + c / 2, x = Math.floor(px), y = Math.floor(py);
      if (x < W && y < H && label[y * W + x] === rid && (!sewn[y * W + x] || (px - a[0]) ** 2 + (py - a[1]) ** 2 <= near)) free[k] = 1; }
    const seen = new Uint8Array(n), q = new Int32Array(n); let h = 0, t = 0; const s0 = cell(a); seen[s0] = 1; q[t++] = s0;
    while (h < t) { const k = q[h++], kx = k % gw, ky = (k - kx) / gw;
      for (let dy = -1; dy <= 1; dy++) { const ny = ky + dy; if (ny < 0 || ny >= gh) continue; for (let dx = -1; dx <= 1; dx++) { const nx = kx + dx, m = ny * gw + nx; if (nx >= 0 && nx < gw && !seen[m] && free[m]) { seen[m] = 1; q[t++] = m; } } } }
    return p => seen[cell(p)] === 1;
  };
  const route = (a, b, rid, [bx0, by0, bx1, by1]) => { // breadth-first over 0.5 mm cells of the shape not yet sewn; null when there is no way through
    const c = cellOf(bx0, by0, bx1, by1), gw = Math.floor((bx1 - bx0) / c) + 1, gh = Math.floor((by1 - by0) / c) + 1, cell = q => Math.min(gh - 1, Math.max(0, Math.floor((q[1] - by0) / c))) * gw + Math.min(gw - 1, Math.max(0, Math.floor((q[0] - bx0) / c)));
    const ctr = k => [bx0 + (k % gw) * c + c / 2, by0 + Math.floor(k / gw) * c + c / 2], from = cell(a), to = cell(b), back = new Int32Array(gw * gh).fill(-2), q = new Int32Array(gw * gh); let h = 0, t = 0;
    const free = k => { const [x, y] = ctr(k).map(Math.floor); return x < W && y < H && label[y * W + x] === rid && !sewn[y * W + x]; };
    back[from] = -1; q[t++] = from;
    while (h < t && back[to] === -2) { const k = q[h++], kx = k % gw, ky = (k - kx) / gw; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const nx = kx + dx, ny = ky + dy, n = ny * gw + nx; if ((dx || dy) && nx >= 0 && ny >= 0 && nx < gw && ny < gh && back[n] === -2 && (n === to || free(n))) { back[n] = k; q[t++] = n; } } }
    if (back[to] === -2) return null;
    const cells = []; for (let k = back[to]; k >= 0 && k !== from; k = back[k]) cells.unshift(ctr(k));
    const path = [a, ...cells, b], out = [a]; let i = 0;
    while (i < path.length - 1) { let j = path.length - 1; while (j > i + 1 && !clear(path[i], path[j], rid)) j--; out.push(path[j]); i = j; }
    return out;
  };
  const plan = []; let cur = [W / 2, H / 2], trims = 0, jumps = 0;
  const one = mmPx, trimPx = o.trimMm * mmPx, travelPx = 2.5 * mmPx;
  const late = new Set(objects.filter(sh => sh.kind === 'satin' && lateR.has(sh.rid)));
  const passes = [...order.map(c => ({ c, list: objects.filter(s => s.colour === c && !late.has(s)) })), ...order.map(c => ({ c, list: objects.filter(s => s.colour === c && late.has(s)) }))].filter(q => q.list.length);
  // two passes of one colour next to each other are one
  for (let i = passes.length - 1; i > 0; i--) if (passes[i].c === passes[i - 1].c) { passes[i - 1].list.push(...passes[i].list); passes.splice(i, 1); }
  for (const { c, list } of passes) {
    const block = { hex: sep.inks[c].hex, rgb: sep.inks[c].rgb, colour: c, pts: [] }, add = (q, extra = {}) => block.pts.push({ p: to01(q), ...extra });
    const left = list.slice(); let first = true, prev = null;
    while (left.length) {
      let bi = 0, bd = Infinity; left.forEach((sh, i) => { for (const q of sh.parts) { const d = Math.min(dist(cur, q.pts[0]), q.rev ? dist(cur, q.pts.at(-1)) : Infinity); if (d < bd) { bd = d; bi = i; } } });
      const sh = left.splice(bi, 1)[0], under = sh.parts.filter(q => q.under), top = sh.parts.filter(q => !q.under);
      const oi = objects.indexOf(sh);
      let way = null;
      // the next part: of the nearest few, the first that can be reached by running through the part of the shape not yet sewn; only when
      // none can is it the nearest, and a jump and a trim. Nearest-first alone sewed the middle of a shape and left its arms (the rays of a
      // sun, the bowls of an S) cut off behind finished stitching, each one a trim and two lock stitches
      while (under.length || top.length) {
        const list = under.length ? under : top, onIt = sh.rid === prev;
        const { pts, under: ul, nu } = onIt ? reachable(list, cur, sh) : nearest(list, cur);
        const tag = i => (ul || i < nu ? { o: oi, u: true } : { o: oi });
        const start = pts[0], gap = dist(cur, start);
        if (first) { add(start, { jump: true, o: oi }); jumps++; tie(block.pts, to01(start), to01(pts[1] || start)); }
        else if (gap <= one) add(start, tag(0));
        else if (sh.rid === prev && (way = clear(cur, start, sh.rid) ? [cur, start] : route(cur, start, sh.rid, sh.pbox))) { for (let k = 1; k < way.length; k++) { const a = way[k - 1], b = way[k], n = Math.ceil(dist(a, b) / travelPx); for (let i = 1; i <= n; i++) add([a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n], { o: oi, run: true }); } }
        else { tie(block.pts, to01(cur), block.pts.at(-2)?.p); if (gap > trimPx) { block.pts.push({ p: to01(cur), trim: true }); trims++; } add(start, { jump: true, o: oi }); jumps++; tie(block.pts, to01(start), to01(pts[1] || start)); }
        let last = start; for (let i = 1; i < pts.length; i++) { const q = pts[i]; if (dist(q, last) < .3 * mmPx && i < pts.length - 1) continue; add(q, tag(i)); last = q; }
        if (!ul) mark(pts);
        cur = last; first = false; prev = sh.rid;
      }
    }
    tie(block.pts, to01(cur), block.pts.at(-2)?.p); block.pts.push({ p: to01(cur), trim: true }); trims++;
    plan.push(block);
  }
  const stitches = plan.reduce((n, b) => n + b.pts.filter(p => !p.jump && !p.trim).length, 0);
  const threadM = plan.reduce((s, b) => { let L = 0, pr = null; for (const q of b.pts) { if (pr && !q.jump && !q.trim) L += dist(pr, q.p); pr = q.p; } return s + L / 10000; }, 0);
  const minutes = stitches / 750 + plan.length * .3 + trims * .1;
  const inPass = passes.map(q => q.list), threads = plan.map((b, i) => ({ n: i + 1, hex: b.hex, stitches: b.pts.filter(p => !p.jump && !p.trim).length, shapes: inPass[i].length, satin: inPass[i].filter(s => s.kind === 'satin').length, fill: inPass[i].filter(s => s.kind === 'fill').length, ...(i && passes.slice(0, i).some(q => q.c === b.colour) ? { outlines: true } : {}) }));
  const narrow = objects.filter(s => s.kind === 'satin' && (s.sewnMm ?? s.widthMm) < 1);
  return { plan, threads, objects: objects.map(({ parts, pbox, ...s }) => ({ ...s, thread: inPass.findIndex(l => l.some(x => x.rid === s.rid)) + 1 })), widthMm: Math.round(wMm * 10) / 10, heightMm: Math.round(hMm * 10) / 10, knockouts: sep.inks.filter(i => i.knockout).map(i => i.hex), settings: o,
    stats: { stitches, colours: plan.length, colourChanges: Math.max(0, plan.length - 1), trims, jumps, threadM: Math.round(threadM * 1.6 * 10) / 10, minutes: Math.round(minutes * 10) / 10, satin: objects.filter(s => s.kind === 'satin').length, fill: objects.filter(s => s.kind === 'fill').length },
    warnings: [...(narrow.length ? [`${narrow.length} shape${narrow.length > 1 ? 's are' : ' is'} under 1 mm wide: thin lines may not sew cleanly; thicken them or make the graphic bigger.`] : []), ...(stitches > 20000 ? [`${stitches.toLocaleString('en-US')} stitches is heavy for a garment: it will be stiff. A smaller design, an open fill or a patch is lighter.`] : [])] };
}
// three small stitches back and forth: the thread locks before a jump or trim, and when it starts again
// a lock stitch: a slim triangle (0.6 mm along the way the stitching goes, 0.2 mm across and home, so it stays under the stitches that
// follow and inside a thin stroke), which locks the thread as going back and forth over one 0.5 mm stitch four times did, without piling
// four strands into one knot that shows and goes hard
function tie(pts, at, toward) {
  if (!at) return; const v = toward ? [toward[0] - at[0], toward[1] - at[1]] : [1, 0], L = Math.hypot(v[0], v[1]) || 1, u = [v[0] / L, v[1] / L];
  const q1 = [Math.round(at[0] + u[0] * 6), Math.round(at[1] + u[1] * 6)], q2 = [Math.round(at[0] + u[0] * 3 - u[1] * 2), Math.round(at[1] + u[1] * 3 + u[0] * 2)];
  pts.push({ p: q1, tie: true }, { p: q2, tie: true }, { p: at, tie: true });
}

// ---- files ----
// Tajima DST: a 512-byte header, then each move as three bytes (±121 units of 0.1 mm a record); a trim is three empty jumps, the way machines read it
function record(dx, dy, kind) {
  if (kind === 'end') return [0, 0, 0xf3];
  let x = dx, y = -dy, b0 = 0, b1 = 0, b2 = kind === 'jump' ? 0x83 : kind === 'color' ? 0xc3 : 0x03;
  if (x > 40) { b2 |= 0x04; x -= 81; } if (x < -40) { b2 |= 0x08; x += 81; } if (x > 13) { b1 |= 0x04; x -= 27; } if (x < -13) { b1 |= 0x08; x += 27; }
  if (x > 4) { b0 |= 0x04; x -= 9; } if (x < -4) { b0 |= 0x08; x += 9; } if (x > 1) { b1 |= 0x01; x -= 3; } if (x < -1) { b1 |= 0x02; x += 3; }
  if (x > 0) { b0 |= 0x01; x -= 1; } if (x < 0) { b0 |= 0x02; x += 1; }
  if (y > 40) { b2 |= 0x20; y -= 81; } if (y < -40) { b2 |= 0x10; y += 81; } if (y > 13) { b1 |= 0x20; y -= 27; } if (y < -13) { b1 |= 0x10; y += 27; }
  if (y > 4) { b0 |= 0x20; y -= 9; } if (y < -4) { b0 |= 0x10; y += 9; } if (y > 1) { b1 |= 0x80; y -= 3; } if (y < -1) { b1 |= 0x40; y += 3; }
  if (y > 0) { b0 |= 0x80; y -= 1; } if (y < 0) { b0 |= 0x40; y += 1; }
  return [b0, b1, b2];
}
// the moves of a design in order: { dx, dy, kind: stitch | jump | color | end }, each fitting `lim` units
function moves(d, lim) {
  const out = []; let cx = 0, cy = 0, st = 0;
  const go = (x, y, kind) => { const dx = x - cx, dy = y - cy, n = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / lim));
    for (let i = 1; i <= n; i++) { const nx = cx + Math.round(dx * i / n) - Math.round(dx * (i - 1) / n), ny = cy + Math.round(dy * i / n) - Math.round(dy * (i - 1) / n); out.push({ dx: nx - cx, dy: ny - cy, kind: i < n || kind === 'jump' ? 'jump' : 'stitch' }); cx = nx; cy = ny; }
    if (kind === 'stitch') st++; };
  d.plan.forEach((b, i) => {
    if (i) out.push({ dx: 0, dy: 0, kind: 'color' });
    for (const q of b.pts) { if (q.trim) { for (let k = 0; k < 3; k++) out.push({ dx: 0, dy: 0, kind: 'jump' }); continue; } go(q.p[0], q.p[1], q.jump ? 'jump' : 'stitch'); }
  });
  out.push({ dx: 0, dy: 0, kind: 'end' });
  return { out, stitches: st };
}
export function dstOf(d, name = 'design') {
  const { out, stitches } = moves(d, 121); let x = 0, y = 0, minX = 0, maxX = 0, minY = 0, maxY = 0;
  for (const m of out) { x += m.dx; y += m.dy; minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
  const recs = out.map(m => record(m.dx, m.dy, m.kind)), pad = (v, n) => String(v).padStart(n, ' '), sign = v => (v < 0 ? '-' : '+') + String(Math.abs(v)).padStart(5, ' ');
  const head = `LA:${String(name).replace(/[^\x20-\x7e]/g, '').slice(0, 16).padEnd(16, ' ')}\rST:${pad(recs.length, 7)}\rCO:${pad(Math.max(0, d.plan.length - 1), 3)}\r+X:${pad(maxX, 5)}\r-X:${pad(-minX, 5)}\r+Y:${pad(-minY, 5)}\r-Y:${pad(maxY, 5)}\rAX:${sign(x)}\rAY:${sign(-y)}\rMX:+    0\rMY:+    0\rPD:******\r\x1a`;
  const header = Buffer.alloc(512, 0x20); header.write(head, 0, 'latin1');
  return { file: Buffer.concat([header, Buffer.from(recs.flat())]), records: recs.length, stitches };
}
// Melco EXP: two signed bytes a stitch (y up); 0x80 0x04 before a jump, 0x80 0x01 for a colour change
export function expOf(d) {
  const { out } = moves(d, 127), b = [], s8 = v => (v < 0 ? 256 + v : v);
  for (const m of out) {
    if (m.kind === 'end') break;
    if (m.kind === 'color') { b.push(0x80, 0x01, 0, 0); continue; }
    if (m.kind === 'jump') b.push(0x80, 0x04);
    b.push(s8(m.dx), s8(-m.dy));
  }
  return { file: Buffer.from(b) };
}
export function readDst(buf) {
  const out = []; let x = 0, y = 0; const bit = (b, m) => (b & m ? 1 : 0);
  for (let i = 512; i + 2 < buf.length; i += 3) {
    const [b0, b1, b2] = [buf[i], buf[i + 1], buf[i + 2]]; if (b2 === 0xf3 && !b0 && !b1) { out.push({ x, y, kind: 'end' }); break; }
    const dx = bit(b0, 1) - bit(b0, 2) + 9 * (bit(b0, 4) - bit(b0, 8)) + 3 * (bit(b1, 1) - bit(b1, 2)) + 27 * (bit(b1, 4) - bit(b1, 8)) + 81 * (bit(b2, 4) - bit(b2, 8));
    const dy = bit(b0, 0x80) - bit(b0, 0x40) + 9 * (bit(b0, 0x20) - bit(b0, 0x10)) + 3 * (bit(b1, 0x80) - bit(b1, 0x40)) + 27 * (bit(b1, 0x20) - bit(b1, 0x10)) + 81 * (bit(b2, 0x20) - bit(b2, 0x10));
    x += dx; y -= dy; out.push({ x, y, kind: (b2 & 0xc3) === 0xc3 ? 'color' : (b2 & 0x83) === 0x83 ? 'jump' : 'stitch' });
  }
  return out;
}

// the stitches drawn as thread on the garment: each stitch a rounded line with a darker edge and a light sheen, jumps and trims left out
export function stitchSvg(d, { px = 900, garment = '#ecebe6', showJumps = false } = {}) {
  const all = d.plan.flatMap(b => b.pts.map(q => q.p)); if (!all.length) return `<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}"/>`;
  const xs = all.map(q => q[0]), ys = all.map(q => q[1]), m = 30, x0 = Math.min(...xs) - m, y0 = Math.min(...ys) - m, w = Math.max(...xs) - x0 + m, h = Math.max(...ys) - y0 + m;
  const shade = (rgb, k) => `rgb(${rgb.map(v => Math.round(k < 0 ? v * (1 + k) : v + (255 - v) * k)).join(',')})`;
  const layers = d.plan.map(b => {
    let dd = '', pen = false, jd = '';
    for (const q of b.pts) { if (q.trim) { pen = false; continue; } if (q.jump) { if (pen && showJumps) jd += `M${dd.split(/[ML]/).pop()}L${q.p[0]} ${q.p[1]}`; pen = false; dd += `M${q.p[0]} ${q.p[1]}`; pen = true; continue; } dd += `${pen ? 'L' : 'M'}${q.p[0]} ${q.p[1]}`; pen = true; }
    const rgb = b.rgb || [128, 128, 128];
    return `<path d="${dd}" fill="none" stroke="${shade(rgb, -.35)}" stroke-width="4.6" stroke-linecap="round" stroke-linejoin="round"/><path d="${dd}" fill="none" stroke="${b.hex}" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/><path d="${dd}" fill="none" stroke="${shade(rgb, .45)}" stroke-width="1" stroke-linecap="round" opacity=".55" transform="translate(-.5 -.5)"/>${jd ? `<path d="${jd}" fill="none" stroke="#e0245e" stroke-width="1.5" stroke-dasharray="6 6"/>` : ''}`;
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x0} ${y0} ${w} ${h}" width="${px}" height="${Math.round(px * h / w)}"><rect x="${x0}" y="${y0}" width="${w}" height="${h}" fill="${garment}"/>${layers}</svg>`;
}
