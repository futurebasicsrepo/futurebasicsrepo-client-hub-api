/* Future Basics: City Circuit, the skate run. A second way to play a city: on a board, down a stretch of its course, for points.
 *
 * A run starts on a stretch of the city's course (set in scripts/race/cities.mjs) with things to skate laid along it: rails and ledges, kickers,
 * hydrants, cones, benches, crates, and flights of steps beside it. From there the skater goes anywhere: how the board rides is roam.js, the
 * buttons are pads.js, and game.js starts a run and draws it.
 *
 * This file is the course (plan, at: no browser needed, so the tests use them), the tricks and what they pay (FLIPS, GRABS, GRINDS, and which one
 * the stick asks for), and the picture (build: the skater, the board, and what stands on the street).
 */
(function () {
  'use strict';
  const HALF = 8;                                   // half the road's width, as in game.js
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
      if (r() < 0.4) { const other = LANES[(li + 2) % 4]; if (other !== LANES[li]) lay(kind === 'rail' || kind === 'ledge' ? (r() < 0.5 ? 'block' : 'kicker') : 'rail', at + 1, other); }
      at += used + (15 + r() * 12) * (1 + 3.2 * Math.max(0, gradeAt(pts, at))); // further apart where the hill makes her faster
    }
    feats.sort((a, b) => a.s0 - b.s0);
    // what climbs the other way: cable cars on their own track, each met once on the way down
    const movers = []; if (spec.cars) for (let i = 0, s = spec.cars.first; s < length + spec.cars.speed * 170; i++, s += spec.cars.every) movers.push({ s0: s, v: -spec.cars.speed, off: spec.cars.off, w: 2.4, len: 8.4 });
    return { from, to, pts, length, feats, movers, steps: spec.steps || [], target: spec.target || 25000, name: spec.name || '' };
  }
  // how steeply the street falls, s metres along it: 0.2 is a fifth, a 20% hill
  function gradeAt(pts, s) { let i = Math.max(0, Math.min(pts.length - 2, Math.floor(s / (pts[pts.length - 1].s / (pts.length - 1))))); while (i > 0 && pts[i].s > s) i--; while (i < pts.length - 2 && pts[i + 1].s <= s) i++; const g = j => { const a = pts[Math.max(0, j)], b = pts[Math.min(pts.length - 1, Math.max(0, j) + 1)]; return b.s > a.s ? (a.z - b.z) / (b.s - a.s) : 0; }, t = (s - pts[i].s) / Math.max(1e-6, pts[i + 1].s - pts[i].s); return t < 0.5 ? lerp(g(i - 1), g(i), t + 0.5) : lerp(g(i), g(Math.min(pts.length - 2, i + 1)), t - 0.5); }
  const moverAt = (m, run) => m.s0 + m.v * run.clock / 1000;
  // where the course is, s metres along it
  const at = (course, s) => { const pts = course.pts; let lo = 0, hi = pts.length - 1; s = clamp(s, 0, course.length); while (hi - lo > 1) { const m = (lo + hi) >> 1; if (pts[m].s <= s) lo = m; else hi = m; } const a = pts[lo], b = pts[hi], k = b.s > a.s ? (s - a.s) / (b.s - a.s) : 0; return { x: lerp(a.x, b.x, k), y: lerp(a.y, b.y, k), z: lerp(a.z, b.z, k), tx: a.tx, ty: a.ty, i: a.i }; };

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
    // the far end of the street: a banner over the road (a run is timed, so it is not a finish line)
    { const q = spot(course.length - 0.5, 0);
      for (const sd of [-1, 1]) { const e = spot(course.length - 0.5, sd * (HALF + 0.6)), post = new T.Mesh(BOX, M(0x23272b, { metalness: 0.5 })); post.scale.set(0.3, 0.3, 6.4); post.position.set(e.x, e.y, 3.2); group.add(post); }
      const b = document.createElement('canvas'); b.width = 1024; b.height = 96; const bg = b.getContext('2d'); bg.fillStyle = '#c1121f'; bg.fillRect(0, 0, 1024, 96); bg.fillStyle = '#fff'; bg.font = '700 58px "Space Grotesk",Arial,sans-serif'; bg.textAlign = 'center'; bg.textBaseline = 'middle'; bg.fillText((course.name || '').toUpperCase(), 778, 50, 420); if (window.FBWord) window.FBWord.draw(bg, 290, 48, 500, '#ffffff');
      const bt = new T.CanvasTexture(b); bt.colorSpace = T.SRGBColorSpace; const ban = new T.Mesh(new T.PlaneGeometry(HALF * 2 + 1.6, 1.5), new T.MeshBasicMaterial({ map: bt, side: T.DoubleSide })); ban.position.set(q.x, q.y, 5.9); ban.rotation.set(Math.PI / 2, 0, q.a - Math.PI / 2, 'ZXY'); group.add(ban); } // stood up across the road, facing the skater coming to it
    // ---------- the street dressed for a skate: it is an open street here, not a race track. Planters of flowers by the kerb, a hedge at the
    // back of the pavement, café tables under umbrellas, and pigeons on the road that go up as the board comes. Nothing stands where a
    // street crosses (o.cross: those points of the course). ----------
    const r = rng(23), PAVE = 5, gaps = new Set(); for (const ci of o.cross || []) for (let k = -2; k <= 2; k++) gaps.add(ci + k);
    const tubs = [], hedges = [], cafes = [], FLOWER = [0x8f9ff0, 0xa98fe8, 0xf09cc4, 0xf6c95a, 0xf4f1ea], CLOTH = [0xc1121f, 0xf1ece0, 0x4f6b3c, 0x1d3f6e];
    if (!o.kerbside) for (let sAt = 12, k = 0; sAt < course.length - 6; sAt += 9, k++) { if (gaps.has(at(course, sAt).i)) continue;
      for (const side of [-1, 1]) { const turn = k + (side > 0 ? 1 : 0);
        const h0 = spot(sAt, side * (HALF + PAVE - 0.7)), clear = o.keep && o.keep.some(k => [-5, -2.5, 0, 2.5, 5].some(d => k(h0.x + Math.cos(h0.a) * d, h0.y + Math.sin(h0.a) * d))); if (turn % 5 < 2 && !clear) hedges.push([h0.x, h0.y, 0.56, h0.a, 9.06, 0.95, 1.12]); /* two in five: the way through to the lawns is open */
        if (turn % 2 === 0 && !clear) { const q = spot(sAt, side * (HALF + 1.5)); tubs.push([q.x, q.y, 0.3, q.a, 3.4, 1.15, 0.6, FLOWER[Math.floor(r() * FLOWER.length)]]); }
        else if (r() < 0.2 && !clear) { const q = spot(sAt, side * (HALF + 2.7)); cafes.push([q.x, q.y, q.a + (r() - 0.5) * 0.7, CLOTH[Math.floor(r() * CLOTH.length)]]); } } }
    const green = window.FBGreen ? window.FBGreen.build(T, group, { hedges, tubs, cafes, level: o.level ?? 1 }) : null; // green.js
    // pigeons: a few flocks down the middle of the road. Each bird is a body and two wings; a flock sits until the board is nearly on it, then goes up.
    const flocks = [], EACH = 8, COUNT = Math.max(3, Math.min(9, Math.round(course.length / 170)));
    for (let f = 0; f < COUNT; f++) { const sAt = 90 + (f + 0.5 + (r() - 0.5) * 0.5) * (course.length - 200) / COUNT, off = (r() - 0.5) * 1.6, birds = []; if (course.feats.some(x => Math.abs(x.off - off) < 1.6 && x.s0 < sAt + 6 && x.s1 > sAt - 6)) continue;
      for (let b = 0; b < EACH; b++) { const q = spot(sAt + (r() - 0.5) * 3, off + (r() - 0.5) * 2.4), away = q.a + (r() - 0.5) * 2.6; birds.push({ x: q.x, y: q.y, a: r() * 6.283, away, sp: 5 + r() * 4, up: 2.6 + r() * 2.2, ph: r() * 6 }); } flocks.push({ s: sAt, off, t: -1, gone: false, birds, i0: flocks.length * EACH }); }
    const wingGeo = new T.BufferGeometry(); wingGeo.setAttribute('position', new T.Float32BufferAttribute([0.07, 0, 0, -0.07, 0, 0, -0.02, 0.26, 0], 3)); wingGeo.computeVertexNormals();
    const bodies = new T.InstancedMesh(new T.SphereGeometry(0.085, 7, 5), M(0x6f747b, { roughness: 0.8 }), Math.max(1, flocks.length * EACH)), wings = new T.InstancedMesh(wingGeo, M(0x8d9299, { roughness: 0.8, side: T.DoubleSide }), Math.max(1, flocks.length * EACH * 2)), bd = new T.Object3D(); bd.rotation.order = 'ZYX'; bodies.frustumCulled = wings.frustumCulled = false; bodies.userData.hill = wings.userData.hill = 'own'; bodies.castShadow = true; group.add(bodies, wings);
    const setBird = (i, b, x, y, z, yaw, flap, show) => { bd.position.set(x, y, z + (o.ground ? o.ground(x, y) : 0)); bd.rotation.set(0, 0, yaw); bd.scale.set(show ? 1.7 : 0, show ? 1 : 0, show ? 1 : 0); bd.updateMatrix(); bodies.setMatrixAt(i, bd.matrix); for (const sd of [1, -1]) { bd.rotation.set(sd * flap, 0, yaw); bd.scale.set(show ? 1 : 0, show ? sd : 0, show ? 1 : 0); bd.updateMatrix(); wings.setMatrixAt(i * 2 + (sd > 0 ? 0 : 1), bd.matrix); } };
    for (const f of flocks) f.birds.forEach((b, j) => setBird(f.i0 + j, b, b.x, b.y, 0.09, b.a, -1.35, true)); // wings folded down their sides
    // each frame: a flock the board has reached takes off, flies up and away, and is gone
    const tick = (me, dt) => { if (green) green.near(me.x, me.y); let moved = false; for (const f of flocks) { if (f.gone) continue; if (f.t < 0) { if (f.s - me.s < 11 && f.s - me.s > -3 && Math.abs(me.off - f.off) < 5) f.t = 0; else continue; }
        f.t += dt; moved = true; const done = f.t > 2.8; f.birds.forEach((b, j) => { const t = f.t, k = Math.min(1, t * 2.5); setBird(f.i0 + j, b, b.x + Math.cos(b.away) * b.sp * t * k, b.y + Math.sin(b.away) * b.sp * t * k, 0.09 + b.up * t * k + Math.sin(t * 6 + b.ph) * 0.12, b.away, Math.sin(t * 30 + b.ph) * 1.05, !done); }); if (done) f.gone = true; }
      if (moved) { bodies.instanceMatrix.needsUpdate = true; wings.instanceMatrix.needsUpdate = true; } return moved; };
    scene.add(group);
    // the flights of steps (roam.js, steps): a bank up, a paved square, the steps down between two stone cheeks, and a rail down the middle
    if (o.flights && o.flights.length) { const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d'), q = rng(77); g.fillStyle = '#b9b4a9'; g.fillRect(0, 0, 256, 256); for (let k = 0; k < 5200; k++) { const v = q(); g.fillStyle = v < 0.5 ? `rgba(60,56,50,${0.04 + q() * 0.14})` : `rgba(255,252,244,${0.04 + q() * 0.14})`; g.fillRect(q() * 256, q() * 256, 1 + q() * 2, 1 + q() * 2); } g.strokeStyle = 'rgba(50,46,40,.45)'; g.lineWidth = 2; g.strokeRect(0, 0, 256, 256); const map = new T.CanvasTexture(c); map.colorSpace = T.SRGBColorSpace; map.wrapS = map.wrapT = T.RepeatWrapping; map.anisotropy = 8;
      const stone = M(0xffffff, { map, roughness: 0.85 }), dark = M(0x7d786d, { roughness: 0.9 }), steel = M(0x3a3f44, { metalness: 0.7, roughness: 0.4 }), solid = (pts, w, mat) => { const sh = new T.Shape(pts.map(([u, z]) => new T.Vector2(u, z))), geo = new T.ExtrudeGeometry(sh, { depth: w, bevelEnabled: false }); geo.rotateX(Math.PI / 2); geo.translate(0, w / 2, 0); { const uv = geo.attributes.uv, p = geo.attributes.position, n = geo.attributes.normal; for (let k = 0; k < uv.count; k++) Math.abs(n.getY(k)) > 0.5 ? uv.setXY(k, p.getX(k) / 1.5, p.getZ(k) / 1.5) : uv.setXY(k, p.getX(k) / 1.5, p.getY(k) / 1.5); } const m = new T.Mesh(geo, mat); m.castShadow = m.receiveShadow = true; return m; };
      for (const P of o.flights) { const f = new T.Group(); f.position.set(P.x, P.y, 0); f.rotation.z = P.a; const d = P.deck / 2, prof = [[-d - P.bank, 0], [-d, P.h], [d, P.h]]; for (let k = 1; k <= P.n; k++) { prof.push([d + (k - 1) * P.tread, P.h - k * P.rise]); if (k < P.n) prof.push([d + k * P.tread, P.h - k * P.rise]); } prof.push([d, 0]); f.add(solid(prof.filter((q2, k) => !k || q2[0] !== prof[k - 1][0] || q2[1] !== prof[k - 1][1]), P.w - 1.2, stone)); f.add(solid([[-d - P.bank, 0], [-d, P.h], [d, P.h], [d, 0]], P.w, stone)); const top = P.h + 0.34;
        for (const v of [-1, 1]) { const e = solid([[d - 0.6, 0], [d - 0.6, top], [d + P.run + 0.5, 0.40], [d + P.run + 0.5, 0]], 0.5, stone); e.position.y = v * (P.w / 2 - 0.3); f.add(e); const lip = solid([[d - 0.6, top - 0.05], [d - 0.6, top + 0.004], [d + P.run + 0.5, 0.404], [d + P.run + 0.5, 0.35]], 0.03, steel); lip.position.y = v * (P.w / 2 - 0.3 - 0.25); f.add(lip); const l2 = lip.clone(); l2.position.y = v * (P.w / 2 - 0.3 + 0.25); f.add(l2); for (const w2 of [-1, 1]) { const strip = new T.Mesh(BOX, steel); strip.scale.set(P.deck, 0.03, 0.03); strip.position.set(0, v * (P.w / 2 - 0.012), P.h - 0.012); if (w2 > 0) f.add(strip); } }
        const a0 = [d - 0.4, P.h + 0.62], b0 = [d + P.run + 0.4, 0.62], L = Math.hypot(b0[0] - a0[0], b0[1] - a0[1]), rail = new T.Mesh(new T.CylinderGeometry(0.032, 0.032, L, 10), steel); rail.position.set((a0[0] + b0[0]) / 2, 0, (a0[1] + b0[1]) / 2); rail.rotation.z = Math.PI / 2; rail.rotation.order = 'YXZ'; rail.rotation.set(0, Math.atan2(a0[1] - b0[1], b0[0] - a0[0]), Math.PI / 2); rail.castShadow = true; f.add(rail); for (const [u, z] of [[a0[0] + 0.15, P.h], [b0[0] - 0.15, 0]]) { const h = a0[1] + (b0[1] - a0[1]) * (u - a0[0]) / (b0[0] - a0[0]) - z, post = new T.Mesh(new T.CylinderGeometry(0.026, 0.026, h, 8), steel); post.rotation.x = Math.PI / 2; post.position.set(u, 0, z + h / 2); post.castShadow = true; f.add(post); } void dark; f.userData.hill = 'own'; group.add(f);
        if (o.ground) { f.updateMatrixWorld(true); f.traverse(m => { if (!m.isMesh) return; m.geometry = m.geometry.clone().applyMatrix4(m.matrixWorld); const p = m.geometry.attributes.position; for (let k = 0; k < p.count; k++) p.setZ(k, p.getZ(k) + o.ground(p.getX(k), p.getY(k))); }); const flat = []; f.traverse(m => m.isMesh && flat.push(m)); group.remove(f); for (const m of flat) { m.position.set(0, 0, 0); m.rotation.set(0, 0, 0); m.scale.set(1, 1, 1); m.userData.hill = 'set'; group.add(m); } } } }
    const solids = [...tubs.map(q => ['planter', q[0], q[1], q[3], 3.4, 1.15, 0.6]), ...hedges.map(q => ['hedge', q[0], q[1], q[3], 9.06, 0.95, 1.12]), ...cafes.map(q => ['table', q[0], q[1], 0.72, 0.8])];
    return { group, solids, skater: skater(T, scene, o), tick, dressed: { planters: tubs.length, flowers: tubs.length * 74, hedges: hedges.length, umbrellas: cafes.length, flocks: flocks.length, ...(park ? { park: park.tris } : {}) } };
  }

  // The skater: a figure of jointed limbs on a board. Nothing is drawn by hand frame by frame: each moment asks for where the hips, the
  // hands and the feet should be (crouched to pop, tucked in the air, arms out on a rail), the limbs bend to reach, and the figure eases
  // from one to the next. x is forward, y to her left, z up; she stands side on, left foot forward, facing the right-hand kerb.
  function skater(T, scene, o = {}) {
    const root = new T.Group(), deck = new T.Group(), body = new T.Group(); root.add(deck, body); root.rotation.order = 'ZYX'; root.userData.hill = 'own'; scene.add(root); deck.rotation.order = 'ZYX';
    const mat = (color, x) => new T.MeshStandardMaterial({ color, roughness: 0.75, metalness: 0, ...(x || {}) }), cast = m => { m.castShadow = true; m.frustumCulled = false; return m; };
    deck.add(window.FBGear.board(T)); // the board (gear.js)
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
    const vF = V(0, 0, 0), vB = V(0, 0, 0), elF = V(0, 0.75, -0.8), elB = V(0, 0.75, -0.8), tr = { f: [0, 0, 0], b: [0, 0, 0] }; let chest = 0.5, lead = 0, spun = 0, eased = 0, easeT = 0, easeL = 1, wasSpin = 0; // the hands swing on springs of their own; which way her chest and elbows are
    const kF = V(0, 0, 0), kB = V(0, 0, 0), eF = V(0, 0, 0), eB = V(0, 0, 0), hpF = V(0, 0, 0), hpB = V(0, 0, 0), sF = V(0, 0, 0), sB = V(0, 0, 0), hintF = V(0.55, -1, 0.05), hintB = V(0.10, -1, 0.05);
    let fell = null, fYaw = 0, fPitch = 0, fRoll = 0, fSpin = 0, fHigh = 0, boardAt = 0, boardV = 0, boardTurn = 0; const bodyQ = new T.Quaternion(), upQ = new T.Quaternion(), hipW = V(0, 0, 0), padW = V(0, 0, 0), UP = V(0, 0, 1); // a fall as it goes (falls.js)
    let roll = 0, yaw = 0, pitch = 0, fall = 0, phase = 0, swing = 0, tip = 0;
    pose.push = 0; pose.fall = 0; pose.lift = 0; pose.open = 0.45; // how far into a push and a fall she is, and how far she is lifted to stay on top of the road
    // me: the skater in the run (roam.js); where: { x, y, h, z, pitch } on the ground; t: seconds
    let open0 = 0.45, tall = 0, tallV = 0, wasAir = false, squash = 0, shook = 0; // how far the shoulders are turned down the road; how deep the knees are; what a landing pressed them down
    function pose(me, dt, t, where) {
      const mode = me.mode, air = mode === 'air', grind = mode === 'grind', bailed = mode === 'bail', wall = mode === 'wall', man = mode === 'manual', flip = me.flip, grab = air ? me.grab : null, gd = grind ? GRINDS[me.grind.name] || GRINDS['50-50'] : null, slide = Boolean(gd && gd.slide), lean = clamp(me.lean, -1, 1), fast = clamp(me.v / 14, 0, 1), at = me.air ? me.air.t : 0, falling = air && me.vz < 0 ? clamp(1 - (me.z - me.floor) / 0.9, 0, 1) : 0, pushing = me.pushing && !air && !bailed && !me.charge;
      squash = me.landT > 0 ? Math.max(squash * (1 - dt * 5), me.landT * 2.3) : lerp(squash, 0, Math.min(1, dt * 7));
      // how deep the knees are: loose when rolling, down before a pop, straight as the board leaves the ground, up to the chest at the top, reaching for the landing
      const deep = bailed ? 0.2 : grab ? 1.12 : flip ? 0.74 : air ? (at < 0.10 ? 0.12 : lerp(0.80, 0.36, falling)) : grind ? 0.52 : wall ? 0.7 : man ? 0.34 : Math.max(me.charge * 0.98, squash * 0.6, me.slide ? 0.72 : me.brake ? 0.5 : 0, (me.tuck || 0) * 0.86, 0.24 + fast * 0.14 + Math.abs(lean) * (0.14 + fast * 0.26)) + Math.sin(t * 2.1) * 0.012; { // the knees are a spring: pressed by a landing, they give, come back up past where they started, and settle
        if (me.mode !== 'air' && wasAir) tallV += clamp((me.fell || 0) * 0.62, 0, 7.5); wasAir = air; if (air && at < 0.12) { tall = lerp(tall, deep, Math.min(1, dt * 26)); tallV = 0; } else { const kk = me.charge ? 260 : air ? 170 : 150, dd = me.charge ? 26 : air ? 22 : 15; tallV += ((deep - tall) * kk - tallV * dd) * dt; tall = clamp(tall + tallV * dt, -0.05, 1.22); } }
      const hipZ = 0.115 + lerp(0.875, 0.47, clamp(tall, 0, 1.25)), lift = flip ? 0.20 : 0;
      want.hip.set(-0.03 + (man ? (me.man.nose ? 0.12 : -0.13) : 0) + (me.brake && !me.slide ? -0.12 : 0) - (me.charge > 0.1 ? 0.03 : 0) - clamp((me.gx || 0) * 0.012, -0.08, 0.06) * (pushing ? 0 : 1), 0.03 + 0.10 * tall - lean * (0.05 + fast * 0.03) + (me.slip || 0) * (me.slide ? 0.05 : 0), hipZ + lift);
      want.neck.set(0.02 + fast * 0.05 + (man ? (me.man.nose ? 0.10 : -0.03) : 0) + (me.brake && !me.slide ? -0.10 : 0) + (me.tuck || 0) * 0.16, -0.05 - 0.20 * tall - lean * 0.05 + Math.max(0, lean) * (0.15 + fast * 0.08) * (air ? 0 : 1) - (me.slip || 0) * 0.05, hipZ + lift + 0.475 - 0.10 * tall - (me.tuck || 0) * 0.05);
      // the feet: over the bolts when rolling; before a pop the back one goes to the tail and the front one slides back
      const set0 = me.charge > 0.05 || (air && at < 0.16) ? 1 : 0; want.fF.set(lerp(0.20, 0.10, set0), 0, 0.185 + lift); want.fB.set(lerp(-0.24, -0.33, set0), 0, 0.185 + lift); if (air && !flip && !grab && at < 0.30 && me.air.from !== 'ramp') { const k = Math.sin(clamp(at / 0.30, 0, 1) * Math.PI); want.fF.x += 0.10 * k; want.fF.z += 0.15 * k; } if (flip) { const k = Math.sin(clamp(flip.t / flip.dur, 0, 1) * Math.PI); want.fF.x += 0.08 * k; want.fF.y -= Math.sign(flip.roll || 1) * 0.10 * k; want.fF.z += 0.08 * k; want.fB.z += 0.05 * k; }
      // pushing: the weight goes over the front foot, the back foot reaches the ground beside the board, drives back, and is brought up again
      pose.push = lerp(pose.push, pushing ? 1 : 0, Math.min(1, dt * 7));
      if (pushing) { phase = me.stroke > 0 ? me.stroke : (phase + dt * lerp(1.05, 1.5, fast)) % 1; // in step with the speed it gives her
         const st = phase < 0.48, k = st ? phase / 0.48 : (phase - 0.48) / 0.52, e = k * k * (3 - 2 * k), low = st ? Math.sin(k * Math.PI) : 0; want.fF.x = 0.15; want.fB.set(st ? lerp(0.26, -0.58, k) : lerp(-0.58, 0.26, e), -0.25, st ? 0.075 : 0.075 + Math.sin(Math.pow(k, 0.85) * Math.PI) * 0.24); want.hip.x = 0.07 + 0.05 * low; want.hip.y = -0.03; want.hip.z = hipZ - 0.075 * low + 0.02; want.neck.x = 0.22 + 0.05 * low; want.neck.y = -0.06; want.neck.z = want.hip.z + 0.445; } else phase = 0;
      // the arms: loose at the sides and swaying with the turn; up for the pop and out to come down; wide to balance
      // Where a hand is, is asked for from its own shoulder: how far out to the side, how far in front of her chest, and how far up. The chest leads a
      // turn and the hands follow it, a little late; each moment mixes its own shape in, and the springs below carry them from one to the next
      const right = Math.max(0, lean), left = Math.max(0, -lean), much = 0.55 + fast * 0.45, breath = Math.sin(t * 1.7) * 0.008, { f, b } = tr; const mix = (k, F3, B3) => { for (let i = 0; i < 3; i++) { f[i] += (F3[i] - f[i]) * k; b[i] += (B3[i] - b[i]) * k; } };
      f[0] = 0.17; f[1] = 0.13; f[2] = -0.40 + breath; b[0] = 0.19; b[1] = 0.08; b[2] = -0.40 - breath; mix(fast * 0.6, [0.25, 0.15, -0.33], [0.28, 0.05, -0.32]); // rolling: hanging, soft at the elbow, a little wider the faster she goes
      mix(right * much, [0.18, 0.34, -0.30], [0.36, -0.06, -0.20]); mix(left * much, [0.38, -0.02, -0.26], [0.16, 0.33, -0.28]); // toes: the front hand reaches into the turn, the back one lifts behind; heels: the other way about
      if (me.charge > 0.02) mix(clamp(me.charge * 1.5, 0, 1), [0.16, 0.20, -0.46], [0.18, -0.16, -0.42]); // wound down behind her, ready to throw up
      if (air) { mix(1, [0.34, 0.12, -0.10], [0.38, 0.00, -0.04]); mix(clamp((at - 0.16) / 0.25, 0, 1), [0.34, 0.08, -0.24], [0.38, -0.04, -0.18]); mix(Math.min(1, Math.abs(me.spinV || 0) / 7) * 0.7, [0.20, 0.20, -0.28], [0.20, 0.12, -0.28]); mix(falling * 0.8, [0.38, 0.06, -0.26], [0.40, -0.04, -0.22]); } // thrown up with the pop, drawn in to turn faster, out again to come down
      if (!air && squash > 0.02) mix(clamp(squash * 1.5, 0, 1), [0.34, 0.20, -0.24], [0.38, 0.10, -0.20]);
      if (grind || man || wall) { const q = clamp(me.bal || 0, -1, 1); mix(1, [man ? 0.38 : 0.44, 0.10, -0.12 - q * 0.16], [man ? 0.38 : 0.44, 0.04, -0.10 + q * 0.16]); }
      if (me.brake) mix(1, [0.32, 0.22, -0.20], [0.34, 0.08, -0.16]); if (me.slide) { const q = clamp(Math.abs(me.slip || 0), 0, 1.2) / 1.2; mix(q, [0.38, 0.22, -0.06], [0.40, -0.06, -0.26]); } // over the front of the slide, and the back hand low behind it
      if ((me.tuck || 0) > 0.02 && !air) mix(me.tuck, [0.04, 0.28, -0.34], [0.02, -0.16, -0.38]);
      shook = lerp(shook, air || bailed ? 0 : me.shaky || 0, Math.min(1, dt * 8)); if (shook > 0.03) { const w = t * 15, a = shook; mix(Math.min(1, a), [0.40, 0.14 + Math.cos(w * 0.9) * 0.10, -0.14 + Math.sin(w) * 0.13], [0.42, 0.06 - Math.cos(w) * 0.10, -0.12 - Math.sin(w * 1.07) * 0.13]); want.hip.y += Math.sin(w * 0.8) * 0.03 * a; } // catching her balance
      if (pose.push > 0.01) { const sw = Math.cos(phase * Math.PI * 2); mix(pose.push, [0.12, 0.10 + sw * 0.24, -0.38 + Math.max(0, sw) * 0.14], [0.13, 0.08 - sw * 0.26, -0.38 + Math.max(0, -sw) * 0.14]); } // and swing against the leg
      // the chest: open down the road, round further to heels, closed over the toes; her head is there first (rig)
      lead = lerp(lead, air ? clamp((me.spinV || 0) / 7.4, -1, 1) * 0.55 : -clamp(lean + (me.leanV || 0) * 0.06, -1.2, 1.2) * (man ? 0.2 : 0.42) * (me.slide ? 0 : 1), Math.min(1, dt * 11)); pose.lead = lead;
      chest = lerp(pose.open + lead, 0.95, pose.push); { const c = Math.cos(chest), s = Math.sin(chest), n = now.neck, [l, r] = pose.at || [[0.17 * c, 0.17 * s, -0.05], [-0.17 * c, -0.17 * s, -0.05]]; want.hF.set(n.x + l[0] + c * f[0] + s * f[1], n.y + l[1] + s * f[0] - c * f[1], n.z + l[2] + f[2]); want.hB.set(n.x + r[0] - c * b[0] + s * b[1], n.y + r[1] - s * b[0] - c * b[1], n.z + r[2] + b[2]); elF.set(c * 0.45 - s * 0.7, s * 0.45 + c * 0.7, -0.75); elB.set(-c * 0.45 - s * 0.7, -s * 0.45 + c * 0.7, -0.75); } // elbows back, down and a little out
      if (me.five) { me.five.t -= dt; const h = me.five.side > 0 ? want.hF : want.hB, k = clamp(me.five.t / 0.18, 0, 1); h.lerp(tmp.set(0.16, me.five.side * 0.66, hipZ + 0.52), k); if (me.five.t <= 0) me.five = null; } // a hand out to somebody's palm
      // a grab: one hand goes down to the board, which tips up to meet it, and the other goes up
      if (grab) { (grab.hand === 'F' ? want.hF : want.hB).set(grab.at[0], grab.at[1] * 1.15, 0.2); (grab.hand === 'F' ? want.hB : want.hF).set(grab.hand === 'F' ? -0.42 : 0.42, 0.1, hipZ + 0.72); }
      // down: the jointed figure is tipped over as a whole; the real one is laid on the road on its side, a hand out in front
      if (bailed && !rig) { want.hF.set(0.6, -0.3, 0.6); want.hB.set(0.45, 0.35, 0.7); want.fF.set(-0.2, 0.1, 0.3); want.fB.set(-0.6, -0.1, 0.25); }
      if (bailed && rig) { want.hip.set(0.4, 0.04, 0.2); want.neck.set(0.92, -0.04, 0.3); want.hF.set(1.3, -0.28, 0.1); want.hB.set(0.85, 0.3, 0.34); want.fF.set(-0.3, 0.1, 0.16); want.fB.set(-0.5, -0.22, 0.14); }
      const F = bailed && window.FBFalls && me.fall, fr = F ? window.FBFalls.at(F.kind, F.t, F.low) : null; if (fr) { for (const [j, w] of [['hip', want.hip], ['neck', want.neck], ['hL', want.hF], ['hR', want.hB], ['fL', want.fF], ['fR', want.fB]]) w.set(fr[j][1], -fr[j][0], fr[j][2]); if (fell !== F) { fell = F; boardAt = 0; boardV = F.v * fr.board; boardTurn = 0; } }
      open0 = lerp(open0, slide || bailed ? 0.05 : pushing ? 0.5 : air ? 0.4 : grind ? 0.42 : 0.5, Math.min(1, dt * 8)); pose.open = open0;
      const k = Math.min(1, dt * (fr ? 24 : shook > 0.1 || me.slide ? 17 : flip || bailed || (air && at < 0.2) ? 20 : pushing ? 16 : 12)); for (const key of Object.keys(now)) if (bailed || (key !== 'hF' && key !== 'hB')) now[key].lerp(want[key], k); if (bailed) { vF.set(0, 0, 0); vB.set(0, 0, 0); } else { const K = grab ? 420 : me.five ? 380 : pushing ? 240 : air ? 190 : 120, D = grab || me.five ? 36 : pushing ? 26 : air ? 21 : 16, n = Math.max(1, Math.ceil(dt / 0.017)), q = dt / n; for (let i = 0; i < n; i++) for (const [h, w, v] of [[now.hF, want.hF, vF], [now.hB, want.hB, vB]]) { tmp.subVectors(w, h); v.addScaledVector(tmp, K * q).multiplyScalar(Math.max(0, 1 - D * q)); h.addScaledVector(v, q); } }
      // the limbs: the real figure's skeleton when it is worn, the jointed one until then
      if (rig) { rig(); if (suit) suit.set({ wind: clamp(((me && me.v) || 0) / 13, 0, 1), left: knees[0], right: knees[1], t }); } else {
      hpF.copy(now.hip).x += 0.1; hpB.copy(now.hip).x -= 0.1; sF.copy(now.neck); sF.x += 0.18; sF.z -= 0.04; sB.copy(now.neck); sB.x -= 0.18; sB.z -= 0.04;
      bend(hpF, now.fF, A, B, hintF, kF); bend(hpB, now.fB, A, B, hintB, kB); bend(sF, now.hF, U, F, elF, eF); bend(sB, now.hB, U, F, elB, eB);
      between(parts.thF, hpF, kF); between(parts.shF, kF, now.fF); between(parts.thB, hpB, kB); between(parts.shB, kB, now.fB); between(parts.uaF, sF, eF); between(parts.faF, eF, now.hF); between(parts.uaB, sB, eB); between(parts.faB, eB, now.hB);
      tmp.copy(now.hip).z += 0.06; between(parts.spine, tmp, now.neck); parts.hips.position.copy(now.hip); parts.hips.rotation.set(0, 0, Math.PI / 2);
      head.position.copy(now.neck); head.position.z += 0.17; head.position.x += 0.035; cap.position.copy(head.position); cap.position.z += 0.012;
      footF.position.copy(now.fF); footF.position.z -= 0.035; footF.position.y -= 0.02; footB.position.copy(now.fB); footB.position.z -= 0.035; footB.position.y -= 0.02; handF.position.copy(now.hF); handB.position.copy(now.hB);
      }
      // the board under her: it comes up with her in the air, turns through a flip, sits across a rail in a boardslide, lifts its nose in a manual
      const p = flip ? clamp(flip.t / flip.dur, 0, 1) : 0, e = p * p * (3 - 2 * p), TURN = Math.PI * 2;
      const wantYaw = gd && !slide ? gd.skew || 0 : 0, wantPitch = man ? (me.man.nose ? 0.27 : -0.27) : gd && gd.tip ? gd.tip * 0.2 : air && !flip ? (me.air.from !== 'ramp' && me.air.from !== 'drop' && at < 0.26 ? -0.62 * Math.sin(clamp(at / 0.26, 0, 1) * Math.PI) : -clamp(me.vz * 0.02, -0.14, 0.16)) : 0, wantRoll = lean * 0.20 + /* into the turn */ (me.slide ? -clamp(me.slip, -1, 1) * 0.12 : 0) + shook * Math.sin(t * 31) * 0.10 + (grab ? grab.at[1] * 2.2 : 0);
      if (!flip) { roll -= TURN * Math.round(roll / TURN); yaw -= TURN * Math.round(yaw / TURN); } // a flip that has come round is level again, however many turns it took
      roll = flip ? flip.roll * e * TURN : lerp(roll, wantRoll, Math.min(1, dt * 14)); yaw = flip ? flip.yaw * e * TURN : lerp(yaw, wantYaw, Math.min(1, dt * 12)); pitch = lerp(pitch, wantPitch, Math.min(1, dt * (air ? 24 : 12)));
      deck.rotation.set(roll, pitch, yaw); deck.position.set(0, 0, 0);
      // a bail: she goes over the front and down, and the board runs on without her
      fall = lerp(fall, bailed ? (F && F.kind === 'run' ? 0.3 : 1) : 0, Math.min(1, dt * (bailed ? 12 : 5))); pose.fall = fall;
      if (rig) { body.rotation.set((lean * ((lean > 0 ? 0.15 : 0.20) + fast * 0.24) * (air ? 0.5 : 1) + (me.slide ? -clamp(me.slip, -1.3, 1.3) * 0.24 : 0)) * (1 - fall), 0, 0); body.position.set(0, 0, pose.lift); } else { body.rotation.set(lean * 0.2 * (1 - fall), fall * 1.35, 0); body.position.set(fall * 0.5, 0, -fall * 0.25); }
      // turned to face the fall, tipped and rolled about the hips, and set down so that whatever of her is lowest is where it should be
      if (fr) { const q = Math.min(1, dt * 14); fYaw = lerp(fYaw, Math.PI / 2, q); fPitch = fr.pitch; fRoll = fr.roll; fSpin = fr.spin; fHigh = fr.h; } else if (fYaw > 0.003) { const q = Math.min(1, dt * 7); fPitch -= Math.PI * 2 * Math.round(fPitch / (Math.PI * 2)); fSpin -= Math.PI * 2 * Math.round(fSpin / (Math.PI * 2)); fYaw = lerp(fYaw, 0, q); fPitch = lerp(fPitch, 0, q); fRoll = lerp(fRoll, 0, q); fSpin = lerp(fSpin, 0, q); fHigh = 0; } else fYaw = fPitch = fRoll = fSpin = 0;
      if (fYaw) { body.rotation.set(fRoll, fPitch, fYaw); bodyQ.setFromEuler(body.rotation); upQ.setFromAxisAngle(UP, fYaw); hipW.copy(now.hip).applyQuaternion(upQ); padW.copy(now.hip).applyQuaternion(bodyQ); body.position.copy(hipW).sub(padW); let under = Infinity; for (const [p, r] of pose.pads || [[now.hip, 0.15], [now.neck, 0.2], [now.hF, 0.05], [now.hB, 0.05], [now.fF, 0.07], [now.fB, 0.07]]) under = Math.min(under, padW.copy(p).applyQuaternion(bodyQ).z + body.position.z - r); body.position.z += (fHigh - under) * Math.min(1, fall * 1.6); }
      // the board goes its own way, and comes back to her feet as she gets up
      if (F) { const gone = Math.hypot(me.x - F.from[0], me.y - F.from[1]); boardAt += boardV * dt; boardV *= 1 - Math.min(1, dt * 1.4); boardTurn += boardV * dt * 1.1; const back = clamp((F.t - (F.secs - 0.42)) / 0.42, 0, 1), e2 = back * back * (3 - 2 * back); deck.position.set((boardAt - gone) * (1 - e2), -0.42 * Math.min(1, F.t * 4) * (1 - e2), Math.sin(back * Math.PI) * 0.35 + (F.kind === 'slip' ? 0 : 0.13 * Math.min(1, F.t * 3) * (1 - e2) + 0.18 * Math.sin(Math.min(1, F.t * 3) * Math.PI))); deck.rotation.set((F.kind === 'slip' ? 0 : Math.PI * Math.min(1, F.t * 3)) * (1 - e2), 0, boardTurn * (1 - e2)); } else fell = null;
      // across a rail the board and she are turned together, facing the way they are going; braking, the board is swung side on; along a wall she lies out from it
      const turned = slide ? Math.PI / 2 : air || bailed || wall || grind ? 0 : (me.slip || 0) + shook * Math.sin(t * 23) * 0.05; { const spin = bailed ? 0 : me.spin || 0, jump = wasSpin - spin; const old = swing; swing = lerp(swing, turned, Math.min(1, dt * (slide || grind ? 11 : 30))); if (Math.abs(jump) > 0.3) { /* down, or onto a rail: the turn is counted out, and what is left to see of it comes round smoothly, going on the way it was going */ if (!air && !grind && !bailed) swing = me.slip || 0; eased = Math.atan2(Math.sin(jump + old - swing), Math.cos(jump + old - swing)); if (Math.abs(eased) > 2.3) { const on = Math.sign(wasSpin) || 1; if (Math.sign(eased) === on) eased -= on * Math.PI * 2; } easeL = 0.16 + Math.min(0.30, Math.abs(eased) * 0.10); easeT = 0; } wasSpin = spin; easeT += dt; const k2 = clamp((easeT - (Math.abs(eased) > 2.3 ? 0.10 : 0)) / easeL, 0, 1); spun = eased * (1 - k2 * k2 * (3 - 2 * k2)); } tip = lerp(tip, wall ? -me.wall.side * 1.12 : 0, Math.min(1, dt * 12)); const wx = wall ? me.wall.w.nx * -0.24 : 0, wy = wall ? me.wall.w.ny * -0.24 : 0;
      root.position.set(where.x + wx, where.y + wy, me.z + (where.z || 0)); root.rotation.x = tip; root.rotation.z = where.h + (bailed ? 0 : me.spin || 0) + fSpin + swing + spun - lean * (air ? 0.05 : 0.10); root.rotation.y = lerp(root.rotation.y, (where.pitch || 0) * (air ? 0.55 : 1), Math.min(1, dt * 9)); // tipped down the hill with the board
    }
    // ---- the real figure (src/race/real/skater.glb, made by scripts/race/skater): a person with a skeleton, worn in place of the jointed one.
    // The same hips, neck, feet and hands are asked for; here the thigh, shin and arm bones are turned to reach them, the spine leans
    // and opens towards the way she is going, and the head turns to look down the road. Lengths and the standing pose are read from
    // the model, so another model with the same bone names can be swapped in.
    let rig = null, suit = null; const knees = [0.3, 0.3]; // suit: her clothes as cloth (gear.js); knees: how far each is bent
    function wear(gltf) {
      try {
        const sc = gltf && gltf.scene, wrap = new T.Group(), B = {}; if (!sc) return false; wrap.rotation.x = Math.PI / 2; wrap.add(sc);
        sc.traverse(n => { if (n.isBone) B[n.name] = n; if (n.isMesh) { n.castShadow = true; n.frustumCulled = false; const m = n.material; if (m && m.name === 'outfit') { window.FBGear.loosen(T, n); suit = window.FBGear.cloth(T, n); } if (m && m.transparent) { m.transparent = false; m.alphaTest = 0.5; m.depthWrite = true; } if (m && m.name === 'skin') m.color.setRGB(0.8, 0.66, 0.57); /* the stock skin is pale; out of doors it is warmer */ } });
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
        const hipA = V(0, 0, 0), neckA = V(0, 0, 0), sd = V(0, 0, 0), kA = V(0, 0, 0), nA = V(0, 0, 0), d1 = V(0, 0, 0), d2 = V(0, 0, 0), goal = V(0, 0, 0), Rs = Q(), part = Q(), yawQ = Q(), qq = Q(), foot = Q(), kneeF = dirA(hintF), kneeB = dirA(hintB), elbowF = V(0, 0, 0), elbowB = V(0, 0, 0);
        const turn = (k, yaw) => part.copy(ONE).slerp(Rs, k).multiply(yawQ.setFromAxisAngle(upA, yaw));
        const limb = (up, low, end, a, b, hint, flat) => {
          carry(up); const p0 = W[up].p; bend(p0, goal, a, b, hint, kA); d1.subVectors(kA, p0); d2.subVectors(goal, kA); nA.crossVectors(d1, d2); if (nA.lengthSq() < 1e-7) nA.crossVectors(hint, d1);
          set(up, frame(d1, nA, qq).multiply(off[up])); set(low, frame(d2, nA, qq).multiply(off[low])); if (flat) set(end, flat); else carry(end);
        };
        if (window.FBPlayer && window.FBPlayer.curl) window.FBPlayer.curl(T, B, R, 0.45); // hands at rest, not held flat
        for (const k of Object.keys(parts)) parts[k].visible = false; for (const m of [head, cap, footF, footB, handF, handB]) m.visible = false;
        const fromA = new T.Matrix4().copy(toA).invert(), low = V(0, 0, 0), kn = V(0, 0, 0), PADS = [['head', 0.2], ['neck_01', 0.12], ['spine_03', 0.16], ['pelvis', 0.14], ['hand_l', 0.05], ['hand_r', 0.05], ['lowerarm_l', 0.05], ['lowerarm_r', 0.05], ['calf_l', 0.07], ['calf_r', 0.07], ['foot_l', 0.08], ['foot_r', 0.08]];
        rig = () => {
          const push = pose.push, down = pose.fall, open = 0.8 * push * (1 - down), L = (pose.lead || 0) * (1 - push) * (1 - down), O = pose.open * (1 - push);   // pushing, she turns to face down the road
          hipA.copy(now.hip).applyMatrix4(toA); neckA.copy(now.neck).applyMatrix4(toA); sd.subVectors(neckA, hipA).normalize(); Rs.setFromUnitVectors(sd0, sd);
          // the hips sit where they are asked to; the spine carries the lean up to the shoulders and opens them down the road
          { const b = B.pelvis, pa = par(b); turn(0.45, O * 0.12 + L * 0.2 + open); goal.copy(seat).applyQuaternion(part).negate().add(hipA); qq.copy(part).multiply(R.pelvis.q); W.pelvis.q.copy(qq); W.pelvis.p.copy(goal); b.quaternion.copy(pa.q).invert().multiply(qq); b.position.copy(goal).sub(pa.p).applyQuaternion(yawQ.copy(pa.q).invert()); }
          set('spine_01', turn(0.6, O * 0.35 + L * 0.45 + open).multiply(R.spine_01.q)); set('spine_02', turn(0.8, O * 0.7 + L * 0.75 + open * 1.1).multiply(R.spine_02.q)); set('spine_03', turn(1, O + L + open * 1.18).multiply(R.spine_03.q));
          const far0 = pose.open < 0.2 ? pose.open * 3 : 1; set('neck_01', turn(0.7, (0.75 * far0 + L * 1.05 + open * 0.45) * (1 - down * 0.7)).multiply(R.neck_01.q)); set('head', turn(0.25, (1.2 * far0 + L * 1.15 + open * 0.15) * (1 - down * 0.8)).multiply(R.head.q));
          carry('clavicle_l'); carry('clavicle_r'); pose.at ||= [[0, 0, 0], [0, 0, 0]]; for (const [i, n] of ['upperarm_l', 'upperarm_r'].entries()) { carry(n); low.copy(W[n].p).applyMatrix4(fromA).sub(now.neck).toArray(pose.at[i]); } // where her shoulders are: the hands are asked for from there
          goal.copy(now.hF).applyMatrix4(toA); limb('upperarm_l', 'lowerarm_l', 'hand_l', UA, FA, elbowF.copy(elF).transformDirection(toA), null);
          goal.copy(now.hB).applyMatrix4(toA); limb('upperarm_r', 'lowerarm_r', 'hand_r', UA, FA, elbowB.copy(elB).transformDirection(toA), null);
          // the feet: flat on the board, the front one angled a little down the road. Pushing, the back foot points the way she is going
          // and the knees follow the hips round. Down on the road the feet just follow the legs.
          const flat = down < 0.4, yF = 0.50 + 0.35 * push, yB = 1.45 * push;
          goal.copy(now.fF); goal.z += rise; goal.y += 0.06; goal.applyMatrix4(toA); limb('thigh_l', 'calf_l', 'foot_l', TH, SH, kn.copy(kneeF).applyAxisAngle(upA, open), flat ? foot.setFromAxisAngle(upA, yF).multiply(R.foot_l.q) : null);
          goal.copy(now.fB); goal.z += rise; goal.y += 0.06 * (1 - push); goal.applyMatrix4(toA); limb('thigh_r', 'calf_r', 'foot_r', TH, SH, kn.copy(kneeB).applyAxisAngle(upA, open), flat ? foot.setFromAxisAngle(upA, yB).multiply(R.foot_r.q) : null);
          for (const [i, s] of ['l', 'r'].entries()) knees[i] = clamp((1 - low.subVectors(W['foot_' + s].p, W['thigh_' + s].p).length() / (TH + SH)) * 2.6, 0, 1);
          // never under the road: whatever of her is lowest (a hand, her head, a hip) rests on it
          let under = 0; if (down > 0.02) for (const [name, pad] of PADS) { const z = low.copy(W[name].p).applyMatrix4(fromA).z - pad + 0.02; if (z < under) under = z; } pose.lift = -under; pose.pads = down > 0.02 ? (pose.kept ||= PADS.map(([n, r]) => [V(0, 0, 0), r])) : null; if (pose.pads) PADS.forEach(([name], i) => pose.pads[i][0].copy(W[name].p).applyMatrix4(fromA));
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

  window.FBSkate = { skater, gradeAt, moverAt, FLIPS, TWICE, GRABS, GRINDS, flipFor, grabFor, grindFor, BONES, plan, at, build, model };
})();
