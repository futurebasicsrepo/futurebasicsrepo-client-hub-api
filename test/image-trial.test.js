// A new image model on trial beside the one in use (src/image-trial.js), the hook that offers it every picture really drawn (src/check.js),
// and the switch: which Google model draws and where a concept's picture from words goes (src/google-ai.js, src/check.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { imageTrial, trialTally, trialJpeg } from '../src/image-trial.js';
import { geminiImage, googleImageConfig, setGoogleImageChoice, takesImageSize, imageModelName, NANO_BANANA_3, PRO_IMAGE } from '../src/google-ai.js';
import { imageConfig, imageJob, openaiEdit, openaiImage, setImageRouteChoice, setImageTrial, googleCredit, googleCreditAgain } from '../src/check.js';
import { cleanImageModels } from '../src/lab-image-trial-routes.js';
import { groundFor } from '../src/clear-ground.js';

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

test('a new concept\'s picture and a graphic go to Google first when it is connected; the service or the team can say OpenAI', () => {
  const both = { OPENAI_API_KEY: 'k', GEMINI_API_KEY: KEY };
  assert.deepEqual(imageConfig(both).route, { edit: 'google', gen: 'openai', concept: 'google', art: 'google' });
  assert.deepEqual(imageConfig({ ...both, IMAGE_CONCEPT_PROVIDER: 'openai', IMAGE_ART_PROVIDER: 'openai' }).route, { edit: 'google', gen: 'openai', concept: 'openai', art: 'openai' });
  assert.equal(imageConfig({ ...both, IMAGE_GEN_PROVIDER: 'openai' }).route.concept, 'openai', 'one setting for every picture from words still covers it');
  const alone = imageConfig({ OPENAI_API_KEY: 'k', IMAGE_CONCEPT_PROVIDER: 'google', IMAGE_ART_PROVIDER: 'google' }).route; assert.deepEqual([alone.concept, alone.art], ['openai', 'openai'], 'Google is not chosen without its key');
  const g = imageConfig({ GEMINI_API_KEY: KEY, IMAGE_PROVIDER: 'google' }).route; assert.deepEqual([g.concept, g.art], ['google', 'google']);
  setImageRouteChoice({ concept: 'openai', art: 'openai' });
  try { assert.equal(imageConfig(both).route.concept, 'google', 'the page\'s choice is the running service\'s, not another env\'s'); } finally { setImageRouteChoice({}); }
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
    // a concept's picture from words: Google first, OpenAI when the team says so
    await openaiImage('a heavy tee', cfg, { job: 'concept' }); assert.match(urls.at(-1), /googleapis/); assert.deepEqual([offers[1].kind, offers[1].by], ['words', 'google']);
    await openaiImage('a heavy tee', { ...cfg, route: { ...cfg.route, concept: 'openai' } }, { job: 'concept' }); assert.match(urls.at(-1), /api\.openai\.com\/v1\/images\/generations/); assert.equal(offers[2].by, 'openai');
    // not offered to the trial: artwork on a clear ground, and an edit inside a painted mask (which Google cannot take)
    const n = offers.length;
    await openaiImage('a crest', { ...cfg, background: 'transparent', route: { ...cfg.route, art: 'openai' } }); assert.match(urls.at(-1), /api\.openai\.com/);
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
  assert.deepEqual(cleanImageModels(null), { trial: { on: false, model: NANO_BANANA_3, max: 40, note: '' }, use: { references: false, conceptOpenai: false, artOpenai: false } });
  assert.deepEqual(cleanImageModels({ trial: { on: 'yes', model: 'x y', max: 9999 }, use: { references: true, concept: true, artOpenai: 1 } }), { trial: { on: false, model: NANO_BANANA_3, max: 200, note: '' }, use: { references: true, conceptOpenai: false, artOpenai: false } });
});

test('a graphic is drawn by Google on one flat colour, which is cut out; anything else, and OpenAI draws it', async () => {
  const keep = { k: process.env.GEMINI_API_KEY, o: process.env.OPENAI_API_KEY, f: globalThis.fetch, w: console.warn }, seen = [];
  const pic = (ground, extra = '') => sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="800" height="800"><rect width="800" height="800" fill="${ground}"/><circle cx="400" cy="400" r="250" fill="#ffffff"/><circle cx="400" cy="400" r="60" fill="${ground}"/>${extra}</svg>`)).jpeg({ quality: 90 }).toBuffer();
  const clearPng = await sharp({ create: { width: 64, height: 64, channels: 4, background: { r: 10, g: 20, b: 30, alpha: 1 } } }).png().toBuffer(); let google = async () => picture(await pic('#ff00ff'));
  const at = async (b, x, y) => { const { data, info } = await sharp(b).ensureAlpha().raw().toBuffer({ resolveWithObject: true }); return [...data.subarray((y * info.width + x) * 4, (y * info.width + x) * 4 + 4)]; };
  try {
    console.warn = () => {}; process.env.GEMINI_API_KEY = KEY; process.env.OPENAI_API_KEY = 'sk-test'; googleCreditAgain();
    globalThis.fetch = async (url, o) => { const g = /googleapis/.test(String(url)); seen.push([g ? 'google' : 'openai', JSON.parse(o.body)]); return g ? google() : json({ data: [{ b64_json: clearPng.toString('base64') }] }); };
    const cfg = { ...imageConfig({ OPENAI_API_KEY: 'sk-test', GEMINI_API_KEY: KEY }), size: '1024x1024', format: 'png', background: 'transparent' }, words = 'A white ring, in white and navy, on a fully transparent background: no garment.';
    let out = await openaiImage(words, cfg); const said = seen[0][1].contents[0].parts[0].text;
    assert.deepEqual(seen.map(x => x[0]), ['google']); assert.match(said, /flat (cyan|magenta) \(#/); assert.doesNotMatch(said, /transparent/); assert.equal(out.drawnBy, PRO_IMAGE);
    google = async () => picture(await pic(/#[0-9A-F]{6}/.exec(said)[0])); out = await openaiImage(words, cfg);
    assert.equal((await at(out, 10, 10))[3], 0, 'the ground is gone'); assert.equal((await at(out, 400, 400))[3], 0, 'and out of the hole in the middle'); assert.deepEqual((await at(out, 400, 250)).map(v => v > 245), [true, true, true, true], 'white ink stays');
    // drawn on white, or as a scene: OpenAI, which draws on a clear ground itself, is asked
    seen.length = 0; google = async () => picture(await pic('#ffffff')); out = await openaiImage(words, cfg); assert.deepEqual(seen.map(x => x[0]), ['google', 'openai']); assert.equal(seen[1][1].background, 'transparent'); assert.ok(out.equals(clearPng));
    // no credit on the Google account: OpenAI draws, and is asked first for a while instead of waiting on a refusal each time
    seen.length = 0; google = async () => json({ error: { code: 402, message: 'Your prepayment credits are depleted.' } }, 402); await openaiImage(words, cfg); assert.match(googleCredit().why, /out of credit/); await openaiImage(words, cfg); assert.deepEqual(seen.map(x => x[0]), ['google', 'openai', 'openai']);
  } finally { googleCreditAgain(); globalThis.fetch = keep.f; console.warn = keep.w; for (const [n, v] of [['GEMINI_API_KEY', keep.k], ['OPENAI_API_KEY', keep.o]]) { if (v === undefined) delete process.env[n]; else process.env[n] = v; } }
});

test('the ground is a colour the graphic does not use', () => {
  assert.equal(groundFor('a forest green pine').name, 'magenta'); assert.equal(groundFor('a purple iris').name, 'green'); assert.notEqual(groundFor('pink flamingo, green palms').name, 'green'); assert.equal(groundFor('ink #1f3a5f on #f2ebdd').name, 'magenta'); assert.equal(groundFor('').name, 'magenta');
});

test('one brief is drawn by every model connected, each on its own; one that fails says so beside the others', async () => {
  const { default: Fastify } = await import('fastify'), { registerLabImageTrialRoutes } = await import('../src/lab-image-trial-routes.js');
  const app = Fastify(), asked = [], pool = { query: async () => ({ rows: [], rowCount: 0 }) }, cfg = imageConfig({ OPENAI_API_KEY: 'k', GEMINI_API_KEY: KEY });
  registerLabImageTrialRoutes(app, { pool, authenticate: async () => {}, staffOnly: async (q, r) => { if (q.headers['x-no']) return r.code(403).send({ error: 'no' }); }, imageCfg: () => cfg, log: {}, compareDraw: async (o) => { asked.push(o); if (o.model === NANO_BANANA_3) throw new Error('no credit'); return png; } });
  const post = (payload, headers = {}) => app.inject({ method: 'POST', url: '/v1/lab/image-trial/compare', payload, headers });
  assert.equal((await post({ prompt: 'a pair of headphones' }, { 'x-no': '1' })).statusCode, 403); assert.equal((await post({ prompt: 'x' })).statusCode, 422); assert.equal((await post({ prompt: 'a pair of headphones', picture: 'data:text/html;base64,AAAA' })).statusCode, 422); assert.equal(asked.length, 0);
  const r = await post({ prompt: 'a pair of headphones', picture: `data:image/png;base64,${png.toString('base64')}` }); assert.equal(r.statusCode, 202); assert.deepEqual(r.json().models, ['OpenAI', 'Nano Banana Pro', 'Nano Banana 3']);
  let j; for (let i = 0; i < 100; i++) { j = (await app.inject(`/v1/lab/image-trial/compare/${r.json().id}`)).json(); if (j.models.every(m => m.done)) break; await new Promise(x => setTimeout(x, 20)); }
  assert.deepEqual(asked.map(o => [o.by, o.images.length]), [['openai', 1], ['google', 1], ['google', 1]]); assert.ok(j.models[0].picture.startsWith('data:image/jpeg') && j.models[1].picture && !j.models[2].picture && j.models[2].error === 'no credit');
  assert.equal((await app.inject('/v1/lab/image-trial/compare/nope')).statusCode, 404); await app.close();
});
