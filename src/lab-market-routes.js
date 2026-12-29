// Demand from public sources, for the line planner (the reading is in src/lab-market.js). A client sees and changes only their own room's;
// staff name the room (?client=<id>), or none for Future Basics' own.
//   GET    /v1/lab/market?client=          the room's signals (rising, falling, steady), each with its source, and the reads they came from
//   POST   /v1/lab/market/read             { terms, client }: the assistant searches public sources; answers at once and works in the background
//   POST   /v1/lab/market/trends           { text, name, client }: a Google Trends export (CSV)
//   DELETE /v1/lab/market/reads/:id        takes one read or export back out
// What goes to the assistant is the room's categories and the searches its customers made: never a customer, a product name or a figure of the room's.
import { providerReady } from './intel-llm.js';
import { categoryLabel } from './lab.js';
import { roomSalesRead } from './lab-sales-routes.js';
import { roomDemand } from './lab-signals-routes.js';
import { parseTrendsCsv, trendSignal, readMarket as realRead, cleanMarket, marketRead } from './lab-market.js';
import { createLabLimits, onFreePlan } from './lab-limits.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const clip = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
export const STALE_MS = 12 * 60 * 1000; // a read still "running" after this was cut off (a restart): it is shown as failed

// the room's signals, as src/lab-market.js reads them (also used when the assistant drafts a plan)
export async function roomMarket(pool, clientId) {
  const rows = (await pool.query(`select s.* from lab_market_signals s join lab_market_reads r on r.id=s.read_id where s.client_id is not distinct from $1 and r.status='done' order by r.created_at desc, s.id`, [clientId || null])).rows;
  // a term read more than once: the newest read of it is the one that counts
  const seen = new Set(), live = []; for (const r of rows) { const k = `${r.term.toLowerCase()}|${r.source_name}`; if (seen.has(k)) continue; seen.add(k); live.push({ term: r.term, category: r.category, direction: r.direction, changePct: r.change_pct == null ? null : Number(r.change_pct), what: r.what, sourceName: r.source_name, sourceUrl: r.source_url, published: r.published, kind: r.kind, peak: r.peak }); }
  return marketRead(live);
}

export function registerLabMarketRoutes(app, { pool, authenticate, adminOnly, lab = null, env = process.env, readImpl = realRead, log = console }) {
  const pre = [authenticate, adminOnly], bad = (reply, error, code = 422) => reply.code(code).send({ error });
  const own = req => lab?.scope?.(req) || null;
  const actorOf = req => (UUID.test(String(req.auth?.sub || '')) ? req.auth.sub : null);
  const roomOf = (req, named) => { const mine = own(req); if (mine) return mine; const v = String(named ?? req.query?.client ?? ''); return UUID.test(v) ? v : null; };
  const limits = createLabLimits({ env, lab }), cap = () => limits.cap('LAB_DAILY_MARKET');
  // What each running read is doing right now, for the page waiting on it: the search it is on or the page it is opening, and how many of
  // each so far. Kept in memory on the machine doing the read and dropped when it ends; the read itself is saved in the tables either way,
  // so a page that finds no note here (another machine, a restart) still shows the time so far and that it is running.
  const going = new Map();

  async function state(clientId) {
    await pool.query(`update lab_market_reads set status='failed', note='It was cut off before it finished. Run it again.', finished_at=now() where status='running' and created_at < now() - ($1 || ' milliseconds')::interval`, [String(STALE_MS)]);
    const [reads, read] = await Promise.all([
      pool.query(`select r.*, (select count(*)::int from lab_market_signals s where s.read_id=r.id) signals, greatest(0, extract(epoch from now() - r.created_at))::int age from lab_market_reads r where r.client_id is not distinct from $1 order by r.created_at desc limit 20`, [clientId]),
      roomMarket(pool, clientId)]);
    const now = reads.rows.find(r => r.status === 'running'), note = now ? going.get(now.id) : null;
    return { ready: providerReady('anthropic', env), running: !!now, read,
      // the read in progress: how long it has been going, and what it is on when this machine knows
      progress: now ? { id: now.id, seconds: now.age, label: note?.label || '', searches: note?.searches || 0, pages: note?.pages || 0 } : null,
      reads: reads.rows.map(r => ({ id: r.id, source: r.source, label: r.label, status: r.status, note: r.note, summary: r.summary, signals: r.signals, createdAt: r.created_at, finishedAt: r.finished_at })) };
  }
  // what the room's own data says to look for: the categories it sells and is asked for, and what its customers searched for and did not find
  async function subject(clientId, extra) {
    const [sold, asked] = await Promise.all([roomSalesRead(pool, clientId).catch(() => null), roomDemand(pool, clientId).catch(() => null)]);
    const cats = [...new Set([...(sold?.categories || []).slice(0, 6).map(c => c.id), ...(asked?.categories || []).map(c => c.id)])].filter(c => c && c !== 'other').slice(0, 8).map(categoryLabel);
    const terms = [...new Set([...String(extra || '').split(/[,;\n]/).map(t => clip(t, 60)), ...(asked?.searches || []).slice(0, 6).map(s => s.label)].filter(t => t && !/@/.test(t)))].slice(0, 12);
    return { categories: cats, terms };
  }
  async function keepSignals(readId, clientId, signals) {
    if (!signals.length) return;
    await pool.query(`insert into lab_market_signals(read_id,client_id,term,category,direction,change_pct,what,source_name,source_url,published,kind,peak) select $1,$2,* from unnest($3::text[],$4::text[],$5::text[],$6::numeric[],$7::text[],$8::text[],$9::text[],$10::text[],$11::text[],$12::text[])`,
      [readId, clientId, signals.map(s => s.term), signals.map(s => s.category || 'other'), signals.map(s => s.direction), signals.map(s => s.changePct), signals.map(s => s.what), signals.map(s => s.sourceName), signals.map(s => s.sourceUrl), signals.map(s => s.published || ''), signals.map(s => s.kind || 'press'), signals.map(s => s.peak || '')]);
  }

  app.get('/v1/lab/market', { preHandler: pre }, async req => state(roomOf(req)));

  app.post('/v1/lab/market/read', { preHandler: pre }, async (req, reply) => {
    const b = req.body || {}, clientId = roomOf(req, b.client);
    if (!providerReady('anthropic', env)) return bad(reply, 'Claude is not connected (the service needs ANTHROPIC_API_KEY)', 503);
    if ((await pool.query(`select 1 from lab_market_reads where client_id is not distinct from $1 and status='running' and created_at > now() - ($2 || ' milliseconds')::interval`, [clientId, String(STALE_MS)])).rowCount) return bad(reply, 'A market read is already running for this room.', 409);
    const readToday = async (where, v = []) => Number((await pool.query(`select count(*)::int n from lab_market_reads r where r.source='web' and r.status<>'failed' and r.created_at > now() - interval '24 hours' and ${where}`, v)).rows[0].n), room = () => readToday('r.client_id is not distinct from $1', [clientId]);
    if (limits.onPlan(req)) { const over = await limits.words(req, 'LAB_DAILY_MARKET', { room, free: () => readToday(onFreePlan('r.client_id')) }); if (over) return bad(reply, over, 429); }
    const n = cap(); if (n >= 0 && await room() >= n) return bad(reply, `This room has had its ${n} market reads for today. The signals it has stay; read again tomorrow.`, 429);
    const sub = await subject(clientId, b.terms);
    if (!sub.categories.length && !sub.terms.length) return bad(reply, 'Say what to look at (a few products or searches), or add sales or demand first so the read knows the room\'s categories.');
    const row = (await pool.query(`insert into lab_market_reads(client_id,source,label,status,terms,created_by) values($1,'web',$2,'running',$3,$4) returning id`, [clientId, clip([...sub.categories, ...sub.terms].join(', '), 200), JSON.stringify(sub), actorOf(req)])).rows[0];
    // the read takes a minute or two: it is answered now and finished in the background, and the page asks again until it is done
    (async () => {
      const tell = st => { const was = going.get(row.id) || {}; going.set(row.id, { label: clip(st?.label, 140) || was.label || '', searches: Number(st?.searches ?? was.searches) || 0, pages: Number(st?.pages ?? was.pages) || 0 }); };
      tell({ label: 'Working out what to look for' });
      try {
        const raw = await readImpl({ ...sub, onStep: tell });
        tell({ label: 'Checking each line against the page it came from' });
        const { signals, dropped } = cleanMarket(raw);
        await keepSignals(row.id, clientId, signals);
        await pool.query(`update lab_market_reads set status='done', summary=$2, note=$3, finished_at=now() where id=$1`, [row.id, clip(raw.summary, 600), clip([signals.length ? `${signals.length} signal${signals.length === 1 ? '' : 's'} from ${new Set(signals.map(s => s.sourceName)).size} source${new Set(signals.map(s => s.sourceName)).size === 1 ? '' : 's'}` : 'nothing with a source it could show was found', dropped ? `${dropped} left out (no source that was opened, or too old)` : '', raw.notes].filter(Boolean).join(' · '), 600)]);
      } catch (e) { log.warn?.({ err: e.message }, 'lab market read failed'); await pool.query(`update lab_market_reads set status='failed', note=$2, finished_at=now() where id=$1`, [row.id, clip(e.message, 300)]).catch(() => {}); }
      finally { going.delete(row.id); }
    })();
    return reply.code(202).send(await state(clientId));
  });

  app.post('/v1/lab/market/trends', { preHandler: pre, bodyLimit: 10_000_000 }, async (req, reply) => {
    const b = req.body || {}, text = typeof b.text === 'string' ? b.text : '';
    if (!text.trim()) return bad(reply, 'Choose the CSV that Google Trends downloaded.');
    const out = parseTrendsCsv(text); if (!out.ok) return bad(reply, out.error);
    const clientId = roomOf(req, b.client), signals = out.rows.map(trendSignal);
    const row = (await pool.query(`insert into lab_market_reads(client_id,source,label,status,note,created_by,finished_at) values($1,'trends',$2,'done',$3,$4,now()) returning id`, [clientId, clip(b.name, 120) || 'Google Trends export', `${signals.length} search${signals.length === 1 ? '' : 'es'} read${out.kind === 'related' ? ' (rising related searches)' : ''}`, actorOf(req)])).rows[0];
    await keepSignals(row.id, clientId, signals);
    return reply.code(201).send({ added: { id: row.id, kind: out.kind, signals: signals.length }, ...(await state(clientId)) });
  });

  app.delete('/v1/lab/market/reads/:id', { preHandler: pre }, async (req, reply) => {
    if (!UUID.test(req.params.id)) return bad(reply, 'Not found', 404);
    const r = await pool.query(`delete from lab_market_reads where id=$1 and ($2::uuid is null or client_id=$2) returning client_id`, [req.params.id, own(req)]);
    if (!r.rows.length) return bad(reply, 'Not found', 404);
    return state(r.rows[0].client_id || null);
  });
}
