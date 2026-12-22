// The tech pack keeps up with the design by itself (src/lab-pack-sync.js): a saved change marks the pack as behind, and after a pause the design
// is laid into the pack's draft once, however many saves there were.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createPackSync, packSig } from '../src/lab-pack-sync.js';

const sleep = ms => new Promise(r => setTimeout(r, ms));
// one concept row, and the three statements the module runs against it
function world({ product = 'p1', sendMs = 0, fail = 0, busyFor = 0 } = {}) {
  const row = { id: 'c1', product_id: product, pack_stale_at: null, pack_sync: {}, rev: 1 }, sends = [];
  const pool = { query: async (q, a) => {
    if (/set pack_stale_at = coalesce/.test(q)) { if (!row.product_id) return { rowCount: 0, rows: [] }; row.pack_stale_at = row.pack_stale_at || new Date(); row.pack_sync = { ...row.pack_sync, ...JSON.parse(a[1]) }; return { rowCount: 1, rows: [{ pack_stale_at: row.pack_stale_at }] }; }
    if (/pack_stale_at = case when/.test(q)) { const same = (row.pack_sync.touchedAt || '') === a[2]; row.pack_sync = { ...row.pack_sync, ...JSON.parse(a[1]) }; if (same) row.pack_stale_at = null; return { rowCount: 1, rows: [{ pack_stale_at: row.pack_stale_at }] }; }
    if (/update lab_concepts set pack_sync/.test(q)) { row.pack_sync = { ...row.pack_sync, ...JSON.parse(a[1]) }; return { rowCount: 1, rows: [] }; }
    if (/select id from lab_concepts/.test(q)) return { rows: row.product_id && row.pack_stale_at && Date.now() - row.pack_stale_at.getTime() >= a[0] && (row.pack_sync.tries || 0) < a[1] ? [{ id: row.id }] : [] };
    throw new Error('unexpected query: ' + q);
  } };
  let left = fail, busyUntil = Date.now() + busyFor;
  const sync = createPackSync({ pool, log: { warn() {} }, idleMs: 40, maxWaitMs: 140, sweepMs: 0,
    load: async id => (id === row.id ? structuredClone(row) : null), signature: async c => packSig([c.rev]),
    busy: async () => Date.now() < busyUntil,
    send: async c => { if (left > 0) { left--; throw new Error('the picture service is away'); } await sleep(sendMs); sends.push(c.rev); return { ok: true }; } });
  return { row, sends, sync, save: () => { row.rev++; return sync.stale(row.id, 'u1'); } };
}

test('a run of saves reaches the pack once, after the pause', async () => {
  const w = world();
  for (let i = 0; i < 4; i++) { assert.equal(await w.save(), true); await sleep(10); }
  assert.equal(w.sends.length, 0, 'nothing is laid in while the saves keep coming'); assert.deepEqual((await w.sync.status('c1')).behind, true);
  await sleep(120);
  assert.deepEqual(w.sends, [5], 'one send, of the design as it was last saved'); assert.equal(w.row.pack_stale_at, null);
  const st = await w.sync.status('c1'); assert.equal(st.behind, false); assert.ok(st.at); assert.equal(st.error, null); assert.equal(w.row.pack_sync.by, 'u1');
  w.sync.stop();
});

test('saves that never pause still reach the pack: it is not left behind longer than the longest wait', async () => {
  const w = world(); const t0 = Date.now();
  while (Date.now() - t0 < 260) { await w.save(); await sleep(15); }
  assert.ok(w.sends.length >= 1, 'it went while the saves were still coming'); await sleep(120); assert.equal(w.row.pack_stale_at, null);
  w.sync.stop();
});

test('a save that changed nothing the pack takes is not laid in again, and a piece with no pack is left alone', async () => {
  const w = world(); await w.save(); await sleep(100); assert.equal(w.sends.length, 1);
  await w.sync.stale('c1'); await sleep(100); // marked again with the same design (a comment, a share link)
  assert.equal(w.sends.length, 1, 'the signature is the same: no second send'); assert.equal(w.row.pack_stale_at, null);
  const none = world({ product: null }); assert.equal(await none.save(), false); await sleep(80); assert.equal(none.sends.length, 0); assert.equal((await none.sync.status('c1')).hasPack, false);
  w.sync.stop(); none.sync.stop();
});

test('saved again while the design is being laid in: it goes again, with the newer design', async () => {
  const w = world({ sendMs: 60 }); await w.save(); await sleep(60); // the first send is under way
  await w.save(); await sleep(260);
  assert.deepEqual(w.sends, [2, 3]); assert.equal(w.row.pack_stale_at, null);
  w.sync.stop();
});

test('now() brings it up to date at once, and waits for a run already going', async () => {
  const w = world({ sendMs: 30 }); await w.save();
  const r = await w.sync.now('c1'); assert.equal(r.ok, true); assert.equal(r.sent, true); assert.deepEqual(w.sends, [2]); assert.equal(w.row.pack_stale_at, null);
  await w.save(); const [a, b] = await Promise.all([w.sync.now('c1'), w.sync.now('c1')]); assert.ok(a.ok && b.ok); assert.deepEqual(w.sends, [2, 3], 'two callers, one send');
  assert.deepEqual(await w.sync.now('c1'), { ok: true, upToDate: true });
  w.sync.stop();
});

test('a send that fails is tried again, says so meanwhile, and waits while the pack is being drafted', async () => {
  const w = world({ fail: 1 }); await w.save(); await sleep(70);
  const st = await w.sync.status('c1'); assert.equal(st.behind, true); assert.match(st.error, /picture service is away/); assert.equal(w.sends.length, 0);
  await sleep(200); assert.equal(w.sends.length, 1, 'the second try went'); assert.equal((await w.sync.status('c1')).error, null); assert.equal(w.row.pack_stale_at, null);
  const b = world({ busyFor: 90 }); await b.save(); await sleep(70); assert.equal(b.sends.length, 0, 'the assistant is drafting the pack: the design waits');
  b.sync.stop(); assert.equal(await b.sync.sweep(), 1, 'and the sweep finds a pack left behind (a restart)'); await sleep(1100); assert.equal(b.sends.length, 1);
  w.sync.stop(); b.sync.stop();
});
