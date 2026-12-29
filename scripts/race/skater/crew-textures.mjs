// The crew's pictures: node crew-textures.mjs <assets folder> <out folder>, after crew.py's first pass has said which skin is seen.
// Each skin is cut to what the clothes leave bare (face, neck, arms, hands), with plain skin colour everywhere else, and sized for a phone.
import sharp from 'sharp';
import { readFileSync, readdirSync } from 'node:fs';
const MH = process.argv[2], OUT = process.argv[3];
const SKIN = { nia: 'young_african_female', tasha: 'young_african_female', june: 'young_asian_female', mari: 'young_caucasian_female', dre: 'young_african_male', theo: 'middleage_african_male', sal: 'middleage_caucasian_male', wes: 'young_asian_male' };
const file = dir => { const f = readdirSync(`${MH}/${dir}`).find(n => /diffuse.*\.png$|^eyebrow\d+\.png$/.test(n)); return `${MH}/${dir}/${f}`; };
for (const [who, skin] of Object.entries(SKIN)) {
  const S = 1024, faces = JSON.parse(readFileSync(`${OUT}/seen-${who}.json`, 'utf8')), poly = faces.map(f => { const p = []; for (let i = 0; i < f.length; i += 2) p.push(`${(f[i] * S).toFixed(1)},${((1 - f[i + 1]) * S).toFixed(1)}`); return `M${p.join('L')}Z`; }).join('');
  const mask = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}"><path fill="#fff" stroke="#fff" stroke-width="7" stroke-linejoin="round" d="${poly}"/></svg>`)).ensureAlpha().extractChannel(3).raw().toBuffer(), src = await sharp(file(`skins/${skin}`)).resize(S, S).removeAlpha().raw().toBuffer();
  const sum = [0, 0, 0]; let n = 0; for (let p = 0; p < S * S; p++) if (mask[p] > 128) { for (let j = 0; j < 3; j++) sum[j] += src[p * 3 + j]; n++; } for (let p = 0; p < S * S; p++) if (mask[p] <= 128) for (let j = 0; j < 3; j++) src[p * 3 + j] = sum[j] / n;
  for (let y = Math.round(S * 0.858); y < S * 0.99; y++) for (let x = Math.round(S * 0.767); x < S * 0.94; x++) { const i = (y * S + x) * 3; src[i] = 46; src[i + 1] = 15; src[i + 2] = 15; } // the inside of the mouth is in the dark
  await sharp(src, { raw: { width: S, height: S, channels: 3 } }).jpeg({ quality: 84, mozjpeg: true }).toFile(`${OUT}/skin-${who}.jpg`); console.log(who, Math.round(n / S / S * 100) + '% seen', sum.map(v => Math.round(v / n)).join(','));
}
for (const h of ['afro01', 'braid01', 'bob01', 'ponytail01', 'short02', 'short04']) await sharp(file(`hair/${h}`)).resize(512, 512, { fit: 'fill' }).png({ compressionLevel: 9, palette: true, quality: 80 }).toFile(`${OUT}/${h}.png`);
// Sal's is grey
{ const { data, info } = await sharp(file('hair/short04')).resize(512, 512, { fit: 'fill' }).ensureAlpha().raw().toBuffer({ resolveWithObject: true }); for (let i = 0; i < data.length; i += 4) { const l = (data[i] * 0.3 + data[i + 1] * 0.59 + data[i + 2] * 0.11) / 255, v = Math.min(255, 70 + l * 330); data[i] = v; data[i + 1] = v * 0.985; data[i + 2] = v * 0.96; } await sharp(data, { raw: info }).png({ compressionLevel: 9, palette: true, quality: 80 }).toFile(`${OUT}/grey.png`); }
for (const b of ['eyebrow001', 'eyebrow006', 'eyebrow010', 'eyebrow012']) await sharp(`${MH}/eyebrows/${b}/${b}.png`).resize(128, 128).png({ compressionLevel: 9, palette: true }).toFile(`${OUT}/${b}.png`);
