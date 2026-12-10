// A piece opened from a product that was not made in the Lab (a client's own mock-up or photo) already shows its own graphic. The flats
// carry that graphic, not a Future Basics logo: a vision model says where each graphic sits in the picture (src/lab-flats-routes.js asks),
// and this file cuts it off the cloth as artwork on a clear ground and keeps what was asked, cleaned.
//   GRAPHICS_SCHEMA            what the vision model answers
//   cleanFound(out)            its answer, cleaned → [{ name, placement, technique, box: {x,y,w,h}, widthIn }]
//   cutGraphic(image, box)     the graphic cut off the cloth → { png, width, height, rough } (rough: the cloth could not be told from the
//                              graphic, so it is the plain crop) or null when the box is too small to be a graphic
import sharp from 'sharp';
import { PLACEMENTS } from './lab-decor.js';

const clip = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);
export const PICTURE_TECHNIQUES = ['embroidery', 'screen print', 'heat transfer', 'woven jacquard'];
const frac = { type: 'number', minimum: 0, maximum: 1 };
export const GRAPHICS_SCHEMA = { type: 'object', additionalProperties: false, required: ['graphics'], properties: { graphics: { type: 'array', maxItems: 4, items: { type: 'object', additionalProperties: false, required: ['name', 'placement', 'technique', 'left', 'top', 'width', 'height', 'widthIn'], properties: {
  name: { type: 'string', description: 'a short name for the graphic, from what it shows or reads' },
  placement: { type: 'string', enum: Object.keys(PLACEMENTS) },
  technique: { type: 'string', enum: PICTURE_TECHNIQUES, description: 'how it looks to be made' },
  left: { ...frac, description: 'the left edge of the box around the whole graphic, as a fraction of the picture width' },
  top: { ...frac, description: 'its top edge, as a fraction of the picture height' },
  width: { ...frac, description: 'the box width, as a fraction of the picture width' },
  height: { ...frac, description: 'the box height, as a fraction of the picture height' },
  widthIn: { type: 'number', description: 'how wide the graphic is on the real product, in inches' } } } } } };

// the model's answer, kept only where it is a box inside the picture on a place the flats know
export function cleanFound(out) {
  const n = v => (Number.isFinite(Number(v)) ? Number(v) : NaN), seen = [];
  for (const g of Array.isArray(out?.graphics) ? out.graphics.slice(0, 4) : []) {
    const P = PLACEMENTS[g?.placement]; if (!P) continue;
    let x = n(g.left), y = n(g.top), w = n(g.width), h = n(g.height); if (![x, y, w, h].every(Number.isFinite)) continue;
    x = Math.max(0, Math.min(1, x)); y = Math.max(0, Math.min(1, y)); w = Math.min(w, 1 - x); h = Math.min(h, 1 - y); if (!(w >= 0.03 && h >= 0.02)) continue;
    // its real width: what the model read, held to what that place takes (a cap front is never 9 in wide)
    const wi = n(g.widthIn), widthIn = Math.round(Math.max(P.w[0] * 0.6, Math.min(P.w[1], wi > 0 ? wi : (P.w[0] + P.w[1]) / 2)) * 100) / 100;
    seen.push({ name: clip(g.name, 80) || 'Graphic from the picture', placement: g.placement, technique: PICTURE_TECHNIQUES.includes(g.technique) ? g.technique : 'screen print', box: { x, y, w, h }, widthIn });
  }
  return seen;
}

// The graphic cut off the cloth. The box is widened a little so its rim is cloth; the cloth is whatever the rim shows, followed inwards
// through its shading (each step close to the one before, and never far from the rim's own colour), so a white cloud inside a black outline
// stays while the white cloth round it goes.
export async function cutGraphic(image, box, o = {}) {
  const meta = await sharp(image).metadata(), W = meta.width, H = meta.height; if (!(W > 0 && H > 0)) return null;
  // a box drawn too tight cuts the graphic: when a piece that lies in the box runs to an edge of the cut, the cut grows on that side and is
  // made again, four times at most. Only pieces that reach into the box the model drew are the graphic: what the wider cut also catches (the brim's
  // shadow, the maker's sticker under it) is left out, and so is a piece that still runs off the cut at the end (a seam, a shadow).
  const bw = box.w * W, bh = box.h * H, p = Math.max(4, Math.round(Math.max(bw, bh) * (o.pad ?? 0.07))), grow = Math.max(8, Math.round(Math.max(bw, bh) * 0.12));
  let l = Math.round(box.x * W - p), t = Math.round(box.y * H - p), r = Math.round(box.x * W + bw + p), b = Math.round(box.y * H + bh + p), last = null;
  const bx0 = Math.round(box.x * W), by0 = Math.round(box.y * H), bx1 = Math.round(box.x * W + bw), by1 = Math.round(box.y * H + bh);
  for (let pass = 0; pass < 5; pass++) {
    l = Math.max(0, l); t = Math.max(0, t); r = Math.min(W, r); b = Math.min(H, b);
    last = await cutOnce(image, { left: l, top: t, cw: r - l, ch: b - t, inner: [bx0 - l, by0 - t, bx1 - l, by1 - t] }, o); if (!last || !last.touch || pass === 4) break;
    const k = last.touch; if (!((k.l && l > 0) || (k.t && t > 0) || (k.r && r < W) || (k.b && b < H))) break;
    if (k.l) l -= grow; if (k.t) t -= grow; if (k.r) r += grow; if (k.b) b += grow;
  }
  if (last) delete last.touch; return last;
}
async function cutOnce(image, { left, top, cw, ch, inner }, { near = 46, step = 11, far = 92 } = {}) {
  if (cw < 24 || ch < 16) return null;
  const { data } = await sharp(image).extract({ left, top, width: cw, height: ch }).removeAlpha().raw().toBuffer({ resolveWithObject: true }), N = cw * ch;
  const plain = async () => ({ png: await sharp(image).extract({ left, top, width: cw, height: ch }).png().toBuffer(), width: cw, height: ch, rough: true });
  // the cloth: the middle colour of the rim
  const rim = []; for (let x = 0; x < cw; x++) rim.push(x, (ch - 1) * cw + x); for (let y = 1; y < ch - 1; y++) rim.push(y * cw, y * cw + cw - 1);
  const mid = k => { const v = rim.map(i => data[i * 3 + k]).sort((a, b) => a - b); return v[v.length >> 1]; }, cloth = [mid(0), mid(1), mid(2)];
  const d2c = i => Math.hypot(data[i * 3] - cloth[0], data[i * 3 + 1] - cloth[1], data[i * 3 + 2] - cloth[2]);
  const d2 = (i, j) => Math.hypot(data[i * 3] - data[j * 3], data[i * 3 + 1] - data[j * 3 + 1], data[i * 3 + 2] - data[j * 3 + 2]);
  const gone = new Uint8Array(N), q = new Int32Array(N); let qh = 0, qt = 0;
  for (const i of rim) if (!gone[i] && d2c(i) < far) { gone[i] = 1; q[qt++] = i; }
  // a rim that is mostly not cloth-coloured means the box cut through the graphic, or the ground is a pattern: no clean cut
  if (qt < rim.length * 0.6) return { ...(await plain()), touch: { l: true, t: true, r: true, b: true } };
  while (qh < qt) {
    const i = q[qh++], x = i % cw, y = (i - x) / cw;
    for (const j of [x > 0 ? i - 1 : -1, x < cw - 1 ? i + 1 : -1, y > 0 ? i - cw : -1, y < ch - 1 ? i + cw : -1]) {
      if (j < 0 || gone[j]) continue; const d = d2c(j);
      if (d < near || (d < far && d2(i, j) < step)) { gone[j] = 1; q[qt++] = j; }
    }
  }
  let kept = N - qt, touch = null; if (kept < N * 0.04) return plain(); // everything read as cloth: nothing to cut out
  // what is left in pieces: a speck of mesh or shadow, or a sliver of a seam at the edge of the box, is not the graphic. A piece goes when it
  // is tiny, or thin and small beside the whole (a seam line); a dot of the design, round and near the rest, stays.
  { const lab = new Int32Array(N), parts = []; let n = 0;
    for (let s = 0; s < N; s++) { if (gone[s] || lab[s]) continue; n++; let h = 0, t = 0, area = 0, ax0 = cw, ay0 = ch, ax1 = 0, ay1 = 0; q[t++] = s; lab[s] = n;
      while (h < t) { const i = q[h++], x = i % cw, y = (i - x) / cw; area++; if (x < ax0) ax0 = x; if (x > ax1) ax1 = x; if (y < ay0) ay0 = y; if (y > ay1) ay1 = y;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= cw || yy >= ch) continue; const j = yy * cw + xx; if (!gone[j] && !lab[j]) { lab[j] = n; q[t++] = j; } } }
      parts.push({ area, long: Math.max(ax1 - ax0, ay1 - ay0) + 1, inBox: ax1 >= inner[0] && ax0 <= inner[2] && ay1 >= inner[1] && ay0 <= inner[3], l: ax0 <= 1, t: ay0 <= 1, r: ax1 >= cw - 2, b: ay1 >= ch - 2 }); }
    const big = Math.max(...parts.map(c => (c.inBox ? c.area : 0))), small = c => c.area < Math.max(10, kept * 0.0006) || (c.area < kept * 0.012 && c.area / c.long < 3.2);
    for (const c of parts) { c.drop = !c.inBox || small(c); c.off = !c.drop && (c.l || c.t || c.r || c.b); }
    // a piece of the graphic that runs off the cut says which side to widen; if it is still off at the end it goes, unless it is the graphic's main piece
    for (const c of parts) if (c.off) { touch = touch || { l: false, t: false, r: false, b: false }; for (const k of 'ltrb') if (c[k]) touch[k] = true; if (c.area < big) c.drop = true; }
    for (let i = 0; i < N; i++) if (lab[i] && parts[lab[i] - 1].drop) { gone[i] = 1; kept--; } }
  if (kept < N * 0.04) return plain();
  // the cut edge: a kept pixel beside the cloth and close to its colour is the blend between them, so it fades
  const out = Buffer.alloc(N * 4); let x0 = cw, y0 = ch, x1 = -1, y1 = -1;
  for (let i = 0; i < N; i++) {
    out[i * 4] = data[i * 3]; out[i * 4 + 1] = data[i * 3 + 1]; out[i * 4 + 2] = data[i * 3 + 2];
    if (gone[i]) continue;
    const x = i % cw, y = (i - x) / cw, edge = (x > 0 && gone[i - 1]) || (x < cw - 1 && gone[i + 1]) || (y > 0 && gone[i - cw]) || (y < ch - 1 && gone[i + cw]);
    const a = edge ? Math.max(70, Math.min(255, Math.round(d2c(i) / far * 255))) : 255; out[i * 4 + 3] = a;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  const width = x1 - x0 + 1, height = y1 - y0 + 1; if (width < 16 || height < 10) return plain();
  return { touch, png: await sharp(out, { raw: { width: cw, height: ch, channels: 4 } }).extract({ left: x0, top: y0, width, height }).png().toBuffer(), width, height, rough: false };
}
