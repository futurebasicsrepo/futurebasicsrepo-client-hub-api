// Design Lab engineering for hard goods, toys, home objects and electronics (the page is src/lab-engineer.html at /lab/engineer, inside Design;
// the engineering is src/lab-assembly.js, shared with the page):
//   GET  /v1/lab/concepts/:id/assembly              the saved assembly, or one drawn from the concept's words; with the engineering read of it
//   PUT  /v1/lab/concepts/:id/assembly              save {spec} → the read
//   POST /v1/lab/concepts/:id/assembly/start        {arch, w, d, h, mah, radio, display, buttons} start again from an archetype (saved)
//   POST /v1/lab/concepts/:id/assembly/read         the concept's picture read for its archetype, size and features (Claude), not saved
//   POST /v1/lab/concepts/:id/assembly/compose      {w, d, h, notes, change} the client's own concept or drawing engineered (src/lab-assembly-compose.js), in the background → {id}
//   GET  /v1/lab/concepts/:id/assembly/compose/:job  ?v= how far it is, with the parts laid out so far when they changed since v; the result is saved
//   POST /v1/lab/concepts/:id/assembly/photo        {image} the 3D view as it stands made into a photograph of the finished product → {id}
//   GET  /v1/lab/concepts/:id/assembly/photo/:job   the photograph, once it is made; the page puts it on the concept if it is wanted
//   GET  /v1/lab/concepts/:id/assembly.stl          ?t=0..1 pulled apart, ?part=id one part: binary STL in mm
//   GET  /v1/lab/concepts/:id/assembly.svg          the exploded isometric drawing with balloons and the parts list (?t=)
//   GET  /v1/lab/concepts/:id/block.svg             an electronic product's block diagram
//   GET  /v1/lab/concepts/:id/bom.csv               the parts list with materials, processes, unit and tool costs
import './elec.js';
import sharp from 'sharp';
import { sendDrawing } from './lab-cad.js';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { callJsonSchema } from './studio.js';
import { realMeshes, isoPicture } from './lab-parts-mesh.js';
import { packFromAssembly } from './lab-assembly.js';
import { stepOf } from './lab-step.js';
import { reviewAssembly, BAR as REVIEW_BAR } from './lab-assembly-review.js';
import { composeAssembly, askStreaming, usageCents } from './lab-assembly-compose.js';
import { CREDITS } from './lab-plans.js';
import { imageConfig, pictureBy } from './check.js';
import { NANO_BANANA_3 } from './google-ai.js';
import { sampleOf, factorsOf, calibrated } from './lab-cost-calibration.js';
import { REFERENCE, runBenchmark } from './lab-benchmark.js';
import { openaiAsk } from './lab-shoe-review.js';
import { trackedFetch, timed } from './telemetry.js';
import { archetype, cleanAssembly, engineer, guessArch, namedArches, radioOf, stlOf, drawingSvg, blockSvg, bomCsv, bomRows, ARCHES, RESINS, PROCESSES, FINISHES, FIXES, SHAPES, ELEC, AGES } from './lab-assembly.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// the categories engineered as parts rather than cut from a pattern
export const ENGINEERED = ['electronics', 'toys', 'home'];
// a part a factory makes (moulded, machined, stamped, cut), as against one bought in or a board
const madeHere = p => p.process !== 'bought in' && p.shape !== 'pcb';
// a size written in the concept's words: "120 x 70 x 86 mm", "9 cm tall"
export function dimsOf(c = {}) {
  const t = [c.name, c.spec?.description, c.spec?.silhouette, (c.spec?.details || []).join(' ')].join(' ');
  const u = s => (/cm/i.test(s) ? 10 : /in|"/i.test(s) ? 25.4 : 1), m = /(\d+(?:\.\d+)?)\s*[x×]\s*(\d+(?:\.\d+)?)(?:\s*[x×]\s*(\d+(?:\.\d+)?))?\s*(mm|cm|in|")/i.exec(t);
  if (m) { const k = u(m[4]), v = [m[1], m[2], m[3]].filter(Boolean).map(x => Number(x) * k); return v.length === 3 ? { w: v[0], d: v[1], h: v[2] } : { w: v[0], d: v[0], h: v[1] }; }
  const h = /(\d+(?:\.\d+)?)\s*(mm|cm|in|")\s*(tall|high)/i.exec(t); return h ? { h: Number(h[1]) * u(h[2]) } : {};
}
const READ_SCHEMA = { type: 'object', properties: {
  product: { type: 'boolean', description: 'false when the picture does not show a physical product' },
  arch: { type: 'string', enum: Object.keys(ARCHES).filter(k => k !== 'custom') },
  w: { type: 'number', description: 'overall width in mm, estimated' }, d: { type: 'number', description: 'overall depth in mm' }, h: { type: 'number', description: 'overall height in mm' },
  radio: { type: 'string', enum: ['none', 'ble', 'wifi'] }, display: { type: 'string', enum: ['none', 'oled', 'lcd'] }, buttons: { type: 'integer', minimum: 0, maximum: 12 },
  mah: { type: 'integer', minimum: 0, maximum: 20000, description: 'a likely battery capacity, 0 when it plugs in' }, colour: { type: 'string', description: 'the main body colour as #rrggbb' },
  why: { type: 'string', description: 'one sentence: what the picture shows that led to these' }
}, required: ['product', 'arch', 'w', 'd', 'h', 'why'] };

export function registerLabAssemblyRoutes(app, d) {
  const { pool, authenticate, adminOnly, env = process.env, askImpl = callJsonSchema, log = console } = d;
  const pre = [authenticate, adminOnly], bad = (reply, error, code = 422, more = {}) => reply.code(code).send({ error, ...more });
  const actorOf = req => (UUID.test(String(req.auth?.sub || '')) ? req.auth.sub : null);
  const concept = async id => (UUID.test(String(id)) ? (await pool.query('select id, name, category, spec, product_id, twist, (image is not null) has_image from lab_concepts where id=$1', [id])).rows[0] : null);
  const proposal = c => { const s = archetype(guessArch(c), dimsOf(c), { radio: radioOf(c), display: /\boled\b/i.test(c.spec?.description || '') ? 'oled' : 'lcd' }); s.name = c.name; if (c.category === 'toys') s.age = '3+'; return s; };
  async function load(id) {
    const c = await concept(id); if (!c) return null;
    const row = (await pool.query('select spec, updated_at from lab_assemblies where concept_id=$1', [c.id])).rows[0] || null;
    const spec = row ? cleanAssembly({ ...row.spec, name: row.spec?.name || c.name }) : proposal(c);
    // an assembly nobody has saved is a starting point: where it came from, so the page can say it is a guess (and not the concept's picture)
    const start = row ? null : { from: ARCHES[c.spec?.arch] ? 'chosen' : 'words', arch: spec.arch, named: ARCHES[c.spec?.arch] ? [] : namedArches(c), picture: Boolean(c.has_image) };
    return { c, spec, saved: Boolean(row), updatedAt: row?.updated_at || null, start };
  }
  const save = async (c, spec, actor) => { const s = cleanAssembly({ ...spec, name: spec.name || c.name }); await pool.query(`insert into lab_assemblies(concept_id, spec, updated_by) values($1,$2,$3) on conflict(concept_id) do update set spec=excluded.spec, updated_by=excluded.updated_by, updated_at=now()`, [c.id, s, actor]); return s; };
  const read = E => ({ parts: E.parts, tools: E.tools, toolCost: E.toolCost, weeks: E.weeks, checks: E.checks, steps: E.steps, labour: E.labour, unit: E.unit, amort: E.amort, landed: E.landed, mass: E.mass, pcb: E.pcb, power: E.power, certs: E.certs, extent: E.extent, harness: E.harness, bom: bomRows(E) });
  const options = { archetypes: Object.fromEntries(Object.entries(ARCHES).map(([k, v]) => [k, v])), resins: Object.keys(RESINS), processes: Object.keys(PROCESSES), finishes: FINISHES, fixes: Object.keys(FIXES), shapes: SHAPES, elec: Object.fromEntries(Object.entries(ELEC).map(([k, v]) => [k, v.name])), ages: AGES };

  app.get('/v1/lab/concepts/:id/assembly', { preHandler: pre }, async (req, reply) => {
    const L = await load(req.params.id); if (!L) return bad(reply, 'Not found', 404);
    const E = engineer(L.spec);
    return { concept: { id: L.c.id, name: L.c.name, category: L.c.category, productId: L.c.product_id || null }, engineered: ENGINEERED.includes(L.c.category), spec: L.spec, saved: L.saved, start: L.start, hasPicture: Boolean(L.c.has_image), composing: [...composing.values()].find(j => j.conceptId === L.c.id && j.status === 'running')?.id || null, credits: req.lab?.access?.credits ? { engineer: CREDITS.engineer, adjust: CREDITS.adjust, view: CREDITS.view, redraw: CREDITS.redraw } : null, updatedAt: L.updatedAt, options, eng: { ...read(E), calibrated: calibrated(E, (await calibration())[E.spec.kind === 'electronics' ? 'electronics' : 'goods']) }, calibration: await calibration() };
  });
  app.put('/v1/lab/concepts/:id/assembly', { preHandler: pre, bodyLimit: 2_000_000 }, async (req, reply) => {
    const c = await concept(req.params.id); if (!c) return bad(reply, 'Not found', 404);
    const s0 = req.body?.spec; if (!s0 || !Array.isArray(s0.parts)) return bad(reply, 'Send {spec: {parts: [...]}}');
    if (!s0.parts.length) return bad(reply, 'An assembly needs at least one part');
    const spec = await save(c, s0, actorOf(req)); return { ok: true, spec, eng: read(engineer(spec)) };
  });
  app.post('/v1/lab/concepts/:id/assembly/start', { preHandler: pre }, async (req, reply) => {
    const c = await concept(req.params.id); if (!c) return bad(reply, 'Not found', 404);
    const b = req.body || {}, arch = ARCHES[b.arch] ? b.arch : guessArch(c);
    const s = archetype(arch, { w: b.w, d: b.d, h: b.h }, { mah: b.mah || null, radio: ['none', 'ble', 'wifi'].includes(b.radio) ? b.radio : radioOf(c), display: b.display, buttons: b.buttons, colour: b.colour });
    s.name = c.name; if (AGES[b.age]) s.age = b.age; else if (c.category === 'toys') s.age = '3+';
    const spec = await save(c, s, actorOf(req)); return { ok: true, spec, eng: read(engineer(spec)) };
  });
  // ---- designed from the client's own concept or drawing (src/lab-assembly-compose.js): Claude lays out the parts in the engine's terms, sees
  // what it made beside the picture, and puts right what differs and what the checks find. It takes minutes, so it runs in the background, the
  // page draws the product as its parts arrive, and the result is saved like a start, whether or not the page is still open. ASSEMBLY_COMPOSE_FIXTURE (a list of
  // answers, one per call) stands in for Claude in tests; ENGINEERING_COMPOSE_DAILY (30) caps a day's.
  const composed = { day: '', n: 0 }, composing = new Map();
  const composeAsk = onUsage => {
    if (env.AI_FIXTURE || !env.ANTHROPIC_API_KEY) { let list = null; try { const f = String(env.ASSEMBLY_COMPOSE_FIXTURE || '').trim(); list = f ? JSON.parse(f.startsWith('[') ? f : readFileSync(f, 'utf8')) : null; } catch { list = null; } if (!Array.isArray(list) || !list.length) return null; let i = 0;
      return async (system, content, { onText } = {}) => { const a = list[Math.min(i++, list.length - 1)], text = JSON.stringify(a), wait = Number(env.AI_FIXTURE_DELAY_MS) || 0; if (wait && onText) for (const k of [.3, .6, .9]) { await new Promise(res => setTimeout(res, wait)); onText(text.slice(0, Math.round(text.length * k))); } return a; }; }
    const stream = d.composeImpl || askStreaming({ onUsage }); return (...a) => timed('anthropic', () => stream(...a));
  };
  // what each run going was charged: given back when it fails, when the picture is not a product, and when the service restarts under it
  const starting = new Set(), owed = new Map(), giveBack = async id => { const labCharges = owed.get(id); owed.delete(id); if (labCharges?.length && d.lab?.refund) await d.lab.refund({ labCharges }).catch(e => log.warn?.({ err: e.message }, 'assembly compose: the charge could not be given back')); };
  app.addHook?.('onClose', async () => { await Promise.all([...owed.keys()].map(giveBack)); });
  const COMPOSE_MS = Number(env.ENGINEERING_COMPOSE_MS) || 9 * 60e3; // no new round starts after this
  app.post('/v1/lab/concepts/:id/assembly/compose', { preHandler: pre, bodyLimit: 2_000_000 }, async (req, reply) => {
    const c = await concept(req.params.id); if (!c) return bad(reply, 'Not found', 404);
    const going = [...composing.values()].find(j => j.conceptId === c.id && j.status === 'running'); if (going) return reply.code(202).send({ id: going.id, already: true });
    let cents = 0, looks = 0; const ask = composeAsk(u => { cents += usageCents(u); looks++; });
    if (!ask) return bad(reply, 'Designing from the concept needs Claude connected', 503);
    // a room on a plan is limited by its credits; our own work and the rooms with no credits share a number a day
    const byCredits = Boolean(req.lab?.access?.credits), today = new Date().toISOString().slice(0, 10); if (composed.day !== today) Object.assign(composed, { day: today, n: 0 });
    if (!byCredits && composed.n >= (Number(env.ENGINEERING_COMPOSE_DAILY) || 30)) return bad(reply, 'Today\'s designs from concepts are used: start from the library instead, or try tomorrow', 429);
    const change = String(req.body?.change || '').trim().slice(0, 1200);
    if (starting.has(c.id)) return bad(reply, 'This is being started already', 409); starting.add(c.id); try { // one press, one charge
    if (d.lab?.charge) try { await d.lab.charge(req, { kind: change ? 'adjust' : 'engineer', conceptId: c.id }); } catch (e) { return bad(reply, e.message, e.status || 500, e.meter ? { code: e.code, meter: e.meter } : {}); }
    if (!byCredits) composed.n++;
    const photo = (await pool.query('select image from lab_concepts where id=$1', [c.id])).rows[0]?.image || null, b = req.body || {}, who = actorOf(req);
    const id = createHash('sha1').update(`${c.id}${Date.now()}${Math.random()}`).digest('hex').slice(0, 16), job = { id, conceptId: c.id, status: 'running', step: 'reading', n: 1, names: [], parts: null, v: 0, bad: null, match: null, picture: Boolean(photo), started: Date.now() };
    owed.set(id, [...(req.labCharges || [])]);
    for (const [k, j] of composing) if (j.status !== 'running' && Date.now() - j.started > 1800e3) composing.delete(k);
    composing.set(id, job);
    // a change asked for in words starts from the assembly there is
    const from = change ? (b.spec && Array.isArray(b.spec.parts) && b.spec.parts.length ? cleanAssembly({ ...b.spec, name: c.name }) : (await load(c.id)).spec) : null; if (change) Object.assign(job, { change: true, step: 'refining' });
    composeAssembly({ from, change, ...(change ? { rounds: 3 } : {}), concept: { name: c.name, category: c.category, description: c.spec?.scratch || /^From an uploaded sketch/.test(c.spec?.description || '') ? '' : c.spec?.description, twist: c.twist, notes: String(b.notes || '').slice(0, 600), size: [b.w, b.d, b.h].some(Number) ? `about ${[b.w, b.d, b.h].map(v => Number(v) || '?').join(' × ')} mm` : '' }, photo, ask, until: Date.now() + COMPOSE_MS,
      onStep: st => { Object.assign(job, { step: st.step, n: st.n }); if (st.names) job.names = st.names.slice(-60); if (st.bad != null) job.bad = st.bad; if (st.match != null) job.match = st.match; if (st.parts) { job.parts = st.parts; job.v++; } } })
      .then(async out => {
        if (out.status === 'not-a-product') { await giveBack(id); return Object.assign(job, { status: 'failed', error: out.why || 'The picture does not show a product made of parts' }); }
        const s = out.spec; if (c.category === 'toys' && !s.age) s.age = '3+';
        const spec = await save(c, s, who); owed.delete(id); Object.assign(job, { status: 'done', spec, parts: null, match: out.match, compose: { status: out.status, rounds: out.rounds, why: out.why, read: out.read, match: out.match } });
        log.info?.({ concept: c.id, parts: spec.parts.length, rounds: out.rounds.length, match: out.match, open: out.eng.checks.filter(x => x.level === 'bad').length, ms: Date.now() - job.started, looks, cents: Math.round(cents), change: Boolean(change) }, 'assembly composed');
      })
      .catch(async e => { await giveBack(id); log.warn?.({ err: e.message, ms: Date.now() - job.started, looks, cents: Math.round(cents) }, `assembly compose failed: ${String(e.message).slice(0, 200)}`); Object.assign(job, { status: 'failed', error: 'It could not be finished this time. Try again; nothing you had was changed.' }); });
    return reply.code(202).send({ id });
    } finally { starting.delete(c.id); }
  });
  app.get('/v1/lab/concepts/:id/assembly/compose/:job', { preHandler: pre }, async (req, reply) => {
    const j = composing.get(String(req.params.job)); if (!j || j.conceptId !== req.params.id) return bad(reply, 'That run was interrupted: start it again', 404);
    const { spec, parts, conceptId: _, ...rest } = j; return { ...rest, ms: Date.now() - j.started, ...(parts && Number(req.query?.v) !== j.v ? { parts } : {}), ...(spec ? { spec, eng: read(engineer(spec)) } : {}) };
  });
  // ---- the engineered product as a photograph: the 3D view, exactly as designed, given real materials and light. ChatGPT's image model keeps a
  // design most faithfully (tried on ours, side by side), Google's Nano Banana 3 next; whichever is connected and answers. It costs what an
  // on-model view does. Nothing changes until the page puts it on the concept (the Studio's apply, which keeps the picture there was).
  const photos = new Map(), imageCfg = d.imageCfg || (() => imageConfig(env)), draw = d.photoDraw || pictureBy;
  app.post('/v1/lab/concepts/:id/assembly/photo', { preHandler: pre, bodyLimit: 24_000_000 }, async (req, reply) => {
    const c = await concept(req.params.id); if (!c) return bad(reply, 'Not found', 404);
    const m = /^data:image\/(?:png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/i.exec(String(req.body?.image || '')); if (!m) return bad(reply, 'Send the 3D view as a picture');
    let pic; try { pic = await sharp(Buffer.from(m[1], 'base64')).flatten({ background: '#ffffff' }).resize({ width: 1536, height: 1536, fit: 'inside', withoutEnlargement: true }).png().toBuffer(); } catch { return bad(reply, 'The picture could not be read'); }
    const cfg = imageCfg(); if (!cfg.configured) return bad(reply, 'No image model is connected', 503);
    if ([...photos.values()].some(j => j.conceptId === c.id && j.status === 'running')) return bad(reply, 'A photograph of this is already being made', 409);
    if (d.lab?.charge) try { await d.lab.charge(req, { kind: 'view', units: 1, conceptId: c.id }); } catch (e) { return bad(reply, e.message, e.status || 500, e.meter ? { code: e.code, meter: e.meter } : {}); }
    const charges = [...(req.labCharges || [])], spec = (await load(c.id))?.spec, made = (spec?.parts || []).filter(p => !p.elec && p.shape !== 'pcb' && !/screw/i.test(p.name)).slice(0, 14).map(p => `${p.name.toLowerCase()} (${p.resin === 'bought in' ? 'bought in' : p.resin}${p.finish && p.finish !== 'none' ? `, ${p.finish}` : ''}, ${p.colour})`).join('; ');
    const prompt = `The attached picture is our 3D design of a product${c.name ? `, "${String(c.name).slice(0, 60)}"` : ''}. Turn it into a photorealistic studio photograph of the real, finished product. Keep the design exactly: the same shape, proportions, parts, buttons, colours, seams, markings and angle. Add nothing and leave nothing out; only give it real materials, light and fine texture. ${made ? `What it is made of: ${made}. ` : ''}Premium product photography, soft key light, plain light-grey seamless background, a soft shadow under it, the whole product in frame. No added text, no logos that are not in the picture, no hands.`.slice(0, 3000);
    const id = createHash('sha1').update(`${c.id}photo${Date.now()}${Math.random()}`).digest('hex').slice(0, 16), job = { id, conceptId: c.id, status: 'running', started: Date.now() };
    while (photos.size > 40) photos.delete(photos.keys().next().value); photos.set(id, job);
    const engines = cfg.provider === 'fixture' ? [async () => sharp(pic).modulate({ brightness: 1.04 }).jpeg({ quality: 88 }).toBuffer()] : [...(cfg.provider === 'openai' || cfg.openai ? [() => draw({ by: 'openai', model: cfg.model, prompt, images: [pic] }, cfg)] : []), ...(cfg.google?.configured ? [() => draw({ by: 'google', model: NANO_BANANA_3, prompt, images: [pic] }, cfg)] : [])];
    (async () => { let err = null; for (const go of engines) try { return await go(); } catch (e) { err = e; log.warn?.({ err: e.message }, 'engineering photograph: one image model could not draw it'); } throw err || new Error('No image model is connected'); })()
      .then(async out => Object.assign(job, { status: 'done', image: `data:image/jpeg;base64,${(await sharp(out).flatten({ background: '#ffffff' }).jpeg({ quality: 90 }).toBuffer()).toString('base64')}` }))
      .catch(async () => { if (d.lab?.refund) await d.lab.refund({ labCharges: charges }).catch(() => {}); Object.assign(job, { status: 'failed', error: 'The photograph could not be made this time: try again' }); });
    return reply.code(202).send({ id });
  });
  app.get('/v1/lab/concepts/:id/assembly/photo/:job', { preHandler: pre }, async (req, reply) => {
    const j = photos.get(String(req.params.job)); if (!j || j.conceptId !== req.params.id) return bad(reply, 'That picture is no longer kept: make it again', 404);
    const { conceptId: _, ...rest } = j; return { ...rest, ms: Date.now() - j.started };
  });
  // the library's pictures (scripts/assembly-pictures.mjs), for the cards a product is picked from here, in the recipe and in the sketch pack
  app.get('/lab/assembly-pictures/:file', async (req, reply) => {
    const m = /^([a-z]{2,24})\.webp$/.exec(String(req.params.file)); if (!m || !ARCHES[m[1]]) return bad(reply, 'Not found', 404);
    try { return reply.header('cache-control', 'public, max-age=86400').type('image/webp').send(readFileSync(new URL(`./assembly-pictures/${m[1]}.webp`, import.meta.url))); } catch { return bad(reply, 'Not found', 404); }
  });
  // the picture read once per picture (it does not change), then kept; ASSEMBLY_READ_FIXTURE stands in for the model in tests
  const reads = new Map();
  app.post('/v1/lab/concepts/:id/assembly/read', { preHandler: pre }, async (req, reply) => {
    const c = await concept(req.params.id); if (!c) return bad(reply, 'Not found', 404);
    const img = (await pool.query('select image from lab_concepts where id=$1', [c.id])).rows[0]?.image;
    const key = img ? createHash('sha1').update(img).digest('hex') : null; let v = key ? reads.get(key) : null;
    if (!v && img) {
      if (env.AI_FIXTURE || !env.ANTHROPIC_API_KEY) { try { const f = String(env.ASSEMBLY_READ_FIXTURE || '').trim(); v = f ? JSON.parse(f.startsWith('{') ? f : readFileSync(f, 'utf8')) : null; } catch { v = null; } }
      else if (askImpl) { try { const jpeg = await sharp(img).flatten({ background: '#ffffff' }).resize({ width: 1000, height: 1000, fit: 'inside' }).jpeg({ quality: 82 }).toBuffer(); v = await askImpl('You are an industrial design engineer reading a product design picture so its parts can be engineered. Say which kind of product it is, estimate its overall size in millimetres from its proportions and what it is, and read its features: a radio (Bluetooth or Wi-Fi), a display, how many buttons, a likely battery capacity (0 when it plugs in), and its main body colour.', [{ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: jpeg.toString('base64') } }, { type: 'text', text: `The design is called "${String(c.name).slice(0, 80)}", category ${c.category}. Kinds: ${Object.entries(ARCHES).filter(([k]) => k !== 'custom').map(([k, a]) => `"${k}" ${a.label}`).join('; ')}.` }], READ_SCHEMA); } catch (e) { log.warn?.({ err: e.message }, 'assembly picture read failed'); } }
      if (v) { if (reads.size > 300) reads.clear(); reads.set(key, v); }
    }
    if (v && v.product === false) return bad(reply, 'The picture does not show a product to engineer');
    const words = { arch: guessArch(c), ...dimsOf(c), radio: radioOf(c) };
    if (!v) return { source: 'words', read: words, why: img ? 'The picture can only be read with Claude connected; this is read from the concept\'s words.' : 'This concept has no picture; this is read from its words.' };
    const clean = { arch: ARCHES[v.arch] ? v.arch : words.arch, w: Number(v.w) || undefined, d: Number(v.d) || undefined, h: Number(v.h) || undefined, radio: ['none', 'ble', 'wifi'].includes(v.radio) ? v.radio : words.radio, display: v.display || 'none', buttons: Number.isFinite(Number(v.buttons)) ? Number(v.buttons) : undefined, mah: Number(v.mah) || undefined, colour: /^#[0-9a-f]{6}$/i.test(v.colour || '') ? v.colour : undefined };
    return { source: 'vision', read: clean, why: String(v.why || '').slice(0, 300) };
  });
  // the parts' real shapes (src/lab-parts-mesh.js) for the STL and the drawing, kept for the last few assemblies asked for (a second
  // download of the same product does not build them again); ?simple=1 gives the engineering's plain boxes and shells instead
  const realCache = new Map(), keyOf = (s, ...x) => createHash('sha1').update(JSON.stringify([s.parts, s.name, ...x])).digest('hex');
  const cached = async (k, make) => { if (realCache.has(k)) { const v = realCache.get(k); realCache.delete(k); realCache.set(k, v); return v; } const v = await make(); realCache.set(k, v); while (realCache.size > 12) realCache.delete(realCache.keys().next().value); return v; };
  const realOf = (s, name, t) => cached(keyOf(s, 'mesh', t), () => realMeshes(s, { name, t }));
  const pictureOf = (s, t, name) => cached(keyOf(s, 'pic', t), async () => isoPicture(s, { t, real: await realOf(s, name, t) }));
  const simple = q => q?.simple === '1' || q?.simple === 'true';
  const tOf = q => Math.min(Math.max(Number(q?.t ?? 0) || 0, 0), 1), slug = c => String(c.name || 'assembly').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').slice(0, 60) || 'assembly';
  app.get('/v1/lab/concepts/:id/assembly.stl', { preHandler: pre }, async (req, reply) => {
    const L = await load(req.params.id); if (!L) return bad(reply, 'Not found', 404);
    const only = req.query?.part && L.spec.parts.some(p => p.id === req.query.part) ? req.query.part : null, one = only && L.spec.parts.find(p => p.id === only);
    // a part a factory makes downloads as its solid (one closed body with its openings and bosses, the same as its STEP); the assembly and
    // bought-in parts as the picture of the real thing
    return reply.header('content-disposition', `attachment; filename="${slug(L.c)}${only ? `-${only}` : ''}.stl"`).type('model/stl').send(Buffer.from(stlOf(L.spec, { t: tOf(req.query), only, real: simple(req.query) || (one && madeHere(one)) ? null : await realOf(L.spec, L.c.name, tOf(req.query)) })));
  });
  // STEP (AP214) for a toolmaker's CAD: every part an exact solid (planes and cylinders), named and coloured, in mm (src/lab-step.js)
  app.get('/v1/lab/concepts/:id/assembly.step', { preHandler: pre }, async (req, reply) => {
    const L = await load(req.params.id); if (!L) return bad(reply, 'Not found', 404);
    const only = req.query?.part && L.spec.parts.some(p => p.id === req.query.part) ? req.query.part : null;
    return reply.header('content-disposition', `attachment; filename="${slug(L.c)}${only ? `-${only}` : ''}.step"`).type('model/step').send(stepOf(L.spec, { t: tOf(req.query), only, title: L.c.name }));
  });
  app.get('/v1/lab/concepts/:id/assembly.svg', { preHandler: pre }, async (req, reply) => {
    const L = await load(req.params.id); if (!L) return bad(reply, 'Not found', 404);
    const t = req.query?.t == null ? 1 : tOf(req.query), svg = drawingSvg(L.spec, { t, title: L.c.name, picture: simple(req.query) ? null : await pictureOf(L.spec, t, L.c.name) });
    return sendDrawing(reply.header('cache-control', 'no-store'), svg, { name: req.query?.download ? `${slug(L.c)}-exploded` : '', as: req.query?.as });
  });
  app.get('/v1/lab/concepts/:id/block.svg', { preHandler: pre }, async (req, reply) => {
    const L = await load(req.params.id); if (!L) return bad(reply, 'Not found', 404); if (L.spec.kind !== 'electronics') return bad(reply, 'Only an electronic product has a block diagram');
    return sendDrawing(reply.header('cache-control', 'no-store'), blockSvg(L.spec), { name: req.query?.download ? `${slug(L.c)}-block-diagram` : '', as: req.query?.as });
  });
  app.get('/v1/lab/concepts/:id/bom.csv', { preHandler: pre }, async (req, reply) => {
    const L = await load(req.params.id); if (!L) return bad(reply, 'Not found', 404);
    return reply.header('content-disposition', `attachment; filename="${slug(L.c)}-bom.csv"`).type('text/csv; charset=utf-8').send(bomCsv(engineer(L.spec)));
  });
  // ---- the engineering review (src/lab-assembly-review.js): the assembly on the page (saved or not) looked at by product engineers against
  // the concept's picture (or words), round by round. It runs in the background and the page follows it; nothing is saved until the page
  // uses the result. Claude and, with OPENAI_API_KEY, an OpenAI model (ENGINEERING_CHECKER=claude|openai|both, both by default); a day's
  // reviews are capped (ENGINEERING_REVIEW_DAILY, 40). ENGINEERING_REVIEW_FIXTURE stands in for the judges in tests: an array of answers
  // (one judge) or {name: [answers]} for several.
  const reviews = new Map(), spent = { day: '', n: 0 };
  const reviewers = () => {
    if (env.AI_FIXTURE || (!env.ANTHROPIC_API_KEY && !env.OPENAI_API_KEY)) {
      let fx = null; try { const raw = String(env.ENGINEERING_REVIEW_FIXTURE || '').trim(); fx = !raw ? null : JSON.parse(/^[[{]/.test(raw) ? raw : readFileSync(raw, 'utf8')); } catch { fx = null; }
      if (!fx) return [];
      return Object.entries(Array.isArray(fx) ? { Claude: fx } : fx).filter(([, v]) => Array.isArray(v) && v.length).map(([name, list]) => { let i = 0; return { name, ask: async () => { const a = list[Math.min(i, list.length - 1)]; i++; await new Promise(res => setTimeout(res, Number(env.AI_FIXTURE_DELAY_MS) || 0)); return a; } }; });
    }
    const m = String(env.ENGINEERING_CHECKER || 'both').toLowerCase(), out = [];
    if (env.ANTHROPIC_API_KEY && (m !== 'openai' || !env.OPENAI_API_KEY)) out.push({ name: 'Claude', ask: (system, content, schema) => timed('anthropic', () => askImpl(system, content, schema, { maxTokens: 4000 })) });
    if (m !== 'claude' && env.OPENAI_API_KEY) out.push({ name: 'ChatGPT', ask: openaiAsk(env, (u, o) => trackedFetch('openai-check', u, o)) });
    return out;
  };
  app.post('/v1/lab/concepts/:id/assembly/review', { preHandler: pre }, async (req, reply) => {
    const L = await load(req.params.id); if (!L) return bad(reply, 'Not found', 404);
    if ([...reviews.values()].some(r => r.conceptId === L.c.id && r.status === 'running')) return bad(reply, 'A review of this product is already running', 409);
    let judges = reviewers(); const today = new Date().toISOString().slice(0, 10); if (spent.day !== today) Object.assign(spent, { day: today, n: 0 });
    const cap = Number(env.ENGINEERING_REVIEW_DAILY) || 40, capped = judges.length > 0 && spent.n >= cap; if (capped) judges = []; else if (judges.length) spent.n++;
    const spec = req.body?.spec && typeof req.body.spec === 'object' ? cleanAssembly({ ...req.body.spec, name: req.body.spec.name || L.c.name }) : L.spec;
    const photo = (await pool.query('select image from lab_concepts where id=$1', [L.c.id])).rows[0]?.image || null;
    const id = createHash('sha1').update(`${L.c.id}${Date.now()}${Math.random()}`).digest('hex').slice(0, 16), job = { id, conceptId: L.c.id, status: 'running', bar: REVIEW_BAR, rounds: [], started: Date.now(), capped, picture: Boolean(photo) };
    if (reviews.size > 200) for (const [k, r] of reviews) if (r.status !== 'running' && Date.now() - r.started > 3600e3) reviews.delete(k);
    reviews.set(id, job);
    reviewAssembly({ spec, photo, concept: { name: L.c.name, category: L.c.category, description: L.c.spec?.description, twist: L.c.twist }, judges, onRound: r => { if (r.n > 0) job.rounds = [...job.rounds, r]; else job.checks = r.checks; } })
      .then(res => Object.assign(job, res, { result: res.status, status: 'done', eng: engineer(res.spec), note: capped ? `Today's ${cap} engineering reviews are used: only the engine's checks ran. ${res.note}` : res.note }))
      .catch(e => { log.warn?.({ err: e.message }, 'engineering review failed'); Object.assign(job, { status: 'failed', error: 'The review could not finish: try again' }); });
    return reply.code(202).send({ id, reviewer: judges.length > 0, judges: judges.map(j => j.name), bar: REVIEW_BAR, picture: Boolean(photo) });
  });
  app.get('/v1/lab/concepts/:id/assembly/review/:rid', { preHandler: pre }, async (req, reply) => {
    const job = reviews.get(String(req.params.rid)); if (!job || job.conceptId !== req.params.id) return bad(reply, 'Not found', 404);
    const { eng, ...rest } = job; return { ...rest, ...(eng ? { eng: read(eng) } : {}) };
  });

  // ---- into the tech pack: the views, the parts and cables, the steps and tools, and an electronic product's components and certifications ----
  // (src/lab-handoff.js lays them in). A pack already published keeps that version: what changed goes out as the next one, as the flats do.
  const packPictures = async (L) => {
    const [shut, open] = await Promise.all([pictureOf(L.spec, 0, L.c.name), pictureOf(L.spec, 1, L.c.name)]);
    return [shut && { id: 'lab-eng-assembled', view: 'front', label: `${L.c.name}: assembled (Engineering)`, image: shut.href }, open && { id: 'lab-eng-exploded', view: 'other', label: `${L.c.name}: exploded, every part (Engineering)`, image: open.href }].filter(Boolean);
  };
  app.post('/v1/lab/concepts/:id/assembly/tech-pack', { preHandler: pre }, async (req, reply) => {
    const L = await load(req.params.id); if (!L) return bad(reply, 'Not found', 404);
    if (!L.c.product_id) return bad(reply, 'This concept has no tech pack yet. Approve it and send it to a tech pack first.', 409);
    if (!L.saved) return bad(reply, 'Save the engineering first', 409);
    if (!d.applyHandoff) return bad(reply, 'Engineering cannot be sent to tech packs on this service', 501);
    const P = packFromAssembly(engineer(L.spec)), sketches = await packPictures(L).catch(e => { log.warn?.({ err: e.message }, 'engineering: the views could not be drawn'); return []; });
    const sent = await d.applyHandoff(L.c.product_id, { files: [], lab: { engineering: { ...P, sketches } } }); if (!sent) return bad(reply, 'The tech pack could not be found', 404);
    const tp = (await pool.query('select version, published_at from tech_packs where product_id=$1 order by created_at desc limit 1', [L.c.product_id])).rows[0];
    const changes = tp?.published_at && d.packChanges ? await d.packChanges(L.c.product_id) : null, same = Boolean(tp?.published_at && changes && !changes.length);
    let version = null, publishError = null;
    if (tp?.published_at && !same) {
      const note = `Engineering updated in the Design Lab (${L.c.name})`;
      const res = await app.inject({ method: 'POST', url: `/v1/admin/products/${L.c.product_id}/tech-pack/publish`, headers: { authorization: req.headers.authorization || '' }, payload: { note, override: `${note}; v${tp.version} stays as it was` } });
      const body = (() => { try { return JSON.parse(res.body); } catch { return {}; } })();
      if (res.statusCode < 300) version = body.techPack?.version || null; else publishError = body.error || `The next version could not be published (${res.statusCode})`;
    }
    return { ok: true, productId: L.c.product_id, bom: P.bom.length, construction: P.construction.length, components: P.electronics?.components.length || 0, certifications: P.electronics?.certifications.length || 0, sketches: sketches.length, version, previousVersion: tp?.published_at ? tp.version : null, unchanged: same, changes: (changes || []).slice(0, 12).map(x => `${x.section}: ${x.label}`), publishError };
  });

  // ---- the factory's production package (src/server.js factoryPackage): the engineering as files, with no costs in them ----
  async function productionFiles(id) {
    const L = await load(id), out = [], notes = []; if (!L) return { files: out, notes };
    if (!L.saved) { if (ENGINEERED.includes(L.c.category)) notes.push('The engineering has not been saved yet, so its files are not in this package'); return { files: out, notes }; }
    const E = engineer(L.spec), s = E.spec, name = L.c.name, safe = v => String(v).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
    try {
      // the assembly in place (the exploded one is the same triangles moved apart, so it stays on the page's Files menu; the drawing shows it)
      const shut = await realOf(s, name, 0); out.push({ name: 'engineering/assembly.stl', data: Buffer.from(stlOf(s, { t: 0, real: shut })) });
      // one file per part a factory makes (moulded, machined, stamped, cut), for the toolmaker; bought-in parts come from their makers
      // (its STL is the part's solid, as its STEP is: one closed body, wound outward, with its openings and bosses; the drawn shapes, which are
      // several bodies with detail for the eye, stay in the assembly's STL and the drawing)
      s.parts.filter(madeHere).forEach(p => { const base = `engineering/parts/${String(s.parts.indexOf(p) + 1).padStart(2, '0')}-${safe(p.name)}`; out.push({ name: `${base}.stl`, data: Buffer.from(stlOf(s, { t: 0, only: p.id })) }, { name: `${base}.step`, data: Buffer.from(stepOf(s, { only: p.id, title: `${name}: ${p.name}` })) }); });
      const pic = await pictureOf(s, 1, name); out.push({ name: 'engineering/exploded-drawing.svg', data: Buffer.from(drawingSvg(s, { t: 1, title: name, picture: pic, costs: false })) });
    } catch (e) { notes.push(`The 3D files could not be made (${String(e.message).slice(0, 120)})`); }
    out.push({ name: 'engineering/assembly.step', data: Buffer.from(stepOf(s, { title: name })) });
    out.push({ name: 'engineering/parts-list.csv', data: Buffer.from(bomCsv(E, { costs: false })) });
    const H = E.harness; if (H.length) { const q = v => /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v); out.push({ name: 'engineering/cables.csv', data: Buffer.from(['Ref,Cable,From,To,Type,Length (mm)', ...H.map(c => [c.n, c.label, s.parts.find(p => p.id === c.from)?.name, s.parts.find(p => p.id === c.to)?.name, c.type, c.mm].map(q).join(','))].join('\n')) }); }
    if (s.kind === 'electronics') out.push({ name: 'engineering/block-diagram.svg', data: Buffer.from(blockSvg(s)) });
    return { files: out, notes };
  }
  // ---- the engineering measured (src/lab-benchmark.js): known products designed from their words, reviewed, and scored against what is
  // known about them, before and after the review. One run at a time, in the background; ENGINEERING_BENCHMARK_DAILY (3) runs a day, as a
  // run is a dozen designs and their reviews. With the fixtures (tests) the same answers stand in for every product.
  let benchRunning = null; const benched = { day: '', n: 0 };
  app.post('/v1/lab/engineering/benchmark', { preHandler: pre }, async (req, reply) => {
    if (benchRunning) return bad(reply, 'A benchmark is already running', 409);
    const ask = composeAsk(); if (!ask) return bad(reply, 'The benchmark needs Claude connected', 503);
    const today = new Date().toISOString().slice(0, 10); if (benched.day !== today) Object.assign(benched, { day: today, n: 0 });
    if (benched.n >= (Number(env.ENGINEERING_BENCHMARK_DAILY) || 3)) return bad(reply, 'Today\'s benchmark runs are used: try tomorrow', 429);
    const ids = REFERENCE.map(r => r.id), only = Array.isArray(req.body?.only) ? req.body.only.filter(x => ids.includes(x)) : null;
    if (only && !only.length) return bad(reply, 'None of those products is in the benchmark');
    benched.n++; const judges = reviewers();
    const run = (await pool.query('insert into lab_benchmark_runs(started_by, judges) values($1,$2) returning id, started_at', [actorOf(req), judges.map(j => j.name)])).rows[0];
    const items = []; benchRunning = run.id;
    runBenchmark({ ask, judges, only, onItem: it => { items.push(it); pool.query('update lab_benchmark_runs set items=$2 where id=$1', [run.id, JSON.stringify(items)]).catch(() => {}); } })
      .then(res => pool.query(`update lab_benchmark_runs set status='done', items=$2, summary=$3, finished_at=now() where id=$1`, [run.id, JSON.stringify(res.items), res.summary]))
      .catch(e => { log.warn?.({ err: e.message }, 'engineering benchmark failed'); return pool.query(`update lab_benchmark_runs set status='failed', error=$2, finished_at=now() where id=$1`, [run.id, String(e.message).slice(0, 300)]); })
      .finally(() => { benchRunning = null; });
    return reply.code(202).send({ id: run.id, products: (only || ids).length, judges: judges.map(j => j.name) });
  });
  app.get('/v1/lab/engineering/benchmark', { preHandler: pre }, async () => {
    const live = benchRunning; // noted before the read too: a run that finishes while it is being read is not a lost one
    const runs = (await pool.query('select id, status, judges, items, summary, error, started_at, finished_at from lab_benchmark_runs order by started_at desc limit 10')).rows;
    for (const r of runs) if (r.status === 'running' && r.id !== live && r.id !== benchRunning) Object.assign(r, { status: 'failed', error: 'The service restarted during the run' }); // the run lived in a process that is gone
    return { reference: REFERENCE.map(r => ({ id: r.id, name: r.name, category: r.category, description: r.description, size: r.size, must: r.must.map(m => m.label), count: r.count, unit: r.unit, tool: r.tool })), running: benchRunning, runs };
  });
  // ---- costs against factory quotes (src/lab-cost-calibration.js): each quote on a pack whose product was engineered here is kept beside
  // the engine's estimate for that assembly as it stood; the factors from them are kept in memory and read again after each new sample
  let calib = null, calibAt = 0;
  async function calibration(force = false) {
    if (!force && calib && Date.now() - calibAt < 600e3) return calib;
    const rows = (await pool.query('select sample from lab_cost_samples')).rows.map(r => r.sample);
    calib = { electronics: factorsOf(rows, 'electronics'), goods: factorsOf(rows, 'goods') }; calibAt = Date.now(); return calib;
  }
  // a quote (a factory_quotes row) learnt from: its pack's product, the concept engineered for it, the estimate now
  async function learnFromQuote(q) {
    const c = (await pool.query(`select c.id from tech_packs tp join lab_concepts c on c.product_id=tp.product_id join lab_assemblies a on a.concept_id=c.id where tp.id=$1 order by c.updated_at desc limit 1`, [q.tech_pack_id])).rows[0];
    if (!c) return null; const L = await load(c.id); if (!L?.saved) return null;
    const smp = sampleOf(engineer(L.spec), q); if (!smp) return null;
    await pool.query(`insert into lab_cost_samples(quote_id, concept_id, kind, sample) values($1,$2,$3,$4) on conflict(quote_id) do update set concept_id=excluded.concept_id, kind=excluded.kind, sample=excluded.sample, updated_at=now()`, [q.id, c.id, smp.kind, smp]);
    await calibration(true); return smp;
  }
  app.get('/v1/lab/engineering/calibration', { preHandler: pre }, async () => {
    const rows = (await pool.query(`select s.sample, s.updated_at, c.name, q.company from lab_cost_samples s left join lab_concepts c on c.id=s.concept_id left join factory_quotes q on q.id=s.quote_id order by s.updated_at desc limit 200`)).rows;
    return { factors: await calibration(true), samples: rows.map(r => ({ ...r.sample, product: r.name, factory: r.company, at: r.updated_at })) };
  });
  // the quotes already on file, learnt from once (a quote saved later is learnt from as it is saved)
  app.post('/v1/lab/engineering/calibration/learn', { preHandler: pre }, async () => {
    const qs = (await pool.query('select * from factory_quotes order by updated_at desc limit 2000')).rows; let n = 0;
    for (const q of qs) if (await learnFromQuote(q).catch(() => null)) n++;
    return { learnt: n, quotes: qs.length, factors: await calibration(true) };
  });
  // what the tech pack takes from the engineering (src/lab-handoff.js lab.engineering), for the pack keeping up with the design by itself
  // (src/lab-pack-sync.js): null until the engineering has been saved
  const handoff = async id => { const L = await load(id); if (!L?.saved) return null; const P = packFromAssembly(engineer(L.spec)); return { ...P, sketches: await packPictures(L).catch(() => []) }; };
  return { load, productionFiles, learnFromQuote, handoff };
}
