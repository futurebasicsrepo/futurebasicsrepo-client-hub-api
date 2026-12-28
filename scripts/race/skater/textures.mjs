// The skater's pictures: node textures.mjs <assets folder> <out folder>
// The outfit's pictures: the stock tee becomes a black tee with our wordmark, the denim becomes olive work trousers,
// the trainers lose their maker's pattern. Everything is resized for a phone.
import sharp from 'sharp';
import { readFileSync } from 'node:fs';
const MH = process.argv[2], OUT = process.argv[3];
const raw = async (file, size) => { const { data, info } = await sharp(file).resize(size, size).ensureAlpha().raw().toBuffer({ resolveWithObject: true }); return { d: data, w: info.width, h: info.height }; };
const lumOf = (d, i) => (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255;

// ---- tee and trousers
{
  const S = 1024, split = Math.round(S * 0.435), src = await raw(`${MH}/clothes/male_casualsuit06/male_casualsuit06_diffuse.png`, S);
  // the tee's shading with the printed logo taken out: a max filter drops the thin dark strokes, a blur brings the folds back softly
  const L = Buffer.alloc(S * S); for (let p = 0; p < S * S; p++) L[p] = Math.round(255 * Math.min(1, lumOf(src.d, p * 4)));
  const soft = await sharp(L, { raw: { width: S, height: S, channels: 1 } }).blur(14).extractChannel(0).raw().toBuffer();
  const out = Buffer.alloc(S * S * 3);
  let sum = 0, cnt = 0; for (let y = split; y < S; y++) for (let x = 0; x < S; x++) { const l = lumOf(src.d, (y * S + x) * 4); if (l < 0.75) { sum += l; cnt++; } }
  const mean = sum / cnt;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const p = y * S + x, i = p * 4, o = p * 3;
    if (y < split) { const k = Math.max(0.86, Math.min(1.08, 0.9 + 0.5 * (soft[p] / 255 - 0.82))); out[o] = 30 * k; out[o + 1] = 31 * k; out[o + 2] = 34 * k; }
    else { const l = lumOf(src.d, i); if (l > 0.78) { out[o] = 84; out[o + 1] = 88; out[o + 2] = 56; } else { const k = Math.pow(l / mean, 0.5); out[o] = Math.min(255, 84 * k); out[o + 1] = Math.min(255, 88 * k); out[o + 2] = Math.min(255, 56 * k); } }
  }
  // our wordmark across the back, where the stock logo was, and small on the chest
  const mark = readFileSync(new URL('../../../src/icons/wordmark-white.svg', import.meta.url), 'utf8').match(/ d="([^"]+)"/)[1];      // drawn 8 to 1053 across, 8 to 81 down
  const word = (cx, cy, wide) => { const k = wide / 1045; return `<path fill="#f2efe6" fill-rule="evenodd" transform="translate(${cx - wide / 2 - 8 * k} ${cy - 36.5 * k - 8 * k}) scale(${k})" d="${mark}"/>`; };
  const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}">${word(S * 0.535, S * 0.164, 150)}${word(S * 0.238, S * 0.139, 62)}</svg>`);
  await sharp(out, { raw: { width: S, height: S, channels: 3 } }).composite([{ input: svg }]).jpeg({ quality: 86, mozjpeg: true }).toFile(`${OUT}/suit.jpg`);
  await sharp(`${MH}/clothes/male_casualsuit06/male_casualsuit06_normal.png`).resize(S, S).removeAlpha().jpeg({ quality: 88, mozjpeg: true }).toFile(`${OUT}/suit-n.jpg`);
}
// ---- trainers: off-white uppers, a dark sole, no pattern
{
  const S = 512, src = await raw(`${MH}/clothes/shoes05/shoes05_diffuse.png`, S);
  const L = Buffer.alloc(S * S); for (let p = 0; p < S * S; p++) L[p] = Math.round(255 * Math.min(1, lumOf(src.d, p * 4)));
  const soft = await sharp(L, { raw: { width: S, height: S, channels: 1 } }).blur(9).extractChannel(0).raw().toBuffer(), wide = await sharp(L, { raw: { width: S, height: S, channels: 1 } }).blur(30).extractChannel(0).raw().toBuffer();
  const out = Buffer.alloc(S * S * 3);
  for (let p = 0; p < S * S; p++) { const s = soft[p] / 255, o = p * 3;
    if (s > 0.36) { const k = 0.93 + 0.07 * Math.min(1, wide[p] / 200); out[o] = 196 * k; out[o + 1] = 192 * k; out[o + 2] = 182 * k; }      // the upper
    else { const k = 0.75 + 0.5 * s; out[o] = 58 * k; out[o + 1] = 52 * k; out[o + 2] = 47 * k; } }                                              // sole, lining, sock
  await sharp(out, { raw: { width: S, height: S, channels: 3 } }).blur(0.6).jpeg({ quality: 84, mozjpeg: true }).toFile(`${OUT}/shoes.jpg`);
}
await sharp(`${MH}/skins/young_caucasian_male/young_lightskinned_male_diffuse.png`).resize(1024, 1024).removeAlpha().jpeg({ quality: 86, mozjpeg: true }).toFile(`${OUT}/skin.jpg`);
await sharp(`${MH}/eyes/materials/brown_eye.png`).resize(256, 256).flatten({ background: '#ffffff' }).jpeg({ quality: 86 }).toFile(`${OUT}/eye.jpg`);
await sharp(`${MH}/eyebrows/eyebrow001/eyebrow001.png`).resize(256, 256).png({ compressionLevel: 9, palette: true }).toFile(`${OUT}/brow.png`);
// the beanie's knit: ribs up and down
{ const S = 256, out = Buffer.alloc(S * S * 3); for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const rib = 0.5 + 0.5 * Math.sin(x / S * Math.PI * 2 * 28), st = 0.5 + 0.5 * Math.sin(y / S * Math.PI * 2 * 40 + (Math.floor(x / S * 28) % 2) * Math.PI), k = 0.72 + 0.24 * rib + 0.06 * st, o = (y * S + x) * 3; out[o] = 206 * k; out[o + 1] = 152 * k; out[o + 2] = 38 * k; } await sharp(out, { raw: { width: S, height: S, channels: 3 } }).jpeg({ quality: 84 }).toFile(`${OUT}/knit.jpg`); }
console.log('textures written');
