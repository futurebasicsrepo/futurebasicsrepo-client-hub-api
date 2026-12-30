import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RECIPE_BASES, RECIPE_ADDONS, COLOUR_SYSTEMS, addonsFor, cookRecipe, systemOf, cleanFit, toggleAddon, drawnOn, baseSketch, pocketless, RECIPE_GROUPS } from '../src/lab-recipe.js';
import { STYLES, drawingOf, renderSvg } from '../src/lab-flats.js';
import { FLAT_TEMPLATES } from '../src/lab-flat-templates.js';

test('every base cooks with all of its add-ons into clean flats', () => {
  for (const b of RECIPE_BASES) {
    const r = cookRecipe({ base: b.id, addons: addonsFor(b).map(a => a.id), system: 'earth' });
    assert.ok(!r.error, `${b.id}: ${r.error}`);
    // a collar draws the piece on the sketch that has it (a tee with a polo collar is a polo); otherwise it stays the base's style
    const neck = r.addons.map(id => RECIPE_ADDONS.find(a => a.id === id)).find(a => a.sketch?.[b.style]);
    assert.equal(r.params.style, neck ? neck.sketch[b.style][0] : b.style); assert.equal(r.category, STYLES[r.style].category);
    assert.equal(r.params.color, COLOUR_SYSTEMS[0].colours[0].hex);
    assert.equal(r.colourways.length, 4);
  }
});

test('add-ons only go on the bases they suit, and only one of a kind', () => {
  assert.ok(addonsFor('hoodie').some(a => a.id === 'kangaroo'));
  assert.ok(!addonsFor('pants').some(a => a.id === 'kangaroo'));
  const r = cookRecipe({ base: 'pants', addons: ['slant-pockets', 'jean-pockets', 'kangaroo'] });
  assert.deepEqual(r.addons, ['slant-pockets']); // the second front pocket and the kangaroo are dropped
});

test('a detail the chosen sketch already draws is not drawn again', () => {
  const h = cookRecipe({ base: 'hoodie', addons: ['kangaroo'] });
  assert.match(h.sketch, /hood/i); assert.equal(h.params.edits.length, 0); // a hoodie sketch has its kangaroo pocket
  const c = cookRecipe({ base: 'crewneck', addons: ['kangaroo'] });
  assert.deepEqual(c.params.edits.map(e => e.kind), ['pocket-kangaroo']); // a crew does not, so it is added
  const cargo = cookRecipe({ base: 'pants', addons: ['cargo'] });
  assert.match(cargo.template, /cargo/); // the add-on picks the cargo sketch
});

test('a pair of pockets is mirrored, and the next colour is the stitching', () => {
  const r = cookRecipe({ base: 'tee', addons: ['chest-pocket'], system: 'mono', colour: 1 });
  assert.equal(r.params.color, '#f2efe6'); assert.equal(r.params.edits[0].thread, '#3a3a3e');
  assert.deepEqual(r.colourways.map(c => c.name), ['Off white', 'Charcoal', 'Heather grey', 'Black']);
  const s = cookRecipe({ base: 'crewneck', addons: [], system: 'mono' });
  assert.equal(s.params.edits.length, 0);
});

test('a colour system of our own, and the errors', () => {
  const own = systemOf({ name: 'Ours', colours: [{ name: 'Teal', hex: '#00AAAA' }, { hex: 'nope' }] });
  assert.deepEqual(own.colours, [{ name: 'Teal', hex: '#00aaaa' }]);
  assert.equal(cookRecipe({ base: 'tee', system: { colours: [] } }).error, 'That colour system is not known');
  assert.equal(cookRecipe({ base: 'nope' }).error, 'Choose a base to start from');
  assert.ok(RECIPE_ADDONS.every(a => a.on === null || a.on.every(s => STYLES[s]))); // an add-on for any base (contrast) has no list
});

test('women\'s pieces, hats and a tote are on the menu, each with add-ons that suit it', () => {
  for (const id of ['dress', 'skirt', 'cami', 'bodysuit', 'coat', 'bucket', 'beanie', 'tote']) assert.ok(RECIPE_BASES.some(b => b.id === id), id);
  assert.deepEqual(addonsFor('tote').map(a => a.id).sort(), ['contrast', 'front-pocket', 'zip-pocket']);
  assert.deepEqual(addonsFor('beanie'), []); // nothing to add to a beanie, and so no contrast either
  assert.ok(addonsFor('skirt').some(a => a.id === 'slant-side') && addonsFor('dress').some(a => a.id === 'zip-front'));
});

test('a collar is drawn by the sketch that has it, one at a time, and contrast colours the pockets', () => {
  const r = cookRecipe({ base: 'tee', addons: ['neck-polo', 'neck-johnny', 'chest-pocket', 'contrast'], system: 'coastal' });
  assert.deepEqual(r.addons, ['neck-polo', 'chest-pocket', 'contrast']); // the second collar is dropped
  // the collar is not laid over the tee's crew neck: the piece is drawn on the polo sketch, and becomes a polo
  assert.equal(r.style, 'polo'); assert.equal(r.template, 'polo-classic-polo'); assert.ok(!r.params.edits.some(e => e.type === 'part'));
  const pocket = r.params.edits.find(e => e.kind === 'pocket-patch');
  assert.equal(pocket.color, '#e9ece6'); assert.equal(r.colourIndex, 0);
  assert.equal(cookRecipe({ base: 'tee', addons: ['chest-pocket'], system: 'coastal' }).params.edits[0].color, ''); // no contrast: the pocket is the garment's colour
  assert.match(r.name, /classic polo with chest pocket/); assert.equal(r.silhouette, 'Classic polo');
  // every collar names a sketch that exists, of the style it says
  for (const a of RECIPE_ADDONS.filter(x => x.sketch)) for (const [base, [style, id]] of Object.entries(a.sketch)) {
    const t = FLAT_TEMPLATES.find(x => x.id === id); assert.ok(t && t.style === style, `${a.id} on ${base}: ${id}`);
    assert.ok(addonsFor(RECIPE_BASES.find(b => b.style === base)?.id || base).some(x => x.id === a.id) || !RECIPE_BASES.some(b => b.style === base), `${a.id} is offered on ${base}`);
  }
  assert.equal(cookRecipe({ base: 'crewneck', addons: ['neck-rugby'] }).template, 'polo-rugby-collar-sweatshirt');
});

test('fitting it together: the base\'s width and length stretch the sketch, and each add-on is sized and moved', () => {
  assert.deepEqual(cleanFit({ m: { width: 9, length: 'x' }, adjust: { 'chest-pocket': { size: 1.42 }, 'BAD id': { size: 2 }, kangaroo: { size: 1, dy: 0 } } }),
    { m: { width: 6 }, adjust: { 'chest-pocket': { size: 1.4, dy: 0, dx: 0 } } }); // clamped, rounded, and nothing kept that changes nothing
  const plain = cookRecipe({ base: 'tee', addons: ['chest-pocket'] }), d0 = drawingOf(plain.params);
  const wide = cookRecipe({ base: 'tee', addons: ['chest-pocket'], fit: { m: { width: 4 } } }), short = cookRecipe({ base: 'tee', addons: ['chest-pocket'], fit: { m: { length: -4 } } });
  assert.equal(wide.params.m.chest, plain.params.m.chest + 2); assert.equal(short.params.m.length, plain.params.m.length - 4);
  // wider: the drawing is wider for the same height; shorter: the same width, less tall
  assert.ok(drawingOf(wide.params).sx < d0.sx && Math.abs(drawingOf(wide.params).sy - d0.sy) < 1e-9);
  assert.ok(drawingOf(short.params).sy > d0.sy && Math.abs(drawingOf(short.params).sx - d0.sx) < 1e-9);
  const big = cookRecipe({ base: 'tee', addons: ['chest-pocket'], fit: { adjust: { 'chest-pocket': { size: 1.5, dy: -1, dx: .5 } } } });
  const p0 = plain.params.edits[0], p1 = big.params.edits[0];
  assert.equal(p1.w, Math.round(p0.w * 1.5 * 8) / 8); assert.equal(p1.y, p0.y - 1); assert.equal(p1.x, p0.x + .5);
  assert.deepEqual(big.fit.adjust['chest-pocket'], { size: 1.5, dy: -1, dx: .5 });
  // a pair moves apart (or closer) together, mirrored
  const pair = cookRecipe({ base: 'skirt', addons: ['slant-side'], fit: { adjust: { 'slant-side': { dx: 1 } } } }).params.edits, pair0 = cookRecipe({ base: 'skirt', addons: ['slant-side'] }).params.edits;
  assert.equal(Math.abs(pair[0].x), Math.abs(pair0[0].x) + 1); assert.equal(pair[1].x, -pair[0].x);
});

// what a client sees: every chip on the menu changes the drawing, or says the sketch already has it
test('every add-on a base offers changes the drawing, or is shown as already on the sketch', () => {
  const look = r => JSON.stringify([r.template, r.style, r.params.edits.map(e => [e.kind, e.x, e.y, e.w, e.h, e.color]), r.params.options || null, r.params.neckline || null, r.params.wash || null, r.params.distress || null, r.params.crop || 0]);
  for (const b of RECIPE_BASES) {
    const plain = look(cookRecipe({ base: b.id })), drawn = drawnOn(b);
    for (const a of addonsFor(b)) {
      if (drawn.includes(a.id)) continue;
      // contrast colours the pockets: it is checked with a pocket on
      const pocket = addonsFor(b).find(x => cookRecipe({ base: b.id, addons: [x.id] }).params.edits.some(e => /^pocket/.test(e.kind)));
      if (a.contrast) { if (pocket) assert.notEqual(look(cookRecipe({ base: b.id, addons: [pocket.id, a.id], system: 'coastal' })), look(cookRecipe({ base: b.id, addons: [pocket.id], system: 'coastal' })), `contrast on ${b.id}`); continue; }
      assert.notEqual(look(cookRecipe({ base: b.id, addons: [a.id] })), plain, `${a.label} on ${b.label} changes nothing`);
    }
  }
  assert.ok(pocketless('pants') && !pocketless('tee', ['chest-pocket'])); // contrast waits for a pocket it can colour
  assert.ok(drawnOn('tee-boxy').includes('cropped') && !drawnOn('tee').includes('cropped')); // the boxy tee's sketch is already cropped
  assert.ok(drawnOn('hoodie').includes('kangaroo')); // the pullover hoodie draws its kangaroo pocket
  assert.ok(!drawnOn('hoodie', ['cropped']).includes('kangaroo')); // the cropped hoodie does not, so it can be added
});

test('a second pocket in the same place replaces the first, and one change of sketch replaces another', () => {
  assert.deepEqual(toggleAddon(['chest-pocket'], 'flap-pocket', 'shirt'), ['flap-pocket']);
  assert.deepEqual(toggleAddon(['flap-pocket'], 'flap-pocket', 'shirt'), []);
  const s = cookRecipe({ base: 'shirt', addons: ['flap-pocket'] });
  assert.equal(s.params.edits.filter(e => /^pocket/.test(e.kind)).length, 1); // the shirt's sketch has no pocket of its own to stack it on
  assert.equal(baseSketch(RECIPE_BASES.find(b => b.id === 'shirt')), 'shirt-classic-shirt');
  const t = toggleAddon(['neck-polo'], 'neck-johnny', 'tee'); assert.deepEqual(t, ['neck-johnny']);
});

test('a button-down collar puts a button on each collar point', () => {
  const r = cookRecipe({ base: 'shirt', addons: ['neck-buttondown'] });
  const b = r.params.edits.filter(e => e.kind === 'button');
  assert.equal(b.length, 2); assert.equal(b[0].x, -b[1].x); assert.ok(b[0].y > 3 && b[0].y < 8, `${b[0].y}`);
});

test('a tote\'s handle is one strap: only the band takes the colour, the loop stays open', async () => {
  const { geometry, defaultParams, defaultDetail } = await import('../src/lab-flats.js');
  const g = geometry(defaultParams('tote', 'regular'), 'front'), handles = g.parts.filter(q => q.kind === 'outline' && q.d !== g.parts[0].d);
  assert.equal(handles.length, 1); assert.match(handles[0].d, /Z$/); // outer edge over and inner edge back, closed
  const b = defaultDetail('button', defaultParams('shirt', 'regular')); assert.ok(b.w <= .6 && b.x === 0, 'a button added by hand is button-sized');
});

test('a collar and cropped go together: the collar\'s sketch is cut shorter above its hem, sleeves kept', () => {
  assert.deepEqual(toggleAddon(['neck-shearling'], 'cropped', 'jacket'), ['neck-shearling', 'cropped']);
  assert.deepEqual(toggleAddon(['cropped'], 'neck-shearling', 'jacket'), ['cropped', 'neck-shearling']);
  const full = cookRecipe({ base: 'jacket', addons: ['neck-shearling'] }), crop = cookRecipe({ base: 'jacket', addons: ['neck-shearling', 'cropped'] });
  assert.equal(crop.template, 'jk-shearling-aviator-jacket'); assert.equal(crop.params.crop, 4);
  assert.equal(crop.params.m.length, full.params.m.length - 4); assert.equal(crop.params.m.sleeve, full.params.m.sleeve);
  assert.match(crop.name, /cropped shearling aviator jacket/i);
  assert.match(renderSvg(crop.params, 'front'), /-kt\)/, 'drawn cut');
  // on its own, cropped still uses the pack's own cropped sketch and is not cut again
  const alone = cookRecipe({ base: 'jacket', addons: ['cropped'] }); assert.equal(alone.template, 'jk-zip-blouson'); assert.ok(!alone.params.crop);
});

test('more add-ons: necklines, washes and wear, measured and written for the factory', () => {
  const r = cookRecipe({ base: 'crewneck', addons: ['neck-mock', 'cropped', 'wash-vintage', 'wear-edges'] });
  assert.equal(r.params.neckline, 'mock'); assert.equal(r.params.m.neckRib, 1.75);
  assert.deepEqual(r.params.wash, { type: 'stone', strength: 'medium' }); assert.equal(r.params.distress.focus, 'edges');
  assert.deepEqual(toggleAddon(['wash-acid'], 'wash-sun', 'tee'), ['wash-sun'], 'one wash at a time');
  assert.ok(RECIPE_GROUPS.includes('Wash & wear'));
});

// ---- every other base: the sketch pack, the product types, the library's bags and shoes, plush shapes and engineered products ----
test('the shelves carry everything there is a drawing of, each base once, and every one cooks', async () => {
  const { RECIPE_SHELVES, shelfBases, allBases, baseOf, isFlat, takesParts, takesCloth, RECIPE_PLUSH, RECIPE_OBJECTS } = await import('../src/lab-recipe.js');
  const { FLAT_TEMPLATES } = await import('../src/lab-flat-templates.js'), { BAG_TEMPLATES } = await import('../src/lab-bag-templates.js'), { FOOTWEAR_TEMPLATES } = await import('../src/lab-footwear-templates.js');
  const { GOODS } = await import('../src/lab-goods.js'), { STYLES } = await import('../src/lab-flats.js');
  const all = allBases(), ids = all.map(b => b.id), of = k => all.filter(b => b.kind === k);
  assert.equal(new Set(ids).size, ids.length, 'no base is listed twice');
  assert.equal(shelfBases('staples').length, RECIPE_BASES.length); assert.deepEqual(shelfBases('staples').map(b => b.id), RECIPE_BASES.map(b => b.id));
  // every sketch in the sketch pack is a base, on the shelf of what it is
  assert.equal(of('sketch').length, FLAT_TEMPLATES.length); for (const t of FLAT_TEMPLATES) assert.ok(baseOf(`sk:${t.id}`)?.sketch === t.id, t.id);
  assert.equal(of('bag').length, BAG_TEMPLATES.length); assert.equal(of('shoe').length, FOOTWEAR_TEMPLATES.length);
  // every product type the flats draw (but the catch-all "other") is a base
  const types = Object.keys(GOODS).filter(s => STYLES[s] && s !== 'other'); assert.deepEqual(of('type').map(b => b.style).sort(), [...types].sort());
  // the plush shapes and the engineered kinds are listed here by name: they stay in step with the pattern's and the assembly's own lists
  const { PLUSH_PRESETS } = await import('../src/lab-plush-parts.js'), { ARCHES } = await import('../src/lab-assembly.js');
  assert.deepEqual(RECIPE_PLUSH, Object.fromEntries(Object.entries(PLUSH_PRESETS).map(([k, p]) => [k, p.name]))); assert.equal(of('plush').length, 20);
  assert.deepEqual(cookRecipe({ base: 'plush:quad' }).start.body, { category: 'plush', name: 'Plush four-legged sitting', shape: 'quad' }, 'a recipe kept with an older body type still opens');
  assert.deepEqual(Object.keys(RECIPE_OBJECTS).sort(), Object.keys(ARCHES).filter(k => k !== 'custom').sort());
  for (const [k, [label, category]] of Object.entries(RECIPE_OBJECTS)) { assert.equal(label, ARCHES[k].label.split(' (')[0], k); assert.ok(['electronics', 'toys', 'home'].includes(category), k); assert.equal(category === 'electronics', ARCHES[k].kind === 'electronics', `${k}: an electronic is on the electronics category`); }
  // no shelf is empty, every base says which shelf it is on, and a staple with no sketch of its own (the beanie, the tote) is with its kind too
  for (const s of RECIPE_SHELVES) { const l = shelfBases(s.id); assert.ok(l.length > 0, `${s.label} has bases`); if (s.id !== 'staples') for (const b of l) assert.ok(b.shelf === s.id || RECIPE_BASES.includes(b), `${b.id} is on ${s.id}`); }
  assert.ok(shelfBases('headwear').some(b => b.id === 'beanie') && shelfBases('bags').some(b => b.id === 'tote'));
  // every base cooks: a flat into flats that draw, anything else into how it is started
  for (const b of all) {
    const r = cookRecipe({ base: b.id, system: 'earth' }); assert.ok(!r.error, `${b.id}: ${r.error}`); assert.ok(r.name && r.words && r.category, b.id);
    if (isFlat(b)) { assert.ok(r.params && !r.start && r.style === b.style, b.id); if (b.kind === 'sketch') assert.equal(r.template, b.sketch, `${b.id} is drawn on its sketch`); }
    else { assert.ok(r.start && !r.params && !takesParts(b) && !takesCloth(b) && addonsFor(b).length === 0, b.id); assert.match(r.start.via, /^\/v1\/lab\/concepts\/from-(library-bag|library-footwear|scratch)$/); }
  }
  // what is not a base is refused
  for (const id of ['sk:nope', 'st:tee', 'st:other', 'bag:nope', 'shoe:nope', 'plush:build', 'obj:custom', 'x:y', ':']) assert.ok(cookRecipe({ base: id }).error, id);
});

test('a sketch from the pack keeps its sketch: it takes its style\'s add-ons, but not the ones that swap the sketch for another', async () => {
  const { baseOf, sketchOf, reshapes } = await import('../src/lab-recipe.js');
  const v = cookRecipe({ base: 'sk:tee-vneck', addons: ['chest-pocket', 'neck-polo', 'cropped'], system: 'earth' });
  assert.equal(v.template, 'tee-vneck'); assert.equal(v.style, 'tee'); assert.deepEqual(v.addons, ['chest-pocket', 'cropped']);
  assert.ok(v.params.edits.some(e => e.id === 'r-chest-pocket') && v.params.crop === 4, 'the pocket is drawn and the sketch is cut shorter');
  const offered = addonsFor('sk:tee-vneck').map(a => a.id); for (const id of ['neck-polo', 'neck-johnny', 'neck-vneck', 'neck-halfzip']) assert.ok(!offered.includes(id), `${id} would swap the sketch`);
  for (const id of ['chest-pocket', 'placket', 'neck-mock', 'cropped', 'wash-acid', 'contrast']) assert.ok(offered.includes(id), id);
  // on trousers: the pocket add-ons stay (drawn, or shown as on the sketch), pleats (a different sketch) does not
  const tr = addonsFor('sk:pt-wide-leg-trousers').map(a => a.id); assert.ok(tr.includes('cargo') && tr.includes('back-welts') && !tr.includes('pleats'));
  for (const a of RECIPE_ADDONS) { assert.equal(sketchOf(a, baseOf('sk:tee-vneck')), null); assert.equal(reshapes(a, 'sk:tee-vneck'), false); }
  // the same add-on on the staple still swaps the sketch, as before
  assert.equal(cookRecipe({ base: 'tee', addons: ['neck-polo'] }).template, 'polo-classic-polo');
});

test('parts from the sketch pack go on a piece where that kind of part usually sits, and are sized and moved like an add-on', async () => {
  const { takesParts, MAX_PARTS, cleanFit: clean } = await import('../src/lab-recipe.js'), { FLAT_PARTS } = await import('../src/lab-flat-parts.js'), { defaultPart, renderSvg } = await import('../src/lab-flats.js');
  const pocket = FLAT_PARTS.find(p => p.kind === 'pockets'), zip = FLAT_PARTS.find(p => p.kind === 'zips'), button = FLAT_PARTS.find(p => p.kind === 'buttons');
  const r = cookRecipe({ base: 'hoodie', parts: [pocket.id, zip.id, pocket.id, 'not-a-part'], system: 'mono' });
  assert.deepEqual(r.parts, [pocket.id, zip.id], 'each part once, and only parts there are');
  const e = r.params.edits.find(x => x.id === `r-part-${pocket.id}`), d = defaultPart(pocket.id, r.params, 'front');
  assert.ok(e && e.type === 'part' && e.part === pocket.id && e.x === d.x && e.y === d.y && e.w === d.w && e.h === d.h, 'placed where a pocket usually goes');
  assert.match(r.words, new RegExp(`Parts: ${pocket.label.toLowerCase()}, ${zip.label.toLowerCase()}\\.`)); assert.ok(r.details.includes(pocket.label));
  assert.ok(renderSvg(r.params, 'front', { plain: true, scale: 0 }).includes(pocket.file), 'and it is drawn');
  // sized and moved under its own id (ids have numbers in them)
  const f = cookRecipe({ base: 'hoodie', parts: [pocket.id], fit: { adjust: { [pocket.id]: { size: 1.5, dy: 2, dx: -1 } } } }), q = f.params.edits.find(x => x.id === `r-part-${pocket.id}`);
  assert.ok(Math.abs(q.w - e.w * 1.5) < .13 && q.y === e.y + 2 && q.x === e.x - 1, JSON.stringify([e, q])); assert.deepEqual(clean({ adjust: { [pocket.id]: { size: 1.5 } } }).adjust[pocket.id], { size: 1.5, dy: 0, dx: 0 });
  // no more than the menu places, on anything cut and sewn; never on a product type or a base that is not a flat
  assert.equal(cookRecipe({ base: 'tee', parts: FLAT_PARTS.slice(0, 20).map(p => p.id) }).parts.length, MAX_PARTS);
  assert.ok(takesParts('tee') && takesParts('beanie') && takesParts('sk:tee-vneck') && !takesParts('st:mug') && !takesParts('bag:bag-tote') && !takesParts('obj:puck'));
  assert.deepEqual(cookRecipe({ base: 'st:mug', parts: [button.id] }).parts, []); assert.ok(cookRecipe({ base: 'beanie', parts: [button.id] }).parts.length === 1);
});

test('a base that is not a flat says how it is started: a bag and a shoe in the picked colour, a plush shape and an object as they are', async () => {
  const { takesCloth } = await import('../src/lab-recipe.js');
  const bag = cookRecipe({ base: 'bag:bag-tote', system: 'earth', colour: 2 });
  assert.deepEqual(bag.start, { via: '/v1/lab/concepts/from-library-bag', body: { template: 'bag-tote', name: 'Sand structured tote', colour: { name: 'Sand', hex: '#d8c9a8' } } }); assert.equal(bag.category, 'bags');
  const shoe = cookRecipe({ base: 'shoe:footwear-lifestyle-court-low', name: '  My  court shoe ' });
  assert.deepEqual(shoe.start, { via: '/v1/lab/concepts/from-library-footwear', body: { template: 'footwear-lifestyle-court-low', name: 'My court shoe' } });
  assert.deepEqual(cookRecipe({ base: 'plush:bunny', system: 'earth' }).start, { via: '/v1/lab/concepts/from-scratch', body: { category: 'plush', name: 'Plush bunny', preset: 'bunny' } });
  assert.deepEqual(cookRecipe({ base: 'obj:turntable' }).start, { via: '/v1/lab/concepts/from-scratch', body: { category: 'electronics', name: 'Turntable', arch: 'turntable' } });
  assert.equal(cookRecipe({ base: 'obj:figure' }).start.body.category, 'toys'); assert.equal(cookRecipe({ base: 'obj:case' }).start.body.category, 'home');
  assert.equal(cookRecipe({ base: 'bag:bag-tote', system: 'nope' }).error, 'That colour system is not known');
  // a product type is a flat: drawn from its measurements in the picked colour; a cloth only for what is sewn from one
  const mug = cookRecipe({ base: 'st:mug', system: 'mono', colour: 1 }); assert.ok(mug.params && mug.style === 'mug' && mug.params.color === '#f2efe6' && mug.name === 'Off white mug' && mug.template === null);
  assert.ok(takesCloth('tee') && takesCloth('st:pillow') && takesCloth('st:socks') && !takesCloth('st:mug') && !takesCloth('st:poster') && !takesCloth('plush:bear'));
});

test('the cloth is ranked for the piece as it stands: a hoodie\'s fleece first, and a different cloth first for leggings', async () => {
  const { rankFabrics } = await import('../src/lab-fabric-fit.js'), { BUILTIN_MATERIALS } = await import('../src/lab-materials.js');
  const cloth = BUILTIN_MATERIALS.filter(m => m.kind === 'fabric'), first = style => rankFabrics(style, cloth)[0], tiers = style => rankFabrics(style, cloth).map(m => m.fit.tier);
  // a best cloth comes first and what does not suit never comes before what does (the page then shows them by tier: best, also suits, works with changes, and the rest folded away)
  for (const base of ['hoodie', 'shirt', 'sk:tee-vneck', 'pants']) { const style = cookRecipe({ base }).style, t = tiers(style), best = t.filter(x => x === 'best').length;
    assert.ok(best > 0 && t[0] === 'best', `${base}: a best cloth first`); assert.ok(t.indexOf('no') === -1 || t.indexOf('no') > t.lastIndexOf('good'), `${base}: what does not suit comes after what does`); }
  assert.match(first(cookRecipe({ base: 'hoodie' }).style).name, /fleece|terry/i); assert.notEqual(first('hoodie').name, first('leggings').name); assert.ok(['best', 'good'].includes(first('leggings').fit.tier) && first('leggings').fit.verdict === 'good', 'a cloth that suits leggings comes first for leggings');
  // a collar that makes the tee a polo ranks the cloth for a polo
  assert.equal(cookRecipe({ base: 'tee', addons: ['neck-polo'] }).style, 'polo');
});
