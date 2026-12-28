import test from 'node:test';
import assert from 'node:assert/strict';
import '../src/elec.js';
import { archetype, engineer, ELEC } from '../src/lab-assembly.js';
import { REFERENCE, scoreAgainst, runBenchmark, summaryOf } from '../src/lab-benchmark.js';

test('the reference products: a dozen, electronics and goods, each with a size, must-haves in the engine\'s terms and ranges', () => {
  assert.equal(REFERENCE.length, 12); assert.ok(REFERENCE.some(r => r.category === 'goods'));
  for (const r of REFERENCE) {
    assert.equal(r.size.length, 3); assert.ok(r.must.length >= 3, r.id);
    for (const m of r.must) assert.ok(m.re || m.kinds.every(k => ELEC[k]), `${r.id}: ${m.label}`);
    for (const k of ['count', 'unit', 'tool']) assert.ok(r[k][0] > 0 && r[k][1] > r[k][0], `${r.id}.${k}`);
  }
});

test('scoring: a matching product scores high, a different product low, and what is missing is named', () => {
  const pb = REFERENCE.find(r => r.id === 'powerbank'), tag = REFERENCE.find(r => r.id === 'tag');
  const good = scoreAgainst(engineer(archetype('powerbank')), pb), wrong = scoreAgainst(engineer(archetype('powerbank')), tag);
  assert.ok(good.score >= 85, `power bank against itself: ${good.score}`); assert.deepEqual(good.missing, []);
  assert.ok(wrong.score < good.score - 20, `power bank against a tracker: ${wrong.score}`); assert.ok(wrong.missing.includes('Buzzer'));
  assert.equal(good.size.length, 3); assert.ok(Object.values(good.parts).every(v => v >= 0 && v <= 1));
});

test('a run: designed, reviewed, scored before and after, summed up; a product that fails does not stop the others', async () => {
  const layout = engineer(archetype('powerbank')).spec, parts = layout.parts.map(({ id, name, shape, axis, size, at, wall, open, r, resin, process, elec, cost, parent }) => ({ id, name, shape, axis, size, at, wall, open, r, resin, process, elec, cost, parent }));
  let calls = 0; const ask = async () => { calls++; if (calls === 3) throw new Error('overloaded'); return { product: true, kind: 'electronics', parts, why: 'A power bank.' }; };
  const seen = []; const res = await runBenchmark({ ask, only: ['powerbank', 'tag', 'bikelight'], onItem: i => seen.push(i.id) });
  assert.deepEqual(seen, ['powerbank', 'bikelight', 'tag'], 'in the reference order'); assert.equal(res.items.length, 3);
  const pb = res.items[0]; assert.ok(pb.before && pb.after && pb.review.status === 'checks-only'); assert.ok(pb.after.score >= 80, `${pb.after.score}`);
  assert.ok(res.items.some(i => i.error), 'the failed design is reported');
  assert.equal(res.summary.products, 3); assert.equal(res.summary.failed, 1); assert.ok(res.summary.after > 0); assert.ok(res.summary.weakest.length >= 1);
});

test('summary: a review pass on a product that scores weakly here is called out', () => {
  const item = (name, review, after) => ({ name, review: { score: review }, before: { score: after }, after: { score: after, missing: [], parts: { size: 1, must: 1, checks: 1, count: 1, unit: 1, tool: 1 } } });
  const s = summaryOf([item('A', 92, 90), item('B', 94, 50), item('C', 70, 40)]);
  assert.deepEqual(s.passedButWeak, ['B']); assert.equal(s.reviewPassed, 2); assert.equal(s.agreement, .67);
});

test('the list of runs: one that finishes while the list is being read is not called lost, and one whose process is gone is', async () => {
  const { registerLabAssemblyRoutes } = await import('../src/lab-assembly-routes.js');
  const rows = [], routes = {}, on = method => (path, opts, handler) => { routes[`${method} ${path}`] = handler || opts; };
  let finish, ended, reading = false; const asked = new Promise(ok => { finish = ok; }), done = new Promise(ok => { ended = ok; });
  // a database that takes its time: the rows are as they were when the read began, and the run finishes before they arrive
  const pool = { async query(sql, p = []) {
    if (/^insert into lab_benchmark_runs/.test(sql)) { const row = { id: 'run-1', status: 'running', error: null }; rows.push(row); return { rows: [row] }; }
    if (/^update lab_benchmark_runs set status='(\w+)'/.test(sql)) { rows.find(r => r.id === p[0]).status = /status='(\w+)'/.exec(sql)[1]; setImmediate(() => setImmediate(ended)); return { rows: [] }; }
    if (/from lab_benchmark_runs/.test(sql)) { const seen = rows.map(r => ({ ...r })); if (reading) { finish(); await done; } return { rows: seen }; }
    return { rows: [] };
  } };
  const app = Object.fromEntries(['get', 'post', 'put', 'patch', 'delete'].map(m => [m, on(m)])), reply = { code(n) { this.status = n; return this; }, send(b) { return b; }, header() { return this; } };
  registerLabAssemblyRoutes(app, { pool, authenticate() {}, adminOnly() {}, env: { ANTHROPIC_API_KEY: 'test' }, log: {}, askImpl: async () => { await asked; throw new Error('no answer'); } });
  const list = () => routes['get /v1/lab/engineering/benchmark']({}, reply);
  const started = await routes['post /v1/lab/engineering/benchmark']({ body: { only: ['powerbank'] }, auth: {} }, reply); assert.equal(started.id, 'run-1', JSON.stringify(started));
  assert.equal((await list()).runs[0].status, 'running');
  reading = true; const during = (await list()).runs[0]; assert.notEqual(during.error, 'The service restarted during the run'); assert.equal(during.status, 'running');
  reading = false; assert.notEqual((await list()).runs[0].status, 'running', 'and the next look has how it ended');
  rows.push({ id: 'run-0', status: 'running', error: null }); assert.equal((await list()).runs[1].error, 'The service restarted during the run', 'nobody is running this one');
});
