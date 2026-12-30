/* City Circuit: people on their feet (docs/race.md, "Hopping off").
 *
 * The same figure that skates (real/skater.glb), here walking, running, kicking, sliding in and celebrating. Nothing is recorded: each
 * moment the game says how fast someone is going and what they are doing, and from that this works out where the hips, the feet and the
 * hands should be. A foot on the ground stays where it was put while the body passes over it, so nobody skates across the grass. The
 * thighs, shins and arms are then turned to reach.
 *
 *   FBPlayer.kit(T, gltf, { shirt, shorts, skin, hair, cap }) → the pictures and colours of one kit (shared by whoever wears it)
 *   FBPlayer.make(T, SkeletonUtils, gltf, kit, size) → { root, update(dt, { x, y, z, h, v, act, t, lean, up, ball }) }     h: the way they face; v: m/s
 */
(function () {
  'use strict';
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), lerp = (a, b, t) => a + (b - a) * t, ease = t => t * t * (3 - 2 * t), TAU = Math.PI * 2;

  // The outfit is one picture: a black tee with the wordmark, and olive trousers. A team's kit is the same picture with those two dyed.
  function kit(T, gltf, o) {
    let from = null; gltf.scene.traverse(n => { if (n.isMesh && n.material.name === 'outfit') from = n.material.map; }); from = gltf.userData.plain ? gltf.userData.plain.map : from; if (!from || !from.image) return { ...o, map: null };
    const S = 512, c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(from.image, 0, 0, S, S); const px = g.getImageData(0, 0, S, S), d = px.data, rgb = h => [h >> 16 & 255, h >> 8 & 255, h & 255], A = rgb(o.shirt), B = o.shorts == null ? null : rgb(o.shorts);
    for (let i = 0; i < d.length; i += 4) { const r = d[i], gg = d[i + 1], b = d[i + 2], hi = Math.max(r, gg, b), lo = Math.min(r, gg, b); if (hi < 78 && hi - lo < 16) { const k = 0.72 + hi / 78 * 0.55; for (let j = 0; j < 3; j++) d[i + j] = Math.min(255, A[j] * k); } else if (B && gg > b + 10 && r > b + 6) { const k = 0.55 + (hi / 110) * 0.6; for (let j = 0; j < 3; j++) d[i + j] = Math.min(255, B[j] * k); } else if (o.mark != null && lo > 150) { const m = rgb(o.mark); for (let j = 0; j < 3; j++) d[i + j] = m[j]; } }
    g.putImageData(px, 0, 0); const map = new T.CanvasTexture(c); map.colorSpace = T.SRGBColorSpace; map.flipY = from.flipY; map.wrapS = from.wrapS; map.wrapT = from.wrapT; map.anisotropy = 4; return { ...o, map, knit: knit(T, gltf) };
  }

  // What the skater has on: { cap: colour, tee: colour }, or their own mustard beanie and black tee. Put on the model itself, so it is the same
  // on the board and off it.
  function dress(T, gltf, on = {}) {
    const m = {}; gltf.scene.traverse(n => { if (n.isMesh) m[n.material.name] = n.material; }); if (!m.outfit || !m.beanie) return; const plain = gltf.userData.plain ||= { map: m.outfit.map, cap: m.beanie.map, tint: m.beanie.color.clone() };
    if (on.cap != null) { m.beanie.map = knit(T, gltf); m.beanie.color.setHex(on.cap); } else { m.beanie.map = plain.cap; m.beanie.color.copy(plain.tint); } m.outfit.map = on.tee != null ? kit(T, gltf, { shirt: on.tee, shorts: null }).map : plain.map; m.beanie.needsUpdate = m.outfit.needsUpdate = true;
  }

  // Somebody with a body and a face of their own (real/crew-<who>.glb, made by scripts/race/skater/crew.py). They come with their skin and hair;
  // the clothes, shoes and eyes are lent the skater's pictures, as they are the same shapes. → a model, or null if it did not come
  // On a phone the people she passes wear pictures half the size: they are seen from metres away, and full size they are a fifth of all the run holds.
  function smaller(g, most = 512) {
    if (!g || !(window.FBLook && window.FBLook.hand && window.FBLook.hand())) return g;
    const done = new Set(); g.scene.traverse(n => { if (!n.isMesh) return; for (const k of ['map', 'normalMap']) { const t = n.material[k], im = t && t.image; if (!im || done.has(t.source) || !(Math.max(im.width, im.height) > most)) continue; done.add(t.source);
      const s = most / Math.max(im.width, im.height), c = document.createElement('canvas'); c.width = Math.round(im.width * s); c.height = Math.round(im.height * s); const x = c.getContext('2d'); if (!x) continue; x.drawImage(im, 0, 0, c.width, c.height); t.image = c; t.needsUpdate = true; if (im.close) im.close(); } }); return g;
  }
  const known = {}; function person(T, base, who, skater) {
    return known[who] ||= import(base + '/vendor/three/examples/jsm/loaders/GLTFLoader.js').then(m => new m.GLTFLoader().loadAsync(`${base}/real/crew-${who}.glb`)).then(g => {
      smaller(g);
      const lent = {}; skater.scene.traverse(n => { if (n.isMesh) lent[n.material.name] = n.material; }); const plain = skater.userData.plain;
      g.scene.traverse(n => { if (!n.isMesh) return; const m = n.material, from = lent[m.name]; if (m.name === 'outfit' && window.FBGear) window.FBGear.loosen(T, n); if (m.name === 'hair') { m.side = T.DoubleSide; m.alphaTest = 0.4; return; } if (from && !m.map && m.name !== 'beanie') { m.color.setRGB(1, 1, 1); m.map = m.name === 'outfit' && plain ? plain.map : from.map; m.normalMap = from.normalMap; m.normalScale = from.normalScale; m.roughness = from.roughness; } });
      return g; }).catch(() => { known[who] = null; return null; });
  }

  // the beanie's knit without its colour, to be dyed any other
  function knit(T, gltf) {
    if (gltf.userData.knit) return gltf.userData.knit; let from = gltf.userData.plain && gltf.userData.plain.cap; if (!from) gltf.scene.traverse(n => { if (n.isMesh && n.material.name === 'beanie') from = n.material.map; }); if (!from || !from.image) return null;
    const w = from.image.width, h = from.image.height, c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(from.image, 0, 0); const px = g.getImageData(0, 0, w, h), d = px.data; let top = 1; for (let i = 0; i < d.length; i += 4) top = Math.max(top, d[i]); for (let i = 0; i < d.length; i += 4) d[i] = d[i + 1] = d[i + 2] = Math.min(255, d[i] / top * 255); g.putImageData(px, 0, 0);
    const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.flipY = from.flipY; t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = 4; return gltf.userData.knit = t;
  }

  // Hands at rest: the model's are held out flat. Each finger is bent towards the palm, about the line across it, by `k` radians a joint. B: the bones by
  // name; R: how each was made to lie ({ q, p }, in one space).
  function curl(T, B, R, k) {
    const v = () => new T.Vector3(), q = new T.Quaternion(); for (const s of ['l', 'r']) { const at = n => R[n + '_' + s] && R[n + '_' + s].p; if (!at('middle_01') || !at('middle_02') || !at('index_01') || !at('pinky_01') || !at('thumb_03')) continue; const along = v().subVectors(at('middle_02'), at('middle_01')).normalize(), across = v().subVectors(at('index_01'), at('pinky_01')), palm = v().crossVectors(along, across).normalize(); if (palm.dot(v().subVectors(at('thumb_03'), at('middle_01'))) < 0) palm.negate();
      for (const f of ['index', 'middle', 'ring', 'pinky', 'thumb']) for (const j of ['01', '02', '03']) { const n = `${f}_${j}_${s}`, b = B[n]; if (!b || !R[n] || !b.parent || !R[b.parent.name]) continue; const next = R[`${f}_0${+j + 1}_${s}`], d = next ? v().subVectors(next.p, R[n].p).normalize() : along.clone(), axis = v().crossVectors(d, palm).normalize().applyQuaternion(q.copy(R[b.parent.name].q).invert()); b.quaternion.premultiply(new T.Quaternion().setFromAxisAngle(axis, f === 'thumb' ? k * 0.4 : k * (f === 'index' ? 0.8 : f === 'pinky' ? 1.15 : 1))); } }
  }

  function make(T, SK, gltf, wear, size = 1) {
    const V = (x, y, z) => new T.Vector3(x, y, z), root = new T.Group(), turned = new T.Group(), wrap = new T.Group(), sc = SK.clone(gltf.scene), B = {}; root.userData.hill = 'own'; root.rotation.order = 'ZYX'; root.scale.setScalar(size); root.add(turned); turned.rotation.z = Math.PI / 2; turned.add(wrap); wrap.rotation.x = Math.PI / 2; wrap.add(sc);
    sc.traverse(n => { if (n.isBone) B[n.name] = n; if (!n.isMesh) return; n.castShadow = true; n.receiveShadow = true; n.frustumCulled = false; const m = n.material = n.material.clone(); if (m.transparent) { m.transparent = false; m.alphaTest = 0.5; m.depthWrite = true; }
      if (m.name === 'skin') m.color.setRGB(...(wear.skin || [0.8, 0.66, 0.57])); else if (m.name === 'outfit' && wear.map) m.map = wear.map; else if (m.name === 'beanie') { if (wear.cap != null) { m.map = wear.knit || null; m.color.setHex(wear.cap); m.roughness = 1; } } else if (m.name === 'brows' && wear.hair != null) m.color.setHex(wear.hair); });
    const made = gltf.userData.made; if (made) for (const n of Object.keys(B)) if (made[n]) { B[n].position.copy(made[n][0]); B[n].quaternion.copy(made[n][1]); }
    const mouths = []; sc.traverse(n => { if (n.isMesh && n.morphTargetInfluences && n.morphTargetInfluences.length) mouths.push(n); }); // a face that can talk (crew.py)
    root.updateMatrixWorld(true); let arm = B.pelvis; while (arm.parent && arm.parent.isBone) arm = arm.parent; arm = arm.parent;
    const Q = () => new T.Quaternion(), R = {}, W = {}, off = {}, ONE = Q(), NONE = { q: Q(), p: V(0, 0, 0) }, inv = new T.Matrix4().copy(arm.matrixWorld).invert(), m4 = new T.Matrix4(), unit = V(1, 1, 1);
    for (const n of Object.keys(B)) { R[n] = { q: Q(), p: V(0, 0, 0) }; m4.multiplyMatrices(inv, B[n].matrixWorld).decompose(R[n].p, R[n].q, unit); W[n] = { q: R[n].q.clone(), p: R[n].p.clone() }; }
    curl(T, B, R, 0.42);
    // from the figure's own space (x the way they face, y their left, z up) to the skeleton's
    const toA = new T.Matrix4().multiplyMatrices(inv, root.matrixWorld), dirA = v => v.clone().transformDirection(toA), upA = dirA(V(0, 0, 1)), fwdA = dirA(V(1, 0, 0)), leftA = dirA(V(0, 1, 0));
    const fx = V(0, 0, 0), fy = V(0, 0, 0), fz = V(0, 0, 0), fm = new T.Matrix4(), frame = (d, n, out) => { fx.copy(d).normalize(); fy.copy(n).addScaledVector(fx, -n.dot(fx)); if (fy.lengthSq() < 1e-9) fy.set(fx.y, fx.z, fx.x).addScaledVector(fx, -(fx.x * fx.y + fx.y * fx.z + fx.z * fx.x)); fy.normalize(); fz.crossVectors(fx, fy); fm.makeBasis(fx, fy, fz); return out.setFromRotationMatrix(fm); };
    const aim = (name, child, n0) => { const d0 = V(0, 0, 0).subVectors(R[child].p, R[name].p); off[name] = frame(d0, n0, Q()).invert().multiply(R[name].q); return d0.length(); };
    const TH = aim('thigh_l', 'calf_l', leftA), SH = aim('calf_l', 'foot_l', leftA); aim('thigh_r', 'calf_r', leftA); aim('calf_r', 'foot_r', leftA);
    const nl = V(0, 0, 0).subVectors(R.lowerarm_l.p, R.upperarm_l.p).cross(fwdA).normalize(), nr = V(0, 0, 0).subVectors(R.lowerarm_r.p, R.upperarm_r.p).cross(fwdA).normalize(), UA = aim('upperarm_l', 'lowerarm_l', nl), FA = aim('lowerarm_l', 'hand_l', nl); aim('upperarm_r', 'lowerarm_r', nr); aim('lowerarm_r', 'hand_r', nr);
    const mid0 = V(0, 0, 0).addVectors(R.thigh_l.p, R.thigh_r.p).multiplyScalar(0.5), sd0 = V(0, 0, 0).subVectors(R.neck_01.p, mid0).normalize(), seat = V(0, 0, 0).subVectors(mid0, R.pelvis.p), rise = clamp(R.foot_l.p.dot(upA), 0.04, 0.14) - 0.07;
    const par = b => (b.parent && b.parent.isBone ? W[b.parent.name] : NONE), set = (name, qw) => { const b = B[name], pa = par(b); b.quaternion.copy(pa.q).invert().multiply(qw); W[name].q.copy(qw); W[name].p.copy(b.position).applyQuaternion(pa.q).add(pa.p); }, carry = name => { const b = B[name], pa = par(b); W[name].q.copy(pa.q).multiply(b.quaternion); W[name].p.copy(b.position).applyQuaternion(pa.q).add(pa.p); };
    const dir = V(0, 0, 0), perp = V(0, 0, 0), bend = (p, q, a, b, hint, out) => { dir.subVectors(q, p); let L = dir.length() || 1e-6; const max = a + b - 0.004; if (L > max) { q.copy(p).addScaledVector(dir, max / L); L = max; dir.subVectors(q, p); } dir.multiplyScalar(1 / L); const along = (a * a - b * b + L * L) / (2 * L), up = Math.sqrt(Math.max(0, a * a - along * along)); perp.copy(hint).addScaledVector(dir, -hint.dot(dir)); if (perp.lengthSq() < 1e-6) perp.copy(upA); perp.normalize(); return out.copy(p).addScaledVector(dir, along).addScaledVector(perp, up); };
    const hipA = V(0, 0, 0), neckA = V(0, 0, 0), sd = V(0, 0, 0), kA = V(0, 0, 0), nA = V(0, 0, 0), d1 = V(0, 0, 0), d2 = V(0, 0, 0), goal = V(0, 0, 0), Rs = Q(), part = Q(), yawQ = Q(), qq = Q(), foot = Q(), tip = Q(), knee = dirA(V(1, 0, 0.1)), elL = dirA(V(-1, 0.35, -0.5)), elR = dirA(V(-1, -0.35, -0.5));
    const turn = (k, yaw) => part.copy(ONE).slerp(Rs, k).multiply(yawQ.setFromAxisAngle(upA, yaw));
    const limb = (up, low, end, a, b, hint, flat) => { carry(up); const p0 = W[up].p; bend(p0, goal, a, b, hint, kA); d1.subVectors(kA, p0); d2.subVectors(goal, kA); nA.crossVectors(d1, d2); if (nA.lengthSq() < 1e-7) nA.crossVectors(hint, d1); set(up, frame(d1, nA, qq).multiply(off[up])); set(low, frame(d2, nA, qq).multiply(off[low])); if (flat) set(end, flat); else carry(end); };

    // how the right hand is held to be round a glass: its fingers along one line, its palm along another
    const grip0 = R.hand_r && R.middle_02_r && R.index_01_r && R.pinky_01_r && R.thumb_03_r ? (() => { const al = V(0, 0, 0).subVectors(R.middle_02_r.p, R.hand_r.p).normalize(), pm = V(0, 0, 0).subVectors(R.index_01_r.p, R.pinky_01_r.p).cross(al).normalize(); if (pm.dot(V(0, 0, 0).subVectors(R.thumb_03_r.p, R.middle_01_r.p)) < 0) pm.negate(); return frame(al, pm, Q()).invert().multiply(R.hand_r.q); })() : null, cupU = V(0, 0, 0), cupN = V(0, 0, 0), cupP = V(0, 0, 0), lips = V(0, 0, 0), wrist = V(0, 0, 0), elC = dirA(V(0.1, -0.7, -0.75)), toMe = new T.Matrix4().copy(toA).invert();
    const now = { hip: V(0, 0, 0.93), neck: V(0.03, 0, 1.4), fL: V(0, 0.1, 0.075), fR: V(0, -0.1, 0.075), hL: V(0.1, 0.26, 0.95), hR: V(0.1, -0.26, 0.95) }, want = Object.fromEntries(Object.keys(now).map(k => [k, V(0, 0, 0)]));
    let phase = Math.random(), clock = Math.random() * 9, tL = 0, tR = 0, sp = 0, first = true;
    // where a foot is, so far (0 to 1) through its stride: on the ground it goes back as fast as the body goes forward; then it is picked up and swung through
    const step = (f, st, L, lift, out) => { if (f < st) { const k = f / st; out.x = lerp(L / 2, -L / 2, k); out.z = 0.075 + Math.max(0, k - 0.72) / 0.28 * 0.07 * (L > 0.6 ? 1 : 0.4); return Math.max(0, k - 0.6) * 1.3 - Math.max(0, 0.16 - k) * 1.6; } const k = (f - st) / (1 - st), e = ease(k); out.x = lerp(-L / 2, L / 2, e) + Math.sin(k * Math.PI) * 0.06; out.z = 0.09 + Math.sin(Math.pow(k, 0.8) * Math.PI) * lift; return lerp(0.95, -0.22, Math.min(1, k * 1.25)) * clamp(lift * 3.2, 0.25, 1); };

    // s.act: 'run' (or standing, when v is nothing), 'kick', 'slide', 'cheer', 'down', and for hoops 'shoot', 'layup', 'dunk', 'block', 'reach'; s.t: seconds
    // into it. s.up: how far off the ground they are; s.ball: where the ball they have is, from them (forward, left, up), for the hands
    function update(dt, s) {
      sp = lerp(sp, s.v, Math.min(1, dt * 10)); clock += dt; const v = sp, r = clamp(v / 6, 0, 1.1), act = s.act || 'run', t = s.t || 0, moving = clamp(v / 0.5, 0, 1);
      const freq = lerp(0.85, 1.68, clamp(v / 6, 0, 1)), st = lerp(0.62, 0.30, clamp(v / 6, 0, 1)), L = Math.min(1.0, v * st / freq); phase = (phase + dt * freq * moving) % 1;
      const bob = Math.cos(phase * 2 * TAU), sw = Math.sin(phase * TAU), hipZ = 0.925 - 0.055 * r - 0.018 * bob * moving + (1 - moving) * Math.sin(clock * 1.7) * 0.004, lean = 0.02 + 0.035 * v;
      want.hip.set(0, 0.012 * sw * moving, hipZ); want.neck.set(lean + 0.02, 0.0, hipZ + 0.465 - lean * 0.25);
      tL = step(phase, st, L, lerp(0.05, 0.40, r), want.fL) * moving; tR = step((phase + 0.5) % 1, st, L, lerp(0.05, 0.40, r), want.fR) * moving; want.fL.y = lerp(0.13, 0.065, r); want.fR.y = -want.fL.y; if (moving < 1) { want.fL.x *= moving; want.fR.x = want.fR.x * moving - 0.03 * (1 - moving); want.fL.z = lerp(0.075, want.fL.z, moving); want.fR.z = lerp(0.075, want.fR.z, moving); }
      const arm = (0.07 + 0.05 * v) * moving, up = 0.02 + 0.13 * r; want.hL.set(0.10 + 0.05 * r - Math.cos(phase * TAU) * arm, 0.25 - 0.03 * r, hipZ + up - Math.cos(phase * TAU) * arm * 0.35); want.hR.set(0.10 + 0.05 * r + Math.cos(phase * TAU) * arm, -0.25 + 0.03 * r, hipZ + up + Math.cos(phase * TAU) * arm * 0.35);
      let twist = -Math.cos(phase * TAU) * 0.16 * r, look = 0, nod = s.nod || 0;
      if (act === 'kick') { // the standing foot planted, the other drawn back and swung through the ball, the arms out against it
        const k = clamp(t / 0.36, 0, 1), w = Math.sin(clamp(t / 0.42, 0, 1) * Math.PI) ** 0.5; const back = clamp(1 - k / 0.3, 0, 1), thru = clamp((k - 0.2) / 0.45, 0, 1); const x = lerp(-0.42, 0.66, ease(thru)), z = thru < 1 ? 0.1 + 0.32 * (1 - ease(Math.min(1, thru * 2))) + 0.5 * Math.max(0, thru - 0.5) ** 1.4 : 0.42; void back;
        want.fR.lerp(goal.set(x, -0.05, z), w); want.fL.lerp(goal.set(-0.06, 0.12, 0.075), w); tR = lerp(tR, 0.7 * (1 - thru), w); tL *= 1 - w; want.neck.x += lerp(0.06, -0.1, thru) * w; want.hL.lerp(goal.set(0.30, 0.46, hipZ + 0.30), w); want.hR.lerp(goal.set(-0.30, -0.42, hipZ + 0.22), w); twist = lerp(twist, lerp(-0.35, 0.3, thru), w); }
      else if (act === 'slide' || act === 'down') { const w = clamp(t / 0.12, 0, 1); want.hip.lerp(goal.set(-0.05, 0, 0.21), w); want.neck.lerp(goal.set(-0.36, 0.1, 0.56), w); want.fR.lerp(goal.set(0.78, -0.02, 0.14), w); want.fL.lerp(goal.set(0.28, 0.2, 0.11), w); want.hL.lerp(goal.set(-0.42, 0.4, 0.1), w); want.hR.lerp(goal.set(0.02, -0.42, 0.62), w); tR = lerp(tR, -0.6, w); tL = lerp(tL, 0.5, w); }
      else if (act === 'cheer') { const w = clamp(t / 0.25, 0, 1), hop = Math.max(0, Math.sin(clock * 7.5)) * 0.14; want.hL.lerp(goal.set(0.08, 0.34, hipZ + 0.98 + hop), w); want.hR.lerp(goal.set(0.08, -0.34, hipZ + 0.98 + hop), w); want.neck.x -= 0.05 * w; if (moving < 0.3) for (const f of [want.hip, want.neck, want.fL, want.fR]) f.z += hop * w; }
      // talking: the hands say it too, more the louder it is said (s.loud, 0 to 1); saying hello; a phone held to the ear; and stepping back from somebody, hands up
      else if (act === 'talk') { const a = 0.35 + 0.65 * (s.loud ?? 0.6), w = clamp(t / 0.3, 0, 1), one = Math.sin(clock * 2.3), two = Math.sin(clock * 3.7 + 1.2); want.hR.lerp(goal.set(0.27 + 0.07 * two * a, -0.24 - 0.05 * one * a, hipZ + 0.16 + 0.13 * a + 0.09 * one * a), w); want.hL.lerp(goal.set(0.24 + 0.06 * one * a, 0.25 + 0.04 * two * a, hipZ + 0.10 + 0.07 * a + 0.08 * Math.sin(clock * 2.9 + 2) * a), w); want.neck.x += 0.012 * one * a; want.hip.y += 0.02 * Math.sin(clock * 0.8); want.neck.y += 0.02 * Math.sin(clock * 0.8); twist = 0.05 * two * a; nod = 0.07 * Math.sin(clock * 3.1) * a; }
      else if (act === 'wave') { const w = clamp(t / 0.25, 0, 1); want.hR.lerp(goal.set(0.16, -0.36 + 0.10 * Math.sin(clock * 9), hipZ + 0.80), w); twist = -0.05 * w; }
      else if (act === 'phone') { want.hR.set(0.12, -0.13, hipZ + 0.62); nod = 0.06; }
      // a glass drunk from (s.cup, below), and both hands busy at something at chest height
      else if (act === 'sip') { nod = -0.26 * (s.tip || 0); want.neck.x += 0.05 * t - 0.05 * (s.lift || 0); }
      else if (act === 'shelf') { want.hR.set(0.40, -0.12, hipZ + 0.36 + 0.02 * Math.sin(clock * 2)); want.hL.set(0.38, 0.13, hipZ + 0.20); want.neck.x += 0.05; nod = 0.12; }
      else if (act === 'back') { const w = clamp(t / 0.12, 0, 1), off = clamp((t - 0.7) / 0.4, 0, 1), k = w * (1 - off); want.hL.lerp(goal.set(0.34, 0.26, hipZ + 0.42), k); want.hR.lerp(goal.set(0.34, -0.26, hipZ + 0.40), k); want.neck.x -= 0.13 * k; want.hip.x -= 0.05 * k; want.hip.z -= 0.05 * k; want.fR.x -= 0.22 * k; }
      else if (act === 'set') { want.hip.z -= 0.13; want.hip.x -= 0.06; want.neck.z -= 0.15; want.neck.x += 0.16; want.fL.y += 0.08; want.fR.y -= 0.08; want.hL.set(0.3, 0.42, hipZ + 0.02); want.hR.set(0.3, -0.42, hipZ + 0.02); } // someone in goal, waiting for it
      // hoops: a hand down on a bouncing ball, both hands under a shot and up after it, one arm at the rim, both arms up to stop somebody
      const up2 = s.up || 0; if (act === 'shoot') { const g = clamp(t / 0.18, 0, 1), o = clamp((t - 0.30) / 0.16, 0, 1), dip = Math.sin(clamp(t / 0.34, 0, 1) * Math.PI) * 0.15; want.hip.z -= dip; want.hip.x -= dip * 0.3; want.neck.z -= dip * 1.05; want.neck.x -= 0.02; want.fL.set(0.03, 0.11, 0.075); want.fR.set(-0.03, -0.11, 0.075); tL = tR = up2 > 0.03 ? 0.75 : dip * 1.5; if (s.ball) { want.hR.set(lerp(want.hR.x, s.ball[0] - 0.05, g), lerp(want.hR.y, s.ball[1] - 0.07, g), lerp(want.hR.z, s.ball[2] - 0.13, g)); want.hL.set(lerp(want.hL.x, s.ball[0] - 0.02, g), lerp(want.hL.y, s.ball[1] + 0.13, g), lerp(want.hL.z, s.ball[2] - 0.04, g)); } else { want.hR.set(0.42, -0.10, 1.92 - 0.1 * o); want.hL.set(0.20, 0.16, 1.80); } twist = 0.12; }
      else if (act === 'layup' || act === 'dunk') { const o = clamp(t / 0.30, 0, 1), big = act === 'dunk'; want.neck.set(0.10, 0, hipZ + 0.47); want.fL.set(lerp(0.2, -0.16, o), 0.09, lerp(0.075, 0.12, o)); want.fR.set(lerp(-0.2, 0.30, o), -0.10, lerp(0.075, 0.46, o)); tL = 0.7 * o; tR = 0.4 * o; const hang = big ? clamp((t - 0.42) / 0.12, 0, 1) : clamp((t - 0.42) / 0.2, 0, 1); if (s.ball) want.hR.set(s.ball[0] - 0.05, s.ball[1], s.ball[2] - 0.1); else want.hR.set(lerp(0.34, big ? 0.46 : 0.42, hang), -0.12, lerp(2.08, big ? 1.62 : 1.95, hang)); want.hL.set(0.26, 0.32, big ? 1.5 : 1.35); twist = 0.22; }
      else if (act === 'block') { const o = clamp(t / 0.16, 0, 1); want.hR.lerp(goal.set(0.22, -0.16, 2.0), o); want.hL.lerp(goal.set(0.16, 0.24, 1.86), o); want.neck.x = 0; want.fL.set(0.02, 0.1, 0.075); want.fR.set(-0.08, -0.1, 0.10); tL = tR = up2 > 0.05 ? 0.8 : 0; }
      else if (act === 'reach') { const o = Math.sin(clamp(t / 0.36, 0, 1) * Math.PI); want.hip.z -= 0.10 * o; want.neck.x += 0.20 * o; want.neck.z -= 0.12 * o; want.hR.lerp(goal.set(0.62, -0.12, 0.82), o); twist = lerp(twist, 0.35, o); }
      else if (s.ball) { const low = 0.05 + 0.03 * r; want.hip.z -= low; want.neck.z -= low * 1.3; want.neck.x += 0.06; if (s.hold) { want.hR.set(s.ball[0], s.ball[1] - 0.13, s.ball[2]); want.hL.set(s.ball[0], s.ball[1] + 0.13, s.ball[2]); } else { want.hR.set(s.ball[0] - 0.02, s.ball[1] + 0.02, Math.max(0.74, s.ball[2] + 0.13)); want.hL.x = 0.24; want.hL.y = 0.34; want.hL.z = hipZ + 0.1; } }
      const k = first ? 1 : Math.min(1, dt * (act === 'run' && !s.ball ? 26 : 34)); first = false; for (const key of Object.keys(now)) now[key].lerp(want[key], k);
      root.position.set(s.x, s.y, (s.z || 0) + up2); root.rotation.set((s.lean || 0) * -0.16, 0, s.h);
      // the skeleton: hips, spine and head, then the arms and legs reaching for where they are wanted
      hipA.copy(now.hip).applyMatrix4(toA); neckA.copy(now.neck).applyMatrix4(toA); sd.subVectors(neckA, hipA).normalize(); Rs.setFromUnitVectors(sd0, sd); look = s.look ? clamp(s.look, -1.1, 1.1) : 0;
      { const b = B.pelvis, pa = par(b); turn(act === 'slide' || act === 'down' ? 0.9 : 0.4, -twist * 0.8); goal.copy(seat).applyQuaternion(part).negate().add(hipA); qq.copy(part).multiply(R.pelvis.q); W.pelvis.q.copy(qq); W.pelvis.p.copy(goal); b.quaternion.copy(pa.q).invert().multiply(qq); b.position.copy(goal).sub(pa.p).applyQuaternion(yawQ.copy(pa.q).invert()); }
      set('spine_01', turn(0.6, twist * 0.1).multiply(R.spine_01.q)); set('spine_02', turn(0.8, twist * 0.6).multiply(R.spine_02.q)); set('spine_03', turn(1, twist).multiply(R.spine_03.q)); set('neck_01', turn(0.6, look * 0.4).multiply(R.neck_01.q)); set('head', turn(0.15, look).multiply(tip.setFromAxisAngle(leftA, nod)).multiply(R.head.q)); if (s.mouth != null) for (const m of mouths) m.morphTargetInfluences[0] = s.mouth; carry('clavicle_l'); carry('clavicle_r');
      goal.copy(now.hL).applyMatrix4(toA); limb('upperarm_l', 'lowerarm_l', 'hand_l', UA, FA, elL, null); goal.copy(now.hR).applyMatrix4(toA); if (act === 'sip' && grip0) {
        // the glass comes to the lips, wherever the head has them, and the hand is round the glass: s.cup, where it stands (forward, left, up); s.t, the
        // hand on its way to it; s.lift, the glass on its way up; s.tip, how far it is tipped
        const a = (s.tip || 0) * 0.85, up = s.lift || 0; cupU.copy(upA).multiplyScalar(Math.cos(a)).addScaledVector(fwdA, -Math.sin(a)); cupN.copy(fwdA).multiplyScalar(-Math.cos(a)).addScaledVector(upA, -Math.sin(a));
        lips.copy(fwdA).multiplyScalar(0.118).addScaledVector(upA, 0.002).applyQuaternion(qq.copy(R.head.q).invert().premultiply(W.head.q)).add(W.head.p).addScaledVector(cupN, -0.041).addScaledVector(cupU, -0.148); cupP.set(...s.cup).applyMatrix4(toA).lerp(lips, up).addScaledVector(upA, 0.05 * Math.sin(up * Math.PI));
        wrist.copy(cupP).addScaledVector(cupU, 0.054).addScaledVector(leftA, -0.082).addScaledVector(cupN, -0.052); goal.lerp(wrist, t); limb('upperarm_r', 'lowerarm_r', 'hand_r', UA, FA, elC, null); set('hand_r', qq.copy(W.hand_r.q).slerp(frame(leftA, cupN, foot).multiply(grip0), t));
      } else limb('upperarm_r', 'lowerarm_r', 'hand_r', UA, FA, elR, null);
      goal.copy(now.fL); goal.z += rise; goal.applyMatrix4(toA); limb('thigh_l', 'calf_l', 'foot_l', TH, SH, knee, foot.setFromAxisAngle(leftA, tL).multiply(R.foot_l.q)); goal.copy(now.fR); goal.z += rise; goal.applyMatrix4(toA); limb('thigh_r', 'calf_r', 'foot_r', TH, SH, knee, foot.setFromAxisAngle(leftA, tR).multiply(R.foot_r.q));
    }
    return { root, update, hand: (side, into) => B['hand_' + side].getWorldPosition(into), cup: into => into.copy(cupP).applyMatrix4(toMe).applyMatrix4(root.matrixWorld) };
  }
  window.FBPlayer = { smaller, kit, make, dress, person, curl };
})();
