/* City Circuit: the people on the pavement of a skate run (docs/race.md, "The people on the street").
 *
 * They are going about their day: walking somewhere, waiting, on the phone, talking to each other. They see the skater coming and look; they step out
 * of the way of a board that is heading for them, and say so; they are not amused to be bumped into; they like a good trick, and ask after a bad fall.
 *
 * Two halves. `minds` is what they do: it has no browser in it, so the tests can live in the street too. `create` is how they look: ten people of
 * their own (real/walk-<who>.glb, made by scripts/race/skater/crowd.py), each drawn many times at once. How they move is worked out by the same code
 * that moves the players in the cage (player.js), kept once as a strip of poses, and played back by the graphics chip.
 *
 *   FBCrowd.minds(world, seeds, { max, seed }) → { live, tick(me, dt, events) → [{ p, kind }] }   seeds: [[x, y, z, facing], …], where the city stood somebody
 *   FBCrowd.create(T, scene, { assets, minds, ground, level, far }) → { tick(dt), head(p, out), ready }    far: city.js's own small figures, for further off
 */
(function () {
  'use strict';
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), hyp = Math.hypot, TAU = Math.PI * 2, wrap = a => { a = (a + Math.PI) % TAU; return (a < 0 ? a + TAU : a) - Math.PI; };
  // who there is, and how tall each is beside the skater
  const WHO = [['ada', 0.89], ['eli', 0.97], ['bea', 0.92], ['gus', 0.94], ['cleo', 0.89], ['finn', 1.0], ['dot', 0.90], ['ivan', 0.95], ['hal', 0.98], ['jo', 0.93]];
  const NEAR = 44, GONE = 54;

  function minds(W, seeds, o = {}) {
    let s0 = (o.seed || 7) * 48271 % 2147483647; const r = () => (s0 = (s0 * 16807) % 2147483647) / 2147483647, MAX = o.max || 34, all = seeds.map(([x, y, z, a], i) => ({ i, x, y, z: z || 0, a: a || 0, face: a || 0, who: (i * 7) % WHO.length, tint: (i * 13) % 11, home: [x, y, a || 0], live: false, act: 'stand', t: 0, v: 0, look: 0, mood: 0, off: null, dir: 1, held: 0, skip: 0 })); for (const [k, [x, y, z, a]] of (o.regulars || []).entries()) all.push({ i: 2e6 + k * 11, x, y, z, a, face: a, who: (k * 3 + 1) % WHO.length, tint: (k * 4 + 2) % 11, home: [x, y, a], live: false, act: 'stand', t: 0, v: 0, look: 0, off: 0, dir: 1, skip: 0, stays: true, guest: true }); // the ones who are always there: at the bar
    const live = []; let crowded = false, scan = 0, hush = 0, chat = 4; const say = [];
    const wake = p => { p.live = true; p.t = r() * 5; p.act = 'stand'; p.dodge = null; p.busy = 0; const q = W.near ? W.near(p.x, p.y) : null; p.off ??= q ? q.off : 0; const flat = p.z < 0.3; p.walks = !p.stays && flat && q && q.d < 26 && (p.i * 37) % 100 < 46; p.phone = p.stays ? false : !p.walks ? (p.i * 53) % 100 < 14 : (p.i * 29) % 100 < 18; p.dir = (p.i % 2) * 2 - 1; p.pace = 1.05 + ((p.i * 17) % 60) / 100; };
    // is there room for somebody here?
    const room = (x, y) => !window.FBRoam.solid(W, x, y, 0.1, 0.18);
    function walk(p, dt) {
      const q = W.near(p.x, p.y), nx = -q.ty, ny = q.tx; let dx = q.tx * p.dir + nx * clamp((p.off - q.off) * 0.5, -0.7, 0.7), dy = q.ty * p.dir + ny * clamp((p.off - q.off) * 0.5, -0.7, 0.7); const L = hyp(dx, dy) || 1; dx /= L; dy /= L; p.skip = Math.max(0, p.skip - dt);
      if (!room(p.x + dx * 0.9, p.y + dy * 0.9)) { if (p.skip <= 0) { p.skip = 0.5; const out = Math.sign(p.off) || 1; let ok = false; for (const k of [out * 0.9, -out * 0.9, out * 1.8, -out * 1.8]) if (Math.abs(p.off + k) > 9.4 && room(p.x + dx * 0.8 + nx * k, p.y + dy * 0.8 + ny * k) && room(p.x + nx * k * 0.6, p.y + ny * k * 0.6)) { p.off += k; ok = true; break; } if (!ok) { p.dir = -p.dir; p.off = q.off; } } p.v += (0.5 - p.v) * Math.min(1, dt * 6); } else p.v += (p.pace - p.v) * Math.min(1, dt * 3);
      for (const o of live) if (o !== p) { const ox = o.x - p.x, oy = o.y - p.y, f = ox * dx + oy * dy; if (f > 0 && f < 1.5 && Math.abs(ox * dy - oy * dx) < 0.55) { const k = (ox * nx + oy * ny) > 0 ? -1 : 1; if (Math.abs(p.off + k * 0.6) > 8.8 && room(p.x + nx * k * 0.6, p.y + ny * k * 0.6)) p.off += k * 1.6 * dt; else if (f < 0.8 && o.v <= p.v) p.v *= 1 - Math.min(1, dt * 6); break; } }
      const nX = p.x + dx * p.v * dt, nY = p.y + dy * p.v * dt; if (room(nX, nY)) { p.x = nX; p.y = nY; } else p.v = 0; p.face = Math.atan2(dy, dx);
    }
    return {
      live, all, NEAR, max: MAX,
      // people come over to watch a match: [[x, y, facing], …] beside the court. dismiss: it is over, and they are gone
      guests(list) { crowded = true; list.forEach(([x, y, a], k) => live.push({ i: 1e6 + k * 7, guest: true, x, y, z: 0, a, face: a, who: (k * 3) % WHO.length, tint: (k * 5) % 11, home: [x, y, a], live: true, act: 'stand', t: r() * 4, v: 0, look: 0, off: 0, dir: 1, skip: 0, phone: k % 6 === 4, walks: false, busy: 0, sore: 0 })); },
      dismiss() { crowded = false; for (let k = live.length; k--;) if (live[k].guest && !live[k].stays) { live[k].live = false; live.splice(k, 1); } },
      tick(me, dt, events = []) {
        say.length = 0; hush = Math.max(0, hush - dt); chat = Math.max(0, chat - dt); scan -= dt;
        if (scan <= 0 && !crowded) { scan = 0.35; for (let k = live.length; k--;) if (hyp(live[k].x - me.x, live[k].y - me.y) > GONE) { live[k].live = false; live.splice(k, 1); } { const near = []; for (const p of all) { if (p.live) continue; const d = (p.x - me.x) ** 2 + (p.y - me.y) ** 2; if (d < NEAR * NEAR) near.push([d, p]); } near.sort((a, b) => a[0] - b[0]); if (live.length >= MAX && near.length) live.sort((a, b) => (a.d || 0) - (b.d || 0)); for (const [dd, p] of near) { if (live.length >= MAX) { const out = live[live.length - 1], gap = (out.d || 0) - Math.sqrt(dd); if (gap < 6) break; out.live = false; live.pop(); } p.d = Math.sqrt(dd); wake(p); let k = live.length; while (k && live[k - 1].d > p.d) k--; live.splice(k, 0, p); } } }
        const vx = Math.cos(me.dir) * me.v, vy = Math.sin(me.dir) * me.v; let nice = 0, fell = false; for (const e of events) { if (e.kind === 'trick' && e.pts >= 450) nice = Math.max(nice, e.pts); else if (e.kind === 'banked' && e.total >= 1500) nice = Math.max(nice, 2000); else if (e.kind === 'bail') fell = true; else if (e.kind === 'person' && e.who && e.who.live && !(e.who.sore > 0)) { const p = e.who; p.sore = 4; p.busy = 2.2; p.act = 'back'; p.t = 0; p.then = 'talk'; if (hush <= 0.9) { hush = 2.4; say.push({ p, kind: 'bump' }); } } }
        // nobody stands in somebody else
        for (let i = 0; i < live.length; i++) for (let k = i + 1; k < live.length; k++) { const a = live[i], b = live[k], dx = b.x - a.x, dy = b.y - a.y; if (dx > 0.62 || dx < -0.62 || dy > 0.62 || dy < -0.62) continue; const d = hyp(dx, dy) || 0.01, g = Math.min((0.62 - d) / 2, dt * 1.2); if (g <= 0) continue; const ux = dx / d || 1, uy = dy / d; if (room(a.x - ux * g, a.y - uy * g)) { a.x -= ux * g; a.y -= uy * g; } if (room(b.x + ux * g, b.y + uy * g)) { b.x += ux * g; b.y += uy * g; } }
        for (const p of live) {
          const dx = me.x - p.x, dy = me.y - p.y, d = hyp(dx, dy) || 1e-3, to = Math.atan2(dy, dx); p.d = d; p.t += dt; p.sore = Math.max(0, (p.sore || 0) - dt);
          // is that board coming at me? how near will it pass, and how soon
          if (!p.dodge && me.v > 2.2 && d < 11 && me.mode !== 'bail' && p.z < 0.5) { const soon = (-dx * vx - dy * vy) / (me.v * me.v), mx = -dx - vx * soon, my = -dy - vy * soon, miss = hyp(mx, my); if (soon > 0.05 && soon < 0.95 && miss < 0.85) { let sx = miss > 0.12 ? mx / miss : -vy / me.v, sy = miss > 0.12 ? my / miss : vx / me.v; if (!room(p.x + sx * 1.1, p.y + sy * 1.1)) { sx = -sx; sy = -sy; } if (room(p.x + sx * 0.7, p.y + sy * 0.7)) { p.dodge = { sx, sy, left: 1.25 - miss * 0.5 }; p.act = 'back'; p.t = 0; p.busy = 1.5; p.then = null; if (hush <= 0) { hush = 2.1; say.push({ p, kind: 'miss' }); } } } }
          if (p.dodge) { const g = Math.min(p.dodge.left, (0.9 + p.dodge.left * 3.4) * dt), X = p.x + p.dodge.sx * g, Y = p.y + p.dodge.sy * g; if (room(X, Y)) { p.x = X; p.y = Y; } p.dodge.left -= g; p.face = to; if (p.dodge.left < 0.03) { if (p.walks && W.near) p.off = W.near(p.x, p.y).off; p.dodge = null; } }
          if (nice && d < 17 && !p.busy && (p.i % 3 || nice > 1200)) { p.busy = 1.6 + r(); p.act = p.i % 2 ? 'cheer' : 'wave'; p.t = 0; p.then = null; p.face = to; if (hush <= 0) { hush = 3.4; say.push({ p, kind: 'nice' }); } }
          if (fell && d < 14 && !p.busy) { p.busy = 2.2; p.act = 'talk'; p.t = 0; p.then = null; p.face = to; if (hush <= 1.4) { hush = 3.2; say.push({ p, kind: 'fall' }); } }
          if (p.busy > 0) { p.busy -= dt; p.v = 0; if (p.act === 'back' && p.t > 1.05) { p.act = p.then || 'stand'; p.t = 0; } if (p.busy <= 0) { p.busy = 0; p.act = 'stand'; p.t = 0; p.face = p.walks ? p.face : p.home[2]; } }
          else if (p.walks) { walk(p, dt); p.act = p.phone ? 'phone' : 'walk'; } else { p.v = 0; p.act = p.phone ? 'hold' : p.stays && Math.sin(p.t * 0.35 + p.i) > 0.1 ? 'talk' : 'stand'; }
          // somebody stopped beside them, or going by slowly: a word
          if (chat <= 0 && hush <= 0 && !p.busy && d < (me.v < 1.5 ? 4 : 5.5) && me.v < 5.5 && me.mode === 'ride' && Math.abs(wrap(to - p.face)) < 1.9) { chat = 9 + r() * 7; hush = 2.6; p.busy = 2.4; p.act = p.phone ? 'hold' : 'talk'; p.t = 0; p.then = null; if (!p.phone) p.face = to; say.push({ p, kind: 'chat' }); }
          const turn = wrap(p.face - p.a); p.a = wrap(p.a + clamp(turn, -5.5 * dt, 5.5 * dt)); const eye = d < 13 && !(p.phone && d > 6) ? clamp(wrap(to - p.a), -1.15, 1.15) : 0; p.look += ((Math.abs(wrap(to - p.a)) < 2.1 ? eye : 0) - p.look) * Math.min(1, dt * 5);
        }
        return say;
      } };
  }

  // ---------- how they look ----------
  const HEAD = `
    uniform highp sampler2D uPose; uniform float uHead; uniform vec3 uNeck; attribute vec4 aPose; attribute vec3 aTint; attribute vec4 skinIndex; attribute vec4 skinWeight; varying vec3 vTint;
    mat4 fbBone(float b, int y) { int x = int(b) * 3; vec4 p = texelFetch(uPose, ivec2(x, y), 0), q = texelFetch(uPose, ivec2(x + 1, y), 0), r = texelFetch(uPose, ivec2(x + 2, y), 0); return mat4(p.x, q.x, r.x, 0.0, p.y, q.y, r.y, 0.0, p.z, q.z, r.z, 0.0, p.w, q.w, r.w, 1.0); }
    mat4 fbAt(int y) { return fbBone(skinIndex.x, y) * skinWeight.x + fbBone(skinIndex.y, y) * skinWeight.y + fbBone(skinIndex.z, y) * skinWeight.z + fbBone(skinIndex.w, y) * skinWeight.w; }
  `, SKIN = `
    mat4 fbS = fbAt(int(aPose.x)) * (1.0 - aPose.z) + fbAt(int(aPose.y)) * aPose.z; float fbH = 0.0; for (int i = 0; i < 4; i++) if (skinIndex[i] == uHead) fbH += skinWeight[i];
    float fbT = aPose.w * fbH, fbC = cos(fbT), fbN = sin(fbT); mat2 fbR = mat2(fbC, fbN, -fbN, fbC);
  `;
  function dressed(mat, uni, colour) { mat.onBeforeCompile = sh => { Object.assign(sh.uniforms, uni); sh.vertexShader = HEAD + sh.vertexShader;
    sh.vertexShader = colour ? sh.vertexShader.replace('#include <beginnormal_vertex>', SKIN + 'vec3 objectNormal = mat3(fbS) * normal; objectNormal.xy = fbR * objectNormal.xy; objectNormal = normalize(objectNormal);').replace('#include <begin_vertex>', 'vec3 fbK = (fbBone(uHead, int(aPose.y)) * vec4(uNeck, 1.0)).xyz; vec3 transformed = (fbS * vec4(position, 1.0)).xyz; transformed.xy = fbR * (transformed.xy - fbK.xy) + fbK.xy; vTint = aTint;') : sh.vertexShader.replace('#include <begin_vertex>', SKIN + 'vec3 transformed = (fbS * vec4(position, 1.0)).xyz; vTint = aTint;');
    if (colour) sh.fragmentShader = 'varying vec3 vTint;\n' + sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\nif (vMapUv.x < 0.5 && vMapUv.y < 0.5) { if (diffuseColor.a < 0.86) diffuseColor.rgb *= vTint; diffuseColor.a = 1.0; }'); }; return mat; }
  const COLOURS = [0xd9d3c6, 0x39434f, 0x8a4a40, 0x5e7052, 0xc09a55, 0x8d9aa6, 0x47597a, 0xcbb49a, 0x75617c, 0x2a2d31, 0xb7655a];
  // each thing they do, as so many poses `every` seconds apart; turn: it goes back the way it came, as it has no natural end
  const CLIPS = { walk: { s: { act: 'run', v: 1.35 }, n: 28, every: 1 / 1.0368 / 28, warm: 4 }, stand: { s: { act: 'run', v: 0 }, n: 20, every: 0.16, warm: 1, turn: true }, talk: { s: { act: 'talk', v: 0, t: 2, loud: 0.85 }, n: 56, every: 1 / 14, warm: 1, turn: true }, cheer: { s: { act: 'cheer', v: 0, t: 1 }, n: 14, every: 0.8378 / 14, warm: 0.7 }, wave: { s: { act: 'wave', v: 0, t: 1 }, n: 14, every: 0.6981 / 14, warm: 0.7 }, phone: { s: { act: 'phone', v: 1.35 }, n: 28, every: 1 / 1.0368 / 28, warm: 4 }, hold: { s: { act: 'phone', v: 0 }, n: 20, every: 0.16, warm: 1, turn: true }, back: { s: { act: 'back', v: 0 }, n: 24, every: 1.1 / 24, warm: 0, once: true } };

  async function create(T, scene, o) {
    const SK = await import(o.three + 'examples/jsm/utils/SkeletonUtils.js'), { GLTFLoader } = await import(o.assets + '/vendor/three/examples/jsm/loaders/GLTFLoader.js'), few = o.level < 1 ? 5 : WHO.length, CAP = Math.ceil(((o.minds.max || 34) + 13) / few * 1.7) + 1, slots = [], D = o.minds; let at = 0; const start = {}; for (const [k, c] of Object.entries(CLIPS)) { start[k] = at; at += c.n; }
    const got = await Promise.all(WHO.slice(0, few).map(([id]) => new GLTFLoader().loadAsync(`${o.assets}/real/walk-${id}.glb`).then(g => (window.FBPlayer.smaller ? window.FBPlayer.smaller(g) : g)).catch(() => null))); const M = new T.Matrix4(), half = T.DataUtils.toHalfFloat;
    for (let w = 0; w < few; w++) { const g = got[w]; if (!g) { slots.push(null); continue; }
      const man = window.FBPlayer.make(T, SK, g, {}, 1); let mesh = null; man.root.traverse(n => { if (n.isSkinnedMesh) mesh = n; }); const bones = mesh.skeleton.bones.length, data = new Uint16Array(bones * 3 * at * 4);
      for (const [k, c] of Object.entries(CLIPS)) { const s = { x: 0, y: 0, z: 0, h: 0, look: 0, t: 0, ...c.s }; for (let t = 0; t < (c.warm || 0); t += 1 / 30) man.update(1 / 30, s); for (let f = 0; f < c.n; f++) { if (c.once) { s.t = f * c.every; for (let q = 0; q < 4; q++) man.update(c.every / 4, s); } else man.update(c.every, s); man.root.updateMatrixWorld(true); mesh.skeleton.update(); for (let b = 0; b < bones; b++) { M.fromArray(mesh.skeleton.boneMatrices, b * 16).multiply(mesh.bindMatrix); const e = M.elements, p = ((start[k] + f) * bones * 3 + b * 3) * 4; for (let row = 0; row < 3; row++) for (let col = 0; col < 4; col++) data[p + row * 4 + col] = half(e[col * 4 + row]); } } }
      const pose = new T.DataTexture(data, bones * 3, at, T.RGBAFormat, T.HalfFloatType); pose.needsUpdate = true; const head = mesh.skeleton.bones.findIndex(b => b.name === 'head'), neck = new T.Vector3().setFromMatrixPosition(M.copy(mesh.skeleton.boneInverses[head]).invert()), uni = { uPose: { value: pose }, uHead: { value: head }, uNeck: { value: neck } };
      const src = mesh.material, geo = new T.BufferGeometry(); for (const k of ['position', 'normal', 'uv', 'skinIndex', 'skinWeight']) geo.setAttribute(k, mesh.geometry.attributes[k]); geo.setIndex(mesh.geometry.index); const aPose = new T.InstancedBufferAttribute(new Float32Array(CAP * 4), 4), aTint = new T.InstancedBufferAttribute(new Float32Array(CAP * 3), 3); aPose.setUsage(T.DynamicDrawUsage); geo.setAttribute('aPose', aPose); geo.setAttribute('aTint', aTint); if (src.map) src.map.anisotropy = 4;
      const m = new T.InstancedMesh(geo, dressed(new T.MeshStandardMaterial({ map: src.map, roughness: 0.86, metalness: 0, alphaTest: 0.4, side: T.DoubleSide, envMapIntensity: 0.7 }), uni, true), CAP); m.frustumCulled = false; m.receiveShadow = true; m.userData.hill = 'own'; m.instanceMatrix.setUsage(T.DynamicDrawUsage); if (o.level >= 2) { m.castShadow = true; m.customDepthMaterial = dressed(new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking, map: src.map, alphaTest: 0.4 }), uni, false); }
      m.count = 0; scene.add(m); slots.push({ m, aPose, aTint, who: new Array(CAP).fill(null) }); }
    if (!slots.some(Boolean)) return null;
    // a soft shade at their feet
    const c = document.createElement('canvas'); c.width = c.height = 64; { const q = c.getContext('2d'), g = q.createRadialGradient(32, 32, 2, 32, 32, 31); g.addColorStop(0, 'rgba(0,0,0,.62)'); g.addColorStop(1, 'rgba(0,0,0,0)'); q.fillStyle = g; q.fillRect(0, 0, 64, 64); } const shade = new T.InstancedMesh(new T.PlaneGeometry(1, 0.9), new T.MeshBasicMaterial({ map: new T.CanvasTexture(c), transparent: true, depthWrite: false }), 64); shade.frustumCulled = false; shade.renderOrder = 2; shade.userData.hill = 'own'; scene.add(shade);
    const O = new T.Object3D(), tint = new T.Color(), up = o.ground || (() => 0), tick = dt => {
      // a body for whoever is near, and the city's small figure put away while they have one
      for (const s of slots) if (s) for (let j = 0; j < CAP; j++) if (s.who[j] && !s.who[j].live) { const p = s.who[j]; if (o.far && !p.guest) o.far.set(p.i, true, p.x, p.y, p.a, up(p.x, p.y) + p.z); s.who[j] = null; p.body = null; }
      let n = 0; for (const p of D.live) { if (!p.body) { for (let k = 0; k < few && !p.body; k++) { const s = slots[(p.who + k) % few]; if (!s) continue; const j = s.who.indexOf(null); if (j < 0) continue; s.who[j] = p; p.body = [s, j]; p.pose = { clip: '', from: 0, t: 0, mix: 1 }; tint.setHex(COLOURS[p.tint]); s.aTint.setXYZ(j, tint.r, tint.g, tint.b); s.aTint.needsUpdate = true; if (o.far && !p.guest) o.far.set(p.i, false); p.voice = 'walk-' + WHO[(p.who + k) % few][0]; p.size = WHO[(p.who + k) % few][1]; } if (!p.body) continue; }
        const [s, j] = p.body, q = p.pose, C = CLIPS[p.act] ? p.act : 'stand', L = CLIPS[C]; if (q.clip !== C) { q.from = q.frame ?? start[C]; q.clip = C; q.t = L.once || p.t < 0.3 ? 0 : (p.i * 0.37) % 3; q.mix = q.frame == null ? 1 : 0; } q.t += dt * (C === 'walk' || C === 'phone' ? p.v / 1.35 : 1); q.mix = Math.min(1, q.mix + dt / 0.24);
        let f = q.t / L.every; if (L.once) f = Math.min(L.n - 1, f); else if (L.turn) { f %= L.n * 2 - 2; if (f > L.n - 1) f = L.n * 2 - 2 - f; } else f %= L.n; const a = Math.floor(f), b = L.once || L.turn ? Math.min(L.n - 1, a + 1) : (a + 1) % L.n; q.frame = start[C] + Math.round(f) % L.n; if (q.mix < 1) s.aPose.setXYZW(j, q.from, q.frame, q.mix * q.mix * (3 - 2 * q.mix), p.look); else s.aPose.setXYZW(j, start[C] + a, start[C] + b, f - a, p.look);
        O.position.set(p.x, p.y, up(p.x, p.y) + p.z); O.rotation.set(0, 0, p.a); O.scale.setScalar(p.size); O.updateMatrix(); s.m.setMatrixAt(j, O.matrix); if (n < 64) { O.position.z += 0.03; O.scale.setScalar(0.95); O.updateMatrix(); shade.setMatrixAt(n++, O.matrix); } }
      shade.count = n; shade.instanceMatrix.needsUpdate = true; O.scale.setScalar(0); O.updateMatrix(); for (const s of slots) { if (!s) continue; let top = 0; for (let j = 0; j < CAP; j++) if (s.who[j]) top = j + 1; for (let j = 0; j < top; j++) if (!s.who[j]) s.m.setMatrixAt(j, O.matrix); s.m.count = top; s.m.instanceMatrix.needsUpdate = true; s.aPose.needsUpdate = true; } };
    return { tick, slots, head: (p, out) => out.set(p.x, p.y, up(p.x, p.y) + p.z + 1.78 * (p.size || 1)) };
  }
  window.FBCrowd = { minds, create, WHO };
})();
