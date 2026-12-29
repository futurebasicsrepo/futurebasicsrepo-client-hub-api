// Artwork on a clear ground from an image model that can only draw on a solid one (Google's). It is asked for the graphic on one flat, vivid colour
// that the graphic does not use; that colour is then taken out everywhere, not only round the outside, so white ink stays white and the holes in
// letters and the gaps in a worn print come out clear. Where the edge pixels are part ink and part ground, the ground's share is taken back out.
//   groundFor(words)          the colour furthest from every colour the words name
//   onGround(prompt, ground)  the prompt for a clear ground, asking for this one instead
//   cutGround(buf, ground)    the picture with the ground gone, as a PNG. Throws when it was not drawn on a flat ground, so the other model is asked
import sharp from 'sharp';
export const GROUNDS = [{ name: 'magenta', hex: '#FF00FF', rgb: [255, 0, 255] }, { name: 'green', hex: '#00FF00', rgb: [0, 255, 0] }, { name: 'cyan', hex: '#00FFFF', rgb: [0, 255, 255] }];
// colours by the words people use for them; a word not here is left to the prompt, which keeps the ground's colour out of the artwork
const NAMED = { red: 'c8202c', scarlet: 'd02020', crimson: 'b01030', burgundy: '6a1f2c', maroon: '6a1f2c', orange: 'ee7a20', rust: 'a5502c', yellow: 'f3cf2a', gold: 'd2a53a', mustard: 'c99a2e', green: '2f9a48', lime: '9be02c', mint: 'a5e6c8', olive: '6b6f3a', forest: '1f5a36', sage: '9aab8a', emerald: '1f9a60', neon: '40ff60',
  teal: '1c8a8a', turquoise: '30c8c0', aqua: '40e0e0', cyan: '10d8e8', blue: '2a5ad0', navy: '1f2f55', sky: '80c0f0', cobalt: '1f48b0', purple: '7a30b0', violet: '8a40d0', lilac: 'c8a0e0', lavender: 'c0a8e8', plum: '702860', magenta: 'e020c0', fuchsia: 'e828b0', pink: 'f080b8' };
const rgbOf = h => [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)), far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
export function groundFor(words = '') {
  const t = String(words).toLowerCase(), used = [...t.matchAll(/#([0-9a-f]{6})\b/g)].map(m => rgbOf(m[1]));
  for (const m of t.matchAll(/[a-z]+/g)) if (NAMED[m[0]]) used.push(rgbOf(NAMED[m[0]]));
  let best = GROUNDS[0], score = -1; for (const g of GROUNDS) { const s = used.length ? Math.min(...used.map(c => far(c, g.rgb))) : g === GROUNDS[0] ? 1 : 0; if (s > score + 12) { best = g; score = s; } }
  return best;
}
export const onGround = (prompt, g) => `${String(prompt).replace(/on a fully transparent background/gi, `on a plain, perfectly flat ${g.name} (${g.hex}) background`)}\nThe background is one solid ${g.name}, exactly ${g.hex}, edge to edge, with no gradient, texture, glow or shadow, and it shows through every hole and gap in the artwork. Use no ${g.name} and nothing close to it anywhere in the artwork itself.`;

export async function cutGround(buf, g = GROUNDS[0]) {
  const { data, info } = await sharp(buf).rotate().resize({ width: 2048, height: 2048, fit: 'inside', withoutEnlargement: true }).removeAlpha().toColourspace('srgb').raw().toBuffer({ resolveWithObject: true }), W = info.width, H = info.height, N = W * H, C = info.channels;
  const at = i => [data[i * C], data[i * C + 1], data[i * C + 2]];
  // the ground as it was really drawn: the middle value of the border, which must be near what was asked, all the way round
  const rim = []; for (let x = 0; x < W; x += 4) rim.push(x, N - W + x); for (let y = 0; y < H; y += 4) rim.push(y * W, y * W + W - 1);
  const mid = k => rim.map(i => data[i * C + k]).sort((a, b) => a - b)[rim.length >> 1], K = [mid(0), mid(1), mid(2)];
  const flat = rim.filter(i => far(at(i), K) < 60).length / rim.length;
  if (far(K, g.rgb) > 130 || flat < .6) throw Object.assign(new Error('the graphic was not drawn on a flat ground'), { status: 422 });
  const out = Buffer.alloc(N * 4), gone = new Uint8Array(N); let ink = 0;
  for (let i = 0; i < N; i++) { const p = i * C; if (Math.hypot(data[p] - K[0], data[p + 1] - K[1], data[p + 2] - K[2]) < 70) gone[i] = 1; }
  // how much of the ground's own tint a colour carries: for magenta, how far red and blue stand above green
  const hi = g.rgb.map((v, k) => (v > 127 ? k : -1)).filter(k => k >= 0), lo = [0, 1, 2].filter(k => !hi.includes(k)), tint = c => Math.max(0, Math.min(...hi.map(k => c[k])) - Math.max(...lo.map(k => c[k]))), full = tint(K) || 255;
  const R = Math.max(2, Math.round(Math.max(W, H) / 700)); // an edge is two or three pixels wide at 2K
  const near = new Uint8Array(N); { // within R of the ground, sideways then up and down
    const row = new Uint8Array(N); for (let y = 0; y < H; y++) { let last = -1e9; for (let x = 0; x < W; x++) { if (gone[y * W + x]) last = x; if (x - last <= R) row[y * W + x] = 1; } last = 1e9; for (let x = W - 1; x >= 0; x--) { if (gone[y * W + x]) last = x; if (last - x <= R) row[y * W + x] = 1; } }
    for (let x = 0; x < W; x++) { let last = -1e9; for (let y = 0; y < H; y++) { if (row[y * W + x]) last = y; if (y - last <= R) near[y * W + x] = 1; } last = 1e9; for (let y = H - 1; y >= 0; y--) { if (row[y * W + x]) last = y; if (last - y <= R) near[y * W + x] = 1; } } }
  for (let i = 0; i < N; i++) {
    const o = i * 4; if (gone[i]) continue;
    let c = at(i), a = 1;
    if (near[i]) { const share = Math.min(1, tint(c) / full); if (share > .04) { a = 1 - share; if (a < .06) continue; c = c.map((v, k) => Math.max(0, Math.min(255, Math.round((v - share * K[k]) / a)))); } }
    out[o] = c[0]; out[o + 1] = c[1]; out[o + 2] = c[2]; out[o + 3] = Math.round(a * 255); if (a > .5) ink++;
  }
  if (ink < N * .004) throw Object.assign(new Error('the graphic came back empty'), { status: 422 });
  return sharp(out, { raw: { width: W, height: H, channels: 4 } }).png().toBuffer();
}
