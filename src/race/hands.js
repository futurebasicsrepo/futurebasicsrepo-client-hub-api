/* City Circuit: the driver's hands (docs/race.md, "The hands").
 *
 * One right hand and forearm with a joint in every finger (real/hand.glb, made from MakeHuman's CC0 body by scripts/race/skater/hand.py and
 * hand2.py), bare or in a racing glove, in a sleeve. It is turned over for the left. Nothing about how it holds a wheel is drawn beforehand: each
 * finger is curled, joint by joint, until it touches the bar it is given, and the thumb is brought round to meet it, so the same hand fits a thin
 * wooden rim, a fat racing grip and a motorcycle's bar.
 *
 *   FBHands.load(T, assets) → Promise   once; everything after it is at once
 *   FBHands.hold(T, { side, r, kind: 'glove' | 'bare', colours, sleeve, at }) → { root, reach(elbowWorld), move(dt, state) }
 *
 * `root` goes where the old hands did: the bar runs along its y, +y is the thumb's side, the back of the hand is on the outside (x = side).
 */
(function () {
  'use strict';
  const FIN = ['index', 'middle', 'ring', 'pinky'], BACK = [-0.7516, -0.0015, 0.6596], NAIL = [0.4733, -0.5677, 0.6307], clamp = (v, a, b) => Math.max(a, Math.min(b, v)), D2R = Math.PI / 180;
  let kit = null, coming = null; const grips = new Map();

  // ---------- how a hand closes round a bar (plain numbers, no browser: the tests close it too) ----------
  const V = { sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add: (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k], dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], len: a => Math.hypot(...a), unit: a => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
    turn: (v, k, t) => { const c = Math.cos(t), s = Math.sin(t), x = V.cross(k, v), d = V.dot(k, v) * (1 - c); return [v[0] * c + x[0] * s + k[0] * d, v[1] * c + x[1] * s + k[1] * d, v[2] * c + x[2] * s + k[2] * d]; } };
  // J: { hand, thumb: [4 points], index: [...], … } where the joints are at rest. r: the bar's radius. skin: how thick the glove is
  function close(J, r, skin = 0) {
    const mid = V.unit(V.sub(J.middle[0], J.hand)), D = V.unit(V.add(BACK, mid, -V.dot(BACK, mid))), F = mid, I = V.cross(D, F);                          // back of the hand, along it, towards the first finger
    const mean = FIN.reduce((s, f) => V.add(s, J[f][0], 0.25), [0, 0, 0]), tilt = 13 * D2R, A = V.unit(V.add(V.add([0, 0, 0], I, Math.cos(tilt)), F, Math.sin(tilt))), G = V.unit(V.cross(A, D));  // the bar crosses the palm a little aslant
    const C = V.add(V.add(mean, D, -(r + 0.0135 + skin)), F, 0.004), off = p => { const q = V.sub(p, C), a = V.dot(q, A); return V.len(V.add(q, A, -a)); }, gap = (p, q) => { let m = 1; for (let i = 0; i <= 4; i++) m = Math.min(m, off(V.add(p, V.sub(q, p), i / 4))); return m; };
    const out = { C, A, D, G, F, I, fingers: {}, thumb: null };
    FIN.forEach((f, n) => {
      const P = J[f], seg = [0, 1, 2].map(i => V.sub(P[i + 1], P[i])), ax = V.unit(V.cross(D, V.unit(seg[0]))), fat = [0.0092, 0.0082, 0.0074].map(x => x * [1, 1.02, 0.97, 0.86][n] + skin), most = [82, 104, 72], bend = [0, 0, 0]; let at = P[0], sum = 0;
      for (let i = 0; i < 3; i++) { let t = i === 0 ? -6 : 0; for (; t < most[i]; t += 1) { const e = V.add(at, V.turn(seg[i], ax, (sum + t) * D2R)); if (gap(V.add(at, V.sub(e, at), 0.35), e) <= r + fat[i]) { t -= 1; break; } } bend[i] = Math.max(i ? 4 : -6, t); sum += bend[i]; at = V.add(at, V.turn(seg[i], ax, sum * D2R)); }
      out.fingers[f] = { ax, bend, tip: at, miss: off(at) - r };
    });
    // the thumb: its root is swung across the palm, then its two joints bent, to lie along the near side of the bar, pad down
    const P = J.thumb, seg = [0, 1, 2].map(i => V.sub(P[i + 1], P[i])), nail0 = V.unit(NAIL), flex0 = V.unit(V.cross(nail0, V.unit(seg[2]))), fat = [0.0125, 0.0105, 0.0092].map(x => x + skin), side = V.unit(V.add(V.add([0, 0, 0], G, -0.86), D, -0.52)), goal = V.add(V.add(C, A, 0.056), side, r + 0.0092 + skin);
    const pose = q => { let s = seg, nl = nail0, fx = flex0; const go = (k, t, from) => { s = s.map((v, i) => i >= from ? V.turn(v, k, t) : v); nl = V.turn(nl, k, t); fx = V.turn(fx, k, t); }; go(F, q[0], 0); go(D, q[1], 0); go(V.unit(s[0]), q[2], 0); go(fx, q[3], 1); go(fx, q[4], 2); const a = P[0], b = V.add(a, s[0]), c = V.add(b, s[1]), e = V.add(c, s[2]); return { p: [a, b, c, e], nl }; };
    const lim = [[-1.0, 1.1], [-0.7, 0.8], [-0.7, 0.9], [-0.15, 0.95], [-0.2, 1.1]], cost = q => { const { p, nl } = pose(q); let k = V.len(V.sub(p[3], goal)) ** 2 * 5e3; for (let i = 0; i < 3; i++) { const g = gap(V.add(p[i], V.sub(p[i + 1], p[i]), i ? 0 : 0.6), p[i + 1]) - r - fat[i]; if (g < 0) k += g * g * 6e4; } k += (1 - V.dot(nl, side)) * 0.35; q.forEach((v, i) => { k += v * v * 0.05; const o = v < lim[i][0] ? lim[i][0] - v : v > lim[i][1] ? v - lim[i][1] : 0; k += o * o * 60; }); return k; };
    let q = [0.3, 0, 0.1, 0.2, 0.3], k = cost(q); for (let step = 0.35; step > 0.004; step *= 0.72) for (let again = 0; again < 4; again++) for (let i = 0; i < 5; i++) for (const s of [-step, step]) { const t = q.slice(); t[i] += s; const c = cost(t); if (c < k) { k = c; q = t; } }
    out.thumb = { q, nail: nail0, flex: flex0, ...pose(q), miss: V.len(V.sub(pose(q).p[3], goal)) }; return out;
  }

  function load(T, assets) {
    return coming ||= (async () => {
      const [{ GLTFLoader }, SK] = await Promise.all([import(assets + '/vendor/three/examples/jsm/loaders/GLTFLoader.js'), import(assets + '/vendor/three/examples/jsm/utils/SkeletonUtils.js')]), tex = new T.TextureLoader(), pic = (n, colour) => tex.loadAsync(`${assets}/real/${n}.webp`).then(t => { t.flipY = false; t.anisotropy = 4; if (colour) t.colorSpace = T.SRGBColorSpace; return t; });
      const [g, glove, gloveN, skin, skinN, skinR] = await Promise.all([new GLTFLoader().loadAsync(assets + '/real/hand.glb'), pic('hand-glove'), pic('hand-glove-n'), pic('hand-skin', true), pic('hand-skin-n'), pic('hand-skin-r')]);
      g.scene.updateMatrixWorld(true); const at = {}, rest = {}; g.scene.traverse(n => { if (n.isBone) { at[n.name] = new T.Vector3().setFromMatrixPosition(n.matrixWorld); rest[n.name] = n.matrixWorld.clone(); } });
      // where the last joint of each finger ends: the furthest point of the skin that moves with it
      const J = { hand: at.hand_r.toArray(), arm: at.lowerarm_r.toArray() }, bare = g.scene.getObjectByName('bare'), mesh = bare.isSkinnedMesh ? bare : bare.children.find(c => c.isSkinnedMesh), B = mesh.skeleton.bones, p = new T.Vector3(), sk = mesh.geometry.attributes.skinIndex, sw = mesh.geometry.attributes.skinWeight;
      for (const f of ['thumb', ...FIN]) { const a = at[f + '_02_r'], b = at[f + '_03_r'], d = new T.Vector3().subVectors(b, a).normalize(), id = B.findIndex(x => x.name === f + '_03_r'); let far = 0; for (let i = 0; i < sk.count; i++) for (let j = 0; j < 4; j++) if (sk.getComponent(i, j) === id && sw.getComponent(i, j) > 0.7) { mesh.getVertexPosition ? p.fromBufferAttribute(mesh.geometry.attributes.position, i).applyMatrix4(mesh.matrixWorld) : 0; far = Math.max(far, p.sub(b).dot(d)); } const tip = b.clone().addScaledVector(d, clamp(far - 0.006, 0.012, 0.03)); J[f] = [at[f + '_01_r'], a, b, tip].map(v => v.toArray()); }
      return kit = { scene: g.scene, SK, J, rest, pics: { glove, gloveN, skin, skinN, skinR } };
    })().catch(e => { coming = null; throw e; });
  }

  // three colours by the picture's three marks: the glove's own, the panel on its back, and the padding and strap
  function gloveMat(T, c) { const m = new T.MeshStandardMaterial({ color: c[0], normalMap: kit.pics.gloveN, normalScale: new T.Vector2(1.15, 1.15), roughness: 0.74, envMapIntensity: 0.8 }), u = { fbMask: { value: kit.pics.glove }, fbTwo: { value: new T.Color(c[1]) }, fbThree: { value: new T.Color(c[2]) } };
    m.onBeforeCompile = s => { Object.assign(s.uniforms, u); s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D fbMask;uniform vec3 fbTwo,fbThree;').replace('#include <map_fragment>', 'vec3 fbM=texture2D(fbMask,vNormalMapUv).rgb;diffuseColor.rgb=mix(mix(diffuseColor.rgb,fbTwo,fbM.g),fbThree,fbM.b)*fbM.r;').replace('#include <roughnessmap_fragment>', 'float roughnessFactor=mix(mix(roughness,.62,fbM.g),.46,fbM.b);'); }; return m; }
  function skinMat(T) { const m = new T.MeshStandardMaterial({ map: kit.pics.skin, normalMap: kit.pics.skinN, normalScale: new T.Vector2(0.8, 0.8), roughnessMap: kit.pics.skinR, roughness: 1, envMapIntensity: 0.75 });
    // light goes a little way into skin and comes out red: the edge of the shade is warm
    m.onBeforeCompile = s => { s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', 'float fbL=dot(reflectedLight.directDiffuse,vec3(.33));float fbE=1.-saturate(dot(normal,normalize(vViewPosition)));outgoingLight+=diffuseColor.rgb*vec3(.30,.07,.03)*(fbE*fbE*.35+smoothstep(.0,.12,fbL)*(1.-smoothstep(.12,.45,fbL))*.22);\n#include <opaque_fragment>'); }; return m; }

  function hold(T, o) {
    const { SK, J, rest } = kit, skin = o.kind === 'glove' ? 0.0016 : 0, key = `${o.r.toFixed(4)}:${skin}`; if (!grips.has(key)) grips.set(key, close(J, o.r, skin)); const g = grips.get(key), fig = SK.clone(kit.scene), bones = {}, v3 = a => new T.Vector3(...a);
    fig.traverse(n => { if (n.isBone) bones[n.name] = n; if (n.isSkinnedMesh) { n.frustumCulled = false; n.userData.still = true; const name = n.name || n.parent.name; n.visible = name === 'sleeve' || name === o.kind; n.material = name === 'sleeve' ? o.sleeve : name === 'glove' ? gloveMat(T, o.colours) : skinMat(T); if (!n.visible) n.userData.never = true; } });
    for (const n of [...fig.children]) if (n.isSkinnedMesh && n.userData.never) fig.remove(n); { const dead = []; fig.traverse(n => { if (n.userData.never) dead.push(n); }); for (const n of dead) n.parent.remove(n); }
    // from where it rests to the bar: y along the bar, the back of the hand outwards
    const a = o.at ?? 0.95, to = new T.Matrix4().makeBasis(new T.Vector3(0, 1, 0), new T.Vector3(Math.cos(a), 0, Math.sin(a)), new T.Vector3(0, 1, 0).cross(new T.Vector3(Math.cos(a), 0, Math.sin(a)))), from = new T.Matrix4().makeBasis(v3(g.A), v3(g.D), v3(V.cross(g.A, g.D))).setPosition(v3(g.C)), lay = to.multiply(from.invert());
    const root = new T.Group(), turned = new T.Group(); root.add(turned); turned.scale.x = o.side; fig.matrixAutoUpdate = false; fig.matrix.copy(lay); turned.add(fig); root.userData.still = true;
    // the bones are set from how far each has turned about axes fixed in the hand: R(world at rest) → local
    const Q = {}, want = {}, q0 = new T.Quaternion(), q1 = new T.Quaternion(), M = new T.Matrix4(), N = new T.Matrix4(), I = new T.Matrix4(), one = new T.Vector3(1, 1, 1); for (const k of Object.keys(bones)) { Q[k] = new T.Quaternion(); want[k] = new T.Matrix4(); }
    const base = {}; for (const [k, b] of Object.entries(bones)) base[k] = { pos: new T.Vector3().setFromMatrixPosition(rest[k]), rot: new T.Quaternion().setFromRotationMatrix(M.extractRotation(rest[k])), up: b.parent && b.parent.isBone ? b.parent.name : null };
    const order = ['lowerarm_r', 'hand_r', ...['thumb', ...FIN].flatMap(f => [1, 2, 3].map(i => `${f}_0${i}_r`))], armRoot = bones.lowerarm_r.parent, bendArm = new T.Quaternion(), tmp = new T.Vector3(), tmp2 = new T.Vector3(), rel = new T.Vector3();
    const set = extra => { // extra: { finger: [three more degrees], thumb: [...] }
      for (const f of FIN) { const G = g.fingers[f], ax = v3(G.ax); let s = 0; for (let i = 0; i < 3; i++) { s += G.bend[i] + (extra[f] ? extra[f][i] : 0); Q[`${f}_0${i + 1}_r`].setFromAxisAngle(ax, s * D2R); } }
      { const t = g.thumb, e = extra.thumb || [0, 0, 0, 0, 0], q = t.q.map((v, i) => v + e[i]), R = new T.Quaternion().setFromAxisAngle(v3(g.F), q[0]); q0.setFromAxisAngle(v3(g.D), q[1]); R.premultiply(q0); let s0 = v3(V.sub(J.thumb[1], J.thumb[0])).normalize().applyQuaternion(R); q0.setFromAxisAngle(s0, q[2]); R.premultiply(q0); Q.thumb_01_r.copy(R); const fx = v3(t.flex).applyQuaternion(R); q0.setFromAxisAngle(fx, q[3]); Q.thumb_02_r.copy(R).premultiply(q0); q0.setFromAxisAngle(fx, q[3] + q[4]); Q.thumb_03_r.copy(R).premultiply(q0); }
      Q.hand_r.identity(); Q.lowerarm_r.copy(bendArm);
      const place = {}; place.hand_r = base.hand_r.pos; place.lowerarm_r = tmp.copy(base.lowerarm_r.pos).sub(base.hand_r.pos).applyQuaternion(bendArm).add(base.hand_r.pos).clone();
      for (const k of order) { const b = base[k]; if (!place[k]) { const up = b.up; place[k] = tmp2.copy(b.pos).sub(base[up].pos).applyQuaternion(Q[up]).add(place[up]).clone(); } want[k].compose(place[k], q1.copy(Q[k]).multiply(b.rot), one); }
      I.copy(rest.lowerarm_r).multiply(M.copy(bones.lowerarm_r.userData.rest ||= bones.lowerarm_r.matrix.clone()).invert());                         // what the arm hangs from, at rest
      for (const k of order) { const up = base[k].up; N.copy(up ? want[up] : I).invert().multiply(want[k]); N.decompose(bones[k].position, bones[k].quaternion, bones[k].scale); }
    };
    // small life in the fingers: they press as the wheel loads up, the first two pull a paddle or a lever, the thumb shifts
    let clock = Math.random() * 9, pull = 0, was = null, press = 0; const now = { index: [0, 0, 0], middle: [0, 0, 0], ring: [0, 0, 0], pinky: [0, 0, 0], thumb: [0, 0, 0, 0, 0] }; set(now); void armRoot;
    const elbow = new T.Vector3(), axis = v3(V.unit(V.sub(J.arm, J.hand)));
    return { root, bones, grip: g,
      reach(world) { fig.updateWorldMatrix(true, false); elbow.copy(world).applyMatrix4(M.copy(fig.matrixWorld).invert()); rel.copy(elbow).sub(base.hand_r.pos).normalize(); bendArm.setFromUnitVectors(axis, rel); const w = 2 * Math.acos(clamp(Math.abs(bendArm.w), 0, 1)); if (w > 1.15) bendArm.slerp(q0.identity(), 1 - 1.15 / w); set(now); },
      move(dt, s) { clock += dt; const up = o.side > 0; if (was !== null && s.gear !== was && Number(s.gear) && Number(was) && (Number(s.gear) > Number(was)) === up) pull = 1; was = s.gear; pull = Math.max(0, pull - dt * 5.5); const brake = o.bars && up ? clamp(s.brk || 0, 0, 1) : 0, p = Math.sin(Math.min(1, pull) * Math.PI), load = clamp(Math.abs(s.wheel || 0) * 0.8 + (s.slide || 0) * 0.5, 0, 1); press += (load - press) * Math.min(1, dt * 6);
        const w = k => Math.sin(clock * (0.6 + k * 0.13) + k * 2.1) * 1.2, open = o.bars ? 0 : p * 26; FIN.forEach((f, k) => { const b = brake * (k < 2 ? 1 : 0), lift = k < 2 && !o.bars ? open * (k ? 0.75 : 1) : 0; now[f][0] = -lift * 0.7 - b * 16 + press * 2.5 + w(k); now[f][1] = -lift * 0.9 - b * 24 + press * 3 + w(k + 1); now[f][2] = lift * 0.2 - b * 14 + press * 4; }); now.thumb[3] = press * 0.05 + w(5) * 0.012; now.thumb[4] = press * 0.07 + w(6) * 0.014; now.thumb[1] = w(7) * 0.01; } };
  }

  window.FBHands = { load, hold, close, get ready() { return Boolean(kit); } };
})();
