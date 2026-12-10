// A graphic's kept embroidery, and sending it to a client's room.
//   GET  /v1/lab/library/graphics/:id/embroidery/saved             what is kept (the window's whole answer), or { saved: null }
//   GET  /v1/lab/library/graphics/:id/embroidery/saved?format=…    a kept file: dst | exp | jpg (the sew-out) | zip (the package)
//   POST /v1/lab/library/graphics/:id/embroidery/saved             digitize the graphic with the settings sent, and keep it
//   GET  /v1/lab/library/graphics/:id/sends                        (staff) where it has been sent
//   POST /v1/lab/library/graphics/:id/send                         (staff) the artwork, sew-out and stitch files into a room's All files
// A room reaches only its own graphics (the Lab gate, src/lab-access.js); the store is src/lab-emb-saved.js.
import { stitchPlan } from './lab-vector.js';
import { digitizeOptions, trimClear } from './lab-digitize.js';
import { embAnswer } from './lab-studio-routes.js';
import { saveEmbroidery, savedEmbroidery, savedSummary, savedFiles, copyToRoom, requestOf } from './lab-emb-saved.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const clip = (v, n) => String(v ?? '').trim().slice(0, n);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const KINDS = ['png', 'jpg', 'dst', 'exp', 'zip'], LABEL = { png: 'the artwork', jpg: 'the sew-out picture', dst: 'the .DST stitch file', exp: 'the .EXP stitch file', zip: 'the whole package as a zip' };

export function registerLabEmbRoutes(app, d) {
  const { pool, authenticate, adminOnly, staffOnly = adminOnly, lab = null, env = process.env, roomFile = null, notifyClient = null, hubUrl = '' } = d;
  const own = req => lab?.scope?.(req) || null, pre = [authenticate, adminOnly], staff = [authenticate, staffOnly];
  const bad = (reply, error, code = 422, extra = {}) => reply.code(code).send({ error, ...extra });
  const actorOf = req => (UUID.test(String(req.auth?.sub || '')) ? req.auth.sub : null), BAR = Number(env.EMB_BAR || 80);
  const artOf = async (id, req) => (UUID.test(String(id)) ? (await pool.query('select id, name, client_id from lab_art where id=$1 and ($2::uuid is null or client_id=$2)', [id, own(req)])).rows[0] : null);

  app.get('/v1/lab/library/graphics/:id/embroidery/saved', { preHandler: pre }, async (req, reply) => {
    const a = await artOf(req.params.id, req); if (!a) return bad(reply, 'Not found', 404);
    const f = String(req.query?.format || '');
    if (!f) return { saved: await savedEmbroidery(pool, a.id) };
    if (!['dst', 'exp', 'jpg', 'zip'].includes(f)) return bad(reply, 'That file is not kept');
    const s = await savedFiles(pool, a.id, [f]); if (!s) return bad(reply, 'This graphic has not been digitized yet', 404);
    // a room takes a stitch file away only when it clears the bar, as in the embroidery window
    if (own(req) && f !== 'jpg' && s.score < BAR) return bad(reply, `This design scores ${s.score} out of 100, under the ${BAR} we hold every stitch file to, so it is not ready to sew. Open it and press Get it to ${BAR}+.`, 409, { code: 'below-bar', score: s.score, bar: BAR });
    const file = s.files[f];
    return reply.header('content-type', file.mime).header('content-disposition', `attachment; filename="${file.name}"`).header('cache-control', 'no-store').send(file.data);
  });

  app.post('/v1/lab/library/graphics/:id/embroidery/saved', { preHandler: pre, bodyLimit: 2_000_000 }, async (req, reply) => {
    const a = await artOf(req.params.id, req); if (!a) return bad(reply, 'Not found', 404);
    const b = req.body || {}, w = Number(b.widthIn) || 4; if (!(w >= .5 && w <= 16)) return bad(reply, 'An embroidery runs from ½ in to 16 in wide');
    const png = (await pool.query('select png from lab_art where id=$1', [a.id])).rows[0].png, img = await trimClear(png);
    const garment = /^#[0-9a-f]{6}$/i.test(String(b.garment || '')) ? b.garment : '';
    const p = await stitchPlan(img, { widthIn: w, garment, ...digitizeOptions(b) }), { previewJpeg, ...out } = await embAnswer(p, img, w, b, { garment });
    const kept = await saveEmbroidery(pool, { artId: a.id, userId: actorOf(req), plan: p, answer: out, previewJpeg, request: { ...requestOf(b), widthIn: w }, uiState: b.uiState });
    return { saved: kept, score: out.review?.score ?? 0, stitches: out.stitches };
  });

  app.get('/v1/lab/library/graphics/:id/sends', { preHandler: staff }, async (req, reply) => {
    if (!UUID.test(String(req.params.id))) return bad(reply, 'Not found', 404);
    const rows = (await pool.query(`select s.id, s.client_id, c.name room, s.files, s.note, s.created_at, coalesce(nullif(u.name,''), split_part(u.email,'@',1)) by_name from lab_art_sends s join clients c on c.id=s.client_id left join users u on u.id=s.sent_by where s.art_id=$1 order by s.created_at desc limit 50`, [req.params.id])).rows;
    return { sends: rows.map(r => ({ id: r.id, clientId: r.client_id, room: r.room, files: r.files, note: r.note || '', at: r.created_at, by: r.by_name || '' })) };
  });

  // Send a graphic with its sew-out and stitch files to a client's room: each file goes into the room's All files, where the client sees
  // and downloads it; the graphic can also go into the room's own Design Lab library, kept embroidery and all; and the client is emailed.
  // Nothing under the bar is sent: what lands with a client is ready to sew.
  app.post('/v1/lab/library/graphics/:id/send', { preHandler: staff }, async (req, reply) => {
    const a = await artOf(req.params.id, req); if (!a) return bad(reply, 'Not found', 404);
    const b = req.body || {}, cid = String(b.clientId || ''); if (!UUID.test(cid)) return bad(reply, 'Choose the room to send it to');
    const room = (await pool.query(`select id, name, slug from clients where id=$1 and archived_at is null`, [cid])).rows[0]; if (!room) return bad(reply, 'That room was not found', 404);
    if (!roomFile) return bad(reply, 'Files cannot be sent to rooms on this service', 501);
    const kinds = (Array.isArray(b.files) && b.files.length ? b.files : KINDS).filter(k => KINDS.includes(k)); if (!kinds.length) return bad(reply, 'Choose what to send');
    const s = await savedFiles(pool, a.id, kinds); if (!s) return bad(reply, 'This graphic has no embroidery kept yet. Open See it digitized first, so there is a sew-out and a stitch file to send.', 409, { code: 'not-digitized' });
    if (s.score < BAR) return bad(reply, `Its embroidery scores ${s.score} out of 100, under the ${BAR} we hold every stitch file to. Get it to ${BAR} or more first, then send it.`, 409, { code: 'below-bar', score: s.score, bar: BAR });
    const note = clip(b.note, 400) || `Embroidery for ${clip(a.name, 80) || 'your graphic'}: ${kinds.map(k => LABEL[k]).join(', ')}.`, sent = [], skipped = [];
    for (const k of kinds) { const f = s.files[k], r = await roomFile({ clientId: cid, userId: actorOf(req), name: f.name, mime: f.mime, data: f.data, note }); (r?.skipped ? skipped : sent).push(f.name); }
    // into their Design Lab library too, unless it is their own graphic already
    let copyArtId = null; if (b.library !== false && a.client_id !== cid) copyArtId = await copyToRoom(pool, a.id, cid, actorOf(req)).catch(() => null);
    await pool.query('insert into lab_art_sends(art_id, client_id, copy_art_id, files, note, sent_by) values($1,$2,$3,$4,$5,$6)', [a.id, cid, copyArtId, JSON.stringify(sent), clip(b.note, 400) || null, actorOf(req)]);
    let notified = false;
    if (b.notify !== false && sent.length && notifyClient) {
      const sum = await savedSummary(pool, a.id), inch = mm => (mm / 25.4).toFixed(2).replace(/\.?0+$/, '');
      notified = Boolean(await notifyClient(cid, { subject: `Embroidery files for ${clip(a.name, 80) || 'your graphic'}`, title: 'Your embroidery files are in your hub',
        body: `<p>We have sent you the embroidery for <strong>${esc(clip(a.name, 80) || 'your graphic')}</strong>${sum?.widthMm ? `: ${inch(sum.widthMm)} × ${inch(sum.heightMm)} in, ${Number(sum.stitches).toLocaleString('en-US')} stitches` : ''}.</p><p>In <strong>All files</strong> in your hub you will find ${esc(kinds.map(k => LABEL[k]).join(', '))}.${clip(b.note, 400) ? `</p><p>${esc(clip(b.note, 400))}` : ''}</p>${hubUrl ? `<p style="margin:24px 0"><a href="${esc(hubUrl)}/" style="display:inline-block;padding:14px 22px;border-radius:999px;background:#141416;color:#fff;text-decoration:none;font-weight:600">Open your hub</a></p>` : ''}` }).catch(() => false));
    }
    return { room: room.name, sent, skipped, copyArtId, notified };
  });
}
