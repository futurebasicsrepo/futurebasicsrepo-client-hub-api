// What a long request is doing right now (src/progress.js): the note a page reads while it waits.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createProgress } from '../src/progress.js';

test('a request notes each step it reaches, and the note is gone when it ends', async () => {
  let t = 1_000_000; const p = createProgress({ now: () => t });
  assert.deepEqual(p.read('flats:a'), { working: false });
  let release; const gate = new Promise(r => { release = r; });
  const run = p.during('flats:a', 'Fetching the piece', async step => { t += 2000; step('Reading the picture for its graphics'); await gate; t += 9000; step('Checking the drawing against the factory rules'); return 'done'; });
  await Promise.resolve();
  assert.deepEqual(p.read('flats:a'), { working: true, label: 'Reading the picture for its graphics', step: 2, seconds: 2 });
  assert.deepEqual(p.read('flats:b'), { working: false }); // another piece's wait says nothing about this one
  release(); assert.equal(await run, 'done');
  assert.deepEqual(p.read('flats:a'), { working: false }); assert.equal(p._size(), 0);
});

test('the note is dropped when the work fails, and a step said twice counts once', async () => {
  const p = createProgress();
  await assert.rejects(p.during('customs:x', 'Gathering', async step => { step('Choosing'); step('Choosing'); assert.equal(p.read('customs:x').step, 2); throw new Error('the assistant could not answer'); }), /could not answer/);
  assert.deepEqual(p.read('customs:x'), { working: false });
});

test('two requests for the same work share one note, kept until the last of them ends', () => {
  const p = createProgress();
  p.begin('flats:a', 'Fetching the piece'); p.begin('flats:a', 'Fetching the piece'); p.step('flats:a', 'Reading the picture');
  p.end('flats:a'); assert.equal(p.read('flats:a').working, true); assert.equal(p.read('flats:a').label, 'Reading the picture');
  p.end('flats:a'); assert.equal(p.read('flats:a').working, false);
  p.step('flats:a', 'nothing is running'); p.end('flats:a'); assert.equal(p._size(), 0); // a step or an end with no work is ignored
});

test('a note whose request never ended is forgotten after a while', () => {
  let t = 0; const p = createProgress({ ttlMs: 60_000, now: () => t });
  p.begin('flats:lost', 'Fetching the piece'); t = 59_000; assert.equal(p.read('flats:lost').working, true);
  t = 61_000; assert.equal(p.read('flats:lost').working, false); assert.equal(p._size(), 0);
});

test('the two slow requests note their steps, and their pages ask for them', () => {
  const src = f => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
  const flats = src('lab-flats-routes.js'), sheet = src('product-sheet-routes.js');
  assert.match(flats, /app\.get\('\/v1\/lab\/concepts\/:id\/flats\/progress', \{ preHandler: pre \}/); // behind the Lab's own gate, like the flats
  assert.match(flats, /flatsProgress\.during\(`flats:\$\{c\.id\}`/);
  for (const words of ['Reading the picture for its graphics', 'Reading the picture for the garment, its fit and its colour', 'Checking the drawing against the factory rules']) assert.ok(flats.includes(`step('${words}')`), words);
  assert.match(sheet, /app\.get\('\/v1\/admin\/products\/:id\/customs\/progress', \{ preHandler: pre \}/); // staff only, like the classification
  for (const words of ['Choosing the HS code and the duty rates that apply', 'Working out shipping, duties and tariffs for each price tier']) assert.ok(sheet.includes(`step('${words}')`), words);
  assert.match(src('lab-flats.html'), /FBWait\?\.during[\s\S]{0,200}\/flats`\)[\s\S]{0,400}\/flats\/progress/);
  assert.match(src('admin.html'), /FBWait\?\.during[\s\S]{0,300}customs\/classify[\s\S]{0,400}customs\/progress/);
  for (const page of ['lab-flats.html', 'admin.html']) assert.ok(src(page).includes('<script src="/wait.js"></script>'), page);
  new Function(src('wait.js')); // the card's script parses
});
