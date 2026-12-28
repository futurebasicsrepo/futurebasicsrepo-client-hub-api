// The Studio's speed check allows for the speed of the machine it runs on (scripts/perf/machine.mjs): a slow machine must not look like a
// slow Studio, and a slow Studio must not be able to hide behind the machine.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MOST, machineLine, machineSpeed, overBudget } from '../scripts/perf/machine.mjs';
const ORD = { main: 40, frame: 50 }, at = (m, f = m) => ({ main: 40 * m, frame: 50 * f });

test('an ordinary or a faster machine is held to the budgets exactly as written', () => {
  for (const m of [1, .5]) { const s = machineSpeed([at(m), at(m)], ORD); assert.deepEqual([s.main, s.frame, s.tooSlow], [1, 1, false]); assert.deepEqual(overBudget({ once: 90.1 }, { once: 90 }, s), ['once 90.1 > 90']); assert.deepEqual(overBudget({ once: 90 }, { once: 90 }, s), []); }
});

test('a slower machine grows the limit by as much as it is slower, main and frame each by their own', () => {
  const s = machineSpeed([at(1.4, 1.6), at(1.6, 1.8)], ORD); // the average of before and after
  assert.ok(Math.abs(s.main - 1.5) < 1e-9 && Math.abs(s.frame - 1.7) < 1e-9);
  assert.deepEqual(overBudget({ main: 14.9, frame: 33.9, once: 152 }, { main: 10, frame: 20, once: 90 }, s), []);
  const over = overBudget({ main: 15.1, frame: 34.1, once: 154 }, { main: 10, frame: 20, once: 90 }, s); assert.equal(over.length, 3);
  assert.match(over[0], /main 15\.1 > 15 \(10 on an ordinary machine, this one 1\.50x slower\)/);
});

test('code that got slower is over on a slow machine as well: twice the time is over at every speed', () => {
  for (const m of [1, 1.3, 1.6, MOST]) { const s = machineSpeed([at(m), at(m)], ORD); assert.equal(overBudget({ once: 70 * m }, { once: 90 }, s).length, 0, `unchanged at ${m}x`); assert.equal(overBudget({ once: 140 * m }, { once: 90 }, s).length, 1, `twice as slow at ${m}x`); }
});

test('past the most it allows, the limit stops growing and the check says the machine is too slow', () => {
  const s = machineSpeed([at(5), at(5)], ORD); assert.deepEqual([s.main, s.frame, s.tooSlow], [MOST, MOST, true]);
  assert.equal(overBudget({ once: 90 * MOST + 1 }, { once: 90 }, s).length, 1);
});

test('a reading that is missing or not a number leaves the limits as written, and never excuses anything', () => {
  for (const r of [[], [null, null], [{ main: NaN, frame: undefined }]]) assert.deepEqual([machineSpeed(r, ORD).main, machineSpeed(r, ORD).frame], [1, 1]);
  assert.deepEqual([machineSpeed([at(3)], undefined).main, machineSpeed([at(3)], { main: 0, frame: 0 }).frame], [1, 1]);
  assert.deepEqual(overBudget({ once: null, main: 5 }, { once: 1, main: 6 }), []); assert.deepEqual(overBudget({ main: 5 }, undefined), []);
});

test("the budgets file has the ordinary machine's figures, and the log line says how this one compared", () => {
  const B = JSON.parse(readFileSync(new URL('../scripts/perf/budgets.json', import.meta.url), 'utf8')); assert.ok(B._machine.main > 0 && B._machine.frame > 0);
  const line = machineLine([{ group: 'flats', name: 'Pencil brush', main: 15, frame: 16, machine: [B._machine, B._machine] }], B);
  assert.ok(line.includes(`(ordinary ${B._machine.main}, ${B._machine.frame}); the Studio used 50% of its main budgets as written and 50% of its frame budgets`), line);
});
