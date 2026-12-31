// The crew's pictures: node crew-textures.mjs <assets folder> <out folder>, after crew.py's first pass has said which skin is seen.
// Each skin is cut to what the clothes leave bare (face, neck, arms, hands), with plain skin colour everywhere else, and sized for a phone.
import sharp from 'sharp';
import { hairs } from './hair.mjs';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
const MH = process.argv[2], OUT = process.argv[3];
const SKIN = { nia: 'young_african_female', tasha: 'young_african_female', june: 'young_asian_female', mari: 'young_caucasian_female', dre: 'young_african_male', theo: 'middleage_african_male', sal: 'middleage_caucasian_male', wes: 'young_asian_male', lou: 'middleage_caucasian_male', rosa: 'young_caucasian_female2' }, TONE = { lou: 0.92, rosa: 0.80 } /* as crew.py's */;
const file = dir => { const f = readdirSync(`${MH}/${dir}`).find(n => /diffuse.*\.png$|^eyebrow\d+\.png$/.test(n)); return `${MH}/${dir}/${f}`; };
for (const [who, skin] of Object.entries(SKIN).filter(([w]) => !process.env.ONLY || process.env.ONLY.split(',').includes(w))) {
  const S = 768 /* the front of the face has a picture of its own (head.py) */, tone = TONE[who] || 1, faces = JSON.parse(readFileSync(`${OUT}/seen-${who}.json`, 'utf8')), poly = faces.map(f => { const p = []; for (let i = 0; i < f.length; i += 2) p.push(`${(f[i] * S).toFixed(1)},${((1 - f[i + 1]) * S).toFixed(1)}`); return `M${p.join('L')}Z`; }).join('');
  const mask = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}"><path fill="#fff" stroke="#fff" stroke-width="7" stroke-linejoin="round" d="${poly}"/></svg>`)).ensureAlpha().extractChannel(3).raw().toBuffer(), src = await sharp(file(`skins/${skin}`)).resize(S, S).removeAlpha().linear(tone, 0).raw().toBuffer();
  const sum = [0, 0, 0]; let n = 0; for (let p = 0; p < S * S; p++) if (mask[p] > 128) { for (let j = 0; j < 3; j++) sum[j] += src[p * 3 + j]; n++; } for (let p = 0; p < S * S; p++) if (mask[p] <= 128) for (let j = 0; j < 3; j++) src[p * 3 + j] = sum[j] / n;
  for (let y = Math.round(S * 0.858); y < S * 0.99; y++) for (let x = Math.round(S * 0.767); x < S * 0.94; x++) { const i = (y * S + x) * 3; src[i] = 46; src[i + 1] = 15; src[i + 2] = 15; } // the inside of the mouth is in the dark
  await sharp(src, { raw: { width: S, height: S, channels: 3 } }).jpeg({ quality: 84, mozjpeg: true }).toFile(`${OUT}/skin-${who}.jpg`); console.log(who, Math.round(n / S / S * 100) + '% seen', sum.map(v => Math.round(v / n)).join(','));
}
for (const h of ['afro01', 'braid01', 'bob01', 'ponytail01', 'short02', 'short04']) writeFileSync(`${OUT}/${h}.png`, await hairs(file(`hair/${h}`), 512));
// Sal's is grey
writeFileSync(`${OUT}/grey.png`, await hairs(file('hair/short04'), 512, ([r, g, b]) => { const v = Math.min(255, 58 + (r * 0.3 + g * 0.59 + b * 0.11) / 255 * 300); return [v, v * 0.985, v * 0.96]; }));
// behind the bars: Lou's work shirt and Rosa's tee, darker than they come, their boots, and an apron each: canvas, with its hem, its pocket and its ties
const W = readFileSync(new URL('../../../src/icons/wordmark-white.svg', import.meta.url), 'utf8').match(/ d="([^"]+)"/)[1];
for (const [who, suit, dye, canvas, ink] of [['lou', 'male_casualsuit01', [0.86, 0.90, 0.98], [96, 74, 52], '#1f1712'], ['rosa', 'female_casualsuit01', null, [52, 66, 62], '#e9dfc8']]) {
  const S = 1024, { data: d } = await sharp(`${MH}/clothes/${suit}/${readdirSync(`${MH}/clothes/${suit}`).find(f => /diffuse.*png$/i.test(f))}`).resize(S, S).flatten({ background: '#444' }).raw().toBuffer({ resolveWithObject: true });
  for (let i = 0; i < d.length; i += 3) { if (dye) for (let j = 0; j < 3; j++) d[i + j] *= dye[j]; else { const [r, g, b] = d.subarray(i, i + 3), l = (r * 0.3 + g * 0.59 + b * 0.11), y = i / 3 / S / S; if (y < 0.405 || (y > 0.54 && y < 0.77 && (i / 3 % S) > S * 0.71)) { const v = 24 + Math.min(70, l) * 0.12; d[i] = v * 1.05; d[i + 1] = v; d[i + 2] = v; } } } // her tee, black: the badge goes with it
  await sharp(d, { raw: { width: S, height: S, channels: 3 } }).jpeg({ quality: 84, mozjpeg: true }).toFile(`${OUT}/suit-${who}.jpg`); await sharp(file('clothes/shoes04')).resize(256, 256).flatten({ background: '#222' }).jpeg({ quality: 82 }).toFile(`${OUT}/boots-${who}.jpg`);
  const N = 512, a = Buffer.alloc(N * N * 3); let q = 5; const rnd = () => (q = q * 16807 % 2147483647) / 2147483647; for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const weave = ((x >> 1) + (y >> 1)) & 1 ? 1.05 : 0.95, v = weave * (0.94 + rnd() * 0.12), o = (y * N + x) * 3; for (let j = 0; j < 3; j++) a[o + j] = Math.min(255, canvas[j] * v); }
  const k = 118 / 1045, seam = 'fill="none" stroke="rgba(235,220,190,.55)" stroke-width="1.6" stroke-dasharray="5 3"', svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${N}" height="${N}"><rect x="9" y="9" width="${N - 18}" height="${N - 18}" ${seam}/><rect x="150" y="300" width="212" height="112" rx="4" fill="rgba(0,0,0,.10)" stroke="rgba(0,0,0,.35)" stroke-width="2"/><rect x="155" y="305" width="202" height="102" ${seam}/><path d="M256 300V412" ${seam}/><path fill="${ink}" fill-rule="evenodd" transform="translate(${256 - 59 - 8 * k} ${92}) scale(${k})" d="${W}"/></svg>`;
  await sharp(a, { raw: { width: N, height: N, channels: 3 } }).composite([{ input: Buffer.from(svg) }]).jpeg({ quality: 86, mozjpeg: true }).toFile(`${OUT}/apron-${who}.jpg`);
}
for (const b of ['eyebrow001', 'eyebrow006', 'eyebrow010', 'eyebrow012']) await sharp(`${MH}/eyebrows/${b}/${b}.png`).resize(128, 128).png({ compressionLevel: 9, palette: true }).toFile(`${OUT}/${b}.png`);
