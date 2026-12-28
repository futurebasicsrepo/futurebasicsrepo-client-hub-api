// The photographed surfaces, trees and street objects every city shares (src/race/real: walls*.jpg, road-cracks.jpg, tree-*.webp, street.glb).
// Everything comes from Poly Haven and ambientCG, which give their scans to the public domain (CC0). See README.md beside this file.
//   node scripts/race/street/scans.mjs fetch <work>     download the scans (about 430 MB) into a folder of your own
//   node scripts/race/street/scans.mjs walls <work>     the wall surfaces and the road's cracks
//   node scripts/race/street/scans.mjs park <work>      the plywood and concrete of the skate run's ramps and ledges
//   node scripts/race/street/scans.mjs trees <work>     put the baked views of the trees together (after trees.py)
import { createRequire } from 'node:module'; import { existsSync, mkdirSync, writeFileSync, statSync } from 'node:fs'; import { dirname } from 'node:path'; import { execFileSync } from 'node:child_process';
const sharp = createRequire(import.meta.url)('sharp'), [, , step, work] = process.argv, OUT = new URL('../../../src/race/real/', import.meta.url).pathname; if (!work) { console.error('which folder?'); process.exit(1); }
const MODELS = ['tree_small_02', 'jacaranda_tree', 'fire_hydrant', 'modular_street_seating', 'street_lamp_01', 'planter_box_01', 'shrub_04'];
// the layers of walls.jpg, top to bottom, in the order fronts.js reads them, each with how much of its own colour it keeps: its light and dark
// are laid over a building's colour, so a strong tint of its own would show through. The sixth is the streaks water leaves (two pictures, red and green).
const WALLS = [['painted_plaster_wall', 0.35], ['brick_wall_006', 0.75], ['concrete_wall_006', 0.35], ['concrete_wall_008', 0.4], ['granite_tile_03', 0.6]], LEAKS = ['Leaking001', 'Leaking003'];
// what the ramps and ledges are made of: the scan, its name here, the average colour it is brought to, and how much of its own tint it keeps
const PARK = [['plywood', 'park-ply', [206, 172, 128], 0.8], ['scuffed_cement', 'park-cement', [176, 172, 163], 0.3]];
const linear = v => Math.pow(v / 255, 2.2), px = (f, n) => sharp(f).resize(n, n).removeAlpha().toColourspace('srgb').raw().toBuffer();

if (step === 'fetch') {
  const json = async u => (await fetch(u, { headers: { 'user-agent': 'asset-build' } })).json(), save = async (u, f) => { if (existsSync(f) && statSync(f).size) return; mkdirSync(dirname(f), { recursive: true }); const r = await fetch(u, { headers: { 'user-agent': 'asset-build' } }); if (!r.ok) throw new Error(`${u}: ${r.status}`); writeFileSync(f, Buffer.from(await r.arrayBuffer())); console.log(f); };
  for (const m of MODELS) { const g = (await json('https://api.polyhaven.com/files/' + m)).gltf['1k'].gltf; await save(g.url, `${work}/models/${m}/${m}.gltf`); for (const [k, i] of Object.entries(g.include)) await save(i.url, `${work}/models/${m}/${k}`); }
  for (const t of [...WALLS.map(w => w[0]), 'asphalt_02', ...PARK.map(p => p[0])]) { const d = await json('https://api.polyhaven.com/files/' + t); for (const [as, key] of [['d', 'Diffuse'], ['n', 'nor_gl'], ['r', 'Rough']]) await save((d[key] || d.arm)['1k'].jpg.url, `${work}/tex/${t}-${as}.jpg`); }
  for (const a of LEAKS) { await save(`https://ambientcg.com/get?file=${a}_1K-PNG.zip`, `${work}/tex/${a}.zip`); writeFileSync(`${work}/tex/${a}.png`, execFileSync('unzip', ['-p', `${work}/tex/${a}.zip`, `${a}_1K-PNG_Opacity.png`], { maxBuffer: 1 << 26 })); }
}

if (step === 'walls') {
  // A surface is evened out to an average of one and kept as the square root of a quarter of that (so 128 is "as it is"): fronts.js multiplies
  // the building's colour by it. The other picture holds its relief (red, green) and how rough it is (blue).
  const N = 512, C = Buffer.alloc(N * N * 18), M = Buffer.alloc(N * N * 18, 128);
  for (const [l, [name, keep]] of WALLS.entries()) { const [d, n, r] = await Promise.all(['d', 'n', 'r'].map(k => px(`${work}/tex/${name}-${k}.jpg`, N))), mean = [0, 0, 0]; for (let i = 0; i < d.length; i++) mean[i % 3] += linear(d[i]) / (N * N);
    for (let i = 0; i < N * N; i++) { const o = (l * N * N + i) * 3, c = [0, 1, 2].map(k => linear(d[i * 3 + k]) / mean[k]), y = c[0] * 0.3 + c[1] * 0.55 + c[2] * 0.15; for (let k = 0; k < 3; k++) C[o + k] = Math.min(255, Math.round(255 * Math.sqrt(Math.max(0, y + (c[k] - y) * keep) / 4))); M[o] = n[i * 3]; M[o + 1] = n[i * 3 + 1]; M[o + 2] = r[i * 3 + 1]; } }
  const run = await Promise.all(LEAKS.map(a => px(`${work}/tex/${a}.png`, N))), ch = run.map(b => b.length / N / N); for (let i = 0; i < N * N; i++) { const o = (5 * N * N + i) * 3; C[o] = run[0][i * ch[0]]; C[o + 1] = run[1][i * ch[1]]; C[o + 2] = 0; M[o + 2] = 200; }
  const raw = { raw: { width: N, height: N * 6, channels: 3 } }; await sharp(C, raw).jpeg({ quality: 82, chromaSubsampling: '4:4:4' }).toFile(OUT + 'walls.jpg'); await sharp(M, raw).jpeg({ quality: 80, chromaSubsampling: '4:4:4' }).toFile(OUT + 'walls-n.jpg');
  // the cracks in the road, kept the same way
  const S = 640, a = await px(`${work}/tex/asphalt_02-d.jpg`, S); let m = 0; for (const v of a) m += linear(v) / a.length; await sharp(Buffer.from(a.map(v => Math.min(255, Math.round(255 * Math.sqrt(linear(v) / m / 4))))), { raw: { width: S, height: S, channels: 3 } }).greyscale().jpeg({ quality: 78 }).toFile(OUT + 'road-cracks.jpg');
}

if (step === 'trees') for (const [k, name] of [['a', 'tree-street'], ['b', 'tree-broad']]) {
  // eight views into one picture, four across and two down (the top fifth of each, empty sky, is cut off), and the leaves' directions into another
  const W = 512, H = 410, C = Buffer.alloc(W * 4 * H * 2 * 4), D = Buffer.alloc(W * 4 * H * 2 * 3);
  for (let i = 0; i < 8; i++) for (const t of ['c', 'n']) { const d = await sharp(`${work}/bake/${k}-${t}${i}.png`).extract({ left: 0, top: 128, width: 640, height: 512 }).ensureAlpha().resize(W, H, { kernel: 'lanczos3' }).raw().toBuffer();
    // what is outside the leaves takes the colour of the leaves nearest it, so no dark line runs round them
    const pre = Buffer.from(d); for (let q = 0; q < W * H; q++) for (let c = 0; c < 3; c++) pre[q * 4 + c] = d[q * 4 + c] * d[q * 4 + 3] / 255; const blur = r => sharp(pre, { raw: { width: W, height: H, channels: 4 } }).blur(r).raw().toBuffer(), soft = await blur(6), wide = await blur(60);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const q = (y * W + x) * 4, a = d[q + 3], p = ((i >> 2) * H + y) * W * 4 + (i % 4) * W + x; for (let c = 0; c < 3; c++) { const s = soft[q + 3] > 12 ? soft[q + c] / soft[q + 3] * 255 : wide[q + 3] > 2 ? wide[q + c] / wide[q + 3] * 255 : t === 'n' ? 128 : 60, v = a > 200 ? d[q + c] : (d[q + c] * a + s * (255 - a)) / 255; (t === 'c' ? C : D)[p * (t === 'c' ? 4 : 3) + c] = Math.max(0, Math.min(255, v)); } if (t === 'c') C[p * 4 + 3] = a < 8 ? 0 : a; } }
  await sharp(C, { raw: { width: W * 4, height: H * 2, channels: 4 } }).webp({ quality: 74, alphaQuality: 70, exact: true, effort: 5 }).toFile(OUT + name + '.webp'); await sharp(D, { raw: { width: W * 4, height: H * 2, channels: 3 } }).resize(W * 2, H).webp({ quality: 70 }).toFile(OUT + name + '-n.webp');
}

if (step === 'park') for (const [scan, name, want, keep] of PARK) { const N = 512, d = await px(`${work}/tex/${scan}-d.jpg`, N), mean = [0, 0, 0]; for (let i = 0; i < d.length; i++) mean[i % 3] += d[i] / (N * N);
  const out = Buffer.alloc(d.length); for (let i = 0; i < N * N; i++) { const c = [0, 1, 2].map(k => d[i * 3 + k] / mean[k]), y = (c[0] + c[1] * 2 + c[2]) / 4; for (let k = 0; k < 3; k++) out[i * 3 + k] = Math.max(0, Math.min(255, want[k] * (y + (c[k] - y) * keep))); }
  await sharp(out, { raw: { width: N, height: N, channels: 3 } }).jpeg({ quality: 78, mozjpeg: true }).toFile(OUT + name + '.jpg'); }
