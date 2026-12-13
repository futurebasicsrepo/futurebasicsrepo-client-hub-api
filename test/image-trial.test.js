// A new image model on trial beside the one in use (src/image-trial.js), the hook that offers it every picture really drawn (src/check.js),
// and the switch: which Google model draws and where a concept's picture from words goes (src/google-ai.js, src/check.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { imageTrial, trialTally, trialJpeg } from '../src/image-trial.js';
import { geminiImage, googleImageConfig, setGoogleImageChoice, takesImageSize, imageModelName, NANO_BANANA_3, PRO_IMAGE } from '../src/google-ai.js';
import { imageConfig, imageJob, openaiEdit, openaiImage, setImageRouteChoice, setImageTrial } from '../src/check.js';
import { cleanImageModels } from '../src/lab-image-trial-routes.js';

const KEY = 'AIza' + 'x'.repeat(35);
const png = await sharp({ create: { width: 2000, height: 1000, channels: 3, background: '#c33' } }).png().toBuffer();
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });
const picture = b => json({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: b.toString('base64') } }] } }] });
const settle = async t => { for (let i = 0; i < 200 && t.flying(); i++) await new Promise(r => setTimeout(r, 15)); };

test('Nano Banana 3 is asked for its size, and falls back to the model before it', async () => {
  assert.ok(takesImageSize(NANO_BANANA_3) && takesImageSize(PRO_IMAGE) && !takesImageSize('gemini-2.5-flash-image'));
  const env = { GEMINI_API_KEY: KEY, GEMINI_IMAGE_MODEL: NANO_BANANA_3 }, cfg = googleImageConfig(env), calls = [];
  assert.deepEqual([cfg.model, cfg.fallbackModel, cfg.pinned], [NANO_BANANA_3, PRO_IMAGE, true]);
  const fetchImpl = async (_n, url, o) => { calls.push({ url, o }); return calls.length === 1 ? json({ error: { message: `models/${NANO_BANANA_3} is not found` } }, 404) : picture(png); };
  await geminiImage({ prompt: 'a cap', images: [png], size: '1024x1024', cfg, env, fetchImpl });
  assert.match(calls[0].url, /\/v1beta\/models\/gemini-nano-banana-3:generateContent$/); assert.match(calls[1].url, /gemini-3-pro-image-preview:generateContent$/);
  assert.deepEqual(JSON.parse(calls[0].o.body).generationConfig.imageConfig, { aspectRatio: '1:1', imageSize: '2K' }, 'without the size it would draw at 1K');
  // with nothing set, what draws is what drew before
  const was = googleImageConfig({ GEMINI_API_KEY: KEY }); assert.deepEqual([was.model, was.fallbackModel, was.pinned], [PRO_IMAGE, 'gemini-2.5-flash-image', false]);
  assert.equal(imageModelName(NANO_BANANA_3), 'Nano Banana 3'); assert.equal(imageModelName(PRO_IMAGE), 'Nano Banana Pro');
});

test('the model chosen on the page applies to the running service only, and a model set in the service\'s settings wins', () => {
  const keep = { k: process.env.GEMINI_API_KEY, m: process.env.GEMINI_IMAGE_MODEL };
  try {
    process.env.GEMINI_API_KEY = KEY; delete process.env.GEMINI_IMAGE_MODEL;
    setGoogleImageChoice({ model: NANO_BANANA_3 });
    assert.equal(googleImageConfig().model, NANO_BANANA_3); assert.equal(googleImageConfig().fallbackModel, PRO_IMAGE);
    assert.equal(googleImageConfig({ GEMINI_API_KEY: KEY }).model, PRO_IMAGE, 'a config built from another env is not touched');
    process.env.GEMINI_IMAGE_MODEL = 'gemini-3-pro-image-preview'; assert.equal(googleImageConfig().model, PRO_IMAGE);
    delete process.env.GEMINI_IMAGE_MODEL; setGoogleImageChoice({}); assert.equal(googleImageConfig().model, PRO_IMAGE);
  } finally { setGoogleImageChoice({}); for (const [n, v] of [['GEMINI_API_KEY', keep.k], ['GEMINI_IMAGE_MODEL', keep.m]]) { if (v === undefined) delete process.env[n]; else process.env[n] = v; } }
});

test('a concept\'s picture from words has its own choice of provider', () => {
  const both = { OPENAI_API_KEY: 'k', GEMINI_API_KEY: KEY };
  assert.deepEqual(imageConfig(both).route, { edit: 'google', gen: 'openai', concept: 'openai' });
  assert.deepEqual(imageConfig({ ...both, IMAGE_CONCEPT_PROVIDER: 'google' }).route, { edit: 'google', gen: 'openai', concept: 'google' });
  assert.equal(imageConfig({ ...both, IMAGE_GEN_PROVIDER: 'google' }).route.concept, 'google', 'it follows every picture from words when it is not said');
  assert.equal(imageConfig({ OPENAI_API_KEY: 'k', IMAGE_CONCEPT_PROVIDER: 'google' }).route.concept, 'openai', 'Google is not chosen without its key');
  assert.equal(imageConfig({ GEMINI_API_KEY: KEY, IMAGE_PROVIDER: 'google' }).route.concept, 'google');
  setImageRouteChoice({ concept: 'google' });
  try { assert.equal(imageConfig(both).route.concept, 'openai', 'the page\'s choice is the running service\'s, not another env\'s'); } finally { setImageRouteChoice({}); }
});

test('the job is named from the file that asked', () => {
  assert.equal(imageJob('Error\n    at openaiEdit (file:///app/src/check.js:1:1)\n    at file:///app/src/lab-views.js:120:30\n    at timed (file:///app/src/telemetry.js:3:3)'), 'On-model view');
  assert.equal(imageJob('Error\n    at openaiEdit (file:///app/src/check.js:1:1)\n    at timed (file:///app/src/telemetry.js:3:3)\n    at makeHero (file:///app/src/studio.js:136:99)'), 'Hero render');
  assert.equal(imageJob('Error\n    at renderViews (file:///app/src/check.js:9:9)\n    at x (file:///app/src/server.js:9:9)'), 'Check render');
  assert.equal(imageJob('Error\n    at x (file:///app/src/something-new.js:9:9)'), 'Picture'); assert.equal(imageJob(''), 'Picture');
});

test('each picture really drawn is offered to the trial with the same words and references; a masked edit and clear artwork are not', async () => {
  const keep = { k: process.env.GEMINI_API_KEY, o: process.env.OPENAI_API_KEY, f: globalThis.fetch }, offers = [], urls = [];
  try {
    process.env.GEMINI_API_KEY = KEY; process.env.OPENAI_API_KEY = 'sk-test';
    globalThis.fetch = async (url, o) => { urls.push(String(url)); return /googleapis/.test(String(url)) ? picture(png) : json({ data: [{ b64_json: png.toString('base64') }] }); };
    setImageTrial({ offer: o => { offers.push(o); } });
    const cfg = imageConfig({ OPENAI_API_KEY: 'sk-test', GEMINI_API_KEY: KEY });
    await openaiEdit({ images: [png, png], prompt: 'as a photograph', cfg: { ...cfg, size: '1024x1536' } });
    assert.equal(offers.length, 1); assert.match(urls[0], /gemini-3-pro-image-preview/);
    assert.deepEqual([offers[0].kind, offers[0].by, offers[0].byModel, offers[0].images.length, offers[0].size, offers[0].prompt], ['edit', 'google', PRO_IMAGE, 2, '1024x1536', 'as a photograph']);
    assert.ok(Buffer.isBuffer(offers[0].picture) && typeof offers[0].job === 'string' && offers[0].job.length > 0);
    // a concept's picture from words: OpenAI as before, Google first once chosen
    await openaiImage('a heavy tee', cfg, { job: 'concept' }); assert.match(urls.at(-1), /api\.openai\.com\/v1\/images\/generations/); assert.deepEqual([offers[1].kind, offers[1].by], ['words', 'openai']);
    await openaiImage('a heavy tee', { ...cfg, route: { ...cfg.route, concept: 'google' } }, { job: 'concept' }); assert.match(urls.at(-1), /googleapis/); assert.equal(offers[2].by, 'google');
    // not offered, and not sent to Google: artwork on a clear ground, and an edit inside a painted mask
    const n = offers.length;
    await openaiImage('a crest', { ...cfg, background: 'transparent', route: { ...cfg.route, gen: 'google' } }); assert.match(urls.at(-1), /api\.openai\.com/);
    await openaiEdit({ images: [png], prompt: 'only here', cfg, mask: png }); assert.match(urls.at(-1), /api\.openai\.com\/v1\/images\/edits/);
    assert.equal(offers.length, n);
    // a trial that throws never stops the work
    setImageTrial({ offer: () => { throw new Error('no'); } }); assert.ok(Buffer.isBuffer(await openaiEdit({ images: [png], prompt: 'x', cfg })));
  } finally { setImageTrial(null); globalThis.fetch = keep.f; for (const [n, v] of [['GEMINI_API_KEY', keep.k], ['OPENAI_API_KEY', keep.o]]) { if (v === undefined) delete process.env[n]; else process.env[n] = v; } }
});

test('the trial draws the same picture with the model on trial and keeps the pair; it stops at its limit and writes a failure on the pair', async () => {
  const kept = [], drew = []; let left = 2, on = true;
  const t = imageTrial({ state: () => ({ on, model: NANO_BANANA_3, left, took: () => { left--; } }), keep: async p => { kept.push(p); }, googleCfg: () => ({ configured: true, model: PRO_IMAGE, fallbackModel: 'old', imageSize: '2K' }),
    draw: async a => { drew.push(a); if (/fail/.test(a.prompt)) throw new Error('Your prepayment credits are depleted'); return png; } });
  const o = { kind: 'edit', job: 'Hero render', prompt: 'a hoodie on a set', images: [png], size: '1024x1024', by: 'google', byModel: PRO_IMAGE, ms: 4200, picture: png };
  assert.equal(t.offer(o), true); await settle(t);
  assert.equal(kept.length, 1); assert.deepEqual([drew[0].cfg.model, drew[0].cfg.fallbackModel, drew[0].images.length, drew[0].size], [NANO_BANANA_3, null, 1, '1024x1024'], 'no fallback: another model\'s picture is never judged as this one\'s');
  const p = kept[0]; assert.deepEqual([p.job, p.kind, p.refs, p.a.by, p.a.model, p.a.ms, p.b.model, p.b.error], ['Hero render', 'edit', 1, 'google', PRO_IMAGE, 4200, NANO_BANANA_3, '']);
  const ma = await sharp(p.a.jpeg).metadata(), mb = await sharp(p.b.jpeg).metadata(); assert.deepEqual([ma.format, ma.width, mb.width], ['jpeg', 1400, 1400], 'both kept at the same size');
  // a failure is kept as a pair with its reason, and counts
  assert.equal(t.offer({ ...o, prompt: 'fail this one' }), true); await settle(t);
  assert.equal(kept[1].b.jpeg, null); assert.match(kept[1].b.error, /credits are depleted/);
  // the limit, the model on trial already in use, off, no Google key, no picture
  assert.equal(t.offer(o), false, 'none left');
  left = 5; assert.equal(t.offer({ ...o, byModel: NANO_BANANA_3 }), false); on = false; assert.equal(t.offer(o), false); on = true;
  assert.equal(imageTrial({ state: () => ({ on: true, model: NANO_BANANA_3, left: 5 }), keep: async () => {}, googleCfg: () => ({ configured: false }), draw: async () => png }).offer(o), false);
  assert.equal(t.offer({ ...o, picture: null }), false);
  assert.equal((await sharp(await trialJpeg(png)).metadata()).width, 1400);
});

test('what was picked is counted by job', () => {
  const rows = [{ job: 'Hero render', pick: 'b' }, { job: 'Hero render', pick: 'a' }, { job: 'Hero render', pick: 'b' }, { job: 'Hero render', pick: null }, { job: 'Hero render', pick: null, b_error: 'no credit' }, { job: 'Concept picture', pick: 'same' }];
  assert.deepEqual(trialTally(rows), [{ job: 'Hero render', pairs: 5, a: 1, b: 2, same: 0, open: 1, failed: 1 }, { job: 'Concept picture', pairs: 1, a: 0, b: 0, same: 1, open: 0, failed: 0 }]);
});

test('what is kept of the choice is cleaned: off unless said, Nano Banana 3 on trial, forty pairs', () => {
  assert.deepEqual(cleanImageModels(null), { trial: { on: false, model: NANO_BANANA_3, max: 40, note: '' }, use: { references: false, concept: false } });
  assert.deepEqual(cleanImageModels({ trial: { on: 'yes', model: 'x y', max: 9999 }, use: { references: true, concept: 1 } }), { trial: { on: false, model: NANO_BANANA_3, max: 200, note: '' }, use: { references: true, concept: false } });
});
