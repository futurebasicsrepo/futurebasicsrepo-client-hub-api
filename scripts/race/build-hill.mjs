// The ground a street of its own is laid on, where that street climbs: real heights, from the United States Geological Survey.
//
//   node scripts/race/build-hill.mjs california-street     (after build-real.mjs, which finds the crossings) asks the USGS for the heights and writes src/race/real/california-street-hill.json
//
// The heights are the 3D Elevation Program's bare-earth model (public domain): the ground with its buildings and trees taken away. They are
// saved as a grid turned to run along the street, so that every row of it crosses the road square: the road comes out level from kerb to
// kerb and falls only the way it really falls. Within the road's own width a height is the street's own profile (the middle of the readings
// across it, evened out from crossing to crossing); outside it the ground eases into the survey.
//
// { x0, y0: where the grid starts (metres, as the game drives); ax, ay: the way it runs; du, dv, nu, nv: its steps and size; z: the heights
// in centimetres, sixteen bits each, row by row across the street }. src/race/hills.js reads it.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const ID = process.argv[2]; if (!ID) { console.error('which street? node scripts/race/build-hill.mjs california-street'); process.exit(1); }
const doc = JSON.parse(readFileSync(new URL('../../src/race/circuits.json', import.meta.url), 'utf8')), c = (doc.runs || []).find(x => x.id === ID);
if (!c) { console.error(`no street called ${ID}`); process.exit(1); }
const k = Math.cos(c.center[0] * Math.PI / 180), XY = (la, lo) => [(lo - c.center[1]) * 111320 * k, (la - c.center[0]) * 110540], LL = (x, y) => [c.center[0] + y / 110540, c.center[1] + x / (111320 * k)];
const P = c.points.map(p => XY(p[0], p[1])), n = P.length, clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// a plain, uncompressed 32-bit TIFF, which is what the survey's server sends
function tiff(b) {
  const le = b[0] === 0x49, u16 = o => le ? b.readUInt16LE(o) : b.readUInt16BE(o), u32 = o => le ? b.readUInt32LE(o) : b.readUInt32BE(o), f32 = o => le ? b.readFloatLE(o) : b.readFloatBE(o), at = u32(4), t = {};
  for (let i = 0; i < u16(at); i++) { const o = at + 2 + i * 12, type = u16(o + 2), count = u32(o + 4), size = type === 3 ? 2 : 4; if (type !== 3 && type !== 4) continue; const p = count * size <= 4 ? o + 8 : u32(o + 8); t[u16(o)] = Array.from({ length: count }, (_, j) => type === 3 ? u16(p + j * 2) : u32(p + j * 4)); }
  if (t[259][0] !== 1) throw new Error('the heights came compressed'); const W = t[256][0], H = t[257][0], out = new Float32Array(W * H);
  if (t[324]) { const tw = t[322][0], th = t[323][0], across = Math.ceil(W / tw); t[324].forEach((o, i) => { const x0 = (i % across) * tw, y0 = Math.floor(i / across) * th; for (let y = 0; y < th && y0 + y < H; y++) for (let x = 0; x < tw && x0 + x < W; x++) out[(y0 + y) * W + x0 + x] = f32(o + (y * tw + x) * 4); }); }
  else { const rows = t[278][0]; t[273].forEach((o, i) => { for (let y = 0; y < rows && i * rows + y < H; y++) for (let x = 0; x < W; x++) out[(i * rows + y) * W + x] = f32(o + (y * W + x) * 4); }); }
  return { W, H, out };
}
const PAD = 470, xs = P.map(p => p[0]), ys = P.map(p => p[1]), [S, Wl] = LL(Math.min(...xs) - PAD * 1.2, Math.min(...ys) - PAD * 1.2), [N, E] = LL(Math.max(...xs) + PAD * 1.2, Math.max(...ys) + PAD * 1.2);
const wide = Math.round((E - Wl) * 111320 * k / 3), high = Math.round((N - S) * 110540 / 3);
// asked for in tiles: the server gives up on a large picture
const TILE = 220, cols = Math.ceil(wide / TILE), rowsN = Math.ceil(high / TILE), dem = { W: wide, H: high, out: new Float32Array(wide * high) };
async function tile(i, j) {
  const x0 = i * TILE, y0 = j * TILE, w = Math.min(TILE, wide - x0), h = Math.min(TILE, high - y0), lo = x => Wl + (E - Wl) * x / wide, la = y => N - (N - S) * y / high;
  const url = `https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage?bbox=${lo(x0).toFixed(7)},${la(y0 + h).toFixed(7)},${lo(x0 + w).toFixed(7)},${la(y0).toFixed(7)}&bboxSR=4326&imageSR=4326&size=${w},${h}&format=tiff&pixelType=F32&interpolation=RSP_BilinearInterpolation&f=image`;
  for (let go = 0; go < 6; go++) { try { const r = await fetch(url, { signal: AbortSignal.timeout(25000) }); if (r.ok && /tiff/.test(r.headers.get('content-type') || '')) { const t = tiff(Buffer.from(await r.arrayBuffer())); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) dem.out[(y0 + y) * wide + x0 + x] = t.out[y * t.W + x]; return; } } catch { /* ask again */ } await new Promise(ok => setTimeout(ok, 700 * (go + 1))); }
  throw new Error(`the heights did not come (tile ${i}, ${j})`);
}
const KEEP = process.argv[3]; // a file to keep the raw heights in, so a second go does not ask the survey again
if (KEEP && existsSync(KEEP)) { const b = readFileSync(KEEP); dem.out.set(new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length))); } else {
  const jobs = []; for (let j = 0; j < rowsN; j++) for (let i = 0; i < cols; i++) jobs.push([i, j]); await Promise.all([0, 1, 2].map(async () => { while (jobs.length) await tile(...jobs.shift()); })); if (KEEP) writeFileSync(KEEP, Buffer.from(dem.out.buffer)); }
const read = (x, y) => { const [la, lo] = LL(x, y), u = clamp((lo - Wl) / (E - Wl) * dem.W - 0.5, 0, dem.W - 1.001), v = clamp((N - la) / (N - S) * dem.H - 0.5, 0, dem.H - 1.001), i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, g = (p, q) => { const h = dem.out[q * dem.W + p]; return h > 0 && h < 9000 ? h : 0; }; return (g(i, j) * (1 - a) + g(i + 1, j) * a) * (1 - b) + (g(i, j + 1) * (1 - a) + g(i + 1, j + 1) * a) * b; };
const soft = (x, y) => { let t = 0; for (const [dx, dy] of [[0, 0], [5, 0], [-5, 0], [0, 5], [0, -5], [4, 4], [4, -4], [-4, 4], [-4, -4]]) t += read(x + dx, y + dy); return t / 9; };

// ---------- the street's own profile: a height every two metres along the loop ----------
const seg = P.map((a, i) => { const b = P[(i + 1) % n], d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1e-6; return { x: a[0], y: a[1], tx: (b[0] - a[0]) / d, ty: (b[1] - a[1]) / d, d }; }); let L = 0; for (const s of seg) { s.s = L; L += s.d; }
const STEP = 2, count = Math.round(L / STEP), place = s => { let i = 0; while (i < n - 1 && seg[i + 1].s <= s) i++; const q = seg[i], t = s - q.s; return [q.x + q.tx * t, q.y + q.ty * t, q.tx, q.ty]; };
let prof = Array.from({ length: count }, (_, i) => { const [x, y, tx, ty] = place(i * L / count), r = [-6, -4, -2, 0, 2, 4, 6].map(o => read(x - ty * o, y + tx * o)).sort((a, b) => a - b); return r[3]; });
prof = prof.map((_, i) => { const r = []; for (let j = -4; j <= 4; j++) r.push(prof[(i + j + count) % count]); return r.sort((a, b) => a - b)[4]; }); // what stands alone (a cable car, a lorry) is not the street
// The survey is ten metres to the cell here, which leaves an even block looking lumpy. A block is graded evenly from one crossing to the next
// and levels off where the streets cross, so that is how it is laid: the surveyed height at each crossing, level across it, even between.
const crossings = JSON.parse(readFileSync(new URL(`../../src/race/real/${ID}.json`, import.meta.url), 'utf8')).cross.map(x => [seg[x[0]].s, x[3] / 20 + 4]).sort((p, q) => p[0] - q[0]);
const mean = (s, r) => { const v = []; for (let d = -r; d <= r; d += 2) v.push(prof[((Math.round((s + d) / L * count)) % count + count) % count]); v.sort((p, q) => p - q); return v.slice(Math.floor(v.length * 0.25), Math.ceil(v.length * 0.75)).reduce((t, x, _, m) => t + x / m.length, 0); };
const knots = crossings.flatMap(([s, r]) => { const h = mean(s, 10), run = (mean(s + 40, 10) - mean(s - 40, 10)) / 80; return [[s - r, h - run * r * 0.3], [s + r, h + run * r * 0.3]]; }); // a crossing keeps about a third of the hill's fall
for (let i = knots.length - 1; i > 0; i--) if (knots[i][0] - knots[i - 1][0] > 190) knots.splice(i, 0, ...[0.5].map(t => { const s = knots[i - 1][0] + (knots[i][0] - knots[i - 1][0]) * t; return [s, mean(s, 24)]; }));
prof = prof.map((_, i) => { const s = i * L / count, K = knots.length; let j = knots.findIndex(q => q[0] > s); const q = j < 0 ? [knots[0][0] + L, knots[0][1]] : knots[j], p = j < 0 ? knots[K - 1] : j === 0 ? [knots[K - 1][0] - L, knots[K - 1][1]] : knots[j - 1]; return p[1] + (q[1] - p[1]) * (s - p[0]) / Math.max(1e-6, q[0] - p[0]); });
const SIG = 2.4; prof = prof.map((_, i) => { let t = 0, w = 0; for (let j = -8; j <= 8; j++) { const g = Math.exp(-j * j / (2 * SIG * SIG)); t += prof[(i + j + count) % count] * g; w += g; } return t / w; }); // the breaks eased, over about ten metres
const along = s => { const f = ((s / L * count) % count + count) % count, i = Math.floor(f), a = f - i; return prof[i] * (1 - a) + prof[(i + 1) % count] * a; };
const toRoad = (x, y) => { let bd = Infinity, bs = 0; for (const q of seg) { const t = clamp((x - q.x) * q.tx + (y - q.y) * q.ty, 0, q.d), d = Math.hypot(x - q.x - q.tx * t, y - q.y - q.ty * t); if (d < bd) { bd = d; bs = q.s + t; } } return [bd, bs]; };

// ---------- the grid, turned to run along the skate run ----------
const from = c.skate ? c.skate.from : 4, to = c.skate ? c.skate.to : Math.floor(n * 0.42), A = P[from], B = P[to], AL = Math.hypot(B[0] - A[0], B[1] - A[1]), ax = (B[0] - A[0]) / AL, ay = (B[1] - A[1]) / AL;
const us = P.map(p => (p[0] - A[0]) * ax + (p[1] - A[1]) * ay), vs = P.map(p => -(p[0] - A[0]) * ay + (p[1] - A[1]) * ax), u0 = Math.min(...us) - PAD, u1 = Math.max(...us) + PAD, v0 = Math.min(...vs) - PAD, v1 = Math.max(...vs) + PAD, du = 6, dv = 8, nu = Math.ceil((u1 - u0) / du) + 1, nv = Math.ceil((v1 - v0) / dv) + 1;
const x0 = A[0] + ax * u0 - ay * v0, y0 = A[1] + ay * u0 + ax * v0, z = new Int16Array(nu * nv), FLAT = 12, EASE = 30;
for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const x = x0 + ax * i * du - ay * j * dv, y = y0 + ay * i * du + ax * j * dv, [d, s] = toRoad(x, y), g = soft(x, y); let t = clamp((d - FLAT) / (EASE - FLAT), 0, 1); t = t * t * (3 - 2 * t); z[j * nu + i] = Math.round((t < 1 ? along(s) * (1 - t) + g * t : g) * 100); }
const r2 = v => Math.round(v * 100) / 100, out = { id: ID, built: new Date().toISOString().slice(0, 10), source: 'Heights: USGS 3D Elevation Program (public domain)', x0: r2(x0), y0: r2(y0), ax: +ax.toFixed(6), ay: +ay.toFixed(6), du, dv, nu, nv, z: Buffer.from(z.buffer).toString('base64') };
const file = new URL(`../../src/race/real/${ID}-hill.json`, import.meta.url); writeFileSync(file, JSON.stringify(out));
const g = []; for (let i = from; i < to; i += 3) { const a = seg[i].s, b = seg[Math.min(to, i + 3)].s; g.push(Math.round((along(a) - along(b)) / (b - a) * 100)); }
console.log(`${ID}: ${nu} × ${nv} heights, ${(JSON.stringify(out).length / 1024).toFixed(0)} KB. The run: ${along(seg[from].s).toFixed(0)} m down to ${along(seg[to].s).toFixed(0)} m; per cent down, every ${Math.round(seg[3].s)} m: ${g.join(' ')}`);
