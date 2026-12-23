// What a room tells the line planner itself (the reading is in src/lab-signals.js): its calendar of pop-ups, events, drops and wholesale dates,
// and what customers asked for and could not get. A client sees and changes only their own room's; staff name the room (?client=<id>), or none
// for Future Basics' own. Demand is kept as counts a product or a search: no name, email or phone number is read from a file.
//   GET    /v1/lab/calendar?client=        the room's dates, with what is coming first
//   POST   /v1/lab/calendar                { name, kind, city, startsOn, endsOn, expected, note, client }
//   PUT    /v1/lab/calendar/:id            the same fields
//   DELETE /v1/lab/calendar/:id
//   GET    /v1/lab/demand?client=          what is most wanted and what was searched for, and each file or entry it came from
//   POST   /v1/lab/demand                  { label, count, kind, client }: one signal, by hand
//   POST   /v1/lab/demand/upload           { text, name, kind, client }: a CSV of sign-ups, requests or searches
//   DELETE /v1/lab/demand/batches/:id      takes one file or entry back out
import { randomUUID } from 'node:crypto';
import { pieceArt } from './lab-plan-art.js';
import { categoryOf } from './lab-sales.js';
import { EVENT_KINDS, cleanEvent, calendarRead, DEMAND_KINDS, DEMAND_KIND_IDS, parseDemandCsv, demandRead } from './lab-signals.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const clip = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const day = d => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d || '').slice(0, 10));
export const MAX_EVENTS = 200;

// the room's dates and its demand, as src/lab-signals.js reads them (also used when the assistant drafts a plan)
export async function roomCalendar(pool, clientId, today) {
  const rows = (await pool.query(`select * from lab_plan_events where client_id is not distinct from $1 order by starts_on`, [clientId || null])).rows;
  return calendarRead(rows.map(r => ({ id: r.id, name: r.name, kind: r.kind, city: r.city, startsOn: day(r.starts_on), endsOn: day(r.ends_on || r.starts_on), expected: r.expected, note: r.note })), { today });
}
export async function roomDemand(pool, clientId) {
  const rows = (await pool.query(`select kind, label, category, count from lab_demand where client_id is not distinct from $1`, [clientId || null])).rows;
  return rows.length ? demandRead(rows) : null;
}

export function registerLabSignalRoutes(app, { pool, authenticate, adminOnly, lab = null, now = () => new Date() }) {
  const pre = [authenticate, adminOnly], bad = (reply, error, code = 422) => reply.code(code).send({ error });
  const own = req => lab?.scope?.(req) || null;
  const actorOf = req => (UUID.test(String(req.auth?.sub || '')) ? req.auth.sub : null);
  const roomOf = (req, named) => { const mine = own(req); if (mine) return mine; const v = String(named ?? req.query?.client ?? ''); return UUID.test(v) ? v : null; };
  const today = () => now().toISOString().slice(0, 10);

  // ---- the calendar ----
  const calendar = async clientId => ({ kinds: EVENT_KINDS, ...(await roomCalendar(pool, clientId, today())) });
  // a row a client names must be its own; staff reach any
  const eventOf = async (req, id) => (UUID.test(String(id)) ? (await pool.query(`select id, client_id from lab_plan_events where id=$1 and ($2::uuid is null or client_id=$2)`, [id, own(req)])).rows[0] : null);
  app.get('/v1/lab/calendar', { preHandler: pre }, async req => calendar(roomOf(req)));
  app.post('/v1/lab/calendar', { preHandler: pre }, async (req, reply) => {
    const e = cleanEvent(req.body); if (e.error) return bad(reply, e.error);
    const clientId = roomOf(req, req.body?.client);
    if (Number((await pool.query(`select count(*) n from lab_plan_events where client_id is not distinct from $1`, [clientId])).rows[0].n) >= MAX_EVENTS) return bad(reply, `A room keeps up to ${MAX_EVENTS} dates. Remove some that have passed.`, 409);
    await pool.query(`insert into lab_plan_events(client_id,name,kind,city,starts_on,ends_on,expected,note,created_by) values($1,$2,$3,$4,$5,$6,$7,$8,$9)`, [clientId, e.name, e.kind, e.city, e.startsOn, e.endsOn, e.expected, e.note, actorOf(req)]);
    return reply.code(201).send(await calendar(clientId));
  });
  app.put('/v1/lab/calendar/:id', { preHandler: pre }, async (req, reply) => {
    const row = await eventOf(req, req.params.id); if (!row) return bad(reply, 'Not found', 404);
    const e = cleanEvent(req.body); if (e.error) return bad(reply, e.error);
    await pool.query(`update lab_plan_events set name=$2, kind=$3, city=$4, starts_on=$5, ends_on=$6, expected=$7, note=$8, updated_at=now() where id=$1`, [row.id, e.name, e.kind, e.city, e.startsOn, e.endsOn, e.expected, e.note]);
    return calendar(row.client_id || null);
  });
  app.delete('/v1/lab/calendar/:id', { preHandler: pre }, async (req, reply) => {
    const row = await eventOf(req, req.params.id); if (!row) return bad(reply, 'Not found', 404);
    await pool.query('delete from lab_plan_events where id=$1', [row.id]);
    return calendar(row.client_id || null);
  });

  // ---- demand ----
  const withArt = read => (read ? { ...read, wanted: read.wanted.map(e => ({ ...e, art: pieceArt({ name: e.label, category: e.category }) })) } : null);
  async function demand(clientId) {
    const [batches, read] = await Promise.all([
      pool.query(`select batch, max(batch_label) label, max(kind) kind, sum(count)::int count, count(*)::int rows, min(created_at) created_at from lab_demand where client_id is not distinct from $1 group by batch order by min(created_at) desc`, [clientId]),
      roomDemand(pool, clientId)]);
    return { kinds: DEMAND_KINDS, batches: batches.rows.map(b => ({ id: b.batch, label: b.label, kind: b.kind, count: b.count, rows: b.rows, createdAt: b.created_at })), read: withArt(read) };
  }
  async function keep(clientId, kind, label, rows, by) {
    const batch = randomUUID();
    for (let i = 0; i < rows.length; i += 1000) { const part = rows.slice(i, i + 1000);
      await pool.query(`insert into lab_demand(batch,batch_label,client_id,kind,label,category,count,created_by) select $1,$2,$3,$4,l,c,n,$8 from unnest($5::text[],$6::text[],$7::int[]) as t(l,c,n)`,
        [batch, label, clientId, kind, part.map(r => r.label), part.map(r => r.category || 'other'), part.map(r => r.count), by]); }
    return batch;
  }
  app.get('/v1/lab/demand', { preHandler: pre }, async req => demand(roomOf(req)));
  app.post('/v1/lab/demand', { preHandler: pre }, async (req, reply) => {
    const b = req.body || {}, label = clip(b.label, 140), count = Math.round(Number(b.count)), kind = DEMAND_KIND_IDS.includes(b.kind) ? b.kind : 'request';
    if (!label) return bad(reply, 'Say what was asked for.');
    if (/@/.test(label)) return bad(reply, 'Name the product or the search, not a person.');
    if (!(count >= 1 && count <= 1_000_000)) return bad(reply, 'Give a number of people, 1 or more.');
    const clientId = roomOf(req, b.client);
    await keep(clientId, kind, 'Added by hand', [{ label: kind === 'search' ? label.toLowerCase() : label, category: categoryOf(label), count }], actorOf(req));
    return reply.code(201).send(await demand(clientId));
  });
  app.post('/v1/lab/demand/upload', { preHandler: pre, bodyLimit: 25_000_000 }, async (req, reply) => {
    const b = req.body || {}, text = typeof b.text === 'string' ? b.text : '';
    if (!text.trim()) return bad(reply, 'Choose a CSV file first.');
    if (/^PK/.test(text.slice(0, 4).replace(/^\uFFFD/, ''))) return bad(reply, 'That is an Excel workbook. Save it as CSV (File, Save as, CSV) and upload that.');
    const out = parseDemandCsv(text, { kind: DEMAND_KIND_IDS.includes(b.kind) ? b.kind : '', name: clip(b.name, 120) });
    if (!out.ok) return bad(reply, out.error);
    const clientId = roomOf(req, b.client), batch = await keep(clientId, out.kind, clip(b.name, 120) || 'Demand file', out.rows, actorOf(req));
    return reply.code(201).send({ added: { id: batch, kind: out.kind, rows: out.rows.length, count: out.rows.reduce((n, r) => n + r.count, 0), read: out.read, skipped: out.skipped, cut: out.cut, columns: out.columns }, ...(await demand(clientId)) });
  });
  app.delete('/v1/lab/demand/batches/:id', { preHandler: pre }, async (req, reply) => {
    if (!UUID.test(req.params.id)) return bad(reply, 'Not found', 404);
    const r = await pool.query(`delete from lab_demand where batch=$1 and ($2::uuid is null or client_id=$2) returning client_id`, [req.params.id, own(req)]);
    if (!r.rows.length) return bad(reply, 'Not found', 404);
    return demand(r.rows[0].client_id || null);
  });
}
