// Sites & health → Pack pictures (/platform/pictures): what the pack picture clean-up holds, what its next run would take, and its trash.
// The clean-up itself is src/pack-blob-sweep.js; the rules are in docs/platform-health.md. Staff only, behind the Platform health module.
//   GET  /v1/admin/platform/pictures                 the last run, recent runs, what a run would take now (nothing is taken), the job, and the trash (newest first)
//   POST /v1/admin/platform/pictures/sweep           runs the clean-up now
//   GET  /v1/admin/platform/pictures/:hash/thumb     a small copy of one stored or trashed picture, to look at
//   POST /v1/admin/platform/pictures/:hash/restore   puts a trashed picture back (it then has a fresh week before it can be taken again)
import sharp from 'sharp';

const HASH = /^[0-9a-f]{64}$/;
export const TRASH_SHOWN = 60;

// the bytes of a stored picture: kept as they were ('bin'), or as the text of the data URL it came in as ('text', see src/pack-blobs.js)
export function pictureBytes({ kind, bytes }) {
  if (kind !== 'text') return Buffer.from(bytes);
  const s = Buffer.from(bytes).toString('utf8'), at = s.indexOf(';base64,');
  return at < 0 ? Buffer.alloc(0) : Buffer.from(s.slice(at + 8), 'base64');
}

export function registerPlatformPicturesRoutes(app, { pool, authenticate, adminOnly, getSetting, runSweep, jobInfo = () => null, firstRunAt = null, graceDays = 7, trashDays = 30 }) {
  const pre = [authenticate, adminOnly];
  const bad = (reply, error, code = 400) => reply.code(code).send({ error });

  app.get('/v1/admin/platform/pictures', { preHandler: pre }, async () => {
    const now = await runSweep({ dry: true });
    const rows = (await pool.query(`select hash, mime, size, created_at, trashed_at from pack_blobs_trash order by trashed_at desc, hash limit $1`, [TRASH_SHOWN])).rows;
    const j = jobInfo();
    return {
      graceDays: now.graceDays ?? graceDays, trashDays: now.trashDays ?? trashDays, now,
      last: (await getSetting('packPicturesSwept')) || null, runs: (await getSetting('packPicturesRuns')) || [],
      // when the daily job runs next: a day after its last run, or (not run since this server started) at its first run
      job: j ? { lastRunAt: j.lastRunAt, lastError: j.lastError, everyMs: j.everyMs, running: Boolean(j.running), nextAt: j.lastRunAt ? new Date(new Date(j.lastRunAt).getTime() + j.everyMs).toISOString() : firstRunAt } : null,
      trash: rows.map(r => ({ hash: r.hash, mime: r.mime, size: Number(r.size), createdAt: r.created_at, trashedAt: r.trashed_at, goesAt: new Date(new Date(r.trashed_at).getTime() + (now.trashDays ?? trashDays) * 86400000).toISOString() })),
      trashMore: Math.max(0, (now.inTrash || 0) - rows.length),
    };
  });

  app.post('/v1/admin/platform/pictures/sweep', { preHandler: pre }, async () => ({ ok: true, ...(await runSweep()) }));

  app.get('/v1/admin/platform/pictures/:hash/thumb', { preHandler: pre }, async (req, reply) => {
    const hash = String(req.params.hash);
    if (!HASH.test(hash)) return bad(reply, 'Not a picture', 404);
    const row = (await pool.query(`select mime, kind, bytes from pack_blobs_trash where hash=$1 union all select mime, kind, bytes from pack_blobs where hash=$1 limit 1`, [hash])).rows[0];
    if (!row) return bad(reply, 'That picture is not stored', 404);
    try {
      const out = await sharp(pictureBytes(row), { failOn: 'none' }).rotate().resize(360, 360, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 72 }).toBuffer();
      return reply.header('cache-control', 'private, max-age=3600').type('image/webp').send(out);
    } catch { return bad(reply, 'That picture cannot be shown', 415); }
  });

  app.post('/v1/admin/platform/pictures/:hash/restore', { preHandler: pre }, async (req, reply) => {
    const hash = String(req.params.hash);
    if (!HASH.test(hash)) return bad(reply, 'Not a picture', 404);
    const r = await pool.query(`with back as (delete from pack_blobs_trash where hash=$1 returning hash,mime,kind,bytes,size,created_at),
      put as (insert into pack_blobs(hash,mime,kind,bytes,size,created_at) select hash,mime,kind,bytes,size,created_at from back on conflict (hash) do update set seen_at=now())
      select count(*)::int n from back`, [hash]);
    if (!r.rows[0].n) return bad(reply, 'That picture is not in the trash', 404);
    return { ok: true, hash };
  });
}
