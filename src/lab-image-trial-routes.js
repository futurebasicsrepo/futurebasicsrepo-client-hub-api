// Image models side by side (/lab/images/trial, staff only): a new image model is tried beside the one in use on the team's own pieces,
// the team picks which picture is better job by job, and then switches the model on, here, with no change to the service's settings.
//   GET    /v1/lab/image-trial                 the trial (on or off, how many pairs are left), what draws now, the tally by job, the pairs
//   POST   /v1/lab/image-trial/settings        { trial: {on}, use: {references, conceptOpenai, artOpenai} }  start or stop the trial; what draws
//   POST   /v1/lab/image-trial/run             { pieces }  draw a concept picture and a front view for the most recent pieces (not saved on them)
//   POST   /v1/lab/image-trial/:id/pick        { pick: 'a'|'b'|'same'|null }
//   GET    /v1/lab/image-trial/:id/:side       the picture (side a: the model in use; b: the model on trial)
//   DELETE /v1/lab/image-trial                 every pair
//   POST   /v1/lab/image-trial/compare         { prompt, picture? }  one brief drawn by every model at once (OpenAI, and both of Google's) → { id }
//   GET    /v1/lab/image-trial/compare/:id     what each has drawn so far. Nothing live changes; the last twelve are kept, in memory only
// What is kept (app_settings, key imageModels): { trial: { on, model, max, note }, use: { references, conceptOpenai, artOpenai } }.
//   use.references     the model on trial in place of Nano Banana Pro, wherever Google draws (setGoogleImageChoice, src/google-ai.js)
//   use.conceptOpenai  a concept's picture from words goes to OpenAI first; Google draws it otherwise (setImageRouteChoice, src/check.js)
//   use.artOpenai      the same for graphics and motifs, drawn on a clear ground
// A model set in the service's own settings (GEMINI_IMAGE_MODEL, IMAGE_CONCEPT_PROVIDER, IMAGE_ART_PROVIDER) wins over the page, and the page says so.
import sharp from 'sharp';
import { randomUUID } from 'node:crypto';
import { imageConfig, realImage, pictureBy, setImageTrial, setImageRouteChoice, googleCredit } from './check.js';
import { NANO_BANANA_3, PRO_IMAGE, imageModelName, setGoogleImageChoice } from './google-ai.js';
import { imageTrial, trialTally, trialJpeg } from './image-trial.js';
import { renderConcept } from './lab-concepts.js';
import { makeViews } from './lab-views.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i, KEY = 'imageModels';
const clip = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
export const cleanImageModels = v => ({
  trial: { on: v?.trial?.on === true, model: /^[\w.-]{3,80}$/.test(String(v?.trial?.model || '')) ? v.trial.model : NANO_BANANA_3, max: Math.max(1, Math.min(200, Math.round(Number(v?.trial?.max)) || 40)), note: clip(v?.trial?.note, 240) },
  use: { references: v?.use?.references === true, conceptOpenai: v?.use?.conceptOpenai === true, artOpenai: v?.use?.artOpenai === true }
});

export function registerLabImageTrialRoutes(app, d) {
  const { pool, authenticate, adminOnly, staffOnly = adminOnly, env = process.env, log = console, imageCfg = () => imageConfig(env), render = renderConcept, views = makeViews, trialDraw = undefined, compareDraw = pictureBy, ready: migrated = null } = d;
  const staff = [authenticate, staffOnly], bad = (reply, error, code = 422) => reply.code(code).send({ error });
  const actorOf = req => (UUID.test(String(req.auth?.sub || '')) ? req.auth.sub : null);
  let S = cleanImageModels({}), kept = 0, fails = 0, running = null;
  const save = async () => pool.query(`insert into app_settings(key, value) values($1,$2) on conflict(key) do update set value=excluded.value, updated_at=now()`, [KEY, JSON.stringify(S)]);
  // what the page chose, handed to the two places that decide which model draws
  const apply = () => { setGoogleImageChoice(S.use.references ? { model: S.trial.model } : {}); setImageRouteChoice({ ...(S.use.conceptOpenai ? { concept: 'openai' } : {}), ...(S.use.artOpenai ? { art: 'openai' } : {}) }); };
  const trial = imageTrial({
    state: () => ({ on: S.trial.on, model: S.trial.model, left: S.trial.max - kept, took: () => { kept++; } }),
    ...(trialDraw ? { draw: trialDraw } : {}),
    async keep(p) {
      await pool.query(`insert into lab_image_trials(job, kind, prompt, refs, size, a_by, a_model, a_ms, a_jpeg, b_model, b_ms, b_jpeg, b_error) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
        [p.job, p.kind, p.prompt, p.refs, p.size, p.a.by, p.a.model, p.a.ms, p.a.jpeg, p.b.model, p.b.ms, p.b.jpeg, p.b.error || '']);
      // a model that cannot draw (no credit on the account, a name the key does not know) is not asked forty times: three in a row stop the trial, with why
      fails = p.b.error ? fails + 1 : 0;
      if (fails >= 3 && S.trial.on) { S.trial = { ...S.trial, on: false, note: `Stopped after three pictures in a row could not be drawn: ${clip(p.b.error, 160)}` }; await save().catch(() => {}); }
      else if (kept >= S.trial.max && S.trial.on) { S.trial = { ...S.trial, on: false, note: `Finished: ${S.trial.max} pairs made.` }; await save().catch(() => {}); }
    }
  });
  // the choice kept from before the service started: read once, then every change is applied as it is saved
  const ready = (async () => {
    try { await migrated; const v = (await pool.query('select value from app_settings where key=$1', [KEY])).rows[0]?.value; S = cleanImageModels(v || {}); kept = Number((await pool.query('select count(*)::int n from lab_image_trials')).rows[0]?.n) || 0; }
    catch (e) { log.warn?.({ err: e.message }, 'image models: the kept choice could not be read'); }
    apply(); setImageTrial(trial); { const c = imageCfg(); log.info?.({ route: c.route || null, googleImageModel: c.google?.model || null }, 'image models in use, with the team\'s choices'); }
  })();

  const now = () => { const cfg = imageCfg(), g = cfg.google || {};
    return { connected: realImage(cfg) || cfg.provider === 'fixture', google: Boolean(g.configured), openai: cfg.openai !== false && cfg.provider === 'openai',
      references: cfg.route?.edit === 'google' ? { by: 'google', model: g.model, name: imageModelName(g.model) } : { by: 'openai', model: cfg.model, name: 'OpenAI' },
      concept: cfg.route?.concept === 'google' ? { by: 'google', model: g.model, name: imageModelName(g.model) } : { by: 'openai', model: cfg.model, name: 'OpenAI' },
      art: cfg.route?.art === 'google' ? { by: 'google', model: g.model, name: imageModelName(g.model) } : { by: 'openai', model: cfg.model, name: 'OpenAI' },
      pinned: { references: Boolean(g.pinned), concept: Boolean(env.IMAGE_CONCEPT_PROVIDER), art: Boolean(env.IMAGE_ART_PROVIDER) }, googleOut: googleCredit() }; };
  const shape = r => ({ id: r.id, job: r.job, kind: r.kind, refs: r.refs, prompt: r.prompt, at: r.created_at, pick: r.pick || null,
    a: { by: r.a_by, model: r.a_model, name: r.a_by === 'google' ? imageModelName(r.a_model) : 'OpenAI', ms: r.a_ms }, b: { model: r.b_model, name: imageModelName(r.b_model), ms: r.b_ms, error: r.b_error || '', picture: r.has_b } });

  app.get('/v1/lab/image-trial', { preHandler: staff }, async () => {
    await ready;
    const rows = (await pool.query(`select id, job, kind, refs, prompt, a_by, a_model, a_ms, b_model, b_ms, b_error, b_jpeg is not null has_b, pick, created_at from lab_image_trials order by created_at desc limit 200`)).rows;
    return { trial: { ...S.trial, name: imageModelName(S.trial.model), kept, left: Math.max(0, S.trial.max - kept), running: Boolean(running), ran: running }, use: S.use, now: now(),
      models: { trial: { id: S.trial.model, name: imageModelName(S.trial.model) }, inUse: { id: PRO_IMAGE, name: imageModelName(PRO_IMAGE) } }, tally: trialTally(rows), pairs: rows.map(shape) };
  });

  app.post('/v1/lab/image-trial/settings', { preHandler: staff }, async (req, reply) => {
    await ready; const b = req.body && typeof req.body === 'object' ? req.body : {}, cfg = imageCfg();
    if (b.trial && typeof b.trial.on === 'boolean') {
      if (b.trial.on && !cfg.google?.configured) return bad(reply, 'Google\'s image models are not connected: the service has no Google AI key (GEMINI_API_KEY)', 409);
      if (b.trial.on && kept >= S.trial.max) return bad(reply, `The trial has made its ${S.trial.max} pairs. Clear them to run it again.`, 409);
      S.trial = { ...S.trial, on: b.trial.on, note: '' }; fails = 0;
    }
    if (b.use && typeof b.use === 'object') {
      if (b.use.references === true && !cfg.google?.configured) return bad(reply, 'Google\'s image models are not connected: the service has no Google AI key (GEMINI_API_KEY)', 409);
      for (const k of ['references', 'conceptOpenai', 'artOpenai']) if (typeof b.use[k] === 'boolean') S.use = { ...S.use, [k]: b.use[k] };
    }
    await save(); apply();
    log.info?.({ by: actorOf(req), trial: S.trial.on, use: S.use }, 'image models: the choice changed');
    return { trial: S.trial, use: S.use, now: now() };
  });

  // The trial on the team's own pieces: for the most recently changed pieces with a picture, a concept picture from words and a front view
  // on a model are drawn again, as the Lab draws them, and thrown away. Only the pairs are kept. One run at a time, in the background.
  app.post('/v1/lab/image-trial/run', { preHandler: staff }, async (req, reply) => {
    await ready; const cfg = imageCfg();
    if (!S.trial.on) return bad(reply, 'Start the trial first', 409);
    if (!realImage(cfg) && cfg.provider !== 'fixture') return bad(reply, 'No image model is connected', 409);
    if (running) return bad(reply, 'A run is already going', 409);
    const n = Math.max(1, Math.min(10, Math.round(Number(req.body?.pieces)) || 10));
    const rows = (await pool.query(`select id, name, category, twist, spec, image from lab_concepts where image is not null and status <> 'rejected' order by updated_at desc limit $1`, [n])).rows;
    if (!rows.length) return bad(reply, 'There is no piece with a picture yet');
    running = { pieces: rows.length, done: 0, startedAt: new Date().toISOString(), by: actorOf(req) };
    (async () => {
      for (const c of rows) {
        if (!S.trial.on) break;
        const concept = { name: c.name, category: c.category, twist: c.twist, spec: c.spec || {} };
        // (no artwork handed in, so the picture is drawn from the words alone; the marks are not laid on it: the trial compares what the models draw)
        try { await render(concept, { cfg, brandNames: [], arts: new Map(), locate: async () => null }); } catch (e) { log.warn?.({ err: e.message, piece: c.id }, 'image trial run: the concept picture failed'); }
        try { await views({ concept, picture: c.image, kinds: ['model_front'], cfg }); } catch (e) { log.warn?.({ err: e.message, piece: c.id }, 'image trial run: the view failed'); }
        running.done++;
      }
    })().catch(e => log.warn?.({ err: e.message }, 'image trial run failed')).finally(() => { running = null; });
    return reply.code(202).send({ pieces: rows.length });
  });

  // ---- one brief, every model ----
  const COMPARED = new Map();
  const everyModel = cfg => [...(cfg.provider === 'openai' || cfg.openai ? [{ by: 'openai', model: cfg.model, name: 'OpenAI' }] : []), ...(cfg.google?.configured ? [PRO_IMAGE, NANO_BANANA_3].map(model => ({ by: 'google', model, name: imageModelName(model) })) : []), ...(cfg.provider === 'fixture' ? [{ by: 'fixture', model: 'fixture', name: 'Test picture' }] : [])];
  app.post('/v1/lab/image-trial/compare', { preHandler: staff, bodyLimit: 24_000_000 }, async (req, reply) => {
    const cfg = imageCfg(), prompt = String(req.body?.prompt || '').trim().slice(0, 3000), models = everyModel(cfg); if (prompt.length < 8) return bad(reply, 'Say what to draw');
    if (!models.length) return bad(reply, 'No image model is connected', 409);
    if ([...COMPARED.values()].some(j => j.models.some(m => !m.done))) return bad(reply, 'A brief is still being drawn', 409);
    let images = []; if (req.body?.picture) { const m = /^data:image\/(?:png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/i.exec(String(req.body.picture)); if (!m) return bad(reply, 'Send the picture as a PNG, JPG or WebP');
      try { images = [await sharp(Buffer.from(m[1], 'base64')).rotate().flatten({ background: '#ffffff' }).resize({ width: 1536, height: 1536, fit: 'inside', withoutEnlargement: true }).png().toBuffer()]; } catch { return bad(reply, 'The picture could not be read'); } }
    const job = { id: randomUUID(), prompt, refs: images.length, at: new Date().toISOString(), models: models.map(m => ({ ...m, done: false, ms: 0, picture: '', error: '' })) };
    COMPARED.set(job.id, job); while (COMPARED.size > 12) COMPARED.delete(COMPARED.keys().next().value);
    for (const m of job.models) { const t0 = Date.now(); (async () => (m.by === 'fixture' ? sharp({ create: { width: 640, height: 640, channels: 3, background: '#dfe3e8' } }).jpeg().toBuffer() : compareDraw({ by: m.by, model: m.model, prompt, images }, cfg)))()
      .then(async b => { m.picture = `data:image/jpeg;base64,${(await trialJpeg(b)).toString('base64')}`; }).catch(e => { m.error = clip(e?.message || 'It could not be drawn', 240); }).finally(() => { m.ms = Date.now() - t0; m.done = true; }); }
    return reply.code(202).send({ id: job.id, models: job.models.map(m => m.name) });
  });
  app.get('/v1/lab/image-trial/compare/:id', { preHandler: staff }, async (req, reply) => COMPARED.get(String(req.params.id)) || bad(reply, 'That brief is no longer kept: draw it again', 404));

  app.post('/v1/lab/image-trial/:id/pick', { preHandler: staff }, async (req, reply) => {
    if (!UUID.test(String(req.params.id))) return bad(reply, 'Not found', 404);
    const pick = ['a', 'b', 'same'].includes(req.body?.pick) ? req.body.pick : null;
    const r = await pool.query('update lab_image_trials set pick=$2, picked_by=$3, picked_at=now() where id=$1 returning id', [req.params.id, pick, actorOf(req)]);
    return r.rowCount ? { ok: true, pick } : bad(reply, 'Not found', 404);
  });

  app.get('/v1/lab/image-trial/:id/:side', { preHandler: staff }, async (req, reply) => {
    const side = req.params.side === 'a' ? 'a_jpeg' : req.params.side === 'b' ? 'b_jpeg' : null; if (!side || !UUID.test(String(req.params.id))) return bad(reply, 'Not found', 404);
    const buf = (await pool.query(`select ${side} jpeg from lab_image_trials where id=$1`, [req.params.id])).rows[0]?.jpeg; if (!buf) return bad(reply, 'Not found', 404);
    return reply.header('cache-control', 'private, max-age=86400').type('image/jpeg').send(buf);
  });

  app.delete('/v1/lab/image-trial', { preHandler: staff }, async () => {
    await ready; const r = await pool.query('delete from lab_image_trials'); kept = 0; fails = 0; if (S.trial.note) { S.trial = { ...S.trial, note: '' }; await save(); }
    return { cleared: r.rowCount };
  });
  return { ready, state: () => S };
}
