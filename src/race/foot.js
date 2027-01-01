/* City Circuit: on foot in the city (docs/race.md, "On foot").
 *
 * In a free skate she can step off the board anywhere, pick it up, and walk or run with it under her arm: up kerbs and steps, round walls,
 * posts, cars and people, onto a bench with a hop. The stick says which way, as the camera sees it, and how fast: a little is a walk, all
 * the way is a jog, and Run held down is a sprint. The rules are the first half of this file, with no browser in them, so the tests can
 * walk the city too; they use the same walls, boxes and heights the board does (roam.js). The second half is how it is seen: her own
 * figure (player.js) with the board in her hand, and a camera over her shoulder that comes round behind her as she goes.
 *
 *   FBFoot.start(W, { x, y, z, h, v }) → w        FBFoot.step(w, dt, { x, y, run, jump }, cam)       cam: the way the camera looks, in radians
 *   FBFoot.create({ T, scene, look, run, world, ground, cast(), skater, sound(), buzz, tip, back(h) }) →
 *     { on, can, at, start(h), back(quiet), end(), step(dt, input), frame(dt, now, camera, tall) }
 *   on: she is on foot. can: she can get back on the board just now (not in the air). end(): off her feet without the board (into a car)
 */
(function () {
  'use strict';
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), lerp = (a, b, t) => a + (b - a) * t, hyp = Math.hypot, soft = (k, dt) => 1 - Math.exp(-k * dt), wrap = a => { a = (a + Math.PI) % (Math.PI * 2); return (a < 0 ? a + Math.PI * 2 : a) - Math.PI; };
  // metres a second at a walk, a jog and a sprint; the highest step taken in her stride; half her width; gravity (the board's own); how hard a hop
  // leaves the ground (0.8 m at its top); how far down is a drop and not a step; how close she comes to somebody
  const WALK = 1.7, JOG = 3.9, RUN = 6.3, STEP = 0.46, WIDE = 0.26, G = 15, HOP = 4.9, DROP = 0.5, ROOM = 0.55, SIDLE = 1.3; // (the last: how fast she edges along what she is pushed against)

  // ---------- the rules ----------
  function start(W, at = {}) { const w = { W, x: at.x || 0, y: at.y || 0, z: 0, h: at.h || 0, v: clamp(at.v || 0, 0, JOG), vz: 0, air: false, t: 0, gone: 0, held: false, told: 0, events: [] }; w.z = window.FBRoam.floorAt(W, w.x, w.y, (at.z || 0) + STEP); return w; }
  // how fast she means to go: the stick a little over is a stroll, further a walk, all the way a jog; Run is a sprint however far it is pushed
  const pace = (m, run) => (m < 0.12 ? 0 : run ? RUN * clamp(0.55 + m * 0.5, 0.6, 1) : m < 0.62 ? lerp(0.8, WALK, (m - 0.12) / 0.5) : lerp(WALK, JOG, (m - 0.62) / 0.38));
  // the way she means to go: the stick up is the way the camera looks, and to the right is to its right
  const way = (x, y, cam) => cam + Math.atan2(-x, y);

  function step(w, dt, inp = {}, cam = w.h) {
    const M = window.FBRoam, W = w.W, ix = inp.x || 0, iy = inp.y || 0, m = Math.min(1, hyp(ix, iy)); w.t += dt; let want = 0;
    if (m >= 0.12) { const turn = wrap(way(ix, iy, cam) - w.h), rate = lerp(12, 6.5, clamp(w.v / RUN, 0, 1)); w.h = wrap(w.h + clamp(turn, -rate * dt, rate * dt)); want = pace(m, inp.run) * (Math.abs(turn) > 1.7 ? 0.3 : 1); } // turning right round, she slows to do it
    w.v += clamp(want - w.v, -(w.air ? 2 : 16) * dt, (w.air ? 6 : 11) * dt); if (w.v < 0.02 && !want) w.v = 0;
    if (inp.jump && !w.held && !w.air) { w.vz = HOP; w.air = true; w.events.push({ kind: 'hop' }); } w.held = Boolean(inp.jump);
    // a step at a time. What is in the way at the height she can step over is gone round: the same stride a little to one side, then further
    const go = w.v * dt; if (go > 1e-6) { const high = w.air ? w.z + 0.05 : w.z + STEP; let moved = false; for (const o of [0, 0.5, -0.5, 1.0, -1.0, 1.4, -1.4, 1.571, -1.571]) { const a = w.h + o, g = go * Math.max(0.5, Math.cos(o)), nx = w.x + Math.cos(a) * g, ny = w.y + Math.sin(a) * g; if (M.solid(W, nx, ny, high, WIDE)) continue; w.x = nx; w.y = ny; w.gone += g; if (o && w.v > SIDLE) w.v = Math.max(SIDLE, w.v - Math.abs(o) * 9 * dt); moved = true; break; } if (!moved && !w.air) { if (w.v > 3.4) w.events.push({ kind: 'bump', v: w.v }); w.v = 0; } } // in the air she keeps her go: over the top of it once she is high enough
    // people are not walked through: she is eased round whoever is in her way (they look after themselves: folk.js)
    if (W.folk) for (const p of W.folk) { const dx = w.x - p.x, dy = w.y - p.y; if (dx > 1 || dx < -1 || dy > 1 || dy < -1) continue; const d = hyp(dx, dy); if (d >= ROOM || d < 1e-4) continue; const g = Math.min(ROOM - d, 3 * dt + 0.01), nx = w.x + dx / d * g, ny = w.y + dy / d * g; if (!M.solid(W, nx, ny, w.z + STEP, WIDE)) { w.x = nx; w.y = ny; } if (w.v > 4.4) { w.v *= 1 - Math.min(0.5, dt * 6); if (!(p.brushed > w.t)) { p.brushed = w.t + 2.5; w.events.push({ kind: 'person', who: p, hard: clamp(w.v * 0.3, 1, 2.2), nx: -dx / d, ny: -dy / d }); } } }
    // where the city that is built stops, so does she
    if (W.near && W.reach) { const q = W.near(w.x, w.y), lim = W.reach - 2; if (q && q.d > lim) { w.x += (q.x - w.x) / q.d * (q.d - lim); w.y += (q.y - w.y) / q.d * (q.d - lim); if (!(w.told > w.t)) { w.told = w.t + 6; w.events.push({ kind: 'edge' }); } } }
    // up a kerb or a step in her stride, down one the same way; off anything higher she drops
    const floor = M.floorAt(W, w.x, w.y, w.z + (w.air ? 0.05 : STEP));
    if (w.air) { w.vz -= G * dt; w.z += w.vz * dt; if (w.z <= floor && w.vz <= 0) { w.events.push({ kind: 'land', hard: -w.vz }); w.z = floor; w.vz = 0; w.air = false; } }
    else if (floor < w.z - DROP) { w.air = true; w.vz = 0; } else w.z = floor;
    return w;
  }

  // ---------- as it is seen ----------
  function create(X) {
    const { T, scene, look, run, world: W, ground } = X, M = window.FBRoam, me = run.me, V = (x, y, z) => new T.Vector3(x, y, z), baseAt = (x, y) => (ground ? ground.at(x, y) : 0), S = () => X.sound();
    const cam = { h: 0, p: V(0, 0, 0), to: V(0, 0, 0), set: false, zoom: 1 }, aim = V(0, 0, 0), tmp = V(0, 0, 0), dir = V(0, 0, 0), qA = new T.Quaternion(); let w = null, her = null, board = null, zs = 0, trod = 0;
    const bank = () => { if (run.combo) { run.score += run.combo.pts * Math.max(1, run.combo.mult); Object.assign(run.combo, { pts: 0, mult: 0, t: 0, list: [] }); } };

    // off the board, with it in her hand. h: the way the camera is looking (it carries on from there)
    function start(h) {
      const cast = X.cast(); if (w || !cast || run.over || !(me.mode === 'ride' || me.mode === 'manual') || me.v > 4.6) return false;
      if (!her) { her = window.FBPlayer.make(T, cast.SK, cast.gltf, {}, 1); scene.add(her.root); if (look.steady) look.steady(her.root); board = window.FBGear.board(T); board.userData.hill = 'own'; scene.add(board); }
      w = start0(W, { x: me.x, y: me.y, z: me.z, h: me.dir, v: Math.min(me.v, 2.4) }); zs = w.z; trod = 0; her.root.visible = board.visible = true; X.skater.root.visible = false; bank(); me.mode = 'drive'; cam.h = h == null ? me.dir : h; cam.set = false; cam.zoom = 1; if (S()) S().hit('pop'); X.buzz(12); return true;
    }
    // on the board again, where she stands. quiet: with no sound and standing still (something else is about to happen there)
    function back(quiet) {
      if (!w || w.air) return false; const at = w; w = null; her.root.visible = board.visible = false; X.skater.root.visible = true;
      Object.assign(me, { x: at.x, y: at.y, mode: 'ride', v: quiet ? 0 : clamp(at.v, 1.2, 3), z: 0, vz: 0, spin: 0, slip: 0, slipV: 0, lean: 0, leanV: 0, dir: at.h, charge: 0, flip: null, grab: null, grind: null, man: null, wall: null, air: null, fall: null, stuck: 0 }); me.floor = me.z = M.floorAt(W, me.x, me.y, at.z + 0.2); me.safe = [me.x, me.y, me.dir];
      if (!quiet) { if (S()) S().hit('land'); X.buzz(12); } if (X.back) X.back(at.h); return true;
    }
    // off her feet with no board under them: she is about to get into a car from where she stands (ride.js takes it from here)
    function end() { if (!w) return false; w = null; her.root.visible = board.visible = false; return true; }

    function step(dt, inp = {}) {
      if (!w) return; run.clock += dt * 1000; step0(w, dt, { x: inp.x, y: inp.y, run: inp.extra, jump: inp.jump }, cam.h);
      me.x = w.x; me.y = w.y; me.dir = w.h; me.v = w.v; me.z = w.z; me.gone = (me.gone || 0) + w.v * dt; if (W.along) W.along(me);
      for (const e of w.events.splice(0)) { const snd = S();
        if (e.kind === 'land') { if (snd) snd.hit(e.hard > 5 ? 'body' : 'tread'); X.buzz(e.hard > 5 ? 18 : 8); } else if (e.kind === 'hop') { if (snd) snd.hit('tread'); }
        else if (e.kind === 'edge') X.tip('The city ends here for now. Turn back.'); else if (e.kind === 'bump') { if (snd) snd.hit('body'); X.buzz(14); } else if (e.kind === 'person' && X.events) X.events.push(e); }
      // a footfall for each stride: shorter and softer at a walk
      if (!w.air && w.v > 0.5) { trod += w.v * dt; const stride = lerp(0.68, 1.12, clamp((w.v - WALK) / (RUN - WALK), 0, 1)); if (trod > stride) { trod -= stride; if (S()) S().hit(w.v > JOG + 0.4 ? 'tread' : 'step'); } }
    }

    function frame(dt, now, camera, tall) {
      if (!w) return; zs = w.air ? w.z : lerp(zs, w.z, soft(16, dt)); const gz = baseAt(w.x, w.y) + zs;
      her.update(dt, { x: w.x, y: w.y, z: gz, h: w.h, v: w.v, act: 'carry', t: w.t }); her.tuck(aim, qA); board.position.copy(aim); board.quaternion.copy(qA);
      // The camera comes round behind her as she goes, most quickly when she goes across it and not at all when she comes straight at it, so
      // she can be walked towards the camera. Standing, it stays where it is.
      const turn = wrap(w.h - cam.h); cam.h = wrap(cam.h + Math.sin(turn) * 1.5 * clamp(w.v / 2, 0, 1) * Math.min(dt, 0.05));
      const fx = Math.cos(cam.h), fy = Math.sin(cam.h), back = (tall ? 4.5 : 3.7) + w.v * 0.12, high = (tall ? 2.15 : 1.8) + w.v * 0.02; aim.set(w.x - fx * back, w.y - fy * back, 0);
      const free = Math.max(0.3, M.clear(W, w.x, w.y, aim.x, aim.y)); cam.zoom = free < cam.zoom ? free : lerp(cam.zoom, free, Math.min(1, dt * 2.5)); aim.x = w.x + (aim.x - w.x) * cam.zoom; aim.y = w.y + (aim.y - w.y) * cam.zoom; aim.z = Math.max(gz + high * lerp(0.7, 1, cam.zoom), baseAt(aim.x, aim.y) + 0.9);
      tmp.set(w.x + fx * 2.4, w.y + fy * 2.4, gz + 1.22);
      if (!cam.set) { cam.p.copy(camera.position); cam.to.copy(camera.position).add(camera.getWorldDirection(dir).multiplyScalar(4)); cam.set = true; }
      cam.p.lerp(aim, soft(6.5, dt)); cam.to.lerp(tmp, soft(8, dt)); camera.near = 0.3; camera.position.copy(cam.p); camera.lookAt(cam.to); camera.fov = lerp(camera.fov, tall ? 60 : 50, soft(5, dt)); camera.updateProjectionMatrix();
    }
    return { get on() { return Boolean(w); }, get can() { return Boolean(w) && !w.air; }, get at() { return w; }, get heading() { return cam.h; }, start, back, end, step, frame };
  }
  const start0 = start, step0 = step;

  window.FBFoot = { start, step, pace, way, create, WALK, JOG, RUN, STEP, HOP };
})();
