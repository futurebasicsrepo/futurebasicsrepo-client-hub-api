// Clears out the pack pictures nothing refers to any more.
//
// Pictures are kept once each in pack_blobs and referred to from JSON as "fbblob:<sha256>" (see src/pack-blobs.js). A design that changes leaves its old flats,
// renderings and artwork behind: the pack's draft is rewritten on every change, and since the pack follows the design by itself that is often. Published versions
// keep their own pictures for good, so only pictures no draft, published pack, version or any other row refers to are taken.
//
// What makes it safe:
//   1. Mark. Every reference in the database is read in one transaction on one snapshot (repeatable read): every json, jsonb, text and varchar column of every
//      table, not only the pack tables, because the picture layer works on any query. If one column cannot be read, nothing is taken.
//   2. Grace. A picture is only taken when no write has used it for `graceDays` (a week). Every write that uses a picture marks it as seen first, so a picture
//      a row is about to refer to, or was copied from a row that had it at the snapshot, is never old enough. The check is made again at the moment it is taken.
//   3. Trash. A taken picture moves to pack_blobs_trash and stays `trashDays` (a month). A read that finds a picture missing puts it back from there, and every
//      sweep puts back any picture in the trash that something refers to again, before the trash is emptied of what is a month old.
//   4. One at a time: an advisory lock, so two servers never sweep together.
//
// connect() gives a connection of its own, without the picture layer. onTaken(hashes) hears what was taken (this process then forgets it had them).
import { TOUCH_MS } from './pack-blobs.js';

const LOCK_KEY = 7205011; // pg advisory lock: one sweep at a time across every server
const DAY = 86400000;
const ident = s => `"${String(s).replace(/"/g, '""')}"`;
export const MIN_GRACE_DAYS = Math.ceil((2 * TOUCH_MS) / DAY);

export async function sweepPackPictures({ connect, graceDays = 7, trashDays = 30, batch = 100, pauseMs = 20, dry = false, log = console, onTaken = null } = {}) {
  graceDays = Math.max(MIN_GRACE_DAYS, Number(graceDays) || 7); trashDays = Math.max(1, Number(trashDays) || 30);
  const out = { dry, graceDays, trashDays, tables: 0, columns: 0, referenced: 0, referencedFrom: {}, pictures: 0, bytes: 0, unreferenced: 0, unreferencedBytes: 0, unused: 0, unusedBytes: 0, trashed: 0, trashedBytes: 0, restored: 0, purged: 0, purgedBytes: 0, inTrash: 0, inTrashBytes: 0 };
  const client = await connect();
  let locked = false;
  try {
    locked = (await client.query('select pg_try_advisory_lock($1) ok', [LOCK_KEY])).rows[0].ok;
    if (!locked) return { ...out, skipped: 'another sweep is running' };

    // 1. mark: every reference, and the pictures old enough to be taken, on one snapshot
    const refs = new Set(); let old, binned;
    await client.query('begin transaction isolation level repeatable read read only');
    try {
      const cols = (await client.query(`
        select c.table_name t, c.column_name c, c.data_type in ('text','character varying') plain
          from information_schema.columns c join information_schema.tables t on t.table_schema=c.table_schema and t.table_name=c.table_name
         where c.table_schema = current_schema() and t.table_type='BASE TABLE' and c.table_name not in ('pack_blobs','pack_blobs_trash')
           and (c.data_type in ('json','jsonb','text','character varying') or (c.data_type='ARRAY' and c.udt_name in ('_json','_jsonb','_text','_varchar')))
         order by 1,2`)).rows;
      // one pass over each table (its columns taken forty at a time), not one per column. fbx, fbm: names no column of ours has (a clash is an error, and an error takes nothing)
      const byTable = new Map(); for (const col of cols) byTable.set(col.t, [...(byTable.get(col.t) || []), col]);
      for (const [t, list] of byTable) {
        const here = new Set(); // the pictures this table refers to (referencedFrom: table → how many, for the tables that refer to any)
        for (let i = 0; i < list.length; i += 40) {
          const part = list.slice(i, i + 40).map(({ c, plain }) => {
            const col = `fbx.${ident(c)}`, txt = `${col}::text`;
            // a plain text column that holds a picture itself (a data URL) cannot hold a reference: skipped by its first bytes, without reading megabytes of it
            return { txt, has: plain ? `(case when left(${col}, 5) = 'data:' then false else ${col} like '%fbblob:%' end)` : `(${txt} like '%fbblob:%')` };
          });
          const r = await client.query(`select distinct (fbm.r)[1] h from ${ident(t)} fbx,
            regexp_matches(concat_ws(' ', ${part.map(x => `case when ${x.has} then ${x.txt} end`).join(', ')}), 'fbblob:([0-9a-f]{64})', 'g') as fbm(r)
            where ${part.map(x => x.has).join(' or ')}`);
          for (const row of r.rows) { refs.add(row.h); here.add(row.h); }
        }
        if (here.size) out.referencedFrom[t] = here.size;
        out.tables++; out.columns += list.length;
      }
      const all = (await client.query(`select count(*)::int n, coalesce(sum(size),0)::bigint bytes from pack_blobs`)).rows[0];
      out.pictures = all.n; out.bytes = Number(all.bytes);
      const idle = (await client.query(`select count(*)::int n, coalesce(sum(size),0)::bigint bytes from pack_blobs where hash <> all($1::text[])`, [[...refs]])).rows[0];
      out.unreferenced = idle.n; out.unreferencedBytes = Number(idle.bytes); // stored and nothing refers to it: old enough to take (unused, below) or still inside its grace
      old = (await client.query(`select hash, size from pack_blobs where seen_at < now() - make_interval(days => $1) and created_at < now() - make_interval(days => $1)`, [graceDays])).rows;
      binned = (await client.query(`select t.hash from pack_blobs_trash t where not exists (select 1 from pack_blobs b where b.hash = t.hash)`)).rows.map(r => r.hash);
      await client.query('commit');
    } catch (e) { await client.query('rollback').catch(() => {}); throw e; }
    out.referenced = refs.size;
    const take = old.filter(r => !refs.has(r.hash));
    out.unused = take.length; out.unusedBytes = take.reduce((n, r) => n + Number(r.size), 0);
    const wanted = binned.filter(h => refs.has(h)); // in the trash, and something refers to it: it should never have gone, or its reference came back
    out.restored = wanted.length;

    // 2. take: into the trash, a few at a time; "not used for a week" is asked again as each one goes, so a picture a write has just used stays
    if (!dry) {
      await client.query(`delete from pack_blobs_trash t using pack_blobs b where b.hash = t.hash`); // stored afresh since it was taken (the same picture came in again): the trash copy is spare
      if (wanted.length) {
        const r = await client.query(`with back as (delete from pack_blobs_trash where hash = any($1::text[]) returning hash,mime,kind,bytes,size,created_at),
          put as (insert into pack_blobs(hash,mime,kind,bytes,size,created_at) select hash,mime,kind,bytes,size,created_at from back on conflict (hash) do update set seen_at=now())
          select count(*)::int n from back`, [wanted]);
        out.restored = r.rows[0].n; log.error(`pack pictures put back from the trash because something refers to them: ${wanted.join(', ').slice(0, 2000)}`);
      }
      for (let i = 0; i < take.length; i += batch) {
        const r = await client.query(`
          with gone as (delete from pack_blobs where hash = any($1::text[]) and seen_at < now() - make_interval(days => $2) returning hash,mime,kind,bytes,size,created_at),
               kept as (insert into pack_blobs_trash(hash,mime,kind,bytes,size,created_at) select hash,mime,kind,bytes,size,created_at from gone
                        on conflict (hash) do update set trashed_at=now())
          select hash, size from gone`, [take.slice(i, i + batch).map(x => x.hash), graceDays]);
        out.trashed += r.rows.length; out.trashedBytes += r.rows.reduce((n, x) => n + Number(x.size), 0);
        if (onTaken && r.rows.length) try { onTaken(r.rows.map(x => x.hash)); } catch { /* only this process's memory of them */ }
        if (pauseMs) await new Promise(done => setTimeout(done, pauseMs));
      }
      // 3. the trash is emptied of what has been there a month
      const p = (await client.query(`with gone as (delete from pack_blobs_trash where trashed_at < now() - make_interval(days => $1) returning size) select count(*)::int n, coalesce(sum(size),0)::bigint bytes from gone`, [trashDays])).rows[0];
      out.purged = p.n; out.purgedBytes = Number(p.bytes);
    }
    const tr = (await client.query(`select count(*)::int n, coalesce(sum(size),0)::bigint bytes from pack_blobs_trash`)).rows[0];
    out.inTrash = tr.n; out.inTrashBytes = Number(tr.bytes);
    return out;
  } finally {
    if (locked) await client.query('select pg_advisory_unlock($1)', [LOCK_KEY]).catch(e => log.error(`pack picture sweep lock not released: ${e.message}`));
    client.release();
  }
}

// One line for the server log: what a run took, emptied and put back, in rows and bytes. Room is only freed when the trash is emptied.
const mb = n => `${(Number(n || 0) / 1048576).toFixed(1)} MB`;
export function sweepSummary(r = {}) {
  if (r.skipped) return `pack picture clean-up skipped: ${r.skipped}`;
  if (r.dry) return `pack picture clean-up (dry run, nothing taken): ${r.pictures} stored (${mb(r.bytes)}), ${r.referenced} in use, ${r.unused} ready to take (${mb(r.unusedBytes)})`;
  return `pack picture clean-up: ${r.trashed} taken into the trash (${mb(r.trashedBytes)}), ${r.purged} deleted for good (${mb(r.purgedBytes)} freed), ${r.restored} put back; ${r.pictures} stored (${mb(r.bytes)}), ${r.referenced} in use, ${r.inTrash} in the trash (${mb(r.inTrashBytes)})`;
}
