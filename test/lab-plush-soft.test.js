// The stuffed toy a plush built from parts is drawn as (src/lab-plush-soft.js): one toy in three dimensions, seen from every side, so its views
// agree with each other and with the size the pattern is drafted to.
import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { PLUSH_PRESETS, PLUSH_LIBRARY, buildPlush, cleanBuild } from '../src/lab-plush-parts.js';
import { softImage, softPicture, softOutlines } from '../src/lab-plush-soft.js';
import { plushPattern } from '../src/lab-pattern.js';
import { plushViews } from '../src/lab-plush-views.js';

const bytes = href => Buffer.from(href.split(',')[1], 'base64');
test('every plush in the library stands at the height it is drafted to, on the ground, the same from the front as from the back', () => {
  for (const [id, p] of Object.entries(PLUSH_PRESETS)) {
    const pat = plushPattern({ shape: 'build', height: 12, build: p.build }), { box, parts, horizontal } = pat.build.soft, h = box.hi[1] - box.lo[1], l = box.hi[2] - box.lo[2];
    for (const q of parts) assert.ok(q.mesh.pos.every(Number.isFinite), `${id}: ${q.id} is all real points`);
    assert.ok(horizontal ? l > 9 && l < 15 : h > 8.5 && h < 15, `${id} is about its size (${h.toFixed(1)} high, ${l.toFixed(1)} long)`);
    const size = v => { const P = softOutlines(pat.build.soft, v).flatMap(s => s.pts); return [Math.max(...P.map(p => p[0])) - Math.min(...P.map(p => p[0])), Math.max(...P.map(p => p[1])) - Math.min(...P.map(p => p[1]))]; };
    const [f, b, s] = ['front', 'back', 'side'].map(size); assert.ok(Math.abs(f[0] - b[0]) < .05 && Math.abs(f[1] - b[1]) < .05, `${id}: as wide and as high from behind`); assert.ok(Math.abs(f[1] - s[1]) < .05, `${id}: as high from the side`);
  }
});
test('parts that come in pairs are there on both sides', () => {
  const soft = build => buildPlush({ shape: 'build', height: 12, build: cleanBuild(build) }).soft, sides = (s, id) => { const X = s.parts.filter(p => p.id.replace(/-[rl]$/, '') === id).map(p => { let x = 0; for (let i = 0; i < p.mesh.pos.length; i += 3) x += p.mesh.pos[i]; return Math.sign(Math.round(x * 100)); }); return [X.includes(1), X.includes(-1)]; };
  const d = soft(PLUSH_PRESETS.dragon.build); for (const id of ['horn', 'wing', 'eye', 'nostril']) assert.deepEqual(sides(d, id), [true, true], `a dragon's ${id}s`);
  assert.ok(!d.parts.some(p => p.id === 'nose'), 'a dragon has nostrils, not a dog\'s nose'); assert.ok(soft(PLUSH_PRESETS.dog.build).parts.some(p => p.id === 'nose'), 'a dog has its nose');
  const e = soft(PLUSH_PRESETS.elephant.build); assert.deepEqual(sides(e, 'ear'), [true, true]);
});
test('its picture is a real photograph of it: it decodes, it fills its frame, it is in its own colours', async () => {
  const s = plushPattern({ shape: 'build', height: 12, build: PLUSH_PRESETS.frog.build }).build.soft, q = softImage(s, { view: 'front', px: 200, colours: { body: '#3fa24a', contrast: '#f4f1d0' } });
  const img = await sharp(bytes(q.href)).raw().toBuffer({ resolveWithObject: true }), mask = await sharp(bytes(q.mask)).greyscale().raw().toBuffer({ resolveWithObject: true });
  assert.deepEqual([img.info.width, img.info.height], [mask.info.width, mask.info.height]);
  let on = 0, g = 0; for (let i = 0; i < mask.data.length; i++) if (mask.data[i] > 200) { on++; const k = i * img.info.channels; if (img.data[k + 1] > img.data[k] && img.data[k + 1] > img.data[k + 2]) g++; }
  assert.ok(on / mask.data.length > .3 && on / mask.data.length < .95, 'the toy fills most of its frame'); assert.ok(g / on > .5, 'mostly green');
  const a = softPicture(s, { view: 'front', px: 120 }), b = softPicture(s, { view: 'front', px: 120 }); assert.deepEqual(a, b, 'the same toy is drawn the same way every time');
});
test('a pattern that was saved is drawn the same as one just drafted, and does not carry the toy with it', () => {
  const pat = plushPattern({ shape: 'build', height: 12, build: PLUSH_PRESETS.bear.build }), saved = JSON.parse(JSON.stringify(pat));
  assert.equal(saved.build.soft, undefined); const strip = v => v.front.svg.replace(/p\d+/g, '');
  assert.equal(strip(plushViews(saved, { px: 160 })), strip(plushViews(pat, { px: 160 })));
});
test('every part in the library can be put on a toy and drawn', () => {
  for (const [slot, list] of Object.entries(PLUSH_LIBRARY)) for (const id of Object.keys(list)) for (const body of ['bean', 'seated', 'fish']) {
    const b = cleanBuild({ body, head: body === 'seated' ? 'gusset' : 'none', [slot]: slot === 'extras' ? [id] : id }), s = buildPlush({ shape: 'build', height: 10, build: b }).soft;
    assert.ok(s.parts.length && s.parts.every(p => p.mesh.pos.every(Number.isFinite)), `${slot} ${id} on ${body}`);
  }
});
test('the picker\'s pictures are there, and are what the toys look like now (else run: node scripts/plush-pictures.mjs)', async () => {
  const { jobs, drawn } = await import('../scripts/plush-pictures.mjs'), all = jobs(), raw = async b => (await sharp(b).ensureAlpha().raw().toBuffer({ resolveWithObject: true })).data;
  for (const [i, [name, of, size]] of all.entries()) {
    const kept = await sharp(new URL(`../src/plush-pictures/${name}.webp`, import.meta.url).pathname).metadata(); assert.equal(kept.width, size, name);
    if (i % 5) continue; // every fifth is drawn again and set against the one kept
    const a = await raw(await drawn(of(), size)), b = await raw(new URL(`../src/plush-pictures/${name}.webp`, import.meta.url).pathname); let d = 0; for (let k = 3; k < a.length; k += 4) d += Math.abs(a[k] - b[k]) + Math.abs(a[k - 2] * a[k] - b[k - 2] * b[k]) / 255; assert.ok(d / (a.length / 4) < 4, `${name} is out of date (${(d / (a.length / 4)).toFixed(1)})`);
  }
});
test('the longest hair is never cut off by the edge of its picture', () => {
  const s = plushPattern({ shape: 'build', height: 12, build: PLUSH_PRESETS.unicorn.build }).build.soft;
  for (const view of ['front', 'back', 'side']) { const p = softPicture(s, { view, px: 220, pile: 'fur' }); let edge = 0; for (let x = 0; x < p.w; x++) edge = Math.max(edge, p.a[x], p.a[(p.h - 1) * p.w + x]); for (let y = 0; y < p.h; y++) edge = Math.max(edge, p.a[y * p.w], p.a[y * p.w + p.w - 1]); assert.ok(edge < 40, `${view}: ${edge}`); }
});
