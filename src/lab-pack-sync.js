// Design work reaches its tech pack by itself.
//
// Before this, the flats, the materials and the pattern of a piece reached its tech pack only when someone pressed Send to the tech pack. A
// designer who forgot left the pack showing last week's measurements. Now every saved change to a piece that has a tech pack marks the pack
// as behind (lab_concepts.pack_stale_at), and a little after the designer pauses the design is laid into the pack's draft again
// (src/lab-handoff.js, through the sender given here).
//
// What it writes is the pack's DRAFT (tech_packs.data). A published version, the one a client approved and a factory works from, is a separate
// copy (tech_packs.published_data, tech_pack_versions) and is never changed by this: the next version still goes out when someone sends it.
//
// It waits for a pause rather than running on every save, because laying the design in draws the spec sheet and each flat as a picture, and a
// flat being dragged saves every few seconds:
//   - idleMs    how long after the last save it runs (a save in between starts the wait again)
//   - maxWaitMs the longest a pack is left behind while the saves keep coming
// The mark is in the database, so a pause that falls across a restart is picked up by the sweep; the timers here only make it prompt.
//
//   createPackSync({ pool, load, signature, send, busy })
//     load(id)        the concept, with product_id, pack_stale_at and pack_sync, or null
//     signature(c)    a string that changes when anything the pack takes from the design changes: a save that changed none of it (a comment,
//                     a share) is not laid in again
//     send(c)         lays the design into the pack's draft (null when there is nothing to send yet); it records what it sent
//     busy(c)         true while something else is writing the pack's draft (the assistant drafting it): try again shortly
//   → { stale(id, by), now(id), status(id), sweep(), stop() }
import { createHash } from 'node:crypto';

export const packSig = parts => createHash('sha256').update(JSON.stringify(parts)).digest('hex');
const iso = () => new Date().toISOString();
const MAX_TRIES = 5;

export function createPackSync({ pool, log = console, load, signature, send, busy = async () => false, idleMs = 20000, maxWaitMs = 120000, sweepMs = 60000 }) {
  const timers = new Map(), running = new Map();
  const later = (id, ms) => { clearTimeout(timers.get(id)); const t = setTimeout(() => { timers.delete(id); now(id).catch(e => log.warn?.({ err: e.message, concept: id }, 'tech pack not brought up to date')); }, Math.max(0, ms)); t.unref?.(); timers.set(id, t); };

  // a saved change to the piece: its pack is behind from now (from the first change of this run of changes), and is brought up after a pause
  async function stale(id, by = null) {
    const r = await pool.query(`update lab_concepts set pack_stale_at = coalesce(pack_stale_at, now()), pack_sync = coalesce(pack_sync, '{}'::jsonb) || $2::jsonb where id = $1 and product_id is not null returning pack_stale_at`, [id, JSON.stringify({ touchedAt: iso(), by: by || null, tries: 0 })]);
    if (!r.rowCount) return false; // no tech pack yet: nothing to keep up
    const waited = Date.now() - new Date(r.rows[0].pack_stale_at).getTime();
    later(id, Math.min(idleMs, Math.max(0, maxWaitMs - waited)));
    return true;
  }

  async function once(id) {
    const c = await load(id); if (!c) return { ok: false, missing: true };
    if (!c.product_id || !c.pack_stale_at) return { ok: true, upToDate: true };
    if (await busy(c)) { later(id, Math.min(15000, Math.max(idleMs, 1000))); return { ok: false, busy: true }; }
    const was = c.pack_sync || {}, touched = was.touchedAt || '';
    let sig = '', sent = false;
    try {
      sig = await signature(c);
      if (sig !== was.sig) sent = Boolean(await send(c));
    } catch (e) {
      const tries = (Number(was.tries) || 0) + 1, error = String(e?.message || e).slice(0, 300);
      await pool.query(`update lab_concepts set pack_sync = coalesce(pack_sync, '{}'::jsonb) || $2::jsonb where id = $1`, [id, JSON.stringify({ error, tries, failedAt: iso() })]).catch(() => {});
      log.warn?.({ err: error, concept: id, tries }, 'the design could not be laid into its tech pack');
      if (tries < MAX_TRIES) later(id, Math.min(maxWaitMs, idleMs * 2 ** tries)); // left behind after that, until the next save
      return { ok: false, error };
    }
    // up to date, unless it was saved again while this ran: then it stays behind and goes again after the pause
    const r = await pool.query(`update lab_concepts set pack_sync = coalesce(pack_sync, '{}'::jsonb) || $2::jsonb, pack_stale_at = case when coalesce(pack_sync->>'touchedAt', '') = $3 then null else pack_stale_at end where id = $1 returning pack_stale_at`, [id, JSON.stringify({ sig, at: iso(), error: null, tries: 0 }), touched]);
    if (r.rows[0]?.pack_stale_at) later(id, idleMs);
    return { ok: true, sent, again: Boolean(r.rows[0]?.pack_stale_at) };
  }

  // bring it up to date now (the designer opens the tech pack, or sends it): one run at a time for a piece, and a call that arrives during a
  // run waits for it, then runs again if the piece was saved meanwhile
  async function now(id) {
    clearTimeout(timers.get(id)); timers.delete(id);
    const going = running.get(id);
    if (going) { await going.catch(() => {}); const c = await load(id).catch(() => null); if (!c?.pack_stale_at) return { ok: true, upToDate: true }; return now(id); }
    const p = once(id).finally(() => { if (running.get(id) === p) running.delete(id); });
    running.set(id, p); return p;
  }

  async function status(id) {
    const c = await load(id); if (!c) return null;
    const s = c.pack_sync || {};
    return { hasPack: Boolean(c.product_id), behind: Boolean(c.product_id && c.pack_stale_at), working: running.has(id), at: s.at || null, error: (Number(s.tries) || 0) >= 1 && s.error ? s.error : null };
  }

  // packs left behind longer than the pause with no timer of this process on them: a restart, or a second server
  async function sweep() {
    const r = await pool.query(`select id from lab_concepts where product_id is not null and pack_stale_at is not null and pack_stale_at < now() - ($1::int * interval '1 millisecond') and coalesce((pack_sync->>'tries')::int, 0) < $2 order by pack_stale_at limit 8`, [idleMs, MAX_TRIES]).catch(() => ({ rows: [] }));
    for (const { id } of r.rows) if (!timers.has(id) && !running.has(id)) later(id, 0);
    return r.rows.length;
  }
  const tick = sweepMs > 0 ? setInterval(() => { sweep().catch(() => {}); }, sweepMs) : null; tick?.unref?.();
  const stop = () => { if (tick) clearInterval(tick); for (const t of timers.values()) clearTimeout(t); timers.clear(); };

  return { stale, now, status, sweep, stop };
}
