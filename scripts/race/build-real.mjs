// The real city beside a circuit: every building near the course, with its true outline and height, from OpenStreetMap.
//
//   node scripts/race/build-real.mjs philadelphia            fetches the buildings and writes src/race/real/philadelphia.json
//   node scripts/race/build-real.mjs philadelphia file.json  the same from a saved Overpass answer (no network for the buildings)
//   add --no-ground to leave the ground photo as it is, --fronts to fetch the photographed building fronts again, --surfaces the sky, asphalt and pavement (all shared by every city)
//
// The ground is a real photograph from the air: USGS NAIP imagery, which is in the public domain. It is saved twice, a large one and
// a small one for slower phones, with the flat x, y of its corners so the game can lay it exactly under the course.
//
// What comes out is small enough for a phone: outlines in decimetres from the circuit's centre (the same flat x, y the game drives in),
// a height, where the building starts above the ground (a tower's upper parts), what its front is made of and its colour.
// A building is [height, base, front, colour, shop, roof, x0, y0, x1, y1, ...]: lengths in decimetres, front as an index into `fronts`, shop 1 when it
// stands on the course, roof how much of its height is a pointed roof (a spire, a pyramid, a gable; 0 for a flat one).
// `named` is the buildings a city is known by that the course passes ([name, x, y, height in metres]), for the game to call out by name.
//
// The race road is 16 m wide with 5 m of verge and barrier each side, wider than some of the real streets it runs on. A wall that would
// stand in it is moved back to the edge of that corridor, so the street keeps its walls and the road stays clear. A building right on
// the centre line (a bridge between two blocks) is left out.
import { writeFileSync, readFileSync, mkdirSync, existsSync } from 'node:fs';
import sharp from 'sharp';
import { CITIES, RUNS } from './cities.mjs';

const ARGS = process.argv.slice(2), [ID, SAVED, ROADS] = ARGS.filter(a => !a.startsWith('--')), GROUND = !ARGS.includes('--no-ground');
if (!ID) { console.error('which city? node scripts/race/build-real.mjs philadelphia'); process.exit(1); }
const circuit = [JSON.parse(readFileSync(new URL('../../src/race/circuits.json', import.meta.url), 'utf8'))].flatMap(d => [...d.circuits, ...(d.runs || [])]).find(c => c.id === ID), CITY = (circuit && circuit.city) || ID; // CITY: the city a street of its own is in
if (!circuit) { console.error(`no circuit called ${ID}`); process.exit(1); }
const OUT = new URL(`../../src/race/real/${ID}.json`, import.meta.url);

// Philadelphia keeps everything within 320 m. The older, denser cities have several times as many buildings to a street, so there it is what
// can be seen from the road: the first rows, then only what stands above them.
const NEAR = ID === 'philadelphia' ? 320 : 120, SKYLINE = 1150, CLEAR = 14.6;
const PHOTOGRAPHED = ['philadelphia', 'san-francisco', 'las-vegas']; // the aerial photographs are of the United States only
// What a building's front is: a photograph of a real one, repeated across the wall. The pictures are from ambientCG (ambientcg.com), which
// gives them to the public domain (CC0). `w` and `h` are how many metres one picture covers, `bays` and `floors` how many windows across and
// floors up are in it (so a wall always ends on a whole window), `tints` the shades a building may take so a street is not all one colour.
const FRONTS = [
  { kind: 'brick', from: 'Facade018A', w: 19.2, h: 20.4, bays: 6, floors: 6, rough: 0.9, metal: 0, tints: [0xffffff, 0xf2cfc2, 0xe6bba9, 0xfbe6d6, 0xd9b3a3] },
  { kind: 'brownbrick', from: 'Facade020A', lift: 1.15, w: 19.2, h: 17, bays: 6, floors: 5, rough: 0.9, metal: 0, tints: [0xffffff, 0xf1d8cb, 0xe3cfc2, 0xfff1e4] },
  { kind: 'stone', from: 'Facade021A', w: 25.6, h: 43.2, bays: 16, floors: 12, rough: 0.7, metal: 0.05, tints: [0xffffff, 0xf3eee4, 0xe7e2d8, 0xfaf3e3] },
  { kind: 'office', from: 'Facade006', w: 17.5, h: 28.8, bays: 14, floors: 8, rough: 0.45, metal: 0.2, tints: [0xffffff, 0xecf1f4, 0xe0e5e8, 0xf5eee2] },
  { kind: 'band', from: 'Facade019A', lift: 1.3, w: 19.2, h: 20.4, bays: 6, floors: 6, rough: 0.75, metal: 0.05, tints: [0xffffff, 0xe7e8ee, 0xf1ebe3, 0xdcdfe4] },
  { kind: 'panel', from: 'Facade024A', lift: 1.5, w: 27.2, h: 37.2, bays: 8, floors: 12, rough: 0.7, metal: 0.1, tints: [0xffffff, 0xdfe6ee, 0xede5db, 0xf4f4f4] },
  { kind: 'glass', from: 'Facade001', lift: 1.45, w: 15, h: 17.5, bays: 10, floors: 5, rough: 0.16, metal: 0.6, tints: [0xffffff, 0xd4eaff, 0xc6efe8, 0xe6dfff, 0xbfd3e6] },
  { kind: 'darkglass', from: 'Facade023A', lift: 1.6, w: 24, h: 30.4, bays: 16, floors: 8, rough: 0.2, metal: 0.55, tints: [0xffffff, 0xdbe7f4, 0xf0f0f0] },
  // dressed stone with no windows, for museums, churches, courts and libraries (Poly Haven, CC0; fetched by --surfaces)
  { kind: 'limestone', file: true, w: 7, h: 7, bays: 1, floors: 1, rough: 0.85, metal: 0, tints: [0xffffff, 0xf6efe0, 0xece6d8, 0xe3dccb] },
  // drawn fronts (src/race/fronts.js draws every front; these have no photograph to fall back on)
  ...['haussmann', 'stucco', 'victorian', 'tile', 'deco'].map(kind => ({ kind, w: 12, h: 13, bays: 4, floors: 4, rough: 0.8, metal: 0, tints: [0xffffff, 0xf4efe6, 0xe9e4dc, 0xfaf6ee] })),
], KIND = Object.fromEntries(FRONTS.map((f, i) => [f.kind, i]));
// What each city builds with, by how tall a building is (under 20 m, 20 to 42, 42 to 95, over 95), for buildings whose tags do not say
const BUILT = {
  paris: [[['haussmann', 0.86], ['stone', 0.1], ['panel', 0.04]], [['haussmann', 0.84], ['stone', 0.1], ['band', 0.06]], [['band', 0.5], ['glass', 0.5]], [['darkglass', 1]]],
  london: [[['brick', 0.34], ['stucco', 0.28], ['stone', 0.28], ['brownbrick', 0.1]], [['stone', 0.46], ['brick', 0.2], ['stucco', 0.12], ['band', 0.12], ['glass', 0.1]], [['glass', 0.4], ['band', 0.25], ['stone', 0.2], ['panel', 0.15]], [['glass', 0.8], ['darkglass', 0.2]]],
  'san-francisco': [[['victorian', 0.34], ['stucco', 0.2], ['brick', 0.24], ['stone', 0.12], ['panel', 0.1]], [['brick', 0.26], ['stone', 0.26], ['deco', 0.2], ['stucco', 0.14], ['band', 0.14]], [['deco', 0.3], ['office', 0.24], ['stone', 0.16], ['glass', 0.18], ['band', 0.12]], [['office', 0.3], ['glass', 0.36], ['darkglass', 0.2], ['deco', 0.14]]],
  'las-vegas': [[['stucco', 0.55], ['panel', 0.35], ['glass', 0.1]], [['stucco', 0.35], ['panel', 0.35], ['band', 0.3]], [['band', 0.35], ['glass', 0.4], ['panel', 0.25]], [['glass', 0.6], ['darkglass', 0.2], ['band', 0.2]]],
  tokyo: [[['tile', 0.52], ['panel', 0.26], ['band', 0.12], ['glass', 0.1]], [['tile', 0.4], ['band', 0.2], ['glass', 0.22], ['office', 0.18]], [['office', 0.34], ['glass', 0.34], ['stone', 0.12], ['band', 0.2]], [['glass', 0.55], ['darkglass', 0.25], ['office', 0.2]]],
  'hong-kong': [[['tile', 0.5], ['panel', 0.3], ['stucco', 0.2]], [['tile', 0.55], ['band', 0.2], ['panel', 0.15], ['glass', 0.1]], [['tile', 0.42], ['band', 0.2], ['glass', 0.24], ['office', 0.14]], [['glass', 0.48], ['darkglass', 0.18], ['tile', 0.2], ['office', 0.14]]],
}[CITY];
const pick = (roll, table) => { let acc = 0; for (const [kind, share] of table) { acc += share; if (roll < acc) return KIND[kind]; } return KIND[table[table.length - 1][0]]; };
const k = Math.cos(circuit.center[0] * Math.PI / 180), XY = (lat, lon) => [(lon - circuit.center[1]) * 111320 * k, (lat - circuit.center[0]) * 110540];
const P = circuit.points.map(p => XY(p[0], p[1])), n = P.length;
// the course as segments, for "how far is this point from the road, and on which side"
const toRoad = (x, y) => { let best = Infinity, off = 0, bi = 0; for (let i = 0; i < n; i++) { const a = P[i], b = P[(i + 1) % n], dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / L)), px = a[0] + dx * t, py = a[1] + dy * t, d = Math.hypot(x - px, y - py); if (d < best) { best = d; bi = i; off = ((x - px) * -dy + (y - py) * dx) / Math.sqrt(L); } } return { d: best, off, i: bi }; };
const area = r => { let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] + r[i][0]) * (r[j][1] - r[i][1]); return a / 2; };
const centre = r => { let x = 0, y = 0; for (const p of r) { x += p[0]; y += p[1]; } return [x / r.length, y / r.length]; };
const inside = (x, y, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const a = r[i], b = r[j]; if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
// fewer points where a wall is straight (Douglas-Peucker, 0.35 m)
const simplify = (r, tol = 0.35) => { if (r.length < 5) return r; const keep = new Array(r.length).fill(false); keep[0] = keep[r.length - 1] = true; const go = (a, b) => { let far = 0, at = -1; const [ax, ay] = r[a], [bx, by] = r[b], dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy) || 1; for (let i = a + 1; i < b; i++) { const d = Math.abs((r[i][0] - ax) * dy - (r[i][1] - ay) * dx) / L; if (d > far) { far = d; at = i; } } if (far > tol) { keep[at] = true; go(a, at); go(at, b); } }; go(0, r.length - 1); return r.filter((_, i) => keep[i]); };
const metres = v => { if (v == null) return null; const s = String(v).trim(), m = /^(-?[\d.]+)\s*(m|ft|'|feet)?/i.exec(s); if (!m) return null; const x = parseFloat(m[1]); return Number.isFinite(x) ? (m[2] && /ft|'|feet/i.test(m[2]) ? x * 0.3048 : x) : null; };
// is an outline clear of the race corridor? no point along its walls reaches into it, and no part of the corridor lies inside it
const clearOf = r => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length], L = Math.hypot(q[0] - p[0], q[1] - p[1]), cuts = Math.max(1, Math.ceil(L / 3)); x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); for (let s = 0; s < cuts; s++) if (toRoad(p[0] + (q[0] - p[0]) * s / cuts, p[1] + (q[1] - p[1]) * s / cuts).d < CLEAR - 1.2) return false; }
  for (let j = 0; j < n; j++) { const a = P[j]; if (a[0] < x0 - 14 || a[0] > x1 + 14 || a[1] < y0 - 14 || a[1] > y1 + 14) continue; const bb = P[(j + 1) % n], dx = bb[0] - a[0], dy = bb[1] - a[1], L = Math.hypot(dx, dy) || 1; for (const off of [-12, -6, 0, 6, 12]) if (inside(a[0] - dy / L * off, a[1] + dx / L * off, r)) return false; } return true; };
const rnd = seed => { let s = (seed % 2147483646) + 1; return () => ((s = (s * 16807) % 2147483647) / 2147483647); };

// ---------- the buildings ----------
async function fetchBuildings() {
  if (SAVED) return JSON.parse(readFileSync(SAVED, 'utf8'));
  const la = circuit.points.map(p => p[0]), lo = circuit.points.map(p => p[1]), padLat = 0.0034, padLon = 0.0044, box = [Math.min(...la) - padLat, Math.min(...lo) - padLon, Math.max(...la) + padLat, Math.max(...lo) + padLon].map(v => v.toFixed(5)).join(',');
  const q = `[out:json][timeout:120];(way[building](${box});relation[building](${box});way["building:part"](${box}););out tags geom;`;
  for (const host of ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass.kumi.systems/api/interpreter']) {
    try { const r = await fetch(host, { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': 'city-circuit-build/1.0' }, signal: AbortSignal.timeout(170000) }); if (r.ok) return await r.json(); console.error(`${host}: ${r.status}`); } catch (e) { console.error(`${host}: ${e.message}`); }
  }
  throw new Error('no Overpass server answered');
}
const data = await fetchBuildings();
const raw = [];
for (const e of data.elements || []) {
  const t = e.tags || {}, rings = e.type === 'way' ? [e.geometry] : (e.members || []).filter(m => m.role === 'outer' && m.geometry).map(m => m.geometry);
  for (const g of rings) { if (!g || g.length < 4) continue; let r = g.map(p => XY(p.lat, p.lon)); if (Math.hypot(r[0][0] - r[r.length - 1][0], r[0][1] - r[r.length - 1][1]) > 0.5) continue; r.pop(); if (r.length < 3) continue;
    if (area(r) < 0) r.reverse(); raw.push({ id: e.id, t, r, part: Boolean(t['building:part'] && t['building:part'] !== 'no'), a: Math.abs(area(r)) }); }
}
// a building drawn in parts is drawn as its parts only (the outline would fill in the gaps between a tower's steps)
const parts = raw.filter(b => b.part).map(b => ({ ...b, c: centre(b.r) }));
const whole = raw.filter(b => !b.part && !(b.a > 60 && parts.some(p => inside(p.c[0], p.c[1], b.r))));
const out = [], named = new Map(), count = { near: 0, skyline: 0, moved: 0, dropped: 0, split: 0, heights: 0, roofs: 0 };
// what a city is known by is listed by hand in cities.mjs (`known`: the name on the map → the name the game calls out)
const KNOWN = ([...CITIES, ...RUNS].find(c => c.id === ID) || {}).known || {};
const isCivic = t => /^(museum|gallery|attraction)$/.test(t.tourism || '') || /^(place_of_worship|library|courthouse|theatre|townhall|arts_centre)$/.test(t.amenity || '') || /^(cathedral|church|temple|synagogue|civic|public|museum)$/.test(t.building || '') || Boolean(t.historic && t.historic !== 'no');
for (const b of [...whole, ...parts]) {
  const t = b.t, q = rnd(b.id), c = centre(b.r), road = toRoad(c[0], c[1]);
  if (/^(roof|carport|shed|garage|garages|construction|bridge)$/.test(t.building || '') || t.layer < 0 || t.location === 'underground') continue;
  let h = metres(t.height), levels = parseFloat(t['building:levels']); if (h != null) count.heights++;
  if (h == null) h = Number.isFinite(levels) ? levels * 3.5 + 1.5 : /terrace|house|semidetached|residential|detached/.test(t.building || '') ? 9.5 + q() * 2.5 : b.a > 900 ? 12 + q() * 10 : 8 + q() * 7;
  let base = metres(t.min_height) ?? (Number.isFinite(parseFloat(t['building:min_level'])) ? parseFloat(t['building:min_level']) * 3.5 : 0);
  if (!(h > 2.5) || base >= h - 1) continue; h = Math.min(h, 420);
  // what is kept: everything beside the course, and the tall ones further off that make the skyline
  const keep = road.d < NEAR || (h > 28 && road.d < (BUILT ? 380 : 560)) || (h > 70 && road.d < SKYLINE); if (!keep) continue;
  if (b.a < 14 || road.d < 5.5) { count.dropped++; continue; }
  let r = simplify(b.r);
  // walls out of the race corridor. The outline is cut into short lengths and what lies inside the corridor is taken away. Each part left
  // outside it (one, or two where the building stood across the road) is closed along the corridor's own edge on its side, so no wall is
  // left folded over the road. A part that still reaches into the corridor after that is left out.
  let pieces = [r];
  if (road.d < 90 + Math.sqrt(b.a) * 1.5) { /* a big block can reach the road from further off */ const fine = []; r.forEach((p, i) => { const nx = r[(i + 1) % r.length], L = Math.hypot(nx[0] - p[0], nx[1] - p[1]), cuts = Math.max(1, Math.ceil(L / 6)); for (let s = 0; s < cuts; s++) fine.push([p[0] + (nx[0] - p[0]) * s / cuts, p[1] + (nx[1] - p[1]) * s / cuts]); });
    const N = fine.length, at = fine.map(p => toRoad(p[0], p[1])), inC = at.map(a => a.d < CLEAR);
    if (inC.every(Boolean)) { count.dropped++; continue; }
    if (inC.some(Boolean)) { count.moved++; pieces = [];
      const first = inC.findIndex((v, i) => !v && inC[(i - 1 + N) % N]), runs = []; for (let k = 0, cur = null; k < N; k++) { const i = (first + k) % N; if (inC[i]) cur = null; else { if (!cur) runs.push(cur = []); cur.push(i); } }
      const nrm = j => { const a = P[j], bb = P[(j + 1) % n], dx = bb[0] - a[0], dy = bb[1] - a[1], L = Math.hypot(dx, dy) || 1; return [-dy / L, dx / L]; };
      // a point of the outline, carried across to the corridor's edge on side sg at the same place along the road
      const edge = (i, sg) => { const [ux, uy] = nrm(at[i].i); return [fine[i][0] - ux * at[i].off + ux * sg * CLEAR, fine[i][1] - uy * at[i].off + uy * sg * CLEAR]; };
      for (const run of runs) { const closest = run.reduce((m, i) => (at[i].d < at[m].d ? i : m), run[0]); let sg = Math.abs(at[closest].off) > 0.5 ? Math.sign(at[closest].off) : Math.sign(run.reduce((t, i) => t + (at[i].d < 60 ? Math.sign(at[i].off) : 0), 0)) || Math.sign(road.off) || 1;
        const after = (run[run.length - 1] + 1) % N, before = (run[0] - 1 + N) % N, ia = at[after].i, ib = at[before].i, mid = []; let diff = ((ib - ia) % n + n) % n; if (diff > n / 2) diff -= n;
        if (Math.abs(diff) < 60) for (let k = Math.sign(diff); Math.abs(k) < Math.abs(diff); k += Math.sign(diff)) { const j = ((ia + k) % n + n) % n, [ux, uy] = nrm(j); mid.push([P[j][0] + ux * sg * CLEAR, P[j][1] + uy * sg * CLEAR]); }
        let piece = simplify([...run.map(i => fine[i]), edge(after, sg), ...mid, edge(before, sg)], 0.25); if (area(piece) < 0) piece.reverse();
        if (Math.abs(area(piece)) < Math.max(14, b.a * 0.12) || !clearOf(piece)) continue; pieces.push(piece); }
      if (!pieces.length) { count.dropped++; continue; } if (pieces.length > 1) count.split++; } }
  // what its front is made of, and its colour: from its tags where they say, otherwise from what it is and how tall
  const mat = (t['building:material'] || t['building:facade:material'] || '').toLowerCase(), kind = t.building || '', roll = q();
  const front = /glass|mirror/.test(mat) ? KIND[roll < 0.6 ? 'glass' : 'darkglass'] : /brick/.test(mat) ? KIND[roll < 0.6 ? 'brick' : 'brownbrick'] : /stone|marble|granite|limestone|sandstone/.test(mat) ? KIND.stone : /concrete|metal|steel|plaster|panel/.test(mat) ? KIND[roll < 0.5 ? 'panel' : 'band']
    : BUILT ? pick(roll, BUILT[h > 95 ? 3 : h > 42 ? 2 : h > 20 ? 1 : 0])
    : h > 95 ? pick(roll, [['glass', 0.34], ['darkglass', 0.2], ['office', 0.16], ['stone', 0.14], ['band', 0.1], ['panel', 0.06]])
    : h > 42 ? pick(roll, [['office', 0.2], ['stone', 0.18], ['band', 0.16], ['glass', 0.16], ['panel', 0.12], ['darkglass', 0.08], ['brownbrick', 0.1]])
    : h > 20 ? pick(roll, [['brick', 0.32], ['brownbrick', 0.22], ['band', 0.14], ['stone', 0.12], ['panel', 0.12], ['office', 0.08]])
    : /terrace|house|semidetached|residential|apartments|detached/.test(kind) ? pick(roll, [['brick', 0.62], ['brownbrick', 0.3], ['panel', 0.08]]) : pick(roll, [['brick', 0.5], ['brownbrick', 0.25], ['band', 0.1], ['panel', 0.15]]);
  // its shade: the tag's own colour is only a hint (the picture already has the material's colour), so it is one of the front's tints
  const tints = FRONTS[front].tints, colour = tints[Math.floor(q() * tints.length)];
  const d10 = v => Math.round(v * 10), civic = isCivic(t) && !b.part;
  // a pointed roof where the map says there is one: the top `roof` metres of the building narrow to a point (a spire, a pyramid, a gable)
  let roof = /^(pyramidal|gabled|hipped|half-hipped|dome|onion|round|cone|gambrel|mansard)$/.test(t['roof:shape'] || '') ? (metres(t['roof:height']) ?? Math.min(h * 0.22, Math.sqrt(b.a) * 0.4)) : 0; roof = Math.max(0, Math.min(roof, h - base - 2.5)); if (roof > 0.6) count.roofs++; else roof = 0;
  const useFront = civic && h < 60 ? KIND.limestone : front, tintOf = FRONTS[useFront].tints;
  const tint = useFront === front ? colour : tintOf[Math.floor(q() * tintOf.length)];
  for (const piece of pieces) out.push({ d: road.d, row: [d10(h), d10(base), useFront, tint, road.d < 70 && base < 1 && h > 7 && !civic ? 1 : 0, d10(roof), ...piece.flatMap(p => [d10(p[0]), d10(p[1])])] });
  if (road.d < NEAR) count.near++; else count.skyline++;
}
out.sort((a, b) => a.d - b.d);
// the buildings the city is known by, wherever they are within sight of the course (also those drawn in parts, whose outline is not itself drawn)
for (const b of raw) { const name = !b.part && b.t.name && KNOWN[b.t.name]; if (!name) continue; const c = centre(b.r), road = toRoad(c[0], c[1]), was = named.get(name); if (road.d > 300 || (was && was.a >= b.a)) continue;
  const tall = Math.max(metres(b.t.height) || 0, ...parts.filter(p => inside(p.c[0], p.c[1], b.r)).map(p => metres(p.t.height) || 0), 12); named.set(name, { d: road.d, a: b.a, row: [name, Math.round(c[0]), Math.round(c[1]), Math.round(tall), Math.round(road.d)] }); }
mkdirSync(new URL('.', OUT), { recursive: true });

// ---------- the fronts: fetched once (--fronts), 512 px each ----------
// `lift` brightens a dark front, so a street in shade is not a black wall
if (ARGS.includes('--fronts')) { const { execFileSync } = await import('node:child_process'), { tmpdir } = await import('node:os');
  for (const f of FRONTS.filter(f => f.from)) { const zip = `${tmpdir()}/${f.from}.zip`, r = await fetch(`https://ambientcg.com/get?file=${f.from}_1K-JPG.zip`, { signal: AbortSignal.timeout(170000) }); if (!r.ok) throw new Error(`${f.from}: ${r.status}`);
    writeFileSync(zip, Buffer.from(await r.arrayBuffer())); const colour = execFileSync('unzip', ['-p', zip, `${f.from}_1K-JPG_Color.jpg`], { maxBuffer: 64 * 1024 * 1024 });
    writeFileSync(new URL(`../../src/race/real/front-${f.kind}.jpg`, import.meta.url), await sharp(colour).resize(512, 512).modulate({ brightness: f.lift || 1 }).jpeg({ quality: 80, mozjpeg: true }).toBuffer()); console.log(`front-${f.kind}.jpg from ${f.from}`); } }

// ---------- the sky and the road's surfaces: fetched once (--surfaces), shared by every city ----------
// From Poly Haven (polyhaven.com), which gives them to the public domain (CC0): a photographed sky that also lights the scene, race-track
// asphalt and concrete pavers, each with the map of its surface relief. The numbers the game needs about the sky (where its sun is, the
// colour of its haze) are printed, and kept in src/race/look.js.
if (ARGS.includes('--surfaces')) { const PH = 'https://dl.polyhaven.org/file/ph-assets/', real = name => new URL(`../../src/race/real/${name}`, import.meta.url), get = async url => { const r = await fetch(url, { signal: AbortSignal.timeout(280000) }); if (!r.ok) throw new Error(`${url}: ${r.status}`); return Buffer.from(await r.arrayBuffer()); };
  // four skies: the middle of a bright day, a low sun among lit clouds, a grey day, and just after sunset
  for (const [name, id] of [['sky-day', 'kloofendal_48d_partly_cloudy_puresky'], ['sky-gold', 'kloppenheim_06_puresky'], ['sky-grey', 'overcast_soil_puresky'], ['sky-dusk', 'belfast_sunset_puresky']]) { const sky = await get(PH + `HDRIs/extra/Tonemapped%20JPG/${id}.jpg`);
    writeFileSync(real(`${name}.jpg`), await sharp(await sharp(sky).resize(3072, 1536).toBuffer()).extract({ left: 0, top: 0, width: 3072, height: 768 }) /* what is over the horizon: the rest is never seen */.jpeg({ quality: 84, mozjpeg: true }).toBuffer());
    const small = await sharp(sky).resize(720, 360).blur(3).greyscale().raw().toBuffer(); let at = 0; for (let i = 0; i < small.length; i++) if (small[i] > small[at]) at = i;
    const band = await sharp(await sharp(sky).resize(1024, 512).extract({ left: 0, top: 236, width: 1024, height: 14 }).toBuffer()).stats();
    console.log(`${name}.jpg: sun at u ${(((at % 720) + 0.5) / 720).toFixed(3)}, ${(90 - (Math.floor(at / 720) + 0.5) / 360 * 180).toFixed(1)}° up; haze #${band.channels.slice(0, 3).map(c => Math.round(c.mean).toString(16).padStart(2, '0')).join('')}`); }
  for (const [name, id, lift] of [['road-asphalt', 'asphalt_track', 2.6], ['road-pave', 'concrete_pavement', 1.25], ['front-limestone', 'large_sandstone_blocks', 1.2]]) {
    writeFileSync(real(`${name}.jpg`), await sharp(await get(`${PH}Textures/jpg/1k/${id}/${id}_diff_1k.jpg`)).resize(512, 512).modulate({ brightness: lift, saturation: 0.7 }).jpeg({ quality: 82, mozjpeg: true }).toBuffer());
    writeFileSync(real(`${name}-n.jpg`), await sharp(await get(`${PH}Textures/jpg/1k/${id}/${id}_nor_gl_1k.jpg`)).resize(512, 512).jpeg({ quality: 84 }).toBuffer()); console.log(`${name}.jpg and ${name}-n.jpg from ${id}`); } }

// ---------- the streets the course crosses ----------
// Each real street that crosses the course ([track point, the name as a street sign has it, its bearing in degrees, its width in decimetres]), from
// OpenStreetMap: the game paints a crosswalk there and stands a signal and a street sign at the corner. A third argument is a saved
// Overpass answer for the roads (ways with a highway and a name, `out tags geom`), so a rebuild need not ask again.
async function fetchRoads() {
  if (ROADS) return JSON.parse(readFileSync(ROADS, 'utf8'));
  const la = circuit.points.map(p => p[0]), lo = circuit.points.map(p => p[1]), box = [Math.min(...la) - 0.001, Math.min(...lo) - 0.001, Math.max(...la) + 0.001, Math.max(...lo) + 0.001].map(v => v.toFixed(5)).join(',');
  const q = `[out:json][timeout:90];way[highway~"^(primary|secondary|tertiary|residential|unclassified|trunk)$"][name](${box});out tags geom;`;
  for (const host of ['https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter']) {
    try { const r = await fetch(host, { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': 'city-circuit-build/1.0' }, signal: AbortSignal.timeout(120000) }); if (r.ok) return await r.json(); console.error(`${host}: ${r.status}`); } catch (e) { console.error(`${host}: ${e.message}`); } }
  return null;
}
// the name as the city's street signs write it: N 16TH ST, SPRING GARDEN ST, BENJAMIN FRANKLIN PKWY
const signName = name => name.replace(/^North /, 'N ').replace(/^South /, 'S ').replace(/^East /, 'E ').replace(/^West /, 'W ').replace(/ Street$/, ' St').replace(/ Avenue$/, ' Ave').replace(/ Boulevard$/, ' Blvd').replace(/ Parkway$/, ' Pkwy').replace(/ Drive$/, ' Dr').replace(/ Place$/, ' Pl').replace(/John F\. Kennedy/, 'JFK').toUpperCase();
const WIDE = { trunk: 15, primary: 14, secondary: 12, tertiary: 10, residential: 8.5, unclassified: 7.5 }, wideOf = t => Math.max(WIDE[t.highway] || 8, Number(t.lanes) ? Math.min(20, Number(t.lanes) * 3.3 + 2.4) : 0); // how wide a street is, kerb to kerb
const cross = [], roadData = await fetchRoads();
{ const roads = roadData, own = i => { let nm = ''; for (const st of circuit.streets || []) { if (st[0] <= i) nm = st[1]; else break; } return nm; }, hits = [];
  const meet = (a, b, c, d) => { const rx = b[0] - a[0], ry = b[1] - a[1], sx = d[0] - c[0], sy = d[1] - c[1], den = rx * sy - ry * sx; if (Math.abs(den) < 1e-9) return null; const t = ((c[0] - a[0]) * sy - (c[1] - a[1]) * sx) / den, u = ((c[0] - a[0]) * ry - (c[1] - a[1]) * rx) / den; return t >= 0 && t < 1 && u >= 0 && u <= 1 ? t : null; };
  for (const e of (roads && roads.elements) || []) { const name = e.tags && e.tags.name, g = (e.geometry || []).map(p => XY(p.lat, p.lon)); if (!name || g.length < 2) continue;
    for (let j = 0; j + 1 < g.length; j++) { const c = g[j], d = g[j + 1]; if (Math.min(c[0], d[0]) > Math.max(...P.map(p => p[0])) + 5) continue;
      for (let i = 0; i < n; i++) { const a = P[i], b = P[(i + 1) % n]; if (Math.abs(a[0] - c[0]) > 400 && Math.abs(a[0] - d[0]) > 400) continue; const t = meet(a, b, c, d); if (t == null) continue;
        const ca = Math.atan2(b[1] - a[1], b[0] - a[0]), ra = Math.atan2(d[1] - c[1], d[0] - c[0]); let between = Math.abs(ca - ra) % Math.PI; if (between > Math.PI / 2) between = Math.PI - between;
        // a street the course itself runs on, or one that only peels away from it, is not a crossing
        if (between < 0.6 || [i - 6, i, i + 6].some(q => own((q + n) % n) === name)) continue;
        hits.push({ i: t > 0.5 ? (i + 1) % n : i, name, w: wideOf(e.tags), deg: Math.round(((ra * 180 / Math.PI) % 180 + 180) % 180) }); } } }
  hits.sort((x, y) => x.i - y.i);
  for (const h of hits) { if (cross.some(c => (c[1] === signName(h.name) && Math.min(Math.abs(c[0] - h.i), n - Math.abs(c[0] - h.i)) < 14) || Math.min(Math.abs(c[0] - h.i), n - Math.abs(c[0] - h.i)) < 4)) continue; cross.push([h.i, signName(h.name), h.deg, Math.round(h.w * 10)]); } }

// ---------- the streets round the course ----------
// Every named street within reach of the course, as a line with its width ([width, x0, y0, x1, y1 … in decimetres]), so the game can lay real
// asphalt between pavements where the photograph of the ground is only a blur at the height of a car. Tunnels are left out.
const REACH = 300, laid = [];
const thin = (line, tol) => { if (line.length < 3) return line; const a = line[0], b = line[line.length - 1], dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1; let far = 0, at = 0; for (let i = 1; i < line.length - 1; i++) { const d = Math.abs((line[i][0] - a[0]) * dy - (line[i][1] - a[1]) * dx) / L; if (d > far) { far = d; at = i; } } return far <= tol ? [a, b] : [...thin(line.slice(0, at + 1), tol).slice(0, -1), ...thin(line.slice(at), tol)]; };
for (const e of (roadData && roadData.elements) || []) { const t = e.tags || {}, g = (e.geometry || []).map(p => XY(p.lat, p.lon)); if (g.length < 2 || t.tunnel === 'yes' || Number(t.layer) < 0) continue;
  const w = wideOf(t); let run = [];
  const flush = () => { if (run.length > 1) laid.push([Math.round(w * 10), ...thin(run, 0.6).flatMap(q => [Math.round(q[0] * 10), Math.round(q[1] * 10)])]); run = []; };
  for (const q of g) { if (toRoad(q[0], q[1]).d < REACH) run.push(q); else flush(); } flush(); }

// ---------- the ground, photographed from the air ----------
const la = circuit.points.map(p => p[0]), lo = circuit.points.map(p => p[1]), PAD = 520, S = Math.min(...la) - PAD / 110540, N = Math.max(...la) + PAD / 110540, W = Math.min(...lo) - PAD / (111320 * k), E = Math.max(...lo) + PAD / (111320 * k);
const [gx0, ay0] = XY(S, W), [gx1, ay1] = XY(N, E), BIG = 2560, tall = Math.round(BIG * (ay1 - ay0) / (gx1 - gx0));
// The picture is asked for in degrees, and the service keeps its dots square in degrees: it widens the box north and south to do it. So the box is
// widened here first, and what is written down is the ground the picture really covers. (It used to say the narrower box, and the streets in the
// photograph lay up to 130 m from the streets on the plan.)
const halfDeg = (E - W) * tall / BIG / 2, midDeg = (S + N) / 2, S2 = midDeg - halfDeg, N2 = midDeg + halfDeg, gy0 = XY(S2, W)[1], gy1 = XY(N2, E)[1], bigFile = new URL(`../../src/race/real/${ID}-ground.jpg`, import.meta.url), smallFile = new URL(`../../src/race/real/${ID}-ground-small.jpg`, import.meta.url);
let ground = null;
if (GROUND && PHOTOGRAPHED.includes(CITY)) {
  const url = `https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPImagery/ImageServer/exportImage?bbox=${W.toFixed(6)},${S2.toFixed(6)},${E.toFixed(6)},${N2.toFixed(6)}&bboxSR=4326&imageSR=4326&size=${BIG},${tall}&format=jpg&f=image`;
  let photo = null; // the imagery server times out now and then: ask up to four times
  for (let go = 0; go < 4 && !photo; go++) { try { const r = await fetch(url, { signal: AbortSignal.timeout(170000) }); if (r.ok && /image/.test(r.headers.get('content-type') || '')) photo = Buffer.from(await r.arrayBuffer()); else console.error(`ground photo: ${r.status}, asking again`); } catch (e) { console.error(`ground photo: ${e.message}, asking again`); } if (!photo) await new Promise(ok => setTimeout(ok, 4000)); }
  if (!photo) throw new Error('the ground photo did not come');
  // a little flatter and lighter than it was shot, so the game's own sun and shadows read on top of it
  const tone = img => img.modulate({ brightness: 1.08, saturation: 0.92 }).linear(0.9, 14);
  writeFileSync(bigFile, await tone(sharp(photo)).jpeg({ quality: 66, mozjpeg: true }).toBuffer());
  writeFileSync(smallFile, await tone(sharp(photo).resize({ width: 1280 })).jpeg({ quality: 64, mozjpeg: true }).toBuffer());
}
if (existsSync(bigFile) && existsSync(smallFile)) { const st = await sharp(readFileSync(bigFile)).stats(); ground = { file: `${ID}-ground.jpg`, small: `${ID}-ground-small.jpg`, x0: +gx0.toFixed(1), y0: +gy0.toFixed(1), x1: +gx1.toFixed(1), y1: +gy1.toFixed(1), mean: st.channels.slice(0, 3).map(c => Math.round(c.mean)), source: 'Aerial photograph: USGS National Agriculture Imagery Program (public domain)' }; }

const doc = { id: ID, version: 2, built: new Date().toISOString().slice(0, 10), source: 'Building outlines and heights © OpenStreetMap contributors (ODbL)', cross, roads: laid, named: [...named.values()].sort((a, b) => a.d - b.d).map(x => x.row), fronts: FRONTS.map(f => ({ kind: f.kind, ...(f.from || f.file ? { file: `front-${f.kind}.jpg` } : {}), w: f.w, h: f.h, bays: f.bays, floors: f.floors, rough: f.rough, metal: f.metal })), frontsSource: 'Building fronts: ambientCG.com (CC0)', ...(ground ? { ground } : {}), buildings: out.map(o => o.row) };
writeFileSync(OUT, JSON.stringify(doc));
if (ground) console.log(`${ID}: ground photo ${Math.round(gx1 - gx0)} × ${Math.round(gy1 - gy0)} m, ${(readFileSync(bigFile).length / 1024).toFixed(0)} KB and ${(readFileSync(smallFile).length / 1024).toFixed(0)} KB`);
console.log(`${ID}: ${out.length} buildings (${count.near} beside the course, ${count.skyline} on the skyline), ${count.heights} with a measured height, ${count.roofs} with a pointed roof, ${named.size} known by name, ${cross.length} cross streets, ${laid.length} runs of street laid, ${count.moved} with a wall moved out of the road, ${count.dropped} left out · ${(JSON.stringify(doc).length / 1024).toFixed(0)} KB`);
