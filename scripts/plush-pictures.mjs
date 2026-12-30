// node scripts/plush-pictures.mjs : draws the plush picker's pictures into src/plush-pictures/: every plush in the library (plush-<id>.webp) and
// every part (part-<slot>-<id>.webp), each the stuffed toy itself on a clear ground (src/lab-plush-soft.js). Drawn once here, so a page of eighty
// costs a browser nothing. Run it when a part, a preset or the way a plush is drawn changes.
import sharp from 'sharp';
import { mkdirSync, writeFileSync, readdirSync, unlinkSync } from 'node:fs';
import { PLUSH_LIBRARY, PLUSH_PRESETS, partPicture, presetPicture } from '../src/lab-plush-parts.js';
import { softPicture } from '../src/lab-plush-soft.js';
const dir = new URL('../src/plush-pictures/', import.meta.url); mkdirSync(dir, { recursive: true });
// drawn at twice the size and brought down, then set in the middle of a square
export async function drawn({ toy, o }, size) {
  const p = softPicture(toy, { ...o, px: size * 2 }), px = new Uint8Array(p.w * p.h * 4); for (let i = 0; i < p.w * p.h; i++) { px[i * 4] = p.rgb[i * 3]; px[i * 4 + 1] = p.rgb[i * 3 + 1]; px[i * 4 + 2] = p.rgb[i * 3 + 2]; px[i * 4 + 3] = p.a[i]; }
  return sharp(px, { raw: { width: p.w, height: p.h, channels: 4 } }).resize({ width: size, height: size, fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).webp({ quality: 84 }).toBuffer();
}
export const jobs = () => [...Object.keys(PLUSH_PRESETS).map(id => [`plush-${id}`, () => presetPicture(id), 300]), ...Object.entries(PLUSH_LIBRARY).flatMap(([slot, l]) => Object.keys(l).filter(id => id !== 'none' || slot === 'face').map(id => [`part-${slot}-${id}`, () => partPicture(slot, id), 128]))];
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  const all = jobs(), keep = new Set(all.map(([n]) => `${n}.webp`)); for (const f of readdirSync(dir)) if (!keep.has(f)) unlinkSync(new URL(f, dir));
  let bytes = 0; for (const [name, of, size] of all) { const b = await drawn(of(), size); bytes += b.length; writeFileSync(new URL(`${name}.webp`, dir), b); }
  console.log(`${all.length} pictures, ${Math.round(bytes / 1024)} KB`);
}
