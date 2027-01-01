/* City Circuit: two wheels (docs/race.md, "Two wheels").
 *
 * Some of what stands at the kerb in a free skate is not a car: a bicycle, a scooter, a big twin motorcycle or a sport bike. They are borrowed the
 * same way (drive.js has how each goes, ride.js the getting on and off), and ridden with her own figure sat on them: hands on the bars, feet on the
 * pedals or the pegs, the board slung across her back.
 *
 * The bicycle and the scooter are drawn here, and are our own: a city bicycle with swept bars, mudguards and a rack, and a step-through scooter with
 * a leg shield and a round lamp. The motorcycles are the garage's two (bikes.js), stood up with nobody on them.
 *
 * No browser in this half, so the tests read it:
 *   FBTwos.KINDS                     → what each is: its shape, and where her hips, neck, hands and feet go when she is on it
 *   FBTwos.choose(cars)              → which of the cars at the kerb are two-wheelers instead, and which kind: Map(car → kind)
 *   FBTwos.moments(kind)             → getting on, a moment at a time, in the form ride.js eases between
 *   FBTwos.riding(kind, turn, lean)  → her on it: { at, hip, neck, hL, hR, fL, fR }, with the pedals `turn` radians round
 * And the pictures:
 *   FBTwos.build(T, kind, coat, { night }) → the whole thing, with userData.update(dt, { v, steer, lat, pedal }) and userData.body, which leans
 *   FBTwos.stand(T, scene, cars, { ground, night }) → the ones at the kerb, light: { show(car, on, x, y, a), tick(x, y) }
 */
(function () {
  'use strict';
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), lerp = (a, b, t) => a + (b - a) * t, TAU = Math.PI * 2;

  // x forward, y left, z up, in metres, from the ground under its middle. hip, neck, hand, foot: hers, riding (the other hand and foot are across from
  // these). crank: the bicycle's, and how long its arms are. lean: how far it goes over in a corner, in radians
  const KINDS = {
    bicycle: { front: 0.56, rear: -0.52, r: 0.34, hip: [-0.22, 0, 0.955], neck: [-0.06, 0, 1.40], hand: [0.33, 0.25, 1.075], foot: [0, 0.135, 0.29], crank: [0, 0.29, 0.17], lean: 0.62 },
    scooter: { front: 0.66, rear: -0.62, r: 0.22, hip: [-0.30, 0, 0.815], neck: [-0.25, 0, 1.285], hand: [0.235, 0.26, 1.025], foot: [0.12, 0.115, 0.375], lean: 0.66 },
    twin: { shape: 'blacktop', hip: [-0.42, 0, 0.845], neck: [-0.21, 0, 1.285], hand: [0.265, 0.405, 1.118], foot: [0.30, 0.235, 0.44], lean: 0.8 },
    sport: { shape: 'hairpin', hip: [-0.36, 0, 0.975], neck: [0.02, 0, 1.285], hand: [0.325, 0.285, 0.905], foot: [-0.31, 0.19, 0.505], lean: 0.88 },
  };
  // One car in so many is a two-wheeler: more of them along the run's own street, where she starts, than in the streets off it. Which kind goes by turns,
  // so there is always a bicycle near and a sport bike is a find
  const TURNS = ['bicycle', 'scooter', 'twin', 'bicycle', 'scooter', 'sport', 'bicycle', 'twin'], EVERY = 7, AWAY = 23;
  function choose(cars) { const out = new Map(); let n = 0, m = 0, k = 0; for (const c of cars) { if (c.flow) continue; const off = Boolean(c.src && c.src.out); if ((off ? ++m % AWAY === 11 : ++n % EVERY === 3)) out.set(c, TURNS[k++ % TURNS.length]); } return out; }

  // her on it. On the bicycle the feet go round with the pedals; on the others they stay on the boards or the pegs
  function riding(kind, turn = 0) {
    const K = KINDS[kind], m = p => [p[0], -p[1], p[2]], at = [K.hip[0], 0]; let fL = K.foot, fR = m(K.foot);
    if (K.crank) { const [cx, cz, L] = K.crank; fL = [cx + Math.sin(turn) * L, K.foot[1], cz + Math.cos(turn) * L + 0.085]; fR = [cx - Math.sin(turn) * L, -K.foot[1], cz - Math.cos(turn) * L + 0.085]; }
    return { at, turn: 0, hip: K.hip, neck: K.neck, hL: K.hand, hR: m(K.hand), fL, fR };
  }
  // Getting on, from the left as people do: she comes up beside it, takes the bars, swings a leg over, sits, and lifts the other foot. [when, where she
  // stands (along it and out from it), the way she faces, hips, neck, left hand, right hand, left foot, right foot]
  function moments(kind) {
    const K = KINDS[kind], R = riding(kind), x = K.hip[0], out = 0.50, seat = K.hip[2], hand = K.hand, G = 0.075;
    const list = [
      [0.00, [x, out], 0, [x, out, 0.92], [x + 0.02, out, 1.39], [x + 0.16, out + 0.22, 0.93], [x + 0.14, out - 0.20, 0.95], [x + 0.02, out + 0.10, G], [x - 0.02, out - 0.10, G]],
      [0.30, [x, out], 0, [x, out - 0.04, 0.92], [x + 0.08, out - 0.10, 1.38], hand, [hand[0] - 0.05, 0.02, hand[2] + 0.02], [x + 0.02, out + 0.08, G], [x - 0.04, out - 0.12, G]],
      [0.62, [x, out - 0.16], 0, [x - 0.02, 0.22, Math.max(0.93, seat + 0.10)], [x + 0.10, 0.14, Math.max(1.38, seat + 0.52)], hand, [hand[0], -hand[1], hand[2]], [x + 0.04, out - 0.10, G], [x - 0.30, 0.04, seat + 0.30]],
      [0.92, [x, 0.10], 0, [x, 0.04, seat + 0.03], lerp3(R.neck, [x + 0.06, 0, seat + 0.48], 0.35), hand, [hand[0], -hand[1], hand[2]], [x + 0.06, 0.30, G], [R.fR[0], R.fR[1] - 0.06, Math.max(G, R.fR[2] - 0.10)]],
      [1.16, [x, 0], 0, R.hip, R.neck, R.hL, R.hR, [x + 0.08, 0.30, G], R.fR],
      [1.40, [x, 0], 0, R.hip, R.neck, R.hL, R.hR, R.fL, R.fR],
    ]; list.end = 1.40; return list;
  }
  function lerp3(a, b, t) { return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]; }

  // ---------- the pictures ----------
  const COATS = { saddle: 0x4a3423, rubber: 0x111113, steel: 0xb4b8bd, dark: 0x1b1c1f, lamp: 0xfff3d6, red: 0xb3121d };
  function kit(T, coat, o) {
    const mat = (color, x = {}) => new T.MeshStandardMaterial({ color, roughness: 0.6, ...x }), paint = mat(coat, { metalness: 0.45, roughness: 0.32 }); paint.userData.coat = true;
    const M = { paint, rubber: mat(COATS.rubber, { roughness: 0.88 }), steel: mat(COATS.steel, { metalness: 0.9, roughness: 0.28 }), dark: mat(COATS.dark, { roughness: 0.55, metalness: 0.3 }), saddle: mat(COATS.saddle, { roughness: 0.7 }), lamp: mat(COATS.lamp, { emissive: COATS.lamp, emissiveIntensity: o.night ? 2.2 : 0.25 }), red: mat(COATS.red, { emissive: COATS.red, emissiveIntensity: o.night ? 1.4 : 0.15 }) };
    const V = (x, y, z) => new T.Vector3(x, y, z), up = V(0, 1, 0), put = (into, g, m) => { const q = new T.Mesh(g, m); q.castShadow = true; q.receiveShadow = true; into.add(q); return q; };
    // a tube from one point to another, and one bent through several
    const rod = (into, a, b, r, m, r2 = r) => { const A = V(...a), B = V(...b), L = A.distanceTo(B), q = put(into, new T.CylinderGeometry(r2, r, L, o.plain ? 7 : 10), m); q.position.copy(A).add(B).multiplyScalar(0.5); q.quaternion.setFromUnitVectors(up, B.clone().sub(A).normalize()); return q; };
    const bend = (into, pts, r, m, n = 22) => put(into, new T.TubeGeometry(new T.CatmullRomCurve3(pts.map(p => V(...p)), false, 'centripetal'), o.plain ? Math.ceil(n / 2) : n, r, o.plain ? 6 : 9), m);
    const ball = (into, r, x, y, z, m, sx = 1, sy = 1, sz = 1) => { const q = put(into, new T.SphereGeometry(r, o.plain ? 12 : 20, o.plain ? 8 : 14), m); q.position.set(x, y, z); q.scale.set(sx, sy, sz); return q; };
    const box = (into, l, w, h, x, y, z, m) => { const q = put(into, new T.BoxGeometry(l, w, h), m); q.position.set(x, y, z); return q; };
    const drum = (into, r, len, x, y, z, m, seg = 20) => { const q = put(into, new T.CylinderGeometry(r, r, len, o.plain ? 12 : seg), m); q.position.set(x, y, z); return q; }; // its axis lies across, as a wheel's does
    const ring = (into, R, r, m, arc = TAU, seg = 30) => { const q = put(into, new T.TorusGeometry(R, r, o.plain ? 6 : 9, o.plain ? 18 : seg, arc), m); q.rotation.x = Math.PI / 2; return q; }; // standing up, facing along
    return { M, V, put, rod, bend, ball, box, drum, ring };
  }
  // a wheel on its own pivot: the pivot steers, and what is in it turns
  function wheel(T, K, body, x, r, tyre, spokes, k) {
    const pivot = new T.Group(), spin = new T.Group(); pivot.position.set(x, 0, r); pivot.add(spin); body.add(pivot); k.ring(spin, r - tyre, tyre, k.M.rubber);
    if (spokes) { k.ring(spin, r - tyre * 2 - 0.008, 0.009, k.M.steel); k.drum(spin, 0.024, 0.09, 0, 0, 0, k.M.steel, 10); for (let i = 0; i < spokes; i++) { const a = i / spokes * TAU, L = r - tyre * 2 - 0.012, s = i % 2 ? 0.028 : -0.028; k.rod(spin, [0, s, 0], [Math.cos(a) * L, 0, Math.sin(a) * L], 0.0022, k.M.steel); } }
    else { k.drum(spin, r - tyre * 1.9, 0.085, 0, 0, 0, k.M.steel, 18); k.drum(spin, 0.05, 0.10, 0, 0, 0, k.M.dark, 12); }
    return { pivot, spin, r };
  }

  function bicycle(T, g, body, coat, o) {
    const k = kit(T, coat, o), { M, rod, bend, ball, box, drum, ring } = k, K = KINDS.bicycle, steer = new T.Group(), hx = 0.40; steer.position.set(hx, 0, 0); body.add(steer);
    const front = wheel(T, K, steer, K.front - hx, K.r, 0.018, o.plain ? 10 : 16, k), rear = wheel(T, K, body, K.rear, K.r, 0.018, o.plain ? 10 : 16, k);
    const BB = [0, 0, 0.29], ST = [-0.20, 0, 0.80], HT = [0.37, 0, 0.86], HB = [0.40, 0, 0.72], RH = [K.rear, 0, K.r];
    rod(body, BB, ST, 0.017, M.paint); rod(body, ST, HT, 0.016, M.paint); rod(body, BB, HB, 0.019, M.paint); rod(body, HB, HT, 0.021, M.paint); rod(body, ST, [-0.235, 0, 0.93], 0.012, M.steel);
    for (const s of [-1, 1]) { rod(body, [BB[0], s * 0.03, BB[2]], [RH[0], s * 0.052, RH[2]], 0.010, M.paint); rod(body, [ST[0], s * 0.02, ST[2] - 0.02], [RH[0], s * 0.052, RH[2]], 0.009, M.paint); rod(steer, [HB[0] - hx, s * 0.03, HB[2] - 0.02], [K.front - hx, s * 0.048, K.r], 0.011, M.paint, 0.013); }
    // the saddle, the bars swept back to her hands, a bell
    ball(body, 0.1, -0.245, 0, 0.945, M.saddle, 1.35, 0.72, 0.26); rod(steer, [HT[0] - hx, 0, HT[2] - 0.02], [0.345 - hx, 0, 1.045], 0.013, M.steel);
    bend(steer, [[K.hand[0] - 0.05 - hx, -K.hand[1] - 0.02, K.hand[2] - 0.012], [0.40 - hx, -0.17, 1.055], [0.41 - hx, 0, 1.05], [0.40 - hx, 0.17, 1.055], [K.hand[0] - 0.05 - hx, K.hand[1] + 0.02, K.hand[2] - 0.012]], 0.011, M.steel, 26);
    for (const s of [-1, 1]) rod(steer, [K.hand[0] - 0.06 - hx, s * (K.hand[1] + 0.02), K.hand[2] - 0.012], [K.hand[0] + 0.04 - hx, s * (K.hand[1] - 0.005), K.hand[2] - 0.012], 0.016, M.rubber); ball(steer, 0.024, 0.39 - hx, 0.10, 1.085, M.steel);
    // mudguards, a rack, a stand, a lamp and a reflector
    const guard = (into, x, from, arc) => { const q = ring(into, K.r + 0.022, 0.016, M.paint, arc, 18); q.scale.set(1, 1, 1.9); q.position.set(x, 0, K.r); q.rotation.z = from; return q; }; // from so far above the road in front, over the top
    guard(steer, K.front - hx, 0.5, 2.1); guard(body, K.rear, 0.25, 2.5);
    for (const s of [-1, 1]) { rod(body, [RH[0], s * 0.055, RH[2]], [RH[0] - 0.02, s * 0.065, 0.735], 0.006, M.steel); rod(body, [RH[0] - 0.22, s * 0.065, 0.735], [RH[0] + 0.20, s * 0.065, 0.735], 0.006, M.steel); } box(body, 0.40, 0.12, 0.008, RH[0], 0, 0.738, M.dark);
    rod(body, [-0.12, 0.05, 0.27], [-0.20, 0.20, 0.02], 0.007, M.steel); drum(steer, 0.034, 0.05, 0.45 - hx, 0, 0.93, M.lamp, 14).rotation.z = Math.PI / 2; box(body, 0.012, 0.05, 0.03, RH[0] - 0.235, 0, 0.72, M.red);
    // the cranks go round; the pedals stay level
    const crank = new T.Group(); crank.position.set(...BB); body.add(crank); drum(crank, 0.088, 0.006, 0, -0.058, 0, M.steel, 22); const pedals = [];
    for (const s of [-1, 1]) { rod(crank, [0, s * 0.062, 0], [0, s * 0.068, s * K.crank[2]], 0.009, M.steel); const p = new T.Group(); p.position.set(0, s * 0.12, s * K.crank[2]); crank.add(p); box(p, 0.095, 0.085, 0.018, 0, 0, 0, M.dark); pedals.push(p); }
    drum(body, 0.036, 0.012, RH[0], -0.06, RH[2], M.steel, 14); for (const z of [0.088, -0.088]) rod(body, [0, -0.058, BB[2] + z], [RH[0], -0.06, RH[2] + z * 0.4], 0.0035, M.dark);
    return { wheels: [front, rear], steer, crank, pedals, lock: 0.5 };
  }

  function scooter(T, g, body, coat, o) {
    const k = kit(T, coat, o), { M, rod, bend, ball, box, drum } = k, K = KINDS.scooter, steer = new T.Group(), hx = 0.50; steer.position.set(hx, 0, 0); body.add(steer);
    const front = wheel(T, K, steer, K.front - hx, K.r, 0.055, 0, k), rear = wheel(T, K, body, K.rear, K.r, 0.058, 0, k);
    // the front end turns together: the wheel and its guard, the column, the lamp in its housing, the bars and mirrors
    ball(steer, 0.27, K.front - hx, 0, K.r + 0.07, M.paint, 1.0, 0.36, 0.62); rod(steer, [K.front - hx - 0.02, 0.075, K.r], [0.34 - hx, 0.03, 0.78], 0.02, M.dark); rod(steer, [0.40 - hx, 0, 0.64], [0.27 - hx, 0, 0.99], 0.028, M.paint);
    ball(steer, 0.13, 0.285 - hx, 0, 1.0, M.paint, 1.15, 1.55, 0.78); { const q = drum(steer, 0.072, 0.03, 0.40 - hx, 0, 1.0, M.lamp, 22); q.rotation.z = Math.PI / 2; const rim = drum(steer, 0.082, 0.02, 0.392 - hx, 0, 1.0, M.steel, 22); rim.rotation.z = Math.PI / 2; }
    bend(steer, [[K.hand[0] - 0.03 - hx, -K.hand[1] - 0.05, K.hand[2] - 0.012], [0.25 - hx, -0.14, 1.03], [0.25 - hx, 0.14, 1.03], [K.hand[0] - 0.03 - hx, K.hand[1] + 0.05, K.hand[2] - 0.012]], 0.013, M.steel, 20);
    for (const s of [-1, 1]) { rod(steer, [K.hand[0] - 0.03 - hx, s * (K.hand[1] + 0.055), K.hand[2] - 0.012], [K.hand[0] - 0.02 - hx, s * (K.hand[1] - 0.055), K.hand[2] - 0.012], 0.018, M.rubber); rod(steer, [0.25 - hx, s * 0.17, 1.03], [0.27 - hx, s * 0.27, 1.21], 0.005, M.steel); const m = ball(steer, 0.05, 0.27 - hx, s * 0.275, 1.235, M.steel, 0.25, 1.15, 0.8); m.castShadow = false; }
    // the leg shield, the boards her feet are on, and the tail over the engine
    { const q = box(body, 0.035, 0.40, 0.56, 0.355, 0, 0.60, M.paint); q.rotation.y = -0.24; const e = ball(body, 0.2, 0.30, 0, 0.87, M.paint, 0.22, 1.0, 0.5); e.castShadow = false; }
    box(body, 0.52, 0.34, 0.05, 0.10, 0, 0.285, M.paint); box(body, 0.46, 0.27, 0.012, 0.10, 0, 0.316, M.rubber); ball(body, 0.3, -0.42, 0, 0.49, M.paint, 1.55, 0.62, 0.78); box(body, 0.22, 0.30, 0.22, -0.16, 0, 0.42, M.paint);
    ball(body, 0.2, -0.36, 0, 0.745, M.saddle, 1.85, 0.80, 0.32); box(body, 0.03, 0.10, 0.045, -0.885, 0, 0.55, M.red); drum(body, 0.045, 0.34, -0.50, -0.175, 0.23, M.steel, 14).rotation.z = Math.PI / 2; rod(body, [-0.20, 0.10, 0.27], [-0.26, 0.24, 0.02], 0.008, M.steel);
    box(body, 0.012, 0.16, 0.09, -0.89, 0, 0.40, M.dark);
    return { wheels: [front, rear], steer, lock: 0.45 };
  }

  // The whole thing. The body leans, and is what she sits in; the wheels turn and the front end steers
  function build(T, kind, coat, o = {}) {
    const K = KINDS[kind];
    if (K.shape) { const g = window.FBCars.build(T, { shape: K.shape, color: coat, accent: kind === 'sport' ? 0xc1121f : 0xc0964a, street: true }, { night: o.night, plain: Boolean(o.plain) }); if (g.userData.rider) g.userData.rider(false); g.userData.two = kind; return g; }
    const g = new T.Group(), body = new T.Group(); g.add(body); const P = (kind === 'bicycle' ? bicycle : scooter)(T, g, body, coat, o); let tilt = 0, turn = 0, round = 0;
    g.userData.body = body; g.userData.wheels = P.wheels; g.userData.two = kind; g.userData.round = () => round;
    g.userData.update = (dt, s) => { const v = s.v || 0; for (const w of P.wheels) w.spin.rotation.y += v / w.r * dt; turn = lerp(turn, clamp(s.steer || 0, -1, 1) * P.lock * clamp(1.15 - Math.abs(v) / 14, 0.18, 1), Math.min(1, dt * 9)); P.steer.rotation.z = turn;
      tilt = lerp(tilt, (s.lat || 0) * K.lean, Math.min(1, dt * 6)); body.rotation.x = tilt;
      if (P.crank) { round += (s.pedal || 0) * dt; P.crank.rotation.y = round; for (const p of P.pedals) p.rotation.y = -round; } };
    return g;
  }

  // ---------- the ones at the kerb ----------
  // Each kind is made once, fused into a piece in its own colour and a piece for the rest, and stood wherever one is; a coat of paint is a material
  function stand(T, scene, cars, o = {}) {
    const dies = {}, coats = new Map(), fuse = window.FBParked && window.FBParked.fuser ? window.FBParked.fuser(T) : null, ground = o.ground || null, all = [];
    const die = kind => { if (dies[kind]) return dies[kind]; const whole = build(T, kind, 0xffffff, { night: o.night, plain: true }); whole.updateMatrixWorld(true); const tint = [], rest = [], shown = k => { for (let q = k; q; q = q.parent) if (!q.visible) return false; return true; };
      whole.traverse(k => { if (!k.isMesh || !shown(k) || k.material.transparent || !k.geometry.attributes.normal) return; const m = k.material; (m.userData.coat || m.userData.own || m.userData.tint ? tint : rest).push(k); });
      const parts = [tint, rest].map(ks => (ks.length ? fuse(ks) : null)); if (parts[0]) parts[0].deleteAttribute('color'); // (the one it was made from is never drawn, so there is nothing of it on the graphics chip to give back)
      return (dies[kind] = { tint: parts[0], rest: parts[1], mat: new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.45, side: T.DoubleSide }) }); };
    const coat = c => { if (!coats.has(c)) coats.set(c, new T.MeshStandardMaterial({ color: c, metalness: 0.45, roughness: 0.32, side: T.DoubleSide })); return coats.get(c); };
    const place = (g, x, y, a) => { const z = ground ? ground.at(x, y) : 0, gr = ground && ground.grade ? ground.grade(x, y) : [0, 0], c = Math.cos(a), s = Math.sin(a); g.position.set(x, y, z + 0.01); g.rotation.set(Math.atan(-gr[0] * s + gr[1] * c) + 0.13, -Math.atan(gr[0] * c + gr[1] * s), a); g.userData.at = [x, y]; }; // on its stand, it leans a little
    if (fuse) for (const c of cars) { const D = die(c.kind), g = new T.Group(); g.rotation.order = 'ZYX'; g.userData.hill = 'own'; g.userData.always = true; for (const [geo, mat] of [[D.tint, coat(c.coat)], [D.rest, D.mat]]) { if (!geo) continue; const m = new T.Mesh(geo, mat); m.castShadow = true; m.receiveShadow = true; m.userData.always = true; g.add(m); } place(g, c.x, c.y, c.a); scene.add(g); c.light = g; all.push(g); }
    return { count: all.length,
      show(c, on, x, y, a) { if (!c.light) return; c.light.userData.off = !on; c.light.visible = Boolean(on); if (on && x !== undefined) place(c.light, x, y, a); },
      tick(x, y, far = 150) { const f = far * far; for (const g of all) { if (g.userData.off) continue; const [gx, gy] = g.userData.at; g.visible = (gx - x) * (gx - x) + (gy - y) * (gy - y) < f; } } };
  }

  window.FBTwos = { KINDS, TURNS, choose, riding, moments, build, stand };
})();
