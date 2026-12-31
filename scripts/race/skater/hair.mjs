// A picture of hair, made fit to be cut out: node imports hairs(file, size, tone) → a PNG. tone: ([r, g, b]) → what colour it is to be instead
// Its clear part is white, which shows as a white line along every edge once the picture is made smaller or drawn far off: everything that is not well
// inside the hair is given the colour of the hair nearest it. How solid it is stays as it was.
import sharp from 'sharp';
export async function hairs(src, S, tone = v => v) {
  const { data } = await sharp(src).resize(S, S, { fit: 'fill' }).ensureAlpha().raw().toBuffer({ resolveWithObject: true }), n = S * S, four = { raw: { width: S, height: S, channels: 4 } } /* not `info`: it says the colours are times how solid they are, and they would be divided by it again */, one = { raw: { width: S, height: S, channels: 1 } }, three = { raw: { width: S, height: S, channels: 3 } }, solid = await sharp(await sharp(data, four).extractChannel(3).raw().toBuffer(), one).blur(1.6).extractChannel(0).raw().toBuffer(), hold = Buffer.alloc(n), paint = Buffer.alloc(n * 3);
  for (let i = 0; i < n; i++) { const c = tone([data[i * 4], data[i * 4 + 1], data[i * 4 + 2]]), known = solid[i] > 236; hold[i] = known ? 255 : 0; for (let j = 0; j < 3; j++) { data[i * 4 + j] = Math.min(255, c[j]); if (known) paint[i * 3 + j] = data[i * 4 + j]; } }
  // wider and wider rings, until there is some hair in one (colour times how much there was, over how much there was: sharp must not be left to do it)
  const rings = []; for (const r of [2, 6, 20, 70]) rings.push([await sharp(paint, three).blur(r).raw().toBuffer(), await sharp(hold, one).blur(r).extractChannel(0).raw().toBuffer()]);
  for (let i = 0; i < n; i++) { if (hold[i]) continue; const [p, h] = rings.find(q => q[1][i] > 9) || rings[3], k = 255 / Math.max(1, h[i]); for (let j = 0; j < 3; j++) data[i * 4 + j] = Math.min(255, p[i * 3 + j] * k); }
  return sharp(data, four).png({ compressionLevel: 9 }).toBuffer();
}
