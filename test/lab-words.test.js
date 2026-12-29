import test from 'node:test';
import assert from 'node:assert/strict';
import { cadFromWords, matchBases, CREATE_COLOURS } from '../src/lab-words.js';
import { baseOf, cookRecipe, allBases, MAX_PARTS } from '../src/lab-recipe.js';
import { partOf } from '../src/lab-flats.js';
import { clearPage, cadPng } from '../src/lab-cad.js';

const first = w => { const r = cadFromWords(w); return r.options[0] ? baseOf(r.options[0].base).label : ''; };

test('words find the piece they name', () => {
  for (const [w, label] of [['boxy black hoodie with a cargo pocket', /Boxy hoodie/], ['camp collar shirt in sage', /^Camp-collar shirt$/], ['wide leg jeans', /Wide-leg jeans/], ['olive cargo pants', /^Cargo pants$/], ['tote bag', /^Tote bag$/], ['baseball cap', /cap/i], ['ceramic mug', /^Mug$/], ['t-shirt', /^Classic tee$/],
    ['denim jacket', /^Denim jacket$/], ['zip hoodie', /^Zip hoodie$/], ['plush bear', /bear/i], ['trench coat', /trench/i], ['high top sneaker', /high-top/i], ['quarter zip fleece', /Quarter-zip/], ['pleated skirt', /Pleated/]]) assert.match(first(w), label, `${w} → ${first(w)}`);
  assert.deepEqual(cadFromWords('a chair').options, [], 'nothing is made up for a piece we have no drawing of'); assert.deepEqual(matchBases(''), []); assert.deepEqual(cadFromWords('').options, []);
});

test('the colour and the details asked for go on, and what cannot be drawn is said', () => {
  const r = cadFromWords('Boxy black hoodie with a cargo pocket and a two-way zip and a corduroy collar'), o = r.options[0];
  assert.equal(r.colour.name, 'Black'); assert.deepEqual(o.parts.map(id => partOf(id).kind).sort(), ['pockets', 'zips']); assert.deepEqual(r.missed, ['corduroy collar']);
  assert.equal(cadFromWords('forest green tee').colour.name, 'Forest green', 'the longer colour name wins'); assert.equal(cadFromWords('a tee').colour, null);
  const tee = cadFromWords('heavyweight tee with chest pocket, vintage wash').options[0]; assert.deepEqual(tee.addons, ['chest-pocket', 'wash-vintage']);
  assert.deepEqual(cadFromWords('cargo pants with cargo pockets').options[0].parts, [], 'a detail the sketch already draws is not drawn twice');
});

test('what is picked from the library wins over the words, and every answer can be drawn', () => {
  const r = cadFromWords('a red mug', { base: 'hoodie', parts: ['own-ring-d', 'own-snap-cap'], colour: { name: 'Olive', hex: '#5b5f3a' } });
  assert.deepEqual(r.options.map(o => o.base), ['hoodie']); assert.deepEqual(r.options[0].parts, ['own-ring-d', 'own-snap-cap']); assert.equal(r.colour.name, 'Olive');
  assert.deepEqual(cadFromWords('', { base: 'st:mug', parts: ['own-ring-d'] }).options[0].parts, [], 'a mug takes no D-ring');
  for (const w of ['black hoodie with zip and snap and d-ring and cargo pocket and buckle and carabiner and eyelet and rivet and toggle and label', 'cream crewneck', 'running shoes', 'backpack']) for (const o of cadFromWords(w).options) { assert.ok(o.parts.length <= MAX_PARTS); const c = cookRecipe({ base: o.base, addons: o.addons, parts: o.parts }); assert.ok(!c.error, `${w}: ${c.error}`); }
  assert.ok(CREATE_COLOURS.length > 15 && CREATE_COLOURS.every(c => /^#[0-9a-f]{6}$/.test(c.hex)), 'every colour offered has its hex');
  // each base's own name finds it, or one called the same
  let hit = 0; const all = allBases(); for (const b of all) if (cadFromWords(b.label, {}, { limit: 4 }).options.some(o => baseOf(o.base).label === b.label)) hit++; assert.ok(hit / all.length > .9, `${hit} of ${all.length} bases are found by their own name`);
});

test('a CAD as a PNG has no page behind it', async () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10" width="100" height="100"><rect x="0" y="0" width="10" height="10" fill="#ffffff"/><rect x="3" y="3" width="4" height="4" fill="#ffffff"/></svg>';
  assert.equal((clearPage(svg).match(/<rect/g) || []).length, 1, 'the page goes, the white cloth stays');
  const png = await cadPng(svg, { width: 200, clear: true }); assert.equal(png.readUInt32BE(16), 200); assert.equal(png[25], 6, 'with transparency'); assert.equal((await cadPng(svg, { width: 200 }))[25], 2, 'a sheet keeps its white page');
});

test('what a piece is comes before how it is cut, and the plain one before one with details nobody asked for', () => {
  const first = t => { const r = cadFromWords(t); return allBases().find(b => b.id === r.options[0].base).label; };
  assert.match(first('cropped puffer jacket in burgundy'), /puffer/i); assert.equal(first('track pants in charcoal').match(/cargo/i), null); assert.match(first('cargo track pants'), /cargo track/i);
  assert.match(first('cropped denim jacket'), /cropped denim/i); assert.match(first('boxy hoodie'), /boxy/i); assert.match(first('baggy cargo pants'), /baggy cargo/i);
});
