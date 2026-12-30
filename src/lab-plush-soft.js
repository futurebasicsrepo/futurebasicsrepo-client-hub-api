// A plush as the soft thing it is: one body in three dimensions, stuffed, with its pile on, seen from any side. Shared by the Pattern page and the
// service (no DOM, no Node). The sizes are the drafting's own (src/lab-plush-parts.js hands them over with each part it drafts: how wide the ear is
// cut, how long the arm), so the picture and the pattern are of the same toy, and the front, the side and the back are of the same toy too.
//   softToy(build, H, dims)            → { parts, box, face }: closed surfaces in inches, x to the viewer's right, y down, z toward the front
//   softPicture(toy, { view | az, el, px, colours, pile, eyes }) → { w, h, box, rgb, a }: the toy lit and furred, box in the view's inches
//   softImage(toy, o)                  → { href, mask, box }: the same as two JPEGs (its colour, and how solid it is) for an SVG
//   softOutlines(toy, view)            → [{ pts, tone, z, id }]: each part's outline in a view, for a small drawing and for measuring
// How a picture is made: every part's surface is drawn into a depth buffer; light, soft shadow and the dark of a fold are worked out for each
// point; then the pile is laid on, hair by hair, from the points that show, each hair leaning the way the nap is brushed. Hairs at an edge stand
// past it, which is what makes a soft toy's outline soft.

const PI = Math.PI, clamp = (v, a, b) => Math.min(b, Math.max(a, v)), mix = (a, b, t) => a + (b - a) * t;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add3 = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const rng = seed => { let s = (seed >>> 0) || 1; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); };
// a smooth run through points of any size (each a list of numbers), its ends kept
function curve(P, n = 8) {
  if (P.length < 3) { const out = []; for (let i = 0; i <= n; i++) out.push(P[0].map((v, k) => mix(v, P[1][k], i / n))); return out; }
  const out = []; for (let i = 0; i < P.length - 1; i++) { const a = P[Math.max(0, i - 1)], b = P[i], c = P[i + 1], d = P[Math.min(P.length - 1, i + 2)]; for (let k = 0; k < n; k++) { const t = k / n, t2 = t * t, t3 = t2 * t; out.push(b.map((_, j) => .5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t2 + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t3))); } }
  out.push(P[P.length - 1].slice()); return out;
}

// ---- surfaces: { pos, nor, idx }, closed, wound outward ----
function finish(pos, idx) {
  const n = pos.length / 3, nor = new Float32Array(pos.length); let V = 0;
  for (let i = 0; i < idx.length; i += 3) { const a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3; V += pos[a] * (pos[b + 1] * pos[c + 2] - pos[b + 2] * pos[c + 1]) - pos[a + 1] * (pos[b] * pos[c + 2] - pos[b + 2] * pos[c]) + pos[a + 2] * (pos[b] * pos[c + 1] - pos[b + 1] * pos[c]); }
  if (V < 0) for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; }
  for (let i = 0; i < idx.length; i += 3) { const a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3, ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2], x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx; for (const k of [a, b, c]) { nor[k] += x; nor[k + 1] += y; nor[k + 2] += z; } }
  for (let i = 0; i < n; i++) { const l = Math.hypot(nor[i * 3], nor[i * 3 + 1], nor[i * 3 + 2]) || 1; nor[i * 3] /= l; nor[i * 3 + 1] /= l; nor[i * 3 + 2] /= l; }
  return { pos, nor, idx };
}
// rings of m points each, closed round, with a point at each end
function tube(rings, tipA, tipB) {
  const m = rings[0].length, pos = new Float32Array((rings.length * m + 2) * 3), idx = []; rings.forEach((r, i) => r.forEach((p, j) => pos.set(p, (i * m + j) * 3)));
  const A = rings.length * m, B = A + 1; pos.set(tipA, A * 3); pos.set(tipB, B * 3);
  for (let i = 0; i < rings.length - 1; i++) for (let j = 0; j < m; j++) { const a = i * m + j, b = i * m + (j + 1) % m, c = a + m, d = b + m; idx.push(a, b, c, b, d, c); }
  for (let j = 0; j < m; j++) { idx.push(A, (j + 1) % m, j, B, (rings.length - 1) * m + j, (rings.length - 1) * m + (j + 1) % m); }
  return finish(pos, idx);
}
// a stack of ovals along an axis ('y' down, or 'z' from the back to the nose): secs [{ at, c: [across, other], rx, ry, n }]; n squarer than an oval when over 2
function loft(secs, axis = 'y', m = 56, k = 7) {
  const S = curve(secs.map(s => [s.at, s.c?.[0] || 0, s.c?.[1] || 0, s.rx, s.ry, s.n || 2]), k), put = axis === 'y' ? (a, u, v) => [u, a, v] : (a, u, v) => [u, v, a];
  const rings = S.map(([a, cx, cy, rx, ry, n]) => Array.from({ length: m }, (_, j) => { const t = j / m * 2 * PI, c = Math.cos(t), s = Math.sin(t), e = 2 / n; return put(a, cx + Math.sign(c) * Math.abs(c) ** e * Math.max(rx, .001), cy + Math.sign(s) * Math.abs(s) ** e * Math.max(ry, .001)); })), f = S[0], l = S[S.length - 1];
  return tube(rings, put(f[0], f[1], f[2]), put(l[0], l[1], l[2]));
}
function ball(c, r, turn = null, m = 32) {
  const rings = [], rot = v => { if (!turn) return v; let [x, y, z] = v; const [ax, ay, az] = turn; [y, z] = [y * Math.cos(ax) - z * Math.sin(ax), y * Math.sin(ax) + z * Math.cos(ax)]; [x, z] = [x * Math.cos(ay) + z * Math.sin(ay), -x * Math.sin(ay) + z * Math.cos(ay)]; return [x * Math.cos(az) - y * Math.sin(az), x * Math.sin(az) + y * Math.cos(az), z]; };
  for (let i = 1; i < 18; i++) { const p = i / 18 * PI, s = Math.sin(p), y = -Math.cos(p); rings.push(Array.from({ length: m }, (_, j) => { const t = j / m * 2 * PI; return add3(c, rot([Math.cos(t) * s * r[0], y * r[1], Math.sin(t) * s * r[2]])); })); }
  return tube(rings, add3(c, rot([0, -r[1], 0])), add3(c, rot([0, r[1], 0])));
}
// a limb: a round section along a curve, thicker and thinner as asked, its ends rounded; `flat` presses it along a direction
function limb(P, R, { n = 7, m = 26, flat = null, ends = [1, 1] } = {}) {
  const C = curve(P.map((p, i) => [...p, Array.isArray(R) ? R[i] : R]), n), rings = [], c = i => C[i].slice(0, 3); let up = null;
  const frame = i => { const t = unit(sub(c(Math.min(i + 1, C.length - 1)), c(Math.max(i - 1, 0)))); if (!up) up = Math.abs(t[1]) < .9 ? [0, 1, 0] : [0, 0, 1]; let u = unit(sub(up, t.map(v => v * dot(up, t)))); up = u; return { t, u, w: cross(t, u) }; };
  const ring = (p, f, r) => Array.from({ length: m }, (_, j) => { const a = j / m * 2 * PI; let o = add3(f.u.map(v => v * Math.cos(a) * r), f.w, Math.sin(a) * r); if (flat) { const d = dot(o, flat.dir); o = add3(o, flat.dir, -d * (1 - flat.k)); } return add3(p, o); });
  const f0 = frame(0), r0 = C[0][3] * ends[0]; for (let i = 5; i >= 1; i--) { const a = i / 6 * PI / 2; rings.push(ring(add3(c(0), f0.t, -r0 * Math.sin(a)), f0, C[0][3] * Math.cos(a))); }
  let f = f0; for (let i = 0; i < C.length; i++) { f = frame(i); rings.push(ring(c(i), f, C[i][3])); }
  const L = C.length - 1, r1 = C[L][3] * ends[1]; for (let i = 1; i <= 5; i++) { const a = i / 6 * PI / 2; rings.push(ring(add3(c(L), f.t, r1 * Math.sin(a)), f, C[L][3] * Math.cos(a))); }
  return tube(rings, add3(c(0), f0.t, -r0), add3(c(L), f.t, r1));
}
// a flat shape sewn, turned and stuffed: an outline (2D) on two directions from a point, puffed up to `thick` in the middle; `full` flatter across
function pad2(outline, at, U, V, thick, { full = 3, bend = 0, mid = null } = {}) {
  const N = unit(cross(U, V)), c = mid || [outline.reduce((s, p) => s + p[0], 0) / outline.length, outline.reduce((s, p) => s + p[1], 0) / outline.length], y1 = Math.max(...outline.map(p => Math.abs(p[1]))) || 1, rings = [], m = outline.length;
  const put = (p, h) => { const b = bend * (p[1] / y1) ** 2 * y1; return add3(add3(add3(at, U, p[0]), V, p[1]), N, h + b); }, K = [.12, .35, .58, .76, .89, .97, 1];
  const half = sg => K.map(k => outline.map(p => put([c[0] + (p[0] - c[0]) * k, c[1] + (p[1] - c[1]) * k], sg * thick / 2 * Math.max(.02, (1 - k ** full) ** .5))));
  rings.push(...half(1), ...half(-1).reverse()); return { ...tube(rings, put(c, thick / 2), put(c, -thick / 2)), flat: N, m };
}
// where a line from a point first leaves a surface: the place something is sewn on, and which way is out there
function onto(mesh, from, dir) {
  const { pos, idx } = mesh, d = unit(dir); let best = -1, hit = null;
  for (let i = 0; i < idx.length; i += 3) { const a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3, e1 = [pos[b] - pos[a], pos[b + 1] - pos[a + 1], pos[b + 2] - pos[a + 2]], e2 = [pos[c] - pos[a], pos[c + 1] - pos[a + 1], pos[c + 2] - pos[a + 2]], h = cross(d, e2), det = dot(e1, h); if (Math.abs(det) < 1e-12) continue; const s = [from[0] - pos[a], from[1] - pos[a + 1], from[2] - pos[a + 2]], u = dot(s, h) / det; if (u < -1e-6 || u > 1 + 1e-6) continue; const q = cross(s, e1), v = dot(d, q) / det; if (v < -1e-6 || u + v > 1 + 1e-6) continue; const t = dot(e2, q) / det; if (t > 1e-6 && t > best) { best = t; hit = unit(cross(e1, e2)); } }
  return best < 0 ? { p: from, n: d } : { p: add3(from, d, best), n: dot(hit, d) < 0 ? hit.map(v => -v) : hit };
}

// ---- the toy ----
// each part: { id, tone, mesh, pile (how long its hair is, 1 the cloth's own), patch: [{ tone, test(p, n) }], seams: [test → nearness 0..1] }
export function softToy(b, H, D = {}) {
  const parts = [], put = (id, tone, mesh, o = {}) => { const p = { id, tone, mesh, pile: 1, ...o }; parts.push(p); return p; }, two = fn => { fn(1); fn(-1); }, k = b.size || {}, hh = D.hh || 0, u = D.unit || H * .42;
  const F = {}; // the face and what stands on the head: its middle, how far to its edge each way, and the surface they are sewn to
  let body, bodyC, back = null, top = 0, foot = H, horiz = false;
  // -- the body, and the head on it --
  if (b.body === 'bean') {
    const w = H * .7, R = w / 2, dz = R * .84, sec = (t, r, z = 0, n = 2.25) => ({ at: H * t, c: [0, z * R], rx: R * r, ry: dz * r, n });
    body = put('body', 'body', loft([sec(0, .06, -.02), sec(.018, .4, -.02), sec(.07, .68), sec(.17, .86), sec(.36, .965, .02), sec(.6, 1, .03), sec(.8, .98, .03), sec(.92, .88, .02), sec(.985, .66), sec(1, .3)]), { seams: [(p, n) => near(p[0], n[2] < 0)] });
    bodyC = [0, H * .5, 0]; Object.assign(F, { c: [0, H * .4, 0], rx: R * .95, ry: H * .4, on: body.mesh, eye: .42, drop: .06, top: [0, H * .1, 0] });
  } else if (b.body === 'ball' || b.body === 'egg') {
    const P = D.prof, st = Math.max(1, Math.floor(P.length / 11)), rows = P.filter((_, i) => i < 2 || i % st === 0 || i === P.length - 1), hT = P[P.length - 1][0], rL = P[P.length - 1][1];
    const secs = [[.012, .16], [.06, .36], [.2, .58], [.5, .8]].map(([f, g]) => ({ at: rows[1][0] * f, rx: rows[1][1] * g, ry: rows[1][1] * g })).concat(rows.slice(1).map(([y, r]) => ({ at: y, rx: r, ry: r }))); secs.splice(-1, 1, { at: hT * .985, rx: rL * 1.02, ry: rL * 1.02 }, { at: hT, rx: rL * .82, ry: rL * .82 });
    body = put('body', 'body', loft(secs, 'y', 60, 4), { seams: [(p) => { const a = Math.atan2(p[0], p[2]) / (PI / 3), r = Math.hypot(p[0], p[2]); return Math.max(0, 1 - Math.abs(a - Math.floor(a) - .5) * (PI / 3) * r / .035) * (r > .3 ? 1 : 0); }] });
    const R = Math.max(...P.map(q => q[1])); foot = hT; bodyC = [0, hT * .55, 0]; Object.assign(F, { c: [0, hT * (b.body === 'egg' ? .44 : .46), 0], rx: R * (b.body === 'egg' ? .8 : .94), ry: hT * .4, on: body.mesh, eye: b.body === 'egg' ? .4 : .36, drop: .02, top: [0, hT * .2, 0] });
  } else if (b.body === 'pillow' || b.body === 'cloud') {
    const O = D.outline, T = D.depth; body = put('body', 'body', pad2(evenly(O, 88), [0, 0, 0], [1, 0, 0], [0, 1, 0], T * 1.12, { full: 3.4, mid: [0, H * .52] }), { seams: [(p) => near(Math.abs(p[2]) - T * .34, true)] });
    const w = Math.max(...O.map(q => q[0])); bodyC = [0, H * .55, 0]; Object.assign(F, { c: [0, H * .54, 0], rx: b.body === 'cloud' ? H * .46 : w * .8, ry: H * .4, on: body.mesh, flat: true, eye: .42, drop: .02, top: [0, H * .3, 0] });
  } else if (b.body === 'torso') {
    const y0 = hh * .84, bh = H - y0, R = bh * .47, sec = (t, r, z = 0, n = 2) => ({ at: y0 + bh * t, c: [0, z * R], rx: R * r, ry: R * r * .86, n });
    body = put('body', 'body', loft([sec(-.04, .3), sec(.04, .52), sec(.18, .74, .02), sec(.38, .93, .05), sec(.6, 1.03, .09), sec(.8, 1, .08), sec(.93, .82, .05), sec(1, .42, .03)]), { seams: [(p) => near(p[0], true)] });
    bodyC = [0, y0 + bh * .55, 0]; top = y0; headOn(b.head, [0, hh * .5, R * .06]);
  } else if (b.body === 'seated') {
    // sitting up: the seat wide on the ground, the chest forward over the front legs, the neck running into the head
    const bh = (H - hh * .8), y0 = H - bh, R = bh * .46, sec = (t, r, z, n = 2) => ({ at: y0 + bh * t, c: [0, z * bh], rx: R * r, ry: R * r * 1.06, n });
    body = put('body', 'body', loft([sec(-.12, .34, .16), sec(0, .5, .15), sec(.16, .63, .12), sec(.34, .76, .075), sec(.55, .9, .02), sec(.76, 1, -.03), sec(.9, .96, -.045), sec(.975, .74, -.04), sec(1, .4, -.03)]), { seams: [(p, n) => near(p[0], n[2] < 0)] });
    bodyC = [0, y0 + bh * .55, 0]; top = y0; headOn(b.head, [0, hh * .5, bh * .2]);
  } else if (b.body === 'tube') {
    horiz = true; const dia = D.dia, L = D.len, r = dia / 2, cy = hh - r * .72, z0 = -hh * .3, bug = b.head === 'ball', n = bug ? 26 : 9;
    const P = Array.from({ length: n + 1 }, (_, i) => { const t = i / n; return [0, cy - (bug ? 0 : Math.sin(t * PI) * -r * .06), z0 - t * (L - r)]; }), R = P.map((_, i) => { const t = i / n; return r * (bug ? .9 + .13 * Math.abs(Math.sin(t * PI * 5)) : [1.02, 1.06, 1.05, 1.02, .98, .97, .98, 1.02, 1.03, .96][i]); });
    body = put('body', 'body', limb(P, R, { n: bug ? 3 : 6, m: 40 })); foot = cy + r + (D.leg ? D.leg.ll * .55 : 0); bodyC = [0, cy, z0 - L * .4]; back = { y: cy - r, z0: z0 - L * .06, z1: z0 - L * .9 }; headOn(b.head, [0, hh * .5, 0]);
  } else { // a fish: its length from the nose (toward the front) to the tail stock
    horiz = true; const L = H * .84, bh = H * .42, R = bh / 2, T = (t, r, y = 0, w = .92) => ({ at: L * (.5 - t), c: [0, R * (1 + y)], rx: R * r * w, ry: R * r });
    body = put('body', 'body', loft([T(0, .12, .12), T(.02, .44, .11), T(.08, .72, .08), T(.2, .94, .03), T(.36, 1.02, 0), T(.55, .9, -.03), T(.74, .58, -.06), T(.9, .28, -.08), T(1, .15, -.09)], 'z', 52), { patch: b.extras.includes('belly') || D.belly ? [{ tone: 'contrast', test: (p, n) => p[1] > R * (1.42 - .22 * clamp((p[2] / L), -.5, .5)) }] : [] });
    foot = bh; bodyC = [0, R, 0]; back = { y: 0, z0: L * .2, z1: -L * .3 }; Object.assign(F, { c: [0, R, L * .22], rx: R * .9, ry: R * .8, on: body.mesh, fish: true, L, R, top: [0, R * .4, L * .1] });
  }
  function near(d, on) { return on ? Math.max(0, 1 - Math.abs(d) / .035) : 0; }
  // the four heads, each with its middle at c
  function headOn(kind, c) {
    let m, rx, ry = hh * .5, rz;
    const s = (t, x, z, dz = 0, n = 2) => ({ at: c[1] - ry + hh * t, c: [0, c[2] + dz * hh], rx: x * hh, ry: z * hh, n });
    if (kind === 'ball') { rx = rz = hh * .54; m = loft([s(0, .05, .05), s(.02, .19, .19), s(.1, .36, .36), s(.25, .48, .48), s(.48, .54, .54), s(.72, .49, .49), s(.9, .33, .33), s(1, .12, .12)]); }
    else if (kind === 'flat') { rx = hh * .64; rz = hh * .47; m = loft([s(0, .08, .06), s(.02, .25, .17), s(.1, .43, .31), s(.26, .57, .41), s(.52, .645, .47, .02), s(.75, .59, .43, .02), s(.91, .4, .3), s(1, .14, .12)]); }
    else { rx = hh * (kind === 'snout' ? .54 : .57); rz = hh * .5; const q = rx / hh; m = loft([s(0, .07, .07), s(.02, .21, .18), s(.1, .36, .33), s(.26, q * .87, .45), s(.5, q, .5, .01), s(.73, q * .93, .47, .02), s(.9, .36, .33, .02), s(1, .13, .12)]); }
    const hd = put('head', 'body', m, { seams: [(p, n) => kind === 'gusset' || kind === 'snout' ? (n[2] > -.2 && p[1] < c[1] + hh * .05 ? near(Math.abs(p[0]) - hh * (.12 + .06 * Math.sin((p[1] - c[1] + hh * .5) / hh * PI)), true) : near(p[0], n[2] < 0)) : 0] });
    Object.assign(F, { c, rx, ry, rz, on: hd.mesh, eye: kind === 'flat' ? .46 : .4, drop: kind === 'snout' ? -.02 : .06, top: [c[0], c[1] - ry * .35, c[2]], head: true });
    if (kind === 'snout') { const z = c[2] + rz * .62, y = c[1] + hh * .13; F.snout = put('snout', 'body', limb([[0, y, z - hh * .1], [0, y + hh * .03, z + hh * .12], [0, y + hh * .05, z + hh * .27]], [hh * .3, hh * .27, hh * .235], { flat: { dir: [0, 1, 0], k: .84 } })); }
  }

  // -- the face --
  const E = F, spot = (x, y) => E.flat ? onto(E.on, [x * E.rx, E.c[1] + y * E.ry, 0], [0, 0, 1]) : onto(E.on, [E.c[0], E.c[1], E.c[2]], unit([x * E.rx, y * E.ry, Math.sqrt(Math.max(.02, 1 - x * x - y * y)) * (E.rz || E.rx)])), scale = E.rx, faceTop = E.c[1];
  if (E.fish) { two(s => { const q = onto(E.on, [0, E.c[1] - E.R * .1, E.L * .27], [s, .02, .1]); eyeAt(q, E.R * .13, s); }); smile([0, E.c[1] + E.R * .2, E.L * .3], E.R * .5, E.R * .1); }
  else {
    const ex = E.eye, ey = E.drop, r = scale * (E.head ? .098 : .088) * (b.face === 'beak' ? 1.25 : 1); if (b.face === 'bulge') two(s => { const q = onto(E.on, E.head ? E.c : E.top, [s * .62 * (E.head ? E.rx : 1), -(E.head ? E.ry : 1), .3]), R = D.bulge.r, c = add3(q.p, q.n, R * .25), m = put('eye-bump', 'body', ball(c, [R, R * .96, R * .94])); eyeAt(onto(m.mesh, c, [s * .12, -.04, 1]), R * .5, s); }); else two(s => eyeAt(spot(s * ex, ey), r, s));
    const host = parts.find(p => p.mesh === E.on);
    if (b.extras.includes('patches')) { const pr = r * 2.15, C2 = [-1, 1].map(s => spot(s * ex, ey).p); (host.patch ||= []).push({ tone: 'contrast', test: (p, n) => n[2] > 0 && C2.some((q, i) => ((p[0] - q[0] - (i ? .1 : -.1) * pr) / pr) ** 2 + ((p[1] - q[1] - pr * .06) / (pr * 1.08)) ** 2 < 1) }); }
    const lowNose = E.snout ? null : spot(0, ey + (b.face === 'muzzle' ? .3 : .2)); let nose;
    if (b.face === 'muzzle' && !E.snout) { const q = lowNose, rx = scale * .4 * (k.face || 1), m = put('muzzle', 'contrast', ball(add3(q.p, q.n, -rx * .12), [rx, rx * .76, rx * .62]), { pile: .8 }); nose = onto(m.mesh, add3(q.p, q.n, -rx * .12), unit([0, -.34, 1])); mouth(m.mesh, add3(q.p, q.n, -rx * .12), rx * .5, .1, .62); }
    else if (E.snout) { const c = E.c, y = c[1] + hh * .175, z = c[2] + E.rz * .62 + hh * .27; nose = { p: [0, y - hh * .12, z + hh * .17], n: unit([0, -.35, 1]) }; mouth(E.snout.mesh, [0, y, z], hh * .15, .16, .66); }
    else if (['none', 'nose', 'bulge'].includes(b.face)) { nose = lowNose; mouth(E.on, E.c, scale * .15, 0, 0, ey + .2); }
    // a horse, a unicorn or a dragon has two nostrils on the end of its snout, where a dog or a fox has a nose
    const nostrils = E.snout && b.face === 'none' && (b.back === 'crest' || b.back === 'spikes' || ['one', 'two'].includes(b.horns));
    if (nostrils) two(s => { const c = [0, E.c[1] + hh * .175, E.c[2] + E.rz * .62 + hh * .27], q = onto(E.snout.mesh, c, unit([s * .5, -.3, 1])), r2 = scale * .058; put('nostril', 'dark', ball(q.p, [r2, r2 * 1.25, r2 * .4], [0, s * .4, s * .3], 16), { smooth: .2 }); });
    else if (nose && b.face !== 'beak' && b.face !== 'trunk') { const r2 = scale * (b.face === 'nose' ? .16 * (k.face || 1) : E.snout ? .15 : b.face === 'muzzle' ? .135 : .078); put('nose', 'dark', ball(add3(nose.p, nose.n, r2 * .12), [r2, r2 * .7, r2 * .55], [-.3, 0, 0], 20), { smooth: .32 }); }
    if (b.face === 'beak') { const q = spot(0, ey + .16), w = scale * .2 * (k.face || 1), a = add3(q.p, q.n, -w * .5); put('beak', 'beak', limb([a, add3(a, [0, .12, 1], w * .8), add3(a, [0, .3, 1], w * 1.75)], [w, w * .72, w * .16], { flat: { dir: [0, 1, 0], k: .72 } }), { smooth: .6, pile: .35 }); }
    if (b.face === 'trunk') { const q = spot(0, ey + .16), tl = D.trunk.tl, tw = D.trunk.tw, a = add3(q.p, q.n, -tw * .4); put('trunk', 'body', limb([a, add3(a, [0, .18, .5], tl * .5), add3(a, [0, .62, .62], tl * .85), add3(a, [0, .98, .86], tl * .88), add3(a, [0, 1, 1.22], tl * .84)], [tw * .62, tw * .56, tw * .46, tw * .38, tw * .33])); }
    if (b.extras.includes('cheeks')) { const r3 = scale * .13, pts = [-1, 1].map(s => spot(s * Math.min(.72, ex + .24), ey + .19).p); (host.patch ||= []).push({ tone: 'blush', test: (p, n) => n[2] > 0 && pts.some(q => ((p[0] - q[0]) / r3) ** 2 + ((p[1] - q[1]) / (r3 * .74)) ** 2 < 1), felt: true }); }
  }
  function eyeAt(q, r, s) { put(s > 0 ? 'eye-r' : 'eye-l', 'eye', ball(add3(q.p, q.n, r * .05), [r * .92, r * 1.06, r * .5], [0, Math.atan2(q.n[0], q.n[2]), 0], 24), { smooth: .06, eye: { r, c: add3(q.p, q.n, r * .05), n: q.n } }); }
  // the embroidered mouth: a short line down from the nose, and a curve each way
  function mouth(on, c, w, y0 = 0, rise = 0, abs = null) {
    const at = (x, y) => { const z = Math.sqrt(Math.max(.04, 1 - x * x - y * y)), q = E.flat ? spot(x, y) : onto(on, c, abs !== null ? [x * E.rx, y * E.ry, z * (E.rz || E.rx)] : [x, y, z]); return add3(q.p, q.n, .012); }, a = abs !== null ? abs + .055 : y0 - .02, step = abs !== null ? w / E.rx : .34, dn = abs !== null ? .062 : .24, t = Math.max(.02, w * .085);
    put('mouth', 'thread', limb([at(0, a), at(0, a + dn)], [t, t], { n: 5, m: 10 }), { smooth: .5 });
    two(s => put('mouth', 'thread', limb([at(0, a + dn), at(s * step * .42, a + dn * 1.75), at(s * step, a + dn * 1.42)], [t, t, t * .8], { n: 6, m: 10 }), { smooth: .5 }));
  }
  function smile(c, w, h) { const pts = [-1, -.6, -.2, .2, .6, 1].map(x => { const q = onto(E.on, [0, c[1] - h, c[2] - w * .4], unit([x * .95, h / w * (1 - x * x) * 1.6 + .1, 1 - Math.abs(x) * .55])); return add3(q.p, q.n, .01); }); put('mouth', 'thread', limb(pts, Math.max(.022, w * .03), { n: 6, m: 10 }), { smooth: .5 }); }

  // -- the ears --
  if (b.ears !== 'none' && D.ear && !E.fish) {
    const w = D.ear.w, O = evenly(D.ear.outline, 52), kind = b.ears;
    two(s => {
      const ang = { round: .78, pointed: .6, fox: .52, long: E.head ? .36 : .7, floppy: .7, big: 1.35, mouse: .8 }[kind], from = E.head ? E.c : E.top, q = onto(E.on, from, [s * Math.sin(ang) * (E.head ? E.rx : 1), -Math.cos(ang) * (E.head ? E.ry : 1), kind === 'floppy' ? .06 : -.02]);
      // V runs up the ear from its base (the outline rises toward -y, so V points down it), U across it, their cross the way it faces
      const lean = { round: .5, pointed: .28, fox: .24, long: .16, floppy: 0, big: 1.45, mouse: .62 }[kind]; let V = [-s * Math.sin(lean), Math.cos(lean), kind === 'long' ? .1 : .05], face = [s * .12, -.05, 1];
      if (kind === 'floppy') { V = unit([-s * .42, -.9, -.12]); face = [s * .7, 0, .71]; } if (kind === 'big') { V = unit([-s * .97, .2, .26]); face = [s * .1, 0, 1]; }
      V = unit(V); const N = unit(sub(face, V.map(v => v * dot(face, V)))), U = cross(V, N), sink = w * ({ long: .3, big: .16, floppy: .02 }[kind] ?? .3), at = kind === 'floppy' ? add3(add3(q.p, q.n, -w * .16), [s, 0, 0], w * .02) : add3(q.p, V, b.back === 'ruff' ? -u * .16 : sink), thick = w * (kind === 'long' ? .3 : kind === 'big' ? .16 : .3), P = O.map(([x, y]) => [s < 0 ? -x : x, y]);
      put(s > 0 ? 'ear-r' : 'ear-l', 'body', pad2(P, at, U, V, thick, { full: 2.6, bend: kind === 'long' ? -.14 : kind === 'big' ? .16 : .06, mid: [0, -w * ({ long: 1.4, floppy: .95, fox: .6, pointed: .42, big: .68, mouse: .72 }[kind] || .44)] }));
      if (kind !== 'floppy') { const mid = [0, -w * ({ long: 1.4, fox: .58, pointed: .42, big: .7, mouse: .72 }[kind] || .46)], inner = P.map(p => [mid[0] + (p[0] - mid[0]) * .66, mid[1] + (p[1] - mid[1]) * (kind === 'long' ? .8 : .68)]); put(s > 0 ? 'ear-in-r' : 'ear-in-l', 'contrast', pad2(inner, add3(at, N, thick * .3), U, V, thick * .52, { full: 3, bend: kind === 'long' ? -.14 : kind === 'big' ? .16 : .06, mid }), { pile: .6 }); }
    });
  }
  // -- horns and antennae --
  if (b.horns !== 'none' && D.horn && !E.fish) {
    const v = D.horn.u, from = E.head ? E.c : E.top, on = a => onto(E.on, from, [Math.sin(a) * (E.head ? E.rx : 1), -Math.cos(a) * (E.head ? E.ry : 1), .12]);
    if (b.horns === 'one') { const q = onto(E.on, from, [0, -1, .42]), d = unit([0, -1, .34]), a = add3(q.p, d, -v * .06), L = v * .54; put('horn', 'horn', limb([a, add3(a, d, L * .5), add3(a, d, L)], [v * .095, v * .055, v * .012]), { smooth: .3, pile: .2, seams: [p => { const h = dot(sub(p, a), d) / v, t = Math.atan2(p[0], p[2] - a[2] - h * v * .3) / (2 * PI); const f = h * 13 + t; return Math.max(0, 1 - Math.abs(f - Math.round(f)) / .13) * .8; }] }); }
    else two(s => {
      const q = on(s * (b.horns === 'antennae' ? .24 : .46)), a = add3(q.p, q.n, -v * .05), o = s;
      if (b.horns === 'antennae') { const tip = [a[0] + o * v * .16, a[1] - v * .46, a[2] + v * .08]; put('antenna', 'thread', limb([a, [a[0] + o * v * .05, a[1] - v * .25, a[2] + v * .02], tip], v * .022), { smooth: .5 }); put('antenna-tip', 'contrast', ball(tip, [v * .095, v * .095, v * .095]), { pile: 1.2 }); }
      else if (b.horns === 'antlers') { const t1 = [a[0] + o * v * .12, a[1] - v * .26, a[2]], t2 = [a[0] + o * v * .3, a[1] - v * .5, a[2] - v * .04]; put('antler', 'horn', limb([a, t1, t2], [v * .06, v * .05, v * .032]), { pile: .4 }); put('antler', 'horn', limb([add3(t1, [o * .02, .05, 0], v), [t1[0] + o * v * .19, t1[1] - v * .06, t1[2] + v * .03]], [v * .042, v * .028]), { pile: .4 }); put('antler', 'horn', limb([[t1[0] + o * v * .05, t1[1] - v * .1, t1[2]], [t1[0] - o * v * .04, t1[1] - v * .27, t1[2] + v * .03]], [v * .04, v * .028]), { pile: .4 }); }
      else put('horn', 'horn', limb([a, [a[0] + o * v * .07, a[1] - v * .18, a[2]], [a[0] + o * v * .05, a[1] - v * .38, a[2] - v * .06]], [v * .095, v * .068, v * .02]), { pile: .45 });
    });
  }

  // -- the arms --
  if (b.arms !== 'none' && D.arm) {
    const L = D.arm.L, r = D.arm.r;
    if (E.fish) two(s => { const q = onto(body.mesh, [0, E.R * 1.25, E.L * .1], [s, .15, 0]); put('fin', 'body', pad2(leaf(L, L * .4), add3(q.p, [s, 0, 0], -L * .08), unit([0, .2, 1]), unit([s, .62, -.42]), L * .16, { full: 2.4 })); });
    else { const y = b.body === 'torso' ? top + (H - top) * .2 : b.body === 'egg' ? foot * .5 : foot * .56; two(s => {
      const q = onto(body.mesh, [0, y, bodyC[2]], [s, b.body === 'torso' ? -.05 : 0, .1]), a = add3(q.p, [s, 0, 0], -r * .75);
      if (b.arms === 'flipper') put('arm', 'body', pad2(leaf(L * 1.12, L * .46), add3(a, [s, 0, 0], r * .3), unit([-s * .28, 0, 1]), unit([s * .52, 1, .06]), L * .2, { full: 2.4, bend: -s * .1 }));
      else if (b.arms === 'nub') put('arm', 'body', limb([a, add3(a, [s * .62, .3, .42], L * .8), add3(a, [s * .95, .62, .72], L)], [r * .95, r * 1.02, r * .9]));
      else if (b.arms === 'dangly') put('arm', 'body', limb([a, add3(a, [s * .36, .28, .16], L), add3(a, [s * .42, .62, .3], L), add3(a, [s * .36, .9, .46], L)], [r * .95, r * .86, r * .88, r * 1.25]));
      else put('arm', 'body', limb([add3(a, [0, -.02, 0], L), add3(a, [s * .34, .3, .12], L), add3(a, [s * .42, .62, .34], L), add3(a, [s * .34, .84, .56], L)], [r * .92, r * 1.02, r * 1.04, r * 1.08]));
    }); }
  }
  // -- the legs --
  if (b.legs !== 'none' && D.leg) {
    const G = D.leg, r = G.r;
    if (b.legs === 'feet') two(s => { const f = G.w; put('foot', 'body', ball([s * G.x, foot - f * .36, G.z], [f * .52, f * .4, f * .72], [0, s * .22, 0])); });
    else if (b.legs === 'tentacles') for (let i = 0; i < 8; i++) { const a = (i + .5) / 8 * 2 * PI, d = [Math.sin(a), 0, Math.cos(a)], R0 = G.ring, L = G.ll * 1.3, y = foot - r * 1.15; put('tentacle', 'body', limb([add3([0, y - r * 1.1, 0], d, R0 * .62), add3([0, y - r * .3, 0], d, R0 + L * .1), add3([0, foot - r * .82, 0], d, R0 + L * .38), add3([0, foot - r * .7, 0], d, R0 + L * .6), add3([0, foot - r * 1.5, 0], d, R0 + L * .74)], [r * 1.12, r * 1.05, r * .84, r * .62, r * .42]), { patch: [{ tone: 'contrast', test: (p, n) => n[1] > .55 }] }); }
    else if (b.legs === 'dangly') two(s => { const L = G.ll, x = G.x; put('leg', 'body', limb([[s * x * .8, foot - r * 1.5, G.z * .4], [s * x * 1.25, foot - r * 1.9, G.z + L * .3], [s * x * 1.7, foot - r * 1.05, G.z + L * .58], [s * x * 1.95, foot - r * 1.02, G.z + L * .74]], [r, r * .92, r * .9, r * .95])); put('foot', 'body', ball([s * x * 2.08, foot - r * .62, G.z + L * .86], [r * 1.35, r * .62, r * 1.75], [0, s * .35, 0])); });
    else if (b.legs === 'sitting') two(s => { const L = G.ll, z = G.z + L, a = [s * G.x, foot - r * 1.02, G.z - L * .1], e = [s * G.x * 1.42, foot - r * 1.12, z]; put('leg', 'body', limb([a, [s * G.x * 1.22, foot - r * 1.03, G.z + L * .5], e], [r * 1.02, r * .98, r * 1.1], { ends: [1, .55] })); put('foot-pad', 'contrast', ball(add3(e, [s * .14, -.04, 1], r * .47), [r * .74, r * .84, r * .24], [0, s * .16, 0]), { pile: .6 }); });
    else if (horiz) { const zs = [G.z0, G.z1]; for (const z of zs) two(s => { const y = bodyC[1] + D.dia * .3; put('leg', 'body', limb([[s * D.dia * .27, y, z], [s * D.dia * .33, foot - r * .8, z + r * .1]], [r * 1.12, r * 1.02])); put('paw', 'body', ball([s * D.dia * .33, foot - r * .62, z + r * .45], [r * 1.06, r * .62, r * 1.35])); }); }
    else { // four legs, sitting: the front two straight down from the chest, the hind two folded, a haunch and a long foot each
      const bh = H - top, x = Math.max(r * 1.04, bh * .165); two(s => {
        put('leg', 'body', limb([[s * x * .92, top + bh * .34, bh * .24], [s * x, top + bh * .6, bh * .35], [s * x * 1.03, foot - r * .9, bh * .385]], [r * 1.02, r * .95, r * .92])); put('paw', 'body', ball([s * x * 1.03, foot - r * .66, bh * .385 + r * .5], [r * 1.14, r * .67, r * 1.42]));
        put('haunch', 'body', ball([s * bh * .33, foot - bh * .235, bh * .0], [bh * .19, bh * .25, bh * .31], [-.35, 0, 0])); put('hind-paw', 'body', ball([s * bh * .4, foot - r * .62, bh * .29], [r * 1.12, r * .64, r * 1.85], [0, s * .3, 0])); }); }
  }
  // -- the tail --
  if (b.tail !== 'none' && D.tail) {
    const v = D.tail.u, kd = b.tail, y = E.fish ? E.c[1] - E.R * .09 : horiz ? bodyC[1] - D.dia * .14 : foot - (foot - top) * (kd === 'pom' ? .2 : .15);
    if (E.fish || kd === 'fluke' || kd === 'fin') { const at = E.fish ? [0, y, -E.L * .49] : horiz ? [0, y, bodyC[2] - D.len * .5] : onto(body.mesh, [0, y, 0], [0, 0, -1]).p, O = evenly(D.tail.outline, 60); put('tail', 'body', kd === 'fin' ? pad2(O, add3(at, [0, 0, 1], v * .1), [0, 1, 0], unit([0, -.05, -1]), v * .2, { full: 2.4 }) : pad2(O, add3(at, [0, 0, 1], v * .1), [1, 0, 0], unit([0, -.22, -1]), v * .2, { full: 2.4 })); }
    else {
      const q = horiz ? onto(body.mesh, [0, y, back.z1], [0, 0, -1]) : onto(body.mesh, [0, y, bodyC[2]], [0, 0, -1]), a = add3(q.p, q.n, -v * .1), W = horiz ? 0 : 1;
      if (kd === 'pom') put('tail', 'contrast', ball(add3(q.p, q.n, v * .16), [v * .3, v * .3, v * .28]), { pile: 1.7 });
      else if (kd === 'stub') put('tail', 'body', limb([a, add3(a, [0, -.5, -.8], v * .34)], [v * .19, v * .15]));
      else if (kd === 'curly') put('tail', 'body', limb(Array.from({ length: 12 }, (_, i) => { const t = i / 11 * PI * 3.2; return add3(a, [Math.sin(t) * .15, -Math.cos(t) * .15, -i / 11 * .55 - .05], v); }), v * .055));
      else if (kd === 'bushy') put('tail', b.back === 'crest' ? 'mane' : 'body', limb([a, add3(a, [.34 * W, .02, -.62], v), add3(a, [.98 * W, -.12, -.72 - .2 * (1 - W)], v), add3(a, [1.45 * W, -.52, -.42 - .5 * (1 - W)], v), add3(a, [1.58 * W, -.98, -.2 - .8 * (1 - W)], v)], [v * .13, v * .27, v * .36, v * .32, v * .12]), { pile: b.back === 'crest' ? 2.6 : 1.9 });
      else { const th = kd === 'spiked', R = th ? [.2, .165, .125, .085, .035] : [.085, .078, .075, .075, .07], P = [a, add3(a, [.3 * W, .06, -.55], v), add3(a, [.95 * W, .1 - .3 * (1 - W), -.62 - .3 * (1 - W)], v), add3(a, [1.5 * W, -.04 - .5 * (1 - W), -.28 - .6 * (1 - W)], v), add3(a, [1.72 * W, -.42 - .5 * (1 - W), .02 - .9 * (1 - W)], v)]; put('tail', 'body', limb(P, R.map(x => x * v)));
        if (th) for (let i = 1; i < 5; i++) { const p = add3(P[i], [0, -1, 0], R[i] * v * .7), d = unit(sub(P[Math.min(4, i + 1)], P[i - 1])); put('tail-spike', 'contrast', spike(p, d, [0, -1, 0], v * .24 * (1 - i * .09), v * .24), { pile: .6 }); }
        if (b.back === 'ruff') put('tail-tuft', 'mane', ball(P[4], [v * .15, v * .2, v * .15]), { pile: 2 }); }
    }
  }
  // -- the wings --
  if (b.wings !== 'none' && D.wing) { const v = D.wing.u, y = E.head ? top + (H - top) * .24 : foot * .46; two(s => { const bird = b.wings === 'bird' && !E.head, q = onto(body.mesh, [0, y, bodyC[2]], bird ? [s, -.05, -.06] : [s * .5, 0, -1]), O = evenly(D.wing.outline.map(([x, yy]) => [x * s, yy]), 64), out = unit(bird ? [s * .36, .92, .04] : [s * .95, -.3, -.12]), dn = unit(bird ? [0, .1, -1] : [s * .16, 1, 0]), U = out.map(c => c * s); put('wing', 'wing', pad2(O, add3(q.p, out, bird ? -v * .12 : -v * .04), U, unit(sub(dn, U.map(c => c * dot(U, dn)))), v * (b.wings === 'bat' ? .09 : .15), { full: 3 }), { pile: .8, seams: b.wings === 'bat' ? [p => { const d = sub(p, q.p), x = dot(d, out) / v, h = dot(d, dn) / v; return Math.max(...[-.42, -.12, .2].map(t => Math.max(0, 1 - Math.abs(h - x * t) * v / .05))) * (x > .1 ? .7 : 0); }] : [] }); }); }
  // -- down the back --
  if (b.back !== 'none') {
    const on = [body.mesh, ...(E.head ? [E.on] : [])], n = 7;
    const spine = horiz ? Array.from({ length: n }, (_, i) => { const z = mix(back.z0, back.z1, i / (n - 1)); return onto(body.mesh, [0, bodyC[1], z], [0, -1, 0]); })
      : [...(E.head ? [.05, .62, 1.12].map(a => onto(E.on, E.c, [0, -Math.cos(a) * E.ry, -Math.sin(a) * (E.rz || E.rx)])) : [.12, .5].map(a => onto(E.on, E.top, [0, -Math.cos(a), -Math.sin(a)]))), ...Array.from({ length: n }, (_, i) => { const y = E.head ? top + (H - top) * mix(.13, .82, i / (n - 1)) : foot * mix(.3, .84, i / (n - 1)); return onto(body.mesh, [0, y, bodyC[2]], [0, 0, -1]); })];
    void on;
    if (b.back === 'spikes') spine.forEach((q, i) => { const d = i < spine.length - 1 ? sub(spine[i + 1].p, q.p) : sub(q.p, spine[i - 1].p), m = Math.sin((i + 1.4) / (spine.length + 1.4) * PI), h = u * .3 * (.6 + .5 * m); put('spike', 'contrast', spike(add3(q.p, q.n, -h * .12), unit(d), q.n, h, Math.min(h * 1.15, Math.hypot(...d) * .96)), { pile: .6 }); });
    if (b.back === 'dorsal') { const q = spine[Math.floor(spine.length * .45)], h = D.dorsal.u; put('dorsal', 'body', pad2(evenly([[-h * .5, h * .1], [h * .45, h * .1], [h * .52, -h * .72], [h * .4, -h * .84], [h * .1, -h * .55], [-h * .3, -h * .16]], 48, 2), q.p, [0, 0, -1], [0, 1, 0], h * .22, { full: 2.4, mid: [h * .12, -h * .2] })); F.fin = q.p[2] - h * .5; }
    if (b.back === 'crest') { const P = spine.slice(0, E.head ? 5 : 4).map(q => add3(q.p, q.n, u * .02)); put('mane', 'mane', limb(P, P.map((_, i) => u * [.13, .18, .2, .17, .09][i])), { pile: 3 }); if (E.head) { const q = onto(E.on, E.c, [0, -1, .55]); put('forelock', 'mane', limb([P[0], add3(q.p, q.n, u * .03), add3(q.p, [.05, .3, .28], u * .3)], [u * .1, u * .09, u * .04]), { pile: 2.4 }); } }
    if (b.back === 'ruff') { const c = E.head ? E.c : [0, E.c[1], 0], rr = u * .17, kx = E.head ? 1.05 : .95, P = Array.from({ length: 25 }, (_, i) => { const a = i / 24 * 2 * PI; return [c[0] + Math.sin(a) * E.rx * kx, c[1] - Math.cos(a) * E.ry * (E.head ? 1.04 : 1), c[2] - (E.rz || E.rx) * .08 + (Math.cos(a) < 0 ? u * .05 : 0)]; }); put('mane', 'mane', limb(P, rr, { n: 4, m: 20 }), { pile: 3 }); if (E.head) put('mane-back', 'mane', ball([c[0], c[1] + E.ry * .06, c[2] - (E.rz || E.rx) * .4], [E.rx * 1.12, E.ry * 1.18, (E.rz || E.rx) * .86]), { pile: 3 }); }
  }
  // -- a belly patch and felt spots, sewn on the body --
  if (b.extras.includes('belly') && D.patch && !E.fish) { const { w, h } = D.patch, y = horiz ? bodyC[1] : E.head ? top + (H - top) * .56 : foot * .72, bc = onto(body.mesh, [0, y, bodyC[2]], [0, 0, 1]).p; (body.patch ||= []).push(horiz ? { tone: 'contrast', test: (p, n) => n[1] > .45 } : { tone: 'contrast', test: (p, n) => n[2] > -.1 && (p[0] / (w / 2)) ** 2 + ((p[1] - bc[1]) / (h / 2)) ** 2 < 1 }); }
  if (b.extras.includes('stripes')) { const t0 = horiz ? body.mesh : null, lo = E.head ? top + (H - top) * .3 : foot * .68, hi = foot * .97, w = (hi - lo) / 5; (body.patch ||= []).push({ tone: 'spot', test: p => { void t0; const t = horiz ? (back.z0 - p[2]) / Math.abs(back.z1 - back.z0) * 7 : (p[1] - lo) / w; return t > 0 && t < (horiz ? 7 : 5) && Math.floor(t) % 2 === 0; } }); }
  if (b.extras.includes('spots') && D.spot) { const r = D.spot.r, dirs = horiz ? null : [[.5, .28, -.9], [-.55, .4, -.8], [.1, .55, -1], [.95, .34, .25], [-.98, .52, .1], [.8, .66, -.5], [-.35, .16, -.9]], pts = horiz ? [.16, .38, .6, .82].flatMap((t, i) => [-1, 1].map(s => onto(body.mesh, [0, bodyC[1], back.z0 + (back.z1 - back.z0) * t], [s, i % 2 ? -.5 : -.15, 0]).p)) : dirs.map(([x, t, z]) => onto(body.mesh, [0, foot * t, 0], [x, 0, z]).p); (body.patch ||= []).push({ tone: 'spot', felt: true, test: p => pts.some(q => (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2 < r * r) }); }
  // stand it on the ground: the size it is made at, measured over every part
  const box = { lo: [Infinity, Infinity, Infinity], hi: [-Infinity, -Infinity, -Infinity] }; for (const p of parts) for (let i = 0; i < p.mesh.pos.length; i++) { const c = i % 3, v = p.mesh.pos[i]; if (v < box.lo[c]) box.lo[c] = v; if (v > box.hi[c]) box.hi[c] = v; }
  // where the stuffing opening is closed by hand and where the label is sewn in, for the drawing
  // (`path(len)` is that length of the seam as it lies on the stuffed body, just inside its edge, clear of a fin set into the same seam)
  const seam = (at, dir, ax) => len => Array.from({ length: 9 }, (_, i) => { const o = at + (i / 8 - .5) * len, p = onto(body.mesh, ax === 'z' ? [0, bodyC[1], o] : [o, bodyC[1], bodyC[2]], [0, dir, 0]).p; return [ax === 'z' ? -o : o, p[1] - dir * .11]; });
  const plumb = (x, y) => len => [[x, y - len / 2], [x, y + len / 2]];
  const hole = E.fish ? { view: 'side', path: len => seam(E.fin ? E.fin - len / 2 - .2 : bodyC[2] - D.spot.r, -1, 'z')(len) } : horiz ? { view: 'side', path: seam((back.z0 + back.z1) / 2, 1, 'z') } : b.body === 'pillow' || b.body === 'cloud' ? { view: 'back', path: seam(0, 1, 'x') } : { view: 'back', path: plumb(0, E.head ? top + (H - top) * .52 : foot * .55) };
  const lb = onto(body.mesh, [0, horiz ? bodyC[1] : E.head ? top + (H - top) * .62 : foot * .74, bodyC[2]], horiz ? [-1, 0, 0] : [-1, 0, -.12]).p;
  return { parts, box, horizontal: horiz, hole, label: [-lb[0], lb[1]] };
}
// a pointed oval: a fin, a flipper (its length down from 0)
const leaf = (L, w) => evenly([[-w * .32, 0], [-w * .5, L * .4], [-w * .36, L * .8], [0, L], [w * .36, L * .8], [w * .5, L * .4], [w * .32, 0], [0, -L * .03]], 48, 2);
// one spike: a soft triangle standing on a line
function spike(at, along, out, h, w) { return pad2(evenly([[-w / 2, h * .1], [-w * .3, -h * .4], [0, -h], [w * .3, -h * .4], [w / 2, h * .1], [0, h * .18]], 36, 2), at, along, out.map(v => -v), w * .42, { full: 2.2, mid: [0, -h * .25] }); }
// an outline as m points evenly round it, rounded first when asked
function evenly(P, m, round = 0) {
  let a = P; for (let k = 0; k < round; k++) { const o = []; for (let i = 0; i < a.length; i++) { const p = a[i], q = a[(i + 1) % a.length]; o.push([p[0] * .75 + q[0] * .25, p[1] * .75 + q[1] * .25], [p[0] * .25 + q[0] * .75, p[1] * .25 + q[1] * .75]); } a = o; }
  const L = [0]; for (let i = 0; i < a.length; i++) { const p = a[i], q = a[(i + 1) % a.length]; L.push(L[i] + Math.hypot(q[0] - p[0], q[1] - p[1])); }
  const T = L[a.length], out = []; let s = 0; for (let i = 0; i < m; i++) { const d = i / m * T; while (s < a.length - 1 && L[s + 1] <= d) s++; const t = (d - L[s]) / ((L[s + 1] - L[s]) || 1), p = a[s], q = a[(s + 1) % a.length]; out.push([mix(p[0], q[0], t), mix(p[1], q[1], t)]); } return out;
}

// ---- seen from a side ----
const VIEWS = { front: [0, 0], back: [PI, 0], side: [PI / 2, 0], hero: [-.5, .16] };
// the view's axes: right, down, toward the eye. A side view has the nose to the left
export function axesOf({ view, az, el } = {}) { const [a, e] = VIEWS[view] || [az ?? 0, el ?? 0], ca = Math.cos(a), sa = Math.sin(a), ce = Math.cos(e), se = Math.sin(e), r = [ca, 0, -sa], f = [sa * ce, -se, ca * ce]; return { r, d: [sa * se, ce, ca * se], f }; }
export function softOutlines(toy, view = 'front') {
  const A = axesOf({ view }); return toy.parts.filter(p => !p.eye && p.id !== 'mouth').map(p => { const P = [], Q = p.mesh.pos; let z = -Infinity; for (let i = 0; i < Q.length; i += 3) { const v = [Q[i], Q[i + 1], Q[i + 2]]; P.push([dot(v, A.r), dot(v, A.d)]); z = Math.max(z, dot(v, A.f)); } return { id: p.id, tone: p.tone, z, pts: hull(P) }; });
}
function hull(P) { const S = P.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]), c = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), half = L => { const h = []; for (const p of L) { while (h.length > 1 && c(h[h.length - 2], h[h.length - 1], p) <= 0) h.pop(); h.push(p); } h.pop(); return h; }; return [...half(S), ...half(S.reverse())]; }

const hexOf = h => { const n = parseInt(String(h).slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255].map(v => (v / 255) ** 2.2); }, TONE = Uint8Array.from({ length: 16384 }, (_, i) => Math.round(255 * (i / 16383) ** (1 / 2.2)));
// how each cloth's pile looks: its length (in), how it lies (0 straight out, 1 combed flat), how it curls, how it catches the light
export const PILES = { minky: { len: .11, lie: .55, curl: .12, sheen: .5 }, shortpile: { len: .15, lie: .5, curl: .2, sheen: .36 }, velboa: { len: .09, lie: .7, curl: .08, sheen: .46 }, fleece: { len: .12, lie: .2, curl: .9, sheen: .16 }, fur: { len: .42, lie: .62, curl: .35, sheen: .4 }, terry: { len: .12, lie: .1, curl: 1, sheen: .12 }, boucle: { len: .16, lie: .1, curl: 1.3, sheen: .12 }, velvet: { len: .05, lie: .8, curl: .05, sheen: .75 }, suede: { len: .03, lie: .6, curl: .1, sheen: .12 }, leather: { len: 0, lie: 0, curl: 0, sheen: .1, gloss: .3 }, vegan: { len: 0, lie: 0, curl: 0, sheen: .1, gloss: .4 } };
export function softPicture(toy, { view = 'front', az, el, px = 720, colours = {}, pile = 'minky', eyes = 'safety', pad = .5 } = {}) {
  const A = axesOf(az === undefined && el === undefined ? { view } : { az, el }), K = PILES[pile] || PILES.minky, L = unit(add3(add3(A.f.map(v => v * .72), A.r, -.5), [0, -1, 0], .78)); // the light: over the viewer's left shoulder
  // the frame
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; const V = toy.parts.map(p => { const P = p.mesh.pos, n = P.length / 3, o = new Float32Array(n * 3); for (let i = 0; i < n; i++) { const a = P[i * 3], b = P[i * 3 + 1], c = P[i * 3 + 2], x = a * A.r[0] + b * A.r[1] + c * A.r[2], y = a * A.d[0] + b * A.d[1] + c * A.d[2]; o[i * 3] = x; o[i * 3 + 1] = y; o[i * 3 + 2] = a * A.f[0] + b * A.f[1] + c * A.f[2]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } return o; });
  const made = { x0, y0, x1, y1 }; pad = Math.max(pad, K.len * Math.max(...toy.parts.map(p => (p.smooth === undefined ? p.pile : 0))) * 1.35 + .1); x0 -= pad; y0 -= pad; x1 += pad; y1 += pad; const s = px / Math.max(x1 - x0, y1 - y0), W = Math.ceil((x1 - x0) * s), Ht = Math.ceil((y1 - y0) * s), N = W * Ht;
  const Z = new Float32Array(N).fill(-1e9), ID = new Int16Array(N).fill(-1), NX = new Float32Array(N), NY = new Float32Array(N), NZ = new Float32Array(N);
  toy.parts.forEach((p, k) => { const o = V[k], I = p.mesh.idx, M = p.mesh.nor; for (let i = 0; i < I.length; i += 3) {
    const a = I[i], b = I[i + 1], c = I[i + 2], ax = (o[a * 3] - x0) * s, ay = (o[a * 3 + 1] - y0) * s, bx = (o[b * 3] - x0) * s, by = (o[b * 3 + 1] - y0) * s, cx = (o[c * 3] - x0) * s, cy = (o[c * 3 + 1] - y0) * s, D = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay); if (Math.abs(D) < 1e-9) continue;
    const nx0 = Math.max(0, Math.floor(Math.min(ax, bx, cx))), nx1 = Math.min(W - 1, Math.ceil(Math.max(ax, bx, cx))), ny0 = Math.max(0, Math.floor(Math.min(ay, by, cy))), ny1 = Math.min(Ht - 1, Math.ceil(Math.max(ay, by, cy)));
    for (let y = ny0; y <= ny1; y++) for (let x = nx0; x <= nx1; x++) { const qx = x + .5, qy = y + .5, w0 = ((bx - qx) * (cy - qy) - (cx - qx) * (by - qy)) / D, w1 = ((cx - qx) * (ay - qy) - (ax - qx) * (cy - qy)) / D, w2 = 1 - w0 - w1; if (w0 < -1e-5 || w1 < -1e-5 || w2 < -1e-5) continue; const z = w0 * o[a * 3 + 2] + w1 * o[b * 3 + 2] + w2 * o[c * 3 + 2], j = y * W + x; if (z <= Z[j]) continue; Z[j] = z; ID[j] = k; NX[j] = w0 * M[a * 3] + w1 * M[b * 3] + w2 * M[c * 3]; NY[j] = w0 * M[a * 3 + 1] + w1 * M[b * 3 + 1] + w2 * M[c * 3 + 1]; NZ[j] = w0 * M[a * 3 + 2] + w1 * M[b * 3 + 2] + w2 * M[c * 3 + 2]; } } });
  // the shadow one part throws on another: the depth seen from the light
  const lr = unit(cross([0, 1, 0], L)), ld = cross(L, lr), S = 420, sh = new Float32Array(S * S).fill(-1e9); let u0 = Infinity, v0 = Infinity, u1 = -Infinity, v1 = -Infinity; const Q = toy.parts.map(p => { const P = p.mesh.pos, n = P.length / 3, o = new Float32Array(n * 3); for (let i = 0; i < n; i++) { const v = [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]], a = dot(v, lr), b = dot(v, ld); o[i * 3] = a; o[i * 3 + 1] = b; o[i * 3 + 2] = dot(v, L); if (a < u0) u0 = a; if (a > u1) u1 = a; if (b < v0) v0 = b; if (b > v1) v1 = b; } return o; }), ls = (S - 4) / Math.max(u1 - u0, v1 - v0);
  toy.parts.forEach((p, k) => { const o = Q[k], I = p.mesh.idx; for (let i = 0; i < I.length; i += 3) { const [a, b, c] = [I[i], I[i + 1], I[i + 2]], g = q => [(o[q * 3] - u0) * ls + 2, (o[q * 3 + 1] - v0) * ls + 2, o[q * 3 + 2]], [ax, ay, az2] = g(a), [bx, by, bz] = g(b), [cx, cy, cz] = g(c), D = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay); if (Math.abs(D) < 1e-9) continue; for (let y = Math.max(0, Math.floor(Math.min(ay, by, cy))); y <= Math.min(S - 1, Math.max(ay, by, cy)); y++) for (let x = Math.max(0, Math.floor(Math.min(ax, bx, cx))); x <= Math.min(S - 1, Math.max(ax, bx, cx)); x++) { const w0 = ((bx - x) * (cy - y) - (cx - x) * (by - y)) / D, w1 = ((cx - x) * (ay - y) - (ax - x) * (cy - y)) / D, w2 = 1 - w0 - w1; if (w0 < -.01 || w1 < -.01 || w2 < -.01) continue; const z = w0 * az2 + w1 * bz + w2 * cz; if (z > sh[y * S + x]) sh[y * S + x] = z; } } });
  const size = Math.max(x1 - x0, y1 - y0), bias = size * .034, TAP = Array.from({ length: 28 }, (_, i) => { const a = i * 2.399963, r = 13 * Math.sqrt(i / 28); return [Math.cos(a) * r, Math.sin(a) * r]; }), lit = (v, n) => { const a = (dot(v, lr) - u0) * ls + 2, b = (dot(v, ld) - v0) * ls + 2, z = dot(v, L), nl = Math.max(.22, dot(n, L)), gx = -dot(n, lr) / nl / ls, gy = -dot(n, ld) / nl / ls; let t = 0; for (const [dx, dy] of TAP) { const x = Math.round(a + dx), y = Math.round(b + dy); if (x < 0 || y < 0 || x >= S || y >= S) { t++; continue; } const d = sh[y * S + x] - z - Math.max(0, gx * dx + gy * dy); t += 1 - clamp((d - bias * .55) / (bias * .9), 0, 1); } return t / TAP.length; }; // each tap measured from the surface's own slope, so a round body does not shade itself
  // the dark of a fold: how much stands in front, close by
  const rad = size * .045 * s, R2 = rng(7), OFF = Array.from({ length: 14 }, (_, i) => { const a = i * 2.399963, r = rad * Math.sqrt((i + .5) / 14); return [Math.round(Math.cos(a) * r), Math.round(Math.sin(a) * r)]; }), span = size * .06;
  // both change slowly over a part, so they are worked out at every few points of it and filled in between, never across from one part to another
  const coarse = (step, at) => { const F = new Float32Array(N).fill(-1); for (let y = 0; y < Ht; y += step) for (let x = 0; x < W; x += step) { const j = y * W + x; if (ID[j] >= 0) F[j] = at(j, x, y); }
    for (let y = 0; y < Ht; y++) { const y0 = y - y % step, fy = (y - y0) / step; for (let x = 0; x < W; x++) { const j = y * W + x, x0 = x - x % step, fx = (x - x0) / step; if (ID[j] < 0 || (!fx && !fy)) continue; let t = 0, w = 0;
      for (let c = 0; c < 4; c++) { const X = x0 + (c & 1) * step, Y = y0 + (c >> 1) * step; if (X >= W || Y >= Ht) continue; const q = Y * W + X, k = ((c & 1) ? fx : 1 - fx) * ((c >> 1) ? fy : 1 - fy); if (k > 0 && ID[q] === ID[j] && Math.abs(Z[q] - Z[j]) < size * .05) { t += F[q] * k; w += k; } } F[j] = w > .2 ? t / w : at(j, x, y); } } return F; };
  const fold = (j, x, y) => { const n = [NX[j], NY[j], NZ[j]], nl = Math.hypot(n[0], n[1], n[2]) || 1, nz = Math.max(.3, dot(n, A.f) / nl), gx = -dot(n, A.r) / nl / nz / s, gy = -dot(n, A.d) / nl / nz / s, ph = ((x * 7 + y * 13) % 11) / 11 * PI / 3, cp = Math.cos(ph), sp = Math.sin(ph); let o = 0; for (const [ox, oy] of OFF) { const dx = Math.round(ox * cp - oy * sp), dy = Math.round(ox * sp + oy * cp), X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= W || Y >= Ht) continue; const d = Z[Y * W + X] - Z[j] - Math.max(0, gx * dx + gy * dy); /* over what the surface's own slope brings */ if (d > size * .004) o += d < span ? 1 : Math.max(0, 1 - (d - span) / (span * 3)); } return 1 - .62 * (o / OFF.length); };
  const fine = Math.max(1, Math.round(px / 260)), AO = coarse(fine, fold);
  // what each point is: its cloth, its light
  const body = colours.body || '#e9dccb', tones = { body, contrast: colours.contrast || '#f6efe4', mane: colours.mane || colours.contrast || '#c99b6b', horn: colours.horn || '#ecd291', wing: colours.wing || colours.contrast || body, beak: colours.beak || '#f0a63c', dark: colours.features || '#2a2422', thread: colours.features || '#2a2422', eye: '#0d0b0a', blush: colours.blush || '#f0a79c', spot: colours.spot || colours.contrast || '#d9c3a8' }, T = Object.fromEntries(Object.entries(tones).map(([k, v]) => [k, hexOf(v)]));
  const C = new Float32Array(N * 3), al = new Float32Array(N), B = new Float32Array(N * 3), at = (x, y, z) => [0, 1, 2].map(c => A.r[c] * x + A.d[c] * y + A.f[c] * z), furred = new Uint8Array(N), light = new Float32Array(N);
  const SH = coarse(fine + 1, (j, x, y) => { const n = unit([NX[j], NY[j], NZ[j]]); return dot(n, L) > -.36 ? lit(at((x + .5) / s + x0, (y + .5) / s + y0, Z[j]), n) : 1; });
  for (let y = 0; y < Ht; y++) for (let x = 0; x < W; x++) {
    const j = y * W + x, k = ID[j]; if (k < 0) continue; const p = toy.parts[k], n = unit([NX[j], NY[j], NZ[j]]), v = at((x + .5) / s + x0, (y + .5) / s + y0, Z[j]); let tone = p.tone, felt = false; if (p.patch) for (const q of p.patch) if (q.test(v, n)) { tone = q.tone; felt = Boolean(q.felt); }
    const c = T[tone] || T.body, nl = dot(n, L), nv = Math.max(0, dot(n, A.f)), shd = nl > -.3 ? mix(1, SH[j], clamp((nl + .3) / .4, 0, 1)) : 1, up = .5 - .5 * n[1], rim = (1 - nv) ** 2.6; let seam = 0; if (p.seams) for (const q of p.seams) seam = Math.max(seam, q(v, n) || 0);
    // light wraps round a pile (it is let in between the hairs), and an edge seen along the nap is paler
    let I = .4 + .2 * up + .78 * Math.max(0, (nl + .5) / 1.5) ** 1.2 * (.5 + .5 * shd); I *= AO[j] * (1 - .3 * seam); light[j] = I; let sp = 0;
    if (p.smooth !== undefined) { const h = unit(add3(L, A.f)), g = Math.max(0, dot(n, h)); sp = p.eye ? .16 * g ** 18 : (1 - p.smooth) * .28 * g ** 22; I = p.eye ? .5 + .5 * I : I; } else if (K.gloss && !felt) { const h = unit(add3(L, A.f)); sp = .22 * Math.max(0, dot(n, h)) ** (6 / K.gloss); }
    for (let q = 0; q < 3; q++) { B[j * 3 + q] = c[q]; C[j * 3 + q] = c[q] * I + sp + (p.smooth === undefined ? rim * K.sheen * .22 * (.35 + .65 * c[q]) * (.4 + .6 * shd) : 0); } al[j] = 1; furred[j] = p.smooth === undefined && !felt && K.len > 0 ? 1 : 0;
  }
  // the pile, hair by hair, the far ones first
  if (K.len > 0) {
    const step = Math.max(1, Math.round(px / 560)), H2 = []; for (let y = 0; y < Ht; y += step) for (let x = 0; x < W; x += step) { const X = Math.min(W - 1, x + Math.floor(R2() * step)), Y = Math.min(Ht - 1, y + Math.floor(R2() * step)), j = Y * W + X; if (ID[j] >= 0 && furred[j]) H2.push(j); }
    H2.sort((a, b) => Z[a] - Z[b]);
    const dab = (r, op, j, g) => { if (r < 0 || r >= N) return; const R = r * 3, J = j * 3, was = al[r]; if (was <= 0) { al[r] = op; C[R] = B[J] * g; C[R + 1] = B[J + 1] * g; C[R + 2] = B[J + 2] * g; return; }
      const out = ID[r] < 0, k = out ? op / Math.max(op, was) * .6 : op; C[R] += (B[J] * g - C[R]) * k; C[R + 1] += (B[J + 1] * g - C[R + 1]) * k; C[R + 2] += (B[J + 2] * g - C[R + 2]) * k; if (out) al[r] = was + (1 - was) * op; };
    for (const j of H2) { const p = toy.parts[ID[j]], X = j % W, Y = (j - X) / W, n = unit([NX[j], NY[j], NZ[j]]), len = K.len * p.pile * (.7 + .6 * R2()), nx = dot(n, A.r), ny = dot(n, A.d);
      // brushed down and outward, with a little of its own mind; the nap turns slowly over the toy
      const wob = Math.sin(X / s * 1.9 + Math.sin(Y / s * 1.3) * 1.7) * .5 + (R2() - .5) * (1 + K.curl * 1.6), lie = K.lie * (p.pile > 2 ? .75 : 1), gx = wob * .55, gy = .85; let dx = nx * (1.25 - lie) + (gx - nx * (gx * nx + gy * ny)) * lie, dy = ny * (1.25 - lie) + (gy - ny * (gx * nx + gy * ny)) * lie; const px2 = len * s, m = Math.max(2, Math.ceil(px2 * Math.max(.35, Math.hypot(dx, dy)))), v = .8 + R2() * .42, cu = (R2() - .5) * K.curl * 1.5, a0 = .5, z = Z[j], I = light[j];
      const nv = Math.max(0, dot(n, A.f)), tip = 1.1 + K.sheen * .5 * (1 - nv); let fx = X + .5, fy = Y + .5; const ux = dx * px2 / m, uy = dy * px2 / m;
      for (let i = 0; i < m; i++) { const t = i / m, a = cu * t * 2, ca = 1 - a * a / 2, sa = a; fx += ux * ca - uy * sa; fy += ux * sa + uy * ca; const ix = Math.floor(fx), iy = Math.floor(fy); if (ix < 0 || iy < 0 || ix >= W || iy >= Ht) break; const q = iy * W + ix; if (Z[q] > z + size * .012 && ID[q] !== ID[j]) break; if (ID[q] >= 0 && !furred[q] && Z[q] > z - size * .02) break;
        const o = a0 * (1 - t * .55), g = I * v * mix(.86, tip, t), wd = Math.abs(fx - ix - .5); dab(q, o * (1 - wd * .5), j, g); dab(q + (fx - ix > .5 ? 1 : -1), o * wd * .7, j, g); } }
  }
  // the eyes last: the glint that brings it to life, always the same way round
  for (const p of toy.parts) if (p.eye && dot(p.eye.n, A.f) > .12) { const c = add3(p.eye.c, p.eye.n, p.eye.r * .45), f = Math.min(1, dot(p.eye.n, A.f) * 1.6), X = (dot(c, A.r) - x0) * s, Y = (dot(c, A.d) - y0) * s, r = p.eye.r * s, z = dot(c, A.f), dab = (dx, dy, k, o) => { const a = X + dx * r * f, b = Y + dy * r, R = r * k; for (let y = Math.floor(b - R - 1); y <= b + R + 1; y++) for (let x = Math.floor(a - R - 1); x <= a + R + 1; x++) { if (x < 0 || y < 0 || x >= W || y >= Ht) continue; const j = y * W + x; if (toy.parts[ID[j]] !== p) continue; const t = clamp(R + .6 - Math.hypot((x + .5 - a) / Math.max(.4, f), y + .5 - b), 0, 1) * o; for (let q = 0; q < 3; q++) C[j * 3 + q] = mix(C[j * 3 + q], 1, t); } }; void z; if (eyes !== 'felt') { dab(-.3, -.36, eyes === 'embroidered' ? .22 : .27, .96); dab(.28, .34, .13, eyes === 'embroidered' ? .25 : .5); } else dab(-.26, -.3, .2, .8); }
  const rgb = new Uint8ClampedArray(N * 3), a = new Uint8ClampedArray(N); for (let j = 0; j < N; j++) { a[j] = Math.round(255 * clamp(al[j], 0, 1)); for (let q = 0; q < 3; q++) rgb[j * 3 + q] = TONE[clamp(C[j * 3 + q] * 16383, 0, 16383) | 0]; }
  return { w: W, h: Ht, scale: s, box: { x0, y0, x1: x0 + W / s, y1: y0 + Ht / s }, made, rgb, a };
}
// the colour carried out past the edge, so that a JPEG's blocks do not bring the ground's colour into the outline
function bleed({ w, h, rgb, a }) { const out = rgb.slice(), on = new Uint8Array(w * h); for (let i = 0; i < on.length; i++) on[i] = a[i] > 40 ? 1 : 0; let todo = []; for (let i = 0; i < on.length; i++) if (on[i]) todo.push(i); for (let k = 0; k < 18 && todo.length; k++) { const next = []; for (const i of todo) { const x = i % w; for (const j of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < on.length && !on[j]) { on[j] = 1; out[j * 3] = out[i * 3]; out[j * 3 + 1] = out[i * 3 + 1]; out[j * 3 + 2] = out[i * 3 + 2]; next.push(j); } } todo = next; } const mean = [0, 0, 0]; let n = 0; for (let i = 0; i < on.length; i += 7) if (on[i]) { n++; for (let c = 0; c < 3; c++) mean[c] += out[i * 3 + c]; } for (let i = 0; i < on.length; i++) if (!on[i]) for (let c = 0; c < 3; c++) out[i * 3 + c] = mean[c] / (n || 1); return out; }
export function softImage(toy, o = {}) { const p = softPicture(toy, o), grey = new Uint8ClampedArray(p.w * p.h * 3); for (let i = 0; i < p.a.length; i++) grey[i * 3] = grey[i * 3 + 1] = grey[i * 3 + 2] = p.a[i]; return { href: jpegOf(p.w, p.h, bleed(p), o.quality || 86), mask: jpegOf(p.w, p.h, grey, 74), box: p.box, made: p.made, w: p.w, h: p.h }; }

// ---- a baseline JPEG (ITU T.81, its own example tables), written here because the page and the service both need one at once, without waiting ----
const ZIG = [0, 1, 5, 6, 14, 15, 27, 28, 2, 4, 7, 13, 16, 26, 29, 42, 3, 8, 12, 17, 25, 30, 41, 43, 9, 11, 18, 24, 31, 40, 44, 53, 10, 19, 23, 32, 39, 45, 52, 54, 20, 22, 33, 38, 46, 51, 55, 60, 21, 34, 37, 47, 50, 56, 59, 61, 35, 36, 48, 49, 57, 58, 62, 63];
const QY = [16, 11, 10, 16, 24, 40, 51, 61, 12, 12, 14, 19, 26, 58, 60, 55, 14, 13, 16, 24, 40, 57, 69, 56, 14, 17, 22, 29, 51, 87, 80, 62, 18, 22, 37, 56, 68, 109, 103, 77, 24, 35, 55, 64, 81, 104, 113, 92, 49, 64, 78, 87, 103, 121, 120, 101, 72, 92, 95, 98, 112, 100, 103, 99], QC = [17, 18, 24, 47, 99, 99, 99, 99, 18, 21, 26, 66, 99, 99, 99, 99, 24, 26, 56, 99, 99, 99, 99, 99, 47, 66, 99, 99, 99, 99, 99, 99, ...Array(32).fill(99)];
const DCY = [[0, 1, 5, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0], [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]], DCC = [[0, 3, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0], [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]];
const HX = s => s.match(/../g).map(v => parseInt(v, 16));
const ACY = [[0, 2, 1, 3, 3, 2, 4, 3, 5, 5, 4, 4, 0, 0, 1, 125], HX('01020300041105122131410613516107227114328191a1082342b1c11552d1f02433627282090a161718191a25262728292a3435363738393a434445464748494a535455565758595a636465666768696a737475767778797a838485868788898a92939495969798999aa2a3a4a5a6a7a8a9aab2b3b4b5b6b7b8b9bac2c3c4c5c6c7c8c9cad2d3d4d5d6d7d8d9dae1e2e3e4e5e6e7e8e9eaf1f2f3f4f5f6f7f8f9fa')];
const ACC = [[0, 2, 1, 2, 4, 4, 3, 4, 7, 5, 4, 4, 0, 1, 2, 119], HX('0001020311040521310612415107617113223281081442 91a1b1c109233352f0156272d10a162434e125f11718191a262728292a35363738393a434445464748494a535455565758595a636465666768696a737475767778797a82838485868788898a92939495969798999aa2a3a4a5a6a7a8a9aab2b3b4b5b6b7b8b9bac2c3c4c5c6c7c8c9cad2d3d4d5d6d7d8d9dae2e3e4e5e6e7e8e9eaf2f3f4f5f6f7f8f9fa'.replace(/ /g, ''))];
const codes = ([n, v]) => { const t = []; let c = 0, k = 0; for (let i = 0; i < 16; i++) { for (let j = 0; j < n[i]; j++) t[v[k++]] = [c++, i + 1]; c <<= 1; } return t; };
const COS = Array.from({ length: 64 }, (_, i) => { const u = i >> 3, x = i & 7; return (u ? .5 : Math.SQRT1_2 / 2) * Math.cos((2 * x + 1) * u * PI / 16); });
export function jpegOf(w, h, rgb, quality = 85) {
  const f = quality < 50 ? 5000 / quality : 200 - quality * 2, q = T => T.map(v => clamp(Math.floor((v * f + 50) / 100), 1, 255)), qy = q(QY), qc = q(QC), out = [], b = v => out.push(v & 255), w2 = v => { b(v >> 8); b(v); }, zz = T => { const o = []; T.forEach((v, i) => { o[ZIG[i]] = v; }); return o; };
  w2(0xffd8); w2(0xffe0); w2(16); for (const v of [74, 70, 73, 70, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]) b(v); w2(0xffdb); w2(132); b(0); zz(qy).forEach(b); b(1); zz(qc).forEach(b); w2(0xffc0); w2(17); b(8); w2(h); w2(w); b(3); for (const v of [1, 0x11, 0, 2, 0x11, 1, 3, 0x11, 1]) b(v);
  w2(0xffc4); w2(2 + [DCY, ACY, DCC, ACC].reduce((s, t) => s + 17 + t[1].length, 0)); [[0, DCY], [0x10, ACY], [1, DCC], [0x11, ACC]].forEach(([id, t]) => { b(id); t[0].forEach(b); t[1].forEach(b); }); w2(0xffda); w2(12); b(3); for (const v of [1, 0, 2, 0x11, 3, 0x11, 0, 63, 0]) b(v);
  let bits = 0, nb = 0; const put = (c, n) => { bits = (bits << n) | (c & ((1 << n) - 1)); nb += n; while (nb >= 8) { nb -= 8; const v = (bits >> nb) & 255; out.push(v); if (v === 255) out.push(0); } bits &= (1 << nb) - 1; }, H = [[codes(DCY), codes(ACY)], [codes(DCC), codes(ACC)]], prev = [0, 0, 0], blk = new Float64Array(64), tmp = new Float64Array(64), z = new Int32Array(64);
  const cat = v => { let a = Math.abs(v), n = 0; while (a) { n++; a >>= 1; } return n; };
  for (let by = 0; by < h; by += 8) for (let bx = 0; bx < w; bx += 8) for (let c = 0; c < 3; c++) {
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { const j = (Math.min(h - 1, by + y) * w + Math.min(w - 1, bx + x)) * 3, R = rgb[j], G = rgb[j + 1], B = rgb[j + 2]; blk[y * 8 + x] = c === 0 ? .299 * R + .587 * G + .114 * B - 128 : c === 1 ? -.168736 * R - .331264 * G + .5 * B : .5 * R - .418688 * G - .081312 * B; }
    for (let y = 0; y < 8; y++) for (let u = 0; u < 8; u++) { let t = 0; for (let x = 0; x < 8; x++) t += blk[y * 8 + x] * COS[u * 8 + x]; tmp[y * 8 + u] = t; }
    const T = c ? qc : qy; for (let u = 0; u < 8; u++) for (let v = 0; v < 8; v++) { let t = 0; for (let y = 0; y < 8; y++) t += tmp[y * 8 + u] * COS[v * 8 + y]; z[ZIG[v * 8 + u]] = Math.round(t / T[v * 8 + u]); }
    const [dc, ac] = H[c ? 1 : 0], d = z[0] - prev[c]; prev[c] = z[0]; let n = cat(d); put(...dc[n]); if (n) put(d < 0 ? d + (1 << n) - 1 : d, n); let last = 63; while (last > 0 && !z[last]) last--; let run = 0; for (let i = 1; i <= last; i++) { if (!z[i]) { run++; continue; } while (run > 15) { put(...ac[0xf0]); run -= 16; } n = cat(z[i]); put(...ac[(run << 4) | n]); put(z[i] < 0 ? z[i] + (1 << n) - 1 : z[i], n); run = 0; } if (last < 63) put(...ac[0]); }
  if (nb) put((1 << (8 - nb)) - 1, 8 - nb); w2(0xffd9);
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/', s = []; for (let i = 0; i < out.length; i += 3) { const a = out[i], c = out[i + 1], d = out[i + 2]; s.push(A[a >> 2] + A[((a & 3) << 4) | ((c ?? 0) >> 4)] + (c === undefined ? '=' : A[((c & 15) << 2) | ((d ?? 0) >> 6)]) + (d === undefined ? '=' : A[d & 63])); }
  return `data:image/jpeg;base64,${s.join('')}`;
}
