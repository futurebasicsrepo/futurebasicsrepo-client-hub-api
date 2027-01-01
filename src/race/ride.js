/* City Circuit: getting in and out of cars, and driving them, as it is seen (docs/race.md, "Getting in and out of cars"). How a car goes is drive.js.
 *
 * She steps off, picks the board up, goes round to the driver's door, opens it, puts the board on the other seat, sits, swings her legs in and pulls the
 * door to. Nothing is cut away from: it is her own figure (player.js) and the car's own door (roadcars.js). The car at the kerb is one of a crowd of
 * light ones (parked.js); as she steps off, a whole one takes its place, with an inside, a skin that bends and parts that come off. It stays where it is
 * left, and goes back to being one of the crowd once she is well away, or in another.
 *
 *   FBRide.create({ T, scene, look, run, world, parked, ground, assets, night, gentle, damage, cast(), skater, sound(), buzz, feel, shout, tip, folk }) →
 *     { on, phase, near(me), enter(car), out(), step(dt, input), frame(dt, now, camera, tall), view(), can, stop() }
 *   on: she is off the board (walking to a car, in it, or getting out). phase: 'in', 'drive' or 'out'. can: she can get out just now
 */
(function () {
  'use strict';
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), lerp = (a, b, t) => a + (b - a) * t, ease = t => t * t * (3 - 2 * t), hyp = Math.hypot, soft = (k, dt) => 1 - Math.exp(-k * dt), wrap = a => { a = (a + Math.PI) % (Math.PI * 2); return (a < 0 ? a + Math.PI * 2 : a) - Math.PI; };
  const WALK = 3.1, VIEWS = ['chase', 'seat', 'far'];

  // ---------- the moments of getting in ----------
  // Each: [when, where she is (along the car and out from it), the way she faces (0: the way the car does), hips, neck, left hand, right hand, left foot,
  // right foot], all in the car's own metres. C: the car's measurements (from roadcars.js). Between them she is eased from one to the next; getting out
  // is the same moments the other way round.
  function moments(C) {
    const { d0, d1, W, sx, sy, hz, fl, belt, top } = C, out = W + 0.36, hx = d1 + 0.17, up = (u, v, z = 0.92) => [u, v, z];
    return [
      [0.00, [d1 + 0.02, W + 0.56], -1.57, up(d1 + 0.02, W + 0.56), [d1 + 0.03, W + 0.52, 1.39], [d1 + 0.26, W + 0.42, 0.98], [d1 - 0.22, W + 0.52, 0.93], [d1 + 0.13, W + 0.55, 0.075], [d1 - 0.10, W + 0.60, 0.075]],
      [0.26, [d1 + 0.02, W + 0.54], -1.57, up(d1 + 0.02, W + 0.52, 0.91), [d1 + 0.06, W + 0.42, 1.36], [hx, W + 0.05, belt - 0.09], [d1 - 0.22, W + 0.54, 0.93], [d1 + 0.13, W + 0.50, 0.075], [d1 - 0.10, W + 0.62, 0.075]],
      [0.62, [d1 - 0.16, W + 0.62], -1.35, up(d1 - 0.16, W + 0.62), [d1 - 0.12, W + 0.58, 1.38], [d1 + 0.20, W + 0.52, belt + 0.10], [d1 - 0.40, W + 0.56, 0.95], [d1 - 0.04, W + 0.60, 0.075], [d1 - 0.30, W + 0.68, 0.075]],
      [0.98, [sx - 0.02, out], -0.25, up(sx - 0.02, out, 0.91), [sx + 0.02, out - 0.02, 1.37], [sx + 0.34, W + 0.50, belt + 0.04], [sx + 0.10, W + 0.02, top + 0.02], [sx + 0.02, out + 0.11, 0.075], [sx + 0.04, out - 0.10, 0.075]],
      [1.26, [sx, out - 0.04], 0, up(sx - 0.02, out - 0.12, 0.84), [sx + 0.10, out - 0.12, 1.24], [sx + 0.36, W + 0.44, belt + 0.03], [sx + 0.22, W - 0.04, top - 0.01], [sx, out + 0.05, 0.075], [sx + 0.46, sy + 0.10, fl + 0.17]],
      [1.54, [sx, lerp(out, sy, 0.62)], 0, up(sx, sy + 0.20, hz + 0.15), [sx + 0.20, sy + 0.27, hz + 0.52], [sx + 0.34, W + 0.30, belt - 0.02], [sx + 0.34, sy - 0.06, hz + 0.30], [sx + 0.08, out - 0.10, 0.11], [sx + 0.58, sy - 0.10, fl + 0.085]],
      [1.78, [sx, sy], 0, up(sx, sy, hz), [sx - 0.07, sy, hz + 0.47], [sx + 0.36, W - 0.02, belt - 0.10], [sx + 0.46, sy - 0.12, hz + 0.33], [sx + 0.30, W + 0.02, fl + 0.24], [sx + 0.62, sy - 0.10, fl + 0.085]],
      [2.02, [sx, sy], 0, up(sx, sy, hz), [sx - 0.11, sy, hz + 0.47], [sx + 0.38, W - 0.10, belt - 0.10], [sx + 0.48, sy - 0.12, hz + 0.33], [sx + 0.60, sy + 0.12, fl + 0.085], [sx + 0.62, sy - 0.10, fl + 0.085]],
      [2.40, [sx, sy], 0, up(sx, sy, hz), [sx - 0.12, sy, hz + 0.47], [sx + 0.46, sy + 0.14, hz + 0.33], [sx + 0.48, sy - 0.13, hz + 0.33], [sx + 0.60, sy + 0.12, fl + 0.085], [sx + 0.62, sy - 0.10, fl + 0.085]],
    ].map(m => { if (top != null && m[0] >= BEND - 1e-9) m[4] = under(m[3], m[4], top - ROOF + (m[0] < BEND + 0.01 ? 0.05 : 0)); return m; }); }
  const IN = 2.40, SHUT = 2.02, HEARD = 2.32; // she is in; the door starts to; it is to
  /* The board across her back on two wheels: along her spine, its grip against her back and its wheels away from her, far enough out that neither
   * the deck nor the trucks are in her. k: the kind's numbers (twos.js: where her hips and neck are). → where its middle is, and how it is turned */
  const BACK = 0.115 + 0.1155; // from the line of her spine to the board's own middle, which is on the ground under it: her back and her shirt, and then as far as its grip is above its wheels (HIGH in gear.js)
  function across(k) { const dx = k.neck[0] - k.hip[0], dz = k.neck[2] - k.hip[2], L = hyp(dx, dz), ux = dx / L, uz = dz / L; return { x: k.hip[0] + ux * 0.30 - uz * BACK, z: k.hip[2] + uz * 0.30 + ux * BACK, turn: Math.atan2(uz, -ux) }; }
  /* Her head stays under the roof. From the moment she bends to get in, her neck is kept far enough below the roof's middle line for her head, and
   * what she has on it, to be inside: her back leans to make up the height it gives up, forward as she ducks in at the door and back into the seat
   * once she is sat, as in any low car. moments() does it to each of its moments from there on, so that she moves between them as smoothly as before.
   * hip, neck: in the car's metres; most: how high her neck may be. → where her neck is */
  function under(hip, neck, most) {
    if (!(neck[2] > most)) return neck; const L = Math.hypot(neck[0] - hip[0], neck[1] - hip[1], neck[2] - hip[2]), dz = Math.max(0.2, most - hip[2]), flat = Math.min(0.34, Math.sqrt(Math.max(0, L * L - dz * dz))); let ux = neck[0] - hip[0], uy = neck[1] - hip[1]; const h0 = Math.hypot(ux, uy); if (h0 < 0.02) { ux = -1; uy = 0; } else { ux /= h0; uy /= h0; }
    const out = Math.max(h0, flat); return [hip[0] + ux * out, hip[1] + uy * out, hip[2] + dz];
  }
  const BEND = 1.26, ROOF = 0.44; // when she bends to get in; how far under the roof's middle line her neck is kept, sat (a little less as she bends, still outside)
  // how far open the door is, so long after she reaches for it
  const doorAt = t => (t < 0.30 ? 0 : t < 0.78 ? ease((t - 0.30) / 0.48) : t < SHUT ? 1 : 1 - Math.pow(clamp((t - SHUT) / (HEARD - SHUT), 0, 1), 1.6));
  function momentAt(K, t) { let i = 1; while (i < K.length - 1 && K[i][0] < t) i++; const a = K[i - 1], b = K[i], k = ease(clamp((t - a[0]) / (b[0] - a[0]), 0, 1)), mix = (p, q) => p.map((v, j) => lerp(v, q[j], k)); return { at: mix(a[1], b[1]), turn: lerp(a[2], b[2], k), hip: mix(a[3], b[3]), neck: mix(a[4], b[4]), hL: mix(a[5], b[5]), hR: mix(a[6], b[6]), fL: mix(a[7], b[7]), fR: mix(a[8], b[8]) }; }
  // the way on foot from where she is to the door, going round the car and not through it: [[along, out], …] in the car's own metres
  function wayRound(L, W, from, to) { const pad = 0.62, out = [], ex = L / 2 + pad, ey = W + pad - 0.1; if (from[1] < ey - 0.05) { const end = from[0] > 0 ? 1 : -1; if (Math.abs(from[0]) < ex) out.push([end * ex, Math.min(from[1], -ey)]); out.push([end * ex, from[1] < 0 ? Math.max(from[1], -ey) : from[1]], [end * ex, ey]); } out.push(to); return out.filter((p, i) => i === out.length - 1 || hyp(p[0] - from[0], p[1] - from[1]) > 0.3); }

  // ---------- things sent flying ----------
  // Whatever is drawn near a spot is prised out of the street's big shared pieces and thrown: the corners of a merged mesh, or its own place in a crowd of
  // the same thing. It tumbles, lands, slides and lies there
  function pry(T, roots, inside, at) {
    const bits = [], M = new T.Matrix4(), v = new T.Vector3(); for (const root of roots) root.traverse(m => { if (!m.isMesh || !m.geometry || !m.visible) return; const p = m.geometry.attributes.position; if (!p) return;
      if (m.isInstancedMesh) { const list = []; for (let i = 0; i < m.count; i++) { m.getMatrixAt(i, M); v.setFromMatrixPosition(M); if (M.elements[0] || M.elements[1] || M.elements[2]) if (inside(v.x, v.y, v.z)) list.push([i, M.clone()]); } if (list.length) bits.push({ m, list }); return; }
      if (!/^park-/.test(m.name)) return; const idx = [], A = p.array; for (let i = 0; i < p.count; i++) if (inside(A[i * 3], A[i * 3 + 1], A[i * 3 + 2])) idx.push(i); if (idx.length) { const N = m.geometry.attributes.normal; bits.push({ m, idx, was: Float32Array.from(idx.flatMap(i => [A[i * 3], A[i * 3 + 1], A[i * 3 + 2]])), nor: N ? Float32Array.from(idx.flatMap(i => [N.getX(i), N.getY(i), N.getZ(i)])) : null, flat: /contact|art/.test(m.name) }); } });
    const D = new T.Matrix4(), O = new T.Matrix4().makeTranslation(-at[0], -at[1], -at[2]), n3 = new T.Matrix3();
    return bits.length ? { set(pos, quat) { D.compose(pos, quat, v.set(1, 1, 1)).multiply(O); n3.setFromMatrix4(D); const w = new T.Vector3(); for (const b of bits) { if (b.list) { for (const [i, was] of b.list) b.m.setMatrixAt(i, M.multiplyMatrices(D, was)); b.m.instanceMatrix.needsUpdate = true; continue; } const P = b.m.geometry.attributes.position, N = b.m.geometry.attributes.normal; b.idx.forEach((i, j) => { if (b.flat) { P.setZ(i, -60); return; } w.set(b.was[j * 3], b.was[j * 3 + 1], b.was[j * 3 + 2]).applyMatrix4(D); P.setXYZ(i, w.x, w.y, w.z); if (b.nor) { w.set(b.nor[j * 3], b.nor[j * 3 + 1], b.nor[j * 3 + 2]).applyMatrix3(n3); N.setXYZ(i, w.x, w.y, w.z); } }); P.needsUpdate = true; if (N) N.needsUpdate = true; } } } : null;
  }

  function create(X) {
    const { T, scene, look, run, world: W, ground } = X, D = window.FBDrive, M = window.FBRoam, V = (x, y, z) => new T.Vector3(x, y, z), baseAt = (x, y) => (ground ? ground.at(x, y) : 0), fleet = D.fleet(W, X.parked.list), flying = [], spouts = [];
    let phase = '', car = null, d = null, model = null, door = null, cabin = null, her = null, board = null, C = null, K = null, clock = 0, path = null, walk = null, said = 0, view = VIEWS.includes(X.view) ? X.view : 'chase', standing = null, slowed = 0, jolt = 0, joltTo = 0, rough = 0, wheelTurn = 0, lastGear = 0, bits = null, hushed = false, outAt = null;
    // the two-wheelers among them (twos.js): each stands as itself, so the car whose place it took is put away
    const TW = window.FBTwos, twos = TW ? TW.stand(T, scene, fleet.cars.filter(c => c.two), { ground, night: X.night }) : null; if (twos) for (const c of fleet.cars) if (c.two) X.parked.show(c.src, false);
    const showAt = (c, on, x, y, a) => (c.two ? twos && twos.show(c, on, x, y, a) : X.parked.show(c.src, on, x, y, a)); let two = false, spilt = false;
    const cam = { p: V(0, 0, 0), to: V(0, 0, 0), fov: 58, h: 0, hv: 0, zoom: 1, z: null, set: false }, tmp = V(0, 0, 0), aim = V(0, 0, 0), spin = new T.Quaternion(), S = () => X.sound(), me = run.me;

    // from the car's own metres to the world's, on whatever slope it stands
    const place = (u, v, z, out = tmp) => { const c = Math.cos(d.h), s = Math.sin(d.h); return out.set(d.x + c * u - s * v, d.y + s * u + c * v, d.z + z + u * Math.tan(d.pitch) + v * Math.tan(d.roll)); };
    const stand = () => { model.position.set(d.x, d.y, d.z); model.rotation.set(d.roll + (model.userData.down || 0), -d.pitch, d.h); const s = model.userData.shade, up = d.air ? Math.max(0, d.z - baseAt(d.x, d.y)) : 0; if (s) { s.position.z = 0.085 - up; s.material.opacity = (d.spec.two ? 0.5 : 0.86) / (1 + up * 1.2); } }; // in the air, the dark under it stays on the ground

    // ---------- a whole car in place of a light one ----------
    function whole(c, fine = 1) { // fine: how large its pictures are; a car only seen from outside, and from behind, can do with half
      if (D.KINDS[c.kind].two) { const m = TW.build(T, c.kind, c.coat, { night: X.night }); m.rotation.order = 'ZYX'; m.userData.hill = 'own'; scene.add(m); if (look.steady) look.steady(m); m.add(m.userData.shade = shade(D.KINDS[c.kind])); return m; }
      const k = D.KINDS[c.kind], m = window.FBCars.build(T, { shape: k.shape, color: c.coat, street: true, trim: [0x4a3b30, 0x35373b, 0x5b4632, 0x2b2c30][c.i % 4], plate: `${'BCDFGHKLMNPRSTVW'[c.i % 16]}${'KLMNPRSTVWXZ'[(c.i * 5) % 12]}${'ABCDEFGHJKLM'[(c.i * 7) % 12]} ${1000 + (c.i * 2731) % 8999}` }, { night: X.night, lit: X.lit, doors: true, wreck: true, scale: (look.level < 2 ? 0.7 : 1) * fine }); m.rotation.order = 'ZYX'; m.userData.hill = 'own'; scene.add(m); if (look.steady) look.steady(m); m.add(m.userData.shade = shade(k)); return m; }
    // the dark it stands in: as wide as the car and a hand's breadth more
    let dim = null; const shade = k => { if (!dim) { const c = document.createElement('canvas'); c.width = 128; c.height = 64; const g = c.getContext('2d'); g.filter = 'blur(5px)'; g.fillStyle = '#000'; g.fillRect(12, 11, 104, 42); dim = new T.CanvasTexture(c); } const s = new T.Mesh(new T.PlaneGeometry(k.L * 128 / 108 * (k.two ? 0.86 : 1), k.W * 64 / 40 * (k.two ? 0.62 : 1)), new T.MeshBasicMaterial({ map: dim, color: 0x000000, transparent: true, opacity: k.two ? 0.5 : 0.86, depthWrite: false })); /* two wheels stand in very little dark */ s.position.z = 0.085; s.renderOrder = 12; s.userData.keep = true; return s; };
    const bin = m => { if (!m) return; scene.remove(m); const seen = new Set(); m.traverse(o => { if (!o.isMesh || o.userData.keep) return; o.geometry.dispose(); for (const q of [].concat(o.material)) { if (seen.has(q)) continue; seen.add(q); for (const t of [q.map, q.userData && q.userData.art, q.userData && q.userData.mask]) if (t && t.dispose) t.dispose(); q.dispose(); } }); };
    // the last car she left: one of the crowd again, where it stands
    const settle = () => { if (!standing) return; bin(standing.model); if (standing.cabin) standing.cabin.dispose(); showAt(standing.car, true, standing.car.x, standing.car.y, standing.car.a); standing = null; };

    const near = m => (phase || run.over || !X.cast() || m.v > 8.5 || m.z > 0.4 ? null : fleet.near(m.x, m.y, 2.6));

    function enter(c) {
      if (phase || !c) return false; const cast = X.cast(); if (!cast) return false; if (standing && standing.car !== c) settle(); car = c; phase = 'in'; clock = 0; said = 0;
      const again = standing && standing.car === c; model = again ? standing.model : whole(c); cabin = again ? standing.cabin : null; standing = null; door = model.userData.door; d = D.start(W, fleet, c, { damage: X.damage }); d.run = run; { const g = ground ? ground.grade(d.x, d.y) : [0, 0], cc = Math.cos(d.h), s = Math.sin(d.h); d.pitch = Math.atan(g[0] * cc + g[1] * s); d.roll = Math.atan(-g[0] * s + g[1] * cc); } showAt(c, false); two = Boolean(d.spec.two); model.userData.down = 0; stand();
      if (two) { const hx = TW.KINDS[c.kind].hip[0]; door = null; C = { W: d.spec.W / 2, d1: hx, sx: hx }; K = TW.moments(c.kind); } // she gets on it, from the left
      else { door.keep = true; door.set(0); const Sh = window.FBRoad.SHAPES[d.spec.shape], F = window.FBRoad.lines(Sh), [d0, d1] = Sh.doors[0]; C = { d0, d1, W: d.spec.W / 2, sx: door.sit.x, sy: door.sit.y, hz: door.sit.z + 0.075, fl: door.floor, belt: F.belt((d0 + d1) / 2), top: F.top(door.sit.x), side: -door.sit.y }; K = moments(C); }
      if (!her) { her = window.FBPlayer.make(T, cast.SK, cast.gltf, {}, 1); scene.add(her.root); if (look.steady) look.steady(her.root); board = window.FBGear.board(T); board.userData.hill = 'own'; scene.add(board); }
      her.root.visible = board.visible = true; X.skater.root.visible = false; const cc = Math.cos(d.h), s = Math.sin(d.h), dx = me.x - d.x, dy = me.y - d.y, from = [dx * cc + dy * s, -dx * s + dy * cc]; path = wayRound(d.spec.L, C.W, from, K[0][1]); walk = { at: from, h: me.dir, v: clamp(me.v, 1.2, 4.2), t: 0 }; me.mode = 'drive'; me.v = 0; if (run.combo) { run.score += run.combo.pts * Math.max(1, run.combo.mult); Object.assign(run.combo, { pts: 0, mult: 0, t: 0, list: [] }); }
      cam.set = false; if (S()) { S().hit('pop'); } X.buzz(14); return true;
    }

    // ---------- her, on foot and at the door ----------
    // she is posed in the car's own metres, whichever way she faces
    function pose(q, dt, x = {}) { const c = Math.cos(-q.turn), s = Math.sin(-q.turn), z0 = q.at[0] * Math.tan(d.pitch) + q.at[1] * Math.tan(d.roll), loc = p => { const u = p[0] - q.at[0], v = p[1] - q.at[1]; return [u * c - v * s, u * s + v * c, p[2] + p[0] * Math.tan(d.pitch) + p[1] * Math.tan(d.roll) - z0]; }; place(q.at[0], q.at[1], 0, aim); her.update(dt, { x: aim.x, y: aim.y, z: aim.z, h: d.h + q.turn, v: 0, act: 'posed', t: 1, pose: { hip: loc(q.hip), neck: loc(q.neck), hL: loc(q.hL), hR: loc(q.hR), fL: loc(q.fL), fR: loc(q.fR), tL: x.tL || 0, tR: x.tR || 0 }, nod: x.nod || 0, deck: x.deck ?? 0 }); }
    // the board: carried on its side in her right hand (player.js, tuck); thrown across onto the other seat as she gets in, and taken from it as she gets out
    const seatAt = out => place(C.sx + 0.06, -C.sy, C.hz + 0.02, out), qA = new T.Quaternion(), qB = new T.Quaternion(), e1 = new T.Euler(0, 0, 0, 'ZYX');
    function carry(k) { her.tuck(aim, qA); if (k > 0) { seatAt(tmp); tmp.z += Math.sin(k * Math.PI) * 0.04; aim.lerp(tmp, k); qB.setFromEuler(e1.set(0.5, -0.12, d.h + 1.45, 'ZYX')); qA.slerp(qB, k); } board.position.copy(aim); board.quaternion.copy(qA); }

    function approach(dt) { // on foot to the door
      const to = path[0], dx = to[0] - walk.at[0], dy = to[1] - walk.at[1], L = hyp(dx, dy), last = path.length === 1, v = last && L < 0.9 ? Math.max(1.0, WALK * L / 0.9) : WALK; walk.v = lerp(walk.v, v, soft(6, dt)); walk.t += dt; const g = Math.min(L, walk.v * dt); if (L > 1e-3) { walk.at[0] += dx / L * g; walk.at[1] += dy / L * g; } let want = d.h + Math.atan2(dy, dx); if (last && L < 0.5) want = d.h + K[0][2]; walk.h += clamp(wrap(want - walk.h), -9 * dt, 9 * dt);
      place(walk.at[0], walk.at[1], 0, aim); her.update(dt, { x: aim.x, y: aim.y, z: aim.z, h: walk.h, v: walk.v, act: 'carry', t: walk.t }); carry(0); if (L < 0.06 || L < g + 0.02) { path.shift(); if (!path.length) { path = null; clock = 0; } } if (walk.t > 6) { path = null; clock = 0; } }

    // ---------- two wheels: on from the left, the board across her back, and she is part of what leans ----------
    const qL = new T.Quaternion(), slung = () => across(TW.KINDS[car.kind]);
    function sling(k) { const b = slung(), body = model.userData.body; her.tuck(aim, qA); if (k > 0) { model.updateMatrixWorld(true); body.localToWorld(tmp.set(b.x, 0, b.z)); body.getWorldQuaternion(qB).multiply(qL.setFromEuler(e1.set(0, b.turn, 0, 'XYZ'))); aim.lerp(tmp, k); qA.slerp(qB, k); } board.position.copy(aim); board.quaternion.copy(qA); }
    function seat() { const b = slung(), body = model.userData.body; body.add(her.root); body.add(board); board.position.set(b.x, 0, b.z); board.rotation.set(0, b.turn, 0); astride(0); }
    function unseat() { if (her.root.parent !== scene) { scene.add(her.root); scene.add(board); } }
    function astride(dt) { const R = TW.riding(car.kind, model.userData.round ? model.userData.round() : 0), rel = p => [p[0] - R.at[0], p[1], p[2]]; her.update(dt, { x: R.at[0], y: 0, z: 0, h: 0, v: 0, act: 'posed', t: 1, pose: { hip: rel(R.hip), neck: rel(R.neck), hL: rel(R.hL), hR: rel(R.hR), fL: rel(R.fL), fR: rel(R.fR), tL: 0, tR: 0 }, nod: 0, deck: 0 }); }
    function getOn(dt) { clock = Math.min(K.end, clock + dt); const q = momentAt(K, clock), b = ease(clamp((clock - 0.05) / 0.3, 0, 1)); pose(q, dt, { deck: 1 - b }); sling(b); if (said < 1 && clock > 0.3) { said = 1; X.buzz(8); }
      if (clock >= K.end) { phase = 'drive'; seat(); cam.h = d.h; cam.hv = 0; if (S()) { S().drive(d.spec.sound); if (d.spec.sound) S().hit('starter'); } hushed = false; X.buzz([12, 60, 20]); if (X.first) X.first(d.spec); } }
    function getOff(dt) { clock += dt * 1.15; const t = Math.max(0, K.end - clock), q = momentAt(K, t), b = ease(clamp((t - 0.05) / 0.3, 0, 1)); pose(q, dt, { deck: 1 - b }); sling(b); if (t <= 0) { place(q.at[0], q.at[1], 0, aim); done({ x: aim.x, y: aim.y, side: 1 }); } }
    // a knock too hard to stay on: it goes down where it is, and she is off it and on her feet
    function spill() { spilt = false; if (phase !== 'drive' || !two) return; const at = D.stepOut(d) || { x: d.x, y: d.y, side: 0 }; model.userData.down = (Math.random() < 0.5 ? -1 : 1) * 1.32; d.vx = d.vy = d.w = 0; d.v = 0; stand(); if (S()) S().drive(null); X.shout('Off!', 'hot', 'That was a hard knock'); X.buzz([40, 30, 60]); done(at); }

    function getIn(dt) {
      if (path) return approach(dt); if (two) return getOn(dt); clock = Math.min(IN, clock + dt); const q = momentAt(K, clock), k = doorAt(clock); if (clock > 0.3 && clock < 0.52 || clock > SHUT) handle(q, k); door.set(k, mirror()); const b = ease(clamp((clock - 0.98) / 0.42, 0, 1)); pose(q, dt, { nod: clock > 1.1 && clock < 1.7 ? 0.3 : 0, deck: 1 - clamp(b * 3, 0, 1) }); carry(b);
      if (said < 1 && clock > 0.28) { said = 1; if (S()) S().hit('latch'); X.buzz(8); } if (said < 2 && clock > HEARD) { said = 2; if (S()) S().hit('door'); X.buzz(18); }
      if (clock >= IN) { phase = 'drive'; door.keep = false; door.set(0, mirror()); her.root.visible = false; board.visible = false; cam.h = d.h; cam.hv = 0; if (S()) { S().drive(d.spec.shape); S().hit('starter'); } hushed = false; X.buzz([12, 60, 20]); if (X.first) X.first(d.spec); if (view === 'seat') sitting(); }
    }
    const mirror = () => { const l = model.userData.loose || {}; return l.mirrorL && l.mirrorL.parent !== scene ? l.mirrorL : null; };
    // her hand stays on the handle while the door is moving
    function handle(q, k) { const a = -k * 1.13, hx = clock > SHUT ? C.d0 - 0.50 : C.d1 + 0.17, hy = clock > SHUT ? C.W - 0.10 : C.W + 0.04, u = hx - door.hinge.x, v = hy - door.hinge.y; q.hL = [door.hinge.x + u * Math.cos(a) - v * Math.sin(a), door.hinge.y + u * Math.sin(a) + v * Math.cos(a), C.belt - 0.09]; }

    // ---------- out again ----------
    // Asked for on the move, it is braked to a stop first; the gas thinks better of it
    let leaving = false; const can = () => phase === 'drive' && !d.air && d.v < 9;
    function out() { if (!can()) return false; if (d.v > 0.5) { leaving = true; return true; } leaving = false; const spot = D.stepOut(d); if (!spot) { X.tip('There is no room to get out here.'); return false; } outAt = spot; phase = 'out'; clock = 0; said = 0; if (cabin && cabin.on) showSeat(false); d.vx = d.vy = d.w = 0; if (two) unseat(); her.root.visible = board.visible = spot.side > 0; if (door) door.keep = spot.side > 0; if (S()) { S().drive(null); if (spot.side > 0 && !two) S().hit('latch'); } return true; }
    // backwards through the same moments, a little quicker; the door is opened first, and pushed to behind her
    function getOut(dt) {
      if (outAt.side <= 0) return done(outAt); if (two) return getOff(dt); clock += dt * 1.18; const open = ease(clamp(clock / 0.40, 0, 1)), shut = Math.pow(clamp((clock - 1.52) / 0.30, 0, 1), 1.5), t = lerp(1.98, 0.62, ease(clamp((clock - 0.28) / 1.22, 0, 1))), q = momentAt(K, t); door.set(Math.max(0.0011, open * (1 - shut)), mirror()); if (clock > 1.48) q.hL = [C.d1 + 0.10, C.W + 0.40 - shut * 0.32, C.belt + 0.02];
      const b = ease(clamp((clock - 0.72) / 0.45, 0, 1)); pose(q, dt, { nod: t > 1.1 && t < 1.7 ? 0.25 : 0, deck: clamp(b * 3 - 2, 0, 1) }); carry(1 - b); if (said < 1 && clock > 1.80) { said = 1; if (S()) S().hit('door'); X.buzz(16); }
      if (clock > 1.98) { place(q.at[0], q.at[1], 0, aim); done({ x: aim.x, y: aim.y, side: 1 }); } }
    function done(at) {
      if (door) { door.keep = false; door.set(0, mirror()); } if (two) unseat(); two = false; D.leave(d); standing = { car, model, cabin }; her.root.visible = board.visible = false; X.skater.root.visible = true; phase = ''; const q = W.near ? W.near(at.x, at.y) : null, way = q && Math.cos(d.h) * q.tx + Math.sin(d.h) * q.ty < 0 ? -1 : 1; Object.assign(me, { x: at.x, y: at.y, mode: 'ride', v: 1.6, z: 0, vz: 0, spin: 0, slip: 0, slipV: 0, lean: 0, leanV: 0, dir: q ? Math.atan2(q.ty * way, q.tx * way) : d.h, charge: 0, flip: null, grab: null, grind: null, man: null, wall: null, air: null, fall: null, stuck: 0 }); me.floor = me.z = M.floorAt(W, me.x, me.y, 0.4); me.safe = [me.x, me.y, me.dir]; if (S()) S().hit('land'); X.buzz(12); if (X.back) X.back(d.h); model = door = cabin = null; }

    // ---------- driving ----------
    function step(dt, inp) {
      if (phase !== 'drive') { run.clock += dt * 1000; return; } if (slowed > 0) { slowed -= dt; dt *= 0.30 + 0.70 * clamp(1 - slowed / 0.2, 0, 1); }
      run.clock += dt * 1000; if (leaving) { if (inp.g > 0.3 || (inp.hand && d.v > 2)) leaving = false; else if (d.v <= 0.5) { out(); return; } else inp = { x: inp.x, g: d.u < -0.5 ? 1 : 0, b: d.u > 0.5 ? 1 : 0, hand: false }; } D.step(d, dt, inp); for (const c of fleet.move(dt)) showAt(c, true, c.x, c.y, c.a); me.x = d.x; me.y = d.y; me.dir = d.v > 2 && d.u > 0 ? Math.atan2(d.vy, d.vx) : d.h; me.v = d.v; me.z = 0; me.gone += d.v * dt; if (W.along) W.along(me); for (const e of d.events.splice(0)) told(e); people(dt); if (spilt) spill(); if (!phase) return;
    }
    // nobody is run over: they jump clear, and whoever is slow about it is shouldered aside, and has something to say
    function people(dt) { if (!W.folk) return; const c = Math.cos(d.h), s = Math.sin(d.h), f = d.spec.L / 2 + 0.30, q = d.spec.W / 2 + 0.30; me.wide = d.spec.W / 2; for (const p of W.folk) { const dx = p.x - d.x, dy = p.y - d.y; if (dx > 4 || dx < -4 || dy > 4 || dy < -4) continue; const a = dx * c + dy * s, b = -dx * s + dy * c; if (Math.abs(a) > f || Math.abs(b) > q) continue; const sd = Math.sign(b) || 1, g = Math.min(q - Math.abs(b) + 0.02, Math.max(2.5, d.v * 0.9) * dt), nx = -s * sd, ny = c * sd; if (!M.solid(W, p.x + nx * g, p.y + ny * g, 0.1, 0.1)) { p.x += nx * g; p.y += ny * g; } if (d.v > 1.5) { d.vx *= 1 - Math.min(0.5, dt * 5); d.vy *= 1 - Math.min(0.5, dt * 5); if (!(p.met > run.clock)) { p.met = run.clock + 2600; X.events.push({ kind: 'person', who: p, hard: clamp(d.v * 0.4, 1, 4.6), nx, ny }); } } } }
    const PUSH = { front: [-1, 0, 0], rear: [1, 0, 0], left: [0, -1, 0], right: [0, 1, 0] };
    function told(e) {
      const c = Math.cos(d.h), s = Math.sin(d.h), at = e.at || [d.spec.L / 2, 0], x = d.x + c * at[0] - s * at[1], y = d.y + s * at[0] + c * at[1], side = clamp(-(at[1] || 0) / 0.9, -1, 1), snd = S(); if (e.dv != null) X.events.push({ kind: 'bump', dv: e.dv, what: e.kind, other: e.other || null }); // for a mission that minds (missions.js)
      if (e.kind === 'spill') { spilt = true; return; }
      if (e.kind === 'scrape') { rough = Math.max(rough, 0.7); if (snd) snd.rub(e.dv / 5, side); look.fx.sparks(x, y, -c, -s, 3); return; }
      if (e.kind === 'jump') { X.leapt = [d.x, d.y]; return; }
      if (e.kind === 'land') { const hard = clamp(e.hard / 10, 0, 1); jolt = Math.max(jolt, hard * 0.6); X.feel().hit(hard * 0.7); if (snd && e.hard > 2) snd.crash(hard * 0.25, 0); for (const u of [-0.7, 0.7]) look.fx.smoke(d.x - c * 1.2 - s * u, d.y - s * 1.2 + c * u); if (e.hard > 6) X.events.push({ kind: 'bump', dv: e.hard - 5, what: 'land' }); if (e.secs > 0.45) { const m = X.leapt ? hyp(d.x - X.leapt[0], d.y - X.leapt[1]) : 0; X.events.push({ kind: 'flight', m }); X.shout(e.secs > 0.9 ? 'Huge air' : 'Air', 'hot', `${Math.round(m)} m`); run.score += Math.round(m * 40); } return; }
      if (e.kind === 'freed') { look.cut && look.cut(); cam.set = false; return; } if (e.kind === 'edge') { X.tip('The city ends here for now. Turn back.'); return; }
      if (e.kind === 'knocked') { throwIt(e); jolt = Math.max(jolt, 0.15); X.feel().hit(0.25); if (snd) { snd.crash(e.what === 'cones' ? 0.06 : 0.22, side); if (e.what === 'hydrant') snd.hit('splash'); } return; }
      const hard = clamp(e.dv / 20, 0, 1); X.feel().hit(hard); if (snd) snd.crash(hard, side); look.fx.sparks(x, y, -c, -s, Math.round(4 + hard * 12)); jolt = Math.max(jolt, hard); joltTo = -Math.sign(at[1] || 1);
      if (X.damage !== 'off' && e.dv > 2.4 && model.userData.hit) { const f = clamp(0.06 + (e.dv - 2.4) / 32, 0, 0.8), way = [...PUSH[e.part]]; if (e.part === 'front' || e.part === 'rear') way[1] = -at[1] * 0.35; else way[0] = -0.25; const got = model.userData.hit([at[0], at[1], 0.55], way, f); bits ||= window.FBCrash.debris(T, scene, ground ? ground.at : null); for (const p of got.fell) bits.toss(p, d.vx, d.vy); if (e.dv > 4.5) bits.burst(x, y, d.z + 0.55, d.vx, d.vy, Math.round(3 + hard * 20), car.coat); if (cabin && e.part === 'front' && e.dv > 9) cabin.shatter(hard, side); }
      if (e.kind === 'car' && e.other && !e.other.rang && !e.other.flow && e.dv > 2) { e.other.rang = true; if (snd) snd.hit('alarm'); } if (!X.gentle && e.dv > 11) slowed = 0.5;
    }
    function throwIt(e) { const h = baseAt(e.x, e.y), L = e.along ? e.along[2] : 0, ax = e.along ? e.x + e.along[0] * L / 2 : e.x, ay = e.along ? e.y + e.along[1] * L / 2 : e.y, r = { crate: 0.85, cones: 1.7, bench: 1.25, hydrant: 0.42, table: 0.95 }[e.what] || 0.8, in2 = e.along ? (x, y, z) => { const dx = x - e.x, dy = y - e.y, t = dx * e.along[0] + dy * e.along[1]; return t > -0.35 && t < L + 0.35 && Math.abs(-dx * e.along[1] + dy * e.along[0]) < 0.35 && z - h < 1.6 && z - h > -2.6; } : (x, y, z) => hyp(x - e.x, y - e.y) < r && z - h < 1.9 && z - h > -0.4;
      const p = pry(T, X.loose(), in2, [ax, ay, h + 0.35]); if (e.what === 'hydrant') spouts.push({ x: e.x, y: e.y, z: h, left: 14 }); if (!p) return; const q = () => Math.random() - 0.5, k = e.along ? 0.45 : 1; flying.push({ p, pos: V(ax, ay, h + 0.35), q: new T.Quaternion(), v: V(e.vx * (0.75 + Math.random() * 0.3) + q() * 2, e.vy * (0.75 + Math.random() * 0.3) + q() * 2, (2 + Math.random() * 2.4 + hyp(e.vx, e.vy) * 0.07) * (e.along ? 0.6 : 1)), w: V(q() * 7 * k, q() * 7 * k, q() * 9 * k), t: 0 }); }
    function loosened(dt) { for (let i = flying.length; i--;) { const o = flying[i]; o.t += dt; o.v.z -= 11 * dt; o.pos.addScaledVector(o.v, dt); const low = baseAt(o.pos.x, o.pos.y) + 0.24; if (o.pos.z < low) { o.pos.z = low; if (o.v.z < -1.4) { o.v.z *= -0.32; o.v.x *= 0.7; o.v.y *= 0.7; o.w.multiplyScalar(0.6); if (S() && o.t < 3) S().hit('thud'); } else { o.v.z = 0; const k = Math.exp(-3.4 * dt); o.v.x *= k; o.v.y *= k; o.w.multiplyScalar(Math.exp(-6 * dt)); } } if (M.solid(W, o.pos.x, o.pos.y, 0.1, 0.1)) { o.pos.x -= o.v.x * dt; o.pos.y -= o.v.y * dt; o.v.x *= -0.3; o.v.y *= -0.3; } const L = o.w.length(); if (L > 1e-3) o.q.premultiply(spin.setFromAxisAngle(tmp.copy(o.w).multiplyScalar(1 / L), L * dt)); o.p.set(o.pos, o.q); if (o.t > 9 || (o.t > 1 && o.v.length() < 0.05 && L < 0.05)) flying.splice(i, 1); }
      for (let i = spouts.length; i--;) { const o = spouts[i]; o.left -= dt; if (hyp(o.x - me.x, o.y - me.y) < 90) for (let k = 0; k < 2; k++) look.fx.spout(o.x, o.y, clamp(o.left / 3, 0, 1)); if (o.left <= 0) spouts.splice(i, 1); } }

    // ---------- the driver's seat (cabin.js) ----------
    let asked = null; const clockNow = () => { const t = new Date(); return `${t.getHours() % 12 || 12}:${String(t.getMinutes()).padStart(2, '0')}`; };
    function sitting() { if (cabin || asked || !window.FBCabin) return; const mine = car; asked = (window.FBHands ? Promise.race([window.FBHands.load(T, X.assets), new Promise(r => setTimeout(r, 3000))]) : Promise.resolve()).catch(() => {}).then(() => { asked = null; if (phase !== 'drive' || car !== mine || cabin) return; try { cabin = window.FBCabin.build(T, { shape: d.spec.shape, color: car.coat, street: true }, { model, night: X.night, level: look.level }); if (X.mirrored) X.mirrored(); } catch { cabin = null; if (view === 'seat') view = 'chase'; } }); }
    const showSeat = on => { if (!cabin || cabin.on === on) return; cabin.show(on); X.inside(on); look.cut && look.cut(); };
    const next = () => { view = VIEWS[(VIEWS.indexOf(view) + 1) % VIEWS.length]; if (view === 'seat' && two) view = 'far'; /* there is no inside to a bicycle */ if (view === 'seat') sitting(); X.keep(view); cam.set = view === 'seat' ? cam.set : false; };

    // ---------- each frame ----------
    function frame(dt, now, camera, tall) {
      loosened(dt); if (bits) bits.update(dt); if (twos) twos.tick(me.x, me.y); if (standing && hyp(standing.car.x - me.x, standing.car.y - me.y) > 70) settle(); if (!phase) return;
      if (phase === 'in') getIn(dt); else if (phase === 'out') getOut(dt); if (!phase) return;
      stand(); if (phase === 'drive') { const m = model.userData, thr = d.thr; m.update(dt, { v: d.u, steer: clamp(-d.wheel - d.slip * 1.2, -1, 1), braking: d.brk > 0.08 || (d.back && d.u < -0.2), load: d.load, lat: clamp(d.lat / d.spec.grip, -1, 1), pedal: thr > 0.05 && !d.back ? 3.5 + d.v * 0.55 : 0 }); if (two) astride(dt);
        const hot = d.dmg ? d.dmg.front : 0; if (hot > 0.4 && Math.random() < dt * (5 + hot * 22)) { const c = Math.cos(d.h), s = Math.sin(d.h); look.fx.steam(d.x + c * d.spec.L * 0.36, d.y + s * d.spec.L * 0.36, 0.85, hot); }
        const slide = d.air ? 0 : Math.max(Math.abs(d.slip) - 0.16, d.brk > 0.75 && d.v > 9 ? 0.16 : 0, thr > 0.92 && !d.back && d.v > 0.8 && d.v < 4 ? 0.08 : 0); if (slide > 0.06 && Math.random() < (slide > 0.09 ? 0.5 : 0.1)) { const c = Math.cos(d.h), s = Math.sin(d.h), u = Math.random() < 0.5 ? 0.75 : -0.75; look.fx.smoke(d.x - c * 1.25 - s * u, d.y - s * 1.25 + c * u); }
        rough = Math.max(0, rough - dt * 5); X.feel().rough(dt, Math.max(rough, slide * 1.4, Math.abs(me.off || 0) > 8.4 && d.v > 6 ? 0.12 : 0)); if (d.gr !== lastGear) { if (lastGear) X.feel().tick(); lastGear = d.gr; }
        const snd = S(); if (snd) { snd.engine({ rev: d.back ? 0.25 + 0.5 * d.rev : 0.16 + 0.80 * d.rev * clamp(d.v / 3, thr > 0.1 ? 0.35 : 0, 1), throttle: thr, gr: d.gr, v: d.v, run: !run.held && !run.over }); snd.weather(0, clamp(d.v / 60, 0, 1), slide * 3.4); } hushed = false; }
      else model.userData.update(dt, { v: 0, steer: 0, braking: false, load: 0, lat: 0 });
      jolt *= Math.exp(-5.5 * dt); shots(dt, now, camera, tall);
    }
    // the camera: out to one side while she gets in and out, then down behind the car on an arm with some give in it, or in the driver's seat
    function shots(dt, now, camera, tall) {
      const shake = (X.gentle ? 0.10 : 0.42) * jolt, jx = (Math.random() - 0.5) * shake, jz = (Math.random() - 0.5) * shake, c = Math.cos(d.h), s = Math.sin(d.h);
      if (phase === 'drive' && view === 'seat' && cabin && !two) { showSeat(true); const b = model.userData.body.rotation, e = cabin.eyeAt(tmp), dn = cabin.view.down + (tall ? cabin.view.low : 0), yaw = d.h - clamp(d.lat / d.spec.grip, -1, 1) * 0.06, up = d.pitch; camera.near = cabin.view.near; camera.position.set(e.x + jx * 0.25, e.y, e.z + jz * 0.25); camera.lookAt(e.x + Math.cos(yaw) * 10, e.y + Math.sin(yaw) * 10, e.z - 10 * dn + 10 * Math.tan(up)); camera.rotateX(-b.y * 0.6); camera.rotateZ(-b.x * 0.7 - d.roll + jolt * joltTo * 0.05); camera.fov = (tall ? cabin.view.tall : cabin.view.fov) + d.v * 0.08; camera.updateProjectionMatrix(); const dm = d.dmg || { front: 0, rear: 0, left: 0, right: 0 };
        cabin.update(dt, { v: d.v * 3.6, mph: d.v * 2.237, rev: d.back ? 0.3 : 0.16 + 0.8 * d.rev, gear: d.back ? 'R' : 'D', time: run.clock, now: clockNow(), pos: 1, lap: 1, laps: 1, wheel: d.wheel * lerp(0.42, 1, clamp(d.v / 14, 0, 1)), thr: d.thr, brk: d.brk, hot: clamp(0.25 + dm.front * 0.7, 0, 1), used: 0.3, slide: clamp(Math.abs(d.slip) * 2, 0, 1), lean: b.x, dmg: dm, gap: null, street: run.street, map: (g, x, y, w, h) => { if (X.map) X.map(g, x, y, w, h, d); } }); if (cabin.mirror) cabin.mirror(look.renderer, scene); cam.set = false; return; }
      if (cabin && cabin.on) showSeat(false); camera.near = 0.3; let k = 1;
      if (phase === 'drive') { const far = view === 'far', close = two ? 0.74 : 1, back = ((far ? 8.6 : tall ? 6.9 : 6.1) + d.v * 0.035 - d.load * 0.5) * close, high = ((far ? 3.7 : tall ? 2.65 : 2.15) + d.v * 0.006) * (two ? 0.9 : 1), want = d.back && d.u < -0.6 ? d.h : d.v > 3 && d.u > 0 ? Math.atan2(d.vy * 0.55 + s * d.v * 0.45, d.vx * 0.55 + c * d.v * 0.45) : d.h, dh = wrap(want - cam.h); cam.hv += (dh * 26 - cam.hv * 9.6) * Math.min(dt, 0.03); cam.h = wrap(cam.h + cam.hv * Math.min(dt, 0.05)); const fx = Math.cos(cam.h), fy = Math.sin(cam.h); aim.set(d.x - fx * back, d.y - fy * back, 0); const free = Math.max(0.35, M.clear(W, d.x, d.y, aim.x, aim.y)); cam.zoom = free < cam.zoom ? free : lerp(cam.zoom, free, Math.min(1, dt * 2.5)); aim.x = d.x + (aim.x - d.x) * cam.zoom; aim.y = d.y + (aim.y - d.y) * cam.zoom; const g = baseAt(aim.x, aim.y), slope = Math.max(0, d.z - g) * 0.35; cam.z = cam.z == null ? g : lerp(cam.z, Math.max(g, d.z - 3), soft(9, dt)); const roof = window.FBFlow ? window.FBFlow.roof(W, aim.x, aim.y, 1.4) : 0; cam.over = cam.set ? lerp(cam.over || 0, roof ? Math.max(0, roof + 2.1 - high) : 0, soft(roof ? 8 : 2.6, dt)) : roof ? Math.max(0, roof + 2.1 - high) : 0; /* over the roof of whatever stands behind, never in it */ aim.z = Math.max(cam.z, g - 0.2) + high + slope * 0.5 + cam.over; const ahead = tall ? 4.5 : 6; tmp.set(d.x + fx * ahead, d.y + fy * ahead, lerp(d.z, baseAt(d.x + fx * ahead, d.y + fy * ahead), 0.8) + (tall ? 0.55 : 0.75)); k = cam.set && clock >= 0 && cam.from ? (cam.from = Math.max(0, cam.from - dt), soft(lerp(16, 4, cam.from / 0.9), dt)) : cam.set ? 1 : 1; cam.wide = (tall ? 70 : 56) + d.v * 0.22; }
      else { // over her shoulder as she goes, then from behind the door
        const u = path ? -2.6 : phase === 'out' ? -2.7 : lerp(-2.7, -2.1, clamp(clock / 2, 0, 1)), v = C.W + (tall ? 3.3 : 2.7), z = 1.62; place(u, v, z, aim); place(0, 0, 1, tmp); let far = M.clear(W, d.x, d.y, aim.x, aim.y); far = clamp(far, 0.45, 1); aim.x = d.x + (aim.x - d.x) * far; aim.y = d.y + (aim.y - d.y) * far; aim.z = Math.max(aim.z, baseAt(aim.x, aim.y) + 1.1); place(lerp(C.d1, C.sx, 0.5) + 0.12, path ? C.W * 0.8 : C.W * 0.62, path ? 0.95 : 0.86, tmp); k = cam.set ? soft(3.6, dt) : 1; cam.wide = tall ? 56 : 44; cam.from = 0.9; if (!cam.set) { cam.p.copy(camera.position); cam.to.copy(camera.position).add(camera.getWorldDirection(spinV).multiplyScalar(4)); cam.fov = camera.fov; cam.set = true; k = soft(3.6, dt); } }
      if (!cam.set) { cam.p.copy(aim); cam.to.copy(tmp); cam.fov = cam.wide; cam.set = true; cam.from = 0; } else { cam.p.lerp(aim, k); cam.to.lerp(tmp, k); cam.fov = lerp(cam.fov, cam.wide, soft(5, dt)); }
      camera.position.set(cam.p.x + jx, cam.p.y, cam.p.z + jz); camera.lookAt(cam.to); if (phase === 'drive') camera.rotateZ(-clamp(d.lat / d.spec.grip, -1, 1) * 0.022 + (X.gentle ? 0 : jolt * joltTo * 0.06)); camera.fov = cam.fov; camera.updateProjectionMatrix();
    }
    const spinV = V(0, 0, 0);
    return { get on() { return Boolean(phase); }, get phase() { return phase; }, get driving() { return phase === 'drive'; }, get can() { return can() && !leaving; }, get car() { return d; }, get view() { return view; }, get model() { return model; }, fleet, near, enter, out, step, frame, next, called: c => D.called(c), whole, bin, get standing() { return standing; }, stop() { if (S()) S().drive(null); if (cabin) cabin.dispose(); if (standing && standing.cabin) standing.cabin.dispose(); } };
  }

  window.FBRide = { create, moments, momentAt, under, across, doorAt, wayRound, IN, VIEWS };
})();
