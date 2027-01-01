// The game's pictures in the form a graphics chip keeps them (KTX2, Basis Universal ETC1S): a quarter to an eighth of the memory of the same picture
// sent as a JPEG, so a phone can hold them at full size (docs/race.md, "Pictures a phone can hold"). The JPEG or WebP they come from stays where it is:
// it is what this reads, and what the game falls back on.
//   npm i --no-save ktx2-encoder@0.6.0
//   node scripts/race/ktx/encode.mjs pictures [name…]     real/<name>.jpg|webp → real/<name>.ktx2, upside down, as three.js wants them
//   node scripts/race/ktx/encode.mjs people [who…]        the colour pictures inside real/walk-<who>.glb, crew-<who>.glb and street.glb, in place
// It takes a minute or two for each million dots.
import { existsSync, readFileSync, writeFileSync, readdirSync } from 'node:fs'; import { pathToFileURL } from 'node:url'; import sharp from 'sharp';
const { encodeToKTX2 } = await import(process.env.KTX_FROM ? pathToFileURL(process.env.KTX_FROM + '/node_modules/ktx2-encoder/dist/node/index.js').href : 'ktx2-encoder'); // KTX_FROM: a folder it was installed in instead
const REAL = new URL('../../../src/race/real/', import.meta.url), PICTURES = [...['philadelphia', 'san-francisco', 'las-vegas', 'paris', 'tokyo', 'hong-kong', 'london', 'california-street'].map(c => c + '-ground'), 'tree-street', 'tree-broad', 'bar-brick', 'bar-wood', 'bar-floor', 'fans'];
const imageDecoder = async b => { const { data, info } = await sharp(b).ensureAlpha().raw().toBuffer({ resolveWithObject: true }); return { data: new Uint8Array(data), width: info.width, height: info.height }; };
export async function encode(bytes, { flip = false, quality = 128 } = {}) {
  const m = await sharp(bytes).metadata(); let s = sharp(bytes).resize(m.width & ~3, m.height & ~3, { fit: 'fill' }); if (flip) s = s.flip(); // whole blocks of 4 by 4
  return Buffer.from(await encodeToKTX2(new Uint8Array(await s.png().toBuffer()), { isUASTC: false, generateMipmap: true, qualityLevel: quality, compressionLevel: 2, isSetKTX2SRGBTransferFunc: true, isPerceptual: true, imageDecoder }));
}
// The clothes of the people on the street are marked in the picture's alpha (176) as cloth to be dyed (crowd-atlas.mjs, crowd.js), all in its top left quarter.
// Scraps of an old badge were left unmarked, and scraps of other cloth marked: islands in the wrong sea, which are given the look of what is round them.
export async function mend(bytes, who = '') {
  const { data: d, info } = await sharp(bytes).ensureAlpha().raw().toBuffer({ resolveWithObject: true }), N = info.width, H = N / 2, dyed = new Uint8Array(H * H), at = (x, y) => (y * N + x) * 4; let mended = 0;
  // the cuff of one sleeve was left in the old team's blue and orange; and the button on a pair of shorts is pink
  for (let y = Math.floor(H * 0.68); y < H * 0.87; y++) for (let x = Math.floor(H * 0.72); x < H; x++) { const o = at(x, y), [r, g, b, a] = d.subarray(o, o + 4); if (a < 219 || !['ada', 'bea', 'cleo'].includes(who)) continue; if ((r < b * 0.6 && b > 40) || (r > 120 && b < r * 0.6)) { const v = Math.min(224, Math.round((0.3 * r + 0.55 * g + 0.15 * b) / 92 * 214)); d[o] = d[o + 1] = d[o + 2] = Math.max(120, v); d[o + 3] = 176; } }
  if (who === 'bea') for (let y = Math.floor(H * 0.39); y < H * 0.47; y++) for (let x = Math.floor(H * 0.75); x < H * 0.83; x++) { const o = at(x, y), l = (d[o] + d[o + 1] + d[o + 2]) / 3; if (d[o] > d[o + 1] * 1.15) { d[o] = l * 1.05; d[o + 1] = l * 0.86; d[o + 2] = l * 0.55; } }
  for (const which of [0, 1]) { const seen = new Int32Array(H * H).fill(-1); // first what was left unmarked, then, with that put right, what was marked and should not be
  for (let y = 0; y < H; y++) for (let x = 0; x < H; x++) dyed[y * H + x] = d[at(x, y) + 3] < 219 ? 1 : 0;
  for (let i = 0; i < H * H; i++) { if (seen[i] >= 0 || dyed[i] !== which) continue; const own = which, isle = [i]; seen[i] = i; let edge = false; for (let k = 0; k < isle.length; k++) { const q = isle[k], x = q % H, y = (q - x) / H; if (!x || !y || x === H - 1 || y === H - 1) edge = true; for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) { const X = x + a, Y = y + b, j = Y * H + X; if (X < 0 || Y < 0 || X >= H || Y >= H || seen[j] >= 0 || dyed[j] !== own) continue; seen[j] = i; isle.push(j); } }
    if (edge || isle.length > (own ? 260 : 900)) continue; const c = [0, 0, 0]; let n = 0;
    const near = (px, py) => { c.fill(0); n = 0; for (let r = 3; r < 40 && n < 6; r += 3) for (let a = 0; a < 16; a++) { const X = Math.round(px + Math.cos(a * Math.PI / 8) * r), Y = Math.round(py + Math.sin(a * Math.PI / 8) * r); if (X < 0 || Y < 0 || X >= H || Y >= H || dyed[Y * H + X] === own) continue; const o = at(X, Y); for (let k = 0; k < 3; k++) c[k] += d[o + k]; n++; } return n ? c.map(v => Math.round(v / n)) : null; };
    const put = []; for (const q of isle) { const x = q % H, y = (q - x) / H; for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) put.push([Math.min(H - 1, Math.max(0, x + a)), Math.min(H - 1, Math.max(0, y + b))]); } const look = put.map(([x, y]) => near(x, y)); put.forEach(([x, y], k) => { if (!look[k]) return; const o = at(x, y); for (let j = 0; j < 3; j++) d[o + j] = look[k][j]; d[o + 3] = own ? 255 : 176; }); mended++; } }
  return { mended, png: await sharp(d, { raw: { width: N, height: info.height, channels: 4 } }).png().toBuffer() };
}
async function glb(url, tidy = '') {
  const b = readFileSync(url), n = b.readUInt32LE(12), j = JSON.parse(b.subarray(20, 20 + n)), bin = b.subarray(28 + n), views = j.bufferViews.map(v => Buffer.from(bin.subarray(v.byteOffset || 0, (v.byteOffset || 0) + v.byteLength))); let done = 0;
  for (const [i, im] of (j.images || []).entries()) { if (im.mimeType === 'image/ktx2' || im.bufferView == null) continue; if (!(j.materials || []).some(m => m.pbrMetallicRoughness?.baseColorTexture && src(j, m.pbrMetallicRoughness.baseColorTexture.index) === i)) continue; /* colours only: relief and shine lose too much */ if (tidy) { const m = await mend(views[im.bufferView], tidy); views[im.bufferView] = m.png; console.log(' ', m.mended, 'islands mended'); } views[im.bufferView] = await encode(views[im.bufferView], { quality: tidy ? 138 : 200 }); im.mimeType = 'image/ktx2'; done++; }
  if (!done) return 0; for (const t of j.textures) { const i = src(j, t); if (j.images[i].mimeType !== 'image/ktx2') continue; delete t.source; t.extensions = { KHR_texture_basisu: { source: i } }; }
  const webp = j.images.some(i => i.mimeType === 'image/webp'), ext = l => [...new Set([...(l || []).filter(x => webp || x !== 'EXT_texture_webp'), 'KHR_texture_basisu'])]; j.extensionsUsed = ext(j.extensionsUsed); j.extensionsRequired = ext(j.extensionsRequired);
  let at = 0; const parts = []; views.forEach((v, i) => { const pad = (4 - v.length % 4) % 4; j.bufferViews[i].byteOffset = at; j.bufferViews[i].byteLength = v.length; parts.push(v, Buffer.alloc(pad)); at += v.length + pad; }); j.buffers[0].byteLength = at;
  let head = Buffer.from(JSON.stringify(j)); head = Buffer.concat([head, Buffer.alloc((4 - head.length % 4) % 4, 32)]); const body = Buffer.concat(parts), h = Buffer.alloc(20), c = Buffer.alloc(8); h.write('glTF'); h.writeUInt32LE(2, 4); h.writeUInt32LE(28 + head.length + body.length, 8); h.writeUInt32LE(head.length, 12); h.write('JSON', 16); c.writeUInt32LE(body.length, 0); c.write('BIN\0', 4);
  writeFileSync(url, Buffer.concat([h, head, c, body])); return done;
}
const src = (j, t) => { const x = typeof t === 'number' ? j.textures[t] : t; return x.extensions?.EXT_texture_webp?.source ?? x.extensions?.KHR_texture_basisu?.source ?? x.source; };
const [what, ...only] = process.argv.slice(2), kb = f => Math.round(readFileSync(f).length / 1024) + ' KB', t0 = Date.now(), quiet = console.log; console.log = (...a) => { if (!/^basis_/.test(String(a[0]))) quiet(...a); };
if (what === 'pictures') for (const name of only.length ? only : PICTURES) { const from = ['jpg', 'webp'].map(x => new URL(`${name}.${x}`, REAL)).find(existsSync), to = new URL(`${name}.ktx2`, REAL); writeFileSync(to, await encode(readFileSync(from), { flip: true, quality: /^((tree|bar)-|fans)/.test(name) ? 200 : 128 })); quiet(name, kb(from), '→', kb(to), Math.round((Date.now() - t0) / 1000) + ' s'); }
else if (what === 'people') for (const f of readdirSync(REAL).filter(f => /^((walk|crew)-[a-z]+|street)\.glb$/.test(f) && (!only.length || only.some(w => f === `${w}.glb` || f.endsWith(`-${w}.glb`))))) { const u = new URL(f, REAL), was = kb(u), n = await glb(u, f.startsWith('walk-') ? f.slice(5, -4) : ''); quiet(f, n + ' pictures', was, '→', kb(u), Math.round((Date.now() - t0) / 1000) + ' s'); }
else quiet('pictures | people');
