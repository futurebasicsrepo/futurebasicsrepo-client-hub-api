// A client's own mock-up: the graphic is cut off the cloth of the picture (src/lab-picture-graphics.js), and a piece opened from a product
// that was not made in the Lab starts without a Future Basics logo (src/lab-concepts.js ensureBranding).
import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { cleanFound, cutGraphic } from '../src/lab-picture-graphics.js';
import { ensureBranding } from '../src/lab-concepts.js';

// off-white cloth with a fold of shade, a red and a blue block, a white cloud in a dark outline over them, and (below, outside the box the
// model draws) a dark sticker that is not the graphic
const mock = async () => sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="1000"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f4f4f1"/><stop offset="1" stop-color="#dcdcd8"/></linearGradient></defs><rect width="1000" height="1000" fill="url(#g)"/>
  <rect x="330" y="340" width="150" height="170" fill="#c8102e"/><rect x="500" y="340" width="150" height="170" fill="#1d4ed8"/><ellipse cx="490" cy="320" rx="120" ry="42" fill="#ffffff" stroke="#111111" stroke-width="12"/>
  <rect x="420" y="640" width="160" height="70" fill="#222222"/></svg>`)).png().toBuffer();
const pixel = async (png, fx, fy) => { const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true }), x = Math.round(fx * (info.width - 1)), y = Math.round(fy * (info.height - 1)), i = (y * info.width + x) * 4; return [data[i], data[i + 1], data[i + 2], data[i + 3]]; };

test('the graphic is cut off the cloth: clear round it, its own white kept inside its outline', async () => {
  const cut = await cutGraphic(await mock(), { x: 0.31, y: 0.26, w: 0.36, h: 0.27 });
  assert.equal(cut.rough, false);
  assert.ok(Math.abs(cut.width - 320) <= 10 && Math.abs(cut.height - 240) <= 12, `the cut is the graphic's own size: ${cut.width} x ${cut.height}`);
  assert.equal((await pixel(cut.png, 0, 0))[3], 0, 'the corner is clear');
  const cloud = await pixel(cut.png, 0.5, 0.16); assert.ok(cloud[3] === 255 && cloud[0] > 240, 'the white cloud is kept');
  const red = await pixel(cut.png, 0.2, 0.7); assert.ok(red[3] === 255 && red[0] > 150 && red[2] < 90, 'and the red block');
});

test('a box drawn too tight grows to the whole graphic, and what lies outside the box is left out', async () => {
  const tight = await cutGraphic(await mock(), { x: 0.38, y: 0.3, w: 0.2, h: 0.18 });
  assert.ok(tight.width >= 300 && tight.width <= 335, `the cut grew to the graphic: ${tight.width}`);
  assert.ok(tight.height <= 255, `the sticker under it is not in the cut: ${tight.height}`);
});

test('a ground that is not cloth all round is not cut: the plain crop, marked rough', async () => {
  const stripes = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400">${Array.from({ length: 20 }, (_, i) => `<rect x="0" y="${i * 20}" width="400" height="20" fill="${i % 2 ? '#111111' : '#f5f5f5'}"/>`).join('')}<circle cx="200" cy="200" r="60" fill="#c8102e"/></svg>`)).png().toBuffer();
  const cut = await cutGraphic(stripes, { x: 0.3, y: 0.3, w: 0.4, h: 0.4 });
  assert.equal(cut.rough, true);
});

test('what the model found is kept only where it is a box in the picture on a place the flats know, at a width that place takes', () => {
  const found = cleanFound({ graphics: [
    { name: 'Crest', placement: 'cap front', technique: 'embroidery', left: 0.2, top: 0.3, width: 0.5, height: 0.2, widthIn: 9 },
    { name: 'Nowhere', placement: 'the moon', technique: 'embroidery', left: 0.2, top: 0.3, width: 0.5, height: 0.2, widthIn: 3 },
    { name: 'Speck', placement: 'left chest', technique: 'screen print', left: 0.2, top: 0.3, width: 0.01, height: 0.01, widthIn: 3 },
    { name: 'Chest', placement: 'left chest', technique: 'laser', left: 0.9, top: 0.5, width: 0.4, height: 0.2 }] });
  assert.equal(found.length, 2);
  assert.deepEqual([found[0].name, found[0].placement, found[0].widthIn], ['Crest', 'cap front', 4.5]); // a cap front is never 9 in wide
  assert.ok(Math.abs(found[1].box.w - 0.1) < 1e-9, 'a box that runs off the picture is held to it');
  assert.equal(found[1].technique, 'screen print'); assert.equal(found[1].widthIn, 3.25); // no width read: the middle of what a left chest takes
  assert.deepEqual(cleanFound(null), []); assert.deepEqual(cleanFound({ graphics: 'no' }), []);
});

test('a piece opened from a product that was not made in the Lab starts without our logo; one made in the Lab keeps it', () => {
  assert.equal(ensureBranding({ fromProduct: 'p1' }, 'headwear').branding.logo.mark, 'none');
  assert.equal(ensureBranding({}, 'headwear').branding.logo.mark, 'cue');
  assert.equal(ensureBranding({ fromProduct: 'p1', branding: { logo: { mark: 'word' } } }, 'tops').branding.logo.mark, 'word', 'a mark chosen for it afterwards is kept');
});
