// Builds src/race/circuits.json: one closed circuit per city, laid along real streets.
//
// Each city is a short list of corners (the junctions the loop turns at). Between each pair the road's own line is asked of a public
// OpenStreetMap router (OSRM), so the circuit follows the street's real shape instead of a straight line between two guesses. A leg that
// comes back much longer than the straight distance has been sent round a one-way system: it is asked again without one-way rules, and the
// shorter answer is kept. The loop is then evened out to a point every few metres and its corners rounded, which is what the game drives.
//
// The street lines are from OpenStreetMap (© OpenStreetMap contributors, ODbL): the game's credits say so.
// Run: node scripts/race/build-circuits.mjs   (needs the network; the result is committed, so the game never calls a router)
import { writeFileSync, readFileSync, existsSync } from 'node:fs';
import { CITIES, RUNS } from './cities.mjs'; // the corners, and what stands beside each circuit (landmarks, water, parks, colours)

// node scripts/race/build-circuits.mjs            asks the router for every circuit again
// node scripts/race/build-circuits.mjs --scenery  keeps the circuits as they are and only refreshes the scenery from cities.mjs
// node scripts/race/build-circuits.mjs paris      asks again for the cities named, keeps the rest
const OUT = new URL('../../src/race/circuits.json', import.meta.url), ARGS = process.argv.slice(2), ONLY = ARGS.filter(a => !a.startsWith('--'));
const KEPT = (() => { try { return Object.fromEntries([JSON.parse(readFileSync(OUT, 'utf8'))].flatMap(d => [...d.circuits, ...(d.runs || [])]).map(c => [c.id, c])); } catch { return {}; } })();

const R = 6371000, rad = d => d * Math.PI / 180;
const dist = (a, b) => { const x = rad(b[1] - a[1]) * Math.cos(rad((a[0] + b[0]) / 2)), y = rad(b[0] - a[0]); return Math.hypot(x, y) * R; };
const length = pts => pts.reduce((n, p, i) => n + (i ? dist(pts[i - 1], p) : 0), 0);
const ROUTERS = [['car', 'https://router.project-osrm.org/route/v1/driving/'], ['walk', 'https://routing.openstreetmap.de/routed-foot/route/v1/driving/']];
// a corner may name the router for the leg that starts at it: [lat, lng, 'car'] keeps to roads a car may drive (no squares or footpaths)
async function leg(a, b) {
  const straight = dist(a, b); let best = null;
  for (const [how, base] of ROUTERS.filter(r => !a[2] || r[0] === a[2])) {
    try {
      const r = await fetch(`${base}${a[1]},${a[0]};${b[1]},${b[0]}?overview=full&geometries=geojson&continue_straight=true&steps=true`, { signal: AbortSignal.timeout(20000) });
      const j = await r.json(), g = j.routes?.[0]?.geometry?.coordinates; if (!g) continue;
      const pts = g.map(c => [c[1], c[0]]), len = length(pts);
      // the street each stretch is on, from the router's turn-by-turn steps
      const named = (j.routes[0].legs || []).flatMap(l => l.steps || []).flatMap(st => (st.geometry?.coordinates || []).map(c => [c[1], c[0], st.name || '']));
      if (!best || len < best.len) best = { how, pts, len, ratio: len / straight, named };
      if (len / straight < 1.25) break; // the road runs straight there: no need to ask the other router
    } catch { /* try the next router */ }
    await new Promise(r => setTimeout(r, 400));
  }
  return best || { how: 'line', pts: [a, b], len: straight, ratio: 1 };
}
// a point every `step` metres along a closed line
function resample(pts, step) {
  const loop = [...pts, pts[0]], out = []; let carry = 0;
  for (let i = 1; i < loop.length; i++) { const a = loop[i - 1], b = loop[i], d = dist(a, b); if (!d) continue; let t = carry; while (t < d) { const k = t / d; out.push([a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]); t += step; } carry = t - d; }
  return out;
}
// rounds corners: each point becomes the average of its neighbours, a few times, on the closed loop
function smooth(pts, passes = 3) { let p = pts; for (let n = 0; n < passes; n++) p = p.map((_, i) => { const a = p[(i - 1 + p.length) % p.length], b = p[i], c = p[(i + 1) % p.length]; return [(a[0] + 2 * b[0] + c[0]) / 4, (a[1] + 2 * b[1] + c[1]) / 4]; }); return p; }

// A stub: the line runs out along a side street and comes back the same way (a corner that snapped onto the wrong road, or a router's
// U-turn). Where the loop passes within a few metres of a point it reaches again within `window` points, everything between is cut.
function trimStubs(pts, window = 160, close = 7) {
  let p = pts, cut = true, guard = 0;
  while (cut && guard++ < 60) {
    cut = false;
    for (let i = 0; i < p.length && !cut; i++) {
      for (let k = Math.min(window, p.length - 4); k >= 3; k--) {
        const j = (i + k) % p.length;
        if (dist(p[i], p[j]) < close) { p = j > i ? [...p.slice(0, i + 1), ...p.slice(j + 1)] : p.slice(j + 1, i + 1); cut = true; break; }
      }
    }
  }
  return p;
}
// keeps the points that shape the line (Douglas-Peucker, on the open run): kerb-side jogs a few metres wide are straightened
function simplify(pts, tol) {
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1; const stack = [[0, pts.length - 1]];
  const off = (p, a, b) => { const k = Math.cos(rad(a[0])), ax = a[1] * k, bx = b[1] * k, px = p[1] * k, dx = bx - ax, dy = b[0] - a[0], L = dx * dx + dy * dy; const t = L ? Math.max(0, Math.min(1, ((px - ax) * dx + (p[0] - a[0]) * dy) / L)) : 0; return dist(p, [a[0] + dy * t, (ax + dx * t) / k]); };
  while (stack.length) { const [a, b] = stack.pop(); let worst = 0, at = -1; for (let i = a + 1; i < b; i++) { const d = off(pts[i], pts[a], pts[b]); if (d > worst) { worst = d; at = i; } } if (worst > tol) { keep[at] = 1; stack.push([a, at], [at, b]); } }
  return pts.filter((_, i) => keep[i]);
}

// what stands beside a circuit, as the game wants it
// `real` says the city has its own buildings to load (src/race/real/<city>.json, made by build-real.mjs)
const hasReal = id => existsSync(new URL(`../../src/race/real/${id}.json`, import.meta.url));
const scenery = c => ({ theme: c.theme, water: c.water || [], parks: c.parks || [], landmarks: c.landmarks || [], ...(hasReal(c.id) ? { real: true } : {}), ...(c.streets ? { streets: c.streets } : {}), ...(c.skate ? { skate: c.skate } : {}), ...(c.city ? { city: c.city } : {}), ...(c.hill ? { hill: true } : {}) }); // a city's own list of streets (cities.mjs) stands in for the router's
const nearest = (pts, at) => pts.reduce((m, p) => Math.min(m, dist(p, at)), Infinity);

// the radius of the circle through three points, in metres (Infinity on a straight)
const radius = (a, b, c) => { const k = Math.cos(rad(b[0])) * 111320, P = p => [(p[1] - b[1]) * k, (p[0] - b[0]) * 110540], [ax, ay] = P(a), [cx, cy] = P(c), area = Math.abs(ax * cy - ay * cx) / 2; return area < 1e-6 ? Infinity : Math.hypot(ax, ay) * Math.hypot(cx, cy) * Math.hypot(cx - ax, cy - ay) / (4 * area); };
// Opens up what is too tight to race: a kink where the route changes carriageway, a jog across a junction, the point of an acute corner.
// Wherever the line turns tighter than `min` metres, the points around it are averaged with their neighbours, and again, until it does not.
function ease(pts, min = 17, rounds = 80) {
  let p = pts; const n = p.length;
  for (let r = 0; r < rounds; r++) {
    const tight = new Uint8Array(n); let any = false;
    for (let i = 0; i < n; i++) if (radius(p[(i - 2 + n) % n], p[i], p[(i + 2) % n]) < min) { any = true; for (let o = -5; o <= 5; o++) tight[(i + o + n) % n] = 1; }
    if (!any) break;
    p = p.map((q, i) => { if (!tight[i]) return q; const a = p[(i - 1 + n) % n], c = p[(i + 1) % n]; return [(a[0] + 2 * q[0] + c[0]) / 4, (a[1] + 2 * q[1] + c[1]) / 4]; });
  }
  return p;
}

const out = [];
for (const c of [...CITIES, ...RUNS]) {
  const kept = KEPT[c.id];
  if (kept && (ARGS.includes('--scenery') || (ONLY.length && !ONLY.includes(c.id)))) { out.push({ ...kept, name: c.name, country: c.country, ...scenery(c) }); console.log(c.id.padEnd(14), 'kept', `${kept.lengthM} m`); continue; }
  let pts = []; const notes = [], named = [];
  for (let i = 0; i < c.corners.length; i++) {
    const l = await leg(c.corners[i], c.corners[(i + 1) % c.corners.length]); notes.push(`${l.how} ${Math.round(l.len)}m x${l.ratio.toFixed(2)}`);
    pts.push(...l.pts.slice(pts.length ? 1 : 0)); named.push(...(l.named || []));
  }
  pts = pts.filter((p, i) => !i || dist(pts[i - 1], p) > 0.5);
  if (dist(pts[0], pts[pts.length - 1]) < 1) pts.pop();
  const clean = trimStubs(resample(pts, 4)), even = resample(ease(smooth(resample(simplify(clean, 6), 8), 12)), 8), len = Math.round(length([...even, even[0]]));
  const lat = even.reduce((a, p) => a + p[0], 0) / even.length, lng = even.reduce((a, p) => a + p[1], 0) / even.length;
  // street names, as runs: [[first point, name], …]. A point takes the name of the nearest named point of the router's line; short
  // unnamed gaps (a junction, a slip road) keep the street before them.
  const streets = []; let last = '';
  even.forEach((p, i) => { let best = '', bd = 40; for (const q of named) { const d = dist(p, q); if (d < bd && q[2]) { bd = d; best = q[2]; } } const name = (best && (c.names?.[best] ?? best)) || last; if (name && name !== last) { streets.push([i, name]); last = name; } });
  for (let i = streets.length - 1; i > 0; i--) if ((streets[i + 1]?.[0] ?? even.length) - streets[i][0] < 6) streets.splice(i, 1); // a name held for under 50 m is a junction, not a street
  out.push({ id: c.id, name: c.name, country: c.country, lengthM: len, center: [Number(lat.toFixed(6)), Number(lng.toFixed(6))], points: even.map(p => [Number(p[0].toFixed(6)), Number(p[1].toFixed(6))]), streets: streets.filter((s, i) => !i || s[1] !== streets[i - 1][1]), ...scenery(c) });
  console.log(c.id.padEnd(14), `${len} m`, `${even.length} pts`, '|', notes.join(' · '));
}
// what a person checking the build wants to know: which landmarks each circuit really passes, and where a corner is too tight
for (const c of out) {
  const far = c.landmarks.filter(l => !l.far).map(l => [l.name, Math.round(nearest(c.points, l.at))]).filter(e => e[1] > 260);
  if (far.length) console.log(' ', c.id, 'landmarks further than 260 m from the road:', far.map(e => `${e[0]} ${e[1]} m`).join(' · '));
  console.log(' ', c.id, 'streets:', (c.streets || []).map(s => s[1]).filter((n, i, a) => a.indexOf(n) === i).join(', '));
}
writeFileSync(OUT, JSON.stringify({ source: 'Street lines © OpenStreetMap contributors (ODbL), via OSRM', builtAt: new Date().toISOString().slice(0, 10), circuits: out.filter(c => !c.city), runs: out.filter(c => c.city) }));
