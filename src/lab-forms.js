// The Design Lab's curved shapes (docs/design-lab.md, "Curved parts"). Boxes, tubes and balls make a prototype; a headband, a tonearm, an ear pad
// and a turned foot need two more ways to make a shape, both kept as a few numbers on the part (`form`):
//
//   sweep  a section carried along a smooth path: { kind: 'sweep', path: [[x,y,z], …], sec: [w, t], r, up: [x,y,z], taper: [[u, kw, kt], …], closed, ends }
//          w lies along `up` as far as the path allows, t across it; r rounds the section's corners (half the thinner side makes it a stadium)
//   turn   a closed outline turned about an axis: { kind: 'turn', axis: 'x'|'y'|'z', pts: [[radius, along], …], oval: [ka, kb], fine }
//
// Everything is in mm from the middle of the part. The engineering (volumes, weights, what touches what), the drawing, the STL and the 3D view all
// take the same shape from here, so what is shown is what is made. No browser and no three.js in this file.
const num = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) ? Math.min(Math.max(n, lo), hi) : d; }, r2 = v => Math.round(v * 100) / 100;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], len = a => Math.hypot(a[0], a[1], a[2]), unit = a => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export const FORMS = { sweep: 'Swept (a section along a curve)', turn: 'Turned (an outline round an axis)' };

export function cleanForm(f) {
  if (!f || typeof f !== 'object' || !FORMS[f.kind]) return null;
  if (f.kind === 'sweep') {
    const path = (Array.isArray(f.path) ? f.path : []).slice(0, 90).map(q => [0, 1, 2].map(k => r2(num(q?.[k], -2000, 2000, 0)))).filter((q, i, a) => !i || len(sub(q, a[i - 1])) > .05); if (path.length < 2) return null;
    const w = r2(num(f.sec?.[0], .3, 1000, 5)), t = r2(num(f.sec?.[1], .3, 1000, 5)), up = unit([0, 1, 2].map(k => num(f.up?.[k], -1, 1, k === 1 ? 1 : 0)));
    const taper = (Array.isArray(f.taper) ? f.taper : []).slice(0, 40).map(q => [r2(num(q?.[0], 0, 1, 0)), r2(num(q?.[1], .05, 6, 1)), r2(num(q?.[2], .05, 6, 1))]).sort((a, b) => a[0] - b[0]);
    return { kind: 'sweep', path, sec: [w, t], r: r2(num(f.r, 0, Math.min(w, t) / 2, Math.min(w, t) / 2)), up, ...(taper.length ? { taper } : {}), ...(f.closed && path.length > 2 ? { closed: true } : {}), ...(f.ends === 'round' && !f.closed ? { ends: 'round' } : {}) };
  }
  const pts = (Array.isArray(f.pts) ? f.pts : []).slice(0, 160).map(q => [r2(num(q?.[0], 0, 2000, 0)), r2(num(q?.[1], -2000, 2000, 0))]).filter((q, i, a) => !i || Math.hypot(q[0] - a[i - 1][0], q[1] - a[i - 1][1]) > .009); if (pts.length < 3) return null;
  return { kind: 'turn', axis: ['x', 'y', 'z'].includes(f.axis) ? f.axis : 'z', pts, oval: [0, 1].map(k => Math.round(num(f.oval?.[k], .1, 10, 1) * 1e4) / 1e4) };
}

// ---- helpers for writing shapes ----
// an outline with its corners rounded: each corner [a, b, r]; `open`: the first and last are ends
export function rounded(pts, { open = false, n = 6 } = {}) {
  const out = [], N = pts.length; pts.forEach((q, i) => { const r = q[2] || 0, a = pts[(i + N - 1) % N], b = pts[(i + 1) % N]; if (!r || (open && (i === 0 || i === N - 1))) return out.push([q[0], q[1]]);
    const u = [a[0] - q[0], a[1] - q[1]], v = [b[0] - q[0], b[1] - q[1]], lu = Math.hypot(...u), lv = Math.hypot(...v), c = Math.max(-1, Math.min(1, (u[0] * v[0] + u[1] * v[1]) / (lu * lv))), half = Math.acos(c) / 2, d = Math.min(r / Math.tan(half), lu * .499, lv * .499), rr = d * Math.tan(half); if (d < 1e-6 || half > 1.56) return out.push([q[0], q[1]]);
    const p1 = [q[0] + u[0] / lu * d, q[1] + u[1] / lu * d], p2 = [q[0] + v[0] / lv * d, q[1] + v[1] / lv * d], bis = [u[0] / lu + v[0] / lv, u[1] / lu + v[1] / lv], lb = Math.hypot(...bis), m = [q[0] + bis[0] / lb * rr / Math.sin(half), q[1] + bis[1] / lb * rr / Math.sin(half)], a0 = Math.atan2(p1[1] - m[1], p1[0] - m[0]); let da = Math.atan2(p2[1] - m[1], p2[0] - m[0]) - a0; while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI;
    for (let k = 0; k <= n; k++) out.push([m[0] + rr * Math.cos(a0 + da * k / n), m[1] + rr * Math.sin(a0 + da * k / n)]); }); return out; }
// points on a superellipse (p = 2 is an ellipse, more is squarer) from angle a0 to a1
export const superArc = (a, b, p, a0, a1, n) => Array.from({ length: n + 1 }, (_, i) => { const t = a0 + (a1 - a0) * i / n, c = Math.cos(t), s = Math.sin(t); return [a * Math.sign(c) * Math.abs(c) ** (2 / p), b * Math.sign(s) * Math.abs(s) ** (2 / p)]; });

// ---- the path, smoothed and cut into equal steps, with which way the section faces at each ----
const CACHE = new WeakMap(), memo = (f, k, make) => { let m = CACHE.get(f); if (!m) CACHE.set(f, m = new Map()); if (!m.has(k)) m.set(k, make()); return m.get(k); };
export function framesOf(f, n = 48) { return memo(f, 'f' + n, () => {
  const P = f.path, N = P.length, at = i => (f.closed ? P[(i + N) % N] : P[Math.max(0, Math.min(N - 1, i))]), raw = [], S = f.closed ? N : N - 1;
  for (let i = 0; i < S; i++) { const a = at(i - 1), b = at(i), c = at(i + 1), d = at(i + 2), m = N === 2 ? 1 : 8; for (let k = 0; k < m; k++) { const t = k / m, t2 = t * t, t3 = t2 * t; raw.push(N === 2 ? add(b, sub(c, b), t) : [0, 1, 2].map(j => .5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t2 + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t3))); } } raw.push(f.closed ? raw[0] : at(N - 1));
  const L = [0]; for (let i = 1; i < raw.length; i++) L.push(L[i - 1] + len(sub(raw[i], raw[i - 1]))); const all = L.at(-1), out = []; let j = 0;
  const step = f.closed ? n : n - 1; for (let i = 0; i < n; i++) { const s = all * i / step; while (j < L.length - 2 && L[j + 1] < s) j++; const u = (s - L[j]) / Math.max(1e-9, L[j + 1] - L[j]); out.push({ p: add(raw[j], sub(raw[j + 1], raw[j]), Math.min(1, u)), s, u: s / all }); }
  // the taper runs smoothly through its stops, level only where it turns (a level stop at every one made a waisted stem ripple), and never past them
  const slopes = f.taper && [1, 2].map(k => { const T = f.taper, m = T.map(() => 0), d = T.slice(1).map((q, i) => (q[k] - T[i][k]) / Math.max(1e-9, q[0] - T[i][0])); for (let i = 1; i < T.length - 1; i++) if (d[i - 1] * d[i] > 0) m[i] = 2 / (1 / d[i - 1] + 1 / d[i]); return m; });
  const tk = u => { const T = f.taper; if (!T) return [1, 1]; if (u <= T[0][0]) return [T[0][1], T[0][2]]; for (let i = 1; i < T.length; i++) if (u <= T[i][0]) { const h = Math.max(1e-9, T[i][0] - T[i - 1][0]), x = (u - T[i - 1][0]) / h, x2 = x * x, x3 = x2 * x; return [1, 2].map(k => { const m = slopes[k - 1]; return Math.max(.02, (2 * x3 - 3 * x2 + 1) * T[i - 1][k] + (x3 - 2 * x2 + x) * h * m[i - 1] + (3 * x2 - 2 * x3) * T[i][k] + (x3 - x2) * h * m[i]); }); } return [T.at(-1)[1], T.at(-1)[2]]; };
  let last = null; for (let i = 0; i < n; i++) { const a = out[f.closed ? (i + n - 1) % n : Math.max(0, i - 1)].p, b = out[f.closed ? (i + 1) % n : Math.min(n - 1, i + 1)].p, t = unit(sub(b, a)); let w = add(f.up, t, -dot(f.up, t)); if (len(w) < .05) w = last ? add(last, t, -dot(last, t)) : cross(t, Math.abs(t[2]) < .9 ? [0, 0, 1] : [1, 0, 0]); w = unit(w); last = w; const k = tk(out[i].u); Object.assign(out[i], { t, w, b: cross(t, w), kw: k[0], kt: k[1] }); }
  out.length_ = all; return out; }); }
// round the section, from the middle of one broad side: [across w, across t]
function section(w, t, r, m) { const pts = []; r = Math.min(r, w / 2, t / 2); const cs = [[w / 2 - r, t / 2 - r, 0], [-w / 2 + r, t / 2 - r, 1], [-w / 2 + r, -t / 2 + r, 2], [w / 2 - r, -t / 2 + r, 3]]; for (const [x, y, q] of cs) for (let i = 0; i <= m; i++) { const a = (q + i / m) * Math.PI / 2; pts.push([x + r * Math.cos(a), y + r * Math.sin(a)]); } return pts; }

// ---- its surface: { pos: [x,y,z…], uv (mm along, mm round), idx, normals are the caller's }, closed and wound outward ----
export function surfaceMesh(f, { fine = 1 } = {}) { return memo(f, 'm' + fine, () => {
  const pos = [], uv = [], idx = [], quad = (a, b, c, d) => idx.push(a, b, c, a, c, d);
  if (f.kind === 'sweep') {
    const L = framesOf(f, 24).length_, n = Math.max(f.closed ? 24 : 2, Math.min(260, Math.round((f.path.length === 2 && !f.taper ? 2 : Math.max(16, L / 3.5)) * fine))), F = framesOf(f, n), m = Math.max(2, Math.round((f.r > 0 ? 5 : 1) * fine)), rows = [], [w, t] = f.sec, ring = (o, k, along, off) => { const S = section(w * o.kw * k, t * o.kt * k, Math.min(f.r * Math.min(o.kw, o.kt) * k, Math.min(w * o.kw, t * o.kt) * k / 2), m), at = pos.length / 3; let s = 0; S.forEach((q, i) => { const p = add(add(add(o.p, o.w, q[0]), o.b, q[1]), o.t, off); pos.push(...p); if (i) s += Math.hypot(q[0] - S[i - 1][0], q[1] - S[i - 1][1]); uv.push(along, s); }); rows.push([at, S.length]); };
    const bulge = f.ends === 'round' ? 5 : 0, R = o => Math.min(w * o.kw, t * o.kt) / 2; for (let i = bulge; i > 0; i--) { const a = i / bulge * Math.PI / 2 * .97; ring(F[0], 1 - (1 - Math.cos(a)) * (t * F[0].kt <= w * F[0].kw ? 1 : 1), 0, -Math.sin(a) * R(F[0])); }
    F.forEach(o => ring(o, 1, o.s, 0)); for (let i = 1; i <= bulge; i++) { const a = i / bulge * Math.PI / 2 * .97; ring(F.at(-1), Math.cos(a), L, Math.sin(a) * R(F.at(-1))); }
    const K = rows[0][1], M = rows.length; for (let i = 0; i < (f.closed ? M : M - 1); i++) { const a = rows[i][0], b = rows[(i + 1) % M][0]; for (let j = 0; j < K; j++) quad(a + j, a + (j + 1) % K, b + (j + 1) % K, b + j); }
    if (!f.closed) for (const [at, flip] of [[rows[0][0], true], [rows.at(-1)[0], false]]) { const c = pos.length / 3, mid = [0, 0, 0]; for (let j = 0; j < K; j++) for (let k = 0; k < 3; k++) mid[k] += pos[(at + j) * 3 + k] / K; const base = c + 1; pos.push(...mid); uv.push(0, 0); for (let j = 0; j < K; j++) { pos.push(pos[(at + j) * 3], pos[(at + j) * 3 + 1], pos[(at + j) * 3 + 2]); uv.push(0, 0); } for (let j = 0; j < K; j++) flip ? idx.push(c, base + (j + 1) % K, base + j) : idx.push(c, base + j, base + (j + 1) % K); }
  } else {
    const n = Math.round(56 * fine), Q = f.pts, N = Q.length, A = 'xyz'.indexOf(f.axis), B = (A + 1) % 3, C = (A + 2) % 3; let s = 0;
    // a corner sharper than about 25° keeps its edge: the outline's point is laid down twice there
    const edge = i => { const a = Q[(i + N - 1) % N], q = Q[i], b = Q[(i + 1) % N], u = [q[0] - a[0], q[1] - a[1]], v = [b[0] - q[0], b[1] - q[1]]; return (u[0] * v[0] + u[1] * v[1]) / ((Math.hypot(...u) || 1) * (Math.hypot(...v) || 1)) < .9; };
    const row = (q, s) => { const at = pos.length / 3; for (let j = 0; j <= n; j++) { const a = j / n * 2 * Math.PI, p = [0, 0, 0]; p[A] = q[1]; p[B] = q[0] * f.oval[0] * Math.cos(a); p[C] = q[0] * f.oval[1] * Math.sin(a); pos.push(...p); uv.push(j / n * 2 * Math.PI * Math.max(q[0], 1), s); } return at; };
    let from = row(Q[0], 0); const first = from; for (let i = 1; i <= N; i++) { const q = Q[i % N], z = Q[i - 1]; s += Math.hypot(q[0] - z[0], q[1] - z[1]); const to = i === N && !edge(0) ? first : row(q, s); for (let j = 0; j < n; j++) { if (q[0] < 1e-6 && z[0] < 1e-6) continue; if (z[0] < 1e-6) idx.push(from + j, to + j + 1, to + j); else if (q[0] < 1e-6) idx.push(from + j, from + j + 1, to + j); else quad(from + j, from + j + 1, to + j + 1, to + j); } from = i < N && edge(i) ? row(q, s) : to; }
  }
  let v = 0; for (let i = 0; i < idx.length; i += 3) { const [a, b, c] = [idx[i], idx[i + 1], idx[i + 2]].map(k => [pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]]); v += dot(a, cross(b, c)); } if (v < 0) for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]];
  return { pos, uv, idx, volume: Math.abs(v) / 6 }; }); }
export const trisOf = (f, fine = .7) => memo(f, 't' + fine, () => { const { pos, idx } = surfaceMesh(f, { fine }), T = []; for (const i of idx) T.push([pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]]); return T; });
export function extentOf(f) { return memo(f, 'e', () => { const { pos } = surfaceMesh(f), lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (let i = 0; i < pos.length; i++) { lo[i % 3] = Math.min(lo[i % 3], pos[i]); hi[i % 3] = Math.max(hi[i % 3], pos[i]); } return { lo, hi }; }); }
export const volumeOf = f => surfaceMesh(f).volume;
// put the middle of its box on the part's middle; what it was moved by is given back
export function centred(f) { const c = cleanForm(f), e = extentOf(c), m = e.lo.map((v, k) => r2((v + e.hi[k]) / 2)); if (c.kind === 'sweep') c.path = c.path.map(q => sub(q, m).map(r2)); else { const A = 'xyz'.indexOf(c.axis); c.pts = c.pts.map(q => [q[0], r2(q[1] - m[A])]); for (let k = 0; k < 3; k++) if (k !== A) m[k] = 0; } return { form: c, by: m, size: e.hi.map((v, k) => v - e.lo[k]) }; }

// ---- is a point (from the part's middle) in its material? ----
const inRound = (x, y, w, t, r, e) => { const ax = Math.abs(x), ay = Math.abs(y); if (ax > w / 2 + e || ay > t / 2 + e) return false; r = Math.min(r, w / 2, t / 2); const cx = w / 2 - r, cy = t / 2 - r; return !(ax > cx && ay > cy && (ax - cx) ** 2 + (ay - cy) ** 2 > (r + e) ** 2); };
export function holds(f, d, e = 1e-6) {
  if (f.kind === 'turn') { const A = 'xyz'.indexOf(f.axis), B = (A + 1) % 3, C = (A + 2) % 3, r = Math.hypot(d[B] / f.oval[0], d[C] / f.oval[1]), z = d[A], P = f.pts; let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const a = P[i], b = P[j]; if ((a[1] > z) !== (b[1] > z) && r < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0]) c = !c; const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, u = Math.max(0, Math.min(1, ((r - a[0]) * (b[0] - a[0]) + (z - a[1]) * (b[1] - a[1])) / (l * l))); if (Math.hypot(r - a[0] - u * (b[0] - a[0]), z - a[1] - u * (b[1] - a[1])) <= e + 2e-3) return true; } return c; }
  const ex = extentOf(f); for (let k = 0; k < 3; k++) if (d[k] < ex.lo[k] - .1 || d[k] > ex.hi[k] + .1) return false;
  const L = framesOf(f, 24).length_, n = Math.max(24, Math.min(200, Math.round(L / 3))), F = framesOf(f, n), N = f.closed ? n : n - 1; let best = null, bd = Infinity;
  for (let i = 0; i < N; i++) { const a = F[i], b = F[(i + 1) % n], ab = sub(b.p, a.p), u = Math.max(0, Math.min(1, dot(sub(d, a.p), ab) / (dot(ab, ab) || 1))), q = add(a.p, ab, u), k = len(sub(d, q)); if (k < bd) { bd = k; best = { a, b, u, q, end: !f.closed && ((i === 0 && u === 0) || (i === N - 1 && u === 1)) }; } }
  const { a, b, u, q, end } = best, w = unit(add(a.w, sub(b.w, a.w), u)), t = unit(add(a.t, sub(b.t, a.t), u)), v = sub(d, q), kw = a.kw + (b.kw - a.kw) * u, kt = a.kt + (b.kt - a.kt) * u, along = Math.abs(dot(v, t)); let k = 1;
  if (end && along > .02 + e) { if (f.ends !== 'round') return false; const R = Math.min(f.sec[0] * kw, f.sec[1] * kt) / 2; if (along > R) return false; k = Math.sqrt(1 - (along / R) ** 2); }
  return inRound(dot(v, w), dot(v, cross(t, w)), f.sec[0] * kw * k, f.sec[1] * kt * k, f.r * Math.min(kw, kt) * k, e + 2e-3); }
// points over its surface, about n of them
export function samples(f, n = 700) { return memo(f, 's' + n, () => { const { pos } = surfaceMesh(f), k = Math.max(1, Math.floor(pos.length / 3 / n)), out = []; for (let i = 0; i < pos.length / 3; i += k) out.push([pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]]); return out; }); }
