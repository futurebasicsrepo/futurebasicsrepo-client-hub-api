// Pictures kept out of the pack JSON. A pack holds sketches, callout photos, renderings and artwork as base64 data URLs; a pack with forty callout photos was megabytes
// of JSON, rewritten whole on every autosave and copied again into every published version. Here each big picture is stored once, keyed by the hash of its bytes
// (pack_blobs), and the JSON holds a short reference in its place:  "fbblob:<sha256>".
//
// A picture nothing refers to any more is cleared out later by the sweep (src/pack-blob-sweep.js). Two things here keep that safe:
//   - every write that uses a picture marks it as seen (pack_blobs.seen_at), at most once a day per picture per process, and the sweep only takes pictures
//     nobody has used for a week: a picture a write is about to refer to is never taken;
//   - a picture the sweep took is kept in pack_blobs_trash for a month, and a read that finds one missing puts it back from there.
//
// This is a layer at the database boundary, so the rest of the service does not change:
//   - writing: any plain-object query parameter has its big data URLs swapped for references (the bytes are stored first, once, however often they appear);
//   - reading: any json/jsonb column in a result has its references swapped back into the exact data URL that went in.
// The PDF, the check, the studio, the files folder and the loop read packs through the same queries as before and see the same strings.
//
// Exactness: the data URL is rebuilt byte-for-byte. A picture whose base64 does not survive decode and re-encode unchanged (odd padding, line breaks) is stored as the
// original text instead, so what is read back is always what was written.
import { createHash } from 'node:crypto';

export const BLOB_MIN_CHARS = 2000; // smaller data URLs (icons, swatches) stay where they are
export const TOUCH_MS = 24 * 3600 * 1000; // how long a process trusts that it marked a picture as seen. The sweep's grace must stay well above this (it enforces twice)
const REF_PREFIX = 'fbblob:';
const REF_RE = /^fbblob:([0-9a-f]{64})$/;
const B64_RE = /^[A-Za-z0-9+/]*={0,2}$/;
const MIME_RE = /^image\/[a-z0-9.+-]+$/i;
const JSON_TYPES = new Set([114, 3802, 199, 3807]); // json, jsonb, json[], jsonb[]

export const isRef = v => typeof v === 'string' && REF_RE.test(v);

// a data URL → { ref, row } to store, or null when the string is not a big picture
export function toBlob(str) {
  if (typeof str !== 'string' || str.length < BLOB_MIN_CHARS || !str.startsWith('data:image/')) return null;
  const at = str.indexOf(';base64,'); if (at < 0) return null;
  const mime = str.slice(5, at), payload = str.slice(at + 8);
  if (!MIME_RE.test(mime) || !B64_RE.test(payload)) return null;
  const decoded = Buffer.from(payload, 'base64');
  const exact = decoded.toString('base64') === payload;
  const kind = exact ? 'bin' : 'text', bytes = exact ? decoded : Buffer.from(str, 'utf8');
  const hash = createHash('sha256').update(kind).update('\0').update(mime).update('\0').update(bytes).digest('hex');
  return { ref: REF_PREFIX + hash, row: { hash, mime, kind, bytes } };
}
export const fromBlob = ({ mime, kind, bytes }) => kind === 'text' ? Buffer.from(bytes).toString('utf8') : `data:${mime};base64,${Buffer.from(bytes).toString('base64')}`;

// what a string is stored as: its reference when it would be moved out, itself otherwise (for comparing an incoming picture with a stored pack)
export const storedForm = str => toBlob(str)?.ref || str;

const plain = v => v !== null && typeof v === 'object' && !Buffer.isBuffer(v) && !(v instanceof Date);

// → a copy of value with every big data URL replaced by its reference; the bytes to store are collected into `blobs` (hash → row). Untouched branches are shared, not copied.
export function externalize(value, blobs) {
  if (typeof value === 'string') { const b = toBlob(value); if (!b) return value; blobs.set(b.row.hash, b.row); return b.ref; }
  if (Array.isArray(value)) { let out = null; for (let i = 0; i < value.length; i++) { const n = externalize(value[i], blobs); if (n !== value[i]) { out = out || value.slice(); out[i] = n; } } return out || value; }
  if (plain(value)) { let out = null; for (const k of Object.keys(value)) { const n = externalize(value[k], blobs); if (n !== value[k]) { out = out || { ...value }; out[k] = n; } } return out || value; }
  return value;
}
export function collectRefs(value, into) {
  if (typeof value === 'string') { const m = REF_RE.exec(value); if (m) into.add(m[1]); return; }
  if (Array.isArray(value)) { for (const v of value) collectRefs(v, into); return; }
  if (plain(value)) for (const k of Object.keys(value)) collectRefs(value[k], into);
}
// replaces references in place (result rows are ours to change) and returns the value
export function resolveRefs(value, get) {
  if (typeof value === 'string') { const m = REF_RE.exec(value); return m ? get(m[1]) : value; }
  if (Array.isArray(value)) { for (let i = 0; i < value.length; i++) value[i] = resolveRefs(value[i], get); return value; }
  if (plain(value)) { for (const k of Object.keys(value)) value[k] = resolveRefs(value[k], get); return value; }
  return value;
}

// The store. rawQuery(text, values) → { rows } talks to the database without this layer (so it never recurses).
export function createBlobLayer(rawQuery, { cacheBytes = 96 * 1024 * 1024, log = console, touchMs = TOUCH_MS, now = () => Date.now() } = {}) {
  const missed = new Map(); // hash → when it was last looked for in the trash and not found (so a reference that is simply broken is not looked for on every read)
  const known = new Map(), cache = new Map(); let cached = 0; // known: hash → when this process last stored it or marked it as seen (outside a transaction)
  const remember = (hash, row) => { if (cache.has(hash)) return; const size = row.bytes.length; cache.set(hash, row); cached += size; while (cached > cacheBytes && cache.size > 1) { const [h, r] = cache.entries().next().value; cache.delete(h); cached -= r.bytes.length; } };

  // q runs the query: the pool by default, or a checked-out client's own connection. A request inside a transaction must store and read its pictures on that
  // connection: asking the pool for a second one while holding locks starves it under load (every connection held, each waiting for one more).
  // A row written inside a transaction may still be rolled back, so it only counts as known once it was written outside one.
  // Every picture a write uses is either stored or, when it is there already, marked as seen: one cheap statement for all of them, and the bytes are sent only for
  // the ones the table does not have. A picture this process marked within the last day is skipped (the sweep leaves a week).
  async function save(blobs, q = rawQuery, inTx = false) {
    const t = now(), due = [...blobs.values()].filter(row => { const k = known.get(row.hash); return !(k && t - k < touchMs); }).sort((a, b) => (a.hash < b.hash ? -1 : 1));
    if (!due.length) return;
    // rows are locked in one order (by hash), so two writes that share pictures never wait on each other in a circle; one seen in the last hour is not written again
    const there = new Set((await q(`with t as (select hash, seen_at from pack_blobs where hash = any($1::text[]) order by hash for update),
      u as (update pack_blobs p set seen_at=now() from t where p.hash=t.hash and t.seen_at < now() - interval '1 hour')
      select hash from t`, [due.map(r => r.hash)])).rows.map(r => r.hash));
    for (const row of due) {
      if (!there.has(row.hash)) await q(`insert into pack_blobs(hash,mime,kind,bytes,size) values($1,$2,$3,$4,$5) on conflict (hash) do update set seen_at=now()`, [row.hash, row.mime, row.kind, row.bytes, row.bytes.length]);
      if (!inTx) known.set(row.hash, t);
      remember(row.hash, row);
    }
  }
  async function load(hashes, q = rawQuery) {
    const out = new Map(), missing = [];
    for (const h of hashes) { const c = cache.get(h); if (c) out.set(h, c); else missing.push(h); }
    if (missing.length) {
      const r = await q(`select hash,mime,kind,bytes from pack_blobs where hash = any($1::text[])`, [missing]);
      for (const row of r.rows) { out.set(row.hash, row); remember(row.hash, row); } // read, not marked as seen: a row that still refers to it is what keeps it
      const t = now(), lost = missing.filter(h => !out.has(h) && !(t - (missed.get(h) || 0) < 5 * 60 * 1000));
      if (lost.length) {
        for (const row of await restore(lost, q)) { out.set(row.hash, row); remember(row.hash, row); }
        if (missed.size > 5000) missed.clear();
        for (const h of lost) if (!out.has(h)) missed.set(h, t);
      }
    }
    return out;
  }
  // A picture a row refers to is not in pack_blobs: if the sweep took it, it is still in the trash, and goes back where it was. This should never run; it is logged loudly when it does.
  async function restore(hashes, q = rawQuery) {
    try {
      const r = await q(`with back as (delete from pack_blobs_trash where hash = any($1::text[]) returning hash,mime,kind,bytes,size,created_at),
        put as (insert into pack_blobs(hash,mime,kind,bytes,size,created_at) select hash,mime,kind,bytes,size,created_at from back on conflict (hash) do nothing)
        select hash,mime,kind,bytes from back`, [hashes]);
      for (const row of r.rows) log.error(`pack picture ${row.hash} was in the trash while a pack still referred to it: put back`);
      return r.rows;
    } catch (e) { log.error(`pack pictures not looked for in the trash: ${e.message}`); return []; }
  }

  // the parameters of a query, with big pictures swapped for references (bytes stored first). Plain objects are looked at; a string is looked at only when the query itself
  // casts that placeholder to json/jsonb ($6::jsonb), because that is the one case where it is certain the text is JSON going into a column that is read back through this layer.
  async function prepareParams(values, text = '', q = rawQuery, inTx = false) {
    if (!Array.isArray(values)) return values;
    let blobs = null, out = values, casts = null;
    const jsonCast = i => { if (!casts) casts = new Set([...String(text).matchAll(/\$(\d+)\s*::\s*jsonb?\b/gi)].map(m => Number(m[1]) - 1)); return casts.has(i); };
    for (let i = 0; i < values.length; i++) {
      const p = values[i]; let n = p;
      if (typeof p === 'string') {
        if (p.length < BLOB_MIN_CHARS || !(p[0] === '{' || p[0] === '[') || !p.includes('data:image/') || !jsonCast(i)) continue;
        let parsed; try { parsed = JSON.parse(p); } catch { continue; }
        blobs = blobs || new Map(); const e = externalize(parsed, blobs); if (e === parsed) continue; n = JSON.stringify(e);
      } else {
        if (!plain(p) || Array.isArray(p)) continue; // a JS array is a Postgres array literal, not JSON
        blobs = blobs || new Map(); n = externalize(p, blobs);
      }
      if (n !== p) { if (out === values) out = values.slice(); out[i] = n; }
    }
    if (blobs && blobs.size) await save(blobs, q, inTx);
    return out;
  }
  // json/jsonb columns of a result, references swapped back into the data URLs they stand for
  async function hydrate(res, q = rawQuery) {
    for (const r of Array.isArray(res) ? res : [res]) {
      if (!r || !r.rows || !r.rows.length || !r.fields) continue;
      const cols = r.fields.map((f, i) => [f.name, i, JSON_TYPES.has(f.dataTypeID)]).filter(c => c[2]);
      if (!cols.length) continue;
      const cell = (row, c) => Array.isArray(row) ? row[c[1]] : row[c[0]], set = (row, c, v) => { if (Array.isArray(row)) row[c[1]] = v; else row[c[0]] = v; };
      const refs = new Set();
      for (const row of r.rows) for (const c of cols) { const v = cell(row, c); if (v !== null && typeof v === 'object') collectRefs(v, refs); }
      if (!refs.size) continue;
      const got = await load([...refs], q);
      const get = h => { const b = got.get(h); if (b) return fromBlob(b); log.error(`pack picture ${h} is missing from pack_blobs`); return REF_PREFIX + h; };
      for (const row of r.rows) for (const c of cols) { const v = cell(row, c); if (v !== null && typeof v === 'object') set(row, c, resolveRefs(v, get)); }
    }
    return res;
  }
  // wraps a query function (pool.query or client.query) so parameters go in externalized and results come back hydrated.
  // For a checked-out client, pass { own: true }: its pictures are stored and read on that same connection (see save).
  function wrap(run, { own = false } = {}) {
    let inTx = false;
    const q = own ? (text, values) => run(text, values) : rawQuery;
    return async function (...args) {
      if (typeof args[args.length - 1] === 'function') return run(...args); // callback style: not used by this service, left alone
      const first = args[0], text = typeof first === 'string' ? first : first && typeof first.text === 'string' ? first.text : '';
      if (own) { const w = /^\s*(begin|start\s+transaction|commit|end|rollback|abort)\b/i.exec(text); if (w && !/^rollback\s+to\b/i.test(text.trim())) inTx = /^(begin|start)/i.test(w[1]); }
      if (first && typeof first === 'object' && !Array.isArray(first) && typeof first.text === 'string') args[0] = { ...first, values: await prepareParams(first.values, first.text, q, own && inTx) };
      else if (args.length > 1) args[1] = await prepareParams(args[1], text, q, own && inTx);
      return hydrate(await run(...args), q);
    };
  }
  // the sweep took these: this process stops trusting that they are there, and stops answering for them from memory (so a read that still wants one finds it in the trash)
  function forget(hashes) { for (const h of hashes) { known.delete(h); missed.delete(h); const c = cache.get(h); if (c) { cache.delete(h); cached -= c.bytes.length; } } }
  return { wrap, prepareParams, hydrate, save, load, restore, forget, stats: () => ({ cachedBytes: cached, cachedPictures: cache.size, known: known.size }) };
}
