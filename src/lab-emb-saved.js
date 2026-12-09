// A graphic's embroidery, kept (table lab_art_embroidery): the last digitized result with its sew-out and the stitch files themselves, so the
// graphic opens again as it was left without digitizing again, a download is the same file every time, and the whole of it can be sent to a
// client's room. Pure store functions; the routes are in src/lab-emb-routes.js and the Studio's embroidery route saves through here too.
import { dstOf, expOf } from './lab-vector.js';
import { zip } from './zip.js';

export const fileBase = name => String(name || 'graphic').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase().slice(0, 60) || 'graphic';
const clipJson = (v, max) => { try { const s = JSON.stringify(v ?? {}); return s.length <= max ? JSON.parse(s) : {}; } catch { return {}; } };
// what the window sent, without the picture itself and the one-off flags: what the design was digitized with
export function requestOf(b = {}) { const { image, name, photoCheck, saveArt, uiState, sizeFree, tune, format, async: _a, onGarment, prompt, allowRedraw, ...rest } = b; return clipJson(rest, 20_000); }

// keep (or replace) a graphic's embroidery. `plan` is the digitized design, `answer` what the embroidery route returns for it, `previewJpeg` its sew-out
export async function saveEmbroidery(pool, { artId, userId = null, plan, answer, previewJpeg, request = {}, uiState = {} }) {
  const art = (await pool.query('select name from lab_art where id=$1', [artId])).rows[0]; if (!art) return null;
  const { preview, previewJpeg: _p, onGarment, photo, tuned, finish, refine, saved, ...keep } = answer;
  const dst = dstOf(plan, art.name || 'Graphic').file, exp = expOf(plan).file;
  const r = await pool.query(`insert into lab_art_embroidery(art_id, width_in, score, stitches, request, ui_state, answer, preview, dst, exp, zip, saved_by, saved_at)
    values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,null,$11,now())
    on conflict(art_id) do update set width_in=excluded.width_in, score=excluded.score, stitches=excluded.stitches, request=excluded.request, ui_state=excluded.ui_state, answer=excluded.answer, preview=excluded.preview, dst=excluded.dst, exp=excluded.exp, zip=null, saved_by=excluded.saved_by, saved_at=now()
    returning saved_at`, [artId, answer.widthIn, Math.round(answer.review?.score ?? 0), Math.round(answer.stitches || 0), JSON.stringify(clipJson(request, 20_000)), JSON.stringify(clipJson(uiState, 20_000)), JSON.stringify(keep), previewJpeg, dst, exp, userId]);
  return { savedAt: r.rows[0].saved_at };
}

// the short facts of what is kept (for lists and the graphic's window), or null
export const summaryOf = r => (r ? { widthIn: Number(r.width_in), score: r.score, stitches: r.stitches, savedAt: r.saved_at, threads: Array.isArray(r.threads) ? r.threads : undefined } : null);
export async function savedSummary(pool, artId) {
  const r = (await pool.query(`select e.width_in, e.score, e.stitches, e.saved_at, e.answer->'threads' threads, e.answer->'widthMm' width_mm, e.answer->'heightMm' height_mm, coalesce(nullif(u.name,''), split_part(u.email,'@',1)) by_name from lab_art_embroidery e left join users u on u.id=e.saved_by where e.art_id=$1`, [artId])).rows[0];
  return r ? { ...summaryOf(r), widthMm: Number(r.width_mm) || null, heightMm: Number(r.height_mm) || null, by: r.by_name || '' } : null;
}
// everything the window needs to show it again
export async function savedEmbroidery(pool, artId) {
  const r = (await pool.query('select width_in, score, stitches, request, ui_state, answer, preview, saved_at from lab_art_embroidery where art_id=$1', [artId])).rows[0]; if (!r) return null;
  return { ...r.answer, preview: `data:image/jpeg;base64,${r.preview.toString('base64')}`, saved: { savedAt: r.saved_at, request: r.request, uiState: r.ui_state } };
}

// the thread list and facts, as a text sheet for the package
function sheet(name, a, savedAt) {
  const inch = mm => (mm / 25.4).toFixed(2).replace(/\.?0+$/, ''), st = a.stats || {};
  return [`${name}: embroidery`, '',
    `Size: ${inch(a.widthMm)} x ${inch(a.heightMm)} in (${a.widthMm} x ${a.heightMm} mm)`,
    `Stitches: ${Number(a.stitches || 0).toLocaleString('en-US')}`, st.trims != null ? `Trims: ${st.trims}` : null, st.minutes ? `Run time: about ${Math.max(1, Math.round(st.minutes))} min at 750 stitches a minute` : null,
    a.review ? `Review: ${a.review.score} out of 100` : null, '',
    'Threads, in sewing order:', ...(a.threads || []).map((t, i) => `  ${i + 1}. ${t.pantone || t.hex}  (${t.hex}, ${Number(t.stitches || 0).toLocaleString('en-US')} stitches)`), '',
    'Files: .dst (Tajima, Barudan, ZSK, Happy, SWF and most commercial machines), .exp (Melco, Bernina).',
    `Digitized ${new Date(savedAt).toISOString().slice(0, 10)} in the Future Basics Design Lab.`].filter(l => l !== null).join('\r\n');
}
// the kept files of a graphic, by kind: 'dst' | 'exp' | 'jpg' (the sew-out) | 'png' (the artwork) | 'zip' (all of them and the thread sheet)
export async function savedFiles(pool, artId, kinds = ['zip']) {
  const want = new Set(kinds), r = (await pool.query(`select a.name, ${want.has('png') || want.has('zip') ? 'a.png' : 'null::bytea png'}, e.answer, e.preview, e.dst, e.exp, e.zip, e.saved_at from lab_art_embroidery e join lab_art a on a.id=e.art_id where e.art_id=$1`, [artId])).rows[0]; if (!r) return null;
  const base = fileBase(r.name), out = {};
  const parts = { png: { name: `${base}.png`, mime: 'image/png', data: r.png }, jpg: { name: `${base}-sew-out.jpg`, mime: 'image/jpeg', data: r.preview }, dst: { name: `${base}.dst`, mime: 'application/octet-stream', data: r.dst }, exp: { name: `${base}.exp`, mime: 'application/octet-stream', data: r.exp } };
  for (const k of ['png', 'jpg', 'dst', 'exp']) if (want.has(k)) out[k] = parts[k];
  if (want.has('zip')) {
    let data = r.zip;
    if (!data) { data = zip([parts.png, parts.jpg, parts.dst, parts.exp, { name: `${base}-threads.txt`, data: Buffer.from(sheet(r.name || 'Graphic', r.answer, r.saved_at), 'utf8') }].map(f => ({ name: `${base}-embroidery/${f.name}`, data: f.data, date: new Date(r.saved_at) })));
      await pool.query('update lab_art_embroidery set zip=$2 where art_id=$1', [artId, data]).catch(() => {}); }
    out.zip = { name: `${base}-embroidery.zip`, mime: 'application/zip', data };
  }
  return { name: r.name || 'Graphic', score: r.answer?.review?.score ?? 0, files: out };
}
// a graphic and its kept embroidery copied for another room's library → the copy's id
export async function copyToRoom(pool, artId, clientId, userId = null) {
  const a = (await pool.query(`insert into lab_art(name, png, thumb, prompt, model, in_library, tags, source, technique_id, created_by, meta, client_id)
    select name, png, thumb, prompt, model, true, tags, 'library', case when (select client_id from lab_techniques t where t.id=lab_art.technique_id) is null then technique_id else null end, $3, meta, $2 from lab_art where id=$1 returning id`, [artId, clientId, userId])).rows[0]; if (!a) return null;
  await pool.query(`insert into lab_art_embroidery(art_id, width_in, score, stitches, request, ui_state, answer, preview, dst, exp, zip, saved_by, saved_at)
    select $2, width_in, score, stitches, request, ui_state, answer, preview, dst, exp, zip, saved_by, saved_at from lab_art_embroidery where art_id=$1`, [artId, a.id]);
  return a.id;
}
