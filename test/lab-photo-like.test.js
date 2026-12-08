import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { photoLike } from '../src/lab-digitize.js';

// a badge saved as a JPG (a few flat colours on white), and a photograph (tones everywhere), drawn here so the test needs no files
const badge = '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="800"><rect width="800" height="800" fill="#fff"/><circle cx="400" cy="400" r="300" fill="#2c4a7a"/><circle cx="400" cy="400" r="230" fill="#efe8d6"/><polygon points="400,220 450,350 590,350 475,430 520,570 400,485 280,570 325,430 210,350 350,350" fill="#b8342b"/></svg>';
function photo() {
  const W = 480, H = 360, raw = Buffer.alloc(W * H * 3); let seed = 3; const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 3, n = (rnd() - .5) * 50; raw[i] = Math.max(0, Math.min(255, 80 + x * .3 + n)); raw[i + 1] = Math.max(0, Math.min(255, 50 + y * .4 + n)); raw[i + 2] = Math.max(0, Math.min(255, 150 + 50 * Math.sin(x / 40) + n)); }
  return sharp(raw, { raw: { width: W, height: H, channels: 3 } }).jpeg({ quality: 85 }).toBuffer();
}

test('a logo is artwork, even as a JPG with its noise; a photograph is a photo', async () => {
  for (const q of [90, 50]) { const r = await photoLike(await sharp(Buffer.from(badge)).jpeg({ quality: q }).toBuffer()); assert.equal(r.likely, false, `JPG at ${q}: ${r.tones} tones`); }
  const p = await photoLike(await photo()); assert.equal(p.likely, true, `${p.tones} tones`);
});

test('the plain background is left out, so a few colours on white stay artwork and a photo redrawn flat reads as artwork', async () => {
  const flat = await sharp(await photo()).png({ palette: true, colours: 5, dither: 0 }).toBuffer();
  assert.equal((await photoLike(flat)).likely, false);
  assert.deepEqual(await photoLike(await sharp({ create: { width: 200, height: 200, channels: 4, background: '#ffffff' } }).png().toBuffer()), { likely: false, tones: 0 }, 'nothing but background');
});
