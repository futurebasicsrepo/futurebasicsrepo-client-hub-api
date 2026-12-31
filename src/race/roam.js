/* City Circuit: how the board rides (docs/race.md, "Skating the city").
 *
 * The skater goes where they like: down the street, over the kerb, across a square, between the parked cars. What they meet is real to them:
 * the walls of the buildings, posts, cars and hedges are gone round or hit; the edges of ledges, benches, planters, rails and steps can be
 * ground; ramps throw the board up; tops can be landed on; a wall can be ridden along. This file is those rules, with no browser in it, so the
 * tests can skate the city too. The picture is skate.js, and game.js shows the run.
 *
 * Everything stands on the ground at its own height, so heights here are above the street; a hill only pulls (o.slope).
 *
 *   FBRoam.world({ start, slope(x, y), near(x, y), reach }) → a place to skate: edge(), box(), ramp(), post(), wall(), all adding to it
 *   FBRoam.lay(world, course, at)       the course's own ledges, rails, ramps and things to jump
 *   FBRoam.newRun(world, { seed, secs }) → run        FBRoam.step(run, dt, { x, y, ollie, flip, grab, grind, manual, pick })
 *   x, y: the stick, -1 to 1, y up; the buttons: held or not; pick: [x, y], which way a button was flicked (else the stick says which trick)
 */
(function () {
  'use strict';
  const G = 15, CRUISE = 4.2, FAST = 10.5, TOP = 16.5, COMBO = 1.9, MOST = 12, HEAD = 0.3;   // gravity (quicker than the real thing), speeds in m/s (rolling with hands off, the stick all the way up, and the most a hill can add up to), seconds a combo is kept, the most it is multiplied by, how wide the skater is
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), lerp = (a, b, t) => a + (b - a) * t, hyp = Math.hypot, TAU = Math.PI * 2, wrap = a => { a = (a + Math.PI) % TAU; return (a < 0 ? a + TAU : a) - Math.PI; };
  const rng = seed => { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
  const NAMES = { car: 'Over the car', bench: 'Bench gap', planter: 'Planter gap', hydrant: 'Hydrant hop', cones: 'Cone gap', crate: 'Crate gap', hedge: 'Over the hedge' };

  // ---------- the place ----------
  function world(o = {}) {
    const CELL = 10, cells = new Map(), W = { edges: [], boxes: [], posts: [], walls: [], start: o.start || { x: 0, y: 0, h: 0 }, slope: o.slope || null, near: o.near || null, reach: o.reach || 0 };
    const put = (kind, x0, y0, x1, y1, thing) => { for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++) for (let j = Math.floor(y0 / CELL); j <= Math.floor(y1 / CELL); j++) { const k = i * 4096 + j; let c = cells.get(k); if (!c) cells.set(k, c = { edges: [], boxes: [], posts: [], walls: [] }); c[kind].push(thing); } };
    // what is within a cell or so of here
    W.about = (kind, x, y, r = 1) => { const out = new Set(), i = Math.floor(x / CELL), j = Math.floor(y / CELL); for (let a = i - r; a <= i + r; a++) for (let b = j - r; b <= j + r; b++) { const c = cells.get(a * 4096 + b); if (c) for (const t of c[kind]) out.add(t); } return out; };
    // something with an edge to grind: from a to b, each [x, y, height]. sort: 'rail' is thin, 'edge' is the lip of something solid
    W.edge = (a, b, sort = 'edge', name = '') => { const L = hyp(b[0] - a[0], b[1] - a[1]); if (L < 0.5) return null; const e = { x: a[0], y: a[1], z: a[2], tx: (b[0] - a[0]) / L, ty: (b[1] - a[1]) / L, L, dz: (b[2] - a[2]) / L, sort, name }; W.edges.push(e); put('edges', Math.min(a[0], b[0]) - 1, Math.min(a[1], b[1]) - 1, Math.max(a[0], b[0]) + 1, Math.max(a[1], b[1]) + 1, e); return e; };
    // a solid with a flat top: its middle, the way its length runs (radians), length, width, height, and how high its foot is. ride: its top can be
    // stood on; lips: which of its edges can be ground (all, long, or none); slope: it is a ramp, from nothing at its near end to its height at its far
    W.box = (x, y, a, l, w, h, p = {}) => { const c = Math.cos(a), s = Math.sin(a), b = { x, y, c, s, l: l / 2, w: w / 2, h, z0: p.z0 || 0, kind: p.kind || 'block', ride: p.ride !== false, slope: Boolean(p.slope), feat: p.feat || null }, R = hyp(l, w) / 2 + 0.5; W.boxes.push(b); put('boxes', x - R, y - R, x + R, y + R, b); const at = (u, v, z) => [x + u * c - v * s, y + u * s + v * c, z], lips = p.lips || (p.slope ? 'none' : 'long');
      if (lips !== 'none') { for (const v of [-1, 1]) W.edge(at(-l / 2, v * w / 2, h), at(l / 2, v * w / 2, h), 'edge', b.kind); if (lips === 'all') for (const u of [-1, 1]) W.edge(at(u * l / 2, -w / 2, h), at(u * l / 2, w / 2, h), 'edge', b.kind); } return b; };
    W.post = (x, y, r, h, kind = 'post', soft = false) => { const t = { x, y, r, h, kind, soft }; W.posts.push(t); put('posts', x - r - 0.5, y - r - 0.5, x + r + 0.5, y + r + 0.5, t); return t; };
    // the outside of a building: [[x, y], ...], either way round
    W.wall = pts => { let area = 0; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) area += pts[j][0] * pts[i][1] - pts[i][0] * pts[j][1]; const turn = area > 0 ? 1 : -1; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const a = pts[j], b = pts[i], L = hyp(b[0] - a[0], b[1] - a[1]); if (L < 0.05) continue; const t = { x: a[0], y: a[1], tx: (b[0] - a[0]) / L, ty: (b[1] - a[1]) / L, L }; t.nx = t.ty * turn; t.ny = -t.tx * turn; W.walls.push(t); put('walls', Math.min(a[0], b[0]) - 1, Math.min(a[1], b[1]) - 1, Math.max(a[0], b[0]) + 1, Math.max(a[1], b[1]) + 1, t); } };
    // a flight of steps off a raised square: a bank up at one end, the deck, then the steps down with a rail and a stone cheek on either side
    W.steps = (x, y, a, p = {}) => { const n = p.n || 5, rise = 0.18, tread = 0.40, h = n * rise, deck = p.deck || 8, bank = h * 3.4, w = p.w || 6, c = Math.cos(a), s = Math.sin(a), at = (u, v, z) => [x + u * c - v * s, y + u * s + v * c, z], run = n * tread, P = { x, y, a, n, h, deck, bank, w, run, rise, tread };
      const [bx, by] = at(-deck / 2 - bank / 2, 0); W.box(bx, by, a, bank, w, h, { slope: true, kind: 'bank' }); W.box(x, y, a, deck, w, h, { kind: 'deck', lips: 'long' }); for (let i = 1; i < n; i++) { const [sx, sy] = at(deck / 2 + (i - 0.5) * tread, 0); W.box(sx, sy, a, tread, w - 1.2, h - i * rise, { kind: 'step', lips: 'none' }); }
      for (const v of [-1, 1]) { const o = v * (w / 2 - 0.3), top = h + 0.34; W.edge(at(deck / 2 - 0.6, o, top), at(deck / 2 + run + 0.5, o, 0.40), 'edge', 'hubba'); for (let i = 0; i < 4; i++) { const u = deck / 2 - 0.6 + (run + 1.1) * (i + 0.5) / 4, [px, py] = at(u, o); W.box(px, py, a, (run + 1.1) / 4, 0.5, lerp(top, 0.40, (i + 0.5) / 4) - 0.02, { kind: 'hubba', lips: 'none', ride: false }); } }
      W.edge(at(deck / 2 - 0.4, 0, h + 0.62), at(deck / 2 + run + 0.4, 0, 0.62), 'rail', 'handrail'); P.lip = at(deck / 2, 0, h); P.foot = at(deck / 2 + run, 0, 0); (W.flights ||= []).push(P); return P; };
    return W;
  }
  // in a box's own directions: how far along it and across it
  const inBox = (b, x, y) => { const dx = x - b.x, dy = y - b.y; return [dx * b.c + dy * b.s, -dx * b.s + dy * b.c]; };
  const topAt = (b, u) => (b.slope ? b.h * clamp((u + b.l) / (2 * b.l), 0, 1) : b.h);
  // the highest thing to stand on here that is not above `z`
  function floorAt(W, x, y, z, found = null) { let f = 0; if (W.field) { const t = W.field.top(x, y); if (t <= z + 0.09) f = t; } /* a kerb's height is rolled up */ if (found) found.box = null; for (const b of W.about('boxes', x, y, 0)) { if (!b.ride) continue; const [u, v] = inBox(b, x, y); if (Math.abs(u) > b.l || Math.abs(v) > b.w) continue; const t = topAt(b, u); if (t <= z && t > f) { f = t; if (found) found.box = b; } } return f; }

  // the course's own things, where skate.js draws them
  function lay(W, course, at) {
    const spot = (s, off) => { const p = at(course, s); return [p.x - p.ty * off, p.y + p.tx * off, Math.atan2(p.ty, p.tx)]; };
    for (const f of course.feats) { const a = spot(f.s0, f.off), b = spot(f.s1, f.off), m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], h = Math.atan2(b[1] - a[1], b[0] - a[0]), L = hyp(b[0] - a[0], b[1] - a[1]);
      if (f.type === 'rail') f.edge = W.edge([a[0], a[1], f.h], [b[0], b[1], f.h], 'rail', 'rail'); else if (f.type === 'ledge') W.box(m[0], m[1], h, L, f.w, f.h, { kind: 'ledge', lips: 'long', feat: f }); else if (f.type === 'kicker') W.box(m[0], m[1], h, L, f.w, f.h, { kind: 'kicker', slope: true, feat: f });
      else if (f.what === 'hydrant') W.post(m[0], m[1], 0.2, 0.62, 'hydrant'); else W.box(m[0], m[1], h + (f.what === 'bench' ? 0 : 0), Math.max(0.5, L), f.w, f.h, { kind: f.what, lips: f.what === 'cones' ? 'none' : 'all', ride: f.what === 'crate', feat: f }); }
  }

  // The shape of what is drawn as models (a park's paving, a museum's steps, a statue's base), measured from the models themselves so that what is
  // ridden on is what is seen. tris: for each surface of a model, f(ax, ay, az, bx, by, bz, cx, cy, cz) is called; ok(x, y): is it worth measuring here?
  // Kept in small squares: `top` is the ground to ride on there, `wall` how high something stands that is not a floor. Above head height is left out.
  function survey(tris, ok = () => true) {
    const C = 0.3, HIGH = 2.1, tiles = new Map(), N = 32, tile = (i, j, make) => { const k = Math.floor(i / N) * 65536 + Math.floor(j / N); let t = tiles.get(k); if (!t && make) tiles.set(k, t = { top: new Float32Array(N * N), wall: new Float32Array(N * N) }); return t; }, slot = (i, j) => ((i % N) + N) % N * N + ((j % N) + N) % N;
    tris((ax, ay, az, bx, by, bz, cx, cy, cz) => { if (Math.min(az, bz, cz) > HIGH || Math.max(az, bz, cz) < 0.02 || !ok((ax + bx + cx) / 3, (ay + by + cy) / 3, Math.max(hyp(ax - bx, ay - by), hyp(ax - cx, ay - cy)))) return;
      const ux = bx - ax, uy = by - ay, uz = bz - az, vx = cx - ax, vy = cy - ay, vz = cz - az, nz = ux * vy - uy * vx, nl = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, nz) || 1, flat = Math.abs(nz) / nl > 0.72, n = Math.min(900, Math.ceil(Math.max(hyp(ux, uy), hyp(vx, vy), hyp(vx - ux, vy - uy)) / (C * 0.55)) || 1), tall = Math.max(1, Math.ceil(Math.max(Math.abs(uz), Math.abs(vz)) / 0.8)), m = Math.max(n, Math.min(60, tall));
      for (let p = 0; p <= m; p++) for (let q = 0; q <= m - p; q++) { const s = p / m, t = q / m, z = az + uz * s + vz * t; if (z > HIGH || z < 0.02) continue; const x = ax + ux * s + vx * t, y = ay + uy * s + vy * t; if (!ok(x, y, 0)) continue; const i = Math.floor(x / C), j = Math.floor(y / C), T = tile(i, j, true), k = slot(i, j); if (flat) T.top[k] = Math.max(T.top[k], z); else T.wall[k] = Math.max(T.wall[k], z); } });
    // the side of a step or of a kerb is no wall: only what stands clear of the floor beside it is
    const at = (kind, x, y) => { const i = Math.floor(x / C), j = Math.floor(y / C), T = tile(i, j); return T ? T[kind][slot(i, j)] : 0; };
    return { size: tiles.size, top: (x, y) => at('top', x, y), high(x, y) { const w = at('wall', x, y), t = at('top', x, y); return w > t + 0.45 ? w : t; } };
  }

  // A whole city to skate: the streets that are built and what stands beside them. at: FBSkate.at; solids: what the city says it has put down
  // (city.js, skate.js); spots: the places to hop off, whose cages and walls are real too; steps: the flights of steps (the course's spec)
  function city(track, course, o = {}) {
    const P = o.hill ? course.pts : track.P, at = o.at, near = (x, y) => { let b = null, bd = Infinity; for (const p of P) { const q = (p.x - x) ** 2 + (p.y - y) ** 2; if (q < bd) { bd = q; b = p; } } const dx = x - b.x, dy = y - b.y, d0 = b.d || 6, t = clamp(dx * b.tx + dy * b.ty, -d0, d0), ex = dx - b.tx * t, ey = dy - b.ty * t; return { x: b.x + b.tx * t, y: b.y + b.ty * t, tx: b.tx, ty: b.ty, d: hyp(ex, ey), off: dy * b.tx - dx * b.ty }; };
    const p0 = course.pts[0], W = world({ start: { x: p0.x, y: p0.y, h: Math.atan2(p0.ty, p0.tx) }, slope: o.hill ? o.hill.grade : null, near, reach: o.reach || (o.hill ? 46 : 75) }); lay(W, course, at);
    for (const f of course.steps || []) { const p = at(course, f.at); W.steps(p.x - p.ty * f.off, p.y + p.tx * f.off, Math.atan2(p.ty, p.tx) + (f.back ? Math.PI : 0), f); }
    if (o.real) for (const b of o.real.buildings) { if (b[1] >= 10) continue; const pts = []; for (let i = 6; i + 1 < b.length; i += 2) pts.push([b[i] / 10, b[i + 1] / 10]); W.wall(pts); } // the ground floors
    W.things = course.feats.map(f => { const p = at(course, f.s0); return { x: p.x - p.ty * f.off, y: p.y + p.tx * f.off, type: f.type }; }); // what the course asks for, in order: what auto() goes for
    const POSTS = { pole: 1, hydrant: 1, lantern: 1, tree: 1, lamp: 1, round: 1, table: 1, person: 1 }, TOPS = { bench: 1 }, LIPS = { bench: 'all', planter: 'long' };
    for (const [kind, ...v] of o.solids || []) { if (kind === 'round') { W.post(v[0], v[1], v[2], 3, 'water', false).water = v[3]; const n = Math.max(12, Math.round(v[2] * 1.7)), ring = []; for (let i = 0; i < n; i++) { const a = i / n * TAU, b = (i + 1) / n * TAU, r = v[2] * 0.985; ring.push(W.edge([v[0] + Math.cos(a) * r, v[1] + Math.sin(a) * r, v[3]], [v[0] + Math.cos(b) * r, v[1] + Math.sin(b) * r, v[3]], 'edge', 'fountain')); } ring.forEach((e, i) => { e.next = ring[(i + 1) % n]; e.prev = ring[(i + n - 1) % n]; }); } else if (POSTS[kind]) W.post(v[0], v[1], v[2], v[3], kind, kind === 'person'); else W.box(v[0], v[1], v[2], v[3], v[4], v[5], { kind, ride: Boolean(TOPS[kind]), lips: LIPS[kind] || 'none' }); }
    for (const q of o.spots || []) { const p = q.at, turn = (u, v) => [p.x + u * Math.cos(p.h) - v * Math.sin(p.h), p.y + u * Math.sin(p.h) + v * Math.cos(p.h)]; if (q.sort === 'talk') { W.post(p.x, p.y, 0.45, 2, 'someone'); continue; } W.box(p.x, p.y, p.h, 2 * p.hu, 2 * p.hv, 3, { kind: 'cage', ride: false, lips: 'none' }); void turn; }
    W.field = o.field || null;
    // where a run is along the course, and how far across it: what the story, the street names and the cable cars go by
    W.along = me => { let b = course.pts[0], bd = Infinity; for (const p of course.pts) { const q = (p.x - me.x) ** 2 + (p.y - me.y) ** 2; if (q < bd) { bd = q; b = p; } } const dx = me.x - b.x, dy = me.y - b.y; me.s = clamp(b.s + dx * b.tx + dy * b.ty, 0, course.length); me.off = dy * b.tx - dx * b.ty; return me; };
    if ((course.movers || []).length && o.moverAt) W.traffic = run => { const out = []; for (const m of course.movers) { const s = o.moverAt(m, run); if (s < -6 || s > course.length + 6 || Math.abs(s - (run.me.s || 0)) > 30) continue; const p = at(course, s); out.push([p.x - p.ty * m.off, p.y + p.tx * m.off, Math.atan2(p.ty, p.tx), m.len, m.w, 2.9]); } return out; };
    return W;
  }
  // what each button would do this moment, with the stick (or the flick) where it is: { ollie, flip, grab, grind, near }. near: there is an edge in reach
  function offers(run, inp = {}) { const T = window.FBSkate, me = run.me, x = inp.pick ? inp.pick[0] : inp.x || 0, y = inp.pick ? inp.pick[1] : Math.min(0, inp.y || 0), e = me.mode === 'grind' ? me.grind.e : me.mode === 'bail' ? null : me.aim ? me.aim.e : (seek(run.world, me) || {}).e, wall = !e && me.mode !== 'bail' && me.v > 3.8 && facing(run.world, me, 3.2); const n = e && ({ rail: 'Rail', handrail: 'Handrail', fountain: 'Fountain rim', hubba: 'Hubba', bench: 'Bench', planter: 'Planter', ledge: 'Ledge', deck: 'Ledge' }[e.name] || 'Ledge');
    return { ollie: me.mode === 'air' ? '' : me.charge > 0.75 ? 'High' : me.mode === 'grind' ? 'Off' : '', flip: T.FLIPS[T.flipFor(x, y)].name, grab: T.GRABS[T.grabFor(x, y)].name, grind: me.mode === 'grind' ? (Math.abs(x) + Math.abs(y) > 0.5 ? T.grindFor(x, false, y) : me.grind.name) : n || (wall ? 'Wallride' : ''), near: Boolean(e || wall) }; }
  // how much of the way from here to there is clear of walls: 1 is all of it (the camera is kept on this side of them)
  function clear(W, x0, y0, x1, y1, pad = 0.35) { const L = hyp(x1 - x0, y1 - y0), n = Math.max(1, Math.ceil(L / 0.35)); for (let i = 1; i <= n; i++) { const x = x0 + (x1 - x0) * i / n, y = y0 + (y1 - y0) * i / n; for (const w of W.about('walls', x, y, 0)) { const dx = x - w.x, dy = y - w.y, t = dx * w.tx + dy * w.ty, d = dx * w.nx + dy * w.ny; if (t > -pad && t < w.L + pad && d < pad && d > -1.5) return (i - 1) / n; } } return 1; }

  // ---------- a run ----------
  const newRun = (W, o = {}) => ({ world: W, clock: 0, secs: o.secs || 120, roll: o.roll || CRUISE, go: false, over: false, score: 0, tricks: 0, bails: 0, best: 0, events: [], rand: rng(o.seed || 1), combo: { pts: 0, mult: 0, t: 0, list: [] },
    me: { x: W.start.x, y: W.start.y, dir: W.start.h, spin: 0, v: 0, z: 0, vz: 0, floor: 0, mode: 'ride', gone: 0, charge: 0, full: 0, lean: 0, leanV: 0, turn: 0, pushing: false, stroke: 0, slip: 0, slipV: 0, side: 1, swung: 0, swungAt: -9, tuck: 0, shaky: 0, gx: 0, flip: null, grab: null, grind: null, man: null, wall: null, air: null, hunt: 0, aim: null, bal: 0, balV: 0, bailT: 0, landT: 0, s: 0, off: 0, safe: [W.start.x, W.start.y, W.start.h], was: {} } });

  // A slow phone draws fewer frames, and must be skated on just the same: a long step is taken as several short ones
  function step(run, dt, inp) { const n = Math.max(1, Math.ceil(dt / 0.0175)); for (let i = 0; i < n; i++) move(run, dt / n, inp); }
  function move(run, dt, inp = {}) {
    if (run.over || !run.go) return; const T = window.FBSkate, W = run.world, me = run.me, cb = run.combo, loose = clamp((run.loose || 0) / 5, 0, 1) * (0.55 + 0.25 * Math.min(3, run.drinks || 1)) /* a beer in her: the board wanders a little, and balance takes more minding */, x = clamp((inp.x || 0) + Math.sin(run.clock / 620) * 0.2 * loose, -1, 1), y = clamp(inp.y || 0, -1, 1), px = inp.pick ? inp.pick[0] : x, py = inp.pick ? inp.pick[1] : Math.min(0, y), /* up on the stick is speed, not a trick: those are picked by sliding off the button */ B = { ollie: Boolean(inp.ollie), flip: Boolean(inp.flip), grab: Boolean(inp.grab), grind: Boolean(inp.grind), manual: Boolean(inp.manual) }, hit = k => B[k] && !me.was[k], up = k => !B[k] && me.was[k];
    const say = (kind, e) => run.events.push({ kind, ...(e || {}) });
    // a trick goes on the combo: its points (less each time the same one is repeated), and one more on the multiplier. A plain one adds points only
    const add = (name, pts, plain) => { const base = name.replace(/ \d+( m|°)$/, ''), again = cb.list.filter(n => n === base).length, got = Math.round(pts * Math.pow(0.75, again)); cb.pts += got; if (!plain) { cb.mult = Math.min(MOST, cb.mult + 1); cb.list.push(base); cb.t = COMBO; run.tricks++; } else cb.t = Math.max(cb.t, COMBO); say('trick', { name, pts: got, mult: Math.max(1, cb.mult) }); }; if (run.gift) { add(run.gift.name, run.gift.pts); run.gift = null; } /* a hand slapped (crowd.js): it counts, and keeps a combo going */
    const drop = () => { cb.pts = 0; cb.mult = 0; cb.t = 0; cb.list = []; }, bank = () => { if (!cb.pts) return; const total = cb.pts * Math.max(1, cb.mult); run.score += total; run.best = Math.max(run.best, total); say('banked', { total, mult: Math.max(1, cb.mult), tricks: cb.list.length }); drop(); };
    // a fall loses what the combo was multiplied by, and keeps the plain points
    // which fall it is (falls.js): what was hit and how fast. Over something low, she comes down on the ground beyond it, if there is any
    const bail = (why, low = 9) => { run.bails++; run.score += cb.pts; const FF = window.FBFalls, c = Math.cos(me.dir), s = Math.sin(me.dir), was = me.v; let to = null, met = false; if (low < 1.5) for (let d = 0.5; d < 5.6 && !to; d += 0.25) { const X = me.x + c * d, Y = me.y + s * d; if (solid(W, X, Y, 1.5, 0.15)) break; if (solid(W, X, Y, 0, 0.4)) met = true; else if (met) to = [X + c * 0.3, Y + s * 0.3]; } if (to && solid(W, to[0], to[1], 0, 0.3)) to = null;
      const kind = FF ? FF.pick({ why, v: was, low, over: Boolean(to), r: run.rand() }) : 'roll', secs = FF ? FF.KINDS[kind].secs : 1.15; say('bail', { why, fall: kind, v: was, lost: cb.pts * Math.max(0, cb.mult - 1), kept: cb.pts }); drop(); me.fall = { kind, t: 0, secs, v: was, low, from: [me.x, me.y], to: kind === 'over' ? to : null }; Object.assign(me, { mode: 'bail', bailT: secs, flip: null, grab: null, grind: null, man: null, wall: null, air: null, hunt: 0, aim: null, charge: 0, vz: Math.min(0, me.vz), z: Math.max(me.z, floorAt(W, me.x, me.y, me.z + 0.3)), pushing: false }); };
    const over = h => Math.sqrt(2 * G * Math.max(0.1, h)); // how fast to leave the ground to get this high
    const pop = (vz, from = 'ollie') => { if (me.mode === 'manual') endManual(); me.mode = 'air'; me.vz = vz; me.air = { flips: 0, from, at: [me.x, me.y], z: me.z, over: new Set(), turned: 0, t: 0 }; me.charge = 0; me.pushing = false; say(from === 'ramp' ? 'launch' : 'pop'); };
    const endManual = () => { const m = me.gone - me.man.at; if (m > 2) add(`${me.man.nose ? 'Nose Manual' : 'Manual'} ${Math.round(m)} m`, (100 + m * 30) * (me.man.nose ? 1.15 : 1)); me.mode = 'ride'; me.man = null; me.bal = me.balV = 0; };
    const endGrind = () => { const g = me.grind, m = Math.abs(g.t - g.from) + (g.done || 0); add(`${g.name} ${Math.max(1, Math.round(m))} m`, (250 + m * 55) * (T.GRINDS[g.name] || T.GRINDS['50-50']).k * (g.e.sort === 'rail' ? 1.1 : 1)); me.grind = null; me.bal = me.balV = 0; };
    // balance: it tips further the further it has tipped, it wobbles, and the stick brings it back
    const balance = (tip, wobble, by) => { me.balV += (me.bal * tip * 3 + by * 6.5 + (run.rand() - 0.5) * wobble * (1 + 0.55 * loose) * 6) * dt; me.balV *= 1 - Math.min(1, 1.2 * dt); me.bal += me.balV * dt; return Math.abs(me.bal) <= 1; };
    const flipNow = () => { const key = T.flipFor(px, py); me.flip = { key, t: 0, ...T.FLIPS[key] }; say('flip', { name: T.FLIPS[key].name }); };
    run.loose = Math.max(0, (run.loose || 0) - dt); run.rush = Math.max(0, (run.rush || 0) - dt);
    run.clock += dt * 1000; me.landT = Math.max(0, me.landT - dt); me.hunt = Math.max(0, me.hunt - dt);

    if (me.mode === 'bail') { // down: sliding to a stop, then back on the board, facing somewhere there is room to go
      const F = me.fall, K = window.FBFalls && window.FBFalls.KINDS[F.kind]; F.t += dt; me.bailT -= dt; if (K && F.t > K.up && me.bailT > 0.45 && ['ollie', 'flip', 'grab', 'grind', 'manual'].some(hit)) { F.t = F.secs - 0.45; me.bailT = 0.45; } // a button gets her up
      if (F.to) { const k = clamp((F.t - 0.05) / (K.air - 0.05), 0, 1) ** 1.25; me.x = lerp(F.from[0], F.to[0], k); me.y = lerp(F.from[1], F.to[1], k); me.v = k < 1 ? F.v * 0.5 : 0; }
      else { me.v = Math.max(0, me.v - (K && K.slide || 13) * dt); if (F.kind === 'wall' || F.kind === 'pole') me.v = 0; const fx = me.x + Math.cos(me.dir) * me.v * dt, fy = me.y + Math.sin(me.dir) * me.v * dt; if (!solid(W, fx, fy, 0.2)) { me.x = fx; me.y = fy; } else me.v = 0; } me.z = Math.max(floorAt(W, me.x, me.y, me.z + 0.05), me.z - 6 * dt);
      if (me.bailT <= 0) { me.mode = 'ride'; me.v = F.kind === 'run' || F.kind === 'roll' ? 3.6 : 2.5; me.fall = null; me.spin = 0; me.z = me.floor = floorAt(W, me.x, me.y, me.z + 0.2); if (solid(W, me.x, me.y, me.z, 0.1)) [me.x, me.y, me.dir] = me.safe; me.dir = open(W, me); } return done(); }

    // boxed in: rolling, not braking, and getting nowhere for the best part of a second. Back to the last place with room round it; if that is no
    // better, out to the middle of the street
    const ground0 = me.mode === 'ride' || me.mode === 'manual'; if (ground0 && me.mode === 'manual' && me.stuck > 0.8) { me.mode = 'ride'; me.man = null; me.bal = me.balV = 0; }
    me.stuck = me.v < 1.2 && y > -0.12 && run.clock > 1500 ? (me.stuck || 0) + dt : 0;
    if (me.stuck > 0.8 && ground0) { const again = run.clock - (me.freed || -1e9) < 4000, h = again && W.near ? W.near(me.x, me.y) : null; if (h) { me.x = h.x; me.y = h.y; me.dir = Math.atan2(h.ty, h.tx); } else { [me.x, me.y, me.dir] = me.safe; me.dir = open(W, me); } me.freed = run.clock; me.stuck = 0; me.v = 4; me.z = me.floor = floorAt(W, me.x, me.y, 3); }

    // ---------- where to, and how fast ----------
    const ground = me.mode === 'ride' || me.mode === 'manual', fall = W.slope ? -W.slope(me.x, me.y).reduce((a, g, i) => a + g * (i ? Math.sin(me.dir) : Math.cos(me.dir)), 0) : 0; // the drop for each metre this way
    // the stick is the speed: hands off is a gentle roll, how far up is how fast, and down slows her to a stop. In a manual up and down are the
    // balance, so she keeps the speed she came in with. A hill adds to all of it, and less the less she is asking for
    if (ground) { const riding = me.mode === 'ride', up = riding ? Math.max(0, y) : 0, brake = riding && y < -0.45, slope = clamp(fall * 34, -2.5, 6), want = riding ? (y < -0.12 ? Math.max(0, run.roll * (1 + y * 1.25)) : clamp(lerp(run.roll, FAST * (run.rush > 0 ? 1.15 : 1), up) + slope * (slope > 0 ? 0.35 + 0.65 * up : 1), 2.4, TOP)) : clamp(me.v + slope * 0.4 * dt, 2.6, TOP); const legs = Math.min(want, FAST * (run.rush > 0 ? 1.15 : 1)) /* as fast as she can push: past that it is the hill's work, and she rides it */, was = me.v, able = riding && y > -0.12 && (me.v < 2.4 || (!me.charge && !me.landT && Math.abs(me.slip) < 0.3));
      // Pushing: one stroke at a time. The foot is on the ground for the first half of a stroke and all the speed comes then; in between, and once she
      // is as fast as was asked, she rolls, and loses a little to the road until it is time for another
      if (me.stroke > 0 || (able && me.v < legs - (me.easing ? 0.3 + legs * 0.055 : 0.12))) { if (!me.stroke) say('push', { v: me.v }); if (!able) { me.stroke = 0; me.pushing = false; } else { me.easing = false; me.pushing = true; const rateS = lerp(1.55, 1.75, clamp(me.v / FAST, 0, 1)), k = me.stroke / 0.48; if (k < 1) me.v = Math.min(Math.max(legs, me.v), me.v + lerp(2.6, 5.0, up) * (Math.PI / 2) / 0.48 * Math.sin(Math.PI * k) * dt); me.stroke += rateS * dt; if (me.stroke >= 1 || (k >= 1 && me.v >= legs - 0.12 && me.stroke > 0.94)) { me.stroke = 0; if (me.v >= legs - 0.12) { me.easing = true; me.pushing = false; } } } } else { me.pushing = false; me.stroke = 0; if (me.v >= legs - 0.12) me.easing = true; }
      if (me.v < want && slope > 0.3 && riding) me.v = Math.min(want, me.v + slope * 0.62 * dt); // a hill does its share
      if (!me.pushing) me.v = Math.max(me.v > want + 0.05 ? want : 0, me.v - (me.v > want + 0.05 ? (brake ? 0 : y < -0.12 ? 4.5 : 1.7) : y < -0.12 && !brake ? 0 : 0.34 + me.v * 0.02) * dt);
      // Stopping: the board is thrown across the way she is going and the wheels scrub. How far across is how hard it bites; the stick says which side,
      // and swings the slide round; let go of, the board bites and she goes off the way it was pointing
      me.brake = brake && me.v > 1.2; if (me.brake && Math.abs(x) > 0.25) me.side = -Math.sign(x); else if (me.brake && !me.slide && Math.abs(me.lean) > 0.15) me.side = -Math.sign(me.lean);
      if (me.brake && me.v > 3.4 && !me.slide) { me.slide = true; say('slide', { v: me.v }); } if (me.slide && (!me.brake || me.v < 1.6)) { me.slide = false; if (me.v > 2.6 && Math.abs(me.slip) > 0.25) { const go = clamp(me.slip * 0.62, -0.9, 0.9); me.dir = wrap(me.dir + go); me.slip -= go; say('bite', { v: me.v }); } }
      { const across = me.brake ? me.side * clamp(0.55 + me.v * 0.07 + (Math.abs(x) > 0.25 ? 0.18 : 0), 0.6, 1.42) : me.v > 6.5 ? -me.lean * clamp((me.v - 6.5) / 7, 0, 1) * 0.30 : 0; me.slipV += ((across - me.slip) * (me.brake ? 120 : 95) - me.slipV * (me.brake ? 17 : 14)) * dt; me.slip += me.slipV * dt; const bite = Math.sin(clamp(Math.abs(me.slip), 0, 1.57)); if (brake) me.v = Math.max(0, me.v - (2.2 + 8.6 * bite * bite) * dt); else me.v = Math.max(0, me.v - bite * bite * 5 * dt); }
      // Leaning: her weight takes a moment to go over and a moment to come back, longer the faster she is going, and the board turns as far as she is leant
      const heavy = clamp(me.v / TOP, 0, 1), K = lerp(150, 78, heavy), D = lerp(20, 13.4, heavy), over0 = me.lean; me.leanV += ((x * (me.charge ? 0.85 : 1) - me.lean) * K - me.leanV * D) * dt; me.lean = clamp(me.lean + me.leanV * dt, -1.15, 1.15); me.turn = me.lean;
      const rate = lerp(3.5, 1.42, clamp(me.v / FAST, 0, 1)) * (me.mode === 'manual' ? 0.22 : 1) * (me.charge ? 0.85 : 1) * (me.slide ? 0.55 : 1); me.dir = wrap(me.dir - me.lean * rate * dt);
      // one carve into the next: each time she swings from one side right over to the other, in time, the board is squeezed and goes a little faster
      me.swung = Math.sign(me.lean) === Math.sign(me.swung) || Math.abs(me.lean) < 0.05 ? (Math.abs(me.lean) > Math.abs(me.swung) ? me.lean : me.swung) : (Math.abs(me.swung) > 0.55 ? (me.squeeze = true, me.lean) : me.lean); if (me.squeeze && Math.abs(me.lean) > 0.5) { me.squeeze = false; const t = run.clock / 1000 - me.swungAt; me.swungAt = run.clock / 1000; if (riding && t > 0.28 && t < 1.5 && me.v > 3 && !brake) { me.v = Math.min(TOP, me.v + 0.62 * clamp(1.25 - me.v / (FAST * 1.35), 0, 1)); me.easing = true; say('pump', { v: me.v }); } }
      me.tuck = lerp(me.tuck, riding && y > 0.6 && me.v > FAST - 0.6 && !me.pushing ? 1 : 0, Math.min(1, dt * 3)); me.shaky = Math.max(0, me.shaky - dt * 1.7); if (me.v > 13.2) me.shaky = Math.max(me.shaky, clamp((me.v - 13.2) / 4, 0, 0.7) * (1 - 0.55 * me.tuck)); // too fast, and the board begins to shake; less so tucked in
      me.gx = lerp(me.gx, clamp((me.v - was) / Math.max(dt, 1e-4), -10, 8), Math.min(1, dt * 12)); }
    else if (me.mode === 'air') { me.pushing = false; me.stroke = 0; me.slide = false; me.slip = lerp(me.slip, 0, Math.min(1, dt * 7)); me.slipV = 0; me.leanV = 0; me.turn = lerp(me.turn, 0, dt * 4); me.lean = lerp(me.lean, x * 0.5, Math.min(1, dt * 6)); if (!me.aim) me.dir = wrap(me.dir - x * 0.35 * dt); }
    else { me.pushing = false; me.stroke = 0; me.slide = false; me.slip = lerp(me.slip, 0, Math.min(1, dt * 9)); me.leanV = 0; me.lean = lerp(me.lean, me.bal, Math.min(1, dt * 9)); }

    // ---------- the buttons ----------
    if (hit('grind') && me.mode !== 'grind') me.hunt = 1.5;
    if (ground) {
      if (B.manual && me.v > 2.5 && me.mode === 'ride' && !B.ollie) { me.mode = 'manual'; me.man = { at: me.gone, nose: py > 0.4 }; me.bal = 0; me.balV = (run.rand() - 0.5) * 0.6; say('manual'); } else if (!B.manual && me.mode === 'manual') endManual();
      if (me.mode === 'manual' && !balance(0.95, 1.9, x)) { bail('manual'); return done(); } // left and right, as on a rail: up on the stick is speed
      if (B.ollie) { const c0 = me.charge; me.charge = Math.min(1, me.charge + dt / 0.4); if (me.charge >= 1) { if (c0 < 1) say('full'); me.full += dt; } } else if (up('ollie')) { const crisp = me.full > 0 && me.full < 0.2; /* let go just as she is right down: the best pop there is */ pop(over(0.62 + 0.95 * me.charge + (crisp ? 0.28 : 0))); if (crisp) { me.air.crisp = true; say('crisp'); } me.full = 0; } else { me.charge = Math.max(0, me.charge - dt * 4); me.full = 0; }
      // a flip or a grab from the ground is popped and done in one press
      if (hit('flip') && me.mode !== 'air') { pop(over(1.0)); flipNow(); } else if (hit('grab') && me.mode !== 'air') { pop(over(1.35)); me.air.reach = true; }
      if (me.hunt && me.mode !== 'air') hunt();
    }
    // Grind, pressed with something to grind ahead: the board is steered to it, popped at the right moment, and comes down on it
    function hunt() {
      if (!me.aim || me.aim.late) me.aim = seek(W, me); const a = me.aim; if (!a) { if (hit('grind')) { const w = facing(W, me, 1.6); if (!w) pop(over(0.62)); } return; }
      const dx = a.x - me.x, dy = a.y - me.y, d = hyp(dx, dy), t = airFor(a.z - me.z); me.dir = wrap(me.dir + clamp(wrap(Math.atan2(dy, dx) - me.dir), -3.4 * dt, 3.4 * dt)); me.hunt = Math.max(me.hunt, 0.2); if (d <= Math.max(1.0, me.v * t)) { pop(over(a.z - me.z + 0.42)); me.air.to = a; } else if (d > 17 || Math.abs(wrap(Math.atan2(dy, dx) - me.dir)) > 1.2) me.aim = null;
    }

    // ---------- moving ----------
    const ox = me.x, oy = me.y, oz = me.z;
    if (me.mode === 'grind') { const g = me.grind, e = g.e; me.v = clamp(me.v - (0.6 + e.dz * g.way * 14) * dt, 3.8, TOP); g.t += me.v * g.way * dt; me.gone += me.v * dt; const k = clamp(g.t, 0, e.L), q = Math.min(1, dt * 18); me.x = lerp(me.x, e.x + e.tx * k, q) + e.tx * g.way * me.v * dt * (1 - q); me.y = lerp(me.y, e.y + e.ty * k, q) + e.ty * g.way * me.v * dt * (1 - q); me.z = e.z + e.dz * k; me.dir = Math.atan2(e.ty * g.way, e.tx * g.way);
      if (hit('grind') && Math.abs(px) + Math.abs(py) > 0.5) { const name = T.grindFor(px, false, py); if (name !== g.name) { endGrind(); me.grind = { e, t: g.t, from: g.t, way: g.way, name }; say('grind', { name }); return done(); } }
      if (!balance(1.25, 2.0 + Math.min(45, Math.abs(g.t - g.from) + (g.done || 0)) * 0.07, x)) { bail('grind'); return done(); }
      if (B.ollie) me.charge = Math.min(1, me.charge + dt / 0.4); else if (up('ollie')) { const c = me.charge; endGrind(); pop(over(0.55 + 0.8 * c), 'grind'); return done(); }
      if (hit('flip')) { endGrind(); pop(over(0.95), 'grind'); flipNow(); return done(); } if (hit('grab')) { endGrind(); pop(over(1.2), 'grind'); me.air.reach = true; return done(); }
      { const over = (g.done || 0) > 70 ? null : g.t >= e.L ? e.next : g.t <= 0 ? e.prev : null; if (over) { const ran = Math.abs(g.t - g.from); g.done = (g.done || 0) + ran; g.e = over; g.t = g.from = g.way > 0 ? 0.001 : over.L - 0.001; return done(); } } // round the rim of a fountain, one straight to the next
      if (g.t <= 0 || g.t >= e.L) { endGrind(); pop(1.6, 'grind'); } return done(); }
    if (me.mode === 'wall') { const w = me.wall; w.t += dt; me.v = Math.max(4, me.v - 3 * dt); me.vz -= G * 0.42 * dt; me.z += me.vz * dt; me.x += Math.cos(me.dir) * me.v * dt; me.y += Math.sin(me.dir) * me.v * dt; me.gone += me.v * dt; const along = (me.x - w.w.x) * w.w.tx + (me.y - w.w.y) * w.w.ty, leave = (vz, name) => { add(name, 450 + w.t * 700); me.dir = Math.atan2(Math.sin(me.dir) + w.w.ny * 0.55, Math.cos(me.dir) + w.w.nx * 0.55); me.x += w.w.nx * 0.1; me.y += w.w.ny * 0.1; me.mode = 'ride'; me.wall = null; pop(vz, 'wall'); };
      if (up('ollie') || hit('ollie')) leave(over(1.0), 'Wallie'); else if (hit('flip')) { leave(over(1.1), 'Wallie'); flipNow(); } else if (me.z < 0.35 || w.t > 1.3 || along < 0 || along > w.w.L || !B.grind && w.t > 0.25) leave(1.2, 'Wallride'); return done(); }

    let vx = Math.cos(me.dir) * me.v, vy = Math.sin(me.dir) * me.v;
    if (me.mode === 'air') { const a = me.air; a.t += dt; if (a.to) { const left = Math.max(0.05, airLeft(me, a.to.z)), nx = (a.to.x - me.x) / left, ny = (a.to.y - me.y) / left, n = hyp(nx, ny) || 1, k = clamp(n, me.v * 0.7, me.v * 1.35); vx = nx / n * k; vy = ny / n * k; } me.vz -= G * (!a.to && Math.abs(me.vz) < 1.3 && a.from !== 'drop' ? 0.72 : 1) * dt; /* she hangs a moment at the top */ me.z += me.vz * dt; }
    me.x += vx * dt; me.y += vy * dt; me.gone += hyp(vx, vy) * dt;
    if (!keep(W, me, dt)) say('edge');

    // ---------- what is in the way ----------
    for (const b of W.about('boxes', me.x, me.y, 0)) { const [u, v] = inBox(b, me.x, me.y), pu = b.l + 0.22 - Math.abs(u), pv = b.w + 0.22 - Math.abs(v); if (pu <= 0 || pv <= 0) continue; const top = topAt(b, u);
      if (me.z >= top - (b.ride ? 0.13 : 0.02)) { if (me.mode === 'air' && NAMES[b.kind] && me.z > top - 0.02) me.air.over.add(b.kind); continue; }
      if (me.mode === 'air' && me.vz < 0 && b.ride && me.z > top - 0.3) { me.z = top; continue; } if (me.air && me.air.to && me.z > top - 0.5) continue; // caught by its lip
      const [n0, m0] = pu < pv ? [[Math.sign(u) || 1, 0], pu] : [[0, Math.sign(v) || 1], pv], nx = n0[0] * b.c - n0[1] * b.s, ny = n0[0] * b.s + n0[1] * b.c; if (b.slope && u < 0 && n0[0] < 0) continue; // the foot of a ramp is no wall
      if (bump(nx, ny, m0, b.kind, top)) return done(); }
    if (W.field) { let nx = 0, ny = 0, hits = 0; for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4, c = Math.cos(a), s = Math.sin(a), h = W.field.high(me.x + c * 0.26, me.y + s * 0.26); if (h > me.z + 0.24) { nx -= c; ny -= s; hits++; } } if (hits && !(me.air && me.air.to)) { const L = hyp(nx, ny); if (L < 0.2) { nx = -Math.cos(me.dir); ny = -Math.sin(me.dir); } else { nx /= L; ny /= L; } if (W.field.high(ox, oy) <= me.z + 0.24) { me.x = ox; me.y = oy; } if (bump(nx, ny, 0.03, 'stone')) return done(); } }
    // what is moving (cable cars): not something to skate through. W.traffic() → [[x, y, angle, length, width, height], ...]
    if (W.traffic) for (const [tx, ty, a, l, w, h] of W.traffic(run)) { const dx = me.x - tx, dy = me.y - ty, u = dx * Math.cos(a) + dy * Math.sin(a), v = -dx * Math.sin(a) + dy * Math.cos(a); if (Math.abs(u) < l / 2 + 0.3 && Math.abs(v) < w / 2 + 0.3 && me.z < h) { const k = (v >= 0 ? 1 : -1) * (w / 2 + 0.6) - v; me.x -= Math.sin(a) * k; me.y += Math.cos(a) * k; bail('cable car'); return done(); } }
    // the people about (crowd.js): brushed past, never ridden through; they have something to say about it
    if (W.folk && me.z < 1.6) for (const p of W.folk) { if (p.down) continue; /* flat on the ground: nothing to run into, and she can clear them */ const dx = me.x - p.x, dy = me.y - p.y; if (dx > 0.6 || dx < -0.6 || dy > 0.6 || dy < -0.6) continue; const d = hyp(dx, dy) || 1e-3; if (d >= 0.58) continue; me.x += dx / d * (0.58 - d); me.y += dy / d * (0.58 - d); me.v *= 1 - dt * 3; if (!(p.met > run.clock)) { p.met = run.clock + 2500; const mx = -dx / d, my = -dy / d, into = Math.max(0, Math.cos(me.dir) * mx + Math.sin(me.dir) * my), hard = into * me.v, off = Math.cos(me.dir) * my - Math.sin(me.dir) * mx, side = Math.abs(off) > 0.08 ? Math.sign(off) : run.rand() < 0.5 ? 1 : -1, turn = hard > 2.4 ? 0.75 * into * side : 0, c = Math.cos(turn), s = Math.sin(turn), nx = mx * c - my * s, ny = mx * s + my * c; if (turn) me.dir -= side * 0.42 * into; /* they go one way and the board the other */ say('person', { who: p, hard, nx, ny }); if (hard > 7.6 && me.mode !== 'air') { bail('person'); return done(); } me.v *= 1 - 0.5 * into * into; if (hard > 2.4 && me.mode === 'manual') endManual(); } }
    for (const p of W.about('posts', me.x, me.y, 0)) { const dx = me.x - p.x, dy = me.y - p.y, d = hyp(dx, dy) || 1e-3, need = p.r + 0.24; if (d >= need) continue; if (p.water && me.mode === 'air' && (d < p.r - 0.3 || me.z > p.water)) { if (me.z <= p.water && me.vz < 0) { me.z = p.water; bail('water'); me.v *= 0.3; return done(); } continue; } if (p.water && d < p.r - 0.4) continue; if (me.z > p.h - 0.05) { if (me.mode === 'air' && NAMES[p.kind]) me.air.over.add(p.kind); continue; } if (p.soft) { me.x += dx / d * (need - d); me.y += dy / d * (need - d); me.v *= 1 - dt * 2; if (!(me.brush > run.clock)) { me.brush = run.clock + 900; say('scrape', { kind: p.kind }); } continue; } if (bump(dx / d, dy / d, need - d, p.kind, p.h)) return done(); }
    for (const w of W.about('walls', me.x, me.y, 0)) { const dx = me.x - w.x, dy = me.y - w.y, along = dx * w.tx + dy * w.ty; if (along < -0.2 || along > w.L + 0.2) continue; const d = dx * w.nx + dy * w.ny; if (d > HEAD || d < -1.6) continue; const into = -(Math.cos(me.dir) * w.nx + Math.sin(me.dir) * w.ny);
      if (into > 0.05 && into < 0.88 && (B.grind || me.hunt) && me.v > 3.8 && !me.flip) { const way = Math.sign(Math.cos(me.dir) * w.tx + Math.sin(me.dir) * w.ty) || 1; me.x += w.nx * (HEAD - d); me.y += w.ny * (HEAD - d); if (me.mode === 'manual') endManual(); me.dir = Math.atan2(w.ty * way, w.tx * way); me.mode = 'wall'; me.wall = { w, way, t: 0, side: way * (w.nx * -w.ty + w.ny * w.tx) > 0 ? 1 : -1 }; me.z = Math.max(me.z, 0.5); me.vz = Math.max(me.vz, 3.6); me.air = null; me.aim = null; me.hunt = 0; me.grab = null; me.charge = 0; say('wallride'); return done(); }
      if (bump(w.nx, w.ny, HEAD - d, 'wall')) return done(); }
    // hit something: a glancing touch slides along it, a square one at speed is a fall, a square one at a crawl is a stop
    function bump(nx, ny, out, kind, tall = 9) { me.x += nx * out; me.y += ny * out; const c = Math.cos(me.dir), s = Math.sin(me.dir), into = -(c * nx + s * ny); if (into <= 0.02) return false; if (into > 0.62 && me.v * into > 5.2) { bail(kind, tall); return true; } const tx = c + nx * into, ty = s + ny * into, L = hyp(tx, ty); if (L > 0.12) me.dir = Math.atan2(ty, tx); me.v *= 1 - into * 0.55; if (into > 0.55 && me.v < 5.2) { me.v = Math.min(me.v, 1.6); me.dir = open(W, me); } /* nose to a wall at a crawl: turned to where there is room */ me.aim = null; if (into > 0.3) say('scrape', { kind }); return false; }

    // ---------- up and down ----------
    const under = {}, floor = floorAt(W, me.x, me.y, Math.max(me.z, oz) + 0.13, under);
    if (me.mode !== 'air') { const climb = (floor - oz) / Math.max(dt, 1e-4); if (floor >= me.z - 0.06) { me.z = floor; me.rise = floor > oz + 1e-4 ? lerp(me.rise || 0, climb, 0.5) : (me.rise || 0) * 0.6; if (under.box && under.box.slope) me.ramp = under.box; } else { const r = me.rise || 0, off = r > 0.6; pop(off ? r * 0.62 + 2.9 + (B.ollie || me.was.ollie ? 1.3 : 0) : 0.4, off ? 'ramp' : 'drop'); me.rise = 0; } // over a lip: thrown up it, or just off the end
      me.floor = floor; if (me.mode === 'ride' && cb.pts > 0) { cb.t -= dt; if (cb.t <= 0) bank(); } if (me.mode === 'ride' && me.v > 3 && !solid(W, me.x, me.y, me.z, 0.7)) me.safe = [me.x, me.y, me.dir]; }
    else { const a = me.air; me.rise = 0;
      // turning in the air: the stick, or a shoulder button, whichever way; the skater comes down the way they are nearest to facing
      const turning = inp.spin || (Math.abs(x) > 0.55 && !me.aim && !a.to && a.t > 0.12 ? -Math.sign(x) : 0); if (turning) { me.spinV = lerp(me.spinV || 0, turning * 7.4, Math.min(1, dt * 9)); } else { const to = Math.round(me.spin / Math.PI) * Math.PI; me.spinV = (to - me.spin) * 9; } me.spin += me.spinV * dt; a.turned += me.spinV * dt;
      if (hit('flip') && !me.grab && a.t > 0.03) { /* the press that popped her is not a second one */ const TW = T.TWICE; if (!me.flip) flipNow(); else if (!me.flip.twice && TW[me.flip.key] && me.flip.t < me.flip.dur * 0.7) { const key = TW[me.flip.key]; me.flip = { key, t: me.flip.t, twice: true, ...T.FLIPS[key] }; say('flip', { name: T.FLIPS[key].name }); } }
      if (B.grab && !me.flip && !me.grab && (hit('grab') || a.reach) && a.t > 0.10) { const key = T.grabFor(px, py); me.grab = { key, t: 0, ...T.GRABS[key] }; a.reach = false; say('grab', { name: T.GRABS[key].name }); }
      if (me.grab) { me.grab.t += dt; const near = me.vz < 0 && me.z - floor < 0.42; if (!B.grab || near) { if (me.grab.t > 0.14) { add(me.grab.name, 250 + me.grab.t * 900); a.flips++; } me.grab = null; } } // let go in time for the ground, with nobody having to count
      if (me.flip) { me.flip.t += dt * (me.vz < 0 && me.z - floor < 0.5 ? 1.5 : 1); if (me.flip.t >= me.flip.dur) { add(me.flip.name, me.flip.pts * (a.flips ? 1.25 : 1)); a.flips++; me.flip = null; } }
      const caught = me.vz < 0.6 ? land() : null; if (caught) { const { e, t } = caught, d = Math.cos(me.dir) * e.tx + Math.sin(me.dir) * e.ty, way = d >= 0 ? 1 : -1, across = Math.abs(d) < 0.62 || inp.across; for (const k of a.over) if (e.name !== k) add(NAMES[k], 350); half(a); me.mode = 'grind'; me.vz = 0; me.flip = null; me.spin = 0; me.grind = { e, t, from: t, way, name: T.grindFor(px, across, py) }; me.air = null; me.aim = null; me.hunt = 0; me.bal = 0; me.balV = (run.rand() - 0.5) * 0.7; me.charge = 0; say('grind', { name: me.grind.name, sort: e.sort }); return done(); }
      if (me.z <= floor && me.vz <= 0) { if (me.flip && me.flip.t < me.flip.dur * 0.72) { bail('landing'); return done(); } if (me.flip) { add(me.flip.name, me.flip.pts * 0.8); a.flips++; me.flip = null; }
        me.grab = null; for (const k of a.over) { add(NAMES[k], k === 'car' ? 700 : 350); a.flips++; } const F = (W.flights || []).find(f => a.z > f.h - 0.1 && floor < 0.1 && hyp(a.at[0] - f.lip[0], a.at[1] - f.lip[1]) < 5 && hyp(me.x - f.foot[0], me.y - f.foot[1]) < 7); if (F) add(`${F.n} stair`, 300 + F.n * 90); half(a);
        // How she comes down matters. Square to the way she is going, the wheels take it and she keeps her speed; part way round, the board scrubs and shakes
        // straight; nearly side on and quick, it stops and she does not. Coming down a hill, some of the drop turns into speed
        const askew = me.spin - Math.round(me.spin / Math.PI) * Math.PI, off = Math.abs(askew), clean = off < 0.24 && a.flips > 0; if (off > 1.22 && me.v > 6.2) { me.z = floor; bail('landing'); return done(); }
        me.fell = -me.vz; me.z = me.floor = floor; me.vz = 0; me.mode = 'ride'; me.landT = clamp(0.16 + me.fell * 0.025, 0.2, 0.4); if (off > 0.45) { me.v *= 1 - 0.36 * clamp((off - 0.45) / 1.1, 0, 1); me.slip = askew; me.slipV = 0; me.shaky = Math.max(me.shaky, clamp(off, 0.4, 1)); } else if (me.fell > 7.4) me.v *= 0.93; if (fall > 0.02 && me.fell > 2) me.v = Math.min(TOP, me.v + me.fell * fall * 0.55); if (clean) me.v = Math.min(TOP, me.v + 0.35); me.stroke = 0; me.easing = true; me.air = null; me.aim = null; me.hunt = 0; me.spinFrom = me.spin; me.spin = wrap(me.spin); me.spin -= Math.round(me.spin / Math.PI) * Math.PI; if (!a.flips && a.from === 'ramp') add('Air', 200, true); else if (!a.flips && a.from === 'ollie' && a.t > 0.3) add('Ollie', 100, true); say('land', { hard: me.fell, clean, rough: off > 0.45 }); } }
    function half(a) { const n = Math.round(Math.abs(a.turned) / Math.PI) * 180; if (n >= 180) { add(`${a.turned > 0 ? 'Backside' : 'Frontside'} ${n}°`, n * 1.6); a.turned = 0; a.flips++; } }
    // an edge under the board as it comes down
    function land() { let best = null; for (const e of W.about('edges', me.x, me.y, 0)) { const dx = me.x - e.x, dy = me.y - e.y, t = dx * e.tx + dy * e.ty; const left = Math.cos(me.dir) * e.tx + Math.sin(me.dir) * e.ty >= 0 ? e.L - t : t; if (t < -0.35 || t > e.L + 0.35 || left < Math.min(0.5, e.L * 0.2)) continue; const d = Math.abs(dx * -e.ty + dy * e.tx), z = e.z + e.dz * clamp(t, 0, e.L), sure = B.grind || me.hunt > 0 || Boolean(me.air.to); if (d > (sure ? 0.62 : e.sort === 'rail' ? 0.3 : 0) || me.z > z + (sure ? 0.12 : 0.05) || me.z < z - 0.42) continue; if (e.sort !== 'rail' && !sure) continue; if (me.flip && me.flip.t < me.flip.dur * 0.6) continue; if (!best || d < best.d) best = { e, t: clamp(t, 0.02, e.L - 0.02), d }; } return best; }
    done();

    function done() { me.was = B; if (W.along) W.along(me); const left = run.secs - run.clock / 1000; if (left <= 0 && !run.over && (me.mode === 'ride' && !cb.pts || me.mode === 'bail' || left < -8)) { if (me.mode !== 'bail') bank(); run.over = true; say('finish', { score: run.score }); } }
  }

  // seconds in the air to go up over something h metres higher and come down on it, popped just high enough
  const airFor = h => { const v = Math.sqrt(2 * G * Math.max(0.1, h + 0.42)); return (v + Math.sqrt(Math.max(0, v * v - 2 * G * h))) / G; }, airLeft = (me, z) => (me.vz + Math.sqrt(Math.max(0, me.vz * me.vz + 2 * G * (me.z - z)))) / G;
  // the best edge ahead to grind: { e, x, y, z }, the point on it to come down on
  function seek(W, me) {
    let best = null; const c = Math.cos(me.dir), s = Math.sin(me.dir); for (const e of W.about('edges', me.x + c * 7, me.y + s * 7, 1)) { const low = e.z + e.dz * e.L / 2 - me.z; if (low > 1.25 || low < -1.4) continue; const reach = Math.max(1.4, me.v * airFor(e.z - me.z)), way = c * e.tx + s * e.ty >= 0 ? 1 : -1, hx = me.x + c * reach, hy = me.y + s * reach; let t = (hx - e.x) * e.tx + (hy - e.y) * e.ty; const lo = way > 0 ? 0.35 : Math.min(e.L * 0.5, e.L - 0.35), hi = way > 0 ? Math.max(e.L * 0.5, 0.35) : e.L - 0.35; t = clamp(t, Math.min(lo, hi), Math.max(lo, hi)); const X = e.x + e.tx * t, Y = e.y + e.ty * t, dx = X - me.x, dy = Y - me.y, d = hyp(dx, dy), ahead = dx * c + dy * s, turn = Math.abs(wrap(Math.atan2(dy, dx) - me.dir)); if (ahead < 0.6 || d > 15 || turn > 0.75) continue; const cost = d * 0.5 + turn * 12 + (1 - Math.abs(c * e.tx + s * e.ty)) * 3 - (e.sort === 'rail' ? 0.8 : 0) - Math.min(4, e.L * 0.2); if (!best || cost < best.cost) best = { e, x: X, y: Y, z: e.z + e.dz * t, cost }; } return best;
  }
  const facing = (W, me, far) => { for (const w of W.about('walls', me.x, me.y, 0)) { const dx = me.x - w.x, dy = me.y - w.y, d = dx * w.nx + dy * w.ny, t = dx * w.tx + dy * w.ty; if (d > 0 && d < far && t > 0 && t < w.L && -(Math.cos(me.dir) * w.nx + Math.sin(me.dir) * w.ny) > 0.05) return w; } return null; };
  // is this spot inside something at this height?
  function solid(W, x, y, z, pad = 0.2) {
    if (W.field && W.field.high(x, y) > z + 0.24) return true;
    for (const b of W.about('boxes', x, y, 0)) { const [u, v] = inBox(b, x, y); if (Math.abs(u) < b.l + pad && Math.abs(v) < b.w + pad && z < topAt(b, u) - 0.14) return true; } for (const p of W.about('posts', x, y, 0)) if (!p.soft && hyp(x - p.x, y - p.y) < p.r + pad && z < p.h) return true;
    for (const w of W.about('walls', x, y, 0)) { const dx = x - w.x, dy = y - w.y, t = dx * w.tx + dy * w.ty, d = dx * w.nx + dy * w.ny; if (t > 0 && t < w.L && d < pad && d > -1.2) return true; } return false;
  }
  // which way there is room to go from here: as near as can be to the way they were going, or back towards the street
  function open(W, me) { const home = W.near ? W.near(me.x, me.y) : null, first = home && home.d > 9 ? Math.atan2(home.y - me.y, home.x - me.x) : me.dir; for (let k = 0; k <= 12; k++) for (const s of k ? [1, -1] : [1]) { const a = first + s * k * Math.PI / 12; let ok = true; for (let d = 0.6; d < 6 && ok; d += 0.6) if (solid(W, me.x + Math.cos(a) * d, me.y + Math.sin(a) * d, me.z, 0.25)) ok = false; if (ok) return wrap(a); } return wrap(first + Math.PI); }
  // no further from the streets that are built than this: turned gently back before it, and held at it
  function keep(W, me, dt) { if (!W.near || !W.reach) return true; const q = W.near(me.x, me.y); me.out = q.d; if (q.d < W.reach - 8) return true; const back = Math.atan2(q.y - me.y, q.x - me.x), k = clamp((q.d - W.reach + 8) / 8, 0, 1); if (me.mode !== 'air') me.dir = wrap(me.dir + clamp(wrap(back - me.dir), -1, 1) * k * 4 * dt); if (q.d > W.reach) { me.x += Math.cos(back) * (q.d - W.reach); me.y += Math.sin(back) * (q.d - W.reach); return false; } return true; }

  // A player that skates by itself, along the course: onto what can be ground, off the ramps with a flip, over what is in the way. The tests use it to
  // see what a run is worth, and the films to have somebody skating; it is not in the game. path(x, y) → the way the street goes and how far off its middle
  function auto(run, path = run.world.near, list = run.world.things || []) {
    const me = run.me, bot = run.bot || (run.bot = { n: 0, wait: 0, things: list.map(f => ({ ...f, passed: false })) }), things = bot.things, out = { x: 0, y: 0.8 }; bot.n++; bot.wait = Math.max(0, bot.wait - 1); if (me.mode === 'grind') { out.x = clamp(-(me.bal * 2.4 + me.balV * 0.9), -1, 1); out.grind = bot.n % 2 > 0 && false; return out; } if (me.mode === 'manual') { out.x = clamp(-(me.bal * 2.4 + me.balV * 0.9), -1, 1); out.manual = true; return out; }
    if (me.mode === 'air') { const left = airLeft(me, me.floor); if (!me.flip && !me.air.to && !me.air.flips && left > 0.5 && !me.was.flip) out.flip = true; if (me.air.to) out.grind = true; return out; } if (me.mode === 'bail') return out;
    const p = path(me.x, me.y), next = things.find(f => !f.passed && (f.x - me.x) * p.tx + (f.y - me.y) * p.ty > -0.5), ahead = next ? (next.x - me.x) * p.tx + (next.y - me.y) * p.ty : 99; for (const f of things) if (!f.passed && (f.x - me.x) * p.tx + (f.y - me.y) * p.ty < -1) f.passed = true;
    const aim = next && ahead < 34 ? Math.atan2(next.y - me.y, next.x - me.x) : Math.atan2(p.ty - (p.off / 9) * p.tx * 0 + 0, p.tx), to = next && ahead < 34 ? aim : Math.atan2(p.ty * 10 - p.tx * p.off, p.tx * 10 + p.ty * p.off); out.x = clamp(-wrap(to - me.dir) * 3.2, -1, 1);
    if (next && ahead < 9 && (next.type === 'rail' || next.type === 'ledge')) out.grind = !me.was.grind; else if (next && next.type === 'block' && ahead < me.v * 0.30 + 0.6) out.ollie = !me.was.ollie; return out;
  }
  window.FBRoam = { survey, city, clear, offers, world, lay, newRun, step, auto, floorAt, solid, seek, CRUISE, FAST, TOP, COMBO };
})();
