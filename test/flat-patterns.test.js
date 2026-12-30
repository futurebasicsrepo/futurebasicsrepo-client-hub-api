// A sketch's repeating fill (rib, mesh) placed thousands of units off the page overflows the renderer once the picture is large: every crewneck
// asked for as a transparent PNG failed. scripts/flat-templates/tame-patterns.mjs moves them by whole repeats, which changes nothing in the drawing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { matrixOf, tame } from '../scripts/flat-templates/tame-patterns.mjs';
import { flatPicture } from '../src/make-demo.js';

const DIR = new URL('../src/flat-templates/', import.meta.url);

test('every sketch keeps its repeating fills on the page', () => {
  const off = readdirSync(DIR).filter(f => f.endsWith('.svg')).filter(f => { const t = readFileSync(new URL(f, DIR), 'utf8'); return /<pattern/.test(t) && tame(t) !== t; });
  assert.deepEqual(off, [], 'run node scripts/flat-templates/tame-patterns.mjs');
});

test('a fill is moved by whole repeats of itself, so the drawing is the same', () => {
  const said = 'translate(-9658.49 3560.75) rotate(128.71) scale(1 -1)', svg = `<svg><pattern id="a" width="10" height="26.42" patternUnits="userSpaceOnUse" patternTransform="${said}"/><pattern id="b" xlink:href="#a" patternTransform="translate(-2460.99 36.83)"/></svg>`, out = tame(svg);
  const [t1, t2] = [...out.matchAll(/patternTransform="([^"]*)"/g)].map(m => m[1]);
  for (const [was, now] of [[said, t1], ['translate(-2460.99 36.83)', t2]]) {
    const [a, b, c, d, e, f] = matrixOf(was), n = matrixOf(now), dx = n[4] - e, dy = n[5] - f, det = a * d - b * c, i = (d * dx - c * dy) / det / 10, j = (a * dy - b * dx) / det / 26.42;
    assert.ok(Math.abs(n[4]) < 40 && Math.abs(n[5]) < 40, now); assert.ok(Math.abs(i - Math.round(i)) < 0.005 && Math.abs(j - Math.round(j)) < 0.005, `${i} ${j}`); assert.deepEqual(n.slice(0, 4).map(v => v.toFixed(5)), [a, b, c, d].map(v => v.toFixed(5)));
  }
  assert.equal(tame(out), out, 'and running it again changes nothing');
});

test('the crewneck draws as the transparent picture the shop asks for', async () => {
  for (const view of ['front', 'back']) { const png = await flatPicture({ base: 'crewneck', addons: [], system: { name: 'Colour', colours: [{ name: 'Black', hex: '#141416' }] } }, view, 1000, 'webp', true); assert.ok(png && png.length > 5000, view); }
});
