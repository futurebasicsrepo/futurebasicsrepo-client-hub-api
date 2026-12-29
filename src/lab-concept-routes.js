// Design Lab concepts API (the Lab module). A planned piece gets several concepts, each drawn and checked against what inspired it; the team comments, approves or
// rejects; an approved concept becomes a product in the Future Basics room and its tech pack is drafted from the concept.
//   POST /v1/lab/plans/:id/lines/:lineId/concepts {count?, note?}   make concepts for one planned piece (assistant, then a picture each, then the check)
//   POST /v1/lab/concepts/from-sketch {template, name?, colour?: {name, hex}}  a concept from a sketch-pack sketch, no plan, no AI → { concept, studio }
//   GET  /v1/lab/concepts?plan=&line=&status=                         the board        GET /v1/lab/concepts/:id (with the references and the comments)
//   GET  /v1/lab/concepts/:id/image                                    the picture (needs the sign-in header, so the page fetches it)
//   PUT  /v1/lab/concepts/:id                                          edit the words, price, cost or quantity (an approved concept goes back to draft, and is checked again)
//   POST /v1/lab/concepts/:id/check | comments | approve | reject | reopen | revise | tech-pack      DELETE /v1/lab/concepts/:id
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { imageConfig } from './check.js';
import { ask as realAsk, providerReady } from './intel-llm.js';
import { categoryLabel, planLineOf, putOnLine } from './lab.js';
import { createLabData } from './lab-data.js';
import { generateConcepts, artworkFiles, renderConcept, finishConcept, aiOpinion, closeness, cleanConceptEdit, productBrief, ensureBranding, LOGO_MARKS, LOGO_TECHNIQUES, GRAPHIC_PLACE, GRAPHIC_TECHNIQUES, PRODUCT_TYPES } from './lab-concepts.js';
import { cleanPin } from './lab-share-routes.js';
import { FLAT_TEMPLATES } from './lab-flat-templates.js';
import { STYLES as FLAT_STYLES } from './lab-flats.js';
import { RECIPE_BASES, RECIPE_ADDONS, RECIPE_GROUPS, COLOUR_SYSTEMS, addonsFor, baseOf, cookRecipe, systemOf, RECIPE_SHELVES, shelfBases } from './lab-recipe.js';
import { cleanColourways } from './lab-materials.js';
import { createLabLimits, counted } from './lab-limits.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const clip = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const dataUrl = b => (b ? `data:image/jpeg;base64,${Buffer.from(b).toString('base64')}` : '');

export function registerLabConceptRoutes(app, d) {
  const { flatThumb = null, pool, authenticate, adminOnly, getSetting, env = process.env, fetchImpl = fetch, askImpl = realAsk, createProduct, claimClientPack, attachArtwork, flatsCheck, imageCfg = () => imageConfig(env), placeImpl, art: artSvc = null, sendFlats = null, learn = async () => {}, lab = null, log = console } = d;
  const own = req => lab?.scope?.(req) || null, charge = async (req, o) => (lab ? lab.charge(req, o) : null); // a client's room: its own concepts, its AI meter
  const limits = createLabLimits({ env, lab });
  // the learned taste (src/lab-taste.js), when the team has not switched it off
  const loadTaste = async () => { const t = await getSetting('labTaste').catch(() => null); return t && t.use !== false ? t : null; };
  const relearn = () => Promise.resolve().then(learn).catch(e => log.warn?.({ err: e.message }, 'design lab taste could not be read again'));
  // the artwork of a concept's graphics, as PNGs by id (empty when there is no artwork service)
  const artsFor = async spec => (artSvc ? artSvc.load((spec?.graphics || []).map(g => g.art).filter(Boolean)) : new Map());
  const pre = [authenticate, adminOnly], bad = (reply, error, code = 422, extra = {}) => reply.code(code).send({ error, ...extra });
  const needId = (req, reply) => UUID.test(req.params.id) || (bad(reply, 'Not found', 404), false);
  const actorOf = req => (UUID.test(String(req.auth?.sub || '')) ? req.auth.sub : null);
  const { loadCode, trendsFor } = createLabData(pool, getSetting);
  const nameOf = async req => { const id = actorOf(req); if (!id) return 'Staff'; const u = (await pool.query(`select coalesce(nullif(name,''), split_part(email,'@',1)) n from users where id=$1`, [id])).rows[0]; return u?.n || 'Staff'; };
  const brandNames = async () => (await pool.query('select name from lab_brands')).rows.map(r => r.name);
  const refRows = async ids => (ids?.length ? (await pool.query(`select i.id, i.title, i.url, i.image_url, i.price_cents, i.attrs, i.summary, b.name brand from lab_items i left join lab_brands b on b.id=i.brand_id where i.id = any($1::uuid[])`, [ids])).rows : []);
  const refShape = r => ({ id: r.id, title: r.title, url: r.url, imageUrl: r.image_url, price: r.price_cents == null ? null : r.price_cents / 100, brand: r.brand || '', attrs: r.attrs || {}, summary: r.summary || '' });
  const productUrl = id => (id ? `/tech-packs/${id}` : '');

  // the card's picture: the saved flat when it was saved after the picture (or there is no picture), else the picture
  const flatNewer = r => Boolean(r.flat_thumb?.length && (!r.thumb || (r.flat_at && (!r.image_at || new Date(r.flat_at) > new Date(r.image_at)))));
  const cardThumb = r => (flatNewer(r) ? r.flat_thumb : r.thumb);
  const shape = (r, { refs = null } = {}) => ({
    id: r.id, planId: r.plan_id, planName: r.plan_name || '', lineId: r.line_id, parentId: r.parent_id, name: r.name, category: r.category, categoryLabel: categoryLabel(r.category), role: r.role, spec: ensureBranding(r.spec || {}, r.category), twist: r.twist,
    price: r.price_cents == null ? null : r.price_cents / 100, cost: r.cost_cents == null ? null : r.cost_cents / 100, qty: r.qty, status: r.status, closeness: r.closeness || null, hasImage: Boolean(r.has_image ?? r.image), thumb: dataUrl(cardThumb(r)), thumbFrom: flatNewer(r) ? (r.flat_at ? 'flat' : 'sketch') : r.thumb ? 'picture' : null, imageNote: r.image_note,
    clientId: r.plan_client_id || null, clientName: r.client_name || '', clientVerdict: r.client_verdict || '', clientNote: r.client_note || '', clientAt: r.client_at || null,
    overrideReason: r.override_reason, rejectedReason: r.rejected_reason, approvedBy: r.approver || '', approvedAt: r.approved_at, productId: r.product_id, productUrl: productUrl(r.product_id), createdAt: r.created_at, updatedAt: r.updated_at,
    ...(refs ? { refs: refs.map(refShape) } : { refIds: r.refs || [] })
  });
  const SELECT = `select c.id, c.plan_id, c.line_id, c.parent_id, c.name, c.category, c.role, c.spec, c.twist, c.price_cents, c.cost_cents, c.qty, c.refs, c.thumb, c.image_at, c.flat_thumb, f.updated_at flat_at, c.image_note, c.status, c.closeness, c.override_reason, c.rejected_reason, c.approved_at, c.product_id, c.created_at, c.updated_at,
    (c.image is not null) has_image, p.name plan_name, c.client_verdict, c.client_note, c.client_at, coalesce(p.client_id, c.client_id) plan_client_id, (select name from clients where id=coalesce(p.client_id, c.client_id)) client_name, coalesce(nullif(u.name,''), split_part(u.email,'@',1)) approver from lab_concepts c left join lab_plans p on p.id=c.plan_id left join users u on u.id=c.approved_by left join lab_flats f on f.concept_id=c.id`;
  async function one(id) { const r = (await pool.query(`${SELECT} where c.id=$1`, [id])).rows[0]; return r ? shape(r, { refs: await refRows(r.refs) }) : null; }
  const note = async (conceptId, req, body) => pool.query(`insert into lab_concept_comments(concept_id,user_id,name,body) values($1,$2,$3,$4)`, [conceptId, actorOf(req), await nameOf(req), clip(body, 1000)]);

  // Check one concept: the words against the pieces it was drawn from, then the assistant's second opinion when it can be had.
  async function runCheck(c, { withAi = true } = {}) {
    const refs = (await refRows(c.refs)).map(r => ({ id: r.id, title: r.title, brand: r.brand, attrs: r.attrs || {}, summary: r.summary })), names = await brandNames();
    const concept = { name: c.name, spec: c.spec, twist: c.twist };
    let ai = null, cents = 0;
    if (withAi) { try { const o = await aiOpinion({ concept, refs, code: await loadCode(), askImpl, env, fetchImpl }); ai = o.ai; cents = o.costCents; } catch (e) { log.warn?.({ err: e.message }, 'design lab second opinion failed'); } }
    return { closeness: closeness(concept, refs, { brandNames: names, ai }), cents };
  }

  // Make concepts for a planned piece (or one revised from an earlier concept), draw each, check each, and keep them.
  async function make({ plan, line, count, note: steer, parent = null, refIds, req }) {
    const code = await loadCode(), names = await brandNames(), trends = await trendsFor(180), cat = trends.categories.find(c => c.id === line.category);
    let ids = refIds?.length ? refIds : cat?.movers?.map(m => m.id) || [];
    const refs = await refRows(ids.slice(0, 6));
    const pr = plan?.id ? (await pool.query('select program, brand, client_id from lab_plans where id=$1', [plan.id])).rows[0] : null, program = pr?.program || null;
    // a client's line is written for their brand, and carries their logo (placed by hand), not ours
    const brand = pr?.client_id && pr.brand?.name ? pr.brand : null;
    await charge(req, { kind: 'concept', units: count }); // a client's room pays for the pictures past the included ones (402 past the cap, before anything is spent)
    const gen = await generateConcepts({ line, plan, refs: refs.map(r => ({ title: r.title, attrs: r.attrs })), trend: cat, program, code: brand ? { ...code, statement: brand.statement || code.statement, exemplars: [] } : code, count, note: steer, parent, brand, taste: await loadTaste(), askImpl, env, fetchImpl });
    if (brand) for (const c of gen.concepts) c.spec = { ...c.spec, branding: { ...(c.spec.branding || {}), logo: { ...(c.spec.branding?.logo || {}), mark: 'none' } } };
    if (!gen.concepts.length) throw Object.assign(new Error('The assistant did not come back with usable concepts. Try again, or change the note.'), { status: 502 });
    const cfg = imageCfg(), refLite = refs.map(r => ({ id: r.id, title: r.title, brand: r.brand, attrs: r.attrs || {}, summary: r.summary }));
    const t0 = Date.now(); // each is kept as it is drawn, but dated in the order the assistant wrote them, so the board lists them the same way every time
    const made = await Promise.all(gen.concepts.map(async (c, i) => {
      const concept = { ...c, category: line.category };
      let img = null, imageNote = '';
      if (!cfg.configured) imageNote = 'No image model is connected, so this concept has no picture yet.';
      else {
        // a graphic with no artwork yet (a new one, or a program motif still being drawn) is drawn now, so the picture can carry it
        // (in a room on a plan the concept's price is one picture: the graphic is described to it and drawn on the piece, and its artwork is made when asked for)
        if (artSvc && !limits.onPlan(req)) for (const g of c.spec.graphics || []) { if (g.art || g.svg) continue; try { g.art = await artSvc.drawAndStore(g, { program, planId: plan?.id || null, technique: g.technique }); } catch (e) { log.warn?.({ err: e.message }, 'design lab concept artwork failed'); } }
        try { img = await renderConcept(concept, { cfg, brandNames: names, arts: await artsFor(c.spec) }); } catch (e) { imageNote = `The picture could not be drawn: ${clip(e.message, 160)}`; }
      }
      let ai = null, cents = gen.costCents / gen.concepts.length;
      try { const o = await aiOpinion({ concept, refs: refLite, code, askImpl, env, fetchImpl }); ai = o.ai; cents += o.costCents; } catch (e) { log.warn?.({ err: e.message }, 'design lab second opinion failed'); }
      // kept the moment it is drawn and checked, not when all of them are: a restart part way through loses only the ones still being drawn
      return keep({ c, img, imageNote, close: closeness(concept, refLite, { brandNames: names, ai }), cents, at: new Date(t0 + i) });
    }));
    if (line.id) await pool.query(`update lab_plan_lines set status='in_concept' where id=$1 and status='planned'`, [line.id]);
    return made;
    async function keep(m) {
      const r = (await pool.query(`insert into lab_concepts(plan_id,line_id,parent_id,name,category,role,spec,twist,price_cents,cost_cents,qty,refs,image,thumb,image_note,closeness,created_by,cost_ai,raw,created_at)
        values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20) returning id`,
      [plan?.id || null, line.id || null, parent?.id || null, m.c.name, line.category, line.role, m.c.spec, m.c.twist, line.priceCents ?? null, line.costCents ?? null, line.qty ?? 0, refs.map(r => r.id), m.img?.image || null, m.img?.thumb || null, m.imageNote, m.close, actorOf(req), m.cents, m.img?.raw || null, m.at])).rows[0];
      return one(r.id);
    }
  }
  const madeToday = async () => (await pool.query(`select count(*)::int n from lab_concepts c where c.created_at > now() - interval '24 hours' and ${counted('c.client_id', env)}`)).rows[0].n;

  // Making concepts takes minutes (designing, drawing each picture and its artwork, checking each), longer than a phone keeps a request open (a locked
  // screen, a switched app). So a request waits a short while; if the work is not done, it answers 202 with a job to ask after, and the work carries on.
  const jobs = new Map(), JOB_WAIT = Number(env.LAB_JOB_WAIT_MS ?? 20000);
  // Each job is written to lab_jobs as well: the server's memory goes with a restart (a deploy, a crash), and a page still asking after the work
  // must then hear that it was cut short, not that it is gone. When the service starts, what was running is marked so.
  const RESTARTED = 'The service restarted while this was being made, so it was not finished. Any concepts already drawn are on the board; make the rest again.';
  pool.query(`update lab_jobs set status='failed', error=$1, updated_at=now() where status='running'`, [RESTARTED]).catch(() => {});
  pool.query(`delete from lab_jobs where created_at < now() - interval '7 days'`).catch(() => {});
  const saveJob = (id, j) => pool.query(`insert into lab_jobs(id, owner, actor, status, result, error) values($1,$2,$3,$4,$5,$6)
    on conflict(id) do update set status=excluded.status, result=excluded.result, error=excluded.error, updated_at=now()`, [id, j.owner, j.actor, j.status, j.result ? JSON.stringify(j.result) : null, j.error || null]).catch(e => log.warn?.({ err: e.message }, 'design lab job not kept'));
  async function asJob(req, reply, work) {
    for (const [k, j] of jobs) if (Date.now() - j.at > 3600e3) jobs.delete(k);
    const id = randomUUID(), job = { status: 'running', owner: own(req), actor: actorOf(req), at: Date.now() }; jobs.set(id, job); saveJob(id, job);
    const p = work().then(r => { job.status = 'done'; job.result = r; saveJob(id, job); }, e => { job.status = 'failed'; job.error = e.message; job.code = e.status || 502; saveJob(id, job); });
    const wait = req.query?.wait != null ? Math.min(JOB_WAIT, Math.max(0, Number(req.query.wait) * 1000 || 0)) : JOB_WAIT; // ?wait=0 asks for the job at once
    let timer; const done = await Promise.race([p.then(() => true), new Promise(r => { timer = setTimeout(() => r(false), wait); })]); clearTimeout(timer);
    if (!done) return reply.code(202).send({ job: id, status: 'running' });
    jobs.delete(id);
    return job.status === 'done' ? reply.code(201).send(job.result) : bad(reply, job.error, job.code);
  }
  app.get('/v1/lab/jobs/:job', { preHandler: pre }, async (req, reply) => {
    let j = jobs.get(String(req.params.job));
    if (!j && UUID.test(String(req.params.job))) { const r = (await pool.query('select owner, actor, status, result, error from lab_jobs where id=$1', [req.params.job])).rows[0]; if (r) j = { owner: r.owner, actor: r.actor, status: r.status, result: r.result, error: r.error }; }
    if (!j || j.owner !== own(req) || j.actor !== actorOf(req)) return bad(reply, 'That work is no longer tracked. Look on the board: if the concepts are not there, make them again.', 404);
    if (j.status === 'running') return { status: 'running' };
    jobs.delete(String(req.params.job));
    return j.status === 'done' ? { status: 'done', ...j.result } : { status: 'failed', error: j.error };
  });

  app.post('/v1/lab/plans/:id/lines/:lineId/concepts', { preHandler: pre }, async (req, reply) => {
    if (!needId(req, reply) || !UUID.test(req.params.lineId)) return bad(reply, 'Not found', 404);
    const plan = (await pool.query('select id,name,season,brief from lab_plans where id=$1', [req.params.id])).rows[0]; if (!plan) return bad(reply, 'Not found', 404);
    const lr = (await pool.query('select * from lab_plan_lines where id=$1 and plan_id=$2', [req.params.lineId, plan.id])).rows[0]; if (!lr) return bad(reply, 'Not found', 404);
    if (lr.status === 'dropped') return bad(reply, 'That piece is dropped from the plan. Restore it first.', 409);
    const count = Math.min(Math.max(Math.round(Number(req.body?.count)) || 3, 1), 4), over = await limits.picture(req, 'LAB_DAILY_CONCEPTS', madeToday, { n: count, more: 'or review the ones already made' });
    if (over) return bad(reply, over, 429);
    if (!providerReady('anthropic', env)) return bad(reply, 'Claude is not connected (the service needs ANTHROPIC_API_KEY)', 503);
    const line = { id: lr.id, name: lr.name, category: lr.category, role: lr.role, brief: lr.brief, twist: lr.twist, rationale: lr.rationale, priceCents: lr.price_cents, costCents: lr.cost_cents, qty: lr.qty };
    return asJob(req, reply, async () => ({ concepts: await make({ plan, line, count, note: req.body?.note, refIds: lr.refs, req }) }));
  });

  // a concept started from a sketch in the sketch pack, with no plan and no AI: its name, category and silhouette come from the sketch, and the studio
  // opens on its flats at that sketch's proportions (/lab/studio?concept=…&view=front&template=…)
  app.post('/v1/lab/concepts/from-sketch', { preHandler: pre }, async (req, reply) => {
    const t = FLAT_TEMPLATES.find(x => x.id === String(req.body?.template || '')); if (!t) return bad(reply, 'Choose a sketch from the sketch pack', 422);
    const line = req.body?.lineId ? await planLineOf(pool, req.body.lineId, own(req)) : null; if (req.body?.lineId && !line) return bad(reply, 'That piece is not on a line plan here', 404);
    const st = FLAT_STYLES[t.style] || {}, name = clip(req.body?.name, 120) || line?.name || t.label;
    // a colour chosen with the sketch: its name goes in the words, its hex is the flat's main colour (the flats start in it, src/lab-flats-routes.js)
    const hex = /^#[0-9a-f]{6}$/i.test(String(req.body?.colour?.hex || '')) ? String(req.body.colour.hex).toLowerCase() : '', cname = clip(req.body?.colour?.name, 40);
    const spec = { description: `Started from the sketch pack: ${t.label}.`, silhouette: t.label, fabric: '', fit: '', details: [], trims: '', colors: hex ? [cname || hex] : [], template: t.id, ...(hex ? { color: hex } : {}) };
    const r = (await pool.query(`insert into lab_concepts(name, category, role, spec, twist, created_by, client_id) values($1,$2,'core',$3,'',$4,$5) returning id`, [name, st.category || 'other', spec, actorOf(req), own(req)])).rows[0];
    if (line) await putOnLine(pool, r.id, line); // a piece on a line plan: the concept is that piece's
    flatThumb?.(r.id); // the card shows the sketch it starts as
    return reply.code(201).send({ concept: await one(r.id), studio: `/lab/studio?concept=${r.id}&view=front&template=${encodeURIComponent(t.id)}` });
  });

  // the recipe menu (/lab/recipe): a base, its add-ons and a colour system → a concept with its flats already measured, drawn and coloured
  // (src/lab-recipe.js), and the colour system as its colourways; no AI, so nothing is charged
  app.get('/v1/lab/recipe', { preHandler: pre }, async () => ({ shelves: RECIPE_SHELVES.map(s => ({ ...s, bases: shelfBases(s.id).length })), bases: RECIPE_BASES.map(b => ({ ...b, styleLabel: FLAT_STYLES[b.style]?.label || b.style, category: FLAT_STYLES[b.style]?.category || 'other', addons: addonsFor(b).map(a => a.id) })),
    addons: RECIPE_ADDONS.map(({ detail, shown, ...a }) => ({ ...a, detail: Boolean(detail) })), groups: RECIPE_GROUPS, systems: COLOUR_SYSTEMS }));
  // what the concept keeps of its recipe, so the menu can open on it again (Edit recipe)
  const recipeOf = (b, r) => ({ base: baseOf(b.base).id, addons: r.addons, ...(r.parts.length ? { parts: r.parts } : {}), system: typeof b.system === 'string' ? b.system : b.system ? 'own' : null, colour: r.colourIndex, ...(Object.keys(r.fit.m).length || Object.keys(r.fit.adjust).length ? { fit: r.fit } : {}), ...(b.system && typeof b.system === 'object' ? { colours: r.colourways.length ? systemOf(b.system)?.colours || [] : [] } : {}) });
  app.get('/v1/lab/concepts/:id/recipe', { preHandler: pre }, async (req, reply) => {
    if (!needId(req, reply)) return; const c = (await pool.query('select id, name, status, spec from lab_concepts where id=$1', [req.params.id])).rows[0]; if (!c) return bad(reply, 'Not found', 404);
    if (!c.spec?.recipe) return bad(reply, 'This concept was not made from the recipe menu', 404);
    return { id: c.id, name: c.name, recipe: c.spec.recipe, locked: c.status === 'tech_pack' };
  });
  // change the recipe of a concept made from it: the flats are cooked again from the new picks; graphics placed on them, and details added
  // by hand (anything the recipe did not put there), stay
  app.put('/v1/lab/concepts/:id/recipe', { preHandler: pre }, async (req, reply) => {
    if (!needId(req, reply)) return; const c = (await pool.query('select id, name, status, spec from lab_concepts where id=$1', [req.params.id])).rows[0]; if (!c) return bad(reply, 'Not found', 404);
    if (c.status === 'tech_pack') return bad(reply, 'This concept is already a tech pack. Change it there.', 409);
    const b = req.body || {}, r = cookRecipe({ base: b.base, addons: b.addons, parts: b.parts, system: b.system || null, colour: b.colour, name: clip(b.name, 120), fit: b.fit || null }); if (r.error) return bad(reply, r.error);
    if (r.start) return bad(reply, 'That base opens as its own drawing. Start a new piece from it.');
    const f = (await pool.query('select params, placements from lab_flats where concept_id=$1', [c.id])).rows[0];
    const kept = (f?.params?.edits || []).filter(e => !String(e.id || '').startsWith('r-')), placements = f?.placements || [];
    const params = { ...r.params, edits: [...r.params.edits, ...kept], ...(f?.params?.allover ? { allover: f.params.allover } : {}) }, colourways = cleanColourways(r.colourways);
    const spec = { ...(c.spec || {}), silhouette: r.silhouette, fit: r.params.fit, details: r.details, colors: colourways.map(x => x.name), ...(r.template ? { template: r.template } : {}), ...(r.colour ? { color: r.colour.hex } : {}), colourways, recipe: recipeOf(b, r), description: `Made from the recipe menu. ${r.words}` };
    await pool.query('update lab_concepts set spec=$2, category=$3, name=coalesce(nullif($4,\'\'), name), updated_at=now() where id=$1', [c.id, spec, r.category, clip(b.name, 120)]);
    await pool.query(`insert into lab_flats(concept_id, style, params, placements, updated_by) values($1,$2,$3,$4,$5) on conflict(concept_id) do update set style=excluded.style, params=excluded.params, placements=excluded.placements, updated_by=excluded.updated_by, updated_at=now()`, [c.id, r.style, params, JSON.stringify(placements), actorOf(req)]);
    return { concept: await one(c.id), studio: `/lab/studio?concept=${c.id}&view=front` };
  });
  app.post('/v1/lab/concepts/from-recipe', { preHandler: pre }, async (req, reply) => {
    const b = req.body || {}, r = cookRecipe({ base: b.base, addons: b.addons, parts: b.parts, system: b.system || null, colour: b.colour, name: clip(b.name, 120), fit: b.fit || null }); if (r.error) return bad(reply, r.error);
    // from a piece on a line plan (the sketch pack opened for that piece): the concept made is that piece's
    const line = b.lineId ? await planLineOf(pool, b.lineId, own(req)) : null; if (b.lineId && !line) return bad(reply, 'That piece is not on a line plan here', 404);
    if (r.start) {
      // a base that is not a flat (a library bag or shoe, a plush shape, an engineered product): started by the route that already makes that
      // kind of concept, as the same person (their room, their access), so there is one way each kind is made (as the catalogue does)
      const made = await app.inject({ method: 'POST', url: r.start.via, headers: { 'content-type': 'application/json', ...(req.headers?.authorization ? { authorization: req.headers.authorization } : {}), ...(req.headers?.cookie ? { cookie: req.headers.cookie } : {}) }, payload: { ...r.start.body, ...(line ? { lineId: b.lineId } : {}) } });
      let out = null; try { out = made.json(); } catch { out = null; }
      if (made.statusCode !== 201 || !out?.concept?.id) return bad(reply, out?.error || 'The piece could not be opened in the Studio', made.statusCode >= 400 ? made.statusCode : 502);
      return reply.code(201).send({ concept: await one(out.concept.id), studio: out.studio });
    }
    const colourways = cleanColourways(r.colourways);
    const spec = { description: `Made from the recipe menu. ${r.words}`, silhouette: r.silhouette, fabric: '', fit: r.params.fit, details: r.details, trims: '', colors: colourways.map(c => c.name), ...(r.template ? { template: r.template } : {}), ...(r.colour ? { color: r.colour.hex } : {}), ...(colourways.length ? { colourways } : {}),
      ...(FLAT_STYLES[r.style]?.kind === 'goods' ? { style: r.style, branding: { logo: { mark: 'none' } } } : {}), // a product type starts bare, as it does from the catalogue: no logo is put on a mug for its maker
      recipe: recipeOf(b, r) };
    const c = (await pool.query(`insert into lab_concepts(name, category, role, spec, twist, created_by, client_id) values($1,$2,'core',$3,'',$4,$5) returning id`, [r.name, r.category, spec, actorOf(req), own(req)])).rows[0];
    await pool.query(`insert into lab_flats(concept_id, style, params, placements, check_result, checked_at, updated_by) values($1,$2,$3,'[]',$4,now(),$5)`, [c.id, r.style, r.params, { findings: {}, summary: { fail: 0, warn: 0, placements: 0 }, at: new Date().toISOString() }, actorOf(req)]);
    if (line) await putOnLine(pool, c.id, line);
    return reply.code(201).send({ concept: await one(c.id), studio: `/lab/studio?concept=${c.id}&view=front${r.template ? `&template=${encodeURIComponent(r.template)}` : ''}` });
  });

  app.get('/v1/lab/concepts', { preHandler: pre }, async req => {
    const q = req.query || {}, where = [], args = [];
    if (UUID.test(String(q.plan || ''))) { args.push(q.plan); where.push(`c.plan_id=$${args.length}`); }
    if (UUID.test(String(q.line || ''))) { args.push(q.line); where.push(`c.line_id=$${args.length}`); }
    if (['draft', 'approved', 'rejected', 'tech_pack'].includes(q.status)) { args.push(q.status); where.push(`c.status=$${args.length}`); }
    const limit = Math.min(Math.max(Number(q.limit) || 60, 1), 120); if (own(req)) { args.push(own(req)); where.push(`c.client_id=$${args.length}`); }
    const rows = (await pool.query(`${SELECT} ${where.length ? 'where ' + where.join(' and ') : ''} order by c.created_at desc limit ${limit}`, args)).rows;
    const counts = (await pool.query(`select status, count(*)::int n from lab_concepts where ($1::uuid is null or client_id=$1) group by 1`, [own(req)])).rows;
    return { concepts: rows.map(r => shape(r)), counts: Object.fromEntries(counts.map(c => [c.status, c.n])), imageConnected: imageCfg().configured, options: { marks: LOGO_MARKS, logoTechniques: LOGO_TECHNIQUES, graphicPlaces: Object.keys(GRAPHIC_PLACE), graphicTechniques: GRAPHIC_TECHNIQUES } };
  });
  app.get('/v1/lab/concepts/:id', { preHandler: pre }, async (req, reply) => {
    if (!needId(req, reply)) return;
    const c = await one(req.params.id); if (!c) return bad(reply, 'Not found', 404);
    const comments = (await pool.query(`select id, name, body, at, by_client, via, pin, resolved_at from lab_concept_comments where concept_id=$1 order by at, id`, [c.id])).rows.map(r => ({ id: Number(r.id), byClient: r.by_client, via: r.via || '', pin: r.pin || null, resolvedAt: r.resolved_at || null, name: r.by_client && r.via !== 'share' ? `${r.name} (client)` : r.name, body: r.body, at: r.at }));
    const parent = c.parentId ? (await pool.query('select id, name from lab_concepts where id=$1', [c.parentId])).rows[0] : null;
    return { concept: c, comments, parent: parent ? { id: parent.id, name: parent.name } : null };
  });
  app.get('/v1/lab/concepts/:id/image', { preHandler: pre }, async (req, reply) => {
    if (!needId(req, reply)) return;
    const r = (await pool.query('select image, updated_at from lab_concepts where id=$1', [req.params.id])).rows[0]; if (!r?.image) return bad(reply, 'No picture', 404);
    // revalidated every time (the picture changes when it is redrawn or its marks are placed again), so a redrawn picture is never shown from the browser's old copy
    const tag = `"${new Date(r.updated_at).getTime()}"`; if (req.headers['if-none-match'] === tag) return reply.code(304).header('etag', tag).send();
    return reply.header('content-type', 'image/jpeg').header('cache-control', 'private, no-cache').header('etag', tag).send(r.image);
  });
  // The same picture, small (a plan's tile and its wall of pieces show it): the flat when that is the newer, else the render. ?w=96..420.
  app.get('/v1/lab/concepts/:id/thumb', { preHandler: pre }, async (req, reply) => {
    if (!needId(req, reply)) return;
    const r = (await pool.query(`select c.thumb, c.flat_thumb, c.image_at, c.updated_at, f.updated_at flat_at from lab_concepts c left join lab_flats f on f.concept_id=c.id where c.id=$1`, [req.params.id])).rows[0], pic = r && cardThumb(r);
    if (!pic?.length) return bad(reply, 'No picture', 404);
    const w = Math.min(Math.max(Math.round(Number(req.query?.w) || 160), 96), 420), tag = `"${new Date(r.updated_at).getTime()}-${w}"`; if (req.headers['if-none-match'] === tag) return reply.code(304).header('etag', tag).send();
    const out = await sharp(pic).resize({ width: w, height: w, fit: 'inside', withoutEnlargement: true }).webp({ quality: 78 }).toBuffer();
    return reply.header('content-type', 'image/webp').header('cache-control', 'private, max-age=60').header('etag', tag).send(out);
  });

  // Edit a concept's words, price, cost or quantity: the one door for the editor and for a change across the range (src/lab-range-routes.js).
  // → { concept } or { error, code }. `why` is written on the concept when the change came from somewhere other than the editor.
  async function editConcept(id, body, req, { why = '' } = {}) {
    const r = (await pool.query('select * from lab_concepts where id=$1', [id])).rows[0]; if (!r) return { error: 'Not found', code: 404 };
    if (r.status === 'tech_pack') return { error: 'This concept is already a tech pack. Change it there.', code: 409 };
    const base = { name: r.name, twist: r.twist, spec: r.spec || {}, priceCents: r.price_cents, costCents: r.cost_cents, qty: r.qty, category: r.category }, e = cleanConceptEdit(body || {}, base); if (e.error) return { error: e.error, code: 422 };
    const changedWords = JSON.stringify([e.name, e.twist, e.spec, e.category]) !== JSON.stringify([base.name, base.twist, base.spec, base.category]);
    const next = { ...r, name: e.name, twist: e.twist, spec: e.spec, category: e.category };
    const { closeness: close } = changedWords ? await runCheck({ name: e.name, spec: e.spec, twist: e.twist, refs: r.refs }, { withAi: false }) : { closeness: r.closeness };
    const merged = changedWords && r.closeness?.ai ? { ...close, ai: { ...r.closeness.ai, stale: true }, aiChecked: false, reasons: [...close.reasons, 'Edited since the second opinion: re-check it.'] } : close;
    const reset = changedWords && r.status === 'approved'; // a changed concept has to be approved again
    await pool.query(`update lab_concepts set name=$2, twist=$3, spec=$4, category=$5, price_cents=$6, cost_cents=$7, qty=$8, closeness=$9, status=$10, override_reason=$11, updated_at=now() where id=$1`,
      [r.id, next.name, next.twist, next.spec, next.category, e.priceCents, e.costCents, e.qty, merged, reset ? 'draft' : r.status, reset ? '' : r.override_reason]);
    if (why) await note(r.id, req, why);
    if (reset) await note(r.id, req, 'Edited after approval: back to draft, to be approved again.');
    if (reset) relearn();
    return { concept: await one(r.id) };
  }
  app.put('/v1/lab/concepts/:id', { preHandler: pre }, async (req, reply) => {
    if (!needId(req, reply)) return;
    const out = await editConcept(req.params.id, req.body, req); if (out.error) return bad(reply, out.error, out.code);
    return out;
  });

  app.post('/v1/lab/concepts/:id/check', { preHandler: pre }, async (req, reply) => {
    if (!needId(req, reply)) return;
    const r = (await pool.query('select * from lab_concepts where id=$1', [req.params.id])).rows[0]; if (!r) return bad(reply, 'Not found', 404);
    const { closeness: close, cents } = await runCheck({ name: r.name, spec: r.spec, twist: r.twist, refs: r.refs });
    await pool.query('update lab_concepts set closeness=$2, cost_ai=cost_ai+$3, updated_at=now() where id=$1', [r.id, close, cents]);
    return { concept: await one(r.id) };
  });
  app.post('/v1/lab/concepts/:id/comments', { preHandler: pre }, async (req, reply) => {
    if (!needId(req, reply)) return;
    const body = clip(req.body?.body, 1000); if (!body) return bad(reply, 'Write a comment first');
    if (!(await pool.query('select 1 from lab_concepts where id=$1', [req.params.id])).rowCount) return bad(reply, 'Not found', 404);
    const pin = cleanPin(req.body?.pin); // pinned to a spot on the picture or the flats
    const r = (await pool.query(`insert into lab_concept_comments(concept_id,user_id,name,body,pin) values($1,$2,$3,$4,$5) returning id`, [req.params.id, actorOf(req), await nameOf(req), body, pin ? JSON.stringify(pin) : null])).rows[0];
    return reply.code(201).send({ ok: true, id: Number(r.id), pin });
  });

  app.post('/v1/lab/concepts/:id/approve', { preHandler: pre }, async (req, reply) => {
    if (!needId(req, reply)) return;
    const r = (await pool.query('select * from lab_concepts where id=$1', [req.params.id])).rows[0]; if (!r) return bad(reply, 'Not found', 404);
    if (r.status === 'tech_pack') return bad(reply, 'This concept is already a tech pack', 409);
    if (r.status === 'approved') return { concept: await one(r.id) };
    if (clip(r.twist, 400).length < 15) return bad(reply, 'Say what our twist is before approving: the specific thing on this piece that is ours.', 422, { code: 'NO_TWIST' });
    let close = r.closeness; if (!close) close = (await runCheck({ name: r.name, spec: r.spec, twist: r.twist, refs: r.refs }, { withAi: false })).closeness;
    let override = '';
    if (close.verdict === 'too_close') {
      override = clip(req.body?.overrideReason, 400);
      if (override.length < 10) return bad(reply, `The check says this sits too close to what inspired it. ${close.reasons[0] || ''} Change it, or write down why it is fine to approve anyway.`, 422, { code: 'TOO_CLOSE', verdict: close.verdict, reasons: close.reasons });
    }
    // the flats' check: a piece that cannot be made as drawn is approved only with a reason written down
    // (flats never saved are checked as they would start, from the concept's own words, so not saving them is no way round the check)
    // flats never saved do not hold an approval up (nobody has drawn them yet), but how they would start is checked and written on the concept,
    // so a problem is not missed silently
    const flat = (await pool.query(`select check_result from lab_flats where concept_id=$1`, [r.id])).rows[0]?.check_result, fails = Number(flat?.summary?.fail || 0);
    let startNote = '';
    if (!flat && flatsCheck) { try { const st = await flatsCheck(r.id), n = Number(st?.summary?.fail || 0), first = n && Object.values(st.findings || {}).flat().find(f => f.level === 'fail');
      if (n) startNote = `Approved before its flats were drawn. As they would start, the flats check finds ${n} problem${n === 1 ? '' : 's'}${first ? ` (${first.text})` : ''}: open Flats and placement before it goes to a tech pack.`; } catch (e) { log.warn?.({ err: e.message }, 'flats check before approval failed'); } }
    let makeReason = '';
    if (fails) {
      makeReason = clip(req.body?.makeReason, 400);
      const first = Object.values(flat.findings || {}).flat().find(f => f.level === 'fail');
      if (makeReason.length < 10) return bad(reply, `The flats check found ${fails} problem${fails === 1 ? '' : 's'} that mean it cannot be made as drawn. ${first?.text || ''} Fix ${fails === 1 ? 'it' : 'them'} in Flats and placement, or write down why it is fine to approve anyway.`, 422, { code: 'CANNOT_MAKE', fails });
      override = [override, `Flats check: ${makeReason}`].filter(Boolean).join(' · ');
    }
    await pool.query(`update lab_concepts set status='approved', override_reason=$2, rejected_reason='', approved_by=$3, approved_at=now(), updated_at=now() where id=$1`, [r.id, override, actorOf(req)]);
    if (r.line_id) await pool.query(`update lab_plan_lines set status='approved' where id=$1 and status in ('planned','in_concept')`, [r.line_id]);
    await note(r.id, req, `Approved${override && !makeReason ? ` after the "too close" check, because: ${override}` : close.verdict === 'check' ? ' (the check said to look at it side by side)' : ''}${makeReason ? `, although the flats check found ${fails} problem${fails === 1 ? '' : 's'}, because: ${makeReason}` : ''}.`);
    if (startNote) await note(r.id, req, startNote);
    relearn();
    return { concept: await one(r.id), ...(startNote ? { warning: startNote } : {}) };
  });
  app.post('/v1/lab/concepts/:id/reject', { preHandler: pre }, async (req, reply) => {
    if (!needId(req, reply)) return;
    const r = (await pool.query('select * from lab_concepts where id=$1', [req.params.id])).rows[0]; if (!r) return bad(reply, 'Not found', 404);
    if (r.status === 'tech_pack') return bad(reply, 'This concept is already a tech pack', 409);
    const why = clip(req.body?.reason, 400); if (!why) return bad(reply, 'Say why, so the next concept can be better');
    await pool.query(`update lab_concepts set status='rejected', rejected_reason=$2, approved_by=null, approved_at=null, updated_at=now() where id=$1`, [r.id, why]);
    if (r.line_id) await pool.query(`update lab_plan_lines set status='in_concept' where id=$1 and status='approved' and not exists(select 1 from lab_concepts where line_id=$1 and status in ('approved','tech_pack') and id<>$2)`, [r.line_id, r.id]);
    await note(r.id, req, `Rejected: ${why}`); relearn(); return { concept: await one(r.id) };
  });
  app.post('/v1/lab/concepts/:id/reopen', { preHandler: pre }, async (req, reply) => {
    if (!needId(req, reply)) return;
    const r = (await pool.query('select * from lab_concepts where id=$1', [req.params.id])).rows[0]; if (!r) return bad(reply, 'Not found', 404);
    if (r.status !== 'rejected' && r.status !== 'approved') return bad(reply, 'Only an approved or rejected concept can go back to draft', 409);
    await pool.query(`update lab_concepts set status='draft', approved_by=null, approved_at=null, override_reason='', rejected_reason='', updated_at=now() where id=$1`, [r.id]);
    if (r.line_id) await pool.query(`update lab_plan_lines set status='in_concept' where id=$1 and status='approved' and not exists(select 1 from lab_concepts where line_id=$1 and status in ('approved','tech_pack') and id<>$2)`, [r.line_id, r.id]);
    await note(r.id, req, 'Back to draft.'); relearn(); return { concept: await one(r.id) };
  });

  app.post('/v1/lab/concepts/:id/revise', { preHandler: pre }, async (req, reply) => {
    if (!needId(req, reply)) return;
    const r = (await pool.query('select c.*, p.name plan_name, p.season, p.brief plan_brief from lab_concepts c left join lab_plans p on p.id=c.plan_id where c.id=$1', [req.params.id])).rows[0]; if (!r) return bad(reply, 'Not found', 404);
    const steer = clip(req.body?.note, 400); if (!steer) return bad(reply, 'Say what to change, for example "less boxy, a longer back"');
    const over = await limits.picture(req, 'LAB_DAILY_CONCEPTS', madeToday); if (over) return bad(reply, over, 429);
    if (!providerReady('anthropic', env)) return bad(reply, 'Claude is not connected (the service needs ANTHROPIC_API_KEY)', 503);
    const lr = r.line_id ? (await pool.query('select * from lab_plan_lines where id=$1', [r.line_id])).rows[0] : null;
    const line = { id: lr?.id || null, name: lr?.name || r.name, category: r.category, role: r.role, brief: lr?.brief || r.spec?.description || '', twist: lr?.twist || r.twist, rationale: lr?.rationale || '', priceCents: r.price_cents, costCents: r.cost_cents, qty: r.qty };
    return asJob(req, reply, async () => { const out = await make({ plan: { id: r.plan_id, name: r.plan_name, season: r.season, brief: r.plan_brief }, line, count: 1, note: steer, parent: { id: r.id, name: r.name, spec: r.spec }, refIds: r.refs, req }); await note(r.id, req, `Revised: ${steer}`); return { concept: out[0] }; });
  });

  // draw the picture again from the concept as it is now (after its words, logo or graphics were changed), with the Future Basics marks put back on
  const redraws = limits.tally('LAB_DAILY_REDRAWS');
  app.post('/v1/lab/concepts/:id/redraw', { preHandler: pre }, async (req, reply) => {
    if (!needId(req, reply)) return;
    const r = (await pool.query('select * from lab_concepts where id=$1', [req.params.id])).rows[0]; if (!r) return bad(reply, 'Not found', 404);
    if (r.status === 'tech_pack') return bad(reply, 'This concept is already a tech pack', 409);
    const over = await redraws.over(req); if (over) return bad(reply, over, 429);
    const cfg = imageCfg(); if (!cfg.configured) return bad(reply, 'No image model is connected, so there is no picture to draw.', 503);
    try { await charge(req, { kind: 'redraw', conceptId: r.id }); } catch (e) { return bad(reply, e.message, e.status || 500, e.meter ? { code: e.code, meter: e.meter } : {}); }
    // graphics made before the artwork was drawn by the image model (simple shapes) get real artwork now, so the redrawn picture carries it
    const spec = ensureBranding(r.spec || {}, r.category);
    if (artSvc && !limits.onPlan(req) && spec.graphics.some(g => !g.art)) {
      const program = r.plan_id ? (await pool.query('select program from lab_plans where id=$1', [r.plan_id])).rows[0]?.program || null : null; let changed = false;
      for (const g of spec.graphics) { if (g.art) continue; try { g.art = await artSvc.drawAndStore(g, { program, planId: r.plan_id, conceptId: r.id, technique: g.technique }); changed = true; } catch (e) { log.warn?.({ err: e.message }, 'design lab concept artwork failed'); } }
      if (changed) { await pool.query('update lab_concepts set spec=$2 where id=$1', [r.id, spec]); r.spec = spec; }
    }
    let img; try { img = await renderConcept({ name: r.name, category: r.category, twist: r.twist, spec }, { cfg, brandNames: await brandNames(), arts: await artsFor(spec) }); } catch (e) { return bad(reply, `The picture could not be drawn: ${clip(e.message, 160)}`, 502); }
    redraws.add(req);
    await pool.query(`update lab_concepts set image=$2, thumb=$3, raw=$4, image_note='', updated_at=now() where id=$1`, [r.id, img.image, img.thumb, img.raw || null]);
    await pool.query('delete from lab_concept_views where concept_id=$1', [r.id]); // the flats, the on-model views and the walk were drawn from the old picture
    return { concept: await one(r.id) };
  });

  // lay the logo and graphics on again, in the right places, without drawing the picture again (needs the plain picture, which pictures drawn since this was added keep)
  app.post('/v1/lab/concepts/:id/replace-marks', { preHandler: pre }, async (req, reply) => {
    if (!needId(req, reply)) return;
    const r = (await pool.query('select * from lab_concepts where id=$1', [req.params.id])).rows[0]; if (!r) return bad(reply, 'Not found', 404);
    if (r.status === 'tech_pack') return bad(reply, 'This concept is already a tech pack', 409);
    if (!r.raw && (await pool.query('select 1 from lab_studio_docs where concept_id=$1 and applied_at is not null', [r.id])).rowCount) return bad(reply, 'This picture was finished in the studio, so the logo and graphics are part of it now. Move them in the studio, or redraw the picture.', 409);
    if (!r.raw) return bad(reply, 'This picture was drawn before the plain copy was kept. Use Redraw the picture once; after that the marks can be placed again for free.', 409);
    let img; try { img = await finishConcept(r.raw, { name: r.name, category: r.category, twist: r.twist, spec: ensureBranding(r.spec || {}, r.category) }, { cfg: imageCfg(), locate: placeImpl, arts: await artsFor(r.spec) }); } catch (e) { return bad(reply, `The marks could not be placed: ${clip(e.message, 160)}`, 502); }
    await pool.query(`update lab_concepts set image=$2, thumb=$3, image_note='', updated_at=now() where id=$1`, [r.id, img.image, img.thumb]);
    await pool.query('delete from lab_concept_views where concept_id=$1', [r.id]);
    return { concept: await one(r.id) };
  });

  app.post('/v1/lab/concepts/:id/tech-pack', { preHandler: pre }, async (req, reply) => {
    if (!needId(req, reply)) return;
    const r = (await pool.query('select c.*, p.name plan_name, p.season, p.program->>\'name\' program_name from lab_concepts c left join lab_plans p on p.id=c.plan_id where c.id=$1', [req.params.id])).rows[0]; if (!r) return bad(reply, 'Not found', 404);
    if (r.product_id) return bad(reply, 'This concept already has a tech pack', 409, { productId: r.product_id, url: productUrl(r.product_id) });
    if (r.status !== 'approved') return bad(reply, 'Approve the concept first', 409);
    if (r.closeness?.verdict === 'too_close' && clip(r.override_reason, 400).length < 10) return bad(reply, 'The check says this is too close to what inspired it, and no reason was written down. Reopen it and approve it again.', 409);
    if (!createProduct) return bad(reply, 'Tech packs cannot be started from here on this service', 501);
    // a concept from a client's line, or a client's own piece on no line (from the recipe menu, a sketch), becomes a tech pack in the client's own
    // room; our own line's go to the Future Basics room
    const lp = r.plan_id ? (await pool.query('select client_id, brand from lab_plans where id=$1', [r.plan_id])).rows[0] : null, forClient = lp?.client_id || r.client_id || null; // a room's own piece off any line plan is the room's too
    const room = (await pool.query(forClient ? `select id from clients where id=$1 and archived_at is null` : `select id from clients where slug='future-basics' and status='active'`, forClient ? [forClient] : [])).rows[0];
    if (!room) return bad(reply, forClient ? 'The client this line is for has no active room' : 'The Future Basics room is not active', 409);
    // claim it first, so two clicks make one product; give the claim back if the product cannot be made
    const claimed = await pool.query(`update lab_concepts set status='tech_pack', updated_at=now() where id=$1 and product_id is null and status='approved' returning id`, [r.id]);
    if (!claimed.rowCount) return bad(reply, 'This concept already has a tech pack', 409);
    const photo = (await pool.query('select image from lab_concepts where id=$1', [r.id])).rows[0]?.image;
    let product; try { product = await createProduct({ clientId: room.id, title: r.name, descriptionHtml: productBrief({ name: r.name, category: r.category, programName: r.program_name, spec: r.spec, twist: r.twist, priceCents: r.price_cents, costCents: r.cost_cents, qty: r.qty }, { name: r.plan_name, season: r.season }), vendor: (forClient && lp?.brand?.name) || 'Future Basics', productType: PRODUCT_TYPES[r.category] || null, referencePhotos: photo ? [dataUrl(photo)] : [], actorId: actorOf(req) }); }
    catch (e) { await pool.query(`update lab_concepts set status='approved' where id=$1 and product_id is null`, [r.id]); return bad(reply, `The product could not be made: ${clip(e.message, 200)}`, 502); }
    await pool.query(`update lab_concepts set product_id=$2, updated_at=now() where id=$1`, [r.id, product.id]);
    let art = 0; if (attachArtwork) { try { art = await attachArtwork(product.id, (await artworkFiles({ category: r.category, spec: r.spec }, { arts: await artsFor(r.spec) })).filter(a => !forClient || !/^Future Basics /.test(a.name))); } catch (e) { log.warn?.({ err: e.message }, 'design lab artwork not attached'); } }
    // the flats and the spec sheet go with it when they were drawn
    // the flats go with it when they were drawn: as files, as its front and back sketches, its measurements, details, stitching and colour
    let flats = null; if (sendFlats) { try { flats = await sendFlats(r.id, product.id); if (flats) art += flats.files; } catch (e) { log.warn?.({ err: e.message }, 'design lab flats not sent'); } }
    if (r.line_id) await pool.query(`update lab_plan_lines set status='tech_pack' where id=$1`, [r.line_id]);
    if (own(req) && claimClientPack) { try { await claimClientPack(product.id, own(req), actorOf(req)); } catch (e) { log.warn?.({ err: e.message }, 'design lab pack not handed to the client'); } }
    await note(r.id, req, `Sent to a tech pack (${product.autoDraft?.ai === 'pending' ? 'the assistant is drafting it from the concept' + (art ? `; ${art} artwork files attached: the logo, the woven label and the graphics` : '') + (flats ? `; the flats gave it ${flats.pom} measurements, its front and back sketches and ${flats.construction} construction lines` : '') : product.autoDraft?.ai === 'off' ? 'the assistant is off, so it starts empty' : 'started'}).`);
    return reply.code(201).send({ productId: product.id, url: productUrl(product.id), autoDraft: product.autoDraft || null, concept: await one(r.id) });
  });

  app.delete('/v1/lab/concepts/:id', { preHandler: pre }, async (req, reply) => {
    if (!needId(req, reply)) return;
    const r = (await pool.query('select status from lab_concepts where id=$1', [req.params.id])).rows[0]; if (!r) return bad(reply, 'Not found', 404);
    if (r.status === 'tech_pack') return bad(reply, 'A concept that became a tech pack stays as its record', 409);
    await pool.query('delete from lab_concepts where id=$1', [req.params.id]); return { ok: true };
  });
  return { editConcept, one };
}
