// City Circuit, the racing game on the shop: the rules the hub holds (src/race.js), the circuits (src/race/circuits.json) and the game's
// own driving (src/race/game.js, run here with no browser).
import test from 'node:test';
import { gzipSync } from 'node:zlib';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import vm from 'node:vm';
import sharp from 'sharp';
import { CITIES, CARS, TIERS, SKATE, skateKey, isSkateKey, checkSkate, seal, unseal, customerOf, customerToken, leastMs, checkFinish, receiptFresh, owed, newCode, progressOf, raceMetres, rewardEmail } from '../src/race.js';

const src = name => readFileSync(new URL(`../src/${name}`, import.meta.url), 'utf8');
const { circuits, runs } = JSON.parse(src('race/circuits.json'));
const win = {}; vm.runInNewContext(src('race/game.js'), { URL, URLSearchParams, window: win, document: {}, localStorage: { getItem: () => null, setItem() {} }, performance, console });
const G = win.FBRace;
vm.runInNewContext(src('race/skate.js'), { window: win, document: {}, console }); // the skate run's rules, with no browser either
const S = win.FBSkate;
vm.runInNewContext(src('race/falls.js'), { window: win }); vm.runInNewContext(src('race/roam.js'), { window: win, console }); const M = win.FBRoam; // how the board rides, anywhere in the city

test('a signed note reads back only with the secret and the kind it was sealed with', () => {
  const t = seal('s3', 'run', { id: 'a', city: 'paris', at: 5 });
  assert.deepEqual(unseal('s3', 'run', t), { id: 'a', city: 'paris', at: 5 });
  assert.equal(unseal('other', 'run', t), null);
  assert.equal(unseal('s3', 'receipt', t), null, 'a run ticket is not a receipt');
  const [k, body, sig] = t.split('.'); const forged = Buffer.from(JSON.stringify({ id: 'a', city: 'tokyo', at: 5 })).toString('base64url');
  assert.equal(unseal('s3', 'run', `${k}.${forged}.${sig}`), null, 'a changed payload is refused');
  for (const junk of ['', null, 'run', 'run..', `${k}.${body}.`]) assert.equal(unseal('s3', 'run', junk), null);
});

test('the shop\'s customer token names the customer only when the shared secret signed it, and only for two days', () => {
  const now = Date.UTC(2026, 11, 25), t = customerToken('7654321098765', 'shh', now);
  assert.equal(customerOf(t, 'shh', now), '7654321098765');
  assert.equal(customerOf(t, 'wrong', now), null);
  assert.equal(customerOf(t, '', now), null, 'no secret set: nobody is signed in');
  assert.equal(customerOf(t.replace(/^7/, '8'), 'shh', now), null, 'another customer\'s id with this signature');
  assert.equal(customerOf(t, 'shh', now + 47 * 3600_000), '7654321098765');
  assert.equal(customerOf(t, 'shh', now + 49 * 3600_000), null, 'too old');
  assert.equal(customerOf(customerToken('1', 'shh', now + 3600_000), 'shh', now), null, 'dated in the future');
  for (const junk of ['', 'abc', '1.2.3', null, undefined]) assert.equal(customerOf(junk, 'shh', now), null);
});

test('a finish is believed only on its own ticket, for its own city, in a time the circuit allows', () => {
  const now = 1_800_000_000_000, lengthM = 4400, ticket = { id: 'r1', city: 'tokyo', at: now - 100_000 };
  const ok = checkFinish({ ticket, city: 'tokyo', timeMs: 92_500.4, position: 2, lengthM, now });
  assert.deepEqual(ok, { ok: { city: 'tokyo', timeMs: 92_500, position: 2, win: true } });
  assert.equal(checkFinish({ ticket, city: 'tokyo', timeMs: 92_500, position: 4, lengthM, now }).ok.win, false, 'fourth is not a win');
  assert.match(checkFinish({ ticket: null, city: 'tokyo', timeMs: 92_500, position: 1, lengthM, now }).error, /not started here/);
  assert.match(checkFinish({ ticket, city: 'paris', timeMs: 92_500, position: 1, lengthM, now }).error, /another city/);
  assert.match(checkFinish({ ticket, city: 'tokyo', timeMs: leastMs(lengthM) - 1, position: 1, lengthM, now }).error, /not possible/, 'quicker than the circuit can be driven');
  assert.match(checkFinish({ ticket, city: 'tokyo', timeMs: 110_000, position: 1, lengthM, now }).error, /not possible/, 'longer than the time since the start');
  assert.match(checkFinish({ ticket: { ...ticket, at: now - 3 * 3600_000 }, city: 'tokyo', timeMs: 92_500, position: 1, lengthM, now }).error, /too long ago/);
  for (const position of [0, 7, 'x', null]) assert.match(checkFinish({ ticket, city: 'tokyo', timeMs: 92_500, position, lengthM, now }).error, /cannot be read/);
  assert.equal(receiptFresh({ city: 'tokyo', at: now - 86400_000 }, now), true);
  assert.equal(receiptFresh({ city: 'tokyo', at: now - 15 * 86400_000 }, now), false);
  assert.equal(receiptFresh({ city: 'atlantis', at: now }, now), false);
});

test('the first win earns 10%, all seven cities 20%, each once', () => {
  assert.deepEqual(TIERS.map(t => [t.percent, t.needs]), [[10, 1], [20, 7]]);
  assert.deepEqual(owed([]), []);
  assert.deepEqual(owed(['paris']).map(t => t.tier), ['first']);
  assert.deepEqual(owed(['paris', 'paris', 'atlantis', 'tokyo']).map(t => t.tier), ['first'], 'a repeat and an unknown city add nothing');
  assert.deepEqual(owed(['paris'], ['first']), []);
  assert.deepEqual(owed(CITIES, ['first']).map(t => t.percent), [20]);
  assert.deepEqual(owed(CITIES, ['first', 'all']), []);
  assert.deepEqual(owed(CITIES).map(t => t.tier), ['first', 'all'], 'a player who hands in seven receipts at once gets both');
  const code = newCode(10); assert.match(code, /^RACE10-[A-HJ-NP-Z2-9]{6}$/); assert.notEqual(code, newCode(10));
  assert.equal(newCode(20, n => Buffer.alloc(n)), 'RACE20-AAAAAA');
  const p = progressOf([{ city: 'paris', best_ms: '91000', position: 2 }], [{ tier: 'first', percent: 10, code: 'RACE10-AAAAAA', expires_at: 'x', sent_to: null }, { tier: 'all', percent: 20, code: null }]);
  assert.deepEqual(p.wins, { paris: { bestMs: 91000, pos: 2 } }); assert.deepEqual(p.rewards.map(r => r.code), ['RACE10-AAAAAA'], 'a reward with no code yet is not shown');
});

test('the email carries the code, what it is worth, until when, and a link that applies it', () => {
  const m = rewardEmail({ code: 'RACE10-7KQ2MX', percent: 10, tier: 'first', expires_at: '2027-01-24T02:00:00Z' }, { shopUrl: 'https://thefuturebasics.com', name: 'Ada <b>', esc: v => String(v).replace(/</g, '&lt;') });
  assert.equal(m.subject, 'Your City Circuit code: 10% off'); assert.match(m.title, /10% off/);
  assert.ok(m.body.includes('RACE10-7KQ2MX') && m.body.includes('https://thefuturebasics.com/discount/RACE10-7KQ2MX?redirect=%2Fcollections%2Fall'));
  assert.match(m.body, /10% off one order, on your account \(Ada &lt;b>\), until January 24\./); assert.match(m.body, /First win on the board/);
  assert.match(rewardEmail({ code: 'RACE20-AAAAAA', percent: 20, tier: 'all', expires_at: '2027-01-24T02:00:00Z' }, { shopUrl: 'https://thefuturebasics.com' }).body, /All seven cities/);
});

test('the seven circuits are closed loops on real ground, and the game and the hub name the same cities and cars', () => {
  assert.deepEqual(circuits.map(c => c.id), CITIES); assert.deepEqual([...G.ORDER], CITIES); assert.deepEqual(Object.keys(G.CARS), CARS);
  const names = Object.values(G.CARS).map(c => c.name); assert.equal(new Set(names).size, names.length);
  // our own names: no car maker's model name, and no racing series
  for (const n of names) assert.doesNotMatch(n, /\bGT-?R\b|\bF1\b|Formula ?(1|One)|Nissan|Ferrari|Porsche|Skyline|Gran Turismo/i, n);
  const where = { philadelphia: [39.95, -75.17], 'san-francisco': [37.79, -122.41], 'las-vegas': [36.12, -115.17], paris: [48.86, 2.32], tokyo: [35.68, 139.76], 'hong-kong': [22.28, 114.16], london: [51.5, -0.13] };
  for (const c of circuits) {
    assert.ok(c.points.length > 200 && c.lengthM > 2000 && c.lengthM < 7000, `${c.id} ${c.lengthM} m`);
    const [lat, lng] = where[c.id]; for (const [a, b] of c.points) assert.ok(Math.abs(a - lat) < 0.06 && Math.abs(b - lng) < 0.06, `${c.id} strays from the city`);
    const t = G.buildTrack(c), P = t.P, first = P[0], last = P[P.length - 1];
    assert.ok(Math.hypot(first.x - last.x, first.y - last.y) < 20, `${c.id} does not close`);
    for (let i = 1; i < P.length; i++) assert.ok(Math.hypot(P[i].x - P[i - 1].x, P[i].y - P[i - 1].y) < 20, `${c.id} has a gap at ${i}`);
    assert.equal(raceMetres(c.lengthM) / c.lengthM, t.laps, `${c.id}: the hub and the game count the same laps`);
    assert.ok(leastMs(raceMetres(c.lengthM)) < 75_000, 'the least time the hub allows is well under any real race');
  }
});

test('every circuit runs on named streets past real landmarks, and each landmark has a model', () => {
  const city = src('race/city.js'); new Function('window', 'document', city)({}, {}); // the scenery's script parses
  const kinds = new Set([...city.matchAll(/^      (\w+)\((?:g(?:, l)?(?:, at)?)?\) \{/gm)].map(m => m[1])), dist = (a, b) => Math.hypot((a[1] - b[1]) * 111320 * Math.cos(a[0] * Math.PI / 180), (a[0] - b[0]) * 110540);
  // one a city is known by, on each circuit: the race has to go right past it
  const must = { philadelphia: ['City Hall', 'Philadelphia Museum of Art'], 'san-francisco': ['Ferry Building', 'Transamerica Pyramid'], 'las-vegas': ['Fountains of Bellagio', 'Sphere'], paris: ['Arc de Triomphe', 'Eiffel Tower'], tokyo: ['Tokyo Station', 'Ginza 4-chome, Wako clock'], 'hong-kong': ['Bank of China Tower', 'HSBC Building'], london: ['Big Ben', 'Buckingham Palace', 'London Eye'] };
  for (const c of circuits) {
    assert.ok(c.theme && c.theme.sky.length === 2 && c.theme.pal.length >= 4 && c.theme.kerb.length === 2, `${c.id}: its own colours`);
    assert.ok(c.streets.length >= 4 && c.streets.every(s => Number.isInteger(s[0]) && s[0] < c.points.length && s[1]), `${c.id}: street names`);
    assert.ok(c.streets.every((s, i) => !i || s[0] > c.streets[i - 1][0]), `${c.id}: streets in order`);
    const near = c.landmarks.filter(l => !l.far && (l.call ?? 280) > 0).map(l => ({ name: l.name, d: Math.min(...c.points.map(p => dist(p, l.at))) }));
    assert.ok(near.filter(l => l.d < 300).length >= 5, `${c.id}: passes ${near.filter(l => l.d < 300).length} landmarks`);
    for (const name of must[c.id]) { const l = near.find(x => x.name === name); assert.ok(l && l.d < 260, `${c.id}: ${name} is ${l ? Math.round(l.d) + ' m' : 'missing'} from the road`); }
    for (const l of c.landmarks) { assert.ok(kinds.has(l.kind), `${c.id}: no model for ${l.kind} (${l.name})`); assert.ok(Math.abs(l.at[0] - c.center[0]) < 0.08 && Math.abs(l.at[1] - c.center[1]) < 0.12, `${c.id}: ${l.name} is not in this city`); }
    assert.equal(new Set(c.landmarks.map(l => l.name)).size, c.landmarks.length, `${c.id}: a landmark listed twice`);
  }
  // the game can say which street a point is on
  const t = G.buildTrack(circuits.find(c => c.id === 'london')); assert.match(t.street(0), /Parliament|Westminster|Eastbound|Bridge/); assert.ok(circuits.find(c => c.id === 'london').streets.some(s => s[1] === 'The Mall'));
  assert.ok(circuits.find(c => c.id === 'tokyo').streets.some(s => /Harumi-dori · 晴海通り/.test(s[1])), 'Tokyo streets carry both scripts');
  const xy = t.toXY(51.5007, -0.1246), back = t.toLatLng(xy.x, xy.y); assert.ok(Math.abs(back.lat - 51.5007) < 1e-6 && Math.abs(back.lng + 0.1246) < 1e-6);
});

test('the picture: the renderer, the cars and the city each load as a script, and detail steps down in order', () => {
  const w = {}; for (const f of ['race/look.js', 'race/wordmark.js', 'race/roadcars.js', 'race/stable.js', 'race/bikes.js', 'race/cars.js', 'race/city.js']) new Function('window', 'document', src(f))(w, {});
  assert.equal(typeof w.FBLook.create, 'function'); assert.equal(typeof w.FBLook.road, 'function'); assert.equal(typeof w.FBCars.build, 'function'); assert.equal(typeof w.FBCity.build, 'function');
  // from least detail to most: sharper, then effects, then bigger shadows. The lowest still draws; nothing is ever below it.
  const L = w.FBLook.LEVELS; assert.equal(L.length, 4); for (let i = 1; i < L.length; i++) assert.ok(L[i].dpr >= L[i - 1].dpr && L[i].shadow >= L[i - 1].shadow && Number(L[i].post) >= Number(L[i - 1].post), `level ${i} is not less than level ${i - 1}`);
  assert.equal(L[0].post, false); assert.equal(L[0].shadow, 0);
  // every car the game can give has a body to draw: the open-wheel racer, the quad, or one of the road cars
  for (const [id, c] of Object.entries(G.CARS)) { const shape = c.shape === 'formula' ? 'open' : c.shape; assert.ok(shape === 'open' || shape === 'quad' || w.FBRoad.SHAPES[shape] || w.FBBike.SHAPES[shape], `${id}: no body for a ${c.shape}`); }
  // the race is driven with a stick on the left and Gas and Brake on the right, and fits a phone held on its side
  const game = src('race/game.js'), css = src('race/game.css'); assert.match(game, /data-stick/); assert.match(game, /data-g>Gas</); assert.match(game, /data-b>Brake</); assert.doesNotMatch(game, /fbr-pads/);
  // the car race's Gas and Brake share .fbr-btns with the soccer buttons: a rule that hides them must name the skate run or a passing state, never every HUD
  for (const [, sel, body] of css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)) if (/display:none|visibility:hidden/.test(body)) for (const one of sel.split(/,(?![^(]*\))/)) if (/\.fbr-btns\b/.test(one)) assert.match(one, /\.fbr-skate|\.fbr-hud\.(soccer|talk|mapped|replay)\b/, `hides Gas and Brake in the car race: ${one.trim()}`);
  assert.match(css, /\.fbr-stick\{[^}]*left:/); assert.match(css, /\.fbr-btns\{[^}]*right:/); assert.match(css, /@media \(max-height:500px\) and \(orientation:landscape\)/); assert.match(css, /min-height:min\(520px,100dvh\)/);
  // four views from one button, the two driving settings on the home screen, and the photographed sky and road beside the game's other files
  assert.match(game, /VIEWS = \['chase', 'cockpit', 'far', 'hood'\]/); assert.match(game, /data-cam/); assert.match(src('race/home.js'), /data-steer/); assert.match(src('race/home.js'), /data-brake/); assert.match(game, /fbrace\.steer', 'manual'/);
  for (const f of ['sky-day.jpg', 'road-asphalt.jpg', 'road-asphalt-n.jpg', 'road-pave.jpg', 'road-pave-n.jpg']) assert.ok(existsSync(new URL(`../src/race/real/${f}`, import.meta.url)), `${f} is missing`);
  assert.match(src('race/look.js'), /SKIES = \{ day: \{ file: 'sky-day\.jpg'/); assert.equal(circuits.find(c => c.id === 'philadelphia').theme.photoSky, 'day');
  // the game asks the hub for three.js, not another site
  assert.match(src('race/game.js'), /import\(assets \+ THREE_PATH\)/); assert.doesNotMatch(src('race/game.js') + src('race/look.js'), /cdnjs|unpkg|jsdelivr/);
});

test('Philadelphia is drawn from its real buildings: outlines clear of the road, a front and a height each, and the ground photograph under the course', () => {
  const real = JSON.parse(src('race/real/philadelphia.json')), c = circuits.find(x => x.id === 'philadelphia'), t = G.buildTrack(c), P = t.P;
  assert.equal(c.real, true, 'circuits.json says Philadelphia has its real buildings'); assert.ok(circuits.filter(x => x.real).every(x => existsSync(new URL(`../src/race/real/${x.id}.json`, import.meta.url))));
  assert.ok(real.buildings.length > 1500, `${real.buildings.length} buildings`); assert.match(real.source, /OpenStreetMap/);
  // a front is a photograph that is there, with whole windows and floors to repeat
  for (const f of real.fronts.filter(x => x.file)) { assert.ok(existsSync(new URL(`../src/race/real/${f.file}`, import.meta.url)), `${f.file} is missing`); assert.ok(f.w > 5 && f.h > 5 && f.bays >= 1 && f.floors >= 1); }
  const toRoad = (x, y) => { let best = Infinity; for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length], dx = b.x - a.x, dy = b.y - a.y, L = dx * dx + dy * dy || 1, k = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / L)); best = Math.min(best, Math.hypot(x - a.x - dx * k, y - a.y - dy * k)); } return best; };
  let tall = 0; for (const b of real.buildings) { assert.ok(b[0] > 25 && b[0] <= 4200 && b[1] >= 0 && b[1] < b[0], 'a height in decimetres, above its base'); assert.ok(real.fronts[b[2]], 'a front that exists'); assert.ok(b.length >= 12 && b.length % 2 === 0, 'an outline of three points or more'); assert.ok(b[5] >= 0 && b[5] < b[0] - b[1], 'a pointed roof is shorter than its building'); if (b[0] > 1500) tall++; }
  assert.equal(real.version, 2); assert.ok(real.buildings.filter(b => b[5] > 0).length >= 40, 'spires and pointed roofs are there');
  assert.ok(tall >= 8, `${tall} towers over 150 m: the skyline is there`);
  // no wall stands in the race road (16 m of road and 5 m each side): checked on the buildings beside the course
  let closest = Infinity; for (const b of real.buildings.slice(0, 700)) for (let i = 6; i < b.length; i += 2) closest = Math.min(closest, toRoad(b[i] / 10, b[i + 1] / 10));
  assert.ok(closest > 13, `a building comes within ${closest.toFixed(1)} m of the centre line`);
  // the photograph covers the whole course, and both sizes of it are there
  const g = real.ground; assert.ok(g && existsSync(new URL(`../src/race/real/${g.file}`, import.meta.url)) && existsSync(new URL(`../src/race/real/${g.small}`, import.meta.url)));
  assert.ok(P.every(p => p.x > g.x0 + 300 && p.x < g.x1 - 300 && p.y > g.y0 + 300 && p.y < g.y1 - 300), 'the course is well inside the photograph'); assert.match(g.source, /public domain/);
  // the buildings a Philadelphian would name are called out as the car passes, and the town's people, murals and food carts are set
  const names = real.named.map(n => n[0]); for (const n of ['Masonic Temple', 'Academy of the Fine Arts', 'The Inquirer Building', 'Free Library of Philadelphia', 'Rodin Museum', 'Comcast Center', 'One Liberty Place']) assert.ok(names.includes(n), `${n} is not named`);
  assert.ok(real.named.every(n => n.length === 5 && n[3] > 5 && n[4] < 320), 'a named building has a place, a height and a distance from the road');
  assert.ok(real.fronts.some(f => f.file === 'front-limestone.jpg'), 'civic buildings wear limestone');
  assert.ok(c.theme.murals >= 6 && c.theme.carts.includes('CHEESESTEAKS') && c.theme.carts.includes('WATER ICE') && c.theme.wear.length >= 4 && new RegExp(c.theme.crowd).test('Benjamin Franklin Parkway'));
  // street names follow the road: Logan Circle is the circle, not the half of the course after it
  const st = c.streets, at = i => st.filter(x => x[0] <= i).pop()[1]; assert.equal(at(85), 'Logan Circle'); assert.match(at(150), /Parkway/); assert.match(at(230), /Spring Garden/); assert.match(at(450), /Broad/);
  assert.match(src('race/city.js'), /stats = \{|stats:/); assert.match(src('race/game.js'), /fbrScenery/);
  // the city's great buildings have models of their own, not the general ones: City Hall, the Basilica, the Institute, the Art Museum, the fountains
  const kinds = Object.fromEntries(c.landmarks.map(l => [l.name, l.kind]));
  assert.deepEqual([kinds['City Hall'], kinds['Cathedral Basilica'], kinds['The Franklin Institute'], kinds['Philadelphia Museum of Art'], kinds['Swann Fountain, Logan Circle'], kinds['LOVE Park']], ['phlcityhall', 'basilica', 'institute', 'artmuseum', 'swann', 'lovepark']);
  for (const k of Object.values(kinds)) assert.match(src('race/city.js'), new RegExp(`\\n      ${k}\\(g, l`), `no model for ${k}`);
  assert.ok(c.landmarks.find(l => l.name === 'Philadelphia Museum of Art').steps, 'the Art Museum keeps its steps (people stand on them)');
  // the real streets that cross the course: a crosswalk on the road, and a signal and the street's sign at each corner
  assert.ok(real.cross.length >= 18, `${real.cross.length} cross streets`); const signs = real.cross.map(x => x[1]);
  for (const nm of ['N 17TH ST', 'N 18TH ST', 'N 20TH ST', 'VINE ST', 'RACE ST', 'ARCH ST', 'CALLOWHILL ST']) assert.ok(signs.includes(nm), `${nm} does not cross the course`);
  assert.ok(real.cross.every(x => Number.isInteger(x[0]) && x[0] >= 0 && x[0] < P.length && x[2] >= 0 && x[2] < 180 && x[1] === x[1].toUpperCase()), 'a crossing has a point on the course, a sign and a bearing');
  assert.ok(real.cross.every((x, i) => i === 0 || x[0] - real.cross[i - 1][0] >= 4), 'crossings are in order and apart');
  assert.match(src('race/look.js'), /real\.cross/); assert.match(src('race/city.js'), /opts\.real\.cross/); assert.match(src('race/game.js'), /track, c, guide, real, \{ soft, bare: M\.bare \}\)/);
  // the real streets round the course are laid as asphalt between pavements, each with its width; a crossing knows how wide its street is
  assert.ok(real.roads.length > 300, `${real.roads.length} runs of street`);
  assert.ok(real.roads.every(row => row.length >= 5 && row.length % 2 === 1 && row[0] >= 60 && row[0] <= 200), 'a street has a width in decimetres and two points or more');
  assert.ok(real.cross.every(x => x[3] >= 60 && x[3] <= 200), 'a crossing carries the width of its street');
  for (const re of [/opts\.real\.roads/, /uGrain/, /stats0\.streets/, /stats0\.rooftops/, /stats0\.parked/, /stats0\.lamps/]) assert.match(src('race/city.js'), re);
  // trees are leaves, flags fly, walls darken at the pavement and photographed windows mirror the sky
  for (const re of [/alphaTest: 0\.5/, /customDepthMaterial/, /stats0\.flags/, /const grounded = /, /const glaze = /, /metalnessMap = both/]) assert.match(src('race/city.js'), re);
  // the game loads them from the hub, beside its other files, and says where they came from
  assert.match(src('race/game.js'), /assets \+ '\/real\/' \+ c\.id \+ '\.json'/);  assert.match(src('race-routes.js'), /race\/real\//);
});

// one race with no drawing: the player's hands are `input(run, player)` each frame. → where they finished and how
// `aid` is the driving aids: { steer: true } is assisted steering (the stick moves the car's line and the car follows the road); without it the stick turns the car
function race(c, carId, input, aid = { steer: true }, rain = false) {
  const track = G.buildTrack(c), me = rain ? G.inRain(G.CARS[carId]) : G.CARS[carId], { cars, rival } = G.makeGrid(track, me, G.ORDER.indexOf(c.id), carId), run = { track, cars, clock: 0, steer: 0, rival, mine: track.profile(me), aid };
  const profile = track.profile(rival), player = cars.find(k => k.me), dt = 1 / 60; let off = 0, frames = 0;
  while (player.prog < track.total && run.clock < 400_000) {
    run.clock += dt * 1000; G.step(run, dt, input(run, player, cars), profile, () => {}); frames++;
    const p = track.P[player.idx]; if (Math.abs((player.x - p.x) * -p.ty + (player.y - p.y) * p.tx) > 8.5) off++;
  }
  return { pos: G.placeOf(cars, player), seconds: run.clock / 1000, finished: player.prog >= track.total, offRoad: off / frames, track };
}

test('assisted steering: a driver who holds the gas and never steers stays on the road and finishes every city, but does not win; off the gas the car stops', () => {
  for (const c of circuits) {
    const r = race(c, 'formula', () => ({ x: 0, g: 1, b: 0 }));
    assert.ok(r.finished, `${c.id}: the car did not get round`);
    assert.ok(r.offRoad < 0.08, `${c.id}: off the road ${Math.round(r.offRoad * 100)}% of the time`);
    assert.ok(r.seconds > 45 && r.seconds < 240, `${c.id}: ${r.seconds.toFixed(1)} s`);
    assert.ok(r.seconds * 1000 > leastMs(raceMetres(c.lengthM)) * 1.5, `${c.id}: an honest lap is far from the time the hub refuses`);
    assert.ok(r.pos >= 4, `${c.id}: doing nothing finished P${r.pos}; a win has to be driven for`);
  }
  // the gas is the player's: off it the car rolls to a stop. The stick is analog: half over moves the car's line half as fast, and to the right is to the right
  const track = G.buildTrack(circuits[0]), me = G.CARS.formula, grid = () => { const { cars, rival } = G.makeGrid(track, me, 0, 'formula'); return { run: { track, cars, clock: 0, steer: 0, rival, mine: track.profile(me), aid: { steer: true } }, player: cars.find(k => k.me), profile: track.profile(rival) }; };
  const a = grid(); for (let i = 0; i < 240; i++) G.step(a.run, 1 / 60, { x: 0, g: 1, b: 0 }, a.profile); assert.ok(a.player.v > 20, `four seconds on the gas: ${a.player.v.toFixed(1)} m/s`);
  const rolling = a.player.v; for (let i = 0; i < 60; i++) G.step(a.run, 1 / 60, { x: 0, g: 0, b: 0 }, a.profile); assert.ok(a.player.v < rolling - 2 && a.player.v > rolling - 12, 'a second off the gas it has slowed, but not as a brake would');
  for (let i = 0; i < 1800; i++) G.step(a.run, 1 / 60, { x: 0, g: 0, b: 0 }, a.profile); assert.equal(a.player.v, 0, 'off the gas it rolls to a stop');
  const full = grid(), half = grid(), from = full.player.lane; for (let i = 0; i < 30; i++) { G.step(full.run, 1 / 60, { x: 1, g: 1, b: 0 }, full.profile); G.step(half.run, 1 / 60, { x: 0.5, g: 1, b: 0 }, half.profile); }
  assert.ok(from - full.run.line > 3.5 && Math.abs((from - full.run.line) - 2 * (from - half.run.line)) < 0.05, `the line moved ${(from - full.run.line).toFixed(2)} m with the stick right over and ${(from - half.run.line).toFixed(2)} m with it half over`);
});

test('assisted steering: a driver who closes up and pulls out to pass reaches the podium; one who sits on a kerb all race mostly does not', () => {
  // a person: sits in the tow of the car ahead, pulls out to the roomier side once close, and looks again every `react` seconds
  const human = react => { let target = null, t = 0, inp = { x: 0, g: 1, b: 0 }; return (run, player, cars) => {
    t += 1 / 60; if (t < react) return inp; t = 0;
    const line = run.line ?? 0, sP = run.track.P[player.idx].s, gap = k => { let g = k.s - sP; if (g > run.track.len / 2) g -= run.track.len; if (g < -run.track.len / 2) g += run.track.len; return g; };
    const a = cars.filter(k => !k.me && !k.done && k.s != null && gap(k) > -6 && gap(k) < 40).sort((x, y) => gap(x) - gap(y))[0];
    if (!a) target = null; else if (gap(a) > 9) target = a.off; else if (target == null || Math.abs(target - a.off) < 4) target = a.off > 0 ? a.off - 4.8 : a.off + 4.8;
    const T = target == null ? line : Math.max(-6.5, Math.min(6.5, target)); inp = { x: line < T - 0.6 ? -1 : line > T + 0.6 ? 1 : 0, g: 1, b: 0 }; return inp; // the line is measured to the left, the stick to the right
  }; };
  for (const react of [0.1, 0.4]) { // quick thumbs, and slow ones
    const places = circuits.map(c => race(c, 'formula', human(react)).pos);
    assert.ok(places.filter(p => p <= 3).length >= 6, `reacting every ${react}s: podiums in ${places.filter(p => p <= 3).length} of 7 cities (P${places.join(', P')})`);
  }
  const lazy = ['l', 'r'].flatMap(side => circuits.map(c => race(c, 'formula', () => ({ x: side === 'l' ? -1 : 1, g: 1, b: 0 })).pos));
  assert.ok(lazy.filter(p => p <= 3).length <= 7, `the stick held over all race reached the podium in ${lazy.filter(p => p <= 3).length} of 14 races`);
  // every circuit is over 3 km now, so each is one lap; a shorter one would be raced twice
  for (const c of circuits) assert.equal(G.buildTrack(c).laps, 1, c.id); assert.equal(raceMetres(2490), 4980);
});

// a hand on the stick: it turns the car toward a point up the road on the line it wants, as a driver does. `aim(run, player, cars)` is that line (metres left of the middle)
const hands = aim => (run, player, cars) => { const P = run.track.P, n = run.track.n, line = aim(run, player, cars), A = P[(player.idx + Math.max(1, Math.round((7 + player.v * 0.28) / 8))) % n];
  let d = Math.atan2(A.y + A.tx * line - player.y, A.x - A.ty * line - player.x) - player.h; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
  const turn = Math.min(2.2, player.spec.grip / Math.max(player.v, 7)), w = Math.max(-1, Math.min(1, -d * 8 / turn)); return { x: Math.sign(w) * Math.pow(Math.abs(w), 1 / 1.4), g: 1, b: 0 }; };

test('the stick turns the car: hands off it the car does not follow the road; a driver who steers gets round every city and can reach the podium', () => {
  // nobody steering: the car runs straight on at the first bend and spends the race on the wall, far from the podium
  for (const c of circuits.slice(0, 3)) { const r = race(c, 'formula', () => ({ x: 0, g: 1, b: 0 }), {}); assert.ok(r.offRoad > 0.3 && r.pos >= 5, `${c.id}: with nobody steering the car was off the road ${Math.round(r.offRoad * 100)}% of the time and finished P${r.pos}`); }
  // the stick is a wheel: right is right, and more stick is a tighter turn
  const track = G.buildTrack(circuits[0]), me = G.CARS.formula, go = x => { const { cars, rival } = G.makeGrid(track, me, 0, 'formula'), run = { track, cars, clock: 0, steer: 0, rival, mine: track.profile(me), aid: {} }, p = cars.find(k => k.me), h0 = p.h; for (let i = 0; i < 90; i++) G.step(run, 1 / 60, { x: i < 45 ? 0 : x, g: 1, b: 0 }, track.profile(rival)); return p.h - h0; };
  assert.ok(go(1) < -0.2 && go(-1) > 0.2 && Math.abs(go(1)) > Math.abs(go(0.5)) * 1.5 && go(0) === 0, `turned ${go(1).toFixed(2)} rad with the stick right over, ${go(0.5).toFixed(2)} half over, ${go(-1).toFixed(2)} left`);
  // a driver who holds the middle of the road gets round every city without leaving it
  for (const c of circuits) { const r = race(c, 'formula', hands(() => 0), {}); assert.ok(r.finished && r.offRoad < 0.05, `${c.id}: steering by hand, off the road ${Math.round(r.offRoad * 100)}% of the time`); assert.ok(r.seconds * 1000 > leastMs(raceMetres(c.lengthM)) * 1.5, `${c.id}: ${r.seconds.toFixed(1)} s`); }
  // and one who closes up on the car ahead and pulls out to pass reaches the podium in most cities
  const racer = () => { let target = null; return hands((run, player, cars) => { const sP = run.track.P[player.idx].s, gap = k => { let g = k.s - sP; if (g > run.track.len / 2) g -= run.track.len; if (g < -run.track.len / 2) g += run.track.len; return g; };
    const a = cars.filter(k => !k.me && !k.done && k.s != null && gap(k) > -6 && gap(k) < 40).sort((x, y) => gap(x) - gap(y))[0];
    if (!a) target = null; else if (gap(a) > 9) target = a.off; else if (target == null || Math.abs(target - a.off) < 4) target = a.off > 0 ? a.off - 4.8 : a.off + 4.8;
    return target == null ? (run.off || 0) * 0.5 : Math.max(-6.2, Math.min(6.2, target)); }); };
  const places = circuits.map(c => race(c, 'formula', racer(), {}).pos);
  assert.ok(places.filter(p => p <= 3).length >= 5, `steering by hand: podiums in ${places.filter(p => p <= 3).length} of 7 cities (P${places.join(', P')})`);
  // in the rain it is the same race, slower: the same driver still gets round and still reaches the podium
  const wet = circuits.map(c => race(c, 'formula', racer(), {}, true)); assert.ok(wet.every(r => r.finished) && wet.filter(r => r.pos <= 3).length >= 5, `in the rain: P${wet.map(r => r.pos).join(', P')}`);
  const dryT = race(circuits[0], 'formula', hands(() => 0), {}).seconds, wetT = race(circuits[0], 'formula', hands(() => 0), {}, true).seconds; assert.ok(wetT > dryT + 1 && wetT < dryT * 1.25, `a lap in the rain ${wetT.toFixed(1)} s, dry ${dryT.toFixed(1)} s`);
});

test('each city\'s car is a different drive, and rivals are matched to the car the player brings', () => {
  const c = circuits.find(x => x.id === 'las-vegas'), track = G.buildTrack(c);
  for (const id of CARS) {
    const car = G.CARS[id]; for (const k of ['top', 'pull', 'grip', 'brake']) assert.ok(car[k] > 0, `${id}.${k}`);
    const { cars, rival } = G.makeGrid(track, car, 2, id);
    assert.equal(cars.length, 6); assert.equal(cars.filter(k => k.me).length, 1);
    assert.ok(rival.top < car.top * 1.05 && rival.top > car.top * 0.8, `${id}: rivals are paced to the player's car`);
    assert.ok(cars.find(k => k.me).prog <= Math.min(...cars.filter(k => !k.me).map(k => k.prog)), 'the player starts at the back of the grid');
  }
});

test('the garage: two to begin with, one for a podium in each city and one more for winning it; like races like, and nothing in it is out of reach', () => {
  assert.equal(G.FLEET.length, CARS.length); assert.deepEqual([...G.FLEET].sort(), [...CARS].sort()); assert.deepEqual(Object.values(G.CARS).filter(c => c.first).map(c => c.first).sort(), [...CITIES].sort(), 'each city has one car for first place');
  // the grid is the player's own class: motorcycles race motorcycles, big cars big cars, and no two of a kind line up in the same paint
  const track = G.buildTrack(circuits[0]); for (const id of CARS) for (let level = 0; level < 7; level++) { const { cars } = G.makeGrid(track, G.CARS[id], level, id), rivals = cars.filter(k => !k.me); assert.equal(rivals.length, 5); if (id === 'formula') continue; assert.ok(rivals.every(k => k.spec.shape !== 'formula'), `${id}: an open-wheel car on a road car's grid`);
    if (G.classOf(id) === 'bike') assert.ok(rivals.every(k => ['hairpin', 'blacktop'].includes(k.spec.shape)), id); if (G.classOf(id) === 'big') assert.ok(rivals.filter(k => ['boulevard', 'highfield'].includes(k.spec.shape)).length >= 2, id); assert.ok(new Set(rivals.map(k => k.spec.shape + k.spec.color)).size >= 4, `${id}, round ${level + 1}: a grid of twins`); }
  // whatever is chosen, a race can be won in it
  const racer = () => { let target = null; return hands((run, player, cars) => { const sP = run.track.P[player.idx].s, gap = k => { let g = k.s - sP; if (g > run.track.len / 2) g -= run.track.len; if (g < -run.track.len / 2) g += run.track.len; return g; }, a = cars.filter(k => !k.me && !k.done && k.s != null && gap(k) > -6 && gap(k) < 40).sort((x, y) => gap(x) - gap(y))[0]; if (!a) target = null; else if (gap(a) > 9) target = a.off; else if (target == null || Math.abs(target - a.off) < 4) target = a.off > 0 ? a.off - 4.8 : a.off + 4.8; return target == null ? (run.off || 0) * 0.5 : Math.max(-6.2, Math.min(6.2, target)); }); };
  for (const id of ['kessel', 'ironbridge', 'blacktop', 'boulevard', 'volata', 'hairpin', 'spigolo', 'highfield']) { const c = circuits.find(x => x.id === (G.CARS[id].first || 'paris')), r = race(c, id, racer(), {}); assert.ok(r.finished && r.pos <= 3, `${id} in ${c.id}: P${r.pos}`); }
});

test('a crash costs what it should: a brush is a scrape, nose first stops the car, both cars feel it, and the race can still be finished', () => {
  const track = G.buildTrack(circuits[0]), at = (angle, v, aid = { brake: false }) => { const me = G.CARS.tokyo, { cars, rival } = G.makeGrid(track, me, 0, 'tokyo'), p = cars.find(k => k.me), run = { track, cars: [p], clock: 5000, rival, mine: track.profile(me), aid }, z = track.P[30], seen = []; p.idx = p.prog = 30; p.x = z.x - z.ty * 10.3; p.y = z.y + z.tx * 10.3; p.h = run.wasH = Math.atan2(z.ty, z.tx) + angle; p.v = v; const prof = track.profile(rival); let least = v; for (let i = 0; i < 40; i++) { run.clock += 1000 / 60; G.step(run, 1 / 60, { x: 0, g: 0, b: 0 }, prof, e => seen.push(e)); least = Math.min(least, p.v); } return { run, p, least, hit: seen.find(e => e.kind === 'wall'), seen }; };
  const brush = at(0.08, 40), crash = at(0.9, 40); assert.ok(brush.hit && crash.hit, 'the wall was not met');
  assert.ok(brush.hit.dv < 6 && crash.hit.dv > 20, `a brush took up ${brush.hit.dv.toFixed(1)} m/s, a crash ${crash.hit.dv.toFixed(1)}`); assert.ok(brush.least > 20 && crash.least < 12, `left with ${brush.least.toFixed(0)} and ${crash.least.toFixed(0)} m/s of 40`);
  assert.equal(crash.hit.part, 'front'); assert.ok(crash.run.dmg.front > 0.3 && crash.run.dmg.front <= 1); assert.ok(brush.run.dmg.front < 0.1 && brush.hit.part === 'left', 'it was the left side that touched');
  // what damage is worth: a wreck is slower and grips less, and is still in the race. Looks only bends it; off does neither
  const speed = (dmg, damage) => { const me = G.CARS.tokyo, { cars, rival } = G.makeGrid(track, me, 0, 'tokyo'), p = cars.find(k => k.me), run = { track, cars: [p], clock: 0, rival, mine: track.profile(me), aid: { steer: true, brake: false, damage }, dmg }; for (let i = 0; i < 900; i++) G.step(run, 1 / 60, { x: 0, g: 1, b: 0 }, track.profile(rival)); return p.prog; }, wreck = () => ({ front: 1, rear: 1, left: 1, right: 0.2 });
  const whole = speed(undefined, 'full'), bent = speed(wreck(), 'full'); assert.ok(bent < whole && bent > whole * 0.85, `a wreck got ${bent} points round, a sound car ${whole}`); assert.ok(Math.abs(speed(wreck(), 'looks') - whole) <= 1); assert.equal(at(0.9, 40, { brake: false, damage: 'off' }).run.dmg, undefined);
  // into the back of a slower car: the speed is shared, neither goes through the other, and each is told where it was hit
  { const me = G.CARS.tokyo, { cars, rival } = G.makeGrid(track, me, 0, 'tokyo'), p = cars.find(k => k.me), k = cars[0], run = { track, cars: [k, p], clock: 5000, rival, mine: track.profile(me), aid: { steer: true, brake: false } }, put = (q, i, v) => { const z = track.P[i]; Object.assign(q, { idx: i, prog: i, s: z.s, lane: 0, at: 0, off: 0, x: z.x, y: z.y, h: Math.atan2(z.ty, z.tx), v }); }; put(p, 30, 45); put(k, 33, 12); run.line = 0; const seen = []; for (let i = 0; i < 90; i++) { run.clock += 1000 / 60; G.step(run, 1 / 60, { x: 0, g: 1, b: 0 }, track.profile(rival), e => seen.push(e)); }
    const hit = seen.find(e => e.kind === 'car'); assert.ok(hit && hit.dv > 5 && hit.part === 'front' && hit.k === k && hit.kat[0] < 0, 'no knock, or not where it was'); assert.ok(k.prog >= p.prog, 'it went through the car ahead'); assert.ok(k.v > 12); }
});

test('a wall stops the bodywork, not the middle of the car: nothing drives into a barrier, whatever it is and however it goes in', () => {
  const track = G.buildTrack(circuits[0]); assert.equal(new Set(CARS.map(id => G.bodyOf(G.CARS[id]))).size, CARS.length, 'a vehicle has no size of its own in BODY');
  for (const id of CARS) for (const side of [1, -1]) for (const angle of [0.05, 0.5, 1.2]) {
    const me = G.CARS[id], [f, r, w] = G.bodyOf(me), { cars, rival } = G.makeGrid(track, me, 0, id), p = cars.find(k => k.me), run = { track, cars: [p], clock: 5000, rival, mine: track.profile(me), aid: { brake: false } }, z = track.P[30], prof = track.profile(rival); let most = 0, hits = 0;
    p.idx = p.prog = 30; const from = angle < 0.1 ? 9 : 6; p.x = z.x - z.ty * from * side; p.y = z.y + z.tx * from * side; p.h = run.wasH = Math.atan2(z.ty, z.tx) + angle * side; p.v = 40;
    for (let i = 0; i < 90; i++) { run.clock += 1000 / 60; G.step(run, 1 / 60, { x: angle < 0.1 ? -side * 0.3 : 0, g: 1, b: 0 }, prof, e => { if (e.kind === 'wall') hits++; }); const q = track.P[p.idx], h = p.h - (run.slip || 0); for (const [a, b] of [[f, w], [f, -w], [-r, w], [-r, -w]]) { const x = p.x + Math.cos(h) * a - Math.sin(h) * b - q.x, y = p.y + Math.sin(h) * a + Math.cos(h) * b - q.y; most = Math.max(most, Math.abs(x * -q.ty + y * q.tx)); } }
    assert.ok(hits > 0 && hits <= 2, `${id}: met the wall ${hits} times`); assert.ok(most < 13.08, `${id}, at ${angle} rad: a corner of it stood ${(most - 13).toFixed(2)} m into the barrier`);
  }
});

test('what people wear and ride is made as it is made: a shell with a visor let into it, a pressed deck that is round at the ends', () => {
  const gear = src('race/gear.js'), w = {}; new Function('window', 'document', gear)(w, {}); const { half, lift, LONG, WIDE } = w.FBGear;
  assert.ok(half(0) > WIDE * 0.97 && half(LONG) === 0 && half(LONG * 0.97) < WIDE * 0.55, 'the nose of the deck is square'); assert.ok(lift(0) === 0 && lift(LONG) > 0.035 && lift(0.3) < lift(0.36), 'the deck has no kick'); for (let x = 0; x < LONG; x += 0.002) assert.ok(half(x + 0.002 > LONG ? LONG : x + 0.002) <= half(x) + 1e-9, 'the outline has a step in it');
  assert.match(src('race/skate.js'), /FBGear\.board\(/); for (const f of ['cars.js', 'bikes.js']) assert.match(src(`race/${f}`), /FBGear\.lid\(/, f); assert.match(src('race/cars.js'), /!k\.userData\.whole/, 'the painted helmet loses its paint when the car is fused');
});

test('what is felt: a knock lasts by how hard it was, a kerb is a run of small pulses, a knock is not cut short by one, and off is off', () => {
  const w = {}; new Function('window', 'document', 'navigator', 'performance', src('race/feel.js'))(w, undefined, {}, { now: () => 0 }); const long = k => w.FBFeel.pattern(k).reduce((a, b) => a + b, 0); assert.ok(long(0.05) < 20 && long(0.3) > long(0.05) && long(0.6) > long(0.3) && long(1) > long(0.6) && long(1) < 320);
  let t = 0, on = true; const sent = [], F = w.FBFeel.create({ on: () => on, now: () => t, nav: { vibrate: p => { sent.push(p); return true; }, getGamepads: () => [] } }); assert.equal(F.has.phone, 'full');
  F.hit(1); const n = sent.length; for (let i = 0; i < 6; i++) { t += 16; F.rough(0.016, 0.8); } assert.equal(sent.length, n, 'the kerb cut the knock short'); t += 400; for (let i = 0; i < 60; i++) { t += 16; F.rough(0.016, 0.8); } const pulses = sent.length - n; assert.ok(pulses > 5 && pulses < 20, `${pulses} pulses in a second of kerb`); on = false; F.hit(1); F.rough(1, 1); F.tick(); F.buzz(50); assert.equal(sent.length, n + pulses, 'it is turned off');
  // a controller has two motors; an iPhone has no motor a page can run, only the tap of a switch; a desktop has nothing, and nothing breaks
  const played = [], pad = { connected: true, vibrationActuator: { playEffect: (k, o) => { played.push(o); return Promise.resolve(); } } }, P = w.FBFeel.create({ now: () => t, nav: { getGamepads: () => [pad] } }); P.hit(0.1); P.hit(1); assert.ok(played[1].strongMagnitude > played[0].strongMagnitude && played[1].duration > played[0].duration);
  const phone = w.FBFeel.create({ now: () => t, nav: { maxTouchPoints: 5, userAgent: 'iPhone' } }); assert.equal(phone.has.phone, 'tap'); for (const f of [phone, w.FBFeel.create({ now: () => t, nav: {} })]) { f.hit(1); f.buzz([10, 20]); f.tick(); f.still(); }
  // the setting is on the page, and the buzz the whole game uses goes through it
  assert.match(src('race/home.js'), /data-feel/); assert.match(src('race/home.js'), /data-damage/); assert.equal((src('race/game.js').match(/navigator\.vibrate/g) || []).length, 0, 'something still buzzes round the setting');
});

test('the driver\'s seat: every vehicle has an inside of its own, with clocks that can be drawn from any state of the car', () => {
  const w = {}, calls = []; const pen = new Proxy({}, { get: (o, k) => (k in o ? o[k] : /Gradient$/.test(String(k)) ? () => ({ addColorStop() {} }) : (...a) => { calls.push(k); for (const v of a) if (typeof v === 'number') assert.ok(Number.isFinite(v), `${String(k)} was given ${v}`); }), set: (o, k, v) => { o[k] = v; return true; } });
  for (const f of ['wordmark', 'roadcars', 'stable', 'bikes', 'cabin']) new Function('window', 'document', src(`race/${f}.js`))(w, {}); const C = w.FBCabin, shapes = { coupe: 'san-francisco', super: 'las-vegas', hatch: 'paris', gt: 'tokyo', sedan: 'hong-kong', mini: 'london' };
  for (const [id, c] of Object.entries(G.CARS)) { if (c.shape === 'formula') continue; assert.ok(C.BARS[c.shape] || C.CABINS[shapes[c.shape] || c.shape], `${id} has no inside`); }
  // the driver sits on the right where they drive on the left
  assert.deepEqual(Object.keys(C.CABINS).filter(k => C.CABINS[k].right).sort(), ['highfield', 'hong-kong', 'london', 'tokyo']);
  const dmg = { front: 0, rear: 0, left: 0, right: 0 }, state = (o = {}) => ({ v: 0, rev: 0, gear: 'N', time: 0, pos: 1, lap: 1, laps: 1, wheel: 0, thr: 0, brk: 0, hot: 0, used: 0, slide: 0, lean: 0, dmg, gap: null, street: '', map() {}, ...o });
  for (const [name, S] of Object.entries(C.CLOCKS)) for (const s of [state(), state({ v: 340, rev: 1, gear: '7', time: 754321, pos: 6, hot: 1, used: 1, slide: 1, lean: -0.9, gap: 12.3, dmg: { front: 1, rear: 1, left: 1, right: 1 }, thr: 1, brk: 1 })]) { calls.length = 0; S.still(pen, { glow: 0xffffff, right: true }); S.live(pen, s, { glow: 0xffffff, right: true }); assert.ok(calls.includes('fillText'), `${name} says nothing`); }
  const g = src('race/game.js'); assert.match(g, /'\/cabin\.js'/); assert.match(g, /cabin\.shatter/); assert.match(src('race/game.css'), /\.fbr-hud\.inside \.fbr-speed/); for (const f of ['stable', 'bikes', 'cabin', 'crash', 'feel', 'garage']) { assert.ok(src('race-routes.js').includes(`'/race/${f}.js'`), `${f}.js is not served`); assert.ok(g.includes(`/${f}.js'`), `${f}.js is not loaded`); }
});

// ---------- the skate run ----------
const phl = circuits.find(c => c.id === 'philadelphia');
// play a run for so many seconds at sixty steps a second, with `hands` deciding what is held each step; → what happened, by kind
const skate = (run, secs, hands) => { const seen = []; run.go = true; for (let t = 0; t < secs && !run.over; t += 1 / 60) { M.step(run, 1 / 60, hands(run, t) || {}); seen.push(...run.events.splice(0)); } return seen; };
const of = (seen, kind) => seen.filter(e => e.kind === kind), names = seen => of(seen, 'trick').map(e => e.name);
// somewhere empty and flat to skate, facing along x, with whatever `put` adds to it; and a run there, already rolling
const lot = (put = () => {}, seed = 1, secs = 60) => { const W = M.world(); put(W); const run = M.newRun(W, { seed, secs, roll: 9.2 }); run.me.v = 9.2; return run; }; // at a good clip, so that what is being tested is the trick
const tap = (k, from, to = from + 0.05, also = {}) => (r, t) => (t >= from && t < to ? { [k]: true, ...also } : {}), hold = me => ({ x: Math.max(-1, Math.min(1, -(me.bal * 2.4 + me.balV * 0.9))), y: Math.max(-1, Math.min(1, -(me.bal * 2.4 + me.balV * 0.9))) });
// a whole city: its street, its real buildings, its steps; and somebody who follows the street
const town = c => { const h = c.hill ? win.FBHills.heights(JSON.parse(src(`race/real/${c.id}-hill.json`))) : null, track = G.buildTrack(c), course = S.plan(track, c.skate, 7, h && h.at); return { course, track, real: JSON.parse(src(`race/real/${c.id}.json`)), world: (more = {}) => M.city(track, { ...course, ...(more.course || {}) }, { at: S.at, moverAt: S.moverAt, hill: h, ...more }) }; };
const follow = (r, off = 0) => { const q = r.world.near(r.me.x, r.me.y), k = q.off - off, to = Math.atan2(q.ty * 10 - q.tx * k, q.tx * 10 + q.ty * k) - r.me.dir; return { x: Math.max(-1, Math.min(1, -Math.atan2(Math.sin(to), Math.cos(to)) * 3)) }; };

test('the skate run is laid the same way every time, along the Parkway, with things to skate in every lane and room at both ends', () => {
  assert.deepEqual(SKATE, ['philadelphia', 'san-francisco']); assert.ok(phl.skate && phl.skate.from < phl.skate.to && phl.skate.target >= 10000 && phl.skate.name, 'circuits.json carries the run');
  const track = G.buildTrack(phl), a = S.plan(track, phl.skate, 7), b = S.plan(track, phl.skate, 7);
  assert.equal(JSON.stringify(a.feats), JSON.stringify(b.feats), 'the same seed lays the same run'); assert.equal(a.target, phl.skate.target);
  assert.ok(a.length > 1200 && a.length < 1700, `${Math.round(a.length)} m`); assert.ok(a.feats.length >= 40, `${a.feats.length} things`);
  for (const kind of ['rail', 'ledge', 'kicker', 'block']) assert.ok(a.feats.filter(f => f.type === kind).length >= 5, `too few of ${kind}`);
  assert.ok(a.feats.every(f => f.s0 >= 50 && f.s1 <= a.length - 40 && Math.abs(f.off) <= 5 && f.s1 > f.s0 && f.h > 0.3 && f.h < 1), 'everything stands on the road, clear of the start and the finish');
  assert.ok(new Set(a.feats.map(f => f.off)).size === 4, 'all four lanes are used'); assert.ok(a.feats.filter(f => f.type === 'block').every(f => f.name && f.what));
  // the run follows the street: Benjamin Franklin Parkway from its foot to the Art Museum
  assert.match(track.street(a.pts[2].i), /Parkway/); const end = S.at(a, a.length), museum = phl.landmarks.find(l => /Museum of Art/.test(l.name)), k = Math.cos(phl.center[0] * Math.PI / 180);
  assert.ok(Math.hypot(end.x - (museum.at[1] - phl.center[1]) * 111320 * k, end.y - (museum.at[0] - phl.center[0]) * 110540) < 420, 'it ends by the Art Museum');
});

test('skating: she goes where the stick points, and every kind of trick has a button of its own', () => {
  // hands off: rolling straight on at cruising speed, no score, no falls, until the time is up
  { const run = lot(), seen = skate(run, 90, () => ({})); assert.ok(run.over && run.score === 0 && run.bails === 0 && of(seen, 'finish').length === 1 && Math.abs(run.clock - 60_000) < 40); assert.ok(run.me.x > 500 && Math.abs(run.me.y) < 0.01, 'nobody steers for her'); }
  // the stick is the speed: hands off is a gentle roll, the further up the faster, a little down slows her and all the way down stops her
  { const at = y => { const run = lot(); run.roll = M.CRUISE; skate(run, 12, () => ({ y })); return run.me.v; }; assert.ok(at(0) < 4.5 && at(0) > 3.5, `${at(0)} m/s with hands off`); const v = [-1, -0.4, 0, 0.35, 0.7, 1].map(at); for (let i = 1; i < v.length; i++) assert.ok(v[i] > v[i - 1] + 0.8, v.map(x => x.toFixed(1)).join(' ')); assert.ok(v[0] < 0.1 && v[5] < 11); }
  // and up is only speed: it does not change which trick a button does
  { const run = lot(), seen = skate(run, 5, (r, t) => ({ y: 1, flip: t >= 1 && t < 1.05 })); assert.deepEqual(names(seen), ['Kickflip']); }
  // right is right, half over is about half the turn, all the way round is a circle; up is faster, down stops
  { const go = x => { const run = lot(); skate(run, 1, () => ({ x })); return run.me.dir; }; assert.ok(go(1) < -1 && go(-1) > 1 && Math.abs(go(0.5) / go(1) - 0.5) < 0.05, `${go(1)} ${go(0.5)}`); const run = lot(); let turned = 0, was = 0; skate(run, 5, r => { const d = r.me.dir - was; turned += Math.atan2(Math.sin(d), Math.cos(d)); was = r.me.dir; return { x: 1 }; }); assert.ok(turned < -2 * Math.PI, 'she can turn right round'); }
  { const run = lot(); skate(run, 5, () => ({ y: 1 })); assert.ok(Math.abs(run.me.v - M.FAST) < 0.1); skate(run, 4, () => ({ y: -1 })); assert.ok(run.me.v < 0.3, 'and stop'); }
  // Ollie, held longer, goes higher
  { const high = secs => { const run = lot(); let top = 0; skate(run, 4, (r, t) => { top = Math.max(top, r.me.z); return tap('ollie', 1, 1 + secs)(r, t); }); assert.equal(run.bails, 0); return top; }; assert.ok(high(0.05) > 0.5 && high(0.45) > high(0.05) + 0.6, `${high(0.05)} ${high(0.45)}`); }
  // one press of Flip, from the ground, is the whole trick; which one is the stick, or the way the thumb slid off the button
  for (const [how, name] of [[{}, 'Kickflip'], [{ x: -1 }, 'Heelflip'], [{ x: 1 }, 'Pop Shove-it'], [{ y: -1 }, 'Varial Flip'], [{ x: -1, y: 1 }, 'Laser Flip'], [{ x: 1, y: 1 }, '360 Shove-it'], [{ x: -1, y: -1 }, 'Varial Heelflip'], [{ x: 1, y: -1 }, 'Hardflip']]) for (const by of how.y > 0 ? ['thumb'] : ['stick', 'thumb']) { const L = Math.hypot(how.x || 0, how.y || 0) || 1, run = lot(), seen = skate(run, 5, tap('flip', 1, 1.05, by === 'stick' ? how : how.x || how.y ? { pick: [(how.x || 0) / L, (how.y || 0) / L] } : {})); assert.deepEqual(names(seen), [name], `${name} by the ${by}`); assert.equal(run.bails, 0); assert.equal(run.score, S.FLIPS[S.flipFor(how.x || 0, how.y || 0)].pts); }
  { const run = lot(), seen = skate(run, 5, (r, t) => ({ flip: (t > 1 && t < 1.05) || (t > 1.2 && t < 1.25) })); assert.deepEqual(names(seen), ['Double Kickflip'], 'pressed twice it goes round twice'); assert.equal(run.bails, 0); }
  // so is one press of Grab, held for longer to be worth more, and let go in time by itself
  for (const [how, name] of [[{}, 'Indy'], [{ x: -1 }, 'Melon'], [{ x: 1 }, 'Stalefish'], [{ y: 1 }, 'Nosegrab'], [{ y: -1 }, 'Tailgrab']]) { const pick = [how.x || 0, how.y || 0], run = lot(), seen = skate(run, 5, (r, t) => (t >= 1 && t < 4 ? { grab: true, pick } : {})); assert.equal(names(seen)[0], name); assert.equal(run.bails, 0, `${name}: held down to the ground`); }
  // a turn in the air: the stick held over, or a shoulder button
  { const run = lot(), seen = skate(run, 5, (r, t) => (t >= 1 && t < 1.45 ? { ollie: true } : t >= 1.45 && t < 2.2 ? { spin: 1 } : {})); assert.match(names(seen).join(), /^Backside (180|360)°$/); assert.equal(run.bails, 0); }
  // a manual is balanced with the stick; let go of, it tips over; with the thumb slid up off the button it is on the nose, and up on the stick is only speed
  { const run = lot(), seen = skate(run, 6, (r, t) => (t >= 1 && t < 3 ? { manual: true, y: 1, x: r.me.mode === 'manual' ? hold(r.me).x : 0 } : {})); assert.match(names(seen)[0], /^Manual 1\d m$/); assert.equal(run.bails, 0); const nose = lot(), s2 = skate(nose, 6, (r, t) => (t >= 1 && t < 2 ? { manual: true, pick: [0, 1], x: r.me.mode === 'manual' ? hold(r.me).x : 0 } : {})); assert.match(names(s2)[0], /^Nose Manual/); const lazy = lot(); assert.equal(of(skate(lazy, 12, (r, t) => (t >= 1 ? { manual: true } : {})), 'bail')[0].why, 'manual'); }
});

test('skating: Grind finds the edge, gets her onto it, and off the end; the balance is hers to keep', () => {
  // a rail a little to one side and not quite in line: one press, from well before it
  const rail = W => { W.edge([22, 1.6, 0.55], [36, 2.6, 0.55], 'rail', 'rail'); };
  { const run = lot(rail), seen = skate(run, 8, (r, t) => (t >= 0.9 && t < 0.95 ? { grind: true } : r.me.mode === 'grind' ? { x: hold(r.me).x } : {})); assert.equal(of(seen, 'grind').length, 1); assert.match(names(seen).join(), /50-50 1\d m/); assert.equal(run.bails, 0); assert.ok(run.score > 500); }
  { const got = new Set(); for (const [x, y] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) { const run = lot(W => W.edge([14, 0, 0.5], [30, 0, 0.5], 'rail', 'rail')), seen = skate(run, 5, (r, t) => (r.me.mode === 'grind' ? { x: hold(r.me).x } : t >= 0.4 ? { grind: true, pick: [x, y] } : {})), name = of(seen, 'grind')[0].name; assert.equal(name, S.grindFor(x, false, y)); got.add(name); } assert.equal(got.size, 5, [...got].join()); }
  // hands off, she comes off
  { const run = lot(W => W.edge([14, 0, 0.5], [214, 0, 0.5], 'rail', 'rail')), seen = skate(run, 20, (r, t) => (t < 0.5 ? { grind: true } : {})); assert.equal(of(seen, 'bail')[0].why, 'grind'); }
  // nothing near to grind: a small hop, and no harm done. Nobody is steered who did not ask
  { const run = lot(), seen = skate(run, 4, tap('grind', 1)); assert.equal(of(seen, 'pop').length, 1); assert.equal(run.bails, 0); const past = lot(W => W.edge([14, 1.2, 0.5], [30, 1.2, 0.5], 'rail', 'rail')); assert.equal(of(skate(past, 5, () => ({})), 'grind').length, 0); assert.ok(Math.abs(past.me.y) < 0.01, 'she rolls on by'); }
  // a bench, a planter's lip, the ledge of a set of steps and its handrail are all edges
  for (const put of [W => W.box(18, 0.4, 0, 2.05, 0.62, 0.45, { kind: 'bench', lips: 'all' }), W => W.box(18, 1, 0, 3.4, 1.15, 0.6, { kind: 'planter', lips: 'long', ride: false }), W => W.steps(24, 0, 0, { n: 5 })]) { const run = lot(put), seen = skate(run, 6, (r, t) => (r.me.mode === 'grind' ? { x: hold(r.me).x } : { grind: t > 0.3 && Math.floor(t * 4) % 2 === 0 })); assert.ok(of(seen, 'grind').length >= 1 && run.bails === 0, `${of(seen, 'grind').length} grinds, ${run.bails} falls`); }
});

test('skating: the city is solid: steps to go down, walls to ride or to run into, and things to clear or to hit', () => {
  // up the bank, over the deck, and down five steps with an ollie; and rolled off the end of, which is no fall
  { const run = lot(W => W.steps(22, 0, 0, { n: 5 })), seen = skate(run, 6, r => ({ ollie: r.me.x > 23 && r.me.x < 25.4 })); assert.ok(names(seen).includes('5 stair'), names(seen).join()); assert.equal(run.bails, 0); const slow = lot(W => W.steps(22, 0, 0, { n: 5 })); skate(slow, 6, () => ({})); assert.equal(slow.bails, 0); assert.ok(slow.me.x > 40 && slow.me.z === 0); }
  // and the same on a slow phone, at fifteen frames a second and flat out
  for (const fps of [15, 24, 30, 60, 120]) { const run = lot(W => W.steps(24, 0, 0, { n: 7 })); run.go = true; for (let t = 0; t < 4; t += 1 / fps) M.step(run, 1 / fps, { y: 1 }); assert.equal(run.bails, 0, `${fps} frames a second`); assert.ok(run.me.x > 34); }
  // a wall: square on it is a fall, at a slant she slides along it, and with Grind held she rides it
  const wall = W => W.wall([[20, -30], [20, 30], [60, 30], [60, -30]]), slant = W => W.wall([[-9, 2], [80, 2], [80, 20], [-9, 20]]);
  { const run = lot(wall); assert.equal(of(skate(run, 4, () => ({})), 'bail')[0].why, 'wall'); assert.ok(run.me.x < 20); const side = lot(slant); side.me.dir = 0.25; skate(side, 5, () => ({})); assert.equal(side.bails, 0); assert.ok(side.me.y < 2 && side.me.x > 25); }
  { const run = lot(slant), seen = (run.me.dir = 0.35, skate(run, 4, (r, t) => ({ grind: t > 0.2 && r.me.x < 16 }))); assert.equal(of(seen, 'wallride').length, 1); assert.match(names(seen).join(), /Wall/); assert.equal(run.bails, 0); }
  // a crate: into it is a fall, over it is points; people are gone round, and never a fall
  { const crate = W => W.box(20, 0, 0, 0.6, 1, 0.7, { kind: 'crate', lips: 'none' }), into = lot(crate); assert.equal(of(skate(into, 4, () => ({})), 'bail')[0].why, 'crate'); const over = lot(crate), seen = skate(over, 5, r => ({ ollie: r.me.x > 14 && r.me.x < 17.6 })); assert.deepEqual(names(seen), ['Crate gap']); assert.equal(over.bails, 0); const crowd = lot(W => { for (let i = 0; i < 9; i++) W.post(15 + i * 2, (i % 3 - 1) * 0.3, 0.26, 1.7, 'person', true); }); skate(crowd, 6, () => ({})); assert.equal(crowd.bails, 0); assert.ok(crowd.me.x > 34); }
  // a ramp throws her up, further the faster she takes it
  { const fly = y => { const run = lot(W => W.box(26, 0, 0, 2.6, 2.2, 0.8, { kind: 'kicker', slope: true })); run.roll = run.me.v = M.CRUISE; let top = 0; skate(run, 12, r => { top = Math.max(top, r.me.z); return { y }; }); assert.equal(run.bails, 0); return top; }; assert.ok(fly(0) > 1 && fly(1) > fly(0) + 0.25, `${fly(0).toFixed(1)} m and ${fly(1).toFixed(1)} m`); }
});

test('skating: she rides on what is drawn: a raised square, steps and a statue are measured from their models, and a fountain has a rim and water', () => {
  // a square 0.16 m up, two steps on it, a tall block, and an arch well overhead: each a box of twelve triangles
  const box = (x0, y0, z0, x1, y1, z1) => { const v = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]]; return [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]].map(t => t.flatMap(i => v[i])); };
  const field = M.survey(put => { for (const t of [...box(12, -9, 0, 60, 9, 0.16), ...box(30, -9, 0.16, 60, 9, 0.32), ...box(44, -2, 0, 48, 2, 6), ...box(18, -9, 4, 22, 9, 5)]) put(...t); });
  assert.ok(Math.abs(field.top(20, 0) - 0.16) < 0.01 && Math.abs(field.top(35, 3) - 0.32) < 0.01 && field.top(5, 0) === 0); assert.ok(field.high(20, 0) < 0.2, 'the arch overhead is not in the way'); assert.ok(field.high(44.02, 0) > 1.9);
  const run = lot(W => { W.field = field; }), low = []; skate(run, 3, r => { if (r.me.mode === 'ride') low.push(r.me.z - field.top(r.me.x, r.me.y)); return {}; }); assert.ok(low.length > 60 && low.every(d => d > -0.17), 'the board is never under the paving'); assert.ok(low.slice(30).filter(d => Math.abs(d) < 0.02).length > low.length * 0.5);
  const into = lot(W => { W.field = field; }); assert.equal(of(skate(into, 6, () => ({})), 'bail')[0].why, 'stone', 'and she does not go through the block'); assert.ok(into.me.x < 44.2);
  // every landmark in the streets that are skated can be measured: what is raised in the game's own park is
  const pool = lot(W => W.wall([[900, 0], [901, 0], [901, 1]])); assert.ok(pool); const k = town(phl), W = k.world({ solids: [['round', 400, 400, 12, 0.9]] }), rim = W.edges.filter(e => e.name === 'fountain'); assert.ok(rim.length >= 12 && rim.every((e, i) => e.next === rim[(i + 1) % rim.length] && e.prev));
  const round = M.newRun(W, { seed: 2, roll: 9.2 }); Object.assign(round.me, { x: 412.3, y: 392, dir: Math.PI / 2, v: 9 }); W.near = null; const seen = skate(round, 24, r => (r.me.mode === 'grind' ? { x: hold(r.me).x } : { grind: true })); assert.ok(of(seen, 'trick').some(e => /(\d+) m$/.test(e.name) && +/(\d+) m$/.exec(e.name)[1] > 15), names(seen).join() + ': round the rim, not off it at the first corner');
  const wet = M.newRun(W, { seed: 2, roll: 9.2 }); Object.assign(wet.me, { x: 385, y: 400, dir: 0, v: 10 }); assert.equal(of(skate(wet, 4, r => ({ ollie: r.me.x < 387.2 })), 'bail')[0].why, 'water');
});

test('skating: tricks linked into a combo multiply, a fall keeps the plain points, and a run played well beats the score that wins', () => {
  // the same trick again in one combo is worth less each time, and all of them are multiplied when it is banked
  { const run = lot(), seen = skate(run, 9, (r, t) => ({ flip: t >= 1 && t < 4 && (t - 1) % 1 < 0.05 })), pts = of(seen, 'trick').map(e => e.pts); assert.deepEqual(pts, [500, 375, 281]); assert.equal(of(seen, 'banked')[0].total, (500 + 375 + 281) * 3); assert.equal(run.score, (500 + 375 + 281) * 3); }
  { const run = lot(W => W.wall([[34, -30], [34, 30], [60, 30], [60, -30]])), seen = skate(run, 5, (r, t) => ({ flip: t >= 1 && t < 3 && (t - 1) % 1 < 0.05 })), b = of(seen, 'bail')[0]; assert.equal(b.why, 'wall'); assert.equal(run.score, b.kept); assert.ok(b.kept === 875 && b.lost === 875, `${b.kept} kept, ${b.lost} lost`); }
  // a whole run in the real city, by the automatic player: it wins, falls little, takes the two minutes, and the hub would believe it
  for (const c of [phl, runs[0]]) { const k = town(c), run = M.newRun(k.world({ real: k.real }), { seed: 3 }), seen = skate(run, 200, r => M.auto(r)), kept = of(seen, 'bail').reduce((a, e) => a + e.kept, 0); assert.ok(run.over && run.score > c.skate.target && run.bails <= 6, `${c.id}: ${run.score}, ${run.bails} falls`); assert.ok(run.clock >= 120_000 && run.clock < 129_000); assert.equal(of(seen, 'banked').reduce((a, e) => a + e.total, 0) + kept, run.score, 'the score is what was banked, and what was kept');
    assert.ok(of(seen, 'banked').some(e => e.mult >= 3) && of(seen, 'banked').every(e => e.mult <= 12)); const now = Date.now(); assert.ok(checkSkate({ ticket: { city: c.city || c.id, mode: 'skate', at: now - run.clock - 1000 }, city: c.city || c.id, score: run.score, timeMs: run.clock, metres: k.course.length, target: c.skate.target, now }).ok.win);
    const idle = M.newRun(k.world({ real: k.real }), { seed: 3 }); skate(idle, 200, () => ({})); assert.ok(idle.score < c.skate.target / 3, `${idle.score} for doing nothing`); }
});

test('skating: off the street and anywhere: whatever is pressed, she is never inside a wall, never lost, and never stuck', () => {
  for (const c of [phl, runs[0]]) { const k = town(c), W = k.world({ real: k.real }); assert.ok(W.walls.length > 3000 && W.flights.length >= 4 && W.edges.length > 60);
    for (let seed = 1; seed <= 6; seed++) { const run = M.newRun(W, { seed, secs: 90 }), r = (n => () => (n = (n * 16807) % 2147483647) / 2147483647)(seed * 7919); let x = 0, y = 0, key = '', left = 0, far = 0, still = 0, lost = 0; skate(run, 110, q => { const me = q.me; assert.ok([me.x, me.y, me.z, me.v, me.dir].every(Number.isFinite) && me.z >= -0.01 && me.z < 9 && me.v < 24, `${c.id} ${seed}: ${JSON.stringify([me.x, me.y, me.z, me.v, me.dir, me.mode])}`); if (me.mode !== 'wall' && !(me.fall && me.fall.to) /* pitched over something low, she goes over it */ && M.solid(W, me.x, me.y, me.z + 0.2, -0.12)) lost++; far = Math.max(far, W.near(me.x, me.y).d); still = me.v < 0.4 && me.mode !== 'bail' ? still + 1 : 0; assert.ok(still < 90, `${c.id} ${seed}: stuck at ${me.x.toFixed(0)}, ${me.y.toFixed(0)}`); if (--left < 0) { left = 8 + r() * 40; x = r() < 0.4 ? 0 : r() * 2 - 1; y = r() < 0.7 ? r() : 0; key = ['', '', 'ollie', 'flip', 'grab', 'grind', 'manual'][Math.floor(r() * 7)]; } return { x, y, ...(key ? { [key]: true } : {}) }; });
      assert.ok(lost < 6, `${c.id} ${seed}: ${lost} steps inside something`); assert.ok(far > 9 && far <= W.reach + 1, `${far.toFixed(0)} m from the street`); } }
  // straight at the courts from every side, which is where the corners are: she is let out again
  { const w = {}; for (const f of ['pitch', 'court', 'bar', 'store']) vm.runInNewContext(src(`race/${f}.js`), { window: w }); for (const c of [phl, runs[0]]) { const k = town(c), h = c.hill ? win.FBHills.heights(JSON.parse(src(`race/real/${c.id}-hill.json`))).at : null, spots = c.skate.spots.map(d => ({ sort: d.kind, at: w.FBPitch.place(k.course, S.at, d, h, ({ soccer: w.FBPitch, hoops: w.FBCourt, bar: w.FBBar, store: w.FBStore })[d.kind].size) })), W = k.world({ real: k.real, spots });
    for (const q of spots) for (let a = 0; a < 24; a++) { const th = a * Math.PI / 12, x = q.at.x + Math.cos(th) * 30, y = q.at.y + Math.sin(th) * 30; if (M.solid(W, x, y, 0, 0.4)) continue; const run = M.newRun(W, { secs: 30 }); Object.assign(run.me, { x, y, dir: th + Math.PI, v: 9 }); let still = 0; skate(run, 20, r => { still = r.me.v < 0.5 && r.me.mode !== 'bail' ? still + 1 : 0; assert.ok(still < 90, `${c.id}: stuck by the ${q.sort} court`); return {}; }); } } }
  // the steps stand clear of buildings, of the road and of the courts
  for (const c of [phl, runs[0]]) { const k = town(c), W = k.world({ real: k.real, course: { steps: [], feats: [] } }); for (const f of c.skate.steps) { const p = S.at(k.course, f.at), h = Math.atan2(p.ty, p.tx); for (let u = -14; u <= 16; u += 2) for (const v of [-3.5, 0, 3.5]) { const x = p.x - p.ty * f.off + u * Math.cos(h) - v * Math.sin(h), y = p.y + p.tx * f.off + u * Math.sin(h) + v * Math.cos(h); assert.ok(!M.solid(W, x, y, 0.2, 0.5) && W.near(x, y).d > 10, `${c.id}: the steps at ${f.at} m`); } for (const q of c.skate.spots) assert.ok(Math.abs(q.at - f.at) > 40 || Math.sign(q.off * q.side) !== Math.sign(f.off), `${c.id}: steps in the ${q.kind} court`); } }
});

// ---------- a street on its hill ----------
vm.runInNewContext(src('race/hills.js'), { window: win, Buffer, Int16Array, Uint8Array });
test('San Francisco is skated down California Street, on its real hill, with the cable cars coming up it', () => {
  const c = runs.find(r => r.city === 'san-francisco'); assert.ok(c && c.hill && c.real && c.skate.name === 'California Street' && c.kerbside === undefined && c.theme.kerbside);
  assert.ok(!circuits.some(x => x.id === c.id), 'it is not an eighth city of the race'); assert.ok(SKATE.includes(c.city));
  const hill = win.FBHills.heights(JSON.parse(src(`race/real/${c.id}-hill.json`))), track = G.buildTrack(c), a = S.plan(track, c.skate, 7, hill.at), at = s => S.at(a, s), grade = s => S.gradeAt(a.pts, s);
  // the street: down from Nob Hill to the flat, never up a slope worth the name, as steep as the real blocks and no steeper, and level from kerb to kerb
  assert.ok(a.length > 1200 && a.length < 1700 && at(0).z > 80 && at(a.length).z < 8, `${at(0).z} m down to ${at(a.length).z} m`); let steep = 0; for (let s = 0; s < a.length; s += 5) { const g = grade(s); steep = Math.max(steep, g); assert.ok(g > -0.05 && g < 0.25, `${Math.round(g * 100)}% at ${s} m`); const p = at(s), l = hill.at(p.x - p.ty * 7, p.y + p.tx * 7), r = hill.at(p.x + p.ty * 7, p.y - p.tx * 7); assert.ok(Math.abs(l - r) < 0.35, `the road tips ${(l - r).toFixed(2)} m at ${s} m`); } assert.ok(steep > 0.17, 'as steep as San Francisco');
  // nothing to skate stands where the cable cars come up, and each car is met on the way down
  const on = c.skate.cars.off; assert.ok(a.movers.length >= 4 && a.feats.every(f => Math.abs(f.off - on) > f.w / 2 + 1.2), 'the track is clear'); assert.ok(a.feats.length >= 40);
  const k = town(c), down = () => M.newRun(k.world({ course: { feats: [], steps: [] } }), { secs: 200 }), off = (o, y = 0) => r => ({ ...follow(r, o), y });
  { const run = down(), hit = of(skate(run, 200, off(on)), 'bail'); assert.ok(hit.length >= 3 && hit.every(e => e.why === 'cable car'), `${hit.length} met`); const clear = down(); assert.equal(of(skate(clear, 140, off(-3)), 'bail').length, 0, 'and none by keeping right'); }
  // the hill is faster than the flat, the stick still brakes, and no run is quicker than the hub believes
  { const run = down(); let top = 0; skate(run, 90, r => { top = Math.max(top, r.me.v); return off(-3, 1)(r); }); assert.ok(top > M.FAST + 3 && top <= M.TOP, `${top.toFixed(1)} m/s`); const slow = down(); let most = 0; skate(slow, 130, r => { const steep = r.me.s > 380 && r.me.s < 520; if (r.me.s > 420 && r.me.s < 500) most = Math.max(most, r.me.v); return off(-3, steep ? -0.4 : 0)(r); }); assert.ok(most > 0 && most < M.TOP); const stop = down(); skate(stop, 70, r => off(-3, r.me.s > 420 ? -1 : 1)(r)); assert.ok(stop.me.v < 0.5 && stop.me.s > 415 && stop.me.s < 460, `braking on the steep block: ${stop.me.v.toFixed(1)} m/s at ${stop.me.s.toFixed(0)} m`); }
  // a level street is level still
  assert.ok(S.plan(G.buildTrack(phl), phl.skate, 7).pts.every(p => p.z === 0));
  // the game asks for the files the hub serves
  for (const f of ['hills', 'cable', 'parked']) { assert.ok(src('race-routes.js').includes(`'/race/${f}.js'`), f); assert.ok(src('race/game.js').includes(`'/${f}.js'`), f); }
});

test('the hub checks a skate run by its own rules, keeps it beside the race wins, and counts it as a first win only', () => {
  const now = Date.UTC(2026, 11, 26), ticket = { id: 'r1', city: 'philadelphia', mode: 'skate', at: now - 130_000 }, base = { ticket, city: 'philadelphia', score: 41_000, timeMs: 120_000, metres: 1420, target: 30_000, now };
  assert.deepEqual(checkSkate(base).ok, { city: 'skate-philadelphia', timeMs: 120_000, position: 1, score: 41_000, win: true });
  assert.equal(checkSkate({ ...base, score: 29_999 }).ok.win, false, 'under the target is a finish, not a win');
  assert.match(checkSkate({ ...base, ticket: { ...ticket, mode: undefined } }).error, /not started here/, 'a race ticket is not a skate ticket');
  assert.match(checkSkate({ ...base, ticket: null }).error, /not started here/); assert.match(checkSkate({ ...base, city: 'paris' }).error, /another city/); assert.match(checkSkate({ ...base, ticket: { ...ticket, city: 'paris' } }).error, /another city/);
  assert.match(checkSkate({ ...base, timeMs: 40_000 }).error, /time is not possible/, 'quicker than the street is long'); assert.match(checkSkate({ ...base, timeMs: 200_000 }).error, /time is not possible/, 'longer than since it started');
  assert.match(checkSkate({ ...base, score: 900_000 }).error, /score is not possible/); assert.match(checkSkate({ ...base, score: 'lots' }).error, /cannot be read/); assert.match(checkSkate({ ...base, score: -5 }).error, /cannot be read/);
  assert.match(checkSkate({ ...base, ticket: { ...ticket, at: now - 3 * 3600_000 }, timeMs: 120_000 }).error, /too long ago/);
  assert.equal(skateKey('philadelphia'), 'skate-philadelphia'); assert.ok(isSkateKey('skate-philadelphia') && !isSkateKey('skate-paris') && !isSkateKey('philadelphia'));
  // rewards: a skate run won is a first win; it is not one of the seven cities
  assert.deepEqual(owed(['skate-philadelphia']).map(t => t.tier), ['first']); assert.deepEqual(owed(['skate-philadelphia'], ['first']), []); assert.deepEqual(owed(['skate-paris']), []);
  assert.deepEqual(owed([...CITIES.slice(1), 'skate-philadelphia'], ['first']), [], 'six cities and a skate run are not all seven'); assert.deepEqual(owed([...CITIES, 'skate-philadelphia'], ['first']).map(t => t.percent), [20]);
  assert.ok(receiptFresh({ city: 'skate-philadelphia', at: now - 1000 }, now) && !receiptFresh({ city: 'skate-paris', at: now - 1000 }, now));
  // the skate run's own picture: an open street (no race barriers) in a golden hour, dressed with planters, hedges, umbrellas and pigeons
  assert.ok(existsSync(new URL('../src/race/real/sky-gold.jpg', import.meta.url))); assert.match(src('race/look.js'), /gold: \{ file: 'sky-gold\.jpg'/); assert.match(src('race/look.js'), /if \(o\.open\) return \{\};/); assert.match(src('race/look.js'), /uGrade/);
  assert.match(src('race/storm.js'), /photoSky: 'gold', sun: low/); assert.match(src('race/game.js'), /\{ open: true, kerbside: theme\.kerbside \}/); assert.match(src('race/skate.js'), /dressed: \{ planters/); assert.match(src('race/skate.js'), /flocks/);
  // the game and the hub name the same files and rules
  assert.match(src('race-routes.js'), /'\/race\/skate\.js'/); assert.match(src('race/game.js'), /'\/skate\.js'/); assert.match(src('race/game.js'), /mode: 'skate'/); assert.match(src('race-routes.js'), /checkSkate\(/);
});

test("the skate run's skater is a real figure: a model with the skeleton the game turns", () => {
  const glb = readFileSync(new URL('../src/race/real/skater.glb', import.meta.url));
  assert.equal(glb.subarray(0, 4).toString(), 'glTF'); { const sent = gzipSync(glb, { level: 6 }).length; /* as the hub sends it (race-routes.js) */ assert.ok(sent < 1_200_000, `the model is ${sent} bytes`); }
  const len = glb.readUInt32LE(12), doc = JSON.parse(glb.subarray(20, 20 + len).toString('utf8')), names = doc.nodes.map(n => n.name);
  assert.equal(doc.skins.length >= 1, true); const joints = new Set(doc.skins[0].joints.map(j => doc.nodes[j].name));
  for (const b of S.BONES) assert.ok(joints.has(b), `the model has no ${b} bone`);
  assert.deepEqual(doc.materials.map(m => m.name).sort(), ['beanie', 'eyes', 'face', 'outfit', 'shoes', 'skin', 'teeth']); // (the brows are painted into the face)
  assert.ok(doc.meshes.every(m => m.primitives.every(p => p.attributes.JOINTS_0 != null && p.attributes.WEIGHTS_0 != null)), 'every part moves with the skeleton');
  assert.deepEqual(doc.extensionsRequired || [], ['KHR_mesh_quantization'], 'nothing three.js needs a decoder for');
  assert.ok(names.includes('Root') && names.includes('pelvis'));
  // the game fetches it beside the street, wears it when it arrives, and keeps the jointed figure until then; the hub serves the model and its reader
  assert.match(src('race/skate.js'), /return \{ root, pose, wear, get real\(\)/); assert.match(src('race/skate.js'), /if \(rig\) \{ rig\(\); .*\} else \{/); assert.match(src('race/skate.js'), /real\/skater\.glb/);
  assert.match(src('race/game.js'), /S\.model \? S\.model\(assets\)/); assert.match(src('race/game.js'), /set\.skater\.wear\(g\)/);
  assert.match(src('race-routes.js'), /loaders\\\/\(GLTF\|KTX2\)Loader\\\.js/); assert.match(src('race-routes.js'), /model\/gltf-binary/); assert.match(src('race-routes.js'), /connect-src 'self' blob:/);
  // pushing, the hips open down the road and the back foot points that way; fallen, the figure is lifted to rest on the road
  assert.match(src('race/skate.js'), /open = 0\.8 \* push \* \(1 - down\)/); assert.match(src('race/skate.js'), /yB = 1\.45 \* push/); assert.match(src('race/skate.js'), /pose\.lift = -under/); assert.match(src('race/skate.js'), /body\.position\.set\(0, 0, pose\.lift\)/);
  for (const f of ['figure.py', 'dress.py', 'textures.mjs', 'README.md']) assert.ok(existsSync(new URL(`../scripts/race/skater/${f}`, import.meta.url)), `${f} is missing`);
});

test('no real building stands in the road, and the camera is never inside one', () => {
  for (const c of circuits.filter(x => x.real)) {
    const t = G.buildTrack(c), P = t.P, n = t.n, real = JSON.parse(src(`race/real/${c.id}.json`)), RX = real.version >= 2 ? 6 : 5;
    const B = real.buildings.map(row => { const pts = []; let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (let i = RX; i + 1 < row.length; i += 2) { const x = row[i] / 10, y = row[i + 1] / 10; pts.push([x, y]); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } return { h: row[0] / 10, base: row[1] / 10, pts, x0, y0, x1, y1 }; });
    const inside = (b, x, y) => { if (x < b.x0 || x > b.x1 || y < b.y0 || y > b.y1) return false; let on = false; const p = b.pts; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > y) !== (p[j][1] > y) && x < (p[j][0] - p[i][0]) * (y - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) on = !on; return on; };
    const hit = (x, y, z) => B.some(b => z >= b.base && z <= b.h && inside(b, x, y));
    // the road, its verge and its barriers: a lattice across the corridor at every point of the course
    const inRoad = []; for (let i = 0; i < n; i++) for (let off = -12.5; off <= 12.5; off += 2.5) if (hit(P[i].x - P[i].ty * off, P[i].y + P[i].tx * off, 1.5)) inRoad.push(i);
    assert.deepEqual([...new Set(inRoad)], [], `${c.name}: a building stands in the road at these points of the course`);
    // the camera: the car anywhere across the road, the camera behind it in the chase and the far view, still turning after the car has turned
    const inCam = new Set(); for (const [back, high] of [[10.2, 3.1], [15.5, 5.3]]) for (let i = 0; i < n; i++) for (const off of [-7.5, -4, 0, 4, 7.5]) for (const lag of [0, 1, 2]) { const p = P[i], q = P[((i - lag) % n + n) % n], e = G.overRoad(t, p.x - p.ty * off - q.tx * back, p.y + p.tx * off - q.ty * back, i); if (hit(e.x, e.y, high)) inCam.add(i); }
    assert.deepEqual([...inCam], [], `${c.name}: the camera would be inside a building at these points of the course`);
    // and a spot already over the road is left where it is
    const e = G.overRoad(t, P[40].x - P[40].ty * 3, P[40].y + P[40].tx * 3, 40); assert.ok(Math.hypot(e.x - (P[40].x - P[40].ty * 3), e.y - (P[40].y + P[40].tx * 3)) < 1e-9);
  }
  assert.match(src('race/game.js'), /const eye = overRoad\(track, player\.x \+ ox \* dist/);
});

test('a button cannot stay held when the phone never says the finger lifted', () => {
  const g = src('race/game.js'), css = src('race/game.css');
  // the HUD holds every touch itself, and its read-outs never take one
  const pads = src('race/pads.js'); assert.match(g, /const hold = \(hud, e\) => \{ try \{ hud\.setPointerCapture\(e\.pointerId\)/); assert.equal(g.match(/e\.preventDefault\(\); hold\(hud, e\);/g).length, 1, 'the race'); assert.match(pads, /const down = e => \{ X\.hold\(hud, e\);/, 'and the skate run');
  assert.match(css, /\.fbr-hud \*\{pointer-events:none\}/); assert.match(css, /\.fbr-hud button\{pointer-events:auto\}/); assert.match(css, /-webkit-touch-callout:none/);
  // whenever a finger lifts, what is held is checked against the fingers really on the screen; none left, everything is let go
  assert.match(g, /if \(!on\.length\) \{ at\.clear\(\); return letGo\(\); \}/); assert.match(g, /window\.addEventListener\('touchend', lifted, true\); window\.addEventListener\('touchcancel', lifted, true\)/);
  // a first finger landing clears what an earlier touch left behind; so does putting the page away
  assert.match(g, /e\.isPrimary && e\.pointerType === 'touch' && held\(\)\.length\) letGo\(\)/); assert.match(g, /if \(document\.hidden\) letGo\(\)/);
  assert.match(g, /off = hands\(hud, up, letGo, \(\) => \[\.\.\.presses\.keys\(\)/); assert.match(pads, /off = X\.hands\(hud, up, letGo, \(\) => \[\.\.\.presses\.keys\(\)/); assert.match(g, /window\.removeEventListener\('keyup', key\); off\(\);/); assert.match(g, /window\.removeEventListener\('keyup', key\); pads\.off\(\);/, 'and the listeners go when the run does');
  // and Ollie lets go by itself after a few seconds
  assert.match(pads, /if \(t - p\.at > 5000\) p\.k === 'ollie' && presses\.clear\(\)/);
});

test("a Maps key brings the fly-in over Google's city, and nothing else", () => {
  const g = src('race/game.js'), r = src('race-routes.js'), css = src('race/game.css');
  // the race stays in the built city unless the map is asked for by name
  assert.match(g, /if \(opts\.mapsKey && opts\.mapRace\) gmap = await loadMap\(track\)/); assert.match(r, /mapRace: env\.RACE_ON_GOOGLE_MAP === '1'/); assert.match(src('race.html'), /mapRace: Boolean\(cfg\.mapRace\)/);
  // the shop's page once lost a slash from the hub's address (remove_last takes one from https://) and loaded nothing
  assert.doesNotMatch(src('../docs/race/theme/fb-race.liquid'), /remove_last: '\/'/); assert.match(src('../docs/race/theme/fb-race.liquid'), /shopUrl: \{\{ shop\.url \| json \}\}/);
  assert.match(src('../src/race/home.js'), /class="fbr-brand" href="\$\{X\.shop\}\/"/, 'the game has a way back to the shop');
  assert.match(src('../docs/race/theme/fb-race.liquid'), /mapRace: \{\{ section\.settings\.map_race \| json \}\}/); assert.match(src('../docs/race/theme/fb-race.liquid'), /"id": "map_race", "label": "Race on Google's map", "default": false/);
  // the fly-in: a day run with a key, once a visit; the city is put up while the street is built, and flown when the street is ready
  assert.match(g, /const fly = opts\.mapsKey && !ground && !flown\[c\.id\] && !\(c\.theme && c\.theme\.night\) \? flyOver\(c, track, course\) : null/); assert.match(g, /importLibrary\('maps3d'\)/); assert.match(g, /new lib\.Map3DElement\(/);
  assert.match(g, /if \(fly\) await fly\.go\(ui\.querySelector\('\[data-skip\]'\)\)\.catch\(\(\) => false\);\n      run\.t0 = performance\.now\(\);/, 'the lights wait for the flight');
  assert.match(g, /map\.flyCameraTo\(\{ endCamera: low, durationMillis: 6200 \}\)/); assert.match(g, /good >= 6 \|\| now - t0 > 6000/, 'it sets off when the picture runs smoothly'); assert.match(g, /if \(fly\) setTimeout\(fly\.away, 120\)/);
  assert.match(g, /if \(!up \|\| !map \|\| gone\) return false; flown\[c\.id\] = true;/, 'no map in time: the run just starts');
  assert.match(css, /\.fbr-fly3d\{position:absolute;inset:0;background:#0d1117/); assert.match(css, /\.fbr-fly3d\.out\{opacity:0\}/);
  // the hub's own page lets Google's map in only when a key is set
  assert.match(r, /env\.GOOGLE_MAPS_BROWSER_KEY \? MAP_RULES : PAGE_RULES/); assert.match(r, /'wasm-unsafe-eval' blob: https:\/\/\*\.googleapis\.com/); assert.match(r, /worker-src blob:/);
  assert.ok(!/AIza[0-9A-Za-z_-]{20,}/.test(g + r + css + src('race.html')), 'no key is written into the code');
});

test('the tyres slide: the tail hangs out in a hard turn, further under braking and in the rain, swings across when the stick is thrown over, and settles', () => {
  const track = G.buildTrack(circuits[0]), go = (me, brake) => { const { cars, rival } = G.makeGrid(track, me, 0, 'formula'), run = { track, cars, clock: 0, steer: 0, rival, mine: track.profile(me), aid: { brake: false } }, p = cars.find(k => k.me), pr = track.profile(rival); run.cars = [p]; /* the road to itself */ p.v = 45; let most = 0;
    for (let i = 0; i < 40; i++) { G.step(run, 1 / 60, { x: 1, g: brake ? 0 : 1, b: brake ? 1 : 0 }, pr); most = Math.max(most, run.slip); } const flick = run; for (let i = 0; i < 22; i++) G.step(flick, 1 / 60, { x: -1, g: 1, b: 0 }, pr); const across = run.slip; for (let i = 0; i < 90; i++) G.step(run, 1 / 60, { x: 0, g: 1, b: 0 }, pr); return { most, across, rest: Math.abs(run.slip) }; };
  const dry = go(G.CARS.formula, false), braked = go(G.CARS.formula, true), rain = go(G.inRain(G.CARS.formula), false);
  assert.ok(dry.most > 0.03 && dry.most < 0.2, `dry ${dry.most.toFixed(3)} rad`); assert.ok(braked.most > dry.most * 1.3, `braking into it ${braked.most.toFixed(3)}`); assert.ok(rain.most > dry.most * 1.3, `in the rain ${rain.most.toFixed(3)}`);
  assert.ok(dry.across < 0, 'thrown the other way, the tail comes across'); assert.ok(dry.rest < 0.02, 'and it settles when the car runs straight');
  const wet = G.inRain(G.CARS.formula); assert.ok(wet.grip < G.CARS.formula.grip && wet.brake < G.CARS.formula.brake && G.CARS.formula.wet === undefined, 'rain takes grip from a copy, not from the car itself');
});

test('the driving: pedals squeeze in and can be held part way, the wheel and the tyres take a moment, and braking, power and turning share the grip', () => {
  const track = G.buildTrack(circuits[0]), alone = (v = 0, id = 'formula') => { const me = G.CARS[id], { cars, rival } = G.makeGrid(track, me, 0, id), p = cars.find(k => k.me), run = { track, cars: [p], clock: 0, rival, mine: track.profile(me), aid: { brake: false } }; p.v = v; return { run, p, go(secs, input) { for (let i = 0; i < Math.round(secs * 60); i++) G.step(run, 1 / 60, input, track.profile(rival)); return this; } }; };
  // the pedals: neither is a switch, both come in within half a second, and half a pedal is about half the pull and half the stop
  { const a = alone(20).go(1 / 60, { x: 0, g: 1, b: 0 }); assert.ok(a.run.thr > 0 && a.run.thr < 0.15); a.go(0.5, { x: 0, g: 1, b: 0 }); assert.equal(a.run.thr, 1); assert.ok(a.run.load > 0.2, 'the weight goes back on the gas'); a.go(0.05, { x: 0, g: 1, b: 1 }); assert.ok(a.run.brk > 0 && a.run.brk < 0.6 && a.run.thr < 1, 'the brake squeezes in and the gas comes off'); a.go(0.4, { x: 0, g: 0, b: 1 }); assert.ok(a.run.load < -0.5, 'and forward on the brake'); }
  { const gain = g => { const a = alone(20).go(0.5, { x: 0, g, b: 0 }), v = a.p.v; return a.go(0.5, { x: 0, g, b: 0 }).p.v - v; }, stop = b => { const a = alone(50).go(0.3, { x: 0, g: 0, b }), v = a.p.v; return v - a.go(0.4, { x: 0, g: 0, b }).p.v; }; assert.ok(gain(0.5) > gain(1) * 0.3 && gain(0.5) < gain(1) * 0.65, `half gas ${gain(0.5).toFixed(1)}, full ${gain(1).toFixed(1)} m/s in half a second`); assert.ok(stop(0.5) > stop(1) * 0.4 && stop(0.5) < stop(1) * 0.7); }
  // it goes up through all seven gears and back down, one at a time
  { const a = alone(), seen = [1]; for (let t = 0; t < 700; t++) { a.go(1 / 60, { x: 0, g: 1, b: 0 }); a.p.idx = 0; a.p.x = track.P[0].x; a.p.y = track.P[0].y; if (a.run.gr !== seen[seen.length - 1]) seen.push(a.run.gr); } assert.deepEqual(seen, [1, 2, 3, 4, 5, 6, 7]); a.go(3, { x: 0, g: 0, b: 1 }); assert.ok(a.p.v < 5 && a.run.gr <= 2); }
  // the turn builds and dies away: no jump in how fast the nose is coming round from one frame to the next, whatever the thumb does
  { const a = alone(45), rate = []; let h = a.p.h; for (let i = 0; i < 90; i++) { a.go(1 / 60, { x: i < 30 ? 1 : i < 60 ? -1 : 0, g: 1, b: 0 }); rate.push((h - a.p.h) * 60); h = a.p.h; } let jump = 0; for (let i = 1; i < 90; i++) jump = Math.max(jump, Math.abs(rate[i] - rate[i - 1])); assert.ok(rate[0] < rate[12] * 0.3 && rate[12] > 0.45, `first frame ${rate[0].toFixed(2)}, a fifth of a second in ${rate[12].toFixed(2)} rad/s`); assert.ok(jump < 0.32, `the biggest jump was ${jump.toFixed(2)} rad/s`); assert.ok(Math.abs(rate[89]) < 0.03, 'let go, it runs straight'); }
  // the tyres share their grip: hard on the brake the car turns less than rolling free
  { const turn = b => { const a = alone(60).go(0.35, { x: 1, g: 0, b }); return a.run.lat; }; assert.ok(turn(1) < turn(0) * 0.95 && turn(1) > turn(0) * 0.7, `on the brake ${turn(1).toFixed(1)}, off it ${turn(0).toFixed(1)} m/s²`); }
  // power out of a slow corner hangs the tail out further than a fast one taken at the same lock; and a parked car does not spin where it stands
  { const tail = v => alone(v, 'san-francisco').go(0.4, { x: 1, g: 1, b: 0 }).run.slip; assert.ok(tail(20) > tail(60) * 1.15, `slow ${tail(20).toFixed(3)}, fast ${tail(60).toFixed(3)}`); const a = alone(0), h = a.p.h; a.go(1, { x: 1, g: 0, b: 0 }); assert.ok(Math.abs(a.p.h - h) < 0.01); }
  // the same drive at 30 and 120 frames a second ends in the same place, near enough
  { const end = fps => { const a = alone(30); for (let i = 0; i < 2 * fps; i++) G.step(a.run, 1 / fps, { x: i < fps / 2 ? 0.3 : 0, g: 1, b: 0 }, track.profile(a.run.rival)); return a.p; }, a = end(30), b = end(120); assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < 4 && Math.abs(a.v - b.v) < 1.5, `${Math.hypot(a.x - b.x, a.y - b.y).toFixed(1)} m and ${Math.abs(a.v - b.v).toFixed(2)} m/s apart`); }
  const g = src('race/game.js'); assert.match(g, /getGamepads/); assert.match(g, /t\.p = clamp\(1 - /); assert.match(src('race/game.css'), /\.fbr-btns i::after\{[^}]*--p/);
});

test('the road cars: twelve different bodies with wheels in their arches, and the name on everything is the logo itself, not a typeface', () => {
  const w = {}; for (const f of ['race/wordmark.js', 'race/roadcars.js', 'race/stable.js', 'race/bikes.js']) new Function('window', 'document', src(f))(w, {});
  // every city gives a car of its own, no two the same body, and each body holds its own wheels: inside its length, above the road, apart from each other
  const road = Object.values(G.CARS).map(c => c.shape).filter(s => s !== 'formula' && s !== 'quad' && !w.FBBike.SHAPES[s]); assert.equal(road.length, 12); assert.equal(new Set(road).size, 12, 'two cars have the same body');
  for (const s of road) { const S = w.FBRoad.SHAPES[s], F = w.FBRoad.lines(S); assert.ok(S.front + S.r < S.L / 2 + 0.05 && S.rear - S.r > -S.L / 2 - 0.05, `${s}: a wheel stands outside the body`); assert.ok(S.front - S.rear > 2 && S.front - S.rear < 3.2, `${s}: wheelbase ${S.front - S.rear}`); assert.ok(S.low > 0.1 && S.low < S.r, `${s}: the sill is not between the road and the hub`);
    for (const wx of [S.front, S.rear]) { assert.ok(F.top(wx) > S.r * 2, `${s}: the wheel comes through the wing`); assert.ok(F.wide(wx) <= S.W + 0.06, `${s}: wider at the wheels than it says it is`); } }
  // the logo: the same outline as the hub's own file, and nothing in the game types the name in a font instead
  const own = src('icons/wordmark-white.svg').match(/ d="([^"]+)"/)[1], flat = d => d.replace(/\s+/g, ' ').trim(); assert.equal(flat(w.FBWord.OUTLINE), flat(own), 'src/race/wordmark.js is not the logo in src/icons/wordmark-white.svg');
  for (const f of ['cars.js', 'gear.js', 'roadcars.js', 'look.js', 'skate.js', 'street.js', 'city.js', 'fronts.js', 'tv.js', 'storm.js']) assert.doesNotMatch(src(`race/${f}`), /fillText\([^)]*future basics/i, `${f} types the name in a font`);
  for (const f of ['cars.js', 'roadcars.js', 'look.js', 'gear.js', 'street.js', 'park.js', 'pitch.js', 'court.js', 'folk.js']) assert.match(src(`race/${f}`), /FBWord/, `${f} does not draw the logo`); assert.match(readFileSync(new URL('../scripts/race/skater/textures.mjs', import.meta.url), 'utf8'), /wordmark-white\.svg/);
  for (const f of ['wordmark.js', 'roadcars.js']) { assert.ok(src('race-routes.js').includes(`'/race/${f}'`), `${f} is not served`); assert.ok(src('race/game.js').includes(`'/${f}'`), `${f} is not loaded`); }
  // the cars are ours: none carries a maker's name
  assert.doesNotMatch(src('race/roadcars.js') + src('race/stable.js') + src('race/bikes.js') + src('race/cabin.js') + src('race/garage.js') + JSON.stringify(G.CARS), /mustang|lamborghini|lambo\b|ferrari|nissan|skyline|gt-?r\b|renault|toyota|ae86|mazda|porsche|austin|cooper|\bford\b|cadillac|escalade|range ?rover|land ?rover|harley|ducati|yamaha|kawasaki|suzuki|\b911\b|\bgt40\b/i);
});

test('a slow device: a rival is always drawn where it is, however long a frame takes, so none is left on the grid and nothing unseen holds the player up', () => {
  for (const c of circuits) for (const dt of [1 / 60, 1 / 30, 0.05]) { const track = G.buildTrack(c), me = G.CARS.formula, { cars, rival } = G.makeGrid(track, me, 0, 'formula'), run = { c, track, cars, rival, clock: 0, mine: track.profile(me), aid: { steer: true } }, prof = track.profile(rival);
    for (let t = 0; t < 60; t += dt) { run.clock += dt * 1000; G.step(run, dt, { x: 0, g: 1, b: 0 }, prof); for (const k of cars) if (!k.me) { let d = k.s - track.P[k.idx].s; if (d < 0) d += track.len; assert.ok(d < 14, `${c.id}, ${Math.round(1 / dt)} frames a second: a rival is drawn ${Math.round(d)} m from where it is`); } }
    for (const k of cars) assert.ok(k.prog > 20, `${c.id}, ${Math.round(1 / dt)} frames a second: a car did not leave the grid`); }
});

test('the picture: the grandstand is never in the road, and the race waits for a picture the browser took away', () => {
  const w = {}; new Function('window', 'document', src('race/look.js'))(w, {});
  for (const c of circuits) { const track = G.buildTrack(c), s = w.FBLook.standSpot(track, JSON.parse(src(`race/real/${c.id}.json`))); assert.ok(s, `${c.id} has no grandstand`); const cs = Math.cos(s.a), sn = Math.sin(s.a);
    for (let u = -s.len / 2; u <= s.len / 2; u += 1) for (const v of [-0.75, 4, 8, 11.2]) { const x = s.x + cs * u - sn * v, y = s.y + sn * u + cs * v, near = Math.min(...track.P.map(q => { const t = Math.max(0, Math.min(q.d, (x - q.x) * q.tx + (y - q.y) * q.ty)); return Math.hypot(x - q.x - q.tx * t, y - q.y - q.ty * t); })); assert.ok(near > 10, `${c.id}: the grandstand is ${near.toFixed(1)} m from the middle of the road`); } }
  const look = src('race/look.js'), game = src('race/game.js'); assert.match(look, /webglcontextlost/); assert.match(look, /webglcontextrestored/); assert.equal((game.match(/if \(noPicture\(look/g) || []).length, 2, 'the race and the skate run both wait');
  // a change of quality resizes the canvas, which wipes it: only at the start of a frame, never after one is drawn
  assert.match(look, /if \(weigh\(keep, ms, capped\)\) \{ level = keep\.level; down = true; \}/); assert.match(look, /if \(down\) \{ down = false; apply\(\); \}/);
  // no comment has swallowed the end of a line of code (it happened: the picture was never given its size)
  for (const f of ['look.js', 'game.js', 'park.js', 'skate.js', 'gear.js', 'city.js', 'cars.js', 'roadcars.js', 'stable.js', 'bikes.js', 'cabin.js', 'crash.js', 'feel.js', 'garage.js', 'street.js', 'storm.js', 'tv.js', 'fronts.js', 'hills.js', 'cable.js', 'parked.js', 'soccer.js', 'hoops.js', 'player.js', 'pitch.js', 'court.js', 'story.js', 'folk.js', 'roam.js', 'pads.js', 'chart.js', 'crowd.js', 'voice.js', 'green.js', 'falls.js', 'bar.js', 'places.js', 'bits.js', 'europe.js', 'nights.js', 'trackside.js', 'cup.js', 'heat.js', 'patrol.js']) for (const [i, line] of src(`race/${f}`).split('\n').entries()) { const m = /[;{}] \/\/ (.*)$/.exec(line); if (m) assert.doesNotMatch(m[1], /\);\s\S*\w+\.\w+\(.*\);/, `${f}:${i + 1}: code after a comment`); }
});

test('the championship: points for all six, ties settled by wins, the leader at the back, and a season that can be won or lost', () => {
  const w = { ...win }; w.window = w; vm.runInNewContext(src('race/game.js'), { window: w, document: { readyState: 'loading', addEventListener() {}, querySelector: () => null }, navigator: {}, localStorage: {}, performance, console }); vm.runInNewContext(src('race/cup.js'), { window: w, document: {}, console, performance }); const F = w.FBCup, K = w.FBRace, own = x => JSON.parse(JSON.stringify(x));
  assert.deepEqual(own(F.ROUNDS), CITIES, 'the seven cities, in the order the game has them'); assert.equal(F.RIVALS.length, 5); assert.equal(new Set(F.RIVALS.map(r => r.home)).size, 5); for (const r of F.RIVALS) assert.ok(CITIES.includes(r.home) && r.ahead && r.behind, r.id);
  // the helmets are the colours of the cars their teams race (cars.js)
  const cars = src('race/cars.js'); for (const r of F.RIVALS) assert.match(cars, new RegExp(`base: 0x${r.base.toString(16).padStart(6, '0')}, two: 0x${r.two.toString(16).padStart(6, '0')}, low: 0x[0-9a-f]+, name: '${r.team.toUpperCase()}', no: ${r.no} `), r.name);
  // the table
  const cup = F.fresh(); assert.equal(F.round(cup), 0); F.record(cup, ['ines', 'me', 'kofi', 'yuki', 'dario', 'petra']); F.record(cup, ['me', 'ines', 'kofi', 'yuki', 'dario', 'petra']); let t = F.table(cup); assert.deepEqual(own(t.map(r => [r.id, r.points, r.pos]).slice(0, 3)), [['me', 43, 1], ['ines', 43, 2], ['kofi', 30, 3]]); // level, and with the same results: whoever was ahead last time out
  assert.match(F.said(cup), /You lead, level on points with Ines Marlo/); assert.deepEqual(own(F.table(cup, 1).map(r => r.id)), ['ines', 'me', 'kofi', 'yuki', 'dario', 'petra']);
  { const c = F.fresh(); F.record(c, ['yuki', 'me', 'kofi', 'ines', 'dario', 'petra']); F.record(c, ['ines', 'me', 'dario', 'kofi', 'petra', 'yuki']); F.record(c, ['ines', 'kofi', 'yuki', 'dario', 'me', 'petra']); const q = F.table(c), y = q.findIndex(r => r.id === 'yuki'), m = q.findIndex(r => r.me); assert.equal(q[y].points, 48); assert.equal(q[m].points, 46); assert.ok(y < m); }
  assert.throws(() => F.record(cup, ['me', 'ines']), /all six/);
  // what was kept is read back whole, and nonsense is not
  assert.deepEqual(own(F.load(JSON.parse(JSON.stringify(cup)))), own(cup)); assert.equal(F.load(null), null); assert.equal(F.load({ results: 'x' }), null); assert.deepEqual(own(F.load({ season: 'two', results: [cup.results[0], ['me', 'me', 'kofi', 'yuki', 'dario', 'petra']] })), { season: 1, results: [own(cup.results[0])] });
  // the grid: the player last to begin with, then the table turned over; everybody in a place of their own, and the player still the last car in the list
  const first = F.field(F.fresh()), track = K.buildTrack(circuits[1]); assert.equal(first.slot.me, 5); const f = F.field(cup); assert.deepEqual([f.slot.me, f.slot.ines, f.slot.petra], [5, 4, 0]);
  { const low = F.fresh(); F.record(low, ['ines', 'kofi', 'yuki', 'dario', 'petra', 'me']); const g = F.field(low), { cars: grid } = K.makeGrid(track, K.CARS.tokyo, 1, 'tokyo', g); assert.ok(grid.at(-1).me); assert.equal(g.slot.me, 0); assert.equal(Math.max(...grid.map(k => k.prog)), grid.at(-1).prog, 'last in the table starts first'); assert.equal(new Set(grid.map(k => k.prog)).size, 6); grid.slice(0, 5).forEach((k, i) => { assert.equal(k.spec.color, F.RIVALS[i].base); assert.equal(k.pace, g.pace[F.RIVALS[i].id]); }); }
  const plain = K.makeGrid(track, K.CARS.formula, 1, 'formula'); assert.deepEqual(own(plain.cars.map(k => [k.prog, k.pace])), own(G.makeGrid(track, G.CARS.formula, 1, 'formula').cars.map(k => [k.prog, k.pace]))); assert.deepEqual(own(plain.cars.map(k => k.prog)), [-1, -2, -3, -4, -6, -7].map((_, i) => -Math.round((i + 1) * 9 / 8))); // a race outside it is as it was
  for (let s = 1; s < 6; s++) { const c = F.fresh(s); for (let n = 0; n < 7; n++) { const p = F.field(c).pace; for (const r of F.RIVALS) assert.ok(p[r.id] > 0.92 && p[r.id] < 1.045, `season ${s}, round ${n + 1}: ${r.name} at ${p[r.id].toFixed(3)}`); F.record(c, ['me', 'ines', 'kofi', 'yuki', 'dario', 'petra']); } assert.ok(F.done(c)); assert.equal(F.record(c, []).results.length, 7, 'nothing is added to a season that is over'); assert.equal(F.said(c), 'You are the champion.'); }
  for (const [n, x] of [[1, '1st'], [2, '2nd'], [3, '3rd'], [4, '4th'], [6, '6th']]) assert.equal(F.nth(n), x); assert.equal(F.word(['me', 'yuki', 'ines', 'kofi', 'dario', 'petra']).line, F.who('yuki').behind); assert.equal(F.word(['kofi', 'me', 'ines', 'yuki', 'dario', 'petra']).line, F.who('kofi').ahead);
  // a podium in it is a podium like any other, and that is all: no discount of its own, and the hub is told nothing more than before
  const game = src('race/game.js'); assert.ok(src('race-routes.js').includes("'/race/cup.js'") && game.includes("'/cup.js'")); assert.doesNotMatch(src('race/cup.js'), /% off|fetch\(|\/discount/); assert.doesNotMatch(src('race.js'), /cup|championship/i);
});

test('beside the track: tyres on the outside of the slow corners, boards before them, and a car that meets the tyres first', async () => {
  const w = {}; vm.runInNewContext(src('race/trackside.js'), { window: w, document: {}, console }); const F = w.FBTrackside;
  for (const c of circuits) { const track = G.buildTrack(c), v = track.profile(G.CARS.formula), stops = F.brakes(track, v), soft = F.tyres(track, v); assert.ok(stops.length >= 5, `${c.id}: ${stops.length} places to brake`);
    for (const b of stops) assert.ok(v[b.from] - v[b.to] > 13, `${c.id}: braking at ${b.from}`); assert.ok(soft.length >= 30 && soft.length <= 90, `${c.id}: ${soft.length} points with tyres`);
    const by = new Map(); for (const [i, side, q] of soft) { assert.equal(track.P[i].soft[side], F.DEEP); by.set(q, [...(by.get(q) || []), [i, side]]); } // the corner turns away from them
    for (const list of by.values()) { const turn = list.reduce((a, [i]) => a + track.P[i].ks, 0); assert.ok(turn * list[0][1] < 0.02, `${c.id}: tyres on the inside of the corner at ${list[0][0]}`); }
    // steered into them, the car stops short of the wall, and is hurt less than by the wall itself
    const run = soften => { const t = G.buildTrack(c); if (soften) F.tyres(t, v); const [i, side] = soft[4], me = { ...G.CARS.formula }, { cars, rival } = G.makeGrid(t, me, 0, 'formula'), mine = cars.at(-1), p = t.P[i], hits = []; Object.assign(mine, { x: p.x - p.ty * side * 6, y: p.y + p.tx * side * 6, h: Math.atan2(p.ty, p.tx) + side * 0.6, idx: i, prog: i, v: 26 }); const r = { c, track: t, cars, clock: 0, go: true, over: false, steer: 0, level: 0, rival, aid: {} }; let far = 0; for (let k = 0; k < 60; k++) { r.clock += 16; G.step(r, 0.016, { x: 0, g: 0, b: 0 }, t.profile(rival), e => { if (e.kind === 'wall') { hits.push(e.dv); far ||= Math.abs(r.off); } }); } return { far, dv: hits[0] || 0 }; };
    const a = run(true), b = run(false); if (b.dv > 2) { assert.ok(a.far < b.far - 0.4, `${c.id}: ${a.far.toFixed(2)} m out against ${b.far.toFixed(2)}`); assert.ok(a.dv < b.dv, `${c.id}: the tyres hurt as much as the wall`); } }
  // the picture of the people is there in both forms, and as big as the drawing of them takes it to be
  const m = await sharp(readFileSync(new URL('../src/race/real/fans.webp', import.meta.url))).metadata(); assert.deepEqual([m.width, m.height, m.hasAlpha], [2016, 2400, true]); const k = readFileSync(new URL('../src/race/real/fans.ktx2', import.meta.url)); assert.deepEqual([k.readUInt32LE(20), k.readUInt32LE(24)], [2016, 2400]); assert.ok(k.length < 1e6);
  const t = src('race/trackside.js'), game = src('race/game.js'); assert.match(t, /vec2\(2016\.0, 2400\.0\)/); assert.ok(src('race-routes.js').includes("'/race/trackside.js'") && game.includes("'/trackside.js'"));
  for (const re of [/side\.lights\(lit\)/, /side\.lights\(0\); side\.flag\('green'/, /marks\.flag\('yellow', 6\)/, /side\.flag\('end'\); side\.party\(/, /keep: side \? \[side\.keep\] : null/]) assert.match(game, re);
});

test('the places: the museum stands on its hill over its seventy-two steps, the piers stand in the bay, and nothing of either is in the road', () => {
  const w = {}; vm.runInNewContext(src('race/places.js'), { window: w, document: {}, console }); const L = w.FBPlaces, HALF = 13; assert.equal(L.plan('tokyo', {}), null);
  const plan = id => { const c = circuits.find(x => x.id === id), track = G.buildTrack(c); return { c, track, place: L.plan(id, { track, city: c, half: HALF }), clear: (x, y, r = 0) => !track.P.some(p => Math.hypot(p.x - x, p.y - y) < HALF + r) }; };
  // the steps: seventy-two, all the same height, going down to the street without a gap
  assert.equal(L.treads.length, 72); L.treads.forEach(([a, b, z], i) => { assert.ok(b > a); if (i) { const p = L.treads[i - 1]; assert.ok(Math.abs(a - p[1]) < 1e-9 && Math.abs(p[2] - z - 11 / 72) < 1e-9); } }); assert.ok(Math.abs(L.treads[71][2]) < 1e-9 && L.stepZ(0) === 11 && L.stepZ(999) === 0);
  { const { c, track, place, clear } = plan('philadelphia'), m = c.landmarks.find(l => l.kind === 'artmuseum'), at = track.toXY(...m.at); assert.ok(Math.abs(place.height(at.x, at.y) - place.up) < 0.01, 'the museum stands on level ground');
    for (const p of track.P) assert.equal(place.height(p.x, p.y), 0, 'the road is not under the hill');
    let s = 5; const q = () => ((s = (s * 16807) % 2147483647) / 2147483647), folk = place.people(q), trees = place.trees(q, () => true); assert.ok(folk.length > 220 && trees.length > 120, `${folk.length} people, ${trees.length} trees`);
    for (const [x, y] of [...folk, ...trees]) assert.ok(clear(x, y), `something at ${x.toFixed(0)}, ${y.toFixed(0)} is in the road`); assert.ok(folk.some(f => f[2] === place.up) && folk.some(f => f[2] === 0) && folk.some(f => f[2] > 2 && f[2] < 9), 'people at the top, on the way up and at the foot'); }
  { const { track, place, clear } = plan('san-francisco'); assert.ok(L.PIERS.length >= 10); for (const p of track.P) assert.equal(place.height(p.x, p.y), 0, 'the road is not under Telegraph Hill');
    for (const [no, ax, ay, bx, by, wide] of L.PIERS) { const n = Math.hypot(bx - ax, by - ay), nx = -(by - ay) / n, ny = (bx - ax) / n; for (let t = 0; t <= 1; t += 0.1) for (const e of [-0.5, 0, 0.5]) assert.ok(clear(ax + (bx - ax) * t + nx * wide * e, ay + (by - ay) * t + ny * wide * e, 0.5), `pier ${no} reaches the road`); }
    for (const [ax, ay, bx, by, deep] of L.HEADS) { const n = Math.hypot(bx - ax, by - ay), nx = (by - ay) / n, ny = -(bx - ax) / n; for (let t = 0; t <= 1; t += 0.1) for (const e of [0, 1]) assert.ok(clear(ax + (bx - ax) * t + nx * deep * e, ay + (by - ay) * t + ny * deep * e, 0.5), `the offices at ${ax}, ${ay} reach the road`); }
    let s = 9; const q = () => ((s = (s * 16807) % 2147483647) / 2147483647); for (const [x, y, , , , z] of place.trees(q, () => true)) assert.ok(z >= 3 && clear(x, y), 'the hill\'s trees stand on the hill'); }
  // the game fetches it, the hub serves it, and the city asks it
  assert.match(src('race/game.js'), /'\/places\.js'/); assert.match(src('race-routes.js'), /'\/race\/places\.js'/); assert.match(src('race/city.js'), /FBPlaces\.plan\(city\.id/);
});

test('the photograph from the air lies under the streets it shows: its box on the plan has the shape of the picture as the map service sends it', async () => {
  // the service keeps the dots square in degrees, so a picture as wide as it is tall covers more metres north to south than east to west
  const { default: sharp } = await import('sharp'); let seen = 0;
  for (const f of readdirSync(new URL('../src/race/real/', import.meta.url)).filter(f => f.endsWith('.json') && !f.includes('hill'))) { const d = JSON.parse(src('race/real/' + f)), g = d.ground; if (!g || !/USGS/.test(g.source || 'USGS')) continue; /* the other cities' pictures are made for the plan, square in metres: below */ seen++; const c = circuits.find(x => x.id === d.id) || runs.find(x => x.id === d.id), k = Math.cos((c ? c.center[0] : 37.79) * Math.PI / 180);
    for (const file of [g.file, g.small]) { const m = await sharp(readFileSync(new URL('../src/race/real/' + file, import.meta.url))).metadata(), wide = (g.x1 - g.x0) / (111320 * k) / m.width, tall = (g.y1 - g.y0) / 110540 / m.height; assert.ok(Math.abs(wide / tall - 1) < 0.004, `${file}: a dot is ${(wide / tall).toFixed(3)} times as wide as it is tall`); } }
  assert.ok(seen >= 4);
});

test('the five other cities: each has its own ground, water and trees from the map, and nothing built there reaches the road or stops the race', async () => {
  const T = await import('three'), { default: sharp } = await import('sharp');
  // enough of a page for the pictures the pieces are drawn with
  const pen = new Proxy({}, { get: (t, k) => (k === 'createLinearGradient' || k === 'createRadialGradient' ? () => ({ addColorStop() {} }) : k === 'measureText' ? s => ({ width: String(s).length * 10 }) : k in t ? t[k] : () => {}), set: (t, k, v) => { t[k] = v; return true; } });
  const w = {}, page = { createElement: () => ({ width: 0, height: 0, getContext: () => pen }) }, box = vm.createContext({ window: w, document: page, console, innerHeight: 800 }); for (const f of ['places.js', 'bits.js', 'europe.js', 'nights.js']) vm.runInContext(src('race/' + f), box);
  for (const id of ['paris', 'london', 'las-vegas', 'tokyo', 'hong-kong']) {
    const c = JSON.parse(JSON.stringify(circuits.find(x => x.id === id))), real = JSON.parse(src(`race/real/${id}.json`)), track = G.buildTrack(c), HALF = 13; assert.ok(real.ground && real.water.length && real.trees.length > 60 && real.lawns.length, id);
    if (!/USGS/.test(real.ground.source)) for (const f of [real.ground.file, real.ground.small]) { const m = await sharp(readFileSync(new URL('../src/race/real/' + f, import.meta.url))).metadata(), g = real.ground; assert.ok(Math.abs((g.x1 - g.x0) / m.width / ((g.y1 - g.y0) / m.height) - 1) < 0.004, `${f} is stretched`); }
    // which squares of the plan are road, and how far from its middle a spot is
    const cells = new Map(); for (const p of track.P) for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const q = (Math.floor(p.x / 16) + a) + ',' + (Math.floor(p.y / 16) + b); if (!cells.has(q)) cells.set(q, []); cells.get(q).push(p); } const near = (x, y) => (cells.get(Math.floor(x / 16) + ',' + Math.floor(y / 16)) || []).reduce((d, p) => Math.min(d, Math.hypot(p.x - x, p.y - y)), 99);
    for (const [x, y] of real.trees) assert.ok(near(x / 10, y / 10) > HALF, `${id}: a tree of the map is in the road`);
    const place = w.FBPlaces.plan(id, { track, city: c, half: HALF }); let seed = 7; const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647); for (const [x, y] of [...place.people(r), ...place.trees(r, () => true)]) assert.ok(near(x, y) > HALF, `${id}: somebody is standing in the road`);
    const scene = new T.Scene(), mats = new Map(), M = (color, o) => { const k = color + JSON.stringify(o || ''); if (!mats.has(k)) mats.set(k, new T.MeshStandardMaterial({ color, ...o })); return mats.get(k); }, ticks = [], XY = l => { const p = track.toXY(l.at[0], l.at[1]); return [p.x, p.y]; };
    const kit = { T, scene, M, ticks, night: Boolean(c.theme.night), stone: q => M(q), fountain() {}, clockFaces() {}, steel: M(1), dark: M(2), lamp: M(3), pictured() {}, drape() {}, pave() {}, photo: real.ground, city: c, P: track.P, half: HALF, lakes: real.water.map(rings => rings.map(f => { const l = []; for (let i = 0; i < f.length; i += 2) l.push({ x: f[i] / 10, y: f[i + 1] / 10 }); return l; })), roads: real.roads, houses: real.buildings, trees: real.trees, lawns: real.lawns, base: '', far: c.landmarks.filter(l => !l.far && l.kind !== 'none').map(l => [...XY(l), Math.max(l.clear || 0, l.w || 0, l.d || 0, (l.r || 0) * 2, 40) * 0.62 + 34]) };
    for (const l of c.landmarks) if (place.kind[l.kind] && !l.far) { const g = new T.Group(), [x, y] = XY(l); g.position.set(x, y, 0); g.rotation.z = -(l.rot || 0) * Math.PI / 180; place.kind[l.kind](g, l, kit); scene.add(g); }
    const did = place.build(kit); assert.ok(!did.failed && did.blocks > 300, JSON.stringify(did));
    const v = new T.Vector3(), u = new T.Vector3(), im = new T.Matrix4(); for (const at of [0, 37, 95]) { for (const f of ticks) f(at); scene.updateMatrixWorld(true); scene.traverse(m => { if (!m.isMesh || !m.visible || m.material.transparent || (at && !m.isInstancedMesh)) return; const p = m.geometry.attributes.position, n = m.isInstancedMesh ? m.count : 1; for (let i = 0; i < n; i++) { if (m.isInstancedMesh) { m.getMatrixAt(i, im); im.premultiply(m.matrixWorld); } else im.copy(m.matrixWorld); // each corner, and the middle of each side: a post has corners only at its foot and its head
            const q = m.geometry.index, tri = q ? q.count : p.count, every = Math.max(1, Math.floor(tri / 3 / (m.isInstancedMesh ? 260 : 1e9))) * 3; for (let j = 0; j + 2 < tri; j += every) for (let e = 0; e < 3; e++) { const a = q ? q.getX(j + e) : j + e, b = q ? q.getX(j + (e + 1) % 3) : j + (e + 1) % 3; v.fromBufferAttribute(p, a).applyMatrix4(im); u.fromBufferAttribute(p, b).applyMatrix4(im); assert.ok(Number.isFinite(v.x + v.y + v.z), `${id}: ${m.name || 'a piece'} is nowhere`); for (const o of [v, u.add(v).multiplyScalar(0.5)]) if (o.z > 0.3 && o.z < 5 && near(o.x, o.y) < HALF - 0.05) assert.fail(`${id}: something stands in the road at ${o.x.toFixed(0)}, ${o.y.toFixed(0)}, ${o.z.toFixed(1)} m up, ${near(o.x, o.y).toFixed(1)} m from its middle (${m.name} ${m.isInstancedMesh ? 'many' : 'one'}, second ${at})`); } } }); }
  }
  for (const f of ['bits', 'europe', 'nights']) { assert.match(src('race/game.js'), new RegExp(`'/${f}\\.js'`)); assert.match(src('race-routes.js'), new RegExp(`'/race/${f}\\.js'`)); } assert.match(src('race/game.js'), /s\.async = false/, 'the pieces run in the order they are listed');
  // the water's own names are not the names the night's lamplight uses: two of one name, and the water is not drawn at all after dark
  { const water = src('race/places.js').match(/function water\(k[\s\S]*?\n  }/)[0]; for (const u of [...src('race/storm.js').matchAll(/uniform \w+ ([^;]+);/g), ...src('race/look.js').matchAll(/uniform \w+ ([^;]+);/g)].flatMap(m => m[1].split(',').map(q => q.trim().replace(/\[.*/, '')))) assert.ok(!new RegExp(`uniform [^;]*\\b${u}\\b`).test(water), `the water and the lamplight both have a ${u}`); }
});

test('skating has weight: speed comes in strokes, a lean takes its time, linked carves pay, a slide bites, and a landing is only as good as it is straight', () => {
  const ride = (secs, hands, set = {}, slope = null) => { const W = M.world({ slope }), run = M.newRun(W, { seed: 1, secs: 99 }), log = []; run.go = true; Object.assign(run.me, set); const seen = []; for (let t = 0; t < secs; t += 1 / 60) { M.step(run, 1 / 60, hands(run, t) || {}); seen.push(...run.events.splice(0)); log.push({ t, v: run.me.v, dir: run.me.dir, lean: run.me.lean, slip: run.me.slip, z: run.me.z, mode: run.me.mode, x: run.me.x, y: run.me.y }); } return { run, log, seen, n: k => seen.filter(e => e.kind === k).length }; };
  // strokes: gains come in bursts with a roll between them, and once she is up to speed she rolls and pushes only now and then
  { const a = ride(12, () => ({ y: 1 })), gains = a.log.slice(1, 90).map((q, i) => q.v - a.log[i].v), idle = gains.filter(g => g <= 0).length; assert.ok(idle > 15 && idle < 60, `${idle} of 90 frames rolling`); assert.ok(a.log[Math.round(2.4 * 60)].v > 9.5, 'and still quick off the mark'); const late = a.log.slice(300); assert.ok(late.every(q => q.v > M.FAST - 1.1 && q.v <= M.FAST + 0.01)); assert.ok(a.n('push') >= 5 && a.n('push') <= 11, `${a.n('push')} pushes`); }
  // the lean: not at once, a little past, and back
  { const a = ride(1.6, (r, t) => ({ y: 0.7, x: t < 0.8 ? 1 : 0 }), { v: 9 }); assert.ok(a.log[4].lean < 0.75 && a.log[30].lean > 0.93); assert.ok(a.log[52].lean > 0.1, 'it takes a moment to come back up'); assert.ok(Math.abs(a.log.at(-1).lean) < 0.05); assert.ok(a.log.at(-1).dir < -0.7, 'and she has turned right'); const slow = ride(0.12, () => ({ x: 1 }), { v: 2 }), fast = ride(0.12, () => ({ x: 1 }), { v: 15 }); assert.ok(slow.run.me.lean > fast.run.me.lean, 'heavier the faster she goes'); }
  // carving from side to side in time keeps her speed up with no pushing at all; the stick left alone, she has to push
  { const a = ride(12, (r, t) => ({ x: Math.sin(t * 5.2) > 0 ? 1 : -1 }), { v: 5 }), b = ride(12, () => ({}), { v: 5 }); assert.ok(a.n('pump') > 8 && a.n('push') <= 1 && a.run.me.v > 3.8, `${a.n('pump')} pumps, ${a.n('push')} pushes, ${a.run.me.v.toFixed(1)} m/s`); assert.ok(b.n('push') >= 3); const waggle = ride(6, (r, t) => ({ x: Math.sin(t * 30) }), { v: 5 }); assert.equal(waggle.n('pump'), 0, 'not by shaking the stick'); }
  // the slide: across the road, stopping hard; steered, it brings her round and lets her go the new way
  { const a = ride(2.2, () => ({ y: -1 }), { v: 10 }); assert.equal(a.n('slide'), 1); assert.ok(Math.max(...a.log.map(q => Math.abs(q.slip))) > 0.9); const stop = a.log.find(q => q.v < 0.3); assert.ok(stop && stop.t > 0.8 && stop.t < 1.9 && stop.x < 9, `stopped in ${stop && stop.x.toFixed(1)} m`); assert.ok(Math.abs(a.run.me.slip) < 0.1, 'and square again');
    for (const s of [-1, 1]) { const b = ride(1.8, (r, t) => (t < 0.6 ? { y: -1, x: s * 0.8 } : { y: 1 }), { v: 10 }), turn = -b.run.me.dir * s; assert.equal(b.n('bite'), 1); assert.ok(turn > 0.8 && turn < 2, `came round ${(turn * 57.3).toFixed(0)}°`); assert.ok(b.run.me.v > 6 && b.run.bails === 0); } }
  // the pop: let go just as she is right down, it is the best there is; early or late, it is not
  { const up = held => { const a = ride(2.2, (r, t) => ({ y: 0.5, ollie: t < held }), { v: 8 }); return [Math.max(...a.log.map(q => q.z)), a.n('crisp')]; }, [early] = up(0.25), [best, crisp] = up(0.45), [late, no] = up(0.9); assert.ok(best > late + 0.2 && late > early + 0.2 && crisp === 1 && no === 0, [early, best, late].map(z => z.toFixed(2)).join(' ')); }
  // coming down: straight costs nothing; part way round, speed; side on and quick, it is a fall
  { const down = askew => { const a = ride(1.6, (r, t) => { if (r.me.mode === 'air' && r.me.vz < 0 && r.me.z < 0.25) r.me.spin = askew; return { y: 0.5, ollie: t < 0.45 }; }, { v: 9 }), i = a.log.findIndex((q, k) => k && a.log[k - 1].mode === 'air' && q.mode !== 'air'); return { v: a.log[i].v / a.log[i - 1].v, bails: a.run.bails, land: a.seen.find(e => e.kind === 'land') }; }; const straight = down(0), part = down(0.95), side = down(1.55), back = down(Math.PI); assert.ok(straight.v > 0.95 && !straight.bails && !straight.land.rough); assert.ok(part.v < 0.95 && part.v > 0.6 && part.land.rough && !part.bails, part.v.toFixed(2)); assert.equal(side.bails, 1); assert.ok(back.v > 0.95 && !back.bails, 'backwards is as good as forwards'); }
  // down a hill some of the drop becomes speed, and past a certain speed the board shakes, less so tucked in
  { const flat = ride(1.7, (r, t) => ({ y: 0.6, ollie: t < 0.45 }), { v: 8 }), hill = ride(1.7, (r, t) => ({ y: 0.6, ollie: t < 0.45 }), { v: 8 }, () => [-0.12, 0]); assert.ok(hill.run.me.v > flat.run.me.v + 0.5); const bomb = ride(9, () => ({ y: 1 }), { v: 12 }, () => [-0.2, 0]); assert.ok(bomb.run.me.v > 13.5 && bomb.run.me.shaky > 0.03 && bomb.run.me.tuck > 0.8 && bomb.run.bails === 0, `${bomb.run.me.v} ${bomb.run.me.shaky} ${bomb.run.me.tuck}`); }
  // the game shows all of it, and it sounds
  const g = src('race/game.js'); for (const k of ['push', 'pump', 'full', 'crisp', 'slide', 'bite']) assert.match(g, new RegExp(`e\\.kind === '${k}'`)); assert.match(g, /audio\.skid\(/); assert.match(src('race/skate.js'), /me\.stroke > 0 \? me\.stroke/, 'her leg moves in step with the speed');
});

// ---------- hopping off the board: pick-up soccer ----------
test('pick-up soccer: every match ends, the ball stays in the cage, even sides are even, standing still loses, and playing it well wins', () => {
  const w = {}; vm.runInNewContext(src('race/soccer.js'), { window: w }); const J = w.FBSoccer, N = 40;
  const play = (seed, how, auto) => { const m = J.newMatch(seed, { auto }); let t = 0, hold = 0; while (!m.over && t++ < 60 * 600) { J.step(m, 1 / 60, how(m, hold)); hold = m.men[0].hold; const b = m.ball; if (!(Math.abs(b.u) <= J.HL + 0.76 && Math.abs(b.v) <= J.HW && b.z >= 0.1 && b.z <= 3.11) || m.men.some(p => !(Math.abs(p.u) <= J.HL && Math.abs(p.v) <= J.HW))) assert.fail(`match ${seed}: something left the cage`); m.events.length = 0; } assert.ok(m.over, `match ${seed} never ended`); return m; };
  const all = (how, auto) => Array.from({ length: N }, (_, i) => play(i + 1, how, auto)), wins = l => l.filter(m => m.won).length;
  const even = all(() => ({}), true), idle = all(() => ({})), good = all((m, hold) => { const p = m.men[0], b = m.ball; if (m.owner !== 0) { const L = Math.hypot(b.u - p.u, b.v - p.v) || 1; return { x: (b.u - p.u) / L, y: (b.v - p.v) / L }; } const near = Math.hypot(J.HL - p.u, p.v) < 7.5; return { x: 1, y: near ? (p.v > 0 ? -0.6 : 0.6) : -p.v * 0.15, shoot: near && hold < 0.3 }; });
  assert.ok(wins(even) > N * 0.3 && wins(even) < N * 0.75, `${wins(even)} of ${N} between even sides`); assert.ok(wins(idle) < N * 0.35, `${wins(idle)} won standing still`); assert.ok(wins(good) > N * 0.8, `${wins(good)} won by playing`);
  for (const m of [...even, ...idle, ...good]) { assert.ok(Math.max(...m.score) <= 3 && m.score[0] !== m.score[1]); assert.ok(J.worth(m) <= 8000 && J.worth(m) >= 0); assert.equal(J.worth(m), m.score[0] * 1000 + (m.won ? 5000 : 0)); }
  assert.ok(even.reduce((a, m) => a + m.clock, 0) / N < 110, 'a match takes under two minutes'); assert.equal(JSON.stringify(play(3, () => ({}), true).score), JSON.stringify(even[2].score), 'the same seed is the same match');
});
test('street hoops: every game ends, a shot let go at the top goes in and a badly timed one mostly does not, sides are even, and the ball is taken back', () => {
  const w = {}; vm.runInNewContext(src('race/hoops.js'), { window: w }); const J = w.FBHoops, N = 40, kinds = new Set();
  const play = (seed, how, auto) => { const m = J.newMatch(seed, { auto }); let t = 0, before = null; while (!m.over && t++ < 60 * 600) { J.step(m, 1 / 60, how(m)); const b = m.ball; if (!(Math.abs(b.u) <= J.HL + 0.5 && Math.abs(b.v) <= J.HW + 0.5 && b.z >= 0.1 && b.z < 9) || m.men.some(p => !(Math.abs(p.u) <= J.HL && Math.abs(p.v) <= J.HW && p.z >= 0 && p.z < 1))) assert.fail(`game ${seed}: something left the court`); for (const e of m.events.splice(0)) { kinds.add(e.kind); if (e.kind === 'shot') assert.ok(m.cleared, 'a shot before the ball was taken back'); if (e.kind === 'score') { assert.ok(e.pts === 1 || e.pts === 2); before = e.team; } if (e.kind === 'check' && before != null) { assert.equal(e.team, 1 - before, 'whoever was scored on has the ball'); before = null; } if (e.kind === 'steal' || e.kind === 'clock') before = null; } } assert.ok(m.over, `game ${seed} never ended`); return m; };
  const wins = l => l.filter(m => m.won).length, all = (how, auto) => Array.from({ length: N }, (_, i) => play(i + 1, how, auto)), even = all(() => ({}), true), idle = all(() => ({}));
  assert.ok(wins(even) > N * 0.3 && wins(even) < N * 0.72, `${wins(even)} of ${N} between even sides`); assert.ok(wins(idle) < N * 0.15, `${wins(idle)} won standing still`); for (const k of ['pass', 'shot', 'swish', 'rim', 'dunk', 'block', 'steal', 'grab', 'clear', 'clock']) assert.ok(kinds.has(k), `never happened: ${k}`);
  for (const m of [...even, ...idle]) { assert.ok(m.score[0] !== m.score[1] && Math.max(...m.score) <= 6); assert.ok(J.worth(m) >= 0 && J.worth(m) <= 8000); } assert.ok(even.reduce((a, m) => a + m.clock, 0) / N < 120, 'a game takes under two minutes');
  // the shot itself: open, from the elbow, let go at each moment
  const shoot = at => { let made = 0; for (let s = 1; s <= 300; s++) { const m = J.newMatch(s); m.phase = 'play'; m.men.forEach((p, i) => { p.u = i ? -6 : 1.5; p.v = i ? i * 1.5 : 0; p.stun = i ? 9 : 0; }); let seen = false; for (let t = 0; t < 240 && !seen; t++) { J.step(m, 1 / 60, { shoot: t / 60 < at }); for (const e of m.events.splice(0)) if (e.kind === 'swish' || e.kind === 'rim') { seen = true; if (e.kind === 'swish') made++; } } } return made / 300; };
  const top = shoot(J.BEST), soon = shoot(J.BEST - 0.2), late = shoot(J.BEST + 0.2); assert.ok(top > 0.95, `${top} at the top`); assert.ok(soon < 0.5 && late < 0.5, `${soon} too soon, ${late} too late`);
});
test('the third button: the moves in soccer and hoops happen, win more matches than they lose, and are worth less against a better side', () => {
  const near = (l, p) => l.reduce((b, q) => { const d = Math.hypot(q.u - p.u, q.v - p.v); return d < b.d ? { q, d } : b; }, { d: 9e9 }), N = 60;
  // somebody who plays fairly well, and uses the moves
  const w = {}; for (const f of ['soccer', 'hoops']) vm.runInNewContext(src(`race/${f}.js`), { window: w });
  let J = w.FBSoccer; const soc = moves => m => { const me = m.men[0], b = m.ball, has = m.owner === 0, foes = m.men.filter(p => p.team), f = near(foes, me); let x, y, o = {}; if (has) { const du = J.HL - me.u, dv = -me.v * 0.7, L = Math.hypot(du, dv) || 1; x = du / L; y = dv / L; if (Math.hypot(du, me.v) < 8) o.shoot = me.hold < 0.45; else if (f.d < 1.4 && !(moves && m.wind > 0.3)) o.pass = Math.floor(m.clock * 5) % 2 === 0; if (moves) o.extra = f.d < 1.8 ? Math.floor(m.clock * 8) % 2 === 0 : m.wind > 0.5; } else { const own = m.owner >= 0 ? m.men[m.owner] : null, tu = own && own.team === 0 ? own.u + 4 : b.u, tv = own && own.team === 0 ? -own.v * 0.8 : b.v, L = Math.hypot(tu - me.u, tv - me.v) || 1; x = (tu - me.u) / L * Math.min(1, L); y = (tv - me.v) / L * Math.min(1, L); if (moves) { o.extra = !(own && own.team === 0) && L > 2 && m.wind > 0.2; o.shoot = m.owner < 0 && b.to === 0 && me.u > 3; } } return { x, y, ...o }; };
  const hoo = moves => m => { const me = m.men[0], has = m.owner === 0, d = Math.hypot(J.RIM[0] - me.u, me.v), f = near(m.men.filter(p => p.team), me), own = m.owner >= 0 ? m.men[m.owner] : null; let x = 0, y = 0, o = {}; const go = (u, v) => { const L = Math.hypot(u - me.u, v - me.v) || 1; x = (u - me.u) / L * Math.min(1, L); y = (v - me.v) / L * Math.min(1, L); }; if (has) { if (!m.cleared) go(J.RIM[0] - J.ARC - 1, me.v * 0.5); else { go(J.RIM[0], 0); if (me.act === 'shoot') o.shoot = me.t < J.BEST - 0.01; else if (d < 2.4 || (f.d > 1.7 && d < 6)) o.shoot = true; else if (moves && f.d < 1.7) o.extra = Math.floor(m.clock * 6) % 2 === 0; } } else if (own && own.team === 0) go(moves ? 3.6 : 1.4, moves ? 1.6 : 4); else { const q = own || m.men[2]; go(q.u + (J.RIM[0] - q.u) * 0.2, q.v * 0.8); o.shoot = own && /shoot|dunk|layup/.test(own.act) && own.t > 0.12; o.extra = moves && f.d > 2; } if (moves && own && own.team === 0 && !has && d < 3) o.shoot = m.pass != null; return { x, y, ...o }; };
  const season = (how, level) => { const kinds = new Set(); let won = 0; for (let i = 1; i <= N; i++) { const m = J.newMatch(i * 7, { level }); let g = 0; while (!m.over && g++ < 60 * 500) { J.step(m, 1 / 60, how(m)); assert.ok(m.wind >= 0 && m.wind <= 1); for (const e of m.events.splice(0)) kinds.add(e.kind); } assert.ok(m.over); assert.ok(J.worth(m) <= 8000 + level * 1000); if (m.won) won++; } return { won: won / N, kinds }; };
  for (const [name, how, want] of [['soccer', soc(true), ['skill', 'volley', 'tackle', 'goal']], ['hoops', hoo(true), ['cross', 'ankles', 'fire', 'cold', 'dunk']]]) { J = name === 'soccer' ? w.FBSoccer : w.FBHoops; const first = season(how, 0), last = season(how, 4); for (const k of want) assert.ok(first.kinds.has(k) || last.kinds.has(k), `${name}: never happened: ${k}`); assert.ok(first.won > 0.45, `${name}: ${first.won} of the first matches won`); assert.ok(last.won < first.won - 0.1 && last.won > 0.05, `${name}: ${first.won} at first, ${last.won} after four in a row`); }
  // an alley-oop: the ball sent to a team-mate who is under the rim
  { J = w.FBHoops; let oops = 0; const play = hoo(true); for (let i = 1; i <= 12; i++) { const m = J.newMatch(i); let g = 0; while (!m.over && g++ < 60 * 500) { const q = m.men[1], me = m.men[0], hands = play(m), open = m.owner === 0 && m.cleared && Math.hypot(J.RIM[0] - q.u, J.RIM[1] - q.v) < 2.9; J.step(m, 1 / 60, m.owner === 0 && m.cleared ? { x: 0, y: me.v > 0 ? -0.2 : 0.2, pass: open && Math.floor(m.clock * 8) % 2 === 0 } : hands); for (const e of m.events.splice(0)) if (e.kind === 'oop') oops++; } } assert.ok(oops > 0, 'no alley-oop in twelve games'); }
  // the button is there, one match a run is paid for, and a match won in a row makes the next side better
  const g = src('race/game.js'), pads = src('race/pads.js'); assert.match(pads, /data-e/); assert.match(g, /pads\.wind\(/); assert.match(g, /spot\.paid/); for (const f of ['pitch', 'court']) assert.match(src(`race/${f}.js`), /level/);
});
test('falling: what was hit decides which fall it is, every one of them ends on her feet, and none of them goes through anything', () => {
  const F = win.FBFalls, near = (a, b, e = 0.02) => Math.abs(a - b) < e, turns = a => Math.abs(a / (Math.PI * 2) - Math.round(a / (Math.PI * 2)));
  for (const [k, K] of Object.entries(F.KINDS)) { const f = K.f; assert.ok(K.name && K.up < K.secs, k); assert.equal(f[f.length - 1][1], 'stand', `${k} does not end standing`); assert.ok(near(f[f.length - 1][0], K.secs)); for (let i = 1; i < f.length; i++) assert.ok(f[i][0] > f[i - 1][0], `${k}: out of order`);
    const end = JSON.parse(JSON.stringify(F.at(k, K.secs))); assert.ok(near(end.hip[2], 0.94) && turns(end.pitch) < 0.01 && turns(end.spin) < 0.01 && near(end.roll, 0), `${k}: ${end.pitch} ${end.roll} ${end.spin}`); let last = null; for (let t = 0; t <= K.secs; t += 1 / 60) { const q = F.at(k, t); for (const j of ['hip', 'neck']) { assert.ok(q[j].every(Number.isFinite)); if (last) assert.ok(Math.hypot(...q[j].map((v, i) => v - last[j][i])) < 0.2, `${k} jumps at ${t.toFixed(2)} s`); } last = JSON.parse(JSON.stringify(q)); } }
  // each is reached by riding, not only on paper
  const seen = {}, fell = (run, hands, secs = 6) => { const l = of(skate(run, secs, hands), 'bail'); for (const e of l) seen[e.fall] = run; return l[0]; };
  const car = W => W.box(26, 0, Math.PI / 2, 4.5, 1.84, 1.3, { kind: 'car' });
  { const run = lot(car), e = fell(run, () => ({}), 4); assert.equal(e && e.fall, 'over'); assert.ok(run.me.x > 27.1 && !M.solid(run.world, run.me.x, run.me.y, 0, 0.1), `over a car, down at ${run.me.x.toFixed(1)}`); }
  { const run = lot(W => { car(W); W.wall([[27.6, -9], [27.6, 9], [60, 9], [60, -9]]); }), e = fell(run, () => ({}), 3.2); assert.equal(e.fall, 'wall', 'no ground beyond the car: not thrown into the wall behind it'); assert.ok(run.me.x < 26); }
  assert.equal(fell(lot(W => W.wall([[34, -30], [34, 30], [60, 30], [60, -30]])), () => ({ y: 1 })).fall, 'wall');
  assert.equal(fell(lot(W => W.post(26, 0, 0.14, 4, 'lamp')), () => ({})).fall, 'pole');
  for (let seed = 1; seed < 40; seed++) { fell(lot(W => W.edge([14, 0, 0.5], [214, 0, 0.5], 'rail', 'rail'), seed), (r, t) => (t < 0.5 ? { grind: true } : {}), 14); fell(lot(undefined, seed), (r, t) => (t >= 1 ? { manual: true } : {}), 9); fell(lot(undefined, seed), (r, t) => (t > 0.9 && t < 0.95 || t > 1.25 && t < 1.3 || t > 1.5 && t < 1.55 ? { flip: true } : {}), 4); }
  for (const why of ['landing', 'water', 'manual', 'grind']) for (const v of [3, 8, 13]) for (let r = 0; r < 1; r += 0.1) assert.ok(F.KINDS[F.pick({ why, v, r })], `${why} at ${v}`); assert.ok(['rail', 'slip', 'roll'].every(k => seen[k]), Object.keys(seen).join()); assert.equal(F.pick({ why: 'water' }), 'splash'); assert.equal(F.pick({ why: 'landing', v: 13, r: 0.2 }), 'tumble'); assert.equal(F.pick({ why: 'manual', v: 3 }), 'run');
  // up again: by herself in time, and sooner if a button is pressed
  { const time = press => { const run = lot(car); let t0 = null, t1 = null; skate(run, 8, (r, t) => { if (r.me.mode === 'bail') t0 ??= t; else if (t0 != null) t1 ??= t; return press && r.me.mode === 'bail' && Math.floor(t * 10) % 2 ? { ollie: true } : {}; }); return t1 - t0; }; assert.ok(near(time(false), F.KINDS.over.secs, 0.1), `${time(false)}`); assert.ok(time(true) < time(false) - 0.5, `${time(true)} with a button`); }
  const g = src('race/game.js'); assert.match(g, /New crash/); assert.match(g, /prog\.falls/); assert.match(src('race/skate.js'), /FBFalls/);
});
test('the store: what hangs is what the shop sells, nothing for clients, and the bag opens the shop\'s own checkout', () => {
  const w = {}; vm.runInNewContext(src('race/store.js'), { window: w }); const F = w.FBStore, im = [{ src: 'https://cdn.example/a.jpg?v=1', width: 1200, height: 1500 }];
  const list = F.tidy([
    { id: 1, handle: 'hat', title: 'Hat', product_type: 'Headwear', tags: [], images: im, variants: [{ id: 11, title: 'Default Title', price: '42.00', available: true }] },
    { id: 2, handle: 'tee', title: 'Tee', product_type: 'Tops', tags: ['drop'], images: im, variants: [{ id: 21, title: 'S', price: '60.00', available: false }, { id: 22, title: 'M', price: '60.00', available: true }] },
    { id: 3, handle: 'gone', title: 'Gone', product_type: 'Tops', images: im, variants: [{ id: 31, title: 'L', price: '55.50', available: false }] },
    { id: 4, handle: 'studio-membership', title: 'Studio membership', product_type: 'Service', images: im, variants: [{ id: 41, title: 'Default Title', price: '499.00', available: true }] },
    { id: 5, handle: 'cap-natural', title: 'Cap', product_type: 'Headwear', tags: ['Client spec'], images: im, variants: [{ id: 51, title: 'Default Title', price: '30.00', available: true }] },
    { id: 6, handle: 'no-picture', title: 'No picture', images: [], variants: [{ id: 61, title: 'Default Title', price: '10.00', available: true }] }, null, { handle: 'no-title' }]);
  assert.deepEqual(Array.from(list, p => p.handle), ['hat', 'tee', 'gone'], 'a membership, a client\'s cap and a thing with no picture are not hung; sold out hangs last');
  assert.deepEqual(JSON.parse(JSON.stringify(list[0].sizes)), [{ id: 11, name: 'One size', price: 42, left: true }]); assert.equal(list[1].sizes[0].left, false); assert.equal(list[1].left, true); assert.equal(list[2].left, false); assert.equal(list[0].wide, 0.8); assert.deepEqual(JSON.parse(JSON.stringify(F.tidy(null))), []);
  assert.equal(F.price(42), '$42'); assert.equal(F.price(55.5), '$55.50'); assert.equal(F.sized('https://cdn.example/a.jpg?v=1', 640), 'https://cdn.example/a.jpg?v=1&width=640'); assert.equal(F.sized('https://cdn.example/a.jpg', 640), 'https://cdn.example/a.jpg?width=640');
  // the link is the shop's own cart link: each size once, how many of it, never more than nine, and a code only if it looks like one
  assert.equal(F.checkout('https://shop.example/', [{ id: 11, n: 1 }, { id: 22, n: 2 }, { id: 11, n: 1 }]), 'https://shop.example/cart/11:2,22:2?attributes[From]=City+Circuit');
  assert.equal(F.checkout('https://shop.example', [{ id: 11, n: 40 }], 'FBRACE-AB12'), 'https://shop.example/cart/11:9?discount=FBRACE-AB12&attributes[From]=City+Circuit'); assert.ok(!F.checkout('https://shop.example', [{ id: 11, n: 1 }], 'x&y=1').includes('discount')); assert.equal(F.checkout('https://shop.example', []), ''); assert.equal(F.checkout('https://shop.example', [{ id: 'abc' }]), '');
  // the game: it is a place beside the run like the others, its list is asked of the shop the page is on, and paying is the shop's
  const game = src('race/game.js'), own = src('race/store.js'); assert.match(game, /store: window\.FBStore/); assert.match(game, /if \(spot\.kind === window\.FBStore\) return shopIn\(\);/); assert.match(game, /window\.FBStore\.catalog\(shop \|\| 'https:\/\/thefuturebasics\.com', opts\.collection \|\| 'games'\)/); assert.match(game, /window\.open\(url, '_blank', 'noopener'\)/); assert.match(game, /play\.sip\(\(\) => \{ run\.rush = 60;/); assert.match(game, /if \(!list\.length\) restock\(\);/, 'a list that has not come is asked for again at the door');
  assert.match(own, /const listed = url => fetch\(url, \{ credentials: 'omit' \}\)/, 'the public lists, with nothing of the player\'s sent'); assert.match(own, /await listed\(`\$\{shop\}\/collections\/\$\{collection\}\/products\.json\?limit=250`\)/); assert.match(own, /list = some\.length \? some : await listed\(`\$\{shop\}\/products\.json\?limit=250`\)/, 'an empty collection is not an empty shop');
  for (const f of ['race-routes.js', 'platform-map.js']) assert.ok(src(f).includes('race/store.js'), f); assert.ok(game.includes("'/store.js'"));
  for (const c of [phl, runs[0]]) { const s = c.skate.spots.find(q => q.kind === 'store'); assert.ok(s && /^Future Basics, /.test(s.name) && s.who && s.line); }
});

test('the store: a thing can be tried on in the glass in its own colour, each has a line about it, and the case in the middle holds what is only sold in the game', () => {
  const w = {}; vm.runInNewContext(src('race/store.js'), { window: w }); const F = w.FBStore, im = [{ src: 'https://cdn.example/a.jpg', width: 1200, height: 1500 }], v = [{ id: 1, title: 'Default Title', price: '10.00', available: true }];
  // what goes on her, and where: a hat on her head, a top on her back, trousers on her legs; shoes and boards are looked at, not tried on
  const kinds = { 'Linear Progress Hat': 'cap', 'Beanie': 'cap', 'Collegiate T Shirt': 'tee', 'Non Linear Progress Crew Neck': 'tee', 'Saturday Button Up': 'tee', 'Flyer Jacket': 'tee', 'Flyer Pant': 'shorts', 'Cytoshift XTrainer': null, 'Skateboard': null, 'De Milo Fingerboard': null };
  for (const [title, kind] of Object.entries(kinds)) assert.equal(F.worn({ title, type: '' }), kind, title); assert.equal(F.worn({ title: 'Thing', type: 'Headwear hat' }), 'cap');
  // the colour is the thing's, not the background's: what is in the middle of the picture and unlike its corners
  const pic = (bg, fg) => { const W = 16, d = new Uint8ClampedArray(W * W * 4); for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) { const c = fg && x >= 5 && x < 11 && y >= 5 && y < 11 ? fg : bg, i = (y * W + x) * 4; d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = 255; } return d; };
  assert.equal(F.tone(pic([0, 0, 0], [240, 238, 230]), 16, 16), 0xf0eee6, 'a white tee on black is white'); assert.equal(F.tone(pic([255, 255, 255], [138, 15, 31]), 16, 16), 0x8a0f1f, 'a red thing on white is red'); assert.equal(F.tone(pic([12, 12, 14], null), 16, 16), 0x0c0c0e, 'a black thing on black is black');
  // a line about each thing is the first sentence of what the shop says of it, without its markup, and never a paragraph
  const one = (html) => F.tidy([{ id: 9, handle: 'x', title: 'X', images: im, variants: v, body_html: html }])[0].note;
  assert.equal(one('<p>Heavyweight cotton, cut boxy.&nbsp;Made in Los Angeles.</p><ul><li>240 gsm</li></ul>'), 'Heavyweight cotton, cut boxy.'); assert.equal(one(''), ''); assert.equal(one(undefined), ''); assert.equal(one('<style>p{color:red}</style><p>Tom &amp; Jerry&rsquo;s cap</p>'), 'Tom & Jerry’s cap');
  const long = one('<p>' + 'A very long line about a thing that never comes to a stop and goes on and on '.repeat(4) + '</p>'); assert.ok(long.length <= 84 && long.endsWith('…') && !/\s…$/.test(long), long);
  assert.equal(F.tidy([{ id: 9, handle: 'x', title: 'Crew Neck', images: im, variants: v, body_html: '<p>The Crew Neck is a black crewneck sweatshirt from Future Basics, made from 240 gsm cotton fleece with a canvas patch and a screen print.</p>' }])[0].note, 'A black crewneck sweatshirt from Future Basics.', 'not its name again, and cut at a comma');
  // the room: the case is there from the start and says something is coming until it is given something; the glass and the case are places she can be
  const own = src('race/store.js'), game = src('race/game.js');
  assert.match(own, /const SOON = \{ title: 'Soon', note: 'Something is coming that is only sold here\.' \}/); assert.match(own, /function feature\(d\) \{ shown = d && d\.title \? d : null; const now = shown \|\| SOON/); assert.match(own, /feature\(o\.drop \|\| null\);/); assert.match(own, /return \{ people, stock, feature, idle, match,/); assert.match(own, /get drop\(\) \{ return shown; \}/);
  assert.match(own, /glass\(\) \{ if \(doing !== 'sip'\) doing = 'mirror'; \}, drop\(\) \{ if \(doing !== 'sip'\) doing = 'case'; \}/); assert.match(own, /else if \(doing === 'case'\) \{/); assert.match(own, /else if \(doing === 'mirror'\) \{/);
  assert.match(own, /wear\(w\) \{ const F = window\.FBPlayer; if \(!me \|\| !kitOf \|\| !F \|\| \(!w && !on\)\) return;/, 'her own clothes are not made again for nothing'); assert.match(own, /end\(\) \{ M\.wear\(null\);/, 'she leaves in what she came in');
  assert.match(own, /t < ARRIVE \? 0 :/, 'coming in, the whole room is seen from the door for a moment');
  // the game: Try it on puts the thing on her in its colour, and only a thing that can be worn offers it; the case is one tap away and says what it is
  assert.match(game, /const put = p => \{ const kind = F\.worn\(p\); if \(!kind\) return false; where = 'glass'; play\.glass\(\); F\.shade\(p\)\.then\(c => \{ if \(play && !play\.left && where === 'glass' && list\[at\] === p\) play\.wear\(\{ \[kind\]: c \}\); \}\);/);
  assert.match(game, /else if \(p && F\.worn\(p\)\) btn\(row, where === 'glass' \? 'Back to the wall' : 'Try it on'/); assert.match(game, /if \(where !== 'case'\) btn\(also, 'The case', \(\) => \{ buzz\(8\); atCase\(\); askDrop\(\); \}\);/); assert.match(game, /at\$\('\.fbr-ware b'\)\.textContent = p \? p\.title : only \? 'Soon' : '';/);
  assert.match(game, /else \{ where = 'wall'; play\.wear\(null\); play\.show\(at\); \}/, 'back at the wall she is in her own clothes'); assert.match(src('race/game.css'), /\.fbr-also\{display:flex/);
  // the drops: the hub is asked as the run opens and again at the case; they hang in front of the collection, and the newest is in the case
  assert.match(game, /const askDrop = \(\) => call\('\/drop', \{\}\)\.then\(r => \{ if \(!r \|\| r\.error \|\| \(race && race\.run && race\.run !== run\)\) return;/, 'an answer that comes before the run is under way is kept'); assert.match(game, /st\.view\.stock\(\[\.\.\.shelf\.drops\.filter\(d => d\.image\)\.map\(asDrop\), \.\.\.shelf\.list\]\); const top = shelf\.drops\[0\] \|\| null;/); assert.match(game, /st\.view\.feature\(top\)/);
  assert.match(game, /const cur = \(\) => \(where === 'case' \? \(spot\.view\.drop \? asDrop\(spot\.view\.drop\) : null\) : list\[at\] \|\| null\)/, 'the case and the wall sell through the same steps');
  assert.match(game, /p\.drop\.kind === 'early' \? 'Early in the game' : 'Only in the game'/);
  // a drop is one each, through a checkout of her own that the hub makes, and only for a player who is signed in; it never goes in the bag
  assert.match(game, /if \(p && p\.drop\) \{ if \(size && !\(mine && mine\.bought\)\) \{ if \(signedIn\) btn\(row, mine && mine\.url && mine\.size === size\.name \? 'Back to my checkout' : `Get it · \$\{F\.price\(size\.price\)\}`, getIt, 'fbr-go'\); else btn\(row, 'Sign in to get it', \(\) => \{ window\.location\.assign\(signIn\(\)\); \}, 'fbr-go'\); \} \}\n\s+else if \(p && size\) btn\(row, 'Add to bag',/);
  assert.match(game, /const w = window\.open\('', '_blank'\), d = p\.drop; clear\(\); say\('Making your checkout…'\); const out = await call\('\/drop\/checkout', \{ product: d\.id, variant: size\.id \}\);/, 'the tab is opened on the tap, before the hub answers, so a phone does not block it');
  assert.match(game, /if \(n && !\(p && p\.drop\)\) btn\(row, `Check out/, 'the bag is not in the way of a drop');
  assert.match(own, /'ONLY IN THE GAME' \+ \(d\.left == null \? '' : d\.left \? ` · \$\{d\.left\} LEFT` : ' · SOLD OUT'\)/); assert.match(own, /p\.drop\.kind === 'early' \? 'EARLY IN THE GAME' : 'ONLY IN THE GAME'/, 'a drop says so on its card on the wall');
  // paying in the game: Shopify's wallet buttons for the size that is picked, only where the page gives the shop's domain and public token
  { const w = {}; vm.runInNewContext(src('race/pay.js'), { window: w }); const P = w.FBPay, body = JSON.parse(JSON.stringify(P.cartBody({ variant: '51677075112133', country: 'US', code: 'RACE10-ABCDEF' }))).variables.input;
    assert.deepEqual(body, { lines: [{ merchandiseId: 'gid://shopify/ProductVariant/51677075112133', quantity: 1 }], buyerIdentity: { countryCode: 'US' }, attributes: [{ key: 'From', value: 'City Circuit' }], discountCodes: ['RACE10-ABCDEF'] }, 'one of that size, in the buyer\'s country, marked as from the game, with the code she won');
    const plain = JSON.parse(JSON.stringify(P.cartBody({ variant: 'gid://shopify/ProductVariant/7', country: 'nowhere', code: 'x&y=1' }))).variables.input; assert.deepEqual(plain, { lines: [{ merchandiseId: 'gid://shopify/ProductVariant/7', quantity: 1 }], attributes: [{ key: 'From', value: 'City Circuit' }] });
    assert.equal(P.usable({ domain: 'future-basics.myshopify.com', token: 'abcdef0123456789abcdef0123456789' }), true); for (const o of [null, {}, { domain: 'future-basics.myshopify.com' }, { domain: 'thefuturebasics.com', token: 'abcdef0123456789' }, { domain: 'evil.example/x.myshopify.com', token: 'abcdef0123456789' }, { domain: 'a.myshopify.com', token: 'short' }]) assert.equal(P.usable(o), false, JSON.stringify(o));
    assert.equal(P.create({ domain: 'future-basics.myshopify.com', token: 'abcdef0123456789abcdef0123456789' }), null, 'nothing without a browser'); assert.equal(P.KIT, 'https://cdn.shopify.com/checkout-kit/v4/checkout-kit.js'); }
  assert.match(game, /pay = window\.FBPay\.either\(window\.FBPay\.forms\(opts\.payForms\), window\.FBPay\.create\(\{ domain: opts\.storeDomain, token: opts\.storefrontToken, country: opts\.country, language: opts\.language \}\)\)/);
  // the theme's own buy-now forms come first: the one for the thing that is picked is lent to the panel with its size set, and put back
  { const el = (tag, at = {}) => { const e = { tag, at, kids: [], parentNode: null, dataset: {}, value: at.value || '', events: [], classList: { set: new Set(), add(c) { this.set.add(c); }, remove(c) { this.set.delete(c); }, toggle(c, on) { on ? this.set.add(c) : this.set.delete(c); } },
        append(k) { if (k.parentNode) k.parentNode.kids = k.parentNode.kids.filter(x => x !== k); k.parentNode = e; e.kids.push(k); }, remove() { if (e.parentNode) e.parentNode.kids = e.parentNode.kids.filter(x => x !== e); e.parentNode = null; }, dispatchEvent(v) { e.events.push(v.type); },
        querySelector(q) { return e.querySelectorAll(q)[0] || null; }, querySelectorAll(q) { const want = q === 'form[data-fb-pay]' ? k => k.tag === 'form' : q === 'input[name="id"]' ? k => k.tag === 'input' : k => k.tag === q; return e.kids.filter(want); } }; return e; };
    const home = el('div'), panel = el('div'), form = (id, apple) => { const f = el('form'); f.dataset.fbPay = id; f.append(el('input', { value: '1' })); if (apple) f.append(el('shopify-apple-pay-button')); home.append(f); return f; }, hat = form('8825001836741', true), tee = form('7512404951237', false);
    const w = {}; vm.runInNewContext(src('race/pay.js'), { window: w, document: { querySelector: q => (q === '#fb-race-pay-x' ? home : null) }, Event: class { constructor(t) { this.type = t; } } }); const P = w.FBPay;
    assert.equal(P.forms(''), null); assert.equal(P.forms('#nothing'), null); const F = P.forms('#fb-race-pay-x'); assert.ok(F);
    assert.equal(F.show(panel, { product: 8825001836741, variant: 47000000000001 }), true); assert.equal(hat.parentNode, panel); assert.equal(hat.kids[0].value, '47000000000001'); assert.deepEqual(hat.events.concat(hat.kids[0].events), ['change']); assert.ok(panel.classList.set.has('on'));
    assert.equal(P.APPLE, 'shopify-apple-pay-button');
    assert.equal(F.show(panel, { product: 7512404951237, variant: 'gid://shopify/ProductVariant/42' }), true); assert.equal(hat.parentNode, home, 'the last one went back'); assert.equal(tee.parentNode, panel); assert.equal(tee.kids[0].value, '42');
    assert.ok(!panel.classList.set.has('on'), 'no Apple Pay button in it (not drawn yet, or a device without Apple Pay): the row stays down'); tee.append(el('shopify-apple-pay-button')); F.mark(); assert.ok(panel.classList.set.has('on'), 'and comes up when Shopify draws one');
    assert.equal(F.show(panel, { product: 'gid://shopify/Product/9', variant: 1 }), false, 'a drop has no form'); assert.equal(tee.parentNode, home); assert.ok(!panel.classList.set.has('on'));
    F.show(panel, { product: 8825001836741, variant: 5 }); F.hide(panel); assert.equal(hat.parentNode, home); assert.ok(!panel.classList.set.has('on'));
    // either: the theme's when it has the thing, the kit's when it has not; one alone is itself
    const log = [], kit = { state: 'loading', show(into, what) { log.push('kit ' + what.product); return true; }, hide() { log.push('kit off'); } }, E = P.either(F, kit);
    assert.equal(P.either(null, kit), kit); assert.equal(P.either(F, null), F); assert.equal(P.either(null, null), null);
    assert.equal(E.show(panel, { product: 8825001836741, variant: 5 }), true); assert.deepEqual(log, ['kit off']); assert.equal(hat.parentNode, panel); assert.ok(panel.classList.set.has('on'));
    assert.equal(E.show(panel, { product: 'gid://shopify/Product/9', variant: 1 }), true); assert.equal(log.at(-1), 'kit gid://shopify/Product/9'); assert.equal(hat.parentNode, home); E.hide(panel); assert.equal(log.at(-1), 'kit off'); }
  assert.match(game, /pay\.show\(payEl, \{ product: p\.id, variant: size\.id, page: /); assert.match(game, /const carry = code => \{ if \(!code \|\| code === coded \|\| !shop \|\| location\.origin !== shop\) return;/);
  assert.match(src('race/game.css'), /\.fbr-pay \.shopify-payment-button__more-options,\.fbr-pay more-payment-options-link,\.fbr-pay shop-pay-wallet-button,\.fbr-pay shopify-buy-it-now-button,[^{]*\{display:none!important\}/, 'only Apple Pay is ever seen in the row: the others leave the page');
  // Shopify's buttons are not <button>s: the screen lets touches through to buttons only, so the pay row is let through by name, and a touch on it is left alone
  assert.match(src('race/game.css'), /\.fbr-hud \.fbr-pay,\.fbr-hud \.fbr-pay \*\{pointer-events:auto\}/); assert.match(game, /\[data-phone\],\[data-phones\],\.fbr-pay'\)\) return; e\.preventDefault\(\);/);
  { const liq = readFileSync(new URL('../docs/race/theme/fb-race.liquid', import.meta.url), 'utf8'); assert.match(liq, /\{%- form 'product', product, data-fb-pay: product\.id -%\}\s+<input type="hidden" name="id" value="\{\{ product\.selected_or_first_available_variant\.id \}\}">\s+\{\{ form \| payment_button \}\}/);
    // the shop's cart buttons are left in a <template> (nothing runs there) for the game to read the shop's Apple Pay settings from
    assert.match(liq, /<template data-fb-wallets>\{\{ content_for_additional_checkout_buttons \}\}<\/template>/); assert.match(liq, /id="fb-race-pay-\{\{ section\.id \}\}" data-product="\{\{ sold\.products\.first\.url \}\}" style="position:absolute;left:-9999px/); assert.match(liq, /payForms: \{\{ '#fb-race-pay-' \| append: section\.id \| json \}\}/); }
  assert.match(game, /if \(p && size && size\.left && !play\.busy && \(!p\.drop \|\| \(signedIn && !\(mine && mine\.bought\)\)\)\) pay\.show\(payEl, \{ product: p\.id, variant: size\.id, page: p\.handle && !p\.drop \? '\/products\/' \+ p\.handle : '', code: p\.drop \? '' : code\(\), say \}\); else pay\.hide\(payEl\);/, 'a drop is offered to a wallet only for a player who is signed in and has not had theirs');
  assert.ok(game.includes("'/pay.js'") && src('race-routes.js').includes("'/race/pay.js'") && src('platform-map.js').includes("'src/race/pay.js'")); assert.match(src('race/game.css'), /\.fbr-pay\{display:none/); assert.match(src('race/game.css'), /\.fbr-pay\.on\{display:block\}/);
  { const liq = readFileSync(new URL('../docs/race/theme/fb-race.liquid', import.meta.url), 'utf8'); assert.match(liq, /storeDomain: \{\{ shop\.permanent_domain \| json \}\}, storefrontToken: \{\{ section\.settings\.storefront_token \| json \}\}/); assert.match(liq, /collection: \{\{ section\.settings\.collection \| default: 'games' \| json \}\}/); }
  for (const f of ['race-routes.js']) { assert.match(src(f), /app\.post\('\/v1\/public\/race\/drop',/); assert.match(src(f), /app\.post\('\/v1\/public\/race\/drop\/checkout',/); } assert.match(src('db.js'), /create table if not exists race_drop_claims \([^;]*primary key \(player_id, product_id\)/); assert.ok(src('platform-map.js').includes("'race_drop_claims'"));
});
test('the adverts: a campaign for each thing the shop sells today, somebody in the picture where there is one, and made-up things that are never clothes or shoes', async () => {
  const w = {}; vm.runInNewContext(src('race/store.js'), { window: w }); vm.runInNewContext(src('race/ads.js'), { window: w }); const A = w.FBAds, F = w.FBStore, im = (...n) => n.map(x => ({ src: `https://cdn.example/${x}?v=1`, width: 1200, height: 1500 })), v = (id, left = true) => [{ id, title: 'Default Title', price: '42.00', available: left }];
  const list = F.tidy([
    { id: 1, handle: 'linear-progress-hat', title: 'Linear Progress Hat', product_type: 'Hats', images: im('hat-front.jpg', 'hat-back.jpg', 'hat-WORN.jpg'), variants: v(11) },
    { id: 2, handle: 'non-linear-progress-crew-neck', title: 'Crew Neck', product_type: 'Sweatshirts', images: im('crew-front.jpg', 'crew-chest.jpg', 'crew-patch.jpg'), variants: v(21) },
    { id: 3, handle: 'new-thing', title: 'Brand   new   jacket', product_type: 'Jackets', images: im('moving.gif', 'a.jpg', 'a-on-model.jpg'), variants: v(31) },
    { id: 4, handle: 'plain-tee', title: 'Plain Tee', product_type: 'T-Shirts', images: im('t.jpg'), variants: v(41) },
    { id: 5, handle: 'gone', title: 'Gone', product_type: 'Tops', images: im('g.jpg'), variants: v(51, false) },
    { id: 6, handle: 'studio-membership', title: 'Studio membership', product_type: 'Service', images: im('m.jpg'), variants: v(61) },
    { id: 7, handle: 'cap-natural', title: 'Cap', product_type: 'Hats', tags: ['Client spec'], images: im('c.jpg'), variants: v(71) },
    { id: 8, handle: 'only-gif', title: 'Only a gif', product_type: 'Hats', images: im('x.gif'), variants: v(81) }]);
  const live = JSON.parse(JSON.stringify(A.from(list))), by = Object.fromEntries(live.map(a => [a.id, a])), LOOKS = Array.from(A.LOOKS);
  assert.deepEqual(live.map(a => a.id), ['linear-progress-hat', 'non-linear-progress-crew-neck', 'new-thing', 'plain-tee'], 'nothing sold out, no membership, nothing of a client\'s, nothing with no still picture');
  // a campaign says which of the product's own photographs: the one with it on somebody
  { const a = by['linear-progress-hat']; assert.equal(a.look, 'bleed'); assert.ok(a.pics[0].includes('hat-WORN.jpg')); assert.ok(a.thumb.includes('hat-front.jpg')); assert.equal(a.line, '$42'); assert.equal(a.head, 'STRIKE\nTHE NON.'); assert.equal(a.name, 'LINEAR PROGRESS HAT'); assert.equal(a.made, false); }
  { const a = by['non-linear-progress-crew-neck']; assert.equal(a.look, 'stack'); assert.equal(a.pics.length, 3); assert.ok(a.pics[1].includes('chest') && a.pics[2].includes('patch')); }
  // a product nobody has written a campaign for still gets one: the photograph of it worn if the shop has one, a line by its kind, and never a moving picture
  { const a = by['new-thing']; assert.equal(a.look, 'bleed'); assert.ok(a.pics[0].includes('a-on-model.jpg')); assert.ok(a.thumb.includes('/a.jpg')); assert.equal(a.head, 'ZIP\nAND GO.'); assert.equal(a.name, 'BRAND NEW JACKET'); }
  { const a = by['plain-tee']; assert.ok(LOOKS.includes(a.look) && a.look !== 'cut' && a.look !== 'stack'); assert.equal(a.head, 'WEAR IT\nOUT.'); assert.match(a.ground, /^#[0-9a-f]{6}$/); }
  { const a = A.from(F.tidy([{ id: 2, handle: 'non-linear-progress-crew-neck', title: 'Crew Neck', images: im('one.jpg'), variants: v(21) }]))[0]; assert.equal(a.look, 'block', 'three photographs are not shown where there is one'); assert.equal(a.pics.length, 1); }
  assert.equal(A.from(null).length, 0); assert.equal(A.from([{ handle: 'x', title: 'X', left: true, price: 1 }]).length, 0);
  for (const [h, c] of Object.entries(A.CAMPAIGNS)) { assert.ok(LOOKS.includes(c.look) && c.look !== 'cut', h); assert.ok(c.head === c.head.toUpperCase() && c.head.split('\n').length <= 2 && c.head.length <= 24, h); for (const k of ['ground', 'ink', 'accent']) assert.match(c[k], /^#[0-9a-f]{6}$/, h + ' ' + k); assert.notEqual(c.ground, c.ink, h); }
  assert.ok(new Set(Object.values(A.CAMPAIGNS).map(c => c.look)).size >= 5, 'the shop\'s posters are not all one layout');
  // made up for the game: never clothes or shoes, somebody with each, and the pictures are there, cut out
  const made = Array.from(A.MADE); assert.equal(made.length, 4);
  for (const m of made) { assert.ok(m.made && m.look === 'cut' && m.head && m.line && m.name, m.id); assert.ok(!/\b(tee|shirt|hood\w*|jacket|pants?|shorts?|socks?|shoes?|sneakers?|trainers?|boots?|hat|cap|beanie|gloves?|coat|sweat\w*|denim|jeans)\b/i.test(`${m.id} ${m.name} ${m.head} ${m.line}`), m.id);
    for (const f of [`ad-${m.shot}.webp`, `ad-${m.shot}-on.webp`]) { const u = new URL(`../src/race/real/${f}`, import.meta.url); assert.ok(existsSync(u), f); assert.ok(statSync(u).size < 130000, f); const meta = await sharp(readFileSync(u)).metadata(); assert.ok(meta.hasAlpha && Math.max(meta.width, meta.height) <= 760, f); } }
  // the two kinds turn about, the shop's first; a city shows eight, one after another, from its own place in the list
  const all = A.mix(live); assert.equal(all.length, live.length + 4); assert.equal(all[0].id, 'linear-progress-hat'); assert.ok(all[1].made && !all[2].made); assert.ok(Array.from(A.mix([])).every(a => a.made)); assert.equal(A.MOST, 8);
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map(i => A.turn(i, 12, 5)), [5, 6, 7, 8, 9, 10, 11, 0, 5, 6]); assert.deepEqual([0, 1, 2, 3].map(i => A.turn(i, 3, 1)), [1, 2, 0, 1]); assert.equal(A.turn(3, 0), 0);
  // a photograph fills its space round the point that matters in it; somebody cut out stands inside theirs
  assert.deepEqual(Array.from(A.fit(1000, 2000, 100, 100)), [0, 500, 1000, 1000]); assert.deepEqual(Array.from(A.fit(1000, 2000, 100, 100, 0.5, 0)), [0, 0, 1000, 1000]); assert.deepEqual(Array.from(A.fit(2000, 1000, 100, 100, 1, 0.5)), [1000, 0, 1000, 1000]);
  { const [x, y, fw, fh] = A.float(300, 760, 200, 100); assert.ok(x >= 0 && y >= 0 && x + fw <= 200 && y + fh <= 100 && Math.abs(fw / fh - 300 / 760) < 1e-9); }
  // where they are shown, and that a poster's picture is kept until its photographs are on it
  const game = src('race/game.js'), own = src('race/ads.js'); assert.ok(game.indexOf("'/ads.js'") > game.indexOf("'/store.js'") && game.indexOf("'/store.js'") > 0); assert.match(game, /window\.FBAds\.use\(shop, assets \+ '\/real\/'\)/);
  assert.match(src('race/street.js'), /A\.texture\(T, 'tall', k \+ first, o\.from \|\| 0\)/); assert.match(src('race/street.js'), /posted\(T, scene, poster, at, o, null, 3\)/); assert.match(src('race/city.js'), /window\.FBStreet\.panels\(T, scene, panels,/); assert.match(src('race/look.js'), /window\.FBAds\.strips\(boards\.image, \[cell\(2\), cell\(4\)\]/); assert.match(src('race/store.js'), /window\.FBAds\.texture\(T, 'wide'/);
  assert.match(own, /t\.userData\.kept = true; made\.set\(k, t\);/); assert.match(own, /if \(last\) free\(ad\);/); assert.match(own, /window\.FBStore \? window\.FBStore\.catalog\(s\)/, 'the same public list as the store');
  for (const f of ['race-routes.js', 'platform-map.js']) assert.ok(src(f).includes('race/ads.js'), f); assert.ok(src('platform-map.js').includes('scripts/race/ads/shots.mjs'));
});
test('the games: the city\'s own people play as themselves, and whoever is in goal dives for a shot without the match being any different for it', () => {
  const w = {}; vm.runInNewContext(src('race/soccer.js'), { window: w }); vm.runInNewContext(src('race/pitch.js'), { window: w }); const J = w.FBSoccer, P = w.FBPitch, plain = q => JSON.parse(JSON.stringify(q));
  // whole matches, both sides playing themselves: shots come, and the one in the goal they are going to goes for them
  let dives = 0, wide = 0; for (let seed = 1; seed <= 6; seed++) { const m = J.newMatch(seed, { auto: true, to: 99, secs: 90 }); let was = new Set();
    for (let t = 0; t < 90 && !m.over; t += 1 / 60) { J.step(m, 1 / 60, {}); m.events.length = 0; for (const p of m.men) { if (p.look !== 'dive') { was.delete(p.i); continue; } assert.equal(p.role, 2, 'only whoever is in goal'); assert.ok(p.lt >= 0 && p.lt <= P.long(p.high) + 1 / 30 && Math.abs(p.dive) <= 2.2 + 1e-9 && p.high >= 0.11 && p.high <= 1.9 && Number.isFinite(p.diveTo)); if (!was.has(p.i)) { was.add(p.i); dives++; if (Math.abs(p.dive) >= 0.45) wide++; } } } }
  assert.ok(dives >= 12 && wide >= 5, `${dives} goes at a shot in six matches, ${wide} of them to one side`);
  // it is only how they look: nothing in it spends the match's luck or says what they are doing by the rules
  const rules = src('race/soccer.js'), going = rules.slice(rules.indexOf('function going(m) {'), rules.indexOf('function newMatch(')); assert.ok(going.length > 200 && !/m\.rand\(|\.act = |\.cool|\.stun =|b\.d[uvz] [*+-]?=/.test(going), 'going() leaves the match alone'); assert.match(rules, /p\.look = null; \}/);
  // the dive itself: from standing, her whole length to the side with both hands to the ball, down, and standing again; nothing jumps, and no limb is longer than it is
  const far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]); for (const [to, high] of [[1.9, 1.3], [-1.7, 0.2], [0.9, 0.7], [-2.2, 1.9], [0.15, 1.1], [0, 0.3]]) { let was = null;
    for (let t = 0; t <= P.long(high) + 1e-9; t += 1 / 60) { const q = plain(P.dive(t, to, high, 0)); for (const k of ['hip', 'neck', 'hL', 'hR', 'fL', 'fR']) { assert.ok(q[k].every(Number.isFinite) && q[k][2] >= -1e-9, k); if (was) assert.ok(far(q[k], was[k]) < 0.18, `${k} jumps at ${t.toFixed(2)} s going ${to}`); /* a hand at full stretch goes at about 9 m/s, which is 15 cm a frame; more would be a jump */ }
      assert.ok(far(q.hip, q.neck) < 0.56 && far(q.hip, q.neck) > 0.3, 'her back'); for (const f of ['fL', 'fR']) assert.ok(far(q.hip, q[f]) < 1.02, `${f} at ${t.toFixed(2)} going ${to}`); for (const hnd of ['hL', 'hR']) assert.ok(far(q.neck, q[hnd]) < 0.78, hnd); was = q; }
    const a = plain(P.dive(0, to, high, 0)), z = plain(P.dive(P.long(high), to, high, 0)), mid = plain(P.dive(0.42, to, high, 0)); for (const q of [a, z]) assert.ok(Math.abs(q.hip[2] - 0.93) < 0.02 && Math.abs(q.hip[1]) < 0.02 && q.fL[2] < 0.02 && q.fR[2] < 0.02, 'standing before and after');
    if (Math.abs(to) >= 0.45) { const s = Math.sign(to); assert.ok(mid.hL[1] * s > 0.9 && mid.hR[1] * s > 0.9 && mid.neck[1] * s > mid.hip[1] * s && mid.fL[1] * s < mid.hip[1] * s, `at full stretch going ${to}`); assert.ok(mid.neck[2] - mid.hip[2] < 0.25, 'her length is across the goal, not up'); if (high < 1) assert.ok(mid.hip[2] < 0.5, 'low for a low one'); else assert.ok(mid.hip[2] > 0.6, 'up for a high one'); assert.ok(Math.abs(mid.hL[2] - Math.max(0.2, high)) < 0.12 || far(mid.neck, mid.hL) > 0.7, 'her hands are where the ball is, or as near it as her arm is long'); }
    else assert.ok(Math.abs(mid.hip[1]) < 1e-9 && mid.fL[2] === 0 && mid.fR[2] === 0 && mid.hL[0] > 0.3, 'straight at her, she stays on her feet and takes it in front of her'); }
  for (const h of [0.11, 0.5, 0.93, 1.3, 1.9]) assert.equal(J.long(h), P.long(h), 'the rules and the picture agree how long it takes'); assert.ok(P.long(0.2) < 0.95 && P.long(1.9) > 1.1 && P.long(1.9) < 1.2);
  // the way she faces turns the dive with her: facing the other way, her left is the other side of the pitch
  { const q = plain(P.dive(0.42, 1.5, 0.6, Math.PI)); assert.ok(q.hL[1] < -0.9, 'to the pitch\'s +v is to her right when she faces -u'); }
  // who plays: the one whose place it is beside the player, and the city's other people as themselves before anybody is the skater again
  const pitch = src('race/pitch.js'), court = src('race/court.js'), game = src('race/game.js');
  assert.match(game, /const folks = spots\.map\(\(p, i\) => \(p\.person && come\[i\] \? \{ id: p\.person\.id, look: p\.person\.look, gltf: come\[i\] \} : null\)\)\.filter\(Boolean\);/); assert.match(game, /p\.view\.people\(g, SK, p\.person \? \{ look: p\.person\.look, gltf: come\[i\] \} : undefined, folks\.filter\(f => !p\.person \|\| f\.id !== p\.person\.id\)\)/);
  assert.match(pitch, /for \(const i of \[3, 4, 2, 5\]\) if \(free\.length\) w\[i\] = free\.shift\(\);/); assert.match(pitch, /F\.make\(T, SK, his && his\.gltf \|\| gltf,/); assert.match(court, /who = \[null, pal && pal\.gltf \? pal : null, free\[0\] \|\| null, free\[1\] \|\| null\]/); assert.match(court, /F\.make\(T, SK, who\[i\] \? who\[i\]\.gltf : gltf,/);
  assert.match(pitch, /dives = p\.look === 'dive', act = dives \? 'posed'/); assert.match(pitch, /pose: dives \? dive\(p\.lt, reach\(p\), p\.high \|\| 0\.5, p\.h\) : undefined/);
});
test('the taproom: a beer makes the board wander and a root beer makes it quicker, both wear off, and nobody is served a fourth', () => {
  const away = o => { const run = lot(); Object.assign(run, o); let far = 0; skate(run, 20, r => { far = Math.max(far, Math.abs(Math.sin(r.me.dir))); return {}; }); return far; }; assert.ok(away({}) < 1e-6, 'sober, she goes straight'); assert.ok(away({ loose: 45, drinks: 1 }) > 0.02); assert.ok(away({ loose: 45, drinks: 3 }) > away({ loose: 45, drinks: 1 }));
  const top = o => { const run = lot(); Object.assign(run, o); skate(run, 8, () => ({ y: 1 })); return run.me.v; }; assert.ok(Math.abs(top({ rush: 45 }) / top({}) - 1.15) < 0.02); { const run = lot(undefined, 1, 90); run.loose = run.rush = 45; skate(run, 46, () => ({})); assert.equal(run.loose, 0); assert.equal(run.rush, 0); }
  const g = src('race/game.js'); assert.match(g, /if \(\(run\.drinks \|\| 0\) >= 3\) return serve\('water'\)/); assert.match(g, /if \(!play\.carded\) \{ play\.carded = true;[^\n]*say\('id'\)[^\n]*play\.card\(\(\) => serve\('beer'\)\)/, 'a beer is not poured before the card is shown'); assert.match(src('race/bar.js'), /'IDENTIFICATION'/); assert.ok(existsSync(new URL('../src/race/real/bar-id.jpg', import.meta.url))); assert.match(src('race/bar.js'), /21 and over/);
  // everything said over the counter is recorded, in the words that are shown
  const book = JSON.parse(src('race/voices/voices.json')), said = JSON.parse(readFileSync(new URL('../scripts/race/voices/crowd-lines.json', import.meta.url), 'utf8'));
  for (const c of [phl, runs[0]]) { const bar = c.skate.spots.find(q => q.kind === 'bar'), who = 'bar-' + bar.voice; for (const k of ['hello', 'id', 'ok', 'beer', 'soda', 'cut', 'news', 'bye']) said[who][k].forEach((t, i) => { const l = book[who][k + i]; assert.ok(l && l[1] > 0.25, `${who} has no ${k}${i}`); assert.equal(l[2].replace(/[’‘]/g, "'"), t.replace(/[’‘]/g, "'")); }); assert.ok(existsSync(new URL(`../src/race/voices/${who}.mp3`, import.meta.url))); }
});
test('everybody has a face that can blink, talk and smile, and the skater, the crew and both bar keepers have the same shapes', () => {
  const inside = f => { const b = readFileSync(new URL(`../src/race/real/${f}.glb`, import.meta.url)); return JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString('utf8')); }, NEED = ['open', 'blink', 'smile', 'wide', 'round', 'up', 'down'];
  for (const f of ['skater', ...['nia', 'sal', 'tasha', 'dre', 'mari', 'june', 'wes', 'theo', 'lou', 'rosa'].map(w => 'crew-' + w)]) { const g = inside(f), names = new Set(g.meshes.flatMap(m => (m.extras && m.extras.targetNames) || [])); for (const k of NEED) assert.ok(names.has(k), `${f} cannot ${k}`); assert.ok(g.meshes.some(m => m.primitives.some(p => p.targets && p.targets.length === NEED.length)), f); }
  const w = {}; vm.runInNewContext(src('race/face.js'), { window: w, document: {} }); const { MOOD } = w.FBFace; for (const m of ['warm', 'wary', 'laugh', 'rest']) assert.ok(MOOD[m], m); for (const m of Object.values(MOOD)) for (const k of Object.keys(m)) assert.ok(NEED.includes(k) || k === 'squint', `a mood asks for ${k}`);
  assert.match(src('race/game.js'), /'\/face\.js'[^\]]*'\/player\.js'/, 'faces are there before the people'); assert.match(src('race-routes.js'), /face\.js/);
  for (const c of [phl, runs[0]]) { const bar = c.skate.spots.find(q => q.kind === 'bar'); assert.ok(existsSync(new URL(`../src/race/real/crew-${bar.keeper}.glb`, import.meta.url))); }
});
test('the crew: eight people, three jobs each, every job can be done and is counted once, and what is done is kept', () => {
  const w = {}; vm.runInNewContext(src('race/story.js'), { window: w }); const { CAST, create } = w.FBStory;
  assert.deepEqual([...new Set(CAST.map(p => p.city))].sort(), [...SKATE].sort()); assert.equal(CAST.length, 8); assert.equal(new Set(CAST.map(p => p.id)).size, 8);
  for (const p of CAST) { assert.equal(p.steps.length, 3); assert.ok(p.joins && p.role && p.where && /cap|tee/.test(p.gear.kind)); for (const s of p.steps) { assert.ok(s.ask.length >= 1 && s.task && s.done); assert.equal(s.job.game, p.game, `${p.id}: a game's job is done in that game`); } assert.ok(existsSync(new URL(`../src/race/real/crew-${p.id}.glb`, import.meta.url)) && existsSync(new URL(`../src/race/film/crew-${p.id}.jpg`, import.meta.url)), `${p.id} has no figure or picture`);
    // met on the street of their own run, clear of the ends and of everybody else
    const c = p.city === 'philadelphia' ? phl : runs[0]; if (!p.game) { assert.ok(p.at > 60 && p.at < 1300); for (const q of [...CAST.filter(q => q !== p && q.city === p.city && !q.game), ...c.skate.spots]) assert.ok(Math.abs(q.at - p.at) > 65, `${p.id} is offered at the same time as something else`); } }
  // played through: nobody asks twice, a job is only counted once agreed to, and three of them is a friend
  const kept = {}; let saves = 0; const t = create(kept, () => saves++), run = { me: { s: 0, mode: 'ride' }, clock: 0 }, P = 'philadelphia'; t.begin(run); assert.ok(t.offer('nia')); assert.equal(t.ride(run, 0.1, [{ kind: 'banked', total: 99999 }], P).length, 0, 'done before it was asked');
  t.take('nia'); assert.equal(t.offer('nia'), null); assert.equal(t.ride(run, 0.1, [{ kind: 'banked', total: 2999 }], P).length, 0); assert.equal(t.jobs(P)[0].now, 2999); let said = t.ride(run, 0.1, [{ kind: 'banked', total: 3000 }], P); assert.equal(said.map(n => n.kind).join(), 'done');
  t.take('nia'); const land = name => t.ride(run, 0.1, [{ kind: 'flip', name }, { kind: 'trick', name }], P); land('Kickflip'); land('Kickflip'); assert.equal(t.jobs(P)[0].now, 1); land('Heelflip'); t.ride(run, 0.1, [{ kind: 'flip', name: 'Hardflip' }, { kind: 'bail' }], P); assert.equal(t.state('nia').step, 1, 'a flip that was not landed'); assert.equal(land('Hardflip')[0].kind, 'done');
  t.take('nia'); for (let i = 0; i < 9; i++) land('Kickflip'); t.ride(run, 0.1, [{ kind: 'bail' }], P); assert.equal(t.jobs(P)[0].now, 0); for (let i = 0; i < 9; i++) land('Kickflip'); said = land('Kickflip'); assert.equal(said.map(n => n.kind).join(), 'done,join'); assert.ok(t.joined('nia') && !t.offer('nia') && t.crew().length === 1 && saves > 5);
  // a bag: on time, and too late, and back at the cart on the next run
  t.take('sal'); t.ride(run, 0.1, [], P); run.clock = 50_000; assert.equal(t.ride(run, 0.1, [], P)[0].kind, 'late'); assert.ok(t.offer('sal')); t.take('sal'); t.begin(run); assert.ok(t.offer('sal'), 'not carried from run to run'); t.take('sal'); t.ride(run, 0.1, [], P); run.clock += 30_000; run.me.s = 623; assert.equal(t.ride(run, 0.1, [], P)[0].kind, 'done');
  // a game's jobs, in one game
  t.take('dre'); t.playing('soccer'); assert.equal(t.game([{ kind: 'goal', team: 0, by: 1, score: [1, 0] }], P).length, 0, "somebody else's goal"); assert.equal(t.game([{ kind: 'goal', team: 0, by: 0, score: [2, 0] }], P)[0].kind, 'done'); t.take('dre'); assert.equal(t.game([{ kind: 'over', won: false, score: [1, 3] }], P).length, 0); assert.equal(t.game([{ kind: 'over', won: true, score: [3, 1] }], P)[0].kind, 'done');
  // kept: another visit starts where this one stopped, and all eight is the end of the story
  const again = create(JSON.parse(JSON.stringify(kept))); assert.ok(again.joined('nia') && again.state('dre').step === 2); const all = Object.fromEntries(CAST.map(p => [p.id, { step: p.id === 'theo' ? 2 : 3, on: p.id === 'theo' }])), last = create(all); last.playing('hoops'); assert.equal(last.game([{ kind: 'over', won: true, score: [5, 2] }], 'san-francisco').map(n => n.kind).join(), 'done,join,full');
});
test('every bag can be delivered: pushing gets it there with time to spare, and coasting does not', () => {
  const w = {}; vm.runInNewContext(src('race/story.js'), { window: w }); for (const c of [phl, runs[0]]) { const W = town(c).world({ course: { feats: [], movers: [], steps: [] } });
    const time = (from, to, y) => { const run = M.newRun(W, { seed: 3, secs: 400 }); run.go = true; let a = 0, t = 0; while (run.me.s < to && t < 300) { M.step(run, 1 / 60, { ...follow(run), y }); t += 1 / 60; if (!a && run.me.s >= from) a = t; } return t - a; };
    for (const p of w.FBStory.CAST.filter(p => p.city === (c.city || c.id))) for (const s of p.steps.filter(s => s.job.kind === 'deliver')) { const fast = time(p.at, s.job.to, 1), slow = time(p.at, s.job.to, 0); assert.ok(fast < s.job.secs * 0.92, `${p.id}: ${fast.toFixed(1)} s pushing, ${s.job.secs} s allowed`); assert.ok(slow > s.job.secs, `${p.id}: ${slow.toFixed(1)} s without trying`); } }
});
test('the courts stand beside both skate runs, level, clear of the road and of each other, and nothing is built or planted in them', () => {
  const w = {}; vm.runInNewContext(src('race/pitch.js'), { window: w }); vm.runInNewContext(src('race/court.js'), { window: w }); vm.runInNewContext(src('race/bar.js'), { window: w }); vm.runInNewContext(src('race/store.js'), { window: w }); const game = src('race/game.js'), size = { soccer: w.FBPitch.size, hoops: w.FBCourt.size, bar: w.FBBar.size, store: w.FBStore.size };
  for (const c of [phl, runs[0]]) { assert.deepEqual([...c.skate.spots.map(s => s.kind)].sort(), ['bar', 'hoops', 'soccer', 'store']); const at = c.skate.spots.map(s => s.at).sort((a, b) => a - b); assert.ok(at[1] - at[0] > 120, 'one is offered at a time'); }
  for (const c of [phl, runs[0]]) for (const spot of c.skate.spots) { const track = G.buildTrack(c), hill = c.hill ? win.FBHills.heights(JSON.parse(src(`race/real/${c.id}-hill.json`))).at : null, course = S.plan(track, c.skate, 7, hill), P = w.FBPitch.place(course, S.at, spot, hill, size[spot.kind]), inside = w.FBPitch.holds(P), cs = Math.cos(P.h), sn = Math.sin(P.h), at = (u, v) => [P.x + u * cs - v * sn, P.y + u * sn + v * cs];
    assert.ok(spot.at > 60 && spot.at < course.length - 60 && spot.who && spot.line); assert.ok(inside(P.x, P.y) && inside(...at(P.hu, P.hv)) && !inside(...at(0, P.side * -40)));
    let near = Infinity, own = 0; const real = JSON.parse(src(`race/real/${c.id}.json`)); for (let u = -P.hu; u <= P.hu; u += 1) for (const v of [-P.hv, 0, P.hv]) { const [x, y] = at(u, v); for (const q of track.P) near = Math.min(near, Math.hypot(q.x - x, q.y - y)); if (hill) { assert.ok(hill(x, y) < P.z && hill(x, y) > P.low, 'the ground comes up through the pitch, or falls away from under it'); own++; } }
    assert.ok(near > 13, `${c.id} ${spot.kind}: ${near.toFixed(1)} m from the middle of the road`); if (c.hill) assert.ok(own > 0 && P.z - P.low < 4); assert.ok(real.buildings.length > 100); }
  // the run waits while the match is on, the bonus is given once, and the files are served and asked for
  assert.match(game, /if \(play\) return play\.talk \? talkFrame\(real_dt, now\) : matchFrame\(real_dt, now\);\s+const inp = pads\.read\(\)[,;]/); assert.match(game, /if \(!play \|\| play\.left\) return; play\.left = true;/); assert.match(game, /spot\.done = true;[^\n]*mode\(false\)/); assert.match(game, /const mode = on => \{[^\n]*pads\.mode\(on\)/, 'a finger held down as she hops off is not still held after');
  for (const f of ['soccer', 'hoops', 'player', 'pitch', 'court', 'story', 'folk', 'roam', 'pads', 'chart', 'crowd', 'voice', 'green', 'falls', 'bar']) { assert.ok(src('race-routes.js').includes(`'/race/${f}.js'`), f); assert.ok(game.includes(`'/${f}.js'`), f); }
});

test('what the skate run is skated on: every piece is the size the rules give it, and always the same piece in the same place', async () => {
  const T = await import('three'), pen = () => new Proxy({}, { get: (t, k) => /Gradient/.test(String(k)) ? () => ({ addColorStop() {} }) : t[k] ?? (() => {}), set: (t, k, v) => { t[k] = v; return true; } }), w = {};
  new Function('window', 'document', src('race/park.js'))(w, { createElement: () => ({ width: 1, height: 1, getContext: pen }) }); const K = w.FBPark, seen = new Set();
  for (const f of S.plan(G.buildTrack(phl), phl.skate, 7).feats) { const is = K.kind(f); seen.add(is); assert.equal(is, K.kind({ ...f })); if (is === 'hydrant' || is === 'bench') continue;
    const g = new T.Group(); K.build(T, g, null, { feats: [f], spot: (s, off) => ({ x: s, y: off, a: 0 }), night: false }); const box = new T.Box3(); g.traverse(m => { if (m.isMesh && !/contact|art/.test(m.name)) { m.geometry.computeBoundingBox(); box.union(m.geometry.boundingBox); } });
    const over = is === 'crate' ? 0.16 : is === 'cones' ? 0.2 : 0.09; assert.ok(Math.abs(box.max.z - f.h) < 0.06, `${is}: ${box.max.z.toFixed(2)} m high, the rules say ${f.h}`); assert.ok(box.min.x > f.s0 - over - (is === 'crate' || is === 'cones' ? 0.35 : 0) && box.max.x < f.s1 + over + (is === 'crate' || is === 'cones' ? 0.35 : 0), `${is}: from ${box.min.x.toFixed(2)} to ${box.max.x.toFixed(2)}, the rules say ${f.s0.toFixed(2)} to ${f.s1.toFixed(2)}`);
    assert.ok(box.max.y - box.min.y < Math.max(f.w, 0.24) + (is === 'cones' ? 0 : 0.3), `${is}: ${(box.max.y - box.min.y).toFixed(2)} m wide, the rules say ${f.w}`); }
  assert.ok(seen.size >= 8, `only ${[...seen]} on the course`); for (const f of ['park.js']) { assert.ok(src('race-routes.js').includes(`'/race/${f}'`)); assert.ok(src('race/game.js').includes(`'/${f}'`)); }
  for (const f of ['park-ply.jpg', 'park-cement.jpg']) assert.ok(existsSync(new URL(`../src/race/real/${f}`, import.meta.url)));
});

test('signing in from the hub takes the wins along: the shop\'s page of the game reads them from the address, and nothing else', () => {
  const secret = 'x'.repeat(40), r = [1, 2].map(i => ({ city: 'tokyo', receipt: seal(secret, 'receipt', { id: `id-${i}`, city: 'tokyo', timeMs: 90000 + i, position: 1, at: Date.now() }) })), at = 'https://shop.example/account/login?return_url=/pages/race';
  const link = new URL(G.signInLink(at, r, 'https://hub.example', '/race')), back = link.searchParams.get('return_to'); assert.equal(link.origin + link.pathname, 'https://shop.example/customer_authentication/login'); assert.ok(back.startsWith('/pages/race?win=')); const got = G.carried(new URL(back, 'https://shop.example').search); assert.deepEqual([...got], r.map(x => x.receipt)); assert.equal(unseal(secret, 'receipt', got[0]).city, 'tokyo');
  // the address the live theme really gives: Shopify's own, which has a question mark in it already and leads to the customer's profile
  const given = 'https://shop.example/customer_authentication/redirect?locale=en&region_country=US?return_url=/pages/race', to = (url, rs, page) => new URL(G.signInLink(url, rs, 'https://shop.example', page)).searchParams.get('return_to');
  assert.equal(G.signInLink(given, r, 'https://shop.example', '/pages/race'), 'https://shop.example/customer_authentication/login?return_to=%2Fpages%2Frace', 'on the shop itself the wins are already there');
  assert.equal(to(given, [], '/fr-fr/pages/arcade'), '/fr-fr/pages/arcade', 'back to the page they were on'); assert.equal(to(given, [], '//evil.example/pages/race'), '/pages/race'); assert.equal(G.signInLink('', r, 'https://hub.example'), '#');
  assert.equal(G.carried('?win=<script>~receipt.a').length, 0); assert.equal(G.carried('').length, 0); assert.ok(link.href.length < 1200);
});

test('the radio: every recording is accounted for, in the public domain, and served; and every car has an engine of its own', () => {
  const w = {}; for (const f of ['race/radio.js', 'race/sound.js']) new Function('window', 'document', src(f))(w, {});
  const files = readdirSync(new URL('../src/race/radio/', import.meta.url)).filter(f => f.endsWith('.m4a')).map(f => f.slice(0, -4)).sort(), tracks = w.FBRadio.STATIONS.flatMap(s => s.tracks), book = src('race/radio/README.md').split('\n').filter(l => /^\| `/.test(l));
  assert.deepEqual(tracks.map(t => t[0]).sort(), files, 'the stations play exactly the files there are'); assert.ok(w.FBRadio.STATIONS.length >= 4 && w.FBRadio.STATIONS.every(s => s.tracks.length >= 3));
  for (const [f, title, by] of tracks) { const row = book.find(l => l.startsWith(`| \`${f}\` |`)); assert.ok(row, `${f} has no entry in src/race/radio/README.md`); const [, , , why, from] = row.split('|').map(c => c.trim()); assert.match(why, /^CC0 1\.0|^Recorded before 1926/, `${f}: why is it free?`); assert.ok(from === 'the same' || /archive\.org\/details\//.test(from), `${f}: where is it from?`); assert.ok(title && by); }
  for (const l of book) { const y = /, (1[89]\d\d)\b/.exec(l); if (y) assert.ok(Number(y[1]) < 1926, `a recording of ${y[1]} is not free`); }
  // choosing a station: kept, one after the other, off after the last, and nothing is fetched while sound is off
  const made = [], kept = {}, was = globalThis.Audio; globalThis.Audio = class { constructor() { made.push(this); this.paused = true; } setAttribute() {} addEventListener() {} play() { this.paused = false; } pause() { this.paused = true; } };
  try { let on = false; const r = w.FBRadio.create({ assets: '/race', store: { get: (k, d) => kept[k] ?? d, set: (k, v) => { kept[k] = v; } }, on: () => on }); r.play(); assert.equal(made.length, 0); on = true; r.play(); assert.ok(r.playing && /^\/race\/radio\/gp-[a-z]+\.m4a$/.test(made[0].src)); const seen = []; for (let i = 0; i < 5; i++) { r.tune(); seen.push(kept['fbrace.radio']); } assert.deepEqual(seen, ['disco', 'late', 'ragtime', 'off', 'grandprix']); r.pause(); kept['fbrace.radio'] = 'late'; r.play(); assert.equal(r.station.id, 'late', 'what the settings say'); assert.equal(made.length, 1); }
  finally { globalThis.Audio = was; }
  for (const [id, c] of Object.entries(G.CARS)) { const E = w.FBSound.ENGINES[c.shape]; assert.ok(E, `${id} has no engine`); assert.ok(E.beat.length === E.cyl && E.red > E.idle * 2 && E.pipes.length === 3, id); } { const E = w.FBSound.ENGINES.scooter; assert.ok(E && E.beat.length === E.cyl && E.red > E.idle * 2 && E.pipes.length === 3, 'the scooter at the kerb (twos.js) has one too'); } assert.equal(new Set(Object.values(w.FBSound.ENGINES).map(e => JSON.stringify(e))).size, Object.keys(G.CARS).length + 1, 'one each, no two alike, and the scooter\'s');
  for (const f of ['sound.js', 'radio.js']) { assert.ok(src('race-routes.js').includes(`'/race/${f}'`), `${f} is not served`); assert.ok(src('race/game.js').includes(`/${f}'`), `${f} is not loaded`); } assert.match(src('race/home.js'), /data-radio/); assert.doesNotMatch(src('race/game.js'), /audio\.rev\(/);
});

test('the broadcast: the race is kept as it is driven, and every camera round the course stands over the road or its pavement', () => {
  const w = {}; for (const f of ['race/tv.js', 'race/storm.js', 'race/cars.js']) new Function('window', 'document', src(f))(w, {});
  // the tape: thirty frames a second, read back between frames, and only the last 75 seconds are kept
  const car = { x: 0, y: 0, h: 0, v: 50, idx: 3 }, tape = w.FBTV.tape([car]); assert.equal(tape.at(0), null, 'nothing on it yet');
  for (let i = 0; i < 6000; i++) { car.x = i; tape.add(i * 1000 / 60); } assert.ok(tape.end - tape.start > 74_000 && tape.end - tape.start < 76_000, `${Math.round((tape.end - tape.start) / 1000)} s kept`);
  const t0 = tape.end - 5000; assert.ok(Math.abs(tape.at(t0)[0].x - t0 * 60 / 1000) < 0.6, 'a car is where it was'); assert.equal(tape.at(t0)[0].v, 50);
  // the cameras: for a car anywhere on every course, each shot stands within the barriers, above the ground, and looks at the car
  for (const c of circuits) { const track = G.buildTrack(c), tv = w.FBTV.director(track, (x, y, i) => G.overRoad(track, x, y, i, 9.5)); let shots = 0;
    for (let i = 0; i < track.n; i += 7) for (const [name, kind] of Object.entries(tv.kinds)) for (const side of [-1, 1]) { const p = track.P[i], k = { x: p.x - p.ty * 3 * side, y: p.y + p.tx * 3 * side, h: Math.atan2(p.ty, p.tx), v: 50, idx: i }, m = kind.set(k, side); for (const u of [0, 0.5, 1]) { const s = kind.at(k, u, m, side), near = Math.min(...track.P.map(q => Math.hypot(q.x - s.x, q.y - s.y))); assert.ok(near < 13 /* the barriers */, `${c.id}: the ${name} camera is ${near.toFixed(1)} m from the course at point ${i}`); assert.ok(s.z > 0.3 && s.fov > 8 && s.fov < 80 && s.to.every(Number.isFinite)); shots++; } }
    assert.ok(shots > 500); const a = tv.replay(0, { x: 0, y: 0, h: 0, v: 40, idx: 0 }, true), b = tv.replay(1, { x: 0, y: 0, h: 0, v: 40, idx: 0 }, true), d = tv.replay(9, { x: 0, y: 0, h: 0, v: 40, idx: 0 }, true); assert.deepEqual([a.cut, b.cut, d.cut], [true, false, true], 'a shot is held, then cut'); }
  // a wet night is the city's own look, changed: its colours stay, and asking twice is the same as asking once where it matters
  const th = circuits[0].theme, wet = w.FBStorm.night(th); assert.ok(wet.night && wet.wet && wet.photoSky === null && wet.kerb === th.kerb && !th.wet, 'the circuit itself is not changed');
  // the grid's teams are made up: six of them, no two alike, none a real team or maker
  const L = w.FBCars.LIVERIES; assert.equal(L.length, 6); assert.equal(new Set(L.map(x => x.name)).size, 6); assert.equal(new Set(L.map(x => x.no)).size, 6); assert.equal(L[0].name, 'FUTURE BASICS'); for (const x of L) assert.doesNotMatch(x.name, /ferrari|mercedes|red ?bull|mclaren|alpine|aston|williams|haas|sauber|audi|cadillac|honda|renault|lotus|brunvek|draskel|varg|nordlys|halvesk/i);
  // and the hub hands both new files to the shop, and the player can turn the rain off
  for (const f of ['storm.js', 'tv.js']) { assert.ok(src('race-routes.js').includes(`'/race/${f}'`), `${f} is not served`); assert.ok(src('race/game.js').includes(`'/${f}'`), `${f} is not loaded`); } assert.match(src('race/home.js'), /data-sky/); assert.match(src('race/game.js'), /data-watch/);
});

test('every city is built from its real buildings, and nothing of ours stands in the road: no landmark, step or statue', async () => {
  // the scenery is built here as the game builds it, with three.js and a stand-in for the browser's canvas
  const T = await import('three'), pen = () => new Proxy({}, { get: (t, k) => k === 'measureText' ? () => ({ width: 100 }) : /ImageData$/.test(String(k)) && k !== 'putImageData' ? (a, b, w, h) => ({ data: new Uint8ClampedArray((w || a) * (h || b) * 4) }) : /Gradient/.test(String(k)) ? () => ({ addColorStop() {} }) : t[k] ?? (() => {}), set: (t, k, v) => { t[k] = v; return true; } });
  const doc = { createElement: () => ({ width: 1, height: 1, style: {}, getContext: pen }) }, w = { devicePixelRatio: 1, innerWidth: 400, innerHeight: 800 }, load = T.TextureLoader.prototype.load; T.TextureLoader.prototype.load = () => new T.Texture();
  try {
    for (const f of ['race/fronts.js', 'race/street.js', 'race/trackside.js', 'race/look.js', 'race/city.js', 'race/storm.js']) new Function('window', 'document', 'navigator', src(f))(w, doc, {});
    for (const c of circuits) {
      assert.equal(c.real, true, `${c.id} has no real buildings`); const real = JSON.parse(src(`race/real/${c.id}.json`)); assert.match(real.source, /OpenStreetMap/); assert.ok(real.buildings.length > 140, `${c.id}: ${real.buildings.length} buildings`);
      for (const f of real.fronts) assert.ok(w.FBFronts.KINDS[f.kind], `${c.id}: no front called ${f.kind}`);
      const scene = new T.Scene(), built = w.FBCity.build(T, scene, G.buildTrack(c), { ...c, theme: w.FBStorm.dress('clear', c.theme) }, { stage: { sunDir: new T.Vector3(0.4, -0.5, 0.7) }, real, base: 'x/' }), s = built.stats;
      assert.deepEqual(s.blocked, [], `${c.id}: these reach into the road`); assert.ok(s.walls > 2000 && s.people > 200, `${c.id}: ${s.walls} walls, ${s.people} people`);
      // trees, lamps, benches, planters, hydrants, lanterns and bus shelters all stand behind the barriers, on every stretch of the course
      const Q = G.buildTrack(c).P, inRoad = s.placed.filter(([x, y]) => Q.some(q => Math.hypot(q.x - x, q.y - y) < 13)); assert.ok(s.furniture > 60 && s.placed.length > 200, `${c.id}: ${s.furniture} things on the pavements`); assert.equal(inRoad.length, 0, `${c.id}: ${inRoad.length} things stand inside the barriers, the first at ${inRoad[0]}`);
      // and so do the people who have come to watch, where the course bends back on itself too
      const off = (x, y) => Math.min(...Q.map(q => { const t = Math.max(0, Math.min(q.d, (x - q.x) * q.tx + (y - q.y) * q.ty)); return Math.hypot(x - q.x - q.tx * t, y - q.y - q.ty * t); })), folk = built.people().seeds.filter((_, i) => i % 7 === 0); for (const [x, y] of folk) assert.ok(off(x, y) > 13, `${c.id}: somebody stands on the course at ${Math.round(x)}, ${Math.round(y)}`);
      // what is put up for the race: the stand and all else clear of the course, and light enough
      { const side = new T.Scene(), t = G.buildTrack(c), guide = t.profile(G.CARS.formula), at = w.FBLook.standSpot(t, real), k = w.FBTrackside.create(T, { scene: side, level: 3, assets: 'x' }, t, c, { real, profile: guide, soft: w.FBTrackside.tyres(t, guide), at }); assert.ok(k.crowd > 280, `${c.id}: ${k.crowd} in the stand`); assert.ok(k.keep(at.x, at.y) && !k.keep(Q[0].x, Q[0].y)); k.lights(3); k.flag('green', 1); k.tick(5, 0.016, Q[0]); k.flag('end'); k.party(0, 0); k.tick(9, 0.016, Q[0]);
        let n = 0, fans = null; side.traverse(m => { if (m.isMesh) n += (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3 * (m.isInstancedMesh ? m.count : 1); if (m.name === 'fans') fans = m; }); assert.ok(n < 420_000, `${c.id}: ${Math.round(n / 1000)}k triangles beside the track`); const M = new T.Matrix4(); for (let i = 0; i < fans.count; i += 9) { fans.getMatrixAt(i, M); assert.ok(off(M.elements[12], M.elements[13]) > 13, `${c.id}: one of the stand's people is on the course`); } }
      let tris = 0, fronts = null; scene.traverse(m => { if (!m.isMesh) return; tris += (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3 * (m.isInstancedMesh ? m.count : 1); if (m.name === 'fronts') fronts = m; }); assert.ok(tris < 900_000, `${c.id}: ${Math.round(tris / 1000)}k triangles is too many for a phone`);
      // every wall faces out: seen from outside its building, not from within it
      const P = fronts.geometry.attributes.position, N = fronts.geometry.attributes.normal; let wrong = 0; for (let i = 0; i < P.count; i += 4) { const ex = P.getX(i + 1) - P.getX(i), ey = P.getY(i + 1) - P.getY(i); if (ey * N.getX(i) - ex * N.getY(i) < 0) wrong++; } assert.equal(wrong, 0);
    }
  } finally { T.TextureLoader.prototype.load = load; }
});

test('the wear on the road and the rain on it are two layers of one shader: neither declares what the other does', () => {
  // (they did once: both had a picture called uNoise, the shader would not build, and in the rain there was no road)
  const names = f => new Set([...src(f).matchAll(/\buniform\s+(?:float|vec[234]|mat4|sampler2D(?:Array)?)\s+([^;]+);/g)].flatMap(m => m[1].split(',').map(x => x.trim()))), fns = f => new Set([...src(f).matchAll(/\b(?:float|vec[234])\s+(\w+)\s*\((?:float|vec[234]|sampler2D|\))/g)].map(m => m[1]));
  const look = src('race/look.js'), worn = look.slice(look.indexOf('const NOISE ='), look.indexOf('function road(')), wornNames = new Set([...worn.matchAll(/\buniform\s+\w+\s+(\w+)/g)].map(m => m[1])), wornFns = [...worn.matchAll(/\bfloat\s+(\w+)\(vec2/g)].map(m => m[1]); assert.ok(wornNames.size >= 3 && wornFns.length >= 3);
  for (const n of wornNames) assert.ok(!names('race/storm.js').has(n), `both declare ${n}`); for (const n of wornFns) assert.ok(!fns('race/storm.js').has(n), `both define ${n}()`);
});

test('the weather is left to chance: mostly dry, never rain twice running or the same twice, and the player can choose it', () => {
  const w = {}; new Function('window', 'document', src('race/storm.js'))(w, {}); const { WEATHER, pick, dress } = w.FBStorm, wet = k => k === 'rain' || k === 'storm', seen = {}; let last = null, rain = 0, seed = 7; const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 6000; i++) { const k = pick(last, r()); assert.ok(WEATHER[k]); assert.notEqual(k, last, 'the same weather twice'); assert.ok(!(wet(k) && wet(last)), 'rain twice running'); seen[k] = (seen[k] || 0) + 1; if (wet(k)) rain++; last = k; }
  assert.equal(Object.keys(seen).length, 6, 'all six come up'); assert.ok(rain / 6000 > 0.1 && rain / 6000 < 0.28, `it rains in ${Math.round(rain / 60)}% of races`); assert.ok(pick(null, 0) && pick('storm', 0.9999));
  // each is the city's own look, changed: wet only when it rains, dark only at dusk and at night, and the circuit itself is left alone
  for (const c of circuits) { const before = JSON.stringify(c.theme); for (const k of Object.keys(WEATHER)) { const t = dress(k, c.theme, 40); assert.equal(Boolean(t.wet), wet(k), `${c.id} ${k}`); assert.equal(Boolean(t.night), k === 'dusk' || k === 'storm', `${c.id} ${k}`); assert.equal(t.kerb, c.theme.kerb); assert.ok(t.air > 0 && t.exposure > 0.5 && t.sun.length === 2); if (t.photoSky) assert.ok(existsSync(new URL(`../src/race/real/sky-${t.photoSky}.jpg`, import.meta.url))); } assert.equal(JSON.stringify(c.theme), before); }
  const game = src('race/game.js'); assert.match(game, /store\.get\('fbrace\.sky', 'random'\)/); for (const k of Object.keys(WEATHER)) assert.match(game, new RegExp(`${k}: '${WEATHER[k].name}'`), `${k} is not on the home screen`);
  for (const f of ['fronts.js', 'street.js']) { assert.ok(src('race-routes.js').includes(`'/race/${f}'`)); assert.ok(game.includes(`'/${f}'`)); }
});

test('the home screen has a film and a still for every city and the skate run, both ways up, and a picture of every car', () => {
  const names = readdirSync(new URL('../src/race/film/', import.meta.url)), cuts = ['up', 'side']; let all = 0;
  for (const id of [...circuits.map(c => c.id), 'skate', ...runs.map(c => 'skate-' + c.city)]) for (const cut of cuts) for (const kind of ['mp4', 'jpg']) { const name = `${id}-${cut}.${kind}`; assert.ok(names.includes(name), `${name} is missing: node scripts/race/film.mjs --only ${id}-${cut}`); const size = statSync(new URL(`../src/race/film/${name}`, import.meta.url)).size; all += size; assert.ok(size < (kind === 'mp4' ? 1.6e6 : 0.2e6), `${name} is ${(size / 1e6).toFixed(1)} MB: too much for a menu on mobile data`); }
  for (const id of Object.keys(G.CARS)) for (const kind of ['car', 'thumb']) assert.ok(names.includes(`${kind}-${id}.jpg`), `${kind}-${id}.jpg is missing: node scripts/race/film.mjs --only =car-${id}`); assert.ok(all < 24e6);
  // a film is an mp4 a phone can start before it has all of it: its index comes before its pictures
  for (const n of names.filter(x => x.endsWith('.mp4'))) { const b = readFileSync(new URL(`../src/race/film/${n}`, import.meta.url)), at = t => b.indexOf(Buffer.from(t)); assert.ok(at('moov') > 0 && at('moov') < at('mdat'), `${n} has to be downloaded whole before it plays`); }
  // no weight of its own on the reset, or it strips the padding off every button that sets one (it did)
  assert.match(src('race/game.css'), /:where\(\.fbr\) button\{/); assert.doesNotMatch(src('race/game.css'), /^\.fbr button\{/m);
  assert.match(src('race/home.js'), /OpenStreetMap contributors/);
});

test('a film is handed over in the pieces a phone asks for', async () => {
  const { byteRange } = await import('../src/race.js');
  assert.deepEqual(byteRange('bytes=0-1', 100), { from: 0, to: 1 }); assert.deepEqual(byteRange('bytes=90-', 100), { from: 90, to: 99 }); assert.deepEqual(byteRange('bytes=-10', 100), { from: 90, to: 99 }); assert.deepEqual(byteRange('bytes=0-999', 100), { from: 0, to: 99 });
  assert.deepEqual(byteRange('bytes=100-', 100), { bad: true }); assert.deepEqual(byteRange('bytes=-0', 100), { bad: true }); for (const h of ['', undefined, 'bytes=-', 'bytes=5-2', 'bytes=0-1,4-5', 'items=0-1']) assert.equal(byteRange(h, 100), null);
});

test('the people on the pavement see the board coming, step out of its way, and have something to say about it', () => {
  vm.runInNewContext(src('race/crowd.js'), { window: win, document: {}, console }); const { minds, WHO } = win.FBCrowd;
  // a street along x: the road is 8 m either side of it, a wall runs along the far side of the pavement, and a pole stands in the way
  const lay = () => { const W = M.world({ near: x => ({ x, y: 0, tx: 1, ty: 0, d: 0, off: 0 }) }); W.near = (x, y) => ({ x, y: 0, tx: 1, ty: 0, d: Math.abs(y), off: y }); W.wall([[-80, 14], [80, 14], [80, 20], [-80, 20]]); W.post(12, 11, 0.2, 5, 'pole'); return W; };
  const board = (x, y, dir, v) => ({ x, y, dir, v, mode: 'ride' }), run = (F, me, secs, events = () => []) => { const heard = []; for (let t = 0; t < secs; t += 1 / 60) { me.x += Math.cos(me.dir) * me.v / 60; me.y += Math.sin(me.dir) * me.v / 60; for (const w of F.tick(me, 1 / 60, events(t))) heard.push({ t, kind: w.kind, who: w.p }); } return heard; };
  // straight at somebody standing still, at every speed a board goes: they are out of the way in time, and only some of them have breath to say so
  for (const v of [4, 7, 10, 14]) { const W = lay(), F = minds(W, [[0, 11, 0, -1.57]], { seed: 3 }); W.folk = F.live; const me = board(-20, 11.1, 0, v), p = F.all[0]; p.i = 60; let least = Infinity, said = []; for (let t = 0; t < 40 / v; t += 1 / 60) { me.x += v / 60; for (const w of F.tick(me, 1 / 60)) said.push(w.kind); if (p.live) least = Math.min(least, Math.hypot(p.x - me.x, p.y - me.y)); } assert.ok(least > 0.6, `at ${v} m/s the board came within ${least.toFixed(2)} m`); assert.ok(said.includes('miss')); }
  // a minute of a busy pavement: nobody walks in the road, through the wall or the pole, or inside anybody else, and some of them do get about
  { const W = lay(), seeds = Array.from({ length: 40 }, (_, i) => [-30 + i * 1.6, 9.6 + (i * 7 % 30) / 10, 0, i]), F = minds(W, seeds, { max: 30, seed: 9 }), me = board(0, 0, 0, 0); let far = 0; for (let t = 0; t < 60; t += 1 / 30) { F.tick(me, 1 / 30); assert.ok(F.live.length <= 30); for (const p of F.live) { assert.ok(Math.abs(p.y) > 8 && p.y < 14, `somebody is at ${p.y.toFixed(1)}`); assert.ok(Math.hypot(p.x - 12, p.y - 11) > 0.2); far = Math.max(far, Math.hypot(p.x - p.home[0], p.y - p.home[1])); } } assert.ok(far > 15); let close = 0; for (const a of F.live) for (const b of F.live) if (a !== b && Math.hypot(a.x - b.x, a.y - b.y) < 0.4) close++; assert.ok(close <= 2, `${close} stand in each other`); }
  // ridden into, by how hard: at a crawl they are nudged; faster, sent staggering; faster again, knocked flat, and they get up and say what they think. The
  // board is put aside and slowed; above all that she comes off it too. Whatever they held is knocked out of their hand, and those nearby are shocked
  { const hit = (v, over = {}) => { const W = lay(), F = minds(W, [[6, 11, 0, 0], [8.5, 12.4, 0, 0]], { seed: 3 }); F.all[0].i = 60; F.all[1].i = 61; W.folk = F.live; F.tick(board(0, 11, 0, 0), 1 / 60); const p = F.all[0]; p.walks = false; Object.assign(p, over); const r = M.newRun(W, { seed: 1 }); r.go = true; Object.assign(r.me, { x: 5.5, y: 11.02, dir: 0, v }); let e = null, bailed = false; for (let i = 0; i < 90 && !e; i++) { M.step(r, 1 / 60, { x: 0, y: 1 }); const got = r.events.splice(0); e = got.find(x => x.kind === 'person'); bailed = got.some(x => x.kind === 'bail'); } return { W, F, p, r, e, bailed, said: F.tick(r.me, 1 / 60, [e]) }; };
    let h = hit(1.6); assert.equal(h.p.act, 'back'); assert.equal(h.said[0].kind, 'bump'); assert.ok(!h.bailed && !h.p.drop);
    h = hit(4, { phone: true, cup: false }); assert.equal(h.p.act, 'stagger'); assert.equal(h.said[0].kind, 'bump'); assert.equal(h.p.drop.what, 'phone'); assert.equal(h.p.phone, false); assert.ok(!h.bailed); assert.equal(h.F.tick(h.r.me, 1 / 60, [h.e]).length, 0, 'and once is enough');
    h = hit(6.6, { cup: true, phone: false }); assert.equal(h.p.act, 'knock'); assert.ok(h.p.down); assert.equal(h.said[0].kind, 'down'); assert.equal(h.p.drop.what, 'cup'); assert.ok(!h.bailed && h.r.me.v < 5); assert.match(h.F.all[1].act, /gasp|stand/); const from = h.p.x, far = board(-9, 11, 0, 0), heard = run(h.F, far, 8); assert.ok(h.p.x > from + 0.3, 'thrown the way the board was going'); assert.ok(heard.some(x => x.who === h.p && x.kind === 'bump'), 'up again, and not pleased'); assert.ok(!h.p.down && !h.p.seq);
    h = hit(10); assert.ok(h.bailed, 'flat out into somebody, and both go down'); }
  // somebody who liked what they saw holds a hand out; within reach it is slapped, once
  { const W = lay(), F = minds(W, [[0, 11, 0, 3]], { seed: 3 }), me = board(-9, 9.9, 0, 4), p = F.all[0]; p.i = 60; F.tick(board(-9, 9.9, 0, 0), 1 / 60); p.walks = false; p.likes = 9; const heard = run(F, me, 4.5); const five = heard.filter(h => h.kind === 'five'); assert.equal(five.length, 1); assert.ok(Math.abs(five[0].t - 2.2) < 0.5); const q = minds(W, [[0, 11, 0, 3]], { seed: 3 }); q.tick(board(-9, 8.4, 0, 0), 1 / 60); q.all[0].likes = 9; q.all[0].walks = false; assert.ok(!run(q, board(-9, 8.4, 0, 4), 4.5).some(h => h.kind === 'five'), 'too far off to reach'); }
  // she falls: one of them comes over with a hand out
  { const W = lay(), F = minds(W, [[5, 11, 0, 3], [9, 12, 0, 3]], { seed: 5 }), me = { ...board(0, 11, 0, 0), mode: 'bail' }; F.tick(me, 1 / 60); for (const p of F.live) p.walks = p.phone = false; F.tick(me, 1 / 60, [{ kind: 'bail' }]); const heard = run(F, me, 3); assert.ok(heard.some(h => h.kind === 'help')); assert.ok(F.live.some(p => p.act === 'help' && Math.hypot(p.x, p.y - 11) < 1.5)); }
  // two who know each other stand face to face, and take turns
  { const W = lay(), F = minds(W, Array.from({ length: 20 }, (_, i) => [i * 3 - 20, 11, 0, 0]), { seed: 5 }), a = F.all.find(p => p.pal && !p.second); assert.ok(a); const b = a.pal; assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < 1.2); const me = board(a.x - 12, 11, 0, 0); let one = 0, two = 0, both = 0; for (let t = 0; t < 20; t += 1 / 30) { F.tick(me, 1 / 30); const A = a.act === 'talk', B = b.act === 'talk'; if (A && B) both++; else if (A) one++; else if (B) two++; } assert.ok(one > 60 && two > 60 && both < 60, `${one} ${two} ${both}`); }
  // a good trick is cheered, a bad fall is asked after, a stop beside somebody gets a word; nobody goes on and on
  { const W = lay(), F = minds(W, [[3, 11, 0, 3], [4, 12, 0, 3], [2, 12, 0, 3]], { seed: 5 }), me = board(0, 11, 0, 0); run(F, me, 0.5); const nice = F.tick(me, 1 / 60, [{ kind: 'trick', pts: 1500 }]); assert.equal(nice[0].kind, 'nice'); assert.ok(F.live.some(p => /cheer|wave|clap|film/.test(p.act))); run(F, me, 5); assert.equal(F.tick(me, 1 / 60, [{ kind: 'bail' }])[0].kind, 'fall'); const heard = run(F, me, 60).filter(h => h.kind === 'chat'); assert.ok(heard.length >= 2 && heard.length <= 7, `${heard.length} remarks in a minute`); }
  // gone from round her, they are given back to the city
  { const F = minds(lay(), [[3, 11, 0, 3]], {}), me = board(0, 11, 0, 0); run(F, me, 1); assert.equal(F.live.length, 1); me.x = -75; run(F, me, 1); assert.equal(F.live.length, 0); assert.equal(F.all[0].live, false); }
  // each of them has a body and a voice, light enough for a phone
  let all = 0; for (const [id, size] of WHO) { const f = new URL(`../src/race/real/walk-${id}.glb`, import.meta.url); assert.ok(size > 0.8 && size < 1.1 && existsSync(f)); all += gzipSync(readFileSync(f), { level: 6 }).length; assert.ok(existsSync(new URL(`../src/race/voices/walk-${id}.mp3`, import.meta.url))); } assert.ok(all < 2.2e6);
});

test('everything the crew and the people on the street say has been recorded, in the words that are shown', () => {
  const w = {}; vm.runInNewContext(src('race/story.js'), { window: w }); vm.runInNewContext(src('race/crowd.js'), { window: win, document: {}, console });
  const book = JSON.parse(readFileSync(new URL('../src/race/voices/voices.json', import.meta.url), 'utf8')), plain = t => t.replace(/[’‘]/g, "'").replace(/[^a-z0-9' ]/gi, ' ').replace(/\s+/g, ' ').trim().toLowerCase(), has = (who, key, text) => { const l = book[who] && book[who][key]; assert.ok(l && l[1] > 0.25 && l[1] < 14, `${who} has no ${key}`); if (text) assert.equal(plain(l[2]), plain(text), `${who} ${key}: run scripts/race/voices again`); };
  vm.runInNewContext(src('race/missions.js'), { window: w }); for (const m of w.FBMissions.ALL) { const who = 'ring-' + m.from; m.call.forEach((x, k) => has(who, `m-${m.id}-c${k}`, x)); m.stages.forEach((s, i) => { if (s.say) has(who, `m-${m.id}-s${i}`, s.say); }); for (const k of ['done', 'late', 'broke', 'lost', 'beaten']) if (m[k]) has(who, `m-${m.id}-${k}`, m[k]); }
  for (const p of w.FBStory.CAST) { p.steps.forEach((s, i) => { s.ask.forEach((t, j) => has('crew-' + p.id, `a${i}-${j}`, t)); has('crew-' + p.id, 'd' + i, s.done); }); has('crew-' + p.id, 'join', p.joins); }
  for (const [id] of win.FBCrowd.WHO) for (const k of ['miss0', 'miss1', 'bump0', 'nice0', 'nice1', 'fall0', 'chat0', 'down0', 'down1', 'cross0', 'five0', 'five1', 'help0']) has('walk-' + id, k);
  let all = 0, calls = 0; for (const who of Object.keys(book)) { const n = statSync(new URL(`../src/race/voices/${who}.mp3`, import.meta.url)).size; if (who.startsWith('ring-')) calls += n; else all += n; let end = 0; for (const [at, secs] of Object.values(book[who])) { assert.ok(at >= end - 0.01, `${who}: one line runs into the next`); end = at + secs; } } assert.ok(all < 2.5e6); assert.ok(calls < 1e6 && /o\.free && window\.FBMissions \? /.test(src('race/game.js')), 'the calls are only fetched for a free skate');
  // a job done says so in the voice of who asked for it
  const t = w.FBStory.create({}), p = w.FBStory.CAST.find(q => q.city === 'philadelphia' && !q.game); assert.ok(p && t); assert.match(src('race/story.js'), /voice: 'd' \+ \(state\(p\.id\)\.step - 1\)/); assert.match(src('race/game.js'), /tongue\.say\(\(n\.kind === 'call' \? 'ring-' : 'crew-'\) \+ n\.id, n\.voice/);
  assert.match(src('race-routes.js'), /race\/voices\//); assert.match(src('race/folk.js'), /mouth: clamp\(/); assert.match(src('race/voice.js'), /decodeAudioData/);
});

test('the map of a skate run: everybody and everything to go to is on it, and the run waits while it is open', () => {
  const g = src('race/game.js'), c = src('race/chart.js'); assert.match(g, /const places = \(\) =>/); assert.match(g, /run\.held = on/); assert.match(g, /if \(!run\.held\) \{ if \(away\) ride\.step\([^;]*; else if \(foot && foot\.on\) foot\.step\([^;]*; else M\.step\(/); assert.match(g, /if \(!run\.held\) for \(const w of minds\.tick/);
  for (const k of ['talk', 'soccer', 'hoops']) assert.ok(c.includes(`'${k}'`), k); for (const k of ['tick', 'open', 'close', 'pick']) assert.match(c, new RegExp(`\\b${k}\\b`)); assert.match(src('race/pads.js'), /X\.map && X\.map\(\)/);
});

test('a page the browser closed under the player opens where they were, and asks for less', () => {
  const now = 1e12, note = { page: 'skate-san-francisco', kind: 'skate', at: now - 6e4 }, go = (...a) => ({ ...G.reopen(...a) });
  assert.deepEqual(go(note, null, now), { page: 'skate-san-francisco', kind: 'skate', level: 3 }, 'the first time nothing is lowered: a softer picture frees very little memory'); assert.equal(G.reopen(note, 3, now).level, 2, 'closed again within the day: a step lighter'); assert.equal(G.reopen(note, 2, now).level, 1, 'and again: a step less'); assert.equal(G.reopen(note, 1, now).level, 1, 'and never the emergency level, which looks like another game');
  assert.equal(G.reopen(null, null, now), null); assert.equal(G.reopen({ ...note, at: now - 73e5 }, null, now), null, 'an old note is let go'); assert.equal(G.reopen({ at: now }, null, now), null);
  const g = src('race/game.js'); assert.match(g, /begun\(round\.id, 'race'\)/); assert.match(g, /begun\(page, 'skate'\)/); assert.match(g, /function stopRace\(\) \{ begun\(null\)/); assert.match(g, /'pagehide', \(\) => store\.set\(NOTE, null\)/);
  assert.match(g, /onclick = \(\) => home\(page\)/, 'a skate run that cannot load goes back to its own page');
});

test('a skate run on a phone holds less than it might, and looks as good as a race', () => {
  const look = src('race/look.js'), g = src('race/game.js'); assert.match(g, /crowded: true, quality/); assert.match(look, /const thin = hand\(\), light = Boolean\(o\.crowded\) && thin; if \(light \|\| o\.bare\) renderer\.capabilities\.maxTextureSize/);
  assert.doesNotMatch(look, /LIGHT\.(dpr|samples|shadow)/, 'its sharpness, edges and shadows are not cut'); assert.match(look, /composer\.renderTarget1\.samples = 0/); assert.match(look, /composer\.readBuffer = composer\.renderTarget2/, 'the street is always drawn into the picture that has edges and depth');
  for (const f of ['player', 'crowd']) assert.match(src(`race/${f}.js`), /smaller\(g\)/, f); assert.match(src('race/player.js'), /smaller\(g\); g\.userData\.who = who/); assert.match(src('race/bar.js'), /F\.person\(T, o\.assets, o\.keeper/, 'the keeper comes the same way as the crew');
});

test('graphics: Low Power Mode is not taken for a slow phone, and a slow phone loses sharpness a little at a time, not its light', () => {
  const w = {}; new Function('window', 'document', src('race/look.js'))(w, {}); const { weigh, STEPS } = w.FBLook, play = (secs, ms, capped) => { const s = { slow: 0, warm: 0, trim: 0, level: 3 }, said = []; let t = 0; for (let i = 0; t < secs * 1000; i++) { const d = typeof ms === 'function' ? ms(i) : ms; t += d; const r = weigh(s, d, capped); if (r) said.push(r); } return { ...s, said }; };
  // an iPhone in Low Power Mode: thirty frames a second, for ten minutes (it used to fall to the lowest level in a quarter of a minute)
  const low = play(600, 33.4, true); assert.deepEqual([low.level, low.trim], [3, 0]);
  assert.deepEqual([play(600, 16.7, false).trim, play(600, i => (i % 3 ? 16.7 : 33.4), false).trim], [0, 0], 'a phone keeping up, with a late frame now and then');
  // a phone that manages thirty without help: two small steps at most, and it stays there
  const mid = play(600, 33.4, false); assert.equal(mid.level, 3); assert.equal(mid.trim, 2);
  // one that cannot: all the steps of sharpness go first, then a level, never the emergency one
  const old = play(20, 66, false); assert.equal(old.trim, STEPS.length - 1); assert.ok(old.said.indexOf('level') === -1 || old.said.indexOf('level') >= STEPS.length - 1); assert.equal(play(3600, 90, false).level, 1);
  assert.ok(STEPS.every((v, i) => !i || STEPS[i - 1] - v <= 0.15), 'no step is a jump'); assert.equal(play(60, i => (i % 40 ? 16.7 : 400), false).trim, 0, 'a hitch while something loads counts for nothing');
  const g = src('race/game.js'); assert.equal((g.match(/pace: pulse\(\)/g) || []).length, 2, 'the race and the skate run both say how fast this browser gives frames'); assert.doesNotMatch(g, /fbrace\.easier/, 'what older versions decided about a device is forgotten');
});

test('the home screen and a run do not dress their parts under the same name', () => {
  // the words over people's heads once took the name of the home screen's title block, and pulled it into the corner
  const named = (...files) => new Set(files.flatMap(f => [...src(`race/${f}.js`).matchAll(/class="([^"]*)"/g)].flatMap(m => m[1].match(/fbr-[a-z0-9]+/g) || []))), home = named('home'), run = named('game', 'chart', 'pads'), whole = ['fbr-screen', 'fbr-load'];
  assert.ok(home.has('fbr-words') && run.has('fbr-bubbles')); assert.deepEqual([...home].filter(k => run.has(k) && !whole.includes(k)), []);
});

test('hands: every finger closes on the bar, thick or thin, and none goes through it', () => {
  const w = {}; new Function('window', 'document', src('race/hands.js'))(w, {}); const { close } = w.FBHands;
  // where the joints of real/hand.glb are at rest (metres)
  const J = { hand: [-0.516, -0.219, 1.125], arm: [-0.375, -0.018, 1.259], thumb: [[-0.517, -0.27, 1.117], [-0.493, -0.294, 1.108], [-0.479, -0.331, 1.094], [-0.473, -0.355, 1.075]], index: [[-0.547, -0.329, 1.082], [-0.551, -0.353, 1.065], [-0.55, -0.373, 1.047], [-0.547, -0.394, 1.026]], middle: [[-0.565, -0.309, 1.068], [-0.574, -0.334, 1.04], [-0.577, -0.354, 1.016], [-0.577, -0.372, 0.991]], ring: [[-0.574, -0.29, 1.059], [-0.585, -0.307, 1.032], [-0.59, -0.322, 1.008], [-0.593, -0.336, 0.982]], pinky: [[-0.576, -0.268, 1.048], [-0.583, -0.277, 1.027], [-0.585, -0.285, 1.011], [-0.588, -0.293, 0.99]] };
  for (const r of [0.011, 0.014, 0.017, 0.020]) for (const skin of [0, 0.0016]) { const g = close(J, r, skin);
    for (const [f, q] of Object.entries(g.fingers)) { assert.ok(q.miss > 0.004 && q.miss < 0.02, `${f} tip is ${(q.miss * 1000).toFixed(1)} mm off a ${r * 1000} mm bar`); assert.ok(q.bend[1] + q.bend[2] > 60, `${f} is curled round it`); }
    assert.ok(g.thumb.miss < 0.02, `the thumb is ${(g.thumb.miss * 1000).toFixed(1)} mm from where it rests`); }
});

test('the pictures a phone can hold: the ground, the trees and the people in the form a graphics chip keeps them, with the JPEG behind them', async () => {
  const real = new URL('../src/race/real/', import.meta.url), MAGIC = Buffer.from([0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a]), ktx = b => { assert.ok(b.subarray(0, 12).equals(MAGIC)); return { w: b.readUInt32LE(20), h: b.readUInt32LE(24), levels: b.readUInt32LE(40), basis: b.readUInt32LE(44) }; };
  const grounds = readdirSync(real).filter(f => /-ground\.jpg$/.test(f)); assert.ok(grounds.length >= 8);
  for (const f of [...grounds, 'tree-street.webp', 'tree-broad.webp']) { const from = await sharp(readFileSync(new URL(f, real))).metadata(), k = ktx(readFileSync(new URL(f.replace(/\.\w+$/, '.ktx2'), real))); assert.deepEqual([k.w, k.h], [from.width & ~3, from.height & ~3], f + ' at its full size, in whole blocks'); assert.ok(k.levels > 8 && k.basis === 1, f + ' has its smaller sizes too'); }
  for (const f of readdirSync(real).filter(f => /^((walk|crew)-[a-z]+|street)\.glb$/.test(f))) { const b = readFileSync(new URL(f, real)), n = b.readUInt32LE(12), j = JSON.parse(b.subarray(20, 20 + n)); assert.equal(b.readUInt32LE(8), b.length, f); assert.ok(j.extensionsRequired.includes('KHR_texture_basisu'), f);
    for (const m of j.materials) { const t = m.pbrMetallicRoughness?.baseColorTexture; if (!t) continue; const im = j.images[j.textures[t.index].extensions.KHR_texture_basisu.source], v = j.bufferViews[im.bufferView]; assert.equal(im.mimeType, 'image/ktx2'); ktx(b.subarray(28 + n + v.byteOffset, 28 + n + v.byteOffset + v.byteLength)); } }
  // what does not come is done without: no renderer yet, or no unpacker
  const w = {}; vm.runInNewContext(src('race/pictures.js'), { window: w, setTimeout: () => 0, clearTimeout: () => {} }); assert.equal(await w.FBPictures.colour('x.ktx2'), null); assert.equal(await w.FBPictures.model({}, 'x.glb'), null);
  assert.match(src('race/city.js'), /t \? lay\(t\) : plain\(\)/); assert.match(src('race/street.js'), /return t \|\| picture\(T, base \+ name \+ '\.webp', true\)/);
});

test('the pictures are unpacked without compiling text, so the hub page keeps its rule against it', async () => {
  const { withoutEval } = await import('../src/race.js'), B = new URL('../node_modules/three/examples/jsm/libs/basis/', import.meta.url), js = withoutEval(readFileSync(new URL('basis_transcoder.js', B), 'utf8'));
  const box = vm.createContext({ console, WebAssembly, URL, TextDecoder, TextEncoder, performance, setTimeout, clearTimeout, self: {}, location: { href: 'https://x.test/' } }, { codeGeneration: { strings: false, wasm: true } }); assert.throws(() => vm.runInContext("new Function('return 1')()", box));
  vm.runInContext(js + '\nglobalThis.BASIS = BASIS;', box); box.bytes = new Uint8Array(readFileSync(new URL('basis_transcoder.wasm', B))); const M = await vm.runInContext('BASIS({ wasmBinary: bytes })', box); M.initializeBasis();
  // the ground of a city, turned into an iPhone's form (ETC2) and into plain dots, which are the JPEG's upside down
  const f = new M.KTX2File(new Uint8Array(readFileSync(new URL('../src/race/real/tree-broad.ktx2', import.meta.url)))); assert.ok(f.isValid() && f.isETC1S() && f.getHasAlpha()); assert.ok(f.startTranscoding()); const lv = 2, li = f.getImageLevelInfo(lv, 0, 0);
  const etc = new Uint8Array(f.getImageTranscodedSizeInBytes(lv, 0, 0, 1)); assert.ok(f.transcodeImage(etc, lv, 0, 0, 1, 0, -1, -1)); assert.equal(etc.length, li.numBlocksX * li.numBlocksY * 16, 'a byte a dot'); assert.ok(etc.some(Boolean));
  const dots = new Uint8Array(f.getImageTranscodedSizeInBytes(lv, 0, 0, 13)); assert.ok(f.transcodeImage(dots, lv, 0, 0, 13, 0, -1, -1)); const w = li.origWidth, h = li.origHeight, was = await sharp(readFileSync(new URL('../src/race/real/tree-broad.webp', import.meta.url))).resize(w, h, { fit: 'fill' }).flip().raw().toBuffer(); let off = 0, n = 0; const W = dots.length / 4 / h;
  for (let y = 0; y < h; y += 3) for (let x = 0; x < w; x += 3) { off += Math.abs(dots[(y * W + x) * 4 + 3] - was[(y * w + x) * 4 + 3]); n++; } assert.ok(off / n < 14, `the leaves' outline is ${(off / n).toFixed(1)} of 255 out`); f.close(); f.delete();
  assert.throws(() => withoutEval('something else'), /has changed/);
});

// ---------- getting in and out of cars ----------
vm.runInNewContext(src('race/drive.js'), { window: win, console }); const D = win.FBDrive;
// one car at the kerb on open ground, got into, with whatever else is put there; then driven for so long
const kerb = (kind = 'sedan', put = () => {}, o = {}) => { const W = M.world(o); W.box(0, 0, 0, 4.5, 1.84, 1.3, { kind: 'car', ride: false, lips: 'none' }); put(W); const F = D.fleet(W, [{ x: 0, y: 0, a: 0, kind, coat: 0x8a1c20 }, ...(o.more || [])]); return D.start(W, F, F.cars[0]); };
const driven = (d, secs, f = () => ({}), fps = 60) => { const seen = []; for (let t = 0; t < secs; t += 1 / fps) { D.step(d, 1 / fps, f(d, t)); d.fleet.move(1 / fps); seen.push(...d.events.splice(0)); } return seen; };

test('driving about: an everyday car is quick and not a racer, turns as tightly as its size says, stops, backs up, and swings its tail on the hand brake', () => {
  for (const [kind, K] of Object.entries(D.KINDS).filter(([, q]) => !q.two)) { const d = kerb(kind); let sixty = 0; /* (what has two wheels has a test of its own, below) */ driven(d, 14, (q, t) => { if (!sixty && q.v > 26.8) sixty = t; return { g: 1 }; }); assert.ok(sixty > 2.5 && sixty < 5, `${kind}: ${sixty.toFixed(1)} s to 60`); assert.ok(d.v > K.top * 0.95 && d.v <= K.top + 0.1 && Math.abs(d.y) < 0.01, 'straight, and no faster than it goes');
    const at = d.x; let stop = 0; driven(d, 6, q => { if (!stop && q.v < 0.3) stop = q.x - at; return { b: stop ? 0 : 1 }; }); assert.ok(stop > 25 && stop < 80, `${kind}: ${stop.toFixed(0)} m to stop`); assert.ok(d.v < 0.4, 'and it stands still when it is let be');
    driven(d, 3, () => ({ b: 1 })); assert.ok(d.u < -5 && d.u > -D.REVERSE - 0.1, 'the brake is reverse once it has stopped'); driven(d, 2, () => ({ g: 1 })); assert.ok(d.u > 5, 'and the gas takes it forward again');
    const turn = v => { const q = kerb(kind); q.vx = v; let most = 0; driven(q, 1.4, e => { most = Math.max(most, Math.abs(e.w)); return { x: 1, g: 0.4 }; }); assert.ok(q.h < -0.3, 'right on the stick is right on the road'); return q.v / most; }; assert.ok(turn(6) < 10 && turn(25) > turn(12) && turn(12) > turn(6), `${kind}: ${[6, 12, 25].map(v => turn(v).toFixed(0))} m round`);
    const e = kerb(kind); e.vx = 15; driven(e, 1, () => ({ x: 1, hand: 1 })); assert.ok(e.h < -0.8 && Math.abs(e.slip) > 0.6, 'the tail comes round'); driven(e, 1.5, () => ({ g: 0.6 })); assert.ok(Math.abs(e.slip) < 0.1, 'and it is caught by letting go'); }
  // the same drive however many frames the phone manages
  const end = fps => { const d = kerb('hatch'); driven(d, 5, (q, t) => ({ g: t < 3 ? 1 : 0.2, x: t > 1.5 && t < 3 ? 0.5 : 0 }), fps); return [d.x, d.y]; }, a = end(60); for (const fps of [20, 30, 120]) { const b = end(fps); assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) < 6, `${fps} frames a second ends ${Math.hypot(a[0] - b[0], a[1] - b[1]).toFixed(1)} m away`); }
});

test('two wheels: one car in so many at the kerb is a bicycle, a scooter or a motorcycle; each goes as what it is, hardly moves a car, and a hard knock has her off it', () => {
  const w = {}; vm.runInNewContext(src('race/twos.js'), { window: w }); const TW = w.FBTwos, kinds = Object.keys(TW.KINDS); assert.deepEqual(kinds, ['bicycle', 'scooter', 'twin', 'sport']); for (const k of kinds) assert.ok(D.KINDS[k].two && D.KINDS[k].spill > 4 && D.KINDS[k].mass < 0.3, k);
  // which: more of them on the run's own street than off it, every kind among them, never one of the traffic's, and the same every time
  const cars = Array.from({ length: 420 }, (_, i) => ({ i, src: { out: i >= 210 }, flow: i === 2 })), pick = TW.choose(cars), on = [...pick.keys()].filter(c => !c.src.out).length, off = pick.size - on;
  assert.ok(on >= 28 && on <= 31 && off >= 8 && off <= 10, `${on} on the street, ${off} off it`); for (const k of kinds) assert.ok([...pick.values()].includes(k), k); assert.ok(!pick.has(cars[2])); assert.deepEqual(Array.from(TW.choose(cars).keys(), c => c.i), Array.from(pick.keys(), c => c.i));
  // at the kerb: the ones chosen stand in a good deal less room than the car did, and are found from beside them
  win.FBTwos = TW; try { const W = M.world(), list = Array.from({ length: 14 }, (_, i) => ({ x: i * 8, y: 0, a: 0, kind: 'sedan', coat: 1 })); for (const c of list) W.box(c.x, c.y, 0, 4.5, 1.84, 1.3, { kind: 'car', ride: false, lips: 'none' }); const F = D.fleet(W, list), two = F.cars.filter(c => c.two);
    assert.equal(two.length, 2); assert.ok(two.every(c => D.KINDS[c.kind].two && c.box.l < 1.3 && c.box.w < 0.5 && c.mass < 0.3)); assert.equal(F.near(two[0].x, two[0].y + 1.3, 2.6), two[0]); assert.ok(F.cars.filter(c => !c.two).every(c => c.kind === 'sedan' && c.box.l > 2)); assert.match(D.called(two[0]), /bicycle|scooter|motorcycle|sport bike/); } finally { delete win.FBTwos; }
  // how each goes: a bicycle as fast as legs make it, a scooter at town speeds, the motorcycles quicker than the cars off the line; straight, and no faster than it goes
  const flat = {}; for (const k of kinds) { const d = kerb(k), K = D.KINDS[k]; let ten = 0; driven(d, 30, (q, t) => { if (!ten && q.v > 10) ten = t; return { g: 1 }; }); flat[k] = d.v; assert.ok(d.v > K.top * 0.93 && d.v <= K.top + 0.1 && Math.abs(d.y) < 0.01, `${k}: ${d.v.toFixed(1)} m/s`); assert.ok(ten > (K.top > 40 ? 0.7 : 2) && ten < (k === 'bicycle' ? 14 : 6), `${k}: ${ten.toFixed(1)} s to 10 m/s`);
    let stop = 0; const at = d.x; driven(d, 8, q => { if (!stop && q.v < 0.3) stop = q.x - at; return { b: stop ? 0 : 1 }; }); assert.ok(stop > 3 && stop < 130, `${k}: ${stop.toFixed(0)} m to stop`);
    driven(d, 4, () => ({ b: 1 })); assert.ok(d.u < -0.4 && d.u > -1.25, `${k} is paddled backwards, at a walk: ${d.u.toFixed(2)}`); driven(d, 2, () => ({ g: 1 })); assert.ok(d.u > 1); }
  assert.ok(flat.bicycle < 12 && flat.scooter > 18 && flat.scooter < 23 && flat.twin > 45 && flat.sport > flat.twin);
  // it turns inside a car, and the faster it goes the wider
  { const round = (k, v) => { const d = kerb(k); d.vx = v; let a = 0, was = d.h; driven(d, 3, q => { a += Math.abs(Math.atan2(Math.sin(q.h - was), Math.cos(q.h - was))); was = q.h; return { x: 1, g: q.v < v ? 0.7 : 0 }; }); return a; }; assert.ok(round('bicycle', 4) > round('sedan', 4) * 1.1); assert.ok(round('sport', 8) > round('sport', 30)); }
  // a wall met fast: she is off a bicycle, and not off one met gently; a car has nobody to come off
  { const into = (k, v) => { const d = kerb(k, W => W.box(14, 0, 0, 2, 20, 3, { kind: 'crate0', ride: false, lips: 'none' })); d.vx = v; return driven(d, 3, () => ({})).filter(e => e.kind === 'spill').length; }; assert.ok(into('bicycle', 10) > 0); assert.equal(into('bicycle', 3), 0); assert.ok(into('sport', 22) > 0); assert.equal(into('sedan', 22), 0); }
  // run into a parked car, a bicycle hardly moves it, and a car moves it a good deal
  { const shoved = k => { const d = kerb(k, W => W.box(9, 0, 0, 4.5, 1.84, 1.3, { kind: 'car', ride: false, lips: 'none' }), { more: [{ x: 9, y: 0, a: 0, kind: 'hatch', coat: 2 }] }); d.vx = 9; driven(d, 3, () => ({})); return d.fleet.cars[1].x - 9; }; assert.ok(shoved('bicycle') < 0.5 && shoved('sedan') > shoved('bicycle') * 4, `${shoved('bicycle').toFixed(2)} m against ${shoved('sedan').toFixed(2)}`); }
  // her on it: she can reach what she holds and stands on, she gets on from the left with both feet on the ground, and ends as she rides
  for (const k of kinds) { const K = TW.moments(k), R = TW.riding(k), far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), last = K[K.length - 1]; assert.equal(K[0][0], 0); assert.equal(last[0], K.end); for (let i = 1; i < K.length; i++) assert.ok(K[i][0] > K[i - 1][0] && K[i].length === 9);
    assert.ok(K[0][1][1] > 0.3 && K[0][7][2] < 0.1 && K[0][8][2] < 0.1, 'beside it, on the ground'); assert.deepEqual(Array.from(last[3]), Array.from(R.hip)); assert.deepEqual(Array.from(last[7]), Array.from(R.fL));
    const spine = far(R.hip, R.neck); assert.ok(spine > 0.42 && spine < 0.53, `${k}: a back ${spine.toFixed(2)} m long`); for (const h of [R.hL, R.hR]) assert.ok(far(R.neck, h) < 0.66, `${k}: the bars are ${far(R.neck, h).toFixed(2)} m from her shoulders`); for (const f of [R.fL, R.fR]) assert.ok(far(R.hip, f) < 0.93 && far(R.hip, f) > 0.35, `${k}: a foot ${far(R.hip, f).toFixed(2)} m from her hips`); assert.equal(R.hL[1], -R.hR[1]); }
  { const a = TW.riding('bicycle', 0), b = TW.riding('bicycle', Math.PI), c = TW.riding('bicycle', Math.PI / 2); assert.ok(a.fL[2] > a.fR[2] + 0.3 && b.fR[2] > b.fL[2] + 0.3, 'the pedals go round under her feet'); assert.ok(c.fL[0] > c.fR[0] + 0.3, 'the one coming over the top goes forward'); assert.deepEqual(Array.from(TW.riding('twin', 1).fL), Array.from(TW.riding('twin', 2).fL)); }
  // the game: served, asked for, on the map of the platform; she is sat on it and not hidden in it; a motorcycle at the kerb has nobody on it
  for (const f of ['race-routes.js', 'platform-map.js']) assert.ok(src(f).includes('race/twos.js'), f); const game = src('race/game.js'), ride = src('race/ride.js'); assert.ok(game.indexOf("'/twos.js'") > 0 && game.indexOf("'/twos.js'") < game.indexOf("'/drive.js'"), 'before the fleet is made');
  assert.match(ride, /if \(path\) return approach\(dt\); if \(two\) return getOn\(dt\);/); assert.match(ride, /function seat\(\) \{[^\n]*body\.add\(her\.root\); body\.add\(board\);/); assert.match(ride, /if \(e\.kind === 'spill'\) \{ spilt = true; return; \}/); assert.match(ride, /if \(view === 'seat' && two\) view = 'far';/);
  assert.match(src('race/cars.js'), /g\.userData\.rider = on => \{ for \(const r of bike\.rider\) r\.visible = on; \};/); assert.match(src('race/cars.js'), /for \(const r of riders\) fuse\(r\);/); assert.match(src('race/twos.js'), /if \(g\.userData\.rider\) g\.userData\.rider\(false\);/);
  assert.match(game, /c \? \(c\.two \? 'Get on' : 'Get in'\)/); assert.match(game, /pads\.label\('j', sp\.two && !sp\.sound \? 'Pedal' : 'Gas'\)/); assert.ok(src('race/sound.js').includes('scooter: { cyl: 1'));
});

test('driving about: a wall stops a car and bends it, one along the side is scraped, a parked car is sent off, and light things fly', () => {
  const wall = W => W.wall([[40, -30], [40, 30], [60, 30], [60, -30]]), into = kerb('sedan', wall), hit = driven(into, 4, () => ({ g: 1 })); assert.ok(hit.some(e => e.kind === 'wall' && e.part === 'front' && e.dv > 12) && into.dmg.front > 0.3 && into.x < 38, JSON.stringify(into.dmg));
  const along = kerb('sedan', W => W.wall([[-9, 2.2], [180, 2.2], [180, 20], [-9, 20]])); along.h = 0.2; along.vx = 14; const rub = driven(along, 3, () => ({ g: 0.3 })); assert.ok(rub.some(e => e.kind === 'scrape') && along.y < 1.4 && along.x > 30, 'it slides along');
  const d = kerb('sedan', W => W.box(30, 0.6, 0, 4.5, 1.84, 1.3, { kind: 'car', ride: false, lips: 'none' }), { more: [{ x: 30, y: 0.6, a: 0, kind: 'mini', coat: 0xe9e9e6 }] }), other = d.fleet.cars[1]; d.vx = 16; const bump = driven(d, 4); assert.ok(bump.some(e => e.kind === 'car' && e.other === other)); assert.ok(other.x > 31.5 && Math.abs(other.a) > 0.05, 'the other one goes, and turns'); assert.ok(Math.abs(other.box.x - other.x) < 1e-6 && M.solid(d.world, other.x, other.y, 0.1), 'and is in the way where it ends up'); assert.ok(!M.solid(d.world, 30 - 2.0, 0.6, 0.1, 0), 'and no longer where it was');
  // a crate, a rail and a hydrant are gone from the way, with their edges; a tree is not
  const light = kerb('hatch', W => { W.box(20, 0, 0, 1, 1, 0.7, { kind: 'crate', lips: 'all' }); W.edge([28, -3, 0.55], [28, 3, 0.55], 'rail', 'rail'); W.post(36, 0.2, 0.2, 0.62, 'hydrant'); }); light.vx = 15; const flew = driven(light, 4, () => ({ g: 0.5 })); assert.deepEqual(flew.filter(e => e.kind === 'knocked').map(e => e.what), ['crate', 'rail', 'hydrant']); assert.ok(light.v > 10); assert.equal([...light.world.about('edges', 28, 0, 1)].length, 0, 'nothing is left to grind on'); assert.ok(!M.solid(light.world, 20, 0, 0.1) && !M.solid(light.world, 36, 0.2, 0.1));
  const tree = kerb('hatch', W => W.post(30, 0.3, 0.2, 6, 'tree')); tree.vx = 15; assert.ok(driven(tree, 3).some(e => e.kind === 'thing' && e.what === 'tree')); assert.ok(tree.x < 30);
  // a ramp from its foot throws the car, from its back it stops it; a flight of steps can be driven down
  const ramp = way => { const q = kerb('hatch', W => W.box(26, 0, way, 2.6, 2.2, 0.8, { kind: 'kicker', slope: true })); q.vx = 14; let top = 0; const seen = driven(q, 3, e => { top = Math.max(top, e.z); return { g: 0.4 }; }); return { top, seen, x: q.x }; }, up = ramp(0), back = ramp(Math.PI); assert.ok(up.top > 1.2 && up.top < 3 && up.seen.some(e => e.kind === 'land')); assert.ok(back.top < 0.5 && back.seen.some(e => e.kind === 'thing') && back.x < 26);
  // whatever it is driven into, damage never leaves it unable to move
  const wreck = kerb('mini', wall); for (let i = 0; i < 6; i++) { wreck.x = 0; wreck.y = 0; wreck.h = 0; wreck.vx = 25; driven(wreck, 2.5, () => ({ g: 1 })); } wreck.x = 0; wreck.y = 40; wreck.h = 0; wreck.vx = 0; driven(wreck, 5, () => ({ g: 1 })); assert.ok(wreck.v > 20, 'a wreck still drives');
});

test('driving about the city: whatever is pressed the car is never inside a building, never lost, and she can always get out of it', () => {
  for (const c of [phl, runs[0]]) { const k = town(c), P = k.course.pts, solids = [], list = []; for (let i = 6; i < P.length; i += 9) for (const sd of [1, -1]) { const p = P[i], x = p.x - p.ty * sd * 9.2, y = p.y + p.tx * sd * 9.2, a = Math.atan2(p.ty, p.tx) + (sd > 0 ? Math.PI : 0); solids.push(['car', x, y, a, 4.5, 1.84, 1.3]); list.push({ x, y, a, kind: Object.keys(D.KINDS)[i % 3], coat: 0xb9bcc0 }); }
    const W = k.world({ real: k.real, solids }), F = D.fleet(W, list); assert.equal(F.cars.length, list.length, 'every car at the kerb can be got into');
    for (let seed = 1; seed <= 4; seed++) { let n = seed * 7919, left = 0, inp = {}, out = 0; const r = () => (n = (n * 16807) % 2147483647) / 2147483647, d = D.start(W, F, F.cars[(seed * 5) % F.cars.length]); driven(d, 45, q => { assert.ok([q.x, q.y, q.z, q.h, q.v].every(Number.isFinite) && q.v < 60, `${c.id} ${seed}`); if (D.blocked(W, q.x, q.y, q.car.box, 0, Math.max(q.hf || 0, q.hr || 0))) out++; assert.ok(!(q.out > W.reach + 0.5), 'no further than the city is built'); if ((left -= 1 / 30) < 0) { left = 0.3 + r() * 2; inp = { x: r() < 0.4 ? 0 : r() * 2 - 1, g: r() < 0.75 ? 1 : 0, b: r() < 0.18 ? 1 : 0, hand: r() < 0.12 }; } return inp; }, 30); assert.ok(out < 4, `${c.id} ${seed}: ${out} frames inside something`);
      d.vx = d.vy = 0; const spot = D.stepOut(d); assert.ok(spot && !M.solid(W, spot.x, spot.y, 0.1, 0.1), `${c.id} ${seed}: nowhere to step out`); D.leave(d); assert.ok(!d.car.gone && F.near(d.x, d.y, 3), 'the car stays where it is left, to be got into again'); } }
  // over the crest of Nob Hill at speed the car leaves the ground, and comes down on it
  const k = town(runs[0]), p = k.course.pts.find(q => q.s > 290), W = k.world({ real: k.real, solids: [['car', p.x, p.y, 0, 4.5, 1.84, 1.3]] }), d = D.start(W, D.fleet(W, [{ x: p.x, y: p.y, a: 0, kind: 'sedan', coat: 0 }]), D.fleet(W, [{ x: p.x, y: p.y, a: 0, kind: 'sedan', coat: 0 }]).cars[0]); Object.assign(d, { x: p.x + p.ty * 5.6, y: p.y - p.tx * 5.6, h: Math.atan2(p.ty, p.tx), vx: p.tx * 32, vy: p.ty * 32 }); const seen = driven(d, 4, q => ({ ...D.auto(q, 40), g: 1, b: 0 })), land = seen.filter(e => e.kind === 'land').sort((a, b) => b.secs - a.secs)[0]; /* the crest itself, and not a hop on the way to it */ assert.ok(land && land.secs > 0.3 && land.secs < 2, `${land && land.secs.toFixed(2)} s in the air`);
});

test('getting in: her head stays under the roof, ducking in at the door and sat in the seat; and on two wheels the board is on her back, not in it', () => {
  const w = { FBDrive: D, FBRoam: M }; vm.runInNewContext(src('race/ride.js'), { window: w }); vm.runInNewContext(src('race/twos.js'), { window: w }); vm.runInNewContext(src('race/gear.js'), { window: w }); const X = w.FBRide, HEAD = 0.30, plain = q => JSON.parse(JSON.stringify(q)); // HEAD: from the base of her neck to the top of what she has on her head
  // the three cars that can be borrowed, as their models measure: half the width, where the seat is, how high her hips sit, the roof's middle line over her
  const CARS3 = { sedan: { d0: 0.68, d1: -0.16, W: 0.95, sx: 0.04, sy: 0.38, hz: 0.63, fl: 0.21, belt: 0.90, top: 1.40 }, hatch: { d0: 0.62, d1: -0.20, W: 0.96, sx: 0.02, sy: 0.384, hz: 0.67, fl: 0.24, belt: 0.92, top: 1.44 }, mini: { d0: 0.55, d1: -0.22, W: 0.885, sx: 0.0, sy: 0.354, hz: 0.71, fl: 0.27, belt: 0.96, top: 1.46 } };
  for (const [name, C] of Object.entries(CARS3)) { const K = X.moments(C), bare = X.moments({ ...C, top: null }); let was = null, ducked = 0; // bare: with no roof to mind (her hips and neck are as they would be)
    for (let t = 0; t <= X.IN + 1e-9; t += 1 / 60) { const raw = plain(X.momentAt(bare, t)), q = plain(X.momentAt(K, t)), back = p => Math.hypot(...p.neck.map((n, i) => n - p.hip[i]));
      if (Math.abs(q.neck[1]) < C.W + 0.05) assert.ok(q.neck[2] + HEAD <= C.top - 0.05 + 1e-9, `${name}: her head is through the roof at ${t.toFixed(2)} s (${(q.neck[2] + HEAD).toFixed(2)} m under a roof at ${C.top})`);
      assert.deepEqual(q.hip, raw.hip, 'her hips are where the seat is'); assert.ok(back(q) <= back(raw) + 1e-9 && back(q) > back(raw) * 0.55, `${name}: her back is ${back(q).toFixed(2)} m at ${t.toFixed(2)} s`); assert.ok(q.neck[2] <= raw.neck[2] + 1e-9);
      if (was) assert.ok(Math.hypot(...q.neck.map((n, i) => n - was.neck[i])) < 0.09, `${name}: her neck jumps at ${t.toFixed(2)} s`); if (q.neck[2] < raw.neck[2] - 0.01) ducked++; was = q; }
    assert.ok(ducked > 20, `${name}: she ducks`); assert.deepEqual(plain(X.momentAt(K, 0.9)).neck, plain(X.momentAt(bare, 0.9)).neck, 'walking up to it, she is as she was');
    const sat = plain(X.momentAt(K, X.IN)); assert.ok(sat.neck[0] < sat.hip[0] - 0.1 && Math.abs(sat.neck[1] - sat.hip[1]) < 1e-9, `${name}: sat, she leans back into the seat`); }
  // the sum itself: a neck that is low enough is left alone; one that is not comes down, and her back leans the way it already did (or back) to keep its length
  assert.deepEqual(Array.from(X.under([0, 0, 0.6], [-0.1, 0, 1.0], 1.2)), [-0.1, 0, 1.0]); { const n = Array.from(X.under([0, 0, 0.6], [-0.12, 0, 1.07], 0.96)); assert.ok(Math.abs(n[2] - 0.96) < 1e-9 && n[0] < -0.12 && n[1] === 0); assert.ok(Math.abs(Math.hypot(n[0], n[2] - 0.6) - Math.hypot(0.12, 0.47)) < 1e-9); }
  { const n = Array.from(X.under([0, 0, 0.6], [0, 0, 1.07], 0.96)); assert.ok(n[0] < -0.2, 'straight up, she leans back'); }
  // the board across her back: its grip against her, its wheels away from her, and none of it inside her
  const G = w.FBGear, HIGH = G.UNDER + 0.0115; for (const [kind, k] of Object.entries(w.FBTwos.KINDS)) { const a = X.across(k), dx = k.neck[0] - k.hip[0], dz = k.neck[2] - k.hip[2], L = Math.hypot(dx, dz), ux = dx / L, uz = dz / L, px = a.x - k.hip[0], pz = a.z - k.hip[2];
    const out = px * -uz + pz * ux, up = px * ux + pz * uz, grip = out - HIGH, nx = Math.sin(a.turn), nz = Math.cos(a.turn); // out: how far behind the line of her spine its middle (on the ground under it) is; the grip is HIGH nearer her
    assert.ok(grip >= 0.10 && grip <= 0.15, `${kind}: its grip is ${grip.toFixed(3)} m behind her spine`); assert.ok(Math.abs(up - 0.30) < 1e-9, kind); assert.ok(nx * uz + nz * -ux > 0.999, `${kind}: its grip is towards her back, so its wheels are away from her`); }
  const own = src('race/ride.js'); assert.match(own, /m\[4\] = under\(m\[3\], m\[4\], top - ROOF/); assert.match(own, /slung = \(\) => across\(TW\.KINDS\[car\.kind\]\)/);
});
test('getting in: she goes round the car and not through it, the door opens before she sits and shuts after, and what is in the car stays inside it', () => {
  const w = { FBDrive: D, FBRoam: M }; vm.runInNewContext(src('race/ride.js'), { window: w }); const X = w.FBRide, L = 4.72, B = 0.95;
  for (let a = 0; a < 24; a++) { const from = [Math.cos(a / 24 * 6.283) * 4.4, Math.sin(a / 24 * 6.283) * 3.2], way = [from, ...X.wayRound(L, B, from, [-0.14, B + 0.56])]; for (let i = 1; i < way.length; i++) for (let t = 0; t <= 1; t += 0.05) { const u = way[i - 1][0] + (way[i][0] - way[i - 1][0]) * t, v = way[i - 1][1] + (way[i][1] - way[i - 1][1]) * t; assert.ok(!(Math.abs(u) < L / 2 + 0.1 && Math.abs(v) < B + 0.1), `from ${from.map(n => n.toFixed(1))}: through the car at ${u.toFixed(1)}, ${v.toFixed(1)}`); } }
  assert.equal(X.doorAt(0), 0); assert.equal(X.doorAt(1.2), 1); assert.equal(X.doorAt(X.IN), 0); const K = X.moments({ d0: 0.68, d1: -0.16, W: B, sx: 0.04, sy: 0.37, hz: 0.72, fl: 0.21, belt: 0.93, top: 1.40 }); let was = null;
  for (let t = 0; t <= X.IN; t += 1 / 60) { const q = X.momentAt(K, t); for (const k of ['hip', 'neck', 'hL', 'hR', 'fL', 'fR']) { assert.ok(q[k].every(Number.isFinite)); if (was) assert.ok(Math.hypot(...q[k].map((n, i) => n - was[k][i])) < 0.09, `${k} jumps at ${t.toFixed(2)} s`); } const leg = Math.hypot(...q.hip.map((n, i) => n - q.fL[i])); assert.ok(leg < 1.06, `her left leg is ${leg.toFixed(2)} m long at ${t.toFixed(2)} s`); if (Math.abs(q.neck[1]) < B - 0.1) assert.ok(q.neck[2] + 0.24 < 1.50, `her head is through the roof at ${t.toFixed(2)} s`); if (X.doorAt(t) < 0.5) assert.ok(q.hip[1] > B + 0.3 || q.hip[1] < B - 0.3, 'she is not in the doorway while it is shut'); was = q; }
  // only in a free skate, never in a run for the prize, and it is let go of when the run is
  const g = src('race/game.js'), pads = src('race/pads.js'), cars = src('race/cars.js'); assert.match(g, /if \(o\.free && window\.FBRide/); assert.match(g, /if \(ride\) ride\.stop\(\)/); assert.match(pads, /out\.car = \{/); assert.match(cars, /doors: Boolean\(o\.doors\)/); for (const f of ['drive.js', 'ride.js']) assert.ok(src('race-routes.js').includes(`'/race/${f}'`) && g.includes(`'/${f}'`), f);
});

test('a car coming: people jump clear of it further and sooner than of a board, and nobody is run over', () => {
  vm.runInNewContext(src('race/crowd.js'), { window: win, document: {}, console });
  const { minds } = win.FBCrowd; for (const v of [6, 12, 20, 28]) { const W = M.world(); W.near = (x, y) => ({ x, y: 0, tx: 1, ty: 0, d: Math.abs(y), off: y }); const F = minds(W, [[0, 0.2, 0, 1]], { seed: 3 }); W.folk = F.live; const p = F.all[0]; p.i = 60; const me = { x: -45, y: 0, dir: 0, v, mode: 'drive', wide: 0.95 }; let least = Infinity; for (let t = 0; t < 70 / v; t += 1 / 60) { me.x += v / 60; F.tick(me, 1 / 60); if (p.live && Math.abs(p.x - me.x) < 2.6) least = Math.min(least, Math.abs(p.y)); } assert.ok(least > 0.95 + 0.2, `at ${v} m/s the car's side came within ${(least - 0.95).toFixed(2)} m`); }
});

test('the board in her hand: on its side at her hip, level, wheels outwards, with her fingers round its lower edge', async () => {
  const T = await import('three'), SK = await import('three/examples/jsm/utils/SkeletonUtils.js'), { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
  // the skater's own figure, without its pictures
  const b = readFileSync(new URL('../src/race/real/skater.glb', import.meta.url)), n = b.readUInt32LE(12), j = JSON.parse(b.subarray(20, 20 + n)); for (const k of ['images', 'textures', 'samplers']) delete j[k]; j.materials = j.materials.map(m => ({ name: m.name })); for (const k of ['extensionsUsed', 'extensionsRequired']) j[k] = (j[k] || []).filter(e => e === 'KHR_mesh_quantization');
  let s = Buffer.from(JSON.stringify(j)); s = Buffer.concat([s, Buffer.alloc((4 - s.length % 4) % 4, 32)]); const rest = b.subarray(20 + n), h = Buffer.alloc(20); h.writeUInt32LE(0x46546c67, 0); h.writeUInt32LE(2, 4); h.writeUInt32LE(20 + s.length + rest.length, 8); h.writeUInt32LE(s.length, 12); h.writeUInt32LE(0x4e4f534a, 16); const file = Buffer.concat([h, s, rest]), glb = await new Promise((ok, no) => new GLTFLoader().parse(file.buffer.slice(file.byteOffset, file.byteOffset + file.length), '', ok, no));
  const w = {}; for (const f of ['gear', 'player']) new Function('window', src(`race/${f}.js`))(w); const G = w.FBGear, her = w.FBPlayer.make(T, SK, glb, {}, 1), at = new T.Vector3(), q = new T.Quaternion(), v = new T.Vector3(), bone = (name, M) => her.root.getObjectByName(name).getWorldPosition(v).applyMatrix4(M).toArray();
  for (let i = 0; i < 150; i++) { her.update(1 / 60, { x: 3, y: 2, z: 0, h: 0.7, v: i < 90 ? 1.6 : 0, act: 'carry', t: i / 60 }); if (i < 30 || i % 6) continue; her.tuck(at, q); const along = new T.Vector3(1, 0, 0).applyQuaternion(q), top = new T.Vector3(0, 0, 1).applyQuaternion(q);
    assert.ok(Math.abs(along.z) < 0.2, 'carried level, not hanging by its nose'); assert.ok(Math.abs(top.z) < 0.02, 'on its side'); assert.ok(at.z > 0.82 && at.z < 1.05, `at her hip: ${at.z.toFixed(2)} m up`);
    const M = new T.Matrix4().compose(at, q, new T.Vector3(1, 1, 1)).invert(); assert.ok(bone('pelvis', M)[2] > G.UNDER + 0.1, 'its wheels are away from her'); assert.ok(bone('lowerarm_r', M)[2] < G.UNDER, 'and her arm is outside it');
    for (const f of ['index', 'middle', 'ring']) { const [k1, k2, k3] = ['01', '02', '03'].map(k => bone(`${f}_${k}_r`, M)); assert.ok(k1[2] < G.UNDER - 0.01 && k1[1] > -G.WIDE, `${f}: down the face of the board`); assert.ok(k2[1] < -G.WIDE - 0.003, `${f}: under its edge (${k2[1].toFixed(3)})`); assert.ok(k3[2] > k2[2] + 0.015 && k3[1] > k2[1], `${f}: and up behind it`); assert.ok(Math.abs(k2[0]) < 0.16, 'between the wheels'); } }
  assert.match(src('race/ride.js'), /her\.tuck\(aim, qA\)/); assert.match(src('race/cabin.js'), /if \(spec\.street\) for .*\n\s+else if \(kind === 'flat'/, 'no gear paddles in an everyday car');
});

test('a free skate has every real street of both cities to drive, closed off where they end, and a run for the prize keeps to its own', () => {
  for (const c of [phl, runs[0]]) { const k = town(c), W = k.world({ real: k.real, open: true }), shut = k.world({ real: k.real }); assert.equal(shut.bound, undefined); assert.equal(shut.closed, undefined); assert.ok(W.bound && W.closed.length >= 10, `${W.closed.length} ends`);
    let all = 0, stopped = 0; for (const q of k.real.roads) for (let i = 1; i + 3 < q.length; i += 2) { const ax = q[i] / 10, ay = q[i + 1] / 10, dx = q[i + 2] / 10 - ax, dy = q[i + 3] / 10 - ay, L = Math.hypot(dx, dy) || 1; for (let u = 0; u < L; u += 6) { const x = ax + dx * u / L, y = ay + dy * u / L; all++; assert.equal(W.bound(x, y), null, 'every street is inside the city'); if ([0, 2.2, -2.2].every(o => D.blocked(W, x - dy / L * o, y + dx / L * o, null, 0.95))) stopped++; } } assert.ok(all * 6 > 15000, `${(all * 6 / 1000).toFixed(0)} km of street`); assert.ok(stopped / all < 0.02, `${(100 * stopped / all).toFixed(1)}% of it is blocked`);
    for (const [x, y, a, w] of W.closed) { assert.ok(w > 5 && D.blocked(W, x, y, null, 0), 'the trestles stand across the road'); assert.equal(W.near(x, y).d < 20, false, 'and none is across the run'); void a; }
    // outside it there is always a way back in
    for (let i = 0; i < 60; i++) { const a = i / 60 * 6.283, x = Math.cos(a) * 3000, y = Math.sin(a) * 3000, e = W.bound(x, y); assert.ok(e && e.d > 0); const n = W.bound(e.x, e.y); assert.ok(!n || n.d < 25, 'the way back leads to the city'); } }
  const g = src('race/game.js'); assert.match(g, /M\.city\(track, course, \{ open: Boolean\(o\.free\)/); assert.match(g, /FBStreet\.closed\(/);
});

test('the way there follows the streets, from anywhere in either city to anywhere else', () => {
  const w = {}; vm.runInNewContext(src('race/streets.js'), { window: w }); for (const c of [phl, runs[0]]) { const k = town(c), N = w.FBStreets.net(k.real.roads, k.track.P, true), seen = new Set([N.nodes[0]]), q = [N.nodes[0]]; while (q.length) for (const [m] of q.pop().to) if (!seen.has(m)) { seen.add(m); q.push(m); } assert.equal(seen.size, N.nodes.length, 'every street can be got to from every other');
    let s = 5; const r = () => (s = s * 16807 % 2147483647) / 2147483647; for (let i = 0; i < 50; i++) { const a = N.nodes[Math.floor(r() * N.nodes.length)], b = N.nodes[Math.floor(r() * N.nodes.length)], v = N.way({ x: a.x + 3, y: a.y }, { x: b.x, y: b.y + 3 }), far = Math.hypot(a.x - b.x, a.y - b.y); assert.deepEqual([...v.pts[0]], [a.x + 3, a.y]); assert.deepEqual([...v.pts.at(-1)], [b.x, b.y + 3]); assert.ok(v.d >= far - 7 && (far < 100 || v.d < far * 2.6), `${v.d.toFixed(0)} m for ${far.toFixed(0)}`); if (v.pts.length > 2) for (let j = 1; j < v.pts.length; j++) assert.ok(N.near((v.pts[j][0] + v.pts[j - 1][0]) / 2, (v.pts[j][1] + v.pts[j - 1][1]) / 2).d < 14, 'and never through a building'); }
    // to every place in the story, from the far corner of the city
    const far = N.nodes.reduce((a, b) => (Math.hypot(b.x, b.y) > Math.hypot(a.x, a.y) ? b : a)); for (const d of c.skate.spots) { const p = S.at(k.course, d.at), v = N.way(far, { x: p.x - p.ty * d.off * d.side, y: p.y + p.tx * d.off * d.side }); assert.ok(v.pts.length > 3 && v.d > 200, d.name); } }
  for (const f of ['streets.js']) assert.ok(src('race-routes.js').includes(`'/race/${f}'`) && src('race/game.js').includes(`'/${f}'`), f);
});

test('whatever a car is driven into, Reverse brings it away again', () => {
  let s = 11; const r = () => (s = s * 16807 % 2147483647) / 2147483647; for (const c of [phl, runs[0]]) { const k = town(c), p = k.course.pts[4], W = k.world({ real: k.real, open: true, solids: [['car', p.x, p.y, 0, 4.5, 1.84, 1.3]] }), F = D.fleet(W, [{ x: p.x, y: p.y, a: 0, kind: 'sedan', coat: 0 }]), roads = k.real.roads.filter(q => q.length > 4); let n = 0, away = 0;
    for (let i = 0; i < 60; i++) { const q = roads[Math.floor(r() * roads.length)], x = (q[1] + q[3]) / 20, y = (q[2] + q[4]) / 20, h = r() * 6.28, turn = (r() - 0.5) * 0.3; if (D.blocked(W, x, y, null, 2.6)) continue; const d = D.start(W, F, F.cars[0]); Object.assign(d, { x, y, h }); for (let t = 0; t < 14 && !(d.v < 0.5 && t > 1.5); t += 1 / 60) D.step(d, 1 / 60, { g: 1, x: turn }); for (let j = 0; j < 40; j++) D.step(d, 1 / 60, { b: 1 }); const at = [d.x, d.y]; let far = 0; for (let j = 0; j < 180; j++) { D.step(d, 1 / 60, { b: 1 }); far = Math.max(far, Math.hypot(d.x - at[0], d.y - at[1])); } n++; if (far > 3) away++; D.leave(d); } assert.ok(n > 40 && away / n > 0.95, `${c.id}: ${away} of ${n} backed away`); }
  // at the very end of the city too: on open ground past the last street it is stopped, and backs off or turns round
  const k = town(phl), p = k.course.pts[4], W = k.world({ real: k.real, open: true, solids: [['car', p.x, p.y, 0, 4.5, 1.84, 1.3]] }), F = D.fleet(W, [{ x: p.x, y: p.y, a: 0, kind: 'sedan', coat: 0 }]); let tried = 0; for (const [x, y, a] of W.closed) { const x1 = x + Math.cos(a) * 14, y1 = y + Math.sin(a) * 14; if (W.bound(x1, y1) || D.blocked(W, x1, y1, null, 3)) continue; const d = D.start(W, F, F.cars[0]); Object.assign(d, { x: x1, y: y1, h: a }); for (let t = 0; t < 6; t += 1 / 60) D.step(d, 1 / 60, { g: 1 }); const e = W.bound(d.x, d.y); assert.ok(!e || e.d < 4, 'it goes no further than the city does'); d.vx = d.vy = 0; const at = [d.x, d.y]; for (let t = 0; t < 3; t += 1 / 60) D.step(d, 1 / 60, { b: 1 }); if (Math.hypot(d.x - at[0], d.y - at[1]) > 5) tried++; else assert.ok(D.blocked(W, d.x - Math.cos(d.h) * 3.4, d.y - Math.sin(d.h) * 3.4, d.car.box, 0.9), `stuck at ${d.x.toFixed(0)}, ${d.y.toFixed(0)}`); D.leave(d); } assert.ok(tried >= 5, `${tried} ends tried`);
  const g = src('race/game.js'); assert.match(g, /'Reverse' : 'Brake'/); assert.match(g, /pads\.nudge\(jammed/);
});

test('every figure whose pictures are packed is fetched by what can unpack them, and the bar opens with or without its keeper', () => {
  // a model that needs KHR_texture_basisu cannot be read by a bare GLTFLoader: it fails, and whatever waits for it never happens
  const real = new URL('../src/race/real/', import.meta.url), packed = readdirSync(real).filter(f => f.endsWith('.glb')).filter(f => { const b = readFileSync(new URL(f, real)), j = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12))); return (j.extensionsRequired || []).includes('KHR_texture_basisu'); }); assert.ok(packed.length > 15 && packed.includes('walk-gus.glb'));
  for (const f of readdirSync(new URL('../src/race/', import.meta.url)).filter(f => f.endsWith('.js'))) for (const line of src('race/' + f).split('\n')) if (/(walk-|crew-|street\.glb)[^\n]*loadAsync|loadAsync\([^)]*(walk-|crew-|street\.glb)/.test(line)) assert.fail(`${f} loads a packed model without FBPictures.model`);
  const bar = src('race/bar.js'); assert.match(bar, /F\.person\(T, o\.assets, o\.keeper/); assert.match(bar, /inside\(g \? F\.make\(T, SK, g, .*: F\.make\(T, SK, gltf,/, 'somebody is always behind the bar'); for (const c of [phl, runs[0]]) for (const q of c.skate.spots.filter(q => q.kind === 'bar')) assert.ok(packed.includes(`crew-${q.keeper}.glb`), q.keeper);
});

// ---------- the missions ----------
vm.runInNewContext(src('race/missions.js'), { window: win }); const Q = win.FBMissions;
// a city with its cars at the kerb, somebody who is rung up, and a careful driver to do what is asked: it sees only what the player is shown
const errandIn = c => { const k = town(c), P = k.course.pts, solids = [], list = []; for (let i = 6; i < P.length; i += 7) for (const sd of [1, -1]) { const p = P[i], x = p.x - p.ty * sd * 9.2, y = p.y + p.tx * sd * 9.2, a = Math.atan2(p.ty, p.tx) + (sd > 0 ? Math.PI : 0); solids.push(['car', x, y, a, 4.5, 1.84, 1.3]); list.push({ x, y, a, kind: ['sedan', 'hatch', 'mini'][i % 3], coat: 0xb9bcc0 }); }
  return (kept = {}) => { const W = k.world({ real: k.real, solids }), F = D.fleet(W, list.map(q => ({ ...q }))), me = { x: P[3].x, y: P[3].y, v: 0 }; return { T: Q.create(kept), W, F, near: F.near(me.x, me.y, 500), d: null, t: 0, run: { me, clock: 0 }, X: { world: W, me, course: k.course, place: Q.placer(W, k.course, S.at), fleet: F, driven: null, away: false, keep: null, events: [] } }; }; };
const take = g => { g.d = D.start(g.W, g.F, g.near); g.d.run = g.run; g.X.driven = g.d; g.X.away = true; g.X.keep = g.near; };
const play = (g, id, most = 330) => { const { T, W, X } = g, near = (v, a, b) => Math.max(a, Math.min(b, v)), turn = a => Math.atan2(Math.sin(a), Math.cos(a)), dt = 1 / 30, heard = [...T.start(id, X)]; g.left = 1; while (T.on && g.t < most) { g.t += dt; g.run.clock += dt * 1000; const v = T.view(X); X.events = []; if (v.left != null) g.left = Math.min(g.left, v.left / v.secs);
    if (v.need === 'car' || v.do === 'car') { if (!g.d && g.t > 1) take(g); } else if (v.need === 'board' || v.do === 'board') { g.d.vx = g.d.vy = 0; D.leave(g.d); g.d = null; X.driven = null; X.away = false; } else if (v.do === 'combo') X.events = [{ kind: 'banked', total: T.stage.n }]; else if (v.do === 'win') X.events = [{ kind: 'over', won: true, game: T.stage.game }];
    if (g.d) { const d = g.d, here = W.along({ x: d.x, y: d.y }).s, at = v.at; let inp = { b: d.u > 0.3 ? 1 : 0 }; if (v.wait) { /* on the line */ } else if (v.do === 'air') { if (here <= 150) d.go = 1; if (here > 520) d.go = 0; inp = D.auto(d, d.go ? 44 : 16, d.go ? 1 : -1); if (d.go) { inp.g = 1; inp.b = 0; } } else if (v.do === 'race') inp = D.auto(d, 30, 1); else if (at) { const L = Math.hypot(at.x - d.x, at.y - d.y); if (L > (v.do === 'chase' ? 14 : 26)) inp = D.auto(d, v.do === 'chase' ? 22 : 16, W.along({ x: at.x, y: at.y }).s >= here ? 1 : -1); else { const e = turn(Math.atan2(at.y - d.y, at.x - d.x) - d.h), want = v.do === 'chase' ? 20 : v.stop ? Math.min(8, Math.sqrt(Math.max(0, L - 2.5) * 6)) : 8; inp = v.stop && L < 4 ? { b: d.u > 0.4 ? 1 : 0 } : Math.abs(e) > 2 && L < 12 && v.do !== 'chase' ? { x: near(e * 2, -1, 1), b: 1 } : { x: near(-e * 2.4, -1, 1), g: d.v < want ? 0.5 : 0, b: d.v > want + 0.5 ? 0.7 : 0 }; } }
      D.step(d, dt, inp); g.F.move(dt); Object.assign(X.me, { x: d.x, y: d.y, v: d.v }); for (const e of d.events.splice(0)) { if (e.dv) X.events.push({ kind: 'bump', dv: e.dv, what: e.kind, other: e.other }); if (e.kind === 'jump') d.from = [d.x, d.y]; if (e.kind === 'land') X.events.push({ kind: 'flight', m: d.from ? Math.hypot(d.x - d.from[0], d.y - d.from[1]) : 0 }); } }
    const r = T.rival; heard.push(...T.step(dt, X)); if (r) { assert.ok([r.x, r.y, r.v].every(Number.isFinite) && r.v < 60, `${id}: the other car is lost`); if (T.rival) assert.ok(Math.hypot(r.car.box.x - r.x, r.car.box.y - r.y) < 1e-6, 'the other car can be run into where it is seen'); } } return heard; };

for (const [i, m] of Q.LIST.entries()) test(`mission: ${m.name} can be played to the end by a careful driver, with time to spare`, () => {
  const c = m.city === 'philadelphia' ? phl : runs[0], kept = {}, g = errandIn(c)(kept), heard = play(g, m.id), end = heard.at(-1); assert.equal(end.kind, 'pass', `${end.kind} ${end.why || ''} after ${g.t.toFixed(0)} s, at ${JSON.stringify(g.T.view(g.X))}`); assert.equal(kept[m.id], 1); assert.ok(g.left > 0.08, `only ${(g.left * 100).toFixed(0)}% of the time was left`); assert.equal(g.T.rival, null, 'the other car is let go of'); assert.ok(end.first && end.pay === m.pay); assert.equal(heard.filter(e => e.kind === 'stage').length, m.stages.length); void i;
  // everything said is by somebody in the story, and what can go wrong has something said about it
  const w = {}; vm.runInNewContext(src('race/story.js'), { window: w }); const p = w.FBStory.CAST.find(q => q.id === m.from); assert.ok(p && p.city === m.city); for (const s of m.stages) { if (s.secs) assert.ok(m.late); if (s.fragile) assert.ok(m.broke); if (s.do === 'chase') assert.ok(m.lost); if (s.do === 'race') assert.ok(m.beaten); if (s.who) assert.ok(w.FBStory.CAST.some(q => q.id === s.who && q.city === m.city)); if (s.game) assert.ok(c.skate.spots.some(q => q.kind === s.game)); }
});

for (const [c, run] of [[phl, 0], [runs[0], 1]]) test(`the drop run in ${c.city || c.id}: every box and door can be got to by the streets, it can be kept up for a while on the board or by car, and it always ends`, () => {
  if (!win.FBStreets) vm.runInNewContext(src('race/streets.js'), { window: win }); const g = errandIn(c)({}), k = town(c), net = win.FBStreets.net(k.real.roads, k.track.P, true); g.W = g.X.world = k.world({ real: k.real, open: true }); g.X.course = k.course; let seed = 9; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647, go = Q.roamer(g.W, net, Q.placer(g.W, k.course, S.at), k.course, rnd), m = Q.RUNS[run]; assert.equal(m.city, c.city || c.id);
  // a hundred doors, one from the next, all over the city
  { let me = { ...g.X.me }, right = 0, far = 0; for (let i = 0; i < 100; i++) { const q = go(me, 170, 330); assert.ok(Number.isFinite(q.x + q.y + q.d) && q.d > 20); assert.ok(!win.FBRoam.solid(g.W, q.x, q.y, 0.3, 0.2), 'inside something'); if (q.d >= 170 && q.d <= 330) right++; far = Math.max(far, Math.abs(g.W.near(q.x, q.y).off)); me = q; } assert.ok(right > 80, `${right} of 100 as far as asked`); assert.ok(far > 60, 'never off the run’s own street'); }
  // somebody who goes there by the streets, at a skater's pace and then a careful driver's
  const best = {}; for (const [v, car] of [[7.2, false], [13, true]]) { const kept = {}, T = Q.create(kept), X = { ...g.X, me: { ...g.X.me, v }, anywhere: go, driven: car ? { v: 6, car: {} } : null, away: car, events: [] }, heard = [...T.start(m.id, X)]; assert.equal(heard.filter(e => e.kind === 'line').length, 2); let t = 0, way = null, aim = null; while (T.on && t < 1500) { t += 0.1; const w = T.view(X); if (!way || aim !== w.stage) { aim = w.stage; way = net.way(X.me, w.at).pts.slice(1); } let step = v * 0.1; while (step > 0 && way.length) { const [x, y] = way[0], L = Math.hypot(x - X.me.x, y - X.me.y); if (L <= step) { X.me.x = x; X.me.y = y; way.shift(); step -= L; } else { X.me.x += (x - X.me.x) / L * step; X.me.y += (y - X.me.y) / L * step; step = 0; } } heard.push(...T.step(0.1, X)); }
    const end = heard.at(-1), paid = heard.filter(e => e.kind === 'paid'); assert.equal(end.kind, 'pass'); assert.ok(end.rounds >= 4 && end.rounds < 60, `${end.rounds} delivered at ${v} m/s in ${t.toFixed(0)} s`); assert.equal(end.worth, paid.reduce((a, e) => a + e.pts, 0)); assert.ok(end.record && kept['best:' + m.id] === end.worth); assert.ok(paid.at(-1).pts > 0 && !end.gear && !end.pay); best[car] = end.worth;
    // a worse one after it does not take the best away, and none at all is only out of time
    T.quit(X); X.me.x = -9e3; const poor = [...T.start(m.id, X)]; for (let i = 0; i < 700 && T.on; i++) poor.push(...T.step(0.1, X)); assert.equal(poor.at(-1).why, 'late'); assert.ok(poor.at(-1).text === m.late); assert.equal(kept['best:' + m.id], best[car]); assert.equal(T.state(m.id), 'open'); assert.equal(T.next(m.city).id, T.of(m.city)[0].id, 'the missions are where they were'); }
  // looked after: a box that has been knocked about is worth less
  const T = Q.create({}), X = { ...g.X, me: { ...g.X.me, v: 3 }, anywhere: go, driven: null, events: [] }, one = hurt => { T.start(m.id, X); const at = T.view(X).at; X.me.x = at.x; X.me.y = at.y; T.step(0.1, X); X.events = hurt ? [{ kind: 'bail' }, { kind: 'bail' }] : []; T.step(0.1, X); X.events = []; const v = T.view(X), d = Math.hypot(v.at.x - X.me.x, v.at.y - X.me.y); if (hurt) assert.ok(v.whole < 60); X.me.x = v.at.x; X.me.y = v.at.y; const e = T.step(0.1, X).find(e => e.kind === 'paid'); T.quit(X); return e.pts / d; }; let fine = 0, bad = 0; for (let i = 0; i < 12; i++) { fine += one(false); bad += one(true); } assert.ok(bad < fine * 0.85, `${bad} ${fine}`);
});

test('missions open one after another, and each way to fail is said and can be tried again from where it makes sense', () => {
  for (const city of ['philadelphia', 'san-francisco']) { const kept = {}, T = Q.create(kept), all = T.of(city); assert.equal(all.length, 4); all.forEach((m, i) => { assert.equal(T.next(city), m); assert.deepEqual(all.map(q => T.state(q.id)), all.map((q, k) => (k < i ? 'done' : k === i ? 'open' : 'later'))); kept[m.id] = 1; }); assert.equal(T.next(city), null); assert.ok(all.at(-1).gear && !all.slice(0, -1).some(m => m.gear)); }
  const at = errandIn(phl), g = at(), { T, X } = g, go = (n, ev = () => []) => { const out = []; for (let i = 0; i < n && T.on; i++) { X.events = ev(i); out.push(...T.step(0.1, X)); } return out; };
  T.start('samples', X); go(2); take(g); go(1); assert.equal(T.view(X).do, 'collect'); go(4, () => [{ kind: 'bump', dv: 1.2, what: 'thing' }]); assert.equal(T.whole, 100, 'a brush does not break anything'); assert.equal(go(40, () => [{ kind: 'bump', dv: 9, what: 'wall' }]).at(-1).why, 'broke'); assert.equal(T.phase, 'failed'); assert.equal(T.view(X), null);
  T.retry(X); assert.ok(T.on && T.whole === 100 && T.view(X).do === 'collect', 'not back to finding a car'); for (const q of T.view(X).items) { X.me.x = q.x; X.me.y = q.y; go(1); } assert.equal(T.view(X).do, 'go'); assert.ok(T.view(X).stop); const late = go(900); assert.equal(late.at(-1).why, 'late'); T.retry(X); assert.equal(T.view(X).do, 'go'); assert.ok(T.view(X).left > 50, 'with all the time again');
  X.driven = null; X.away = false; assert.equal(T.view(X).need, 'car'); const v = { ...X.me }; T.quit(X); assert.equal(T.on, false); assert.ok(v);
  // the grey sedan: left alone, it gets away; beaten to the line, that is that
  const h = at(); h.T.start('grey', h.X); h.T.step(0.1, h.X); take(h); h.T.step(0.1, h.X); assert.ok(h.T.rival); let why = ''; for (let i = 0; i < 3000 && h.T.on; i++) { h.X.events = []; h.X.me.x = h.d.x; h.X.me.y = h.d.y; h.run.clock += 100; for (const e of h.T.step(0.1, h.X)) if (e.why) why = e.why; } assert.equal(why, 'lost'); h.T.retry(h.X); assert.ok(h.T.rival && h.T.view(h.X).at.moving); h.T.quit(h.X); assert.equal(h.T.rival, null);
  const r = at(); r.T.start('light', r.X); r.T.step(0.1, r.X); take(r); r.T.step(0.1, r.X); { const q = r.T.view(r.X).at; Object.assign(r.d, { x: q.x, y: q.y, vx: 0, vy: 0, v: 0 }); Object.assign(r.X.me, { x: q.x, y: q.y, v: 0 }); } why = ''; for (let i = 0; i < 1400 && r.T.on; i++) { r.X.events = []; r.run.clock += 100; for (const e of r.T.step(0.1, r.X)) if (e.why) why = e.why; } assert.equal(why, 'beaten', 'a car that never leaves the line is beaten');
  // only in a free skate, and nothing it earns is a code
  const game = src('race/game.js'); assert.match(game, /const tour = ride && tale && window\.FBMissions/); assert.match(game, /if \(o\.free && window\.FBRide/); assert.doesNotMatch(src('race/missions.js') + src('race/errand.js'), /fetch\(|\/finish|reward/); for (const f of ['missions.js', 'errand.js']) assert.ok(src('race-routes.js').includes(`'/race/${f}'`) && game.includes(`'/${f}'`), f);
});

test('whoever drives themselves gets up and down both streets without crashing, whichever way they start', () => {
  for (const c of [phl, runs[0]]) { const make = errandIn(c); for (const [s0, off, way, back] of [[60, 3.2, 1, 0], [172, -3.2, 1, Math.PI], [1240, -3.2, -1, 0]]) { const g = make(), p = g.X.place(s0, off, way), d = D.start(g.W, g.F, g.F.near(p.x, p.y, 900)); Object.assign(d, { x: p.x, y: p.y, h: p.h + back, run: g.run }); let t = 0, hard = 0, s = s0; while (t < 110 && (way > 0 ? s < 1240 : s > 110)) { t += 1 / 30; g.run.clock += 1000 / 30; D.step(d, 1 / 30, D.auto(d, 20, way)); s = g.W.along({ x: d.x, y: d.y }).s; for (const e of d.events.splice(0)) if (e.dv > 5) hard++; } assert.ok(way > 0 ? s >= 1240 : s <= 110, `${c.id} from ${s0}: got to ${s.toFixed(0)} m in ${t.toFixed(0)} s`); assert.ok(hard <= 2, `${c.id} from ${s0}: ${hard} hard knocks`); } }
});

// ---------- the traffic ----------
const flowIn = (c, seed = 3, max = 20) => { const w = {}; vm.runInNewContext(src('race/streets.js'), { window: w }); if (!win.FBTraffic) vm.runInNewContext(src('race/traffic.js'), { window: win, console }); const k = town(c), P = k.course.pts, solids = [], list = []; for (let i = 6; i < P.length; i += 7) for (const sd of [1, -1]) { const p = P[i], x = p.x - p.ty * sd * 9.2, y = p.y + p.tx * sd * 9.2, a = Math.atan2(p.ty, p.tx) + (sd > 0 ? Math.PI : 0); if (k.real.cross.some(q => Math.abs(q[0] - p.i) < 3)) continue; solids.push(['car', x, y, a, 4.5, 1.84, 1.3]); list.push({ x, y, a, kind: ['sedan', 'hatch', 'mini'][i % 3], coat: 0xb9bcc0 }); }
  const W = k.world({ real: k.real, open: true, solids }), g = { W, F: D.fleet(W, list) }, T = win.FBTraffic.create(g.W, { net: w.FBStreets.net(k.real.roads, k.track.P, true), P: c.hill ? k.track.P.slice(0, 187) : k.track.P, loop: !c.hill, cross: k.real.cross, fleet: g.F, max, seed }); g.W.flow = T; const p = S.at(k.course, 400); let clock = 0;
  const me = { x: p.x, y: p.y, dir: Math.atan2(p.ty, p.tx), v: 0 }, run = (secs, things = () => [], each = () => {}) => { const seen = []; for (let t = 0; t < secs; t += 1 / 30) { clock += 1000 / 30; for (const e of T.step(1 / 30, { me, clock, things: things() })) seen.push(e.kind); each(t); } return seen; }; return { ...g, k, T, me, run, p }; };
const parts = (k, x, y) => { const C = Math.cos(k.h), Q = Math.sin(k.h), dx = x - k.x, dy = y - k.y; return Math.hypot(Math.max(0, Math.abs(dx * C + dy * Q) - k.K.L / 2), Math.max(0, Math.abs(-dx * Q + dy * C) - k.K.W / 2)); };
const touching = (a, b) => { for (const [q, w] of [[a, b], [b, a]]) for (const u of [-1, 0, 1]) for (const v of [-1, 1]) { const C = Math.cos(q.h), Q = Math.sin(q.h); if (parts(w, q.x + C * u * q.K.L / 2 - Q * v * q.K.W / 2, q.y + Q * u * q.K.L / 2 + C * v * q.K.W / 2) === 0) return true; } return false; };

test('the traffic keeps its lane, its distance and its speed, on the run and on the streets off it, and nobody drives into anybody', () => {
  for (const c of [phl, runs[0]]) for (const away of [false, true]) { const g = flowIn(c), { T, me } = g; if (away) { const L = T.lanes.filter(l => l.kind === 'grid' && l.len > 90)[20], q = L.at(40, {}); me.x = q.x; me.y = q.y; } let touched = 0, on = 0, n = 0, fast = 0, wrong = 0, kept = 0, hers = 0, sum = 0; const where = new Set();
    g.run(50, () => [], () => { const list = T.cars.filter(k => k.on); n++; on += list.length; for (let i = 0; i < list.length; i++) { const a = list[i]; sum += a.v / list.length; fast = Math.max(fast, a.v); where.add(a.lane.kind); if (a.lane.kind === 'main') hers++; if (a.lane.kind === 'main' && !a.turn && !a.sideTo && Math.abs(a.side) < 0.1 && Math.abs(a.ey) + Math.abs(a.ex) < 0.1) { const q = g.W.near(a.x, a.y); kept++; if (Math.abs(q.off + a.lane.way * T.LANE) > 0.6) wrong++; } for (let j = i + 1; j < list.length; j++) if (Math.hypot(a.x - list[j].x, a.y - list[j].y) < 13 && touching(a, list[j])) touched++; } });
    const name = `${c.id}${away ? ', off the run' : ''}`; assert.equal(touched, 0, name); assert.ok(away || (wrong / kept < 0.03 && hers / n > 6), `${name}: ${(hers / n).toFixed(1)} on her street, ${wrong} of ${kept} not on the right of it`); /* a bend is cut a little */ assert.ok(on / n > 12, `${name}: ${(on / n).toFixed(0)} cars about`); assert.ok(fast < win.FBTraffic.FAST * 1.2 && sum / n > 3, `${name}: ${(sum / n).toFixed(1)} m/s, ${fast.toFixed(1)} at most`); assert.ok(where.has('grid'), name); }
});

test('the lights: never green both ways, and nobody goes through a red one', () => {
  for (const c of [phl, runs[0]]) { const g = flowIn(c), { T } = g, seen = new Set(), before = new Map(); let red = 0, over = 0; g.run(200, () => [], () => { for (const q of T.crossings) { const a = T.lamp(q, 'main'), b = T.lamp(q, 'side'); seen.add(a + '/' + b); assert.ok(a === 'red' || b === 'red', 'one way or the other is held'); }
    for (const k of T.cars) { if (!k.on || k.turn || !k.lane.stops.length) { before.delete(k); continue; } const was = before.get(k), nose = k.u + k.K.L / 2; if (was && was.id === k.id && was.lane === k.lane && nose - was.nose < 3) for (const st of k.lane.stops) if (was.nose < st.u && nose >= st.u) { over++; if (T.lamp(st.c, st.axis) === 'red') red++; } before.set(k, { id: k.id, lane: k.lane, nose }); } });
    assert.ok(over > 60, `${c.id}: ${over} went over a line`); assert.equal(red, 0, `${c.id}: ${red} of them on red`); for (const v of ['green/red', 'amber/red', 'red/green', 'red/amber', 'red/red']) assert.ok(seen.has(v), `${c.id}: ${v}`); }
  // people wait at the kerb of a side street while its cars have the green
  const g = flowIn(phl), q = g.T.crossings.find(x => x.lanes.length), at = u => [q.x + q.ax * 13 - q.ay * u, q.y + q.ay * 13 + q.ax * u]; let held = 0, let_ = 0; for (let t = 0; t < 60; t++) { g.T.clock = t; g.T.cars.forEach(k => { k.on = false; }); if (g.T.hold(...at(-q.wide / 2 - 1), ...at(0))) held++; else let_++; assert.equal(g.T.hold(...at(0), ...at(0.5)), false, 'whoever is already in the road gets across'); } assert.ok(held > 8 && let_ > 8, `${held} held, ${let_} let go`);
});

test('stood in the road, she is never run over: they stop, sound the horn, and go round when there is room', () => {
  for (const c of [phl, runs[0]]) { let horns = 0, round = 0; for (const s of [420, 640]) { const g = flowIn(c), p = S.at(g.k.course, s), x = p.x + p.ty * 4.7, y = p.y - p.tx * 4.7; Object.assign(g.me, { x, y }); let least = 99; const seen = g.run(110, () => [{ x, y, h: 0, l: 0.55, w: 0.45, vx: 0, vy: 0, me: true }], () => { for (const k of g.T.cars) if (k.on) { least = Math.min(least, parts(k, x, y)); if (k.sideTo && Math.hypot(k.x - x, k.y - y) < 14) round++; } }); assert.ok(least > 0.7, `${c.id} at ${s}: ${least.toFixed(2)} m from her`); horns += seen.filter(e => e === 'horn').length; } assert.ok(horns > 0, `${c.id}: not a horn`); assert.ok(round > 0, `${c.id}: nobody went round`); }
});

test('a car in the traffic is a car: run into, it is knocked and takes some of the blow, and she is thrown by one she steps in front of', () => {
  const g = flowIn(phl), { T, W, F } = g; let k = null; for (let i = 0; i < 40 && !k; i++) { g.run(0.5); k = T.cars.find(q => q.on && !q.turn && q.v > 7 && q.K.L < 5 && Math.hypot(q.x - g.me.x, q.y - g.me.y) < 55); } assert.ok(k); const d = D.start(W, F, F.cars.find(q => !q.flow && !q.gone)), C = Math.cos(k.h), Q = Math.sin(k.h); Object.assign(d, { x: k.x - C * 8, y: k.y - Q * 8, h: k.h, vx: C * 22, vy: Q * 22 }); const id = k.id, hits = [], v0 = k.v; let most = 0;
  const seen = g.run(8, () => [{ x: d.x, y: d.y, h: d.h, l: 2.36, w: 0.95, vx: d.vx, vy: d.vy, me: true, wide: true }], () => { D.step(d, 1 / 30, { b: 0.4 }); hits.push(...d.events.splice(0).filter(e => e.kind === 'car')); if (k.loose) most = Math.max(most, Math.hypot(k.loose.vx, k.loose.vy)); }); assert.ok(hits.length && hits[0].dv > 4, 'she feels it'); assert.ok(most > v0 + 2, `sent on at ${most.toFixed(1)} m/s`); assert.ok(seen.includes('hit')); assert.ok(k.id !== id || (!k.loose && (k.dead || k.v >= 0)), 'and it comes to rest, or drives on'); D.leave(d);
  // on the board: it comes at her across her way, and she goes down and with it
  const met = v => { let b, far = 0; const run = lot(w => { b = w.box(-9, 0, 0, 4.7, 1.9, 1.4, { kind: 'car', ride: false, lips: 'none' }); }), W3 = run.world, seen = []; run.go = true; Object.assign(run.me, { x: 0, y: 0, v: 0.4, dir: Math.PI / 2 }); for (let t = 0; t < 2.5; t += 1 / 60) { W3.set(b, b.x + v / 60, 0, 0); b.vx = v; b.vy = 0; M.step(run, 1 / 60, { y: -1 }); seen.push(...run.events.splice(0)); far = Math.max(far, run.me.x); } return { seen, far }; }; const hit = met(10); assert.ok(hit.seen.some(e => e.kind === 'struck' && e.v > 8) && hit.seen.some(e => e.kind === 'bail'), 'she goes down'); assert.ok(hit.far > 1.5, `and the way it was going: ${hit.far.toFixed(1)} m`); assert.ok(!met(2).seen.some(e => e.kind === 'bail'), 'one that is only rolling just moves her along');
});

test('every street has cars at the kerb, trees and lamps, none of them in the way, and the traffic is only in a free skate', () => {
  const w = {}; vm.runInNewContext(src('race/streets.js'), { window: w }); for (const [c, cars, trees, lamps] of [[phl, 2500, 1200, 500], [runs[0], 1000, 500, 200]]) { const k = town(c), N = w.FBStreets.net(k.real.roads, k.track.P, true), W = k.world({ real: k.real, open: true }), f = N.furnish({ built: (x, y) => D.blocked(W, x, y, null, 0.2), leafy: 0.6 }), g = N.furnish({ built: (x, y) => D.blocked(W, x, y, null, 0.2), leafy: 0.6 }); assert.equal(JSON.stringify(f), JSON.stringify(g), 'the same every time'); assert.ok(f.cars.length > cars && f.trees.length > trees && f.lamps.length > lamps, `${c.id}: ${[f.cars.length, f.trees.length, f.lamps.length]}`);
    for (const [what, list, least] of [['car', f.cars, 1.7], ['tree', f.trees, 3], ['lamp', f.lamps, 3]]) { let bad = 0; for (const q of list) if (N.near(q[0], q[1]).d < least) bad++; assert.ok(bad / list.length < 0.01, `${c.id}: ${bad} of ${list.length} ${what}s stand in the middle of a street`); } }
  const g = src('race/game.js'); assert.match(g, /if \(o\.free && window\.FBRide/); assert.match(g, /const flow = ride && window\.FBTraffic/); for (const f of ['traffic.js', 'flow.js']) assert.ok(src('race-routes.js').includes(`'/race/${f}'`) && g.includes(`'/${f}'`), f);
});

// ---------- trouble, and the patrol ----------
if (!win.FBStreets) vm.runInNewContext(src('race/streets.js'), { window: win }); vm.runInNewContext(src('race/heat.js'), { window: win }); const HT = win.FBHeat;
const chaseIn = (c, seed) => { const g = errandIn(c)({}), k = town(c), net = win.FBStreets.net(k.real.roads, k.track.P, true), W = k.world({ real: k.real, open: true, solids: g.F.cars.map(q => ['car', q.x, q.y, q.a, 4.5, 1.84, 1.3]) }), F = D.fleet(W, g.F.cars.map(q => ({ x: q.x, y: q.y, a: q.a, kind: q.kind, coat: q.coat }))), me = { x: 0, y: 0, dir: 0, v: 0 };
  const H = HT.create(W, { net, fleet: F, most: 2, seed }), X = { me, driven: { v: 0 }, calm: false, score: 4000, keep: null, events: [], clear: (a, b, x, y) => win.FBRoam.clear(W, a, b, x, y) }, at = S.at(k.course, 400); me.x = at.x - at.ty * -2; me.y = at.y + at.tx * -2; me.dir = Math.atan2(at.ty, at.tx); return { W, F, H, X, me, net, k, cars0: F.cars.map(q => [q.x, q.y, q.coat].join()) }; };
const bump = (dv = 8) => ({ kind: 'bump', dv, what: 'car', other: {} });
for (const c of [phl, runs[0]]) test(`the patrol in ${c.city || c.id}: it comes by the streets, tails her, pulls her over if she stops, and is lost if she gets out of sight`, () => {
  // stopped where she is: it finds its way to her and she is given a ticket, from wherever it was sent
  const took = []; for (const seed of [3, 11, 29, 47]) { const { H, X, me, W } = chaseIn(c, seed), heard = []; X.events = [bump(), bump(), bump(), bump()]; let t = 0, end = null; for (; t < 100 && !end; t += 1 / 30) { const e = H.step(1 / 30, X); heard.push(...e); for (const d of H.cars) { assert.ok([d.x, d.y, d.v, d.h].every(Number.isFinite) && d.v < 45); if (t < 0.1) { const far = Math.hypot(d.x - me.x, d.y - me.y); assert.ok(far > 80 && far < 215, `sent from ${far.toFixed(0)} m off`); assert.ok(win.FBRoam.clear(W, me.x, me.y, d.x, d.y) < 0.98 || far > 80); } } end = heard.find(q => q.kind === 'fined' || q.kind === 'lost'); }
    assert.equal(heard[0].kind, 'called'); assert.ok(end, `seed ${seed}: never got to her: ${H.cars.map(d => Math.hypot(d.x - me.x, d.y - me.y).toFixed(0) + ' m off')}`); assert.equal(end.kind, 'fined'); assert.equal(end.fine, 400); took.push(t); assert.equal(H.on, false); assert.equal(H.trouble, 0); }
  assert.ok(Math.max(...took) < 75, `took ${took.map(t => t.toFixed(0))} s`);
  // driven off at a fair pace along the streets, it keeps her in sight most of the way
  { const { H, X, me, net } = chaseIn(c, 5); X.events = [bump(), bump(), bump(), bump()]; let t = 0, saw = 0, n = 0, way = [], s = 77; const r = () => (s = s * 16807 % 2147483647) / 2147483647; for (; t < 70; t += 1 / 30) { if (t > 12) { while (!way.length) { const q = net.nodes[Math.floor(r() * net.nodes.length)]; if (Math.hypot(q.x - me.x, q.y - me.y) > 150) way = net.way(me, q).pts.slice(1); } me.v = 11; let go = 11 / 30; while (go > 0 && way.length) { const [x, y] = way[0], L = Math.hypot(x - me.x, y - me.y); if (L > 0.01) me.dir = Math.atan2(y - me.y, x - me.x); if (L <= go) { me.x = x; me.y = y; way.shift(); go -= L; } else { me.x += (x - me.x) / L * go; me.y += (y - me.y) / L * go; go = 0; } } } else me.v = 3; H.step(1 / 30, X); if (t > 30 && H.on) { n++; if (H.unseen === 0) saw++; } } assert.ok(n > 300 && saw / n > 0.55, `in sight ${(saw / Math.max(1, n) * 100).toFixed(0)}% of ${n}`); }
  // out of sight and staying there: a few seconds, and they have lost her; the cars go back where they came from
  { const g = chaseIn(c, 8), { H, X, me, F } = g; X.events = [bump(), bump(), bump(), bump()]; let t = 0; for (; t < 40 && !(t > 9 && H.cars[0].sees); t += 1 / 30) { me.v = 4; H.step(1 / 30, X); } X.clear = () => 0.2; me.x += 260; me.y += 190; const out = []; let hid = 0; for (const till = t + 45; t < till; t += 1 / 30) { out.push(...H.step(1 / 30, X)); if (H.on) hid += 1 / 30; } const lost = out.find(e => e.kind === 'lost'); assert.ok(lost && lost.pts >= 600 && lost.pts <= 3000); assert.ok(hid > HT.HIDE - 1 && hid < 30, `${hid.toFixed(1)} s`); H.stop(); assert.equal(H.cars.length, 0); assert.deepEqual(F.cars.map(q => [q.x, q.y, q.coat].join()), g.cars0); assert.ok(F.cars.every(q => !q.gone && !q.driver)); }
});
test('trouble: a brush is nothing, behaving clears it, a lot brings a second car, and nothing on the board or in a mission counts', () => {
  assert.equal(HT.worth({ kind: 'bump', dv: 9, what: 'wall' }), 0, 'a wall minds nobody'); assert.ok(HT.worth(bump(12)) > HT.worth(bump(3)) && HT.worth(bump(3)) < HT.SENT / 3); const at = (events, set = {}) => { const g = chaseIn(phl, 4); Object.assign(g.X, set); g.X.events = events; return { ...g, out: g.H.step(1 / 30, g.X) }; };
  assert.equal(at([bump(2)]).out.length, 0); assert.equal(at([bump(), bump(), bump()], { driven: null }).out.length, 0, 'on the board she is nobody’s problem'); assert.equal(at([bump(), bump(), bump(), bump()], { calm: true }).out.length, 0);
  const a = at([bump(), bump()]), was = a.H.trouble; assert.ok(was > 0.4 && was < 1 && !a.H.on); for (let i = 0; i < 30 * 20; i++) a.H.step(1 / 30, a.X); assert.equal(a.H.trouble, 0);
  const b = at(Array.from({ length: 4 }, () => bump())); assert.equal(b.out[0].kind, 'called'); assert.equal(b.H.level, 1); let more = 0; for (let i = 0; i < 30 * 8; i++) { b.me.v = 6; b.X.events = i === 60 ? Array.from({ length: 6 }, () => bump(14)) : []; more += b.H.step(1 / 30, b.X).filter(e => e.kind === 'more').length; } assert.equal(more, 1); assert.equal(b.H.level, 2); b.X.calm = true; b.H.step(1 / 30, b.X); assert.equal(b.H.on, false, 'somebody rings, and it is let go');
  // only in the free city, and it earns nothing but points; the car is nobody's real one
  const game = src('race/game.js'); assert.match(game, /const heat = ride && streets/); assert.match(game, /HX\.calm = Boolean\(tour && tour\.on\)/); assert.doesNotMatch(src('race/patrol.js'), /POLICE|SFPD|PPD/); assert.match(src('race/sound.js'), /siren\(r\)/);
});

test('the free city has weather of its own: every kind can be drawn, none comes twice running, rain is rare, and the prize run keeps its golden hour', () => {
  const w = {}; vm.runInNewContext(src('race/storm.js'), { window: w }); const St = w.FBStorm; let seed = 5; const r = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  for (const foggy of [false, true]) { const n = {}; let last = null; for (let i = 0; i < 4000; i++) { const k = St.outing(last, foggy, r()); assert.notEqual(k, last); n[k] = (n[k] || 0) + 1; last = k; } assert.ok(n.rain / 4000 < 0.13, `rain ${n.rain}`); assert.equal(Boolean(n.fog), foggy); assert.equal(Boolean(n.overcast), !foggy); for (const k of ['golden', 'clear', 'dusk']) assert.ok(n[k] > 500, k); }
  for (const c of [phl, runs[0]]) for (const k of [...Object.keys(St.ROAM), 'storm']) { const before = JSON.stringify(c.theme), t = St.roam(k, c.theme, 40, c.skate.sun); assert.equal(Boolean(t.night), k === 'dusk' || k === 'storm', k); assert.equal(Boolean(t.wet), k === 'rain' || k === 'storm', k); assert.ok(t.sun.length === 2 && t.sun.every(Number.isFinite) && t.exposure > 0.5 && t.fill > 0, k); if (t.photoSky) assert.ok(existsSync(new URL(`../src/race/real/sky-${t.photoSky}.jpg`, import.meta.url)), k); assert.equal(JSON.stringify(c.theme), before); }
  const game = src('race/game.js'); assert.match(game, /const sky = o\.free \? .*: 'golden';/, 'only a free skate has weather'); assert.match(game, /film: true/); assert.doesNotMatch(game, /window\.FBChart && !dark/, 'the map is there at dusk too');
  // the lamps light the whole city, hills and all; and a material kept from one run to the next is not told it has the light when it is only a copy of one that has
  assert.match(src('race/city.js'), /lamps: \[\.\.\.lamps, \.\.\.\(more/); assert.match(src('race/storm.js'), /uHilly > 0\.5/); assert.doesNotMatch(src('race/storm.js'), /userData\.fbLit/);
  // two changes to one material must not use one name for two things (the park's own was a vec2)
  assert.doesNotMatch(src('race/park.js'), /vFbP/); const look = src('race/look.js'); assert.match(look, /uniforms\.uTime\) sky\.material/); assert.match(look, /initTexture\(pic\)/);
});
test('a car driven off takes its shade with it, and every street of the free city is laid like the run’s own', () => {
  assert.match(src('race/parked.js'), /userData\.one = true/); assert.match(src('race/city.js'), /!m\.isInstancedMesh \|\| m\.userData\.one/); assert.match(src('race/look.js'), /stage\.laid = \{ tar: tarMat, pave/); assert.match(src('race/city.js'), /opts\.net && opts\.stage && opts\.stage\.laid/);
});
test('her clothes crease where she bends, and what is said never covers the score or the map', () => {
  const gear = src('race/gear.js'); assert.match(gear, /function cloth\(T, mesh/); assert.match(src('race/skate.js'), /suit\.set\(\{ wind:.*left: knees\[0\], right: knees\[1\], t \}\)/); assert.match(src('race/player.js'), /FBGear\.cloth\(T, n/);
  const css = src('race/game.css'); assert.match(css, /\.fbr-skate:not\(\.soccer\) :is\(\.fbr-msg,\.fbr-ring\)\{left:var\(--l\);right:calc\(var\(--r\) \+ 98px\);top:var\(--col\)\}/); assert.match(css, /:has\(\.fbr-msg\.on\).*:is\(\.fbr-where,\.fbr-call,\.fbr-combo,\.fbr-job\)\{opacity:0\}/);
});

test('a spin ends with the board running straight, and she leans into a turn with her hands swinging after it', async () => {
  // every way of coming down that is not a fall: square to the way she is going within half a second, and nothing of the turn left over
  for (const held of [0.2, 0.3, 0.4, 0.5, 0.62, 0.75]) for (const s of [-1, 1]) { const run = lot(), me = run.me; run.go = true; let down = null, worst = 0; for (let t = 0; t < 4; t += 1 / 60) { M.step(run, 1 / 60, { y: 0.4, ollie: t > 0.2 && t < 0.9, x: t > 0.95 && t < 0.95 + held ? s : 0 }); run.events.length = 0; if (t > 1.2 && down == null && me.mode === 'ride') down = t; if (down != null) { assert.equal(me.spin, 0); if (t > down + 0.5) worst = Math.max(worst, Math.abs(me.slip)); } } assert.ok(down && run.bails === 0, `held ${held}`); assert.ok(worst < 0.05, `held ${held}: ${(worst * 57.3).toFixed(0)}° across`); }
  // the figure: put in a hard turn each way, her head and the board are over on the inside of it, and the hands do not jump
  const T = await import('three'), pen = () => new Proxy({}, { get: (t, k) => k === 'measureText' ? () => ({ width: 100 }) : /ImageData$/.test(String(k)) && k !== 'putImageData' ? (a, b, w, h) => ({ data: new Uint8ClampedArray((w || a) * (h || b) * 4) }) : /Gradient/.test(String(k)) ? () => ({ addColorStop() {} }) : t[k] ?? (() => {}), set: (t, k, v) => { t[k] = v; return true; } }), w = {}, doc = { createElement: () => ({ width: 1, height: 1, style: {}, getContext: pen }) };
  for (const f of ['gear', 'skate']) new Function('window', 'document', src(`race/${f}.js`))(w, doc); const scene = new T.Scene(), sk = w.FBSkate.skater(T, scene, {}), deck = sk.root.children[0], body = sk.root.children[1], head = body.children.find(m => m.geometry.type === 'SphereGeometry'), at = new T.Vector3();
  for (const x of [1, -1]) { const run = lot(), me = run.me; run.go = true; let far = 0, was = null; for (let t = 0; t < 1.5; t += 1 / 60) { M.step(run, 1 / 60, { y: 0.5, x: t > 0.5 ? x : 0 }); sk.pose(me, 1 / 60, t, { x: 0, y: 0, h: 0, z: 0, pitch: 0 }); sk.root.updateMatrixWorld(true); const hands = body.children.filter(m => m.geometry.type === 'SphereGeometry').slice(-2).map(m => m.position.clone()); if (was && t > 0.3) hands.forEach((p, i) => { far = Math.max(far, p.distanceTo(was[i])); }); was = hands; }
    head.getWorldPosition(at); assert.ok(at.y * -x > 0.1, `turning ${x > 0 ? 'right' : 'left'}, her head is ${at.y.toFixed(2)} m to the left`); assert.ok(deck.rotation.x * x > 0.1, 'and the board is tipped the same way'); assert.ok(far < 0.07, `a hand went ${(far * 100).toFixed(0)} cm in one frame`); }
});

test('a phone that runs short of memory: the run comes back by itself, drawn more simply, or the player is told what to do', () => {
  const g = src('race/game.js'), look = src('race/look.js'), css = src('race/game.css');
  assert.match(g, /const startRace = \(c, o\) => \{ begin\('race', c\.id\); return surely\(buildRace\)\(c, o\); \}, startSkate = .*surely\(buildSkate\)\(c, o\)/); assert.match(g, /catch \(e\) \{ if \(!dark\(\)\) throw e; return trouble\(/, 'a run half built with no picture is not left there'); assert.equal((g.match(/await shown\(look\)/g) || []).length, 2);
  assert.match(g, /level: bare \? 0 : Math\.max\(1, Math\.min\(\(level \?\? 3\) - 1/, 'never again at the detail that was too much'); assert.match(g, /const more = n < 4/); assert.match(g, /if \(mending \|\| M\.probe\) \{ const r = await look\.probe\(note\)/, 'after a loss, everything is tried a thing at a time'); assert.match(g, /if \(M\.skip\.length\) look\.hide\(M\.skip\)/); assert.match(look, /async probe\(/); assert.match(look, /gl\.getError\(\) === 0x9242/); assert.match(look, /antialias: !o\.bare/); assert.match(g, /'What happened: ' \+ why/); assert.match(g, /Close this tab, then open the Arcade in a new one/); assert.match(css, /\.fbr-off\{/);
  assert.match(look, /get lost\(\) \{ return lost \|\| \(lost = renderer\.getContext\(\)\.isContextLost\(\)\)/); assert.match(look, /async send\(/); assert.match(look, /for \(const c of window\.FBLook\.drawn\) c\.width = c\.height = 0/, 'what a run drew for itself goes with it');
});

test('how runs go on people\'s devices is counted by the day, with nothing about who', async () => {
  const { healthOf, deviceOf, HEALTH } = await import('../src/race.js');
  assert.equal(deviceOf('Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) CriOS/131'), 'iPhone'); assert.equal(deviceOf('Mozilla/5.0 (Linux; Android 15; Pixel 9)'), 'Android'); assert.equal(deviceOf('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)'), 'Computer'); assert.equal(deviceOf(), 'Computer');
  const row = (city, kind, device, event, n) => ({ city, kind, device, event, n }), h = healthOf([row('tokyo', 'race', 'iPhone', 'began', 20), row('tokyo', 'race', 'iPhone', 'stopped', 4), row('tokyo', 'race', 'iPhone', 'back', 3), row('tokyo', 'race', 'iPhone', 'closed', 1), row('paris', 'race', 'Computer', 'began', 80), row('paris', 'race', 'Computer', 'nonsense', 9)]);
  assert.equal(h.began, 100); assert.equal(h.lost, 5); assert.equal(h.rate, 0.05); assert.equal(h.back, 3); assert.deepEqual(h.cities.map(c => [c.city, c.rate]), [['tokyo', 0.25], ['paris', 0]]); assert.equal(h.devices[0].device, 'iPhone'); assert.equal(healthOf([]).rate, null);
  const g = src('race/game.js'), sent = /const tally = .*?;\s*\}?;/s.exec(g)[0]; assert.match(sent, /JSON\.stringify\(\{ event, kind, city, note \}\)/); assert.doesNotMatch(sent, /customer/); for (const e of HEALTH) assert.match(g, new RegExp(`tally\\('${e}'`), e);
  assert.match(src('db.js'), /create table if not exists race_health \([^;]*primary key \(day, kind, city, device, event\)/); assert.match(src('admin.html'), /pfArcade\(d\.arcade,d\.days\)/);
});

test('a phone keeps one copy of a picture the game drew: the page\'s copy is let go once the graphics chip has it', () => {
  const l = src('race/look.js'), g = src('race/game.js');
  assert.match(l, /if \(thin && now - leanAt > 5000\)/, 'only on a phone, and not every frame');
  assert.match(l, /t\.userData\.kept \|\| t\.userData\.live/, 'never one shared between runs, or redrawn in play');
  assert.match(l, /now - was\.at < 12000/, 'and only after it has stood unchanged');
  assert.match(l, /c\.width = c\.height = 1;/, 'a dot, not nothing: drawing from it still works');
  assert.match(l, /leaned\.missed\+\+/, 'a late redraw is counted, and the picture is live from then on');
  for (const f of ['race/cabin.js', 'race/trackside.js']) assert.match(src(f), /userData\.live = true/, f);
  assert.match(g, /closed the game to free memory\. Closing other tabs and apps helps\./, 'a first closed page lowers nothing');
  assert.match(g, /\[kind \? store\.get\('fbrace\.lighter-' \+ kind, null\) : null, 1\]/, 'and a closed page counts for a day, not a week');
});

// ---- streaming (race/stream.js): fakes of what three.js gives it ----
const streamKit = () => {
  const w = {}; new Function('window', src('race/stream.js'))(w);
  const pic = (o = {}) => ({ isTexture: true, image: { width: 512, height: 512, data: new Uint8Array(4) }, userData: {}, gone: 0, dispose() { this.gone++; }, ...o });
  const geo = r => ({ attributes: { position: { array: new Float32Array(300) } }, index: null, boundingSphere: { center: { x: 0, y: 0, z: 0 }, radius: r }, gone: 0, dispose() { this.gone++; } });
  const mesh = (x, y, r, o = {}) => ({ isMesh: true, isObject3D: true, userData: {}, visible: true, frustumCulled: true, geometry: o.geometry || geo(r), material: o.material || { map: o.map || pic(), dispose() {} }, matrixWorld: { elements: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, 0, 1] }, layers: { mask: 1 }, parent: null, traverse(f) { f(this); }, ...o.more });
  const scene = list => ({ list, traverse(f) { for (const m of this.list) m.traverse(f); }, add(m) { m.parent = this; this.list.push(m); }, remove(m) { m.parent = null; this.list.splice(this.list.indexOf(m), 1); } });
  return { S: w.FBStream, pic, geo, mesh, scene };
};

test('streaming: a thing is drawn while it is large enough on the screen to be seen, and never flickers at the edge', () => {
  const { S, mesh, scene } = streamKit();
  assert.equal(S.reach(1, 1150, 4), 287.5, 'a thing a metre in radius is 4 pixels in radius at 287 m'); assert.equal(S.reach(0.1, 1150, 4), 90, 'nothing within 90 m is left out');
  assert.equal(S.step(true, 300, 287.5), true, 'already drawn: kept a little past where it came in'); assert.equal(S.step(false, 300, 287.5), false); assert.equal(S.step(true, 287.5 * S.SLACK + 1, 287.5), false);
  const near = mesh(50, 0, 0.5), far = mesh(900, 0, 0.5), tower = mesh(3000, 0, 60), sc = scene([near, far, tower]), st = S.create({ scene: sc, f: 1150 });
  assert.equal(st.take(sc), 2, 'something 60 m in radius is seen from anywhere: it is not streamed'); st.settle({ x: 0, y: 0, z: 0 });
  assert.equal(near.layers.mask, 1); assert.equal(far.layers.mask, 0, 'far and small: on no layer, so nothing draws it'); assert.equal(far.visible, true, "the game's own say over it is not touched"); assert.equal(st.stats.cold, 1);
  far.layers.mask |= 4; /* the game puts it in the wet road's reflection while it is away */ st.settle({ x: 860, y: 0, z: 0 }); assert.equal(far.layers.mask, 5, 'back on the layers it had, and the one it was given'); assert.equal(near.layers.mask, 0);
  st.on = false; assert.equal(near.layers.mask, 1, 'turned off: everything is drawn'); st.settle({ x: 5000, y: 0, z: 0 }); assert.equal(near.layers.mask, 1);
});

test('streaming: a shape or a file picture leaves the graphics chip when nothing near uses it, and only if the page can send it again', () => {
  const { S, pic, geo, mesh, scene } = streamKit();
  const shared = geo(0.5), map = pic(), dot = pic({ image: { width: 1, height: 1, getContext() {} } }), a = mesh(900, 0, 0.5, { map }), b = mesh(905, 0, 0.5, { geometry: shared, map: dot }), c = mesh(3000, 0, 60, { geometry: shared, more: { userData: { always: true } } }); // the game says this one is always drawn
  const sc = scene([a, b, c]), st = S.create({ scene: sc, f: 1150, wait: 10000 }); st.take(sc); st.settle({ x: 0, y: 0, z: 0 }); assert.equal(st.stats.cold, 2);
  st.tick({ x: 0, y: 0, z: 0 }, 2000); assert.equal(a.geometry.gone, 0, 'not at once: it may be turned back to');
  st.tick({ x: 0, y: 0, z: 0 }, 2e6); assert.equal(a.geometry.gone, 1); assert.equal(map.gone, 1); assert.ok(st.stats.away > 0);
  assert.equal(shared.gone, 0, 'a shape the tower also uses stays'); assert.equal(dot.gone, 0, 'a drawn picture whose page copy was let go (look.js) stays: there is nothing to send it from');
  const held = st.stats.held; st.settle({ x: 900, y: 0, z: 0 }); assert.equal(a.layers.mask, 1); assert.equal(st.stats.away, 0, 'come back to: counted as on the chip again'); assert.ok(st.stats.held > held); assert.ok(st.stats.sent > 0);
  assert.equal(S.back(pic({ isCompressedTexture: true, mipmaps: [{ data: null }] })), false); assert.equal(S.back(pic({ isCompressedTexture: true, mipmaps: [{ data: new Uint8Array(8) }] })), true);
});

test('streaming: what the game moves about looks after itself, a phone has a budget, and a place can be built on arriving and taken apart on leaving', async () => {
  const { S, mesh, scene } = streamKit();
  const pool = mesh(900, 0, 0.5, { more: { isInstancedMesh: true, count: 4, instanceMatrix: { version: 1 }, boundingSphere: null, computeBoundingSphere() { this.boundingSphere = { center: { x: 0, y: 0, z: 0 }, radius: 0.5 }; } } }), sc = scene([pool]), st = S.create({ scene: sc, f: 1150 });
  st.take(sc); st.settle({ x: 0, y: 0, z: 0 }); assert.equal(pool.layers.mask, 0); pool.instanceMatrix.version = 2; st.tick({ x: 0, y: 0, z: 0 }, 100); assert.equal(pool.layers.mask, 1, 'its instances were moved: it is no longer streamed'); st.settle({ x: 0, y: 0, z: 0 }); assert.equal(pool.layers.mask, 1);
  const many = Array.from({ length: 40 }, (_, i) => mesh(20 + i, 0, 0.5)), sc2 = scene(many), tight = S.create({ scene: sc2, f: 1150, budget: 1000 }); tight.take(sc2); tight.settle({ x: 0, y: 0, z: 0 }); for (let t = 1; t < 30; t++) tight.tick({ x: 0, y: 0, z: 0 }, t * 1100);
  assert.equal(tight.stats.scale, 2, 'over the budget: the draw distance is drawn in, and no farther than by half'); assert.equal(S.create({ scene: sc2, f: 1150 }).stats.scale, 1, 'no budget: never');
  const sc3 = scene([]), z = S.create({ scene: sc3, f: 1150 }); let made = 0, dropped = 0; const thing = mesh(500, 0, 2); z.zone({ name: 'bar', at: [500, 0], reach: 150, make: async () => { made++; return { add: [thing], drop() { dropped++; } }; } });
  z.tick({ x: 0, y: 0, z: 0 }, 2000); await new Promise(r => setTimeout(r, 5)); assert.equal(made, 0, 'not built while the player is far');
  z.tick({ x: 400, y: 0, z: 0 }, 4000); await new Promise(r => setTimeout(r, 5)); assert.equal(made, 1); assert.equal(sc3.list.length, 1); assert.equal(z.stats.zonesIn, 1); assert.equal(z.stats.things, 1, 'and what it is made of is streamed like everything else');
  z.tick({ x: 380, y: 0, z: 0 }, 6000); assert.equal(made, 1, 'once');
  z.tick({ x: 0, y: 0, z: 0 }, 8000); assert.equal(dropped, 1); assert.equal(sc3.list.length, 0); assert.equal(thing.geometry.gone, 1, 'taken apart: off the chip and out of the scene'); assert.equal(z.stats.zonesIn, 0); assert.equal(z.stats.things, 0);
});

test('streaming is wired in: the engine is served and loaded, told where the run begins, and far things are not sent to the chip before the lights', () => {
  const l = src('race/look.js'), g = src('race/game.js'); assert.match(src('race-routes.js'), /'\/race\/stream\.js'/); assert.match(g, /'\/stream\.js', '\/look\.js'/);
  assert.match(l, /window\.FBStream && !o\.bare \? window\.FBStream\.create\(/); assert.match(l, /stream\.tick\(camera\.position, now, lens\(camera\)\)/); assert.match(l, /stream\.take\(scene\); if \(focus\) stream\.settle\(focus/);
  assert.match(l, /if \(x\.layers\.mask === 0\) return;/, 'send: far things wait'); assert.match(l, /getItem\('fbrace\.stream'\) === 'false'/, 'and it can be turned off to compare');
  assert.match(g, /look\.follow\(player\.x, player\.y\);[^\n]*\n\s*await shown\(look\)/); assert.match(g, /look\.follow\(run\.me\.x, run\.me\.y, run\.me\.z \|\| 0\);[^\n]*\n\s*await shown\(look\)/);
});

test('a file picture that lives for one run keeps only its smallest sizes in the page, and comes back whole when the chip loses its copy', async () => {
  const w = {}; new Function('window', src('race/pictures.js'))(w); const P = w.FBPictures; w.FBPictures = P;
  const make = () => ({ isCompressedTexture: true, image: { width: 1024, height: 1024 }, userData: {}, gone: 0, dispose() { this.gone++; }, mipmaps: Array.from({ length: 11 }, (_, i) => ({ width: 1024 >> i, height: 1024 >> i, data: new Uint8Array(Math.max(16, (1024 >> i) ** 2)) })) });
  let loads = 0; P.ready({}, '', { loadAsync: async () => { loads++; return make(); }, dispose() {} });
  const kept = await P.colour('real/fans.ktx2', { lasting: true }); assert.equal(P.owns(kept), false); assert.equal(P.spare(kept), 0, 'one a module keeps for the next run is never let go');
  const t = await P.colour('real/bar-brick.ktx2'); assert.equal(P.owns(t), true); const n = P.spare(t);
  assert.equal(n, 1024 ** 2 + 512 ** 2 + 256 ** 2 + 128 ** 2, 'everything larger than 64 dots'); assert.equal(t.mipmaps[0].width, 64); assert.equal(t.image.width, 64, 'and it says so, so it can still be sent as it stands'); assert.ok(t.mipmaps.every(m => m.data), 'never a picture with nothing in it');
  assert.equal(P.spare(t), 0, 'once'); assert.equal(typeof t.onUpdate, 'function');
  t.onUpdate(); t.onUpdate(); await new Promise(r => setTimeout(r, 5)); /* the chip lost it and was sent the small one */ assert.equal(loads, 3, 'fetched again, once'); assert.equal(t.mipmaps[0].width, 1024); assert.equal(t.image.width, 1024); assert.equal(t.userData.spared, null); assert.equal(t.gone, 2, 'the small copy on the chip is dropped, so the whole one is sent at the next frame');
  t.onUpdate(); await new Promise(r => setTimeout(r, 5)); assert.equal(loads, 3, 'the whole one going up asks for nothing');
  const l = src('race/look.js'); assert.match(l, /if \(e\.size !== 1\) continue;/, 'a picture used under two settings is left alone'); assert.match(l, /!F\.owns\(t\)/);
  for (const [f, re] of [['race/street.js', /\.ktx2', \{ lasting: true \}\)/], ['race/street.js', /street\.glb', \{ lasting: true \}\)/], ['race/trackside.js', /\.ktx2', \{ lasting: true \}\)/], ['race/player.js', /crew-\$\{who\}\.glb`, \{ lasting: true \}\)/]]) assert.match(src(f), re, f + ' keeps what it loads for later runs');
  assert.match(src('race/stream.js'), /userData\.spared\) return true;/, 'and a far place may drop the chip copy of such a picture');
});

test('streaming: a thing with a lighter form is drawn whole while it is large, light while it is small, and not at all when it is too small to see', () => {
  const { S, mesh, scene } = streamKit(); const light = { layers: { mask: 0 }, userData: { standIn: true } }, man = mesh(0, 0, 1, { more: { userData: { far: light } } }), sc = scene([man]), st = S.create({ scene: sc, f: 1150 });
  assert.equal(st.take(sc), 1); const at = d => st.settle({ x: d + 1, y: 0, z: 0 }), swap = 1150 * 1.8 / S.TALL; assert.equal(Math.round(swap), 23, 'under 90 pixels tall: 23 m away on a phone');
  at(10); assert.deepEqual([man.layers.mask, light.layers.mask], [1, 0], 'near: the whole figure'); at(40); assert.deepEqual([man.layers.mask, light.layers.mask], [0, 1], 'small: its lighter form, in its place'); assert.equal(st.stats.light, 1);
  man.layers.mask |= 0; at(25); assert.deepEqual([man.layers.mask, light.layers.mask], [0, 1], 'coming back, it stays light a little nearer than it went: no flicker at the edge'); at(20); assert.deepEqual([man.layers.mask, light.layers.mask], [1, 0]); assert.equal(st.stats.light, 0);
  at(2000); assert.deepEqual([man.layers.mask, light.layers.mask], [0, 0], 'too small to see: neither'); at(40); assert.deepEqual([man.layers.mask, light.layers.mask], [0, 1]);
  st.on = false; assert.deepEqual([man.layers.mask, light.layers.mask], [1, 0], 'turned off: always whole'); assert.equal(st.stats.light, 0);
  const late = mesh(5, 0, 1), st2 = S.create({ scene: sc, f: 1150 }); st2.take(sc); sc.add(late); st2.tick({ x: 0, y: 0, z: 0 }, 5000); assert.equal(st2.stats.things, 2, 'what is added after the run has begun is taken in hand too: people arrive late');
});

test('a figure has a lighter form on the same bones and in the same clothes, and the renderer is told where the figure is', async () => {
  const T = await import('three'), SK = await import('three/examples/jsm/utils/SkeletonUtils.js'), { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
  const b = readFileSync(new URL('../src/race/real/skater.glb', import.meta.url)), n = b.readUInt32LE(12), j = JSON.parse(b.subarray(20, 20 + n)); for (const k of ['images', 'textures', 'samplers']) delete j[k]; j.materials = j.materials.map(m => ({ name: m.name })); for (const k of ['extensionsUsed', 'extensionsRequired']) j[k] = (j[k] || []).filter(e => e === 'KHR_mesh_quantization');
  let s = Buffer.from(JSON.stringify(j)); s = Buffer.concat([s, Buffer.alloc((4 - s.length % 4) % 4, 32)]); const rest = b.subarray(20 + n), h = Buffer.alloc(20); h.writeUInt32LE(0x46546c67, 0); h.writeUInt32LE(2, 4); h.writeUInt32LE(20 + s.length + rest.length, 8); h.writeUInt32LE(s.length, 12); h.writeUInt32LE(0x4e4f534a, 16); const file = Buffer.concat([h, s, rest]), glb = await new Promise((ok, no) => new GLTFLoader().parse(file.buffer.slice(file.byteOffset, file.byteOffset + file.length), '', ok, no));
  const w = {}; for (const f of ['gear', 'player']) new Function('window', src(`race/${f}.js`))(w); const her = w.FBPlayer.make(T, SK, glb, {}, 1); let whole = 0, light = 0, parts = 0; const v = new T.Vector3();
  her.root.updateMatrixWorld(true); her.root.traverse(o => { if (!o.isSkinnedMesh || o.userData.standIn) return; assert.equal(o.frustumCulled, true, o.name + ' is left out when it is not in view'); const ball = o.boundingSphere.clone().applyMatrix4(o.matrixWorld); assert.ok(ball.center.distanceTo(v.set(0, 0, 1)) < 0.05 && Math.abs(ball.radius - 2.6) < 0.05, o.name + ': a ball round the whole figure, whatever its pose');
    const l = o.userData.far; if (!l) return; parts++; whole += o.geometry.index.count / 3; light += l.geometry.index.count / 3; assert.equal(l.skeleton, o.skeleton, 'the same bones'); assert.equal(l.material, o.material, 'the same clothes'); assert.equal(l.parent, her.root); assert.equal(l.layers.mask, 0, 'on no layer until stream.js shows it');
    o.visible = false; assert.equal(l.visible, false, 'hidden with the figure'); o.visible = true; const other = o.material.clone(); o.material = other; assert.equal(l.material, other, 'and dressed with it'); o.castShadow = false; assert.equal(l.castShadow, false); o.castShadow = true;
    const P = l.geometry.attributes.position, box = o.geometry.boundingBox || (o.geometry.computeBoundingBox(), o.geometry.boundingBox), big = box.clone().expandByScalar(box.getSize(v).length() * 0.02); for (let i = 0; i < P.count; i += 7) assert.ok(big.containsPoint(v.fromBufferAttribute(P, i)), o.name + ': every point of the light form lies where the whole one is');
    for (const k of ['skinIndex', 'skinWeight', 'normal']) assert.equal(l.geometry.attributes[k].count, P.count, k); assert.equal(w.FBPlayer.lightOf(T, o.geometry, 1), l.geometry, 'made once for a shape, whoever wears it'); });
  assert.ok(parts >= 4, `${parts} parts have a light form`); assert.ok(light < whole * 0.3, `the light form is ${Math.round(light)} triangles of ${Math.round(whole)}`);
  const p = src('race/parked.js'); assert.match(p, /m\.castShadow = false; \/\* its shadow is cast by the light skin/); assert.match(p, /colorWrite: false, depthWrite: false, side: coat\.side \}\), NEAR\)/, "a whole car's shadow comes from the light skin, drawn into the sun's pictures only"); assert.match(p, /p\.shade\.count = n;/);
});

test('the far mountains stand in the day\'s air, and the menu\'s film cannot be touched during a run', async () => {
  // Las Vegas's range was drawn in its own dark colour whatever the weather: on an overcast day, a black shape behind pale buildings
  const pen = new Proxy({}, { get: () => () => ({}) }), w = {}, box = vm.createContext({ window: w, document: { createElement: () => ({ width: 0, height: 0, getContext: () => pen }) }, console }); for (const f of ['places.js', 'bits.js']) vm.runInContext(src('race/' + f), box);
  const air = w.FBBits.ridgeAir, near = (a, b) => Math.abs(a - b) < 1e-9; assert.ok(near(air(0.00085, 0.2), 0.8) && near(air(0.0018, 0.2), 0.8), 'a clear and a dull day leave a fifth of its own colour'); assert.ok(near(air(0.0016, 0.3), 0.7), 'the nearer hills keep more');
  assert.ok(air(0.0036, 0.2) > 0.93, 'rain takes nearly all of it'); assert.equal(air(0.0052, 0.2), 0.97, 'and a wet night all but a trace'); assert.equal(air(0.006, 0.3), 0.97);
  const T = await import('three'), scene = new T.Scene(), m = w.FBBits.ridge({ T, scene }, { r: 2450, h: 250, c: 0x241a33 }); assert.equal(m.parent, scene); assert.equal(m.material.fog, true, 'the air reaches it'); assert.equal(m.userData.ridge, 0.2);
  const sh = { fragmentShader: 'a\n#include <fog_fragment>\nb' }; m.material.onBeforeCompile(sh); assert.ok(!sh.fragmentShader.includes('#include <fog_fragment>') && /min\( ridgeFog, ridgeMost \)/.test(sh.fragmentShader) && sh.fragmentShader.includes('1.0 - 0.200'), 'its own measure of air, never all of it on an ordinary day');
  assert.notEqual(w.FBBits.ridge({ T, scene }, { keep: 0.3 }).material.customProgramCacheKey(), m.material.customProgramCacheKey(), 'two ranges that keep different amounts do not share a program');
  assert.ok(!/ridge\([^\n]*fog: false/.test(src('race/bits.js'))); assert.match(src('race/nights.js'), /B\.ridge\(k, \{ r: 2300, h: 130, c: 0x1a1428, seed: 77, keep: 0\.3 \}\)/);
  /* The film behind the menu stayed on the page, unseen, under the controls: a long press on Gas found its still and opened the browser's
   * "Save image" menu. It can no longer be touched, and once a run has begun it is taken off the page and its film let go. */
  const css = src('race/game.css'), home = src('race/home.js');
  assert.match(css, /\.fbr-reel,\.fbr-reel \*\{pointer-events:none;/); assert.match(css, /\.fbr-reel\.off \.fbr-shot\{visibility:hidden!important\}/, 'a shot made visible in its own style is hidden with the film'); assert.match(css, /\.fbr-reel\.gone\{display:none\}/); assert.match(css, /\.fbr img,\.fbr video,\.fbr canvas\{-webkit-touch-callout:none;/);
  assert.match(home, /<img alt="" decoding="async" draggable="false">/); assert.match(home, /reel\.classList\.add\('gone'\); for \(const s of shots\.values\(\)\) if \(s\.video\) \{ const v = s\.video; s\.video = null;/, 'the film is taken off the page and let go');
  assert.match(home, /const back = deep => \{ clearTimeout\(gone\); if \(reel\.classList\.contains\('gone'\)\) \{ reel\.classList\.remove\('gone'\); void reel\.offsetWidth; \}/, 'and put back before it is shown again'); assert.equal((home.match(/reel\.classList\.remove\('off'/g) || []).length, 1, 'every way back to the film goes through one place');
});

test('on foot: she goes where the stick points as the camera sees it, at a walk, a jog or a sprint; up a kerb, round what is in the way, onto a ledge with a hop', () => {
  const w0 = { FBRoam: M }; vm.runInNewContext(src('race/foot.js'), { window: w0 }); const F = w0.FBFoot, near = (a, b, e = 0.05) => Math.abs(a - b) < e;
  const go = (w, secs, inp, cam = 0) => { for (let i = 0; i < Math.round(secs * 60); i++) F.step(w, 1 / 60, typeof inp === 'function' ? inp(w, i) : inp, cam); return w; }, at = (W, o) => F.start(W, { x: 0, y: 0, h: 0, ...o });
  let W = M.world({}), w = go(at(W), 3, { x: 0, y: 0.5 }); assert.ok(w.v > 1.2 && w.v < F.WALK + 0.01 && w.x > 3.5 && w.x < 5.2 && near(w.y, 0, 1e-6), `a walk: ${w.v.toFixed(2)} m/s, ${w.x.toFixed(1)} m`);
  w = go(at(W), 3, { x: 0, y: 1 }); assert.ok(near(w.v, F.JOG), 'the stick all the way is a jog'); w = go(at(W), 3, { x: 0, y: 0.4, run: true }); assert.ok(w.v > F.JOG + 0.5 && w.v < F.RUN, 'Run is a sprint however far the stick is'); w = go(at(W), 3, { x: 0, y: 1, run: true }); assert.ok(near(w.v, F.RUN));
  w = go(w, 1, {}); assert.equal(w.v, 0, 'let go, she stops'); const still = [w.x, w.y]; go(w, 1, { x: 0.05, y: 0.05 }); assert.deepEqual([w.x, w.y], still, 'a thumb resting on the stick does not move her');
  // which way: up is the way the camera looks, right is to its right, and down is back towards it
  w = go(at(W), 2, { x: 1, y: 0 }, 0); assert.ok(w.y < -3 && near(w.h, -Math.PI / 2), 'right of a camera looking east is south'); w = go(at(W), 2, { x: 0, y: 1 }, Math.PI / 2); assert.ok(w.y > 3 && Math.abs(w.x) < 1.2, 'up, with the camera looking north, is north');
  w = go(at(W), 2.5, { x: 0, y: -1 }, 0); assert.ok(w.x < -3, 'and she can be walked back towards the camera'); assert.ok(near(F.way(0, 1, 1.2), 1.2) && near(F.way(-1, 0, 0), Math.PI / 2)); assert.equal(F.pace(0.1), 0); assert.ok(F.pace(0.3) < F.pace(0.6) && F.pace(0.6) < F.pace(1));
  // a kerb and a step are taken in her stride; a wall is not walked through, and she is never inside it
  W = M.world({}); W.box(6, 0, 0, 4, 6, 0.15); W.box(9, 0, 0, 2, 6, 0.55); W.box(14, 0, 0, 2, 40, 1.4); w = at(W); let top = 0, inside = 0; go(w, 9, q => { top = Math.max(top, q.z); if (M.solid(W, q.x, q.y, q.z + 0.5, 0.05)) inside++; return { x: 0, y: 1 }; });
  assert.ok(near(top, 0.55, 0.01), `up the kerb and the step: ${top}`); assert.ok(w.x > 11.5 && w.x < 13, `stopped at the wall: ${w.x.toFixed(2)}`); assert.equal(inside, 0); assert.equal(w.z, 0, 'and down off the step on the far side');
  // a post in her way is gone round; a bench is hopped onto, and walked off the end of
  W = M.world({}); W.post(5, 0.05, 0.3, 3); w = go(at(W), 5, { x: 0, y: 1 }); assert.ok(w.x > 12, `round the post and on: ${w.x.toFixed(1)}`);
  W = M.world({}); W.box(5, 0, 0, 3, 3, 0.75); w = at(W); let on = 0; const seen = []; go(w, 4, q => { if (!q.air && near(q.z, 0.75, 0.01)) on++; seen.push(...q.events.splice(0)); return { x: 0, y: 1, jump: q.x > 2.4 && q.x < 2.8 }; }); assert.ok(on > 20, 'she lands on top of it'); assert.ok(seen.some(e => e.kind === 'hop') && seen.filter(e => e.kind === 'land').length === 2, 'and drops off the far end'); assert.equal(w.z, 0);
  w = at(W); let up = 0; go(w, 6, q => { up = Math.max(up, q.z); return { x: 0, y: 1 }; }); assert.ok(up === 0 && w.x > 8 && w.v > 3, 'without a hop she goes round it');
  // people are gone round, never through; and the city that is built has an end
  W = M.world({}); W.folk = [{ x: 4, y: 0.1 }]; w = at(W); let least = 9; go(w, 4, q => { least = Math.min(least, Math.hypot(q.x - 4, q.y - 0.1)); return { x: 0, y: 1 }; }); assert.ok(least > 0.4 && w.x > 8, `${least.toFixed(2)} m from them at the nearest`);
  W = M.world({ near: (x, y) => ({ x: 0, y: 0, d: Math.hypot(x, y), tx: 1, ty: 0 }), reach: 12 }); w = at(W); const told = []; go(w, 6, q => { told.push(...q.events.splice(0)); return { x: 0, y: 1, run: true }; }); assert.ok(Math.hypot(w.x, w.y) <= 10.01 && told.some(e => e.kind === 'edge'), 'she is turned back at the edge, and told so');
  // the game: only in a free skate, with its own button, controls and way back
  const g = src('race/game.js'); assert.match(g, /'\/ride\.js', '\/foot\.js'/); assert.ok(src('race-routes.js').includes("'/race/foot.js'")); assert.match(g, /run\.ride = ride;\n\s+if \(window\.FBFoot\) \{ foot = window\.FBFoot\.create\(/, 'made with the cars, which only a free skate has');
  assert.match(g, /foot\.on \? \(foot\.can \? 'skate' : ''\) : \(me\.mode === 'ride' \|\| me\.mode === 'manual'\) && me\.v < 2\.6 \? 'walk' : ''/, 'Walk is offered when she has slowed to a walk'); assert.match(g, /else if \(foot && foot\.on\) foot\.step\(dt, run\.walk \|\| inp\); else M\.step\(run, dt, inp\)/);
  assert.match(g, /afoot = Boolean\(foot && foot\.on\); if \(afoot\) foot\.end\(\); ride\.enter\(c2\)/, 'into a car from where she stands'); assert.match(g, /if \(afoot\) \{ afoot = false; if \(foot\) foot\.start\(camH\); \}/, 'and out of it on foot'); assert.match(g, /footed = true; cutFirst = \(\) => \{ foot\.back\(true\); hud\.dataset\.ride = '';/, 'into a game from where she stands, with the game\'s own buttons'); assert.match(g, /if \(footed\) \{ footed = false; if \(foot\) foot\.start\(\); \}/);
  assert.match(src('race/game.css'), /\.fbr-skate\[data-ride="foot"\] \.fbr-btns \.fbr-brake\{display:none\}/); assert.match(src('race/sound.js'), /what === 'step'/);
});

test('the store: the shop\'s buy-now button is made again to offer Apple Pay, from the shop\'s own settings', async () => {
  // a small stand-in for the page: elements with attributes, children, a copy and a swap
  const el = (tag, at = {}) => { const e = { tag, at: { ...at }, kids: [], parentNode: null, dataset: {}, value: at.value || '', classList: { set: new Set(), add(c) { this.set.add(c); }, remove(c) { this.set.delete(c); }, toggle(c, on) { on ? this.set.add(c) : this.set.delete(c); } },
    append(k) { if (k.parentNode) k.parentNode.kids = k.parentNode.kids.filter(x => x !== k); k.parentNode = e; e.kids.push(k); }, getAttribute(n) { return n in e.at ? e.at[n] : null; }, setAttribute(n, v) { e.at[n] = String(v); }, dispatchEvent() {},
    cloneNode(deep) { assert.equal(deep, false, 'what Shopify drew in it is not copied'); return el(tag, e.at); }, replaceWith(n) { const p = e.parentNode; p.kids[p.kids.indexOf(e)] = n; n.parentNode = p; e.parentNode = null; },
    querySelector(q) { return e.querySelectorAll(q)[0] || null; }, querySelectorAll(q) { const want = q === 'form[data-fb-pay]' ? k => k.tag === 'form' : q === 'input[name="id"]' ? k => k.tag === 'input' : q === '[wallet-configs]' ? k => 'wallet-configs' in k.at : k => k.tag === q; return e.kids.filter(want); } }; return e; };
  const shopPay = { supports_subs: true, supports_def_opts: false, name: 'shop_pay', wallet_params: { shopId: 1, merchantName: 'Future Basics', personalized: true } }, applePay = { supports_subs: true, supports_def_opts: false, name: 'apple_pay', wallet_params: { shopId: 1, countryCode: 'US', merchantName: 'Future Basics', supportedNetworks: ['visa'] } };
  const page = (wallets, opts = {}) => { const home = el('div'), panel = el('div'), f = el('form'), buy = el('shopify-accelerated-checkout', { recommended: JSON.stringify(opts.first || shopPay), fallback: '{"name":"buy_it_now"}', 'access-token': 't', 'variant-params': '[]' }); f.dataset.fbPay = '77'; f.append(el('input', { value: '1' })); f.append(buy); home.append(f);
    if (wallets !== undefined) { const t = el('template'); t.content = el('fragment'); t.content.append(el('shopify-accelerated-checkout-cart', { 'wallet-configs': wallets })); home.append(t); } if (opts.product) home.dataset.product = opts.product;
    const w = {}, asked = []; vm.runInNewContext(src('race/pay.js'), { window: w, document: { querySelector: () => home, createElement: () => ({ set innerHTML(v) { this.value = v.replace(/&quot;/g, '"'); } }) }, Event: class { constructor(t) { this.type = t; } }, fetch: async u => { asked.push(u); return { ok: true, text: async () => opts.html || '' }; } });
    return { P: w.FBPay, F: w.FBPay.forms('#x'), panel, f, buy, asked }; };
  const now = f => f.kids.find(k => k.tag === 'shopify-accelerated-checkout');

  // the settings the section left in its <template>: the button is the same element again, with Apple Pay as the wallet it offers
  { const { P, F, panel, f, buy } = page(JSON.stringify([shopPay, applePay])); assert.deepEqual(JSON.parse(JSON.stringify(P.appleOf(JSON.stringify([shopPay, applePay])))), applePay); assert.equal(P.appleOf('not json'), null); assert.equal(P.appleOf(JSON.stringify([shopPay])), null); assert.equal(P.appleOf('{"name":"apple_pay"}'), null);
    assert.equal(F.show(panel, { product: 77, variant: 5 }), true); await F.settings(); await null; const fresh = now(f); assert.notEqual(fresh, buy, 'a new element, so Shopify\'s script sets it up afresh'); assert.deepEqual(JSON.parse(fresh.at.recommended), applePay); assert.equal(fresh.at.fallback, buy.at.fallback); assert.equal(fresh.at['access-token'], 't'); assert.equal(fresh.parentNode, f);
    assert.ok(!panel.classList.set.has('on'), 'still down until Shopify draws an Apple Pay button'); fresh.parentNode.append(el('shopify-apple-pay-button')); F.mark(); assert.ok(panel.classList.set.has('on'));
    F.hide(panel); F.show(panel, { product: 77, variant: 5 }); await null; assert.equal(now(f), fresh, 'made again once only'); }
  // none left by the section: they are read off the thing's own page on the shop (its cart buttons are there), once
  { const html = '<x wallet-configs="' + JSON.stringify([shopPay, applePay]).replace(/"/g, '&quot;') + '">', { F, panel, f, asked } = page(undefined, { html }); F.show(panel, { product: 77, variant: 5, page: '/products/linear-progress-hat' }); await F.settings(); await null; assert.deepEqual(asked, ['/products/linear-progress-hat']); assert.deepEqual(JSON.parse(now(f).at.recommended), applePay);
    F.show(panel, { product: 77, variant: 6, page: '/products/other' }); await F.settings(); assert.equal(asked.length, 1); }
  { const { F, panel, asked } = page('[]', { product: '/products/from-the-section', html: '' }); F.show(panel, { product: 77, variant: 5 }); await F.settings(); assert.deepEqual(asked, ['/products/from-the-section']); }
  // only the shop's own pages are asked; with no settings anywhere the button is left as Shopify made it, and the row stays down
  { const { F, panel, f, buy, asked } = page(undefined); F.show(panel, { product: 77, variant: 5, page: 'https://elsewhere.example/products/x' }); await F.settings(); await null; assert.deepEqual(asked, []); assert.equal(now(f), buy); assert.ok(!panel.classList.set.has('on')); }
  // already Apple Pay (a shopper Shopify knows uses it): left alone
  { const { F, panel, f, buy } = page(JSON.stringify([applePay]), { first: applePay }); F.show(panel, { product: 77, variant: 5 }); await F.settings(); await null; assert.equal(now(f), buy); }
});
