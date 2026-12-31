import test from 'node:test';
import assert from 'node:assert/strict';
import '../src/elec.js';
import { archetype, engineer, cleanAssembly } from '../src/lab-assembly.js';
import { applyFix, mergeFixes, reviewAssembly, scoreOf, engineeringText, CRITERIA, BAR } from '../src/lab-assembly-review.js';

const all = n => CRITERIA.map(c => ({ key: c.key, score: n, note: '' }));
const views = async () => Buffer.from([0xff, 0xd8, 0xff, 0xd9]);

test('an edit is made on the assembly, cleaned; one that adds a problem the engine catches is refused', () => {
  const s = archetype('puck');
  const a = applyFix(s, { op: 'set', part: 'top', field: 'wall', value: '2.4', why: 'stiffer top' }); assert.equal(a.spec.parts.find(p => p.id === 'top').wall, 2.4); assert.equal(a.change.from, 2);
  const thin = applyFix(s, { op: 'set', part: 'bottom', field: 'wall', value: '0.5', why: 'lighter' }); assert.equal(thin.rejected, true); assert.match(thin.reason, /too thin/);
  assert.equal(applyFix(s, { op: 'set', part: 'top', field: 'cost', value: '0' }), null, 'only the listed fields');
  assert.equal(applyFix(s, { op: 'set', part: 'top', field: 'resin', value: 'unobtainium' }), null);
  assert.equal(applyFix(s, { op: 'set', part: 'top', field: 'wall', value: '2' }), null, 'a change that changes nothing is not one');
  const add = applyFix(s, { op: 'add', part: 'gasket', field: '-', value: JSON.stringify({ name: 'Seal', shape: 'ring', size: [91, 91, 2], wall: 1.5, at: [0, 0, 31], resin: 'silicone (LSR)', process: 'LSR moulding', parent: null }), why: 'splash resistance' });
  assert.ok(add.spec.parts.some(p => p.id === 'gasket' && p.resin === 'silicone (LSR)'));
  const rm = applyFix(s, { op: 'remove', part: 'pipe', field: '-', value: '' }); assert.ok(!rm.spec.parts.some(p => p.id === 'pipe'));
});

test('two judges: the same ask is met in the middle, a clash is left for a person', () => {
  const { fixes, conflicts } = mergeFixes([
    { name: 'Claude', fixes: [{ op: 'set', part: 'top', field: 'wall', value: '2.4', why: 'a' }, { op: 'set', part: 'top', field: 'resin', value: 'ABS', why: 'b' }, { op: 'set', part: 'foot', field: 'size', value: '[80, 80, 1.5]', why: 'c' }] },
    { name: 'ChatGPT', fixes: [{ op: 'set', part: 'top', field: 'wall', value: '2.6', why: 'd' }, { op: 'set', part: 'top', field: 'resin', value: 'PC', why: 'e' }, { op: 'set', part: 'foot', field: 'size', value: '[82, 82, 1.5]', why: 'f' }] }]);
  assert.equal(fixes.find(f => f.field === 'wall').value, '2.5'); assert.equal(fixes.find(f => f.field === 'size').value, '[81,81,1.5]');
  assert.deepEqual(conflicts.map(c => c.key), ['set:top:resin']);
});

test('the review runs round by round until it clears the bar; the strictest judge stands; checks alone without a judge', async () => {
  const s = archetype('puck');
  const only = await reviewAssembly({ spec: s, views }); assert.equal(only.status, 'checks-only'); assert.equal(only.score, null);
  const claude = [{ criteria: all(80), fixes: [{ op: 'set', part: 'top', field: 'wall', value: '2.4', why: 'the top flexes under a press' }], beyondModel: ['a gasket groove under the grille'], summary: 'Close' }, { criteria: all(94), fixes: [], beyondModel: [], summary: 'Ready' }];
  const gpt = [{ criteria: all(70), fixes: [{ op: 'set', part: 'top', field: 'wall', value: '2.4', why: 'same' }], beyondModel: [], summary: 'Not yet' }, { criteria: all(91), fixes: [], beyondModel: [], summary: 'Fine' }];
  const J = (name, list) => { let i = 0; return { name, ask: async (system, content) => { assert.match(content.at(-1).text, /Parts \(id: name/); return list[Math.min(i++, list.length - 1)]; } }; };
  const rounds = []; const r = await reviewAssembly({ spec: s, concept: { name: 'Speaker puck' }, judges: [J('Claude', claude), J('ChatGPT', gpt)], views, onRound: x => rounds.push(x) });
  assert.equal(r.status, 'passed'); assert.equal(r.score, 91, 'the stricter score'); assert.ok(r.score >= BAR);
  assert.equal(r.spec.parts.find(p => p.id === 'top').wall, 2.4); assert.deepEqual(r.changes.map(c => [c.part, c.field, c.to]), [['top', 'wall', 2.4]]);
  assert.equal(r.rounds[0].score, 70); assert.ok(r.rounds[0].disagree === false && r.beyondModel.includes('a gasket groove under the grille'));
  // a review that gains nothing twice stops, and keeps the best assembly it saw
  const stuck = await reviewAssembly({ spec: s, judges: [{ name: 'Claude', ask: async () => ({ criteria: all(60), fixes: [], beyondModel: [], summary: '' }) }], views });
  assert.equal(stuck.status, 'needs-person'); assert.equal(stuck.rounds.length, 1);
});

test('what the judges read: the parts with materials and the engine\'s open checks; a problem the engine finds costs points', () => {
  const E = engineer(archetype('cdplayer')), t = engineeringText(E); assert.match(t, /- p5: CD loader/); assert.match(t, /Certifications planned: .*IEC 60825-1/);
  const s = archetype('puck'); s.parts.find(p => p.id === 'bottom').wall = .5; const bad = engineer(s);
  assert.equal(scoreOf(all(100), engineer(archetype('puck'))), 100); assert.ok(scoreOf(all(100), bad) <= 90);
});

test('designed from the concept: laid out in the engine\'s terms, the checks\' problems sent back and fixed', async () => {
  const { composeAssembly, COMPOSE_SYSTEM } = await import('../src/lab-assembly-compose.js'), { readFileSync } = await import('node:fs');
  const answers = JSON.parse(readFileSync(new URL('../scripts/journeys/fixtures/assembly-compose.json', import.meta.url), 'utf8')), seen = [];
  let i = 0; const ask = async (system, content) => { seen.push(content.at(-1).text); assert.equal(system, COMPOSE_SYSTEM); return answers[i++]; };
  const r = await composeAssembly({ concept: { name: 'Bike front light', category: 'electronics', description: 'A USB-C rechargeable front light' }, ask });
  assert.equal(r.status, 'clear'); assert.equal(r.rounds.length, 2); assert.match(r.rounds[0].bad[0], /too thin/); assert.deepEqual(r.rounds[1].bad, []);
  assert.match(seen[1], /The engine found these problems:\n- Body: a 0\.6 mm wall/); assert.equal(r.spec.arch, 'custom'); assert.equal(r.spec.kind, 'electronics');
  assert.ok(r.spec.parts.find(p => p.id === 'led').elec.kind === 'ledcob' && r.eng.harness.some(c => c.label === 'LED') && r.eng.certs.some(c => /IEC 62471/.test(c.name)), 'checked, wired and certified like any other');
  assert.equal((await composeAssembly({ concept: { name: 'A poem' }, ask: async () => ({ product: false, kind: 'goods', parts: [], why: 'Not a physical product' }) })).status, 'not-a-product');
  // a repair that makes it worse is not taken
  let k = 0; const worse = await composeAssembly({ concept: { name: 'x' }, ask: async () => (k++ === 0 ? answers[0] : { ...answers[0], parts: answers[0].parts.map(p => (p.id === 'top' ? { ...p, wall: .4 } : p)) }) });
  assert.equal(worse.status, 'needs-work'); assert.notEqual(worse.spec.parts.find(p => p.id === 'top').wall, .4, 'the better one is kept');
});

test('a designed product\'s cell is priced from its capacity, not left free', async () => {
  const { composeAssembly } = await import('../src/lab-assembly-compose.js'), { readFileSync } = await import('node:fs');
  const a = JSON.parse(readFileSync(new URL('../scripts/journeys/fixtures/assembly-compose.json', import.meta.url), 'utf8'))[1];
  const r = await composeAssembly({ concept: { name: 'Bike light' }, ask: async () => a });
  assert.ok(r.eng.parts.find(p => p.id === 'battery').unit > 1, 'a 2000 mAh cell costs something'); assert.ok(r.eng.parts.find(p => p.id === 'mcu').unit > .5);
});

test('the review never takes away the last part of its kind the product works by; a replacement goes in first', () => {
  const s = archetype('powerbank'), cell = s.parts.find(p => p.elec && ['battery', 'li18650'].includes(p.elec.kind));
  const gone = applyFix(s, { op: 'remove', part: cell.id, why: 'simplify' });
  assert.ok(gone?.rejected && /only .* the product needs it/.test(gone.reason), gone?.reason);
  const board = s.parts.find(p => p.shape === 'pcb'); assert.ok(applyFix(s, { op: 'remove', part: board.id })?.rejected, 'nor the only board');
  // a replacement first, then the old one may come out
  const extra = applyFix(s, { op: 'add', part: 'cell-2', value: JSON.stringify({ name: 'Second cell', shape: 'box', size: [20, 20, 6], at: cell.at, parent: cell.parent, elec: { kind: cell.elec.kind, mah: 3000 } }) });
  if (extra && !extra.rejected) { const out = applyFix(extra.spec, { op: 'remove', part: cell.id }); assert.ok(!out?.rejected || !/only/.test(out.reason || ''), 'with another of its kind it is no longer the only one'); }
});

test('the engine flags an electronic product with nothing to power it', () => {
  const s = archetype('handheld'), cut = { ...s, parts: s.parts.filter(p => !(p.elec && (['battery', 'aa', 'li18650', 'psu', 'usbc', 'dcjack'].includes(p.elec.kind)))) };
  const E = engineer(cleanAssembly(cut)); assert.ok(E.checks.some(c => c.level === 'bad' && /No power source/.test(c.text)), E.checks.filter(c => c.level === 'bad').map(c => c.text));
  assert.ok(!engineer(s).checks.some(c => /No power source/.test(c.text)), 'the starting point has its power');
});

test('a client\'s own product: changes are laid over the parts there are, what they ask for in words is made, and the best one seen is kept', async () => {
  const { composeAssembly, applyChanges, partOf } = await import('../src/lab-assembly-compose.js');
  const raw = [{ id: 'a', name: 'Body', shape: 'cup', size: [60, 60, 40], at: [0, 0, 20], wall: 2, open: '+' }, { id: 'b', name: 'Lid', shape: 'cyl', size: [60, 60, 4], at: [0, 0, 42] }];
  const next = applyChanges(raw, { parts: [{ id: 'b', colour: '#ff0000', wall: null }, { id: 'c', name: 'Foot', shape: 'ring', size: [50, 50, 2], at: [0, 0, -1], wall: 3 }, { id: 'ghost', colour: '#000000' }], drop: ['a'] });
  assert.deepEqual(next.map(p => p.id), ['b', 'c'], 'one dropped, one added, and a change to a part that is not there is nothing'); assert.equal(next[0].colour, '#ff0000'); assert.deepEqual(next[0].size, [60, 60, 4], 'what was not mentioned stays');
  // a turned outline is written with its corners' radii; a curve is made on a solid whatever shape was said
  const dome = partOf({ id: 'd', shape: 'cup', form: { kind: 'turn', axis: 'z', pts: [[0, 0], [20, 0, 4], [20, 10, 6], [0, 10]] } }); assert.equal(dome.shape, 'cyl'); assert.ok(dome.form.pts.length > 12 && dome.form.pts.every(q => q.length === 2), 'corners rounded into points');
  const s = archetype('tumbler', {}), seen = []; let k = 0;
  const out = await composeAssembly({ concept: { name: 'Tumbler' }, from: s, change: 'make the lid orange', views: async () => null, ask: async (_, c) => { seen.push(c.map(x => x.text || '').join('\n')); return k++ ? { match: 95, parts: [], drop: [] } : { match: 10, parts: [{ id: 'lid', colour: '#ff7a1a' }], drop: [] }; } });
  assert.equal(out.spec.parts.find(p => p.id === 'lid').colour, '#ff7a1a'); assert.equal(out.spec.parts.length, s.parts.length, 'the rest is as it was'); assert.equal(out.status, 'clear'); assert.match(seen[0], /The client has this product and asks for a change: "make the lid orange"/); assert.match(seen[1], /It should show now/); assert.equal(out.match, 95);
  await assert.rejects(composeAssembly({ concept: {}, from: s, change: 'x', views: async () => null, ask: async () => { throw new Error('busy'); } }), /busy/, 'a change that could not be made is said, not passed off as done');
});

test('the answer is read as it arrives, and one part written badly does not lose the rest', async () => {
  const { partsSoFar, readAnswer } = await import('../src/lab-assembly-compose.js');
  const t = '{"product":true,"kind":"electronics","read":"a {curly} \\"thing\\"","parts":[\n{"id":"a","name":"Body","marks":[{"kind":"dot"}]},\n{"id":"b","name":"Lid"},\n{"id":"c","na';
  assert.deepEqual(partsSoFar(t).map(p => p.id), ['a', 'b'], 'only whole parts'); assert.deepEqual(partsSoFar('{"product":true'), []);
  const bad = readAnswer('Here it is:\n{"product":true,"kind":"goods","why":"Two halves.","parts":[{"id":"a"},{"id":"b"},{"id":"c" "name":1},{"id":"d"}]}'); assert.deepEqual(bad.parts.map(p => p.id), ['a', 'b', 'd']); assert.equal(bad.kind, 'goods'); assert.equal(bad.why, 'Two halves.');
  assert.throws(() => readAnswer('I cannot do that'), /no layout/);
});

test('the library is the example it learns detail from: written out short, it comes back the same product with nothing to fix', async () => {
  const { exampleFor, plainPart, partOf } = await import('../src/lab-assembly-compose.js'), { cleanAssembly, ARCHES } = await import('../src/lab-assembly.js'), { existsSync } = await import('node:fs');
  for (const id of ['headphones', 'desk', 'figure', 'lamp']) { const s = archetype(id, {}), back = cleanAssembly({ v: 2, kind: s.kind, parts: JSON.parse(JSON.stringify(s.parts.map(plainPart))).map(partOf) }); assert.equal(back.parts.length, s.parts.length); assert.deepEqual(engineer(back).checks.filter(c => c.level === 'bad'), [], id); }
  const x = exampleFor({ name: 'Bedside clock', category: 'electronics' }); assert.equal(x.arch, 'desk'); assert.match(x.text, /Do not copy its design/); assert.ok(x.text.length < 24000);
  for (const id of Object.keys(ARCHES)) if (id !== 'custom') assert.ok(existsSync(new URL(`../src/assembly-pictures/${id}.webp`, import.meta.url)), `${id} has no picture: node scripts/assembly-pictures.mjs ${id}`);
});

test('what it is shown has every side; a taper runs smoothly through its stops; sound openings and drawn lines are marks', async () => {
  const { composeViews } = await import('../src/lab-assembly-compose.js'), { framesOf, cleanForm } = await import('../src/lab-forms.js'), { cleanPart } = await import('../src/lab-assembly.js'), sharp = (await import('sharp')).default;
  const v = await composeViews(archetype('tumbler', {})), m = await sharp(v.buf).metadata(); assert.ok(m.width > m.height && /from behind/.test(v.words) && /underneath/.test(v.words));
  const F = framesOf(cleanForm({ kind: 'sweep', path: [[0, 0, 0], [0, 0, 100]], sec: [20, 20], up: [1, 0, 0], taper: [[0, 1, 1], [.25, .8, .8], [.5, .6, .6], [.75, .4, .4], [1, .2, .2]] }), 101), d = F.slice(1).map((f, i) => F[i].kw - f.kw);
  assert.ok(Math.min(...d.slice(20, 80)) > .5 * Math.max(...d.slice(20, 80)), 'no level step at a stop'); assert.ok(F.every(f => f.kw <= 1.001 && f.kw >= .199), 'and never past them');
  const p = cleanPart({ id: 'a', shape: 'box', size: [50, 20, 30], at: [0, 0, 0], marks: [{ kind: 'grille', face: '-y', at: [0, 0], w: 20, h: 12 }, { kind: 'path', face: '-y', at: [0, 5], pts: [[0, 0], [3, 2], [6, -1]], w: .4 }, { kind: 'path', face: '-y', at: [0, 0], pts: [[0, 0]] }] });
  assert.deepEqual(p.marks.map(k => k.kind), ['grille', 'path']); assert.equal(p.marks[0].how, 'moulded');
});

test('what a client calls it says whether it is engineered or cut from a pattern', async () => {
  const { whatItIs } = await import('../src/lab-words.js');
  for (const [t, k] of [['desk microphone', 'electronics'], ['Pocket synth', 'electronics'], ['a small radio in orange', 'electronics'], ['power bank for hiking', 'electronics'], ['coffee grinder', 'home'], ['vinyl figure of a cat', 'toys'], ['robot toy', 'toys'], ['speaker tee', ''], ['phone pouch', ''], ['camera strap', ''], ['light wash denim jacket', ''], ['watch cap', ''], ['a boxy hoodie with a speaker print', ''], ['teddy bear', ''], ['', '']]) assert.equal(whatItIs(t), k, t);
});

test('pulled apart, a part stays above what it sits on, facing the way it did; and a product that is clear and no closer is finished', async () => {
  const { pullOrder, composeAssembly } = await import('../src/lab-assembly-compose.js'), { cleanAssembly, explodeOffsets } = await import('../src/lab-assembly.js'), { readFileSync } = await import('node:fs');
  const cyl = (id, z, h, dir, lvl, o = {}) => ({ id, name: id, shape: 'cyl', size: [50, 50, h], at: [0, 0, z], dir: [0, 0, dir], lvl, ...o });
  const s = pullOrder(cleanAssembly({ arch: 'custom', v: 2, name: 'Mic', parts: [cyl('plate', 2, 4, -1, 2), cyl('base', 17, 26, 1, 1), cyl('stem', 50, 40, 1, 2), cyl('grille-lo', 100, 50, -1, 1, { shape: 'cup', open: '+', wall: 1 }), cyl('ring', 131, 10, 1, 3.6), cyl('grille-up', 160, 48, 1, 5.5)] })), t = explodeOffsets(s, 1), z = id => s.parts.find(p => p.id === id).at[2] + t[id][2], order = ['plate', 'base', 'stem', 'grille-lo', 'ring', 'grille-up'];
  assert.deepEqual([...order].sort((a, b) => z(a) - z(b)), order); assert.deepEqual(s.parts.find(p => p.id === 'grille-lo').dir, [0, 0, -1]); assert.equal(s.parts.find(p => p.id === 'plate').lvl, 2, 'what was right is left alone');
  const good = JSON.parse(readFileSync(new URL('../scripts/journeys/fixtures/assembly-compose.json', import.meta.url), 'utf8')), last = [good[0], ...good.slice(1)]; let k = 0;
  const full = await composeAssembly({ concept: { name: 'x' }, views: async () => null, ask: async () => last[Math.min(k++, last.length - 1)] }); assert.equal(full.eng.checks.filter(c => c.level === 'bad').length, 0);
  let n = 0; const flat = await composeAssembly({ concept: { name: 'x' }, views: async () => null, ask: async () => (n++ ? { match: 80, parts: [{ id: full.spec.parts[0].id, colour: n % 2 ? '#111111' : '#222222' }] } : { product: true, kind: full.spec.kind, parts: full.spec.parts }) });
  assert.equal(n, 4, 'laid out, then looked at three times: it had stopped getting closer'); assert.equal(flat.match, 80); assert.equal(flat.status, 'clear');
});
