// The pack picture clean-up (src/pack-blob-sweep.js) against a real Postgres: the whole schema, the real picture layer, the real sweep.
// A picture that is taken while a pack refers to it is a broken picture in front of a factory, so each rule that keeps one is checked here.
//
// Needs Postgres. It makes a database of its own and drops it at the end.
//   TEST_DATABASE_URL set (CI does): that server is used, and the tests fail if it cannot be reached.
//   not set: postgres://postgres:postgres@localhost:5432 is tried (the journeys' default), and the tests are skipped when nothing answers.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { toBlob } from '../src/pack-blobs.js';
import { sweepPackPictures as sweepWith, sweepSummary, MIN_GRACE_DAYS } from '../src/pack-blob-sweep.js';

const ADMIN_URL = process.env.TEST_DATABASE_URL || 'postgres://postgres:postgres@localhost:5432/postgres';
const DB = `fbhub_sweep_test_${process.pid}_${Date.now().toString(36)}`;
const ssl = ADMIN_URL.includes('localhost') ? false : { rejectUnauthorized: false };
const adminQuery = async text => { const c = new pg.Client({ connectionString: ADMIN_URL, ssl, connectionTimeoutMillis: 3000 }); await c.connect(); try { return await c.query(text); } finally { await c.end(); } };

let skip = false, db = null, raw = null; // db: src/db.js on the test database; raw: a pool without the picture layer, to look at what is really stored
try { await adminQuery(`create database ${DB}`); }
catch (e) { if (process.env.TEST_DATABASE_URL) throw new Error(`pack picture clean-up tests: no Postgres at TEST_DATABASE_URL (${e.message})`); skip = `no Postgres at localhost:5432 (${e.code || e.message}): set TEST_DATABASE_URL to run these`; }
if (!skip) {
  const url = new URL(ADMIN_URL); url.pathname = `/${DB}`;
  process.env.DATABASE_URL = url.toString();
  db = await import('../src/db.js');
  await db.migrate();
  raw = new pg.Pool({ connectionString: url.toString(), ssl, max: 3 });
}
after(async () => {
  if (skip) return;
  await db.pool.end(); await raw.end();
  await adminQuery(`drop database if exists ${DB} with (force)`);
});

const quiet = { error() {}, info() {}, warn() {} };
const picture = (seed, kb = 6) => `data:image/png;base64,${Buffer.from(Array.from({ length: kb * 1024 }, (_, i) => (i * 31 + seed * 7) % 251)).toString('base64')}`;
const hashOf = url => toBlob(url).row.hash;
const pack = (...urls) => ({ style: { name: 'Sweep test' }, sketches: urls.map((image, i) => ({ id: `s${i}`, image, callouts: [] })) });
let seed = 100; const fresh = () => picture(seed++);

const one = async (text, values) => (await raw.query(text, values)).rows[0];
const stored = async hash => Boolean(await one(`select 1 from pack_blobs where hash=$1`, [hash]));
const inTrash = async hash => Boolean(await one(`select 1 from pack_blobs_trash where hash=$1`, [hash]));
// as if this many days had gone by since anything wrote the picture. This process still trusts that it marked it a moment ago (it did), which a server
// a week on would not, so that trust is dropped too.
const age = async (urls, days = 8) => { const h = urls.map(hashOf); await raw.query(`update pack_blobs set seen_at=now()-make_interval(days => $2), created_at=now()-make_interval(days => $2) where hash = any($1::text[])`, [h, days]); db.packBlobs.forget(h); };
const sweep = (opts = {}) => db.sweepPackPictures({ pauseMs: 0, log: quiet, ...opts });
// a room, a product and its tech pack, written the way the service writes them: through the pool, so the pictures go out to pack_blobs
async function newPack(data) {
  const n = seed++;
  const client = await one(`insert into clients(slug,name) values($1,$2) returning id`, [`sweep-${process.pid}-${n}`, `Sweep ${n}`]);
  const product = await one(`insert into products(client_id,title) values($1,$2) returning id`, [client.id, `Piece ${n}`]);
  const tp = (await db.pool.query(`insert into tech_packs(product_id,client_id,data) values($1,$2,$3) returning id`, [product.id, client.id, data])).rows[0];
  return tp.id;
}
const saveDraft = (id, data) => db.pool.query(`update tech_packs set data=$2, updated_at=now() where id=$1`, [id, data]);
// publishing, with the statements the service uses (src/server.js, publish): the snapshot goes in as JSON text cast to jsonb, the version row copies it
async function publish(id, data, version = 1) {
  const row = (await db.pool.query(`update tech_packs set version=$3, status='published', published_data=$2::jsonb, published_at=now() where id=$1 returning *`, [id, JSON.stringify(data), version])).rows[0];
  await db.pool.query(`insert into tech_pack_versions(tech_pack_id,version,data,verification) values($1,$2,$3,$4)`, [row.id, row.version, row.published_data, {}]);
}
const readDraft = async id => (await db.pool.query(`select data from tech_packs where id=$1`, [id])).rows[0].data;

test('setup: a pack written through the pool holds references, and its pictures are in pack_blobs', { skip }, async () => {
  const a = fresh(), id = await newPack(pack(a));
  const text = (await one(`select data::text t from tech_packs where id=$1`, [id])).t;
  assert.ok(text.includes(`fbblob:${hashOf(a)}`) && !text.includes('base64'), 'the stored JSON holds the reference, not the picture');
  assert.ok(await stored(hashOf(a)));
  assert.deepEqual(await readDraft(id), pack(a), 'and reads back whole');
});

test('a picture the draft shows is kept, however old it is', { skip }, async () => {
  const a = fresh(), id = await newPack(pack(a));
  await age([a], 400);
  const r = await sweep();
  assert.ok(await stored(hashOf(a)) && !(await inTrash(hashOf(a))));
  assert.ok(r.referenced >= 1 && r.referencedFrom.tech_packs >= 1, JSON.stringify(r.referencedFrom));
  assert.deepEqual(await readDraft(id), pack(a));
});

test('a picture only the published pack shows (published_data) is kept', { skip }, async () => {
  const a = fresh(), b = fresh(), c = fresh(), id = await newPack(pack(a));
  await db.pool.query(`update tech_packs set status='published', published_data=$2::jsonb, published_at=now() where id=$1`, [id, JSON.stringify(pack(a))]); // published, with no version row
  await saveDraft(id, pack(b)); await saveDraft(id, pack(c)); // the draft moves on twice: a is in published_data alone, b is in nothing
  assert.equal((await one(`select (data::text like $2) d, (published_data::text like $2) p from tech_packs where id=$1`, [id, `%${hashOf(a)}%`])).d, false);
  await age([a, b, c]);
  await sweep();
  assert.ok(await stored(hashOf(a)), 'the published picture stays');
  assert.ok(await stored(hashOf(c)), 'the draft picture stays');
  assert.ok(!(await stored(hashOf(b))) && await inTrash(hashOf(b)), 'the one neither shows is taken');
  assert.deepEqual((await db.pool.query(`select published_data from tech_packs where id=$1`, [id])).rows[0].published_data, pack(a), 'the factory reads the published pack whole');
});

test('a picture only an old version shows (tech_pack_versions) is kept', { skip }, async () => {
  const a = fresh(), b = fresh(), id = await newPack(pack(a));
  await publish(id, pack(a), 1); // version 1 shows a
  await saveDraft(id, pack(b)); await publish(id, pack(b), 2); // version 2 and the draft show b: a is in version 1's row alone
  const where = await one(`select (select count(*)::int from tech_packs where id=$1 and (data::text like $2 or published_data::text like $2)) packs,
    (select count(*)::int from tech_pack_versions where tech_pack_id=$1 and data::text like $2) versions`, [id, `%${hashOf(a)}%`]);
  assert.deepEqual(where, { packs: 0, versions: 1 });
  await age([a, b], 400);
  const r = await sweep();
  assert.ok(await stored(hashOf(a)) && await stored(hashOf(b)));
  assert.ok(r.referencedFrom.tech_pack_versions >= 2, JSON.stringify(r.referencedFrom));
  assert.deepEqual((await db.pool.query(`select data from tech_pack_versions where tech_pack_id=$1 and version=1`, [id])).rows[0].data, pack(a), 'version 1 reads whole');
});

test('a picture nothing refers to, unused for longer than the grace, is taken; a month later it is deleted for good', { skip }, async () => {
  const a = fresh(), b = fresh(), id = await newPack(pack(a));
  await saveDraft(id, pack(b)); // the drawing changed: a is left behind
  await age([a, b]);
  const size = Number((await one(`select size from pack_blobs where hash=$1`, [hashOf(a)])).size);
  const before = await sweep({ dry: true });
  let r = await sweep();
  assert.ok(!(await stored(hashOf(a))) && await inTrash(hashOf(a)), 'taken into the trash');
  assert.ok(r.trashed >= 1 && r.trashedBytes >= size && r.unused === before.unused, JSON.stringify([r.trashed, r.trashedBytes]));
  assert.ok(await stored(hashOf(b))); assert.deepEqual(await readDraft(id), pack(b), 'the pack is untouched');
  await raw.query(`update pack_blobs_trash set trashed_at=now()-interval '29 days' where hash=$1`, [hashOf(a)]);
  r = await sweep(); assert.ok(await inTrash(hashOf(a)), 'still there on day 29');
  await raw.query(`update pack_blobs_trash set trashed_at=now()-interval '31 days' where hash=$1`, [hashOf(a)]);
  r = await sweep();
  assert.ok(!(await inTrash(hashOf(a))) && !(await stored(hashOf(a))), 'gone for good');
  assert.ok(r.purged >= 1 && r.purgedBytes >= size);
  assert.match(sweepSummary(r), /deleted for good \(\d+\.\d MB freed\)/);
});

test('a picture nothing refers to is kept while it is inside the grace: just stored, used a day ago, or one day short', { skip }, async () => {
  const justNow = fresh(), oneShort = fresh(), usedYesterday = fresh(), id = await newPack(pack(justNow, oneShort, usedYesterday));
  await saveDraft(id, pack(fresh())); // all three are left behind
  await age([oneShort], 6);
  await age([usedYesterday], 30); await raw.query(`update pack_blobs set seen_at=now()-interval '1 day' where hash=$1`, [hashOf(usedYesterday)]); // stored a month ago, used by a write yesterday
  db.packBlobs.forget([hashOf(justNow)]);
  const r = await sweep();
  for (const p of [justNow, oneShort, usedYesterday]) assert.ok(await stored(hashOf(p)) && !(await inTrash(hashOf(p))));
  assert.ok(r.unreferenced >= 3, 'they are counted as unused, and left alone');
  assert.equal(r.graceDays, 7);
});

test('the grace cannot be set below two days, whatever is asked for', { skip }, async () => {
  const a = fresh(), id = await newPack(pack(a));
  await saveDraft(id, pack(fresh()));
  await age([a], 1);
  const r = await sweep({ graceDays: 0 });
  assert.equal(r.graceDays, 7, 'nothing asked for is the week'); assert.ok(await stored(hashOf(a)));
  const r2 = await sweep({ graceDays: 0.01 });
  assert.equal(r2.graceDays, MIN_GRACE_DAYS); assert.equal(MIN_GRACE_DAYS, 2); assert.ok(await stored(hashOf(a)), 'a day-old picture stays even then');
});

test('a dry run says what a run would take, in pictures and bytes, and takes nothing', { skip }, async () => {
  const a = fresh(), b = fresh(), id = await newPack(pack(a));
  await saveDraft(id, pack(b)); await age([a, b]);
  const count = async () => (await one(`select (select count(*)::int from pack_blobs) blobs, (select count(*)::int from pack_blobs_trash) trash`));
  const was = await count(), r = await sweep({ dry: true });
  assert.equal(r.dry, true);
  assert.ok(r.unused >= 1 && r.unusedBytes >= 6 * 1024, JSON.stringify([r.unused, r.unusedBytes]));
  assert.equal(r.pictures, was.blobs); assert.ok(r.referenced >= 1 && r.unreferenced >= r.unused && r.tables > 100 && r.columns > 500);
  assert.equal(r.trashed, 0); assert.equal(r.purged, 0);
  assert.deepEqual(await count(), was, 'nothing moved'); assert.ok(await stored(hashOf(a)));
  assert.match(sweepSummary(r), /dry run, nothing taken/);
});

test('a reference in any json or text column of any table keeps its picture, not only the pack tables', { skip }, async () => {
  const inSetting = fresh(), inLoop = fresh(), inText = fresh(), inArray = fresh(), gone = fresh(), id = await newPack(pack(inSetting, inLoop, inText, inArray, gone));
  const row = await one(`select product_id, client_id from tech_packs where id=$1`, [id]);
  await db.pool.query(`insert into app_settings(key,value) values($1,$2)`, [`sweepTest${seed++}`, { copy: pack(inSetting) }]); // a copy of a pack in a table that has nothing to do with packs
  await db.pool.query(`insert into tech_pack_loops(tech_pack_id,product_id,client_id,events) values($1,$2,$3,$4::jsonb)`, [id, row.product_id, row.client_id, JSON.stringify([{ kind: 'draft', before: pack(inLoop) }])]);
  await raw.query(`update clients set notes=$2 where id=$1`, [row.client_id, `kept as text: {"image":"fbblob:${hashOf(inText)}"}`]); // a reference that ended up in a text column
  await raw.query(`update clients set allowed_emails=$2::text[] where id=$1`, [row.client_id, [`fbblob:${hashOf(inArray)}`]]); // and one in a text[] column
  await saveDraft(id, pack(fresh()));
  await age([inSetting, inLoop, inText, inArray, gone], 400);
  const r = await sweep();
  for (const p of [inSetting, inLoop, inText, inArray]) assert.ok(await stored(hashOf(p)) && !(await inTrash(hashOf(p))));
  assert.ok(await inTrash(hashOf(gone)), 'the one nothing refers to goes');
  for (const t of ['app_settings', 'tech_pack_loops', 'clients']) assert.ok(r.referencedFrom[t] >= 1, `${t} is named as holding references: ${JSON.stringify(r.referencedFrom)}`);
});

test('while the service is in use: a save that uses an old, unused picture after the sweep has read the references, and before it takes, keeps it', { skip }, async () => {
  const a = fresh(), id = await newPack(pack(a));
  await saveDraft(id, pack(fresh())); await age([a]); // a: unused, old, on the list of pictures to take
  let saved = false;
  // the sweep's own connection, with a save slipped in the moment its reading of the references ends
  const connect = async () => {
    const c = await raw.connect(), q = c.query.bind(c);
    c.query = async (...args) => { const res = await q(...args); if (args[0] === 'commit' && !saved) { saved = true; await saveDraft(id, pack(a)); } return res; };
    const release = c.release.bind(c); c.release = () => { delete c.query; release(); };
    return c;
  };
  const r = await sweepWith({ connect, pauseMs: 0, log: quiet, onTaken: h => db.packBlobs.forget(h) });
  assert.ok(saved && r.unused >= 1, 'it was on the list when the references were read');
  assert.ok(await stored(hashOf(a)) && !(await inTrash(hashOf(a))), 'and it was not taken: the save marked it as used first');
  assert.deepEqual(await readDraft(id), pack(a));
});

test('a save inside a transaction that is still open when the sweep takes: the sweep waits for it, and the picture stays', { skip }, async () => {
  const a = fresh(), id = await newPack(pack(a));
  await saveDraft(id, pack(fresh())); await age([a]);
  const writer = await db.pool.connect();
  let done;
  try {
    await writer.query('begin');
    await writer.query(`update tech_packs set data=$2 where id=$1`, [id, pack(a)]); // marks a as used, and holds its row, until the commit
    done = sweep(); // reads on a snapshot that cannot see the uncommitted save, then waits at a's row
    await new Promise(r => setTimeout(r, 400));
    await writer.query('commit');
  } catch (e) { await writer.query('rollback').catch(() => {}); throw e; } finally { writer.release(); }
  await done;
  assert.ok(await stored(hashOf(a)) && !(await inTrash(hashOf(a))));
  assert.deepEqual(await readDraft(id), pack(a));
});

test('should a picture ever be taken while a pack refers to it, the pack still reads whole, and the next run puts it back before the trash is emptied', { skip }, async () => {
  const a = fresh(), b = fresh(), id = await newPack(pack(a)), id2 = await newPack(pack(b));
  const move = h => raw.query(`with gone as (delete from pack_blobs where hash=$1 returning hash,mime,kind,bytes,size,created_at) insert into pack_blobs_trash(hash,mime,kind,bytes,size,created_at,trashed_at) select hash,mime,kind,bytes,size,created_at, now()-interval '31 days' from gone`, [h]);
  await move(hashOf(a)); await move(hashOf(b)); db.packBlobs.forget([hashOf(a), hashOf(b)]); // forced: the sweep itself never does this
  const said = [], error = console.error; console.error = m => said.push(String(m)); // the picture layer reports it on the server log
  try { assert.deepEqual(await readDraft(id), pack(a), 'a read finds it in the trash'); } finally { console.error = error; }
  assert.ok(await stored(hashOf(a)), 'and puts it back');
  assert.ok(said.some(m => m.includes(hashOf(a)) && /trash/.test(m)), 'and says so loudly, because it should never happen');
  const r = await sweep(); // b was never read: a month in the trash, due to be deleted, and a pack still refers to it
  assert.ok(r.restored >= 1 && await stored(hashOf(b)) && !(await inTrash(hashOf(b))), 'the sweep puts it back instead of deleting it');
  assert.deepEqual(await readDraft(id2), pack(b));
});

test('the log line of a run says how many pictures and how many bytes were taken, freed and put back (no database needed)', () => {
  const mb = 1048576, r = { dry: false, pictures: 240, bytes: 88 * mb, referenced: 200, unused: 12, unusedBytes: 3.4 * mb, trashed: 12, trashedBytes: 3.4 * mb, purged: 5, purgedBytes: 1.25 * mb, restored: 0, inTrash: 19, inTrashBytes: 6 * mb };
  assert.equal(sweepSummary(r), 'pack picture clean-up: 12 taken into the trash (3.4 MB), 5 deleted for good (1.3 MB freed), 0 put back; 240 stored (88.0 MB), 200 in use, 19 in the trash (6.0 MB)');
  assert.equal(sweepSummary({ ...r, dry: true }), 'pack picture clean-up (dry run, nothing taken): 240 stored (88.0 MB), 200 in use, 12 ready to take (3.4 MB)');
  assert.equal(sweepSummary({ skipped: 'another sweep is running' }), 'pack picture clean-up skipped: another sweep is running');
});

test('two sweeps never run together: the second one stands down', { skip }, async () => {
  const held = await raw.connect();
  try {
    await held.query('select pg_advisory_lock(7205011)');
    const r = await sweep();
    assert.equal(r.skipped, 'another sweep is running'); assert.match(sweepSummary(r), /skipped/);
  } finally { await held.query('select pg_advisory_unlock(7205011)'); held.release(); }
  assert.equal((await sweep({ dry: true })).skipped, undefined);
});
