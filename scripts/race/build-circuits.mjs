// Builds src/race/circuits.json: one closed circuit per city, laid along real streets.
//
// Each city is a short list of corners (the junctions the loop turns at). Between each pair the road's own line is asked of a public
// OpenStreetMap router (OSRM), so the circuit follows the street's real shape instead of a straight line between two guesses. A leg that
// comes back much longer than the straight distance has been sent round a one-way system: it is asked again without one-way rules, and the
// shorter answer is kept. The loop is then evened out to a point every few metres and its corners rounded, which is what the game drives.
//
// The street lines are from OpenStreetMap (© OpenStreetMap contributors, ODbL): the game's credits say so.
// Run: node scripts/race/build-circuits.mjs   (needs the network; the result is committed, so the game never calls a router)
import { writeFileSync } from 'node:fs';

const CITIES = [
  { id: 'philadelphia', name: 'Philadelphia', country: 'USA', laps: 2, corners: [[39.95372, -75.16555], [39.95805, -75.17075], [39.96395, -75.17890], [39.96272, -75.17320], [39.96235, -75.16250], [39.95560, -75.16330]] },
  { id: 'san-francisco', name: 'San Francisco', country: 'USA', laps: 2, corners: [[37.79930, -122.39790], [37.80640, -122.40560], [37.80560, -122.41330], [37.80480, -122.41760], [37.80020, -122.41030], [37.79780, -122.40620], [37.79905, -122.39860]] },
  { id: 'las-vegas', name: 'Las Vegas', country: 'USA', laps: 2, corners: [[36.11470, -115.17290], [36.12120, -115.17200], [36.12420, -115.17140], [36.12140, -115.16280], [36.11440, -115.16230], [36.10790, -115.16230], [36.10760, -115.17280]] },
  { id: 'paris', name: 'Paris', country: 'France', laps: 2, corners: [[48.86610, 2.32000], [48.86930, 2.30900], [48.87300, 2.29790], [48.86950, 2.29900], [48.86450, 2.30120], [48.86460, 2.31100], [48.86480, 2.31900]] },
  { id: 'tokyo', name: 'Tokyo', country: 'Japan', laps: 2, corners: [[35.67470, 139.76000], [35.67170, 139.76500], [35.67760, 139.76990], [35.68380, 139.77440], [35.68480, 139.76900], [35.68520, 139.76420], [35.68000, 139.76200]] },
  { id: 'hong-kong', name: 'Hong Kong', country: 'Hong Kong', laps: 3, corners: [[22.28560, 114.15900], [22.28470, 114.16300], [22.28230, 114.16780], [22.28060, 114.16550], [22.28220, 114.16060], [22.28420, 114.15790]] },
  { id: 'london', name: 'London', country: 'UK', laps: 2, corners: [[51.50080, -0.12640], [51.50400, -0.12640], [51.50730, -0.12770], [51.50560, -0.13300], [51.50200, -0.14030], [51.50110, -0.13450], [51.50090, -0.12950]] },
];

const R = 6371000, rad = d => d * Math.PI / 180;
const dist = (a, b) => { const x = rad(b[1] - a[1]) * Math.cos(rad((a[0] + b[0]) / 2)), y = rad(b[0] - a[0]); return Math.hypot(x, y) * R; };
const length = pts => pts.reduce((n, p, i) => n + (i ? dist(pts[i - 1], p) : 0), 0);
const ROUTERS = [['car', 'https://router.project-osrm.org/route/v1/driving/'], ['walk', 'https://routing.openstreetmap.de/routed-foot/route/v1/driving/']];
async function leg(a, b) {
  const straight = dist(a, b); let best = null;
  for (const [how, base] of ROUTERS) {
    try {
      const r = await fetch(`${base}${a[1]},${a[0]};${b[1]},${b[0]}?overview=full&geometries=geojson&continue_straight=true`, { signal: AbortSignal.timeout(20000) });
      const j = await r.json(), g = j.routes?.[0]?.geometry?.coordinates; if (!g) continue;
      const pts = g.map(c => [c[1], c[0]]), len = length(pts);
      if (!best || len < best.len) best = { how, pts, len, ratio: len / straight };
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

const out = [];
for (const c of CITIES) {
  let pts = []; const notes = [];
  for (let i = 0; i < c.corners.length; i++) {
    const l = await leg(c.corners[i], c.corners[(i + 1) % c.corners.length]); notes.push(`${l.how} ${Math.round(l.len)}m x${l.ratio.toFixed(2)}`);
    pts.push(...l.pts.slice(pts.length ? 1 : 0));
  }
  pts = pts.filter((p, i) => !i || dist(pts[i - 1], p) > 0.5);
  if (dist(pts[0], pts[pts.length - 1]) < 1) pts.pop();
  const clean = trimStubs(resample(pts, 4)), even = smooth(resample(simplify(clean, 6), 8), 12), len = Math.round(length([...even, even[0]]));
  const lat = even.reduce((a, p) => a + p[0], 0) / even.length, lng = even.reduce((a, p) => a + p[1], 0) / even.length;
  out.push({ id: c.id, name: c.name, country: c.country, laps: c.laps, lengthM: len, center: [Number(lat.toFixed(6)), Number(lng.toFixed(6))], points: even.map(p => [Number(p[0].toFixed(6)), Number(p[1].toFixed(6))]) });
  console.log(c.id.padEnd(14), `${len} m`, `${even.length} pts`, '|', notes.join(' · '));
}
writeFileSync(new URL('../../src/race/circuits.json', import.meta.url), JSON.stringify({ source: 'Street lines © OpenStreetMap contributors (ODbL), via OSRM', builtAt: new Date().toISOString().slice(0, 10), circuits: out }));
