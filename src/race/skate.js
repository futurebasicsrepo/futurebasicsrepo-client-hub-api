/* Future Basics: City Circuit, the skate run. A second way to play a city: on a board, down a stretch of its course, for points.
 *
 * The run is a stretch of the city's course (from one of its points to another, set in scripts/race/cities.mjs) with things to skate laid
 * along it: rails and ledges to grind, kickers to launch from, and hydrants, cones, benches and crates to ollie over. The skater rolls on
 * her own; the stick carves across the road (up pushes harder, down slows), Ollie pops (held longer, higher), and Trick flips the board in
 * the air (the stick picks which flip) or, on the ground, holds a manual. Landing on a rail or a ledge grinds it, and a grind or a manual
 * is kept by balancing with the stick.
 *
 * Tricks done one after another are a combo: each adds its points and one to the multiplier, and the combo is banked (points × multiplier)
 * when the skater has rolled a moment without a trick. A bail loses the combo. The run ends at the end of the stretch; the score is what
 * was banked.
 *
 * This file is the rules (plan, newRun, step: no browser needed, so the tests run them) and the picture (build: the skater, her board and
 * the things on the road). game.js starts a run and draws it; the hub checks a winning score (src/race.js, checkSkate).
 */
(function () {
  'use strict';
  const HALF = 8;                                   // half the road's width, as in game.js
  const G = 15;                                     // gravity, m/s²: quicker than the real thing, as a game's is
  const CRUISE = 12, FAST = 16.5, SLOW = 4.5;       // rolling speed, pushed (stick up) and slowed (stick down), m/s
  const ACROSS = 6.2;                               // how fast a full stick carves across the road, m/s
  const COMBO = 1.7;                                // seconds of plain rolling before a combo is banked
  const DOWN = 34, HILL = 7;                         // what a hill adds: metres a second for each whole of its grade (a fifth is a 20% hill), and the most it can
  const MOST = 12;                                  // the multiplier goes no higher
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), lerp = (a, b, t) => a + (b - a) * t;
  const rng = seed => { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };

  // The flips: points, how long the board takes to come round, and how it turns (roll: about its length; yaw: flat, in whole turns).
  const FLIPS = {
    kickflip: { name: 'Kickflip', pts: 500, dur: 0.42, roll: 1, yaw: 0 },
    heelflip: { name: 'Heelflip', pts: 500, dur: 0.42, roll: -1, yaw: 0 },
    shove: { name: 'Pop Shove-it', pts: 400, dur: 0.38, roll: 0, yaw: 0.5 },
    varial: { name: 'Varial Flip', pts: 700, dur: 0.5, roll: 1, yaw: 0.5 },
    tre: { name: '360 Flip', pts: 1000, dur: 0.58, roll: 1, yaw: 1 },
    varialheel: { name: 'Varial Heelflip', pts: 750, dur: 0.5, roll: -1, yaw: -0.5 },
    hardflip: { name: 'Hardflip', pts: 900, dur: 0.54, roll: 1, yaw: -0.5 },
    shove360: { name: '360 Shove-it', pts: 800, dur: 0.52, roll: 0, yaw: 1 },
    laser: { name: 'Laser Flip', pts: 1200, dur: 0.62, roll: -1, yaw: -1 },
    double: { name: 'Double Kickflip', pts: 950, dur: 0.6, roll: 2, yaw: 0 },
    doubleheel: { name: 'Double Heelflip', pts: 950, dur: 0.6, roll: -2, yaw: 0 },
  };
  // Trick pressed a second time early in a flip turns it into the bigger one
  const TWICE = { kickflip: 'double', heelflip: 'doubleheel', shove: 'shove360', varial: 'tre', varialheel: 'laser' };
  // The grabs: Ollie pressed again in the air takes hold of the board, for as long as it is held. hand: F the front hand, B the back one;
  // at: where on the board it takes hold (along it, and across: + the heel side).
  const GRABS = {
    indy: { name: 'Indy', hand: 'B', at: [-0.02, -0.13] }, melon: { name: 'Melon', hand: 'F', at: [0.04, 0.13] }, stale: { name: 'Stalefish', hand: 'B', at: [-0.06, 0.13] },
    nose: { name: 'Nosegrab', hand: 'F', at: [0.4, 0] }, tail: { name: 'Tailgrab', hand: 'B', at: [-0.4, 0] },
  };
  // The grinds, and what each is worth beside a plain 50-50. slide: the board sits across the rail; tip: which truck carries it.
  const GRINDS = { '50-50': { k: 1 }, '5-0': { k: 1.15, tip: -1 }, Nosegrind: { k: 1.15, tip: 1 }, Crooked: { k: 1.3, tip: 1, skew: 0.35 }, Smith: { k: 1.3, tip: -1, skew: -0.32 },
    Boardslide: { k: 1.1, slide: 1 }, Noseslide: { k: 1.25, slide: 1, along: 0.3 }, Tailslide: { k: 1.25, slide: 1, along: -0.3 } };
  // which flip the stick asks for when Trick is pressed: none a kickflip, left a heelflip, right a shove-it, up a 360 flip, down a varial,
  // and the corners the harder ones (up-left a laser flip, up-right a 360 shove-it, down-left a varial heelflip, down-right a hardflip)
  const flipFor = (x, y) => { const ax = Math.abs(x), ay = Math.abs(y); if (Math.min(ax, ay) > 0.45) return y > 0 ? (x < 0 ? 'laser' : 'shove360') : (x < 0 ? 'varialheel' : 'hardflip'); return ay > ax && ay > 0.4 ? (y > 0 ? 'tre' : 'varial') : ax > 0.4 ? (x < 0 ? 'heelflip' : 'shove') : 'kickflip'; };
  // which grab: none an Indy, left a Melon, right a Stalefish, up the nose, down the tail
  const grabFor = (x, y) => Math.abs(y) > Math.abs(x) && Math.abs(y) > 0.4 ? (y > 0 ? 'nose' : 'tail') : Math.abs(x) > 0.4 ? (x < 0 ? 'melon' : 'stale') : 'indy';
  // and which grind, as the board lands on the rail: the stick picks the truck (right the nose, left the tail, up crooked, down a smith);
  // with Trick held the board goes across the rail (a boardslide; up on its nose, down on its tail)
  const grindFor = (x, trick, y = 0) => { const up = Math.abs(y) > Math.abs(x) && Math.abs(y) > 0.4; return trick ? (up ? (y > 0 ? 'Noseslide' : 'Tailslide') : 'Boardslide') : up ? (y > 0 ? 'Crooked' : 'Smith') : x > 0.4 ? 'Nosegrind' : x < -0.4 ? '5-0' : '50-50'; };
  const GAPS = { hydrant: 'Hydrant hop', cones: 'Cone gap', bench: 'Bench gap', crate: 'Crate gap' };

  // ---------- the run laid out: a stretch of the course, and what stands on it ----------
  // spec: { from, to (points of the course), target (the score that wins), name }. The same seed lays the same run.
  // ground: the height of the street at (x, y), for a run on a hill (hills.js); without it the run is level.
  function plan(track, spec = {}, seed = 7, ground = null) {
    const P = track.P, n = track.n, from = spec.from ?? 0, to = spec.to ?? n - 1, pts = []; let s = 0;
    for (let i = from; i <= to; i++) { const p = P[i % n], q = P[(i + 1) % n]; pts.push({ x: p.x, y: p.y, tx: p.tx, ty: p.ty, s, i: i % n, z: ground ? ground(p.x, p.y) : 0 }); s += Math.hypot(q.x - p.x, q.y - p.y); }
    const length = pts[pts.length - 1].s, r = rng(seed), feats = [], LANES = spec.lanes || [-4.8, -1.6, 1.6, 4.8], pick = () => { const v = r() * 10; return v < 3 ? 'rail' : v < 5.4 ? 'ledge' : v < 7.4 ? 'kicker' : 'block'; };
    const lay = (kind, at, lane) => {
      if (kind === 'rail') { const len = 9 + r() * 8; feats.push({ type: 'rail', s0: at, s1: at + len, off: lane, h: 0.55, w: 0.12 }); return len; }
      if (kind === 'ledge') { const len = 10 + r() * 8; feats.push({ type: 'ledge', s0: at, s1: at + len, off: lane, h: 0.45, w: 0.7 }); return len; }
      if (kind === 'kicker') { feats.push({ type: 'kicker', s0: at, s1: at + 2.6, off: lane, h: 0.8, w: 2.2 }); return 2.6 + 12; } // and room to land
      const what = ['hydrant', 'cones', 'bench', 'crate'][Math.floor(r() * 4)], w = what === 'hydrant' ? 0.5 : what === 'cones' ? 2.6 : what === 'bench' ? 1.9 : 1;
      feats.push({ type: 'block', what, name: GAPS[what], s0: at, s1: at + (what === 'bench' ? 0.6 : 0.5), off: lane, h: what === 'cones' ? 0.5 : 0.7, w }); return 0.6;
    };
    let at = 55, last = '';
    while (at < length - 70) {
      let kind = pick(); while (kind === last) kind = pick(); last = kind;
      const li = Math.floor(r() * 4), used = lay(kind, at, LANES[li]);
      // now and then a second thing beside the first, well across the road: two lines to choose between
      if (r() < 0.4) { const other = LANES[(li + 2) % 4]; lay(kind === 'rail' || kind === 'ledge' ? (r() < 0.5 ? 'block' : 'kicker') : 'rail', at + 1, other); }
      at += used + (15 + r() * 12) * (1 + 3.2 * Math.max(0, gradeAt(pts, at))); // further apart where the hill makes her faster
    }
    feats.sort((a, b) => a.s0 - b.s0);
    // what climbs the other way: cable cars on their own track, each met once on the way down
    const movers = []; if (spec.cars) for (let i = 0, s = spec.cars.first; s < length + spec.cars.speed * 170; i++, s += spec.cars.every) movers.push({ s0: s, v: -spec.cars.speed, off: spec.cars.off, w: 2.4, len: 8.4 });
    return { from, to, pts, length, feats, movers, target: spec.target || 25000, name: spec.name || '' };
  }
  // how steeply the street falls, s metres along it: 0.2 is a fifth, a 20% hill
  function gradeAt(pts, s) { let i = Math.max(0, Math.min(pts.length - 2, Math.floor(s / (pts[pts.length - 1].s / (pts.length - 1))))); while (i > 0 && pts[i].s > s) i--; while (i < pts.length - 2 && pts[i + 1].s <= s) i++; const g = j => { const a = pts[Math.max(0, j)], b = pts[Math.min(pts.length - 1, Math.max(0, j) + 1)]; return b.s > a.s ? (a.z - b.z) / (b.s - a.s) : 0; }, t = (s - pts[i].s) / Math.max(1e-6, pts[i + 1].s - pts[i].s); return t < 0.5 ? lerp(g(i - 1), g(i), t + 0.5) : lerp(g(i), g(Math.min(pts.length - 2, i + 1)), t - 0.5); }
  const moverAt = (m, run) => m.s0 + m.v * run.clock / 1000;
  // where the course is, s metres along it
  const at = (course, s) => { const pts = course.pts; let lo = 0, hi = pts.length - 1; s = clamp(s, 0, course.length); while (hi - lo > 1) { const m = (lo + hi) >> 1; if (pts[m].s <= s) lo = m; else hi = m; } const a = pts[lo], b = pts[hi], k = b.s > a.s ? (s - a.s) / (b.s - a.s) : 0; return { x: lerp(a.x, b.x, k), y: lerp(a.y, b.y, k), z: lerp(a.z, b.z, k), tx: a.tx, ty: a.ty, i: a.i }; };

  const newRun = (course, seed = 1) => ({ course, clock: 0, go: false, over: false, score: 0, tricks: 0, bails: 0, best: 0, events: [], rand: rng(seed),
    combo: { pts: 0, mult: 0, t: 0, list: [] },
    me: { s: 0, off: 0, v: 0, z: 0, vz: 0, mode: 'ride', charge: 0, lean: 0, flip: null, grab: null, grind: null, man: null, air: null, bal: 0, balV: 0, bailT: 0, manualT: 0, landT: 0, pushing: false, jumpWas: false, trickWas: false } });

  // ---------- one step of the run ----------
  // inp: { x, y: the stick, -1 to 1 (y up is positive); jump, trick: held or not }. What happened is left in run.events for the game to show.
  function step(run, dt, inp) {
    if (run.over || !run.go) return;
    const me = run.me, c = run.course, cb = run.combo, x = clamp(inp.x || 0, -1, 1), y = clamp(inp.y || 0, -1, 1), jump = Boolean(inp.jump), trick = Boolean(inp.trick);
    const say = (kind, o) => run.events.push({ kind, ...(o || {}) });
    // a trick goes on the combo: its points (less each time the same one is repeated), and one more on the multiplier. A plain one adds points only.
    const add = (name, pts, plain) => { const base = name.replace(/ \d+ m$/, ''), again = cb.list.filter(n => n === base).length, got = Math.round(pts * Math.pow(0.75, again)); cb.pts += got; if (!plain) { cb.mult = Math.min(MOST, cb.mult + 1); cb.list.push(base); cb.t = COMBO; run.tricks++; } say('trick', { name, pts: got, mult: Math.max(1, cb.mult) }); };
    const bank = () => { if (!cb.pts) return; const total = cb.pts * Math.max(1, cb.mult); run.score += total; if (total > run.best) run.best = total; say('banked', { total, mult: Math.max(1, cb.mult), tricks: cb.list.length }); cb.pts = 0; cb.mult = 0; cb.t = 0; cb.list = []; };
    const bail = why => { run.bails++; say('bail', { why, lost: cb.pts * Math.max(1, cb.mult) }); cb.pts = 0; cb.mult = 0; cb.t = 0; cb.list = []; me.mode = 'bail'; me.bailT = 1.25; me.flip = null; me.grab = null; me.grind = null; me.man = null; me.air = null; me.charge = 0; me.vz = 0; };
    const pop = vz => { if (me.mode === 'manual') endManual(); me.mode = 'air'; me.vz = vz; me.air = { flips: 0, from: 'ollie', gap: null }; me.charge = 0; say('pop'); };
    const endManual = () => { const m = me.s - me.man.at; if (m > 2) add(`${me.man.nose ? 'Nose Manual' : 'Manual'} ${Math.round(m)} m`, (100 + m * 30) * (me.man.nose ? 1.15 : 1)); me.mode = 'ride'; me.man = null; me.bal = 0; me.balV = 0; };
    const endGrind = () => { const g = me.grind, m = me.s - g.at; add(`${g.name} ${Math.round(m)} m`, (250 + m * 55) * (GRINDS[g.name] || GRINDS['50-50']).k); me.grind = null; me.bal = 0; me.balV = 0; };
    // balance: it tips further the further it has tipped, it wobbles, and the stick pushes it back
    const balance = (tip, wobble) => { me.balV += (me.bal * tip * 3 + x * 6.5 + (run.rand() - 0.5) * wobble * 6) * dt; me.balV *= 1 - Math.min(1, 1.2 * dt); me.bal += me.balV * dt; return Math.abs(me.bal) <= 1; };
    const done = () => { me.jumpWas = jump; me.trickWas = trick; if (me.s >= c.length && !run.over) { if (me.mode !== 'bail') bank(); run.over = true; say('finish', { score: run.score }); } };
    run.clock += dt * 1000; me.landT = Math.max(0, me.landT - dt);

    // down: sliding to a stop, then back on the board
    if (me.mode === 'bail') { me.bailT -= dt; me.v = Math.max(0, me.v - 12 * dt); me.s = Math.min(c.length, me.s + me.v * dt); me.z = Math.max(0, me.z - 6 * dt); if (me.bailT <= 0) { me.mode = 'ride'; me.v = 3.5; me.z = 0; } return done(); }

    // speed, and across the road
    const fall = gradeAt(c.pts, me.s), want = (y > 0.35 ? FAST : y < -0.35 ? SLOW : CRUISE) + clamp(fall * DOWN, -3, HILL) * (y < -0.35 ? 0.35 : 1);
    // a cable car coming up the hill is not something to skate through
    for (const m of c.movers || []) { const ms = moverAt(m, run); if (Math.abs(ms - me.s) < m.len / 2 + 0.4 && Math.abs(me.off - m.off) < m.w / 2 + 0.3 && me.z < 2.6) { me.off = m.off + (me.off >= m.off && m.off + m.w / 2 + 0.6 < HALF - 0.7 ? 1 : -1) * (m.w / 2 + 0.6); bail('cable car'); return done(); } }
    if (me.mode === 'ride' || me.mode === 'manual') { if (me.v < want) me.v = Math.min(want, me.v + (y > 0.35 ? 5 : 3.6) * dt); else me.v = Math.max(want, me.v - (y < -0.35 ? 9 : 1.6) * dt); me.pushing = me.mode === 'ride' && me.v < want - 0.4 && !me.charge; }
    else { me.pushing = false; if (me.mode === 'grind') me.v = Math.max(6.5, me.v - 0.5 * dt); }
    if (me.mode !== 'grind') me.off = clamp(me.off - x * (me.mode === 'air' ? 3 : ACROSS) * dt, -(HALF - 0.7), HALF - 0.7); // off is to her left; the stick to the right goes right
    me.lean = lerp(me.lean, me.mode === 'grind' || me.mode === 'manual' ? me.bal : x, Math.min(1, dt * 8));
    const was = me.s; me.s += me.v * dt;
    const near = f => f.s1 >= was - 1 && f.s0 <= me.s + 1;

    if (me.mode === 'ride' || me.mode === 'manual') {
      me.z = 0;
      // a manual: on the back wheels for as long as Trick is held and the balance lasts. It keeps a combo going between one thing and the next.
      if (trick && !jump && me.v > 3) { me.manualT += dt; if (me.mode === 'ride' && me.manualT > 0.14) { me.mode = 'manual'; me.man = { at: me.s, nose: y > 0.4 }; me.bal = 0; me.balV = (run.rand() - 0.5) * 0.6; say('manual'); } }
      else { me.manualT = 0; if (me.mode === 'manual') endManual(); }
      if (me.mode === 'manual' && !balance(1.1, 2.2)) { bail('manual'); return done(); }
      // what is on the road here: a block is hit, a ledge is ridden round, a kicker throws the board up from its lip
      for (const f of c.feats) { if (!near(f)) continue; const dx = Math.abs(me.off - f.off);
        if (f.type === 'block' && dx < f.w / 2 + 0.25 && me.s >= f.s0 && was <= f.s1) { bail(f.what); return done(); }
        if (f.type === 'ledge' && dx < f.w / 2 + 0.3 && me.s >= f.s0 && me.s <= f.s1) me.off = f.off + (me.off >= f.off ? 1 : -1) * (f.w / 2 + 0.3);
        if (f.type === 'kicker' && dx < f.w / 2) { if (me.s >= f.s0 && me.s < f.s1) me.z = f.h * (me.s - f.s0) / (f.s1 - f.s0); else if (was < f.s1 && me.s >= f.s1 && was >= f.s0 - 1) { pop(3.4 + me.v * 0.34 + (jump ? 1.4 : 0)); me.air.from = 'kicker'; me.z = f.h; say('launch'); } } }
      // the ollie: held, the skater crouches (the longer, the higher); let go, the board pops
      if (me.mode !== 'air') { if (jump) me.charge = Math.min(1, me.charge + dt / 0.45); else if (me.jumpWas) pop(4.6 + 2.6 * me.charge); else me.charge = 0; }
      if (me.mode === 'ride' && cb.pts > 0) { cb.t -= dt; if (cb.t <= 0) bank(); }
    } else if (me.mode === 'air') {
      me.vz -= (G - me.v * (gradeAt(c.pts, me.s) - gradeAt(c.pts, was)) / Math.max(dt, 1e-4)) * dt; me.z += me.vz * dt; // over a crest the street drops away under her
      // a flip: started by Trick, and it must come round before the board comes down
      if (trick && !me.trickWas && !me.grab) {
        if (!me.flip) { const key = flipFor(x, y); me.flip = { key, t: 0, ...FLIPS[key] }; say('flip', { name: FLIPS[key].name }); }
        else if (!me.flip.twice && TWICE[me.flip.key] && me.flip.t < me.flip.dur * 0.6) { const key = TWICE[me.flip.key]; me.flip = { key, t: me.flip.t, twice: true, ...FLIPS[key] }; say('flip', { name: FLIPS[key].name }); } }
      // a grab: Ollie pressed again in the air; it pays for as long as it is held, and must be let go before the board comes down
      if (jump && !me.jumpWas && !me.flip && !me.grab) { const key = grabFor(x, y); me.grab = { key, t: 0, ...GRABS[key] }; say('grab', { name: GRABS[key].name }); }
      if (me.grab) { me.grab.t += dt; if (!jump) { if (me.grab.t > 0.18) { add(me.grab.name, 250 + me.grab.t * 900); me.air.flips++; } me.grab = null; } }
      if (me.flip) { me.flip.t += dt; if (me.flip.t >= me.flip.dur) { add(me.flip.name, me.flip.pts * (me.air.flips ? 1.25 : 1)); me.air.flips++; me.flip = null; } }
      for (const f of c.feats) { if (!near(f)) continue; const dx = Math.abs(me.off - f.off);
        // over a block: cleared if the board is above it, and the gap is named when the board lands
        if (f.type === 'block' && dx < f.w / 2 + 0.25 && me.s >= f.s0 && was <= f.s1) { if (me.z < f.h - 0.12) { bail(f.what); return done(); } if (!f.done) { f.done = true; me.air.gap = f.name; } }
        // coming down onto a rail or a ledge: the board locks on and grinds
        if ((f.type === 'rail' || f.type === 'ledge') && me.vz < 0 && dx < (f.type === 'ledge' ? 0.95 : 0.7) && me.s >= f.s0 && me.s <= f.s1 - 0.6 && me.z <= f.h + 0.1 && me.z >= f.h - 0.4) {
          if (me.flip || me.grab) { bail('rail'); return done(); }
          if (me.air.gap) add(me.air.gap, 350);
          me.mode = 'grind'; me.z = f.h; me.vz = 0; me.grind = { f, on: f.type === 'ledge' ? f.off + (me.off < f.off ? -1 : 1) * (f.w / 2 - 0.03) : f.off, at: me.s, name: grindFor(x, trick, y) }; me.air = null; me.bal = 0; me.balV = (run.rand() - 0.5) * 0.8; say('grind', { name: me.grind.name }); break; } }
      if (me.mode === 'air' && me.z <= 0 && me.vz < 0) {
        if (me.flip || me.grab) { bail('landing'); return done(); }
        const a = me.air; me.z = 0; me.vz = 0; me.mode = 'ride'; me.air = null; me.landT = 0.3;
        if (a.gap) add(a.gap, 350); else if (!a.flips && a.from === 'kicker') add('Air', 200, true); else if (!a.flips && a.from === 'ollie') add('Ollie', 100, true);
        say('land'); }
    } else if (me.mode === 'grind') {
      const g = me.grind, f = g.f; me.z = f.h; me.off += (g.on - me.off) * Math.min(1, dt * 16); // a rail is ridden along its top, a ledge along the steel of its nearer edge
      if (!balance(1.5, 2.6 + (me.s - g.at) * 0.08)) { bail('grind'); return done(); }
      if (jump) me.charge = Math.min(1, me.charge + dt / 0.45);
      else if (me.jumpWas) { endGrind(); pop(4.2 + 2.4 * me.charge); me.air.from = 'grind'; }
      else if (me.s >= f.s1) { endGrind(); me.mode = 'air'; me.vz = 1.4; me.air = { flips: 0, from: 'grind', gap: null }; }
    }
    done();
  }

  // A player that plays the run by itself, well but not perfectly: it lines up each thing, ollies onto rails and over blocks, flips off
  // kickers and keeps its balance. The tests use it to see what a run is worth; it is not in the game.
  function auto(run) {
    const me = run.me, c = run.course, bot = run.bot || (run.bot = { tap: 0 }), out = { x: 0, y: 0, jump: false, trick: false };
    if (me.mode === 'grind' || me.mode === 'manual') { out.x = clamp(-(me.bal * 2.4 + me.balV * 0.9), -1, 1); return out; }
    if (me.mode === 'air') { const left = (me.vz + Math.sqrt(Math.max(0, me.vz * me.vz + 2 * G * Math.max(0, me.z)))) / G, rail = c.feats.some(f => (f.type === 'rail' || f.type === 'ledge') && Math.abs(f.off - me.off) < 1.2 && f.s1 > me.s && f.s0 < me.s + me.v * left + 1); // no flip on the way down to a rail
      if (!rail && !me.flip && me.air && !me.air.flips && left > 0.5 && !me.trickWas) out.trick = true; return out; }
    if (me.mode !== 'ride') return out;
    const next = c.feats.find(f => f.s1 > me.s + 0.3 && !f.passed); if (!next) return out;
    const d = next.s0 - me.s, aim = next.type === 'kicker' || next.type === 'rail' || next.type === 'ledge' || next.type === 'block' ? next.off : me.off;
    if (d < 45) out.x = clamp((me.off - aim) * 1.6, -1, 1);
    if (d < -0.5 && next.type !== 'kicker') next.passed = true; if (next.type === 'kicker' && me.s > next.s1) next.passed = true;
    const lined = Math.abs(me.off - next.off) < 0.35;
    if (lined && next.type !== 'kicker' && d < (next.type === 'block' ? 0.3 : 0.34) * me.v && d > 0.4) { if (!me.jumpWas) out.jump = true; } // one tap: held this step, let go the next
    return out;
  }

  // ---------- the picture: the skater, the board, and what is on the road ----------
  function build(T, scene, course, o = {}) {
    const group = new T.Group(), night = Boolean(o.night), M = (color, x) => new T.MeshStandardMaterial({ color, roughness: 0.8, metalness: 0, ...(x || {}) });
    const BOX = new T.BoxGeometry(1, 1, 1), put = (geo, mat, list) => { if (!list.length) return null; const m = new T.InstancedMesh(geo, mat, list.length), d = new T.Object3D(); list.forEach(([x, y, z, rz, sx, sy, sz, rx], i) => { d.position.set(x, y, z); d.rotation.set(rx || 0, 0, rz || 0); d.scale.set(sx ?? 1, sy ?? 1, sz ?? 1); d.updateMatrix(); m.setMatrixAt(i, d.matrix); }); m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; group.add(m); return m; };
    const spot = (s, off) => { const p = at(course, s); return { x: p.x - p.ty * off, y: p.y + p.tx * off, a: Math.atan2(p.ty, p.tx) }; };
    // what there is to skate (park.js): rails, ledges, kickers, crates and cones. Hydrants and benches are plain shapes until their scans are in.
    const hydrants = [], caps = [], seats = [], legs = [], scans = { hydrant: [], bench: [] }, cues = { grind: [], hop: [], launch: [] };
    for (const f of course.feats) {
      const cue = f.type === 'block' ? cues.hop : f.type === 'kicker' ? cues.launch : cues.grind; for (const back of [9, 5]) { const q = spot(Math.max(0, f.s0 - back), f.off); cue.push([q.x, q.y, 0.075, q.a]); }
      if (f.type !== 'block') continue; const q = spot((f.s0 + f.s1) / 2, f.off);
      if (f.what === 'hydrant') { hydrants.push([q.x, q.y, 0.28, 0, 1, 1, 1]); caps.push([q.x, q.y, 0.58, 0, 1, 1, 1]); scans.hydrant.push([q.x, q.y, 0.02, q.a - Math.PI / 2, 0.9]); }
      else if (f.what === 'bench') { scans.bench.push([q.x, q.y, 0.02, q.a - Math.PI / 2, 0.85]); seats.push([q.x, q.y, 0.46, q.a + Math.PI / 2, 1.8, 0.42, 0.06]); seats.push([q.x + Math.cos(q.a) * 0.2, q.y + Math.sin(q.a) * 0.2, 0.68, q.a + Math.PI / 2, 1.8, 0.05, 0.3]); for (const k of [-0.8, 0.8]) { const e = spot((f.s0 + f.s1) / 2, f.off + k); legs.push([e.x, e.y, 0.22, q.a, 0.4, 0.06, 0.44]); } }
    }
    const park = window.FBPark ? window.FBPark.build(T, group, scene, { feats: course.feats, spot, night, base: o.base }) : null;
    const plain = [put(new T.CylinderGeometry(0.13, 0.17, 0.56, 12).rotateX(Math.PI / 2), M(0xb3261e, { roughness: 0.5 }), hydrants), put(new T.SphereGeometry(0.15, 12, 8), M(0xb3261e, { roughness: 0.5 }), caps), put(BOX, M(0x8a6a48, { roughness: 0.8 }), seats), put(BOX, M(0x23272b, { metalness: 0.5, roughness: 0.5 }), legs)];
    if (window.FBStreet && o.base) window.FBStreet.props(T, scene, { assets: o.base.replace(/\/real\/$/, ''), base: o.base, list: scans, night }).then(ok => { if (ok) for (const m of plain) if (m) m.visible = false; });
    // marks painted on the road before each thing, in its lane: blue to grind, yellow to hop, green to launch
    const arrow = new T.BufferGeometry(); arrow.setAttribute('position', new T.Float32BufferAttribute([-0.7, -0.5, 0, -0.25, -0.5, 0, 0.45, 0, 0, -0.25, 0.5, 0, -0.7, 0.5, 0, 0, 0, 0], 3)); arrow.setIndex([0, 1, 5, 1, 2, 5, 5, 2, 3, 5, 3, 4]);
    for (const [key, color] of [['grind', 0x35b6ff], ['hop', 0xffc83d], ['launch', 0x4be37a]]) { const m = put(arrow, new T.MeshBasicMaterial({ color, transparent: true, opacity: night ? 0.7 : 0.85, depthWrite: false, side: T.DoubleSide }), cues[key]); if (m) { m.castShadow = false; m.receiveShadow = false; m.renderOrder = 6; } }
    // the end of the run: a chequered line across the road, and a banner over it
    { const q = spot(course.length - 0.5, 0), c = document.createElement('canvas'); c.width = 256; c.height = 32; const g = c.getContext('2d'); for (let i = 0; i < 16; i++) for (let j = 0; j < 2; j++) { g.fillStyle = (i + j) % 2 ? '#141416' : '#f4f4f2'; g.fillRect(i * 16, j * 16, 16, 16); }
      const line = new T.Mesh(new T.PlaneGeometry(2, HALF * 2), new T.MeshBasicMaterial({ map: new T.CanvasTexture(c), depthWrite: false })); line.material.map.rotation = Math.PI / 2; line.material.map.center.set(0.5, 0.5); line.position.set(q.x, q.y, 0.08); line.rotation.z = q.a; line.renderOrder = 6; group.add(line);
      for (const sd of [-1, 1]) { const e = spot(course.length - 0.5, sd * (HALF + 0.6)), post = new T.Mesh(BOX, M(0x23272b, { metalness: 0.5 })); post.scale.set(0.3, 0.3, 6.4); post.position.set(e.x, e.y, 3.2); group.add(post); }
      const b = document.createElement('canvas'); b.width = 1024; b.height = 96; const bg = b.getContext('2d'); bg.fillStyle = '#c1121f'; bg.fillRect(0, 0, 1024, 96); bg.fillStyle = '#fff'; bg.font = '700 58px "Space Grotesk",Arial,sans-serif'; bg.textAlign = 'center'; bg.textBaseline = 'middle'; bg.fillText((course.name || 'FINISH').toUpperCase(), 778, 50, 420); if (window.FBWord) window.FBWord.draw(bg, 290, 48, 500, '#ffffff');
      const bt = new T.CanvasTexture(b); bt.colorSpace = T.SRGBColorSpace; const ban = new T.Mesh(new T.PlaneGeometry(HALF * 2 + 1.6, 1.5), new T.MeshBasicMaterial({ map: bt, side: T.DoubleSide })); ban.position.set(q.x, q.y, 5.9); ban.rotation.set(Math.PI / 2, 0, q.a - Math.PI / 2, 'ZXY'); group.add(ban); } // stood up across the road, facing the skater coming to it
    // ---------- the street dressed for a skate: it is an open street here, not a race track. Planters of flowers by the kerb, a hedge at the
    // back of the pavement, café tables under umbrellas, and pigeons on the road that go up as the board comes. Nothing stands where a
    // street crosses (o.cross: those points of the course). ----------
    const r = rng(23), PAVE = 5, gaps = new Set(); for (const ci of o.cross || []) for (let k = -2; k <= 2; k++) gaps.add(ci + k);
    const tubs = [], soil = [], blooms = [], hues = [], hedges = [], stems = [], shades = [], shadeCol = [], tops = [], FLOWER = [0x6f8fe0, 0x9a7fe0, 0xe58fb8, 0xf2c14e, 0xf4f1ea], CLOTH = [0xc1121f, 0xf1ece0, 0x4f6b3c, 0x1d3f6e];
    if (!o.kerbside) for (let sAt = 12, k = 0; sAt < course.length - 6; sAt += 9, k++) { if (gaps.has(at(course, sAt).i)) continue;
      for (const side of [-1, 1]) { const turn = k + (side > 0 ? 1 : 0);
        if (turn % 5 !== 4) { const q = spot(sAt, side * (HALF + PAVE - 0.7)); hedges.push([q.x, q.y, 0.56, q.a, 9.06, 0.95, 1.12]); }
        if (turn % 2 === 0) { const q = spot(sAt, side * (HALF + 1.5)), hue = FLOWER[Math.floor(r() * 4)]; tubs.push([q.x, q.y, 0.3, q.a, 3.4, 1.15, 0.6]); soil.push([q.x, q.y, 0.63, q.a, 3.25, 1, 0.14]);
          for (let b = 0; b < 52; b++) { const e = spot(sAt + (r() - 0.5) * 3.1, side * (HALF + 1.5) + (r() - 0.5) * 0.92), leaf = b < 22, sz = leaf ? 0.75 + r() * 0.6 : 0.34 + r() * 0.26; blooms.push([e.x, e.y, leaf ? 0.70 + r() * 0.10 : 0.84 + r() * 0.17, r() * 3, sz, sz, sz * (leaf ? 0.7 : 0.8)]); hues.push(leaf ? [0x3c5a2c, 0x4a6a33, 0x2f4a26][b % 3] : r() < 0.18 ? 0xe9e6dc : hue); } }
        else if (r() < 0.2) { const q = spot(sAt, side * (HALF + 2.7)); stems.push([q.x, q.y, 1.15, 0, 0.05, 0.05, 2.3]); shades.push([q.x, q.y, 2.28, 0, 1, 1, 1]); shadeCol.push(CLOTH[Math.floor(r() * CLOTH.length)]); stems.push([q.x, q.y, 0.36, 0, 0.07, 0.07, 0.72]); tops.push([q.x, q.y, 0.73, 0, 1, 1, 1]); } } }
    put(BOX, M(0x8d8a84, { roughness: 0.9 }), tubs); put(BOX, M(0x3f5a34, { roughness: 1 }), soil); put(BOX, M(0x2c3136, { metalness: 0.5, roughness: 0.5 }), stems); put(new T.CylinderGeometry(0.5, 0.5, 0.04, 14).rotateX(Math.PI / 2), M(0xe9e6df, { roughness: 0.5 }), tops);
    const tint = (m, list) => { if (m) { const c = new T.Color(); list.forEach((h, i) => m.setColorAt(i, c.setHex(h))); } return m; };
    tint(put(new T.IcosahedronGeometry(0.2, 0), M(0xffffff, { roughness: 0.85, flatShading: true }), blooms), hues); tint(put(new T.ConeGeometry(1.35, 0.5, 10).rotateX(Math.PI / 2), M(0xffffff, { roughness: 0.8, side: T.DoubleSide }), shades), shadeCol);
    { // a clipped hedge: leaves in layers, the dark inside first, the lit ones last
      const c = document.createElement('canvas'); c.width = 512; c.height = 256; const g = c.getContext('2d'), q = rng(31); g.fillStyle = '#141f10'; g.fillRect(0, 0, 512, 256); for (let i = 0; i < 9000; i++) { const t = i / 9000, v = 0.35 + t * 0.75 + (q() - 0.5) * 0.35, x = q() * 512, y = q() * 256, a = q() * 6.283, l = 3.4 + q() * 2.6; g.fillStyle = `rgb(${Math.round(62 * v)},${Math.round((84 + q() * 14) * v)},${Math.round(38 * v)})`; for (const ox of [-512, 0, 512]) { if (x + ox < -8 || x + ox > 520) continue; g.beginPath(); g.ellipse(x + ox, y, l, l * 0.48, a, 0, 6.283); g.fill(); } }
      const leafy = new T.CanvasTexture(c); leafy.colorSpace = T.SRGBColorSpace; leafy.wrapS = leafy.wrapT = T.RepeatWrapping; leafy.anisotropy = 8; leafy.repeat.set(4, 1); put(BOX, M(0xffffff, { map: leafy, roughness: 0.95 }), hedges); }
    // pigeons: a few flocks down the middle of the road. Each bird is a body and two wings; a flock sits until the board is nearly on it, then goes up.
    const flocks = [], EACH = 8, COUNT = Math.max(3, Math.min(9, Math.round(course.length / 170)));
    for (let f = 0; f < COUNT; f++) { const sAt = 90 + (f + 0.5 + (r() - 0.5) * 0.5) * (course.length - 200) / COUNT, off = (r() - 0.5) * 1.6, birds = []; if (course.feats.some(x => Math.abs(x.off - off) < 1.6 && x.s0 < sAt + 6 && x.s1 > sAt - 6)) continue;
      for (let b = 0; b < EACH; b++) { const q = spot(sAt + (r() - 0.5) * 3, off + (r() - 0.5) * 2.4), away = q.a + (r() - 0.5) * 2.6; birds.push({ x: q.x, y: q.y, a: r() * 6.283, away, sp: 5 + r() * 4, up: 2.6 + r() * 2.2, ph: r() * 6 }); } flocks.push({ s: sAt, off, t: -1, gone: false, birds, i0: flocks.length * EACH }); }
    const wingGeo = new T.BufferGeometry(); wingGeo.setAttribute('position', new T.Float32BufferAttribute([0.07, 0, 0, -0.07, 0, 0, -0.02, 0.26, 0], 3)); wingGeo.computeVertexNormals();
    const bodies = new T.InstancedMesh(new T.SphereGeometry(0.085, 7, 5), M(0x6f747b, { roughness: 0.8 }), Math.max(1, flocks.length * EACH)), wings = new T.InstancedMesh(wingGeo, M(0x8d9299, { roughness: 0.8, side: T.DoubleSide }), Math.max(1, flocks.length * EACH * 2)), bd = new T.Object3D(); bd.rotation.order = 'ZYX'; bodies.frustumCulled = wings.frustumCulled = false; bodies.userData.hill = wings.userData.hill = 'own'; bodies.castShadow = true; group.add(bodies, wings);
    const setBird = (i, b, x, y, z, yaw, flap, show) => { bd.position.set(x, y, z + (o.ground ? o.ground(x, y) : 0)); bd.rotation.set(0, 0, yaw); bd.scale.set(show ? 1.7 : 0, show ? 1 : 0, show ? 1 : 0); bd.updateMatrix(); bodies.setMatrixAt(i, bd.matrix); for (const sd of [1, -1]) { bd.rotation.set(sd * flap, 0, yaw); bd.scale.set(show ? 1 : 0, show ? sd : 0, show ? 1 : 0); bd.updateMatrix(); wings.setMatrixAt(i * 2 + (sd > 0 ? 0 : 1), bd.matrix); } };
    for (const f of flocks) f.birds.forEach((b, j) => setBird(f.i0 + j, b, b.x, b.y, 0.09, b.a, -1.35, true)); // wings folded down their sides
    // each frame: a flock the board has reached takes off, flies up and away, and is gone
    const tick = (me, dt) => { let moved = false; for (const f of flocks) { if (f.gone) continue; if (f.t < 0) { if (f.s - me.s < 11 && f.s - me.s > -3 && Math.abs(me.off - f.off) < 5) f.t = 0; else continue; }
        f.t += dt; moved = true; const done = f.t > 2.8; f.birds.forEach((b, j) => { const t = f.t, k = Math.min(1, t * 2.5); setBird(f.i0 + j, b, b.x + Math.cos(b.away) * b.sp * t * k, b.y + Math.sin(b.away) * b.sp * t * k, 0.09 + b.up * t * k + Math.sin(t * 6 + b.ph) * 0.12, b.away, Math.sin(t * 30 + b.ph) * 1.05, !done); }); if (done) f.gone = true; }
      if (moved) { bodies.instanceMatrix.needsUpdate = true; wings.instanceMatrix.needsUpdate = true; } return moved; };
    scene.add(group);
    return { group, skater: skater(T, scene, o), tick, dressed: { planters: tubs.length, flowers: blooms.length, hedges: hedges.length, umbrellas: shades.length, flocks: flocks.length, ...(park ? { park: park.tris } : {}) } };
  }

  // The skater: a figure of jointed limbs on a board. Nothing is drawn by hand frame by frame: each moment asks for where the hips, the
  // hands and the feet should be (crouched to pop, tucked in the air, arms out on a rail), the limbs bend to reach, and the figure eases
  // from one to the next. x is forward, y to her left, z up; she stands side on, left foot forward, facing the right-hand kerb.
  function skater(T, scene, o = {}) {
    const root = new T.Group(), deck = new T.Group(), body = new T.Group(); root.add(deck, body); root.rotation.order = 'ZYX'; root.userData.hill = 'own'; scene.add(root); deck.rotation.order = 'ZYX';
    const mat = (color, x) => new T.MeshStandardMaterial({ color, roughness: 0.75, metalness: 0, ...(x || {}) }), cast = m => { m.castShadow = true; m.frustumCulled = false; return m; };
    // the board: a deck with a kick at each end, grip on top and the shop's red underneath, two trucks, four wheels
    { const top = mat(0x17181a, { roughness: 0.95 }), wood = mat(0xc9a36b), c = document.createElement('canvas'); c.width = 512; c.height = 128; const g = c.getContext('2d'); g.fillStyle = '#c1121f'; g.fillRect(0, 0, 512, 128); if (window.FBWord) window.FBWord.draw(g, 256, 64, 430, '#ffffff');
      const art = new T.CanvasTexture(c); art.colorSpace = T.SRGBColorSpace; const under = new T.MeshStandardMaterial({ map: art, roughness: 0.5 });
      const slab = (len, x, z, tilt) => { const m = cast(new T.Mesh(new T.BoxGeometry(len, 0.215, 0.02), [wood, wood, wood, wood, top, under])); m.position.set(x, 0, z); m.rotation.y = tilt; deck.add(m); };
      slab(0.56, 0, 0.105, 0); slab(0.17, 0.355, 0.122, -0.24); slab(0.17, -0.355, 0.122, 0.24);
      const metal = mat(0xb9bec4, { metalness: 0.8, roughness: 0.35 }), wheel = mat(0xc9c5b8, { roughness: 0.6 }), wg = new T.CylinderGeometry(0.03, 0.03, 0.036, 12);
      for (const tx of [0.21, -0.21]) { const t = new T.Mesh(new T.BoxGeometry(0.05, 0.17, 0.03), metal); t.position.set(tx, 0, 0.075); deck.add(t); for (const wy of [0.105, -0.105]) { const w = cast(new T.Mesh(wg, wheel)); w.position.set(tx, wy, 0.03); deck.add(w); } } }
    // the figure
    const tee = mat(0x1b1c1f), pants = mat(0x5c6140), skin = mat(0xd9a577, { roughness: 0.6 }), shoe = mat(0xf2f0ea), hat = mat(0xe0a82e), Y = new T.Vector3(0, 1, 0);
    const bone = (r, len, m) => { const b = cast(new T.Mesh(new T.CapsuleGeometry(r, len, 4, 10), m)); body.add(b); return b; }, V = (x, y, z) => new T.Vector3(x, y, z);
    const A = 0.41, B = 0.42, U = 0.27, F = 0.26; // thigh, shin, upper arm, forearm
    const parts = { thF: bone(0.078, A, pants), thB: bone(0.078, A, pants), shF: bone(0.06, B, pants), shB: bone(0.06, B, pants), uaF: bone(0.05, U, tee), uaB: bone(0.05, U, tee), faF: bone(0.042, F, skin), faB: bone(0.042, F, skin), spine: bone(0.165, 0.3, tee), hips: bone(0.15, 0.1, pants) };
    const head = cast(new T.Mesh(new T.SphereGeometry(0.115, 16, 12), skin)), cap = cast(new T.Mesh(new T.SphereGeometry(0.122, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), hat)), footF = cast(new T.Mesh(new T.BoxGeometry(0.11, 0.27, 0.075), shoe)), footB = cast(new T.Mesh(new T.BoxGeometry(0.11, 0.27, 0.075), shoe)), handF = cast(new T.Mesh(new T.SphereGeometry(0.05, 8, 6), skin)), handB = cast(new T.Mesh(new T.SphereGeometry(0.05, 8, 6), skin));
    cap.rotation.x = Math.PI / 2; body.add(head, cap, footF, footB, handF, handB);
    const tmp = V(0, 0, 0), dir = V(0, 0, 0), perp = V(0, 0, 0);
    const between = (mesh, a, b) => { dir.subVectors(b, a); const L = dir.length() || 1e-6; mesh.position.copy(a).addScaledVector(dir, 0.5); mesh.quaternion.setFromUnitVectors(Y, dir.multiplyScalar(1 / L)); };
    // the joint between two bones of lengths a and b that reach from p to q, bent towards hint
    const bend = (p, q, a, b, hint, out) => { dir.subVectors(q, p); let L = dir.length() || 1e-6; const max = a + b - 0.004; if (L > max) { q.copy(p).addScaledVector(dir, max / L); dir.subVectors(q, p); L = max; } dir.multiplyScalar(1 / L); const along = (a * a - b * b + L * L) / (2 * L), up = Math.sqrt(Math.max(0, a * a - along * along)); perp.copy(hint).addScaledVector(dir, -hint.dot(dir)); if (perp.lengthSq() < 1e-6) perp.set(0, 0, 1); perp.normalize(); return out.copy(p).addScaledVector(dir, along).addScaledVector(perp, up); };
    // what the figure is easing towards, and where it is now
    const now = { hip: V(0, 0, 0.98), neck: V(0, -0.05, 1.42), fF: V(0.26, 0, 0.185), fB: V(-0.28, 0, 0.185), hF: V(0.3, -0.2, 1.0), hB: V(-0.32, -0.12, 1.0) }, want = { hip: V(0, 0, 0), neck: V(0, 0, 0), fF: V(0, 0, 0), fB: V(0, 0, 0), hF: V(0, 0, 0), hB: V(0, 0, 0) };
    const kF = V(0, 0, 0), kB = V(0, 0, 0), eF = V(0, 0, 0), eB = V(0, 0, 0), hpF = V(0, 0, 0), hpB = V(0, 0, 0), sF = V(0, 0, 0), sB = V(0, 0, 0), hintF = V(0.3, -1, 0.15), hintB = V(-0.3, -1, 0.15), hintE = V(0, 0.5, -1);
    let roll = 0, yaw = 0, pitch = 0, fall = 0, phase = 0;
    pose.push = 0; pose.fall = 0; pose.lift = 0; // how far into a push and a fall she is, and how far she is lifted to stay on top of the road
    // me: the skater in the run (step's); where: { x, y, h } on the road; t: seconds
    function pose(me, dt, t, where) {
      const air = me.mode === 'air', grind = me.mode === 'grind', bailed = me.mode === 'bail', flip = me.flip, grab = air ? me.grab : null, crouch = bailed ? 0.2 : grab ? 1.2 : flip ? 0.78 : air ? 0.62 : grind ? 0.55 : me.mode === 'manual' ? 0.35 : Math.max(me.charge * 0.95, me.landT * 2.2, me.pushing ? 0.22 : 0.12);
      const hipZ = 0.115 + lerp(0.86, 0.5, clamp(crouch, 0, 1.3)), lean = clamp(me.lean, -1, 1), lift = flip ? 0.22 : 0, wide = grind || me.mode === 'manual' ? 1 : 0;
      want.hip.set(-0.02 + (me.mode === 'manual' ? -0.1 : 0), 0.07 * crouch - lean * 0.1, hipZ + lift);
      want.neck.set(0.03 + (me.mode === 'manual' ? -0.08 : 0), -0.06 - 0.16 * crouch - lean * 0.16, hipZ + lift + 0.47 - 0.07 * crouch);
      want.fF.set(0.26, 0, 0.185 + lift); want.fB.set(-0.28, 0, 0.185 + lift);
      // pushing: the back foot leaves the board, reaches the road beside it, sweeps back and comes up again
      const pushing = me.pushing && !air && !bailed; pose.push = lerp(pose.push, pushing ? 1 : 0, Math.min(1, dt * 7));
      if (pushing) { phase = (phase + dt * 1.5) % 1; const st = phase < 0.55, k = st ? phase / 0.55 : (phase - 0.55) / 0.45; want.fB.set(st ? lerp(0.2, -0.62, k) : lerp(-0.62, 0.2, k), -0.27, st ? 0.075 : 0.075 + Math.sin(k * Math.PI) * 0.26); want.hip.x += 0.07; want.neck.x += 0.1; } else phase = 0;
      const up = air ? 0.28 : 0, out = wide ? 0.24 : 0;
      want.hF.set(0.33 + out, -0.2 - lean * 0.1 - (wide ? me.bal * 0.3 : 0), hipZ + lift + 0.14 + up + out * 0.9 + (me.charge > 0.2 ? -0.22 : 0));
      want.hB.set(-0.35 - out, -0.1 + lean * 0.1 + (wide ? me.bal * 0.3 : 0), hipZ + lift + 0.16 + up * 1.3 + out * 0.9 + (me.charge > 0.2 ? -0.22 : 0));
      if (pushing) { const sw = Math.cos(phase * Math.PI * 2) * 0.16; want.hF.set(0.3 - sw, -0.26, hipZ + 0.02); want.hB.set(-0.12 + sw, -0.3, hipZ + 0.0); }   // the arms swing against the leg
      // a grab: one hand goes down to the board, which tips up to meet it
      if (grab) (grab.hand === 'F' ? want.hF : want.hB).set(grab.at[0], grab.at[1] * 1.15, 0.2);
      // down: the jointed figure is tipped over as a whole; the real one is laid on the road on its side, a hand out in front
      if (bailed && !rig) { want.hF.set(0.6, -0.3, 0.6); want.hB.set(0.45, 0.35, 0.7); want.fF.set(-0.2, 0.1, 0.3); want.fB.set(-0.6, -0.1, 0.25); }
      if (bailed && rig) { want.hip.set(0.4, 0.04, 0.2); want.neck.set(0.92, -0.04, 0.3); want.hF.set(1.3, -0.28, 0.1); want.hB.set(0.85, 0.3, 0.34); want.fF.set(-0.3, 0.1, 0.16); want.fB.set(-0.5, -0.22, 0.14); }
      const k = Math.min(1, dt * (flip || bailed ? 18 : 12)); for (const key of Object.keys(now)) now[key].lerp(want[key], k);
      // the limbs: the real figure's skeleton when it is worn, the jointed one until then
      if (rig) rig(); else {
      hpF.copy(now.hip).x += 0.1; hpB.copy(now.hip).x -= 0.1; sF.copy(now.neck); sF.x += 0.18; sF.z -= 0.04; sB.copy(now.neck); sB.x -= 0.18; sB.z -= 0.04;
      bend(hpF, now.fF, A, B, hintF, kF); bend(hpB, now.fB, A, B, hintB, kB); bend(sF, now.hF, U, F, hintE, eF); bend(sB, now.hB, U, F, hintE, eB);
      between(parts.thF, hpF, kF); between(parts.shF, kF, now.fF); between(parts.thB, hpB, kB); between(parts.shB, kB, now.fB); between(parts.uaF, sF, eF); between(parts.faF, eF, now.hF); between(parts.uaB, sB, eB); between(parts.faB, eB, now.hB);
      tmp.copy(now.hip).z += 0.06; between(parts.spine, tmp, now.neck); parts.hips.position.copy(now.hip); parts.hips.rotation.set(0, 0, Math.PI / 2);
      head.position.copy(now.neck); head.position.z += 0.17; head.position.x += 0.035; cap.position.copy(head.position); cap.position.z += 0.012;
      footF.position.copy(now.fF); footF.position.z -= 0.035; footF.position.y -= 0.02; footB.position.copy(now.fB); footB.position.z -= 0.035; footB.position.y -= 0.02; handF.position.copy(now.hF); handB.position.copy(now.hB);
      }
      // the board under her: it comes up with her in the air, turns through a flip, sits across a rail in a boardslide, lifts its nose in a manual
      const p = flip ? clamp(flip.t / flip.dur, 0, 1) : 0, e = p * p * (3 - 2 * p), gd = grind ? GRINDS[me.grind.name] || GRINDS['50-50'] : null, TURN = Math.PI * 2;
      const wantYaw = gd ? (gd.slide ? Math.PI / 2 : gd.skew || 0) : 0, wantPitch = me.mode === 'manual' ? (me.man && me.man.nose ? 0.26 : -0.26) : gd && gd.tip ? gd.tip * 0.2 : air && !flip ? -clamp(me.vz * 0.03, -0.2, 0.25) : 0, wantRoll = -lean * 0.14 + (grab ? grab.at[1] * 2.2 : 0);
      if (!flip) { roll -= TURN * Math.round(roll / TURN); yaw -= TURN * Math.round(yaw / TURN); } // a flip that has come round is level again, however many turns it took
      roll = flip ? flip.roll * e * TURN : lerp(roll, wantRoll, Math.min(1, dt * 14)); yaw = flip ? flip.yaw * e * TURN : lerp(yaw, wantYaw, Math.min(1, dt * 12)); pitch = lerp(pitch, wantPitch, Math.min(1, dt * 12));
      deck.rotation.set(roll, pitch, yaw); deck.position.set(0, 0, 0);
      // a bail: she goes over the front and down, and the board runs on without her
      fall = lerp(fall, bailed ? 1 : 0, Math.min(1, dt * (bailed ? 7 : 5))); pose.fall = fall;
      if (rig) { body.rotation.set(-lean * 0.2 * (1 - fall), 0, 0); body.position.set(0, 0, pose.lift); } else { body.rotation.set(-lean * 0.2 * (1 - fall), fall * 1.35, 0); body.position.set(fall * 0.5, 0, -fall * 0.25); }
      if (bailed) { deck.position.set(1.2 + (1.25 - me.bailT) * 2.2, -0.5, 0); deck.rotation.set(roll, 0, yaw + (1.25 - me.bailT) * 5); }
      root.position.set(where.x, where.y, me.z + (where.z || 0)); root.rotation.z = where.h - lean * (air ? 0.05 : 0.16); root.rotation.y = lerp(root.rotation.y, (where.pitch || 0) * (air ? 0.55 : 1), Math.min(1, dt * 9)); // tipped down the hill with the board
    }
    // ---- the real figure (src/race/real/skater.glb, made by scripts/race/skater): a person with a skeleton, worn in place of the jointed one.
    // The same hips, neck, feet and hands are asked for; here the thigh, shin and arm bones are turned to reach them, the spine leans
    // and opens towards the way she is going, and the head turns to look down the road. Lengths and the standing pose are read from
    // the model, so another model with the same bone names can be swapped in.
    let rig = null;
    function wear(gltf) {
      try {
        const sc = gltf && gltf.scene, wrap = new T.Group(), B = {}; if (!sc) return false; wrap.rotation.x = Math.PI / 2; wrap.add(sc);
        sc.traverse(n => { if (n.isBone) B[n.name] = n; if (n.isMesh) { n.castShadow = true; n.frustumCulled = false; const m = n.material; if (m && m.transparent) { m.transparent = false; m.alphaTest = 0.5; m.depthWrite = true; } if (m && m.name === 'skin') m.color.setRGB(0.8, 0.66, 0.57); /* the stock skin is pale; out of doors it is warmer */ } });
        if (BONES.some(n => !B[n])) return false;
        // the model is shared between runs: its bones go back to how they were made before anything is measured
        const made = gltf.userData.made || (gltf.userData.made = Object.fromEntries(Object.entries(B).map(([n, b]) => [n, [b.position.clone(), b.quaternion.clone()]])));
        for (const n of Object.keys(B)) { B[n].position.copy(made[n][0]); B[n].quaternion.copy(made[n][1]); }
        body.add(wrap); root.updateMatrixWorld(true);
        let arm = B.pelvis; while (arm.parent && arm.parent.isBone) arm = arm.parent; arm = arm.parent;
        const Q = () => new T.Quaternion(), R = {}, W = {}, off = {}, ONE = Q(), NONE = { q: Q(), p: V(0, 0, 0) }, inv = new T.Matrix4().copy(arm.matrixWorld).invert(), m4 = new T.Matrix4(), unit = V(1, 1, 1);
        for (const n of Object.keys(B)) { R[n] = { q: Q(), p: V(0, 0, 0) }; m4.multiplyMatrices(inv, B[n].matrixWorld).decompose(R[n].p, R[n].q, unit); W[n] = { q: R[n].q.clone(), p: R[n].p.clone() }; }
        // from the figure's own space (x forward, y left, z up) to the skeleton's
        const toA = new T.Matrix4().multiplyMatrices(inv, body.matrixWorld), dirA = v => v.clone().transformDirection(toA), upA = dirA(V(0, 0, 1)), fwdA = dirA(V(0, -1, 0)), leftA = dirA(V(1, 0, 0));
        // a bone's turn from where it points (d) and the axis its joint bends about (n)
        const fx = V(0, 0, 0), fy = V(0, 0, 0), fz = V(0, 0, 0), fm = new T.Matrix4();
        const frame = (d, n, out) => { fx.copy(d).normalize(); fy.copy(n).addScaledVector(fx, -n.dot(fx)); if (fy.lengthSq() < 1e-9) fy.set(fx.y, fx.z, fx.x).addScaledVector(fx, -(fx.x * fx.y + fx.y * fx.z + fx.z * fx.x)); fy.normalize(); fz.crossVectors(fx, fy); fm.makeBasis(fx, fy, fz); return out.setFromRotationMatrix(fm); };
        const aim = (name, child, n0) => { const d0 = V(0, 0, 0).subVectors(R[child].p, R[name].p); off[name] = frame(d0, n0, Q()).invert().multiply(R[name].q); return d0.length(); };
        const TH = aim('thigh_l', 'calf_l', leftA), SH = aim('calf_l', 'foot_l', leftA); aim('thigh_r', 'calf_r', leftA); aim('calf_r', 'foot_r', leftA);   // knees bend forwards
        const nl = V(0, 0, 0).subVectors(R.lowerarm_l.p, R.upperarm_l.p).cross(fwdA).normalize(), nr = V(0, 0, 0).subVectors(R.lowerarm_r.p, R.upperarm_r.p).cross(fwdA).normalize();
        const UA = aim('upperarm_l', 'lowerarm_l', nl), FA = aim('lowerarm_l', 'hand_l', nl); aim('upperarm_r', 'lowerarm_r', nr); aim('lowerarm_r', 'hand_r', nr);                // elbows fold forwards
        const mid0 = V(0, 0, 0).addVectors(R.thigh_l.p, R.thigh_r.p).multiplyScalar(0.5), sd0 = V(0, 0, 0).subVectors(R.neck_01.p, mid0).normalize(), seat = V(0, 0, 0).subVectors(mid0, R.pelvis.p);
        const rise = clamp(R.foot_l.p.dot(upA), 0.04, 0.14) - 0.07;   // how much higher this model's ankle sits than the jointed figure's
        const par = b => (b.parent && b.parent.isBone ? W[b.parent.name] : NONE);
        const set = (name, qw) => { const b = B[name], pa = par(b); b.quaternion.copy(pa.q).invert().multiply(qw); W[name].q.copy(qw); W[name].p.copy(b.position).applyQuaternion(pa.q).add(pa.p); };
        const carry = name => { const b = B[name], pa = par(b); W[name].q.copy(pa.q).multiply(b.quaternion); W[name].p.copy(b.position).applyQuaternion(pa.q).add(pa.p); };
        const hipA = V(0, 0, 0), neckA = V(0, 0, 0), sd = V(0, 0, 0), kA = V(0, 0, 0), nA = V(0, 0, 0), d1 = V(0, 0, 0), d2 = V(0, 0, 0), goal = V(0, 0, 0), Rs = Q(), part = Q(), yawQ = Q(), qq = Q(), foot = Q(), kneeF = dirA(hintF), kneeB = dirA(hintB), elbow = dirA(hintE);
        const turn = (k, yaw) => part.copy(ONE).slerp(Rs, k).multiply(yawQ.setFromAxisAngle(upA, yaw));
        const limb = (up, low, end, a, b, hint, flat) => {
          carry(up); const p0 = W[up].p; bend(p0, goal, a, b, hint, kA); d1.subVectors(kA, p0); d2.subVectors(goal, kA); nA.crossVectors(d1, d2); if (nA.lengthSq() < 1e-7) nA.crossVectors(hint, d1);
          set(up, frame(d1, nA, qq).multiply(off[up])); set(low, frame(d2, nA, qq).multiply(off[low])); if (flat) set(end, flat); else carry(end);
        };
        for (const k of Object.keys(parts)) parts[k].visible = false; for (const m of [head, cap, footF, footB, handF, handB]) m.visible = false;
        const fromA = new T.Matrix4().copy(toA).invert(), low = V(0, 0, 0), kn = V(0, 0, 0), PADS = [['head', 0.2], ['neck_01', 0.12], ['spine_03', 0.16], ['pelvis', 0.14], ['hand_l', 0.05], ['hand_r', 0.05], ['lowerarm_l', 0.05], ['lowerarm_r', 0.05], ['calf_l', 0.07], ['calf_r', 0.07], ['foot_l', 0.08], ['foot_r', 0.08]];
        rig = () => {
          const push = pose.push, down = pose.fall, open = 0.8 * push * (1 - down);   // pushing, she turns to face down the road
          hipA.copy(now.hip).applyMatrix4(toA); neckA.copy(now.neck).applyMatrix4(toA); sd.subVectors(neckA, hipA).normalize(); Rs.setFromUnitVectors(sd0, sd);
          // the hips sit where they are asked to; the spine carries the lean up to the shoulders and opens them down the road
          { const b = B.pelvis, pa = par(b); turn(0.45, 0.04 + open); goal.copy(seat).applyQuaternion(part).negate().add(hipA); qq.copy(part).multiply(R.pelvis.q); W.pelvis.q.copy(qq); W.pelvis.p.copy(goal); b.quaternion.copy(pa.q).invert().multiply(qq); b.position.copy(goal).sub(pa.p).applyQuaternion(yawQ.copy(pa.q).invert()); }
          set('spine_01', turn(0.6, 0.08 + open * 0.95).multiply(R.spine_01.q)); set('spine_02', turn(0.8, 0.17 + open * 0.9).multiply(R.spine_02.q)); set('spine_03', turn(1, 0.3 + open * 0.8).multiply(R.spine_03.q));
          set('neck_01', turn(0.7, (0.55 + open * 0.6) * (1 - down * 0.7)).multiply(R.neck_01.q)); set('head', turn(0.3, (1.0 + open * 0.35) * (1 - down * 0.8)).multiply(R.head.q));
          carry('clavicle_l'); carry('clavicle_r');
          goal.copy(now.hF).applyMatrix4(toA); limb('upperarm_l', 'lowerarm_l', 'hand_l', UA, FA, elbow, null);
          goal.copy(now.hB).applyMatrix4(toA); limb('upperarm_r', 'lowerarm_r', 'hand_r', UA, FA, elbow, null);
          // the feet: flat on the board, the front one angled a little down the road. Pushing, the back foot points the way she is going
          // and the knees follow the hips round. Down on the road the feet just follow the legs.
          const flat = down < 0.4, yF = 0.28 + 0.45 * push, yB = 1.45 * push;
          goal.copy(now.fF); goal.z += rise; goal.y += 0.06; goal.applyMatrix4(toA); limb('thigh_l', 'calf_l', 'foot_l', TH, SH, kn.copy(kneeF).applyAxisAngle(upA, open), flat ? foot.setFromAxisAngle(upA, yF).multiply(R.foot_l.q) : null);
          goal.copy(now.fB); goal.z += rise; goal.y += 0.06 * (1 - push); goal.applyMatrix4(toA); limb('thigh_r', 'calf_r', 'foot_r', TH, SH, kn.copy(kneeB).applyAxisAngle(upA, open), flat ? foot.setFromAxisAngle(upA, yB).multiply(R.foot_r.q) : null);
          // never under the road: whatever of her is lowest (a hand, her head, a hip) rests on it
          let under = 0; if (down > 0.02) for (const [name, pad] of PADS) { const z = low.copy(W[name].p).applyMatrix4(fromA).z - pad + 0.02; if (z < under) under = z; } pose.lift = -under;
        };
        return true;
      } catch (e) { rig = null; return false; }
    }
    return { root, pose, wear, get real() { return Boolean(rig); } };
  }

  // The real figure's file, fetched once and kept: three.js's own reader for the format, from the hub beside the rest of the game.
  const BONES = ['pelvis', 'spine_01', 'spine_02', 'spine_03', 'neck_01', 'head', 'clavicle_l', 'clavicle_r', 'upperarm_l', 'upperarm_r', 'lowerarm_l', 'lowerarm_r', 'hand_l', 'hand_r', 'thigh_l', 'thigh_r', 'calf_l', 'calf_r', 'foot_l', 'foot_r'];
  let figure = null;
  const model = base => figure || (figure = import(base + '/vendor/three/examples/jsm/loaders/GLTFLoader.js').then(m => new m.GLTFLoader().loadAsync(base + '/real/skater.glb')).catch(() => { figure = null; return null; }));

  window.FBSkate = { gradeAt, moverAt, FLIPS, GRABS, GRINDS, flipFor, grabFor, grindFor, CRUISE, FAST, SLOW, BONES, plan, at, newRun, step, auto, build, model };
})();
