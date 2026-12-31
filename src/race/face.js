/* City Circuit: faces that are alive (docs/race.md, "Faces").
 *
 * A person's model comes with a few shapes their face can take (scripts/race/skater/head.py): open, wide and round for talking, blink, smile, and the brows up
 * and down. This mixes them, a little at a time, as a face does: it blinks, its eyes move before its head and settle on whoever it is talking to, its
 * mouth follows the sound of its own voice, and it is never quite still. The eyes are made here: a wet ball with an iris that catches the light, in the
 * shade of its lid. And skin is not paint: light goes a little way in and comes out red.
 *
 *   FBFace.give(T, root, bones) → { update(dt, { at, loud, shape, mood, brow, still }) } | null
 *     at: what they are looking at, in the world ([x, y, z]), or nothing; loud: how loud they are now, 0 to 1; shape: [wide, round]; mood: 'warm' | 'laugh' | 'cross' | 'sad'
 *   FBFace.skin(material)         light under the skin, and the shine on it
 */
(function () {
  'use strict';
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), ease = (dt, k) => 1 - Math.exp(-dt * k);
  const EASY = { nia: 0.42, tasha: 0.40, rosa: 0.36, skater: 0.18 }; // how far shut an eye is when nothing is the matter, for those whose are cut wider or narrower than most (0.30)
  const MOOD = { warm: { smile: 0.42, up: 0.12 }, laugh: { smile: 1, up: 0.25, open: 0.16 }, cross: { down: 0.85, smile: -0.1 }, sad: { up: 0.5, down: 0.2 }, wary: { down: 0.45 }, rest: { smile: 0.08 } };

  // ---------- skin ----------
  // the light that falls on it wraps a little round into the shade, red furthest; the oil on it shines more at a glancing angle, and breaks up on its pores
  function skin(m) {
    if (m.userData.fbSkin) return m; m.userData.fbSkin = true; m.roughness = Math.min(m.roughness, 0.56); m.envMapIntensity = 0.75; const was = m.onBeforeCompile, key = m.customProgramCacheKey ? m.customProgramCacheKey.call(m) : '';
    m.onBeforeCompile = function (sh, r) { if (was) was.call(this, sh, r);
      sh.fragmentShader = sh.fragmentShader.replace('#include <lights_physical_pars_fragment>', T_LIGHTS)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
          { vec2 q = vMapUv * 900.0; float h = fract(sin(dot(floor(q), vec2(12.9898, 78.233))) * 43758.5453), px = max(fwidth(q.x), fwidth(q.y)); roughnessFactor *= 0.92 + 0.26 * mix(h, 0.5, smoothstep(0.4, 1.6, px)); }`); };
    m.customProgramCacheKey = () => key + '|skin'; m.needsUpdate = true; return m;
  }
  // three.js's own lighting, with the one line changed that says how much light a surface turned away from the lamp takes
  let T_LIGHTS = '#include <lights_physical_pars_fragment>';
  function learn(T) { const c = T.ShaderChunk.lights_physical_pars_fragment, line = 'reflectedLight.directDiffuse += irradiance * diffuseBRDF'; if (T_LIGHTS.length > 60 || !c.includes(line)) return;
    T_LIGHTS = c.replace(line, 'const vec3 fbIn3 = vec3( 0.34, 0.13, 0.08 ); reflectedLight.directDiffuse += max( vec3( 0.0 ), ( dot( geometryNormal, directLight.direction ) + fbIn3 ) / ( 1.0 + fbIn3 ) ) * directLight.color * diffuseBRDF'); }

  // ---------- eyes ----------
  const EYE = { vert: 'varying vec3 vEye;\n', frag: `varying vec3 vEye; uniform vec3 uGaze, uIris; uniform float uLid;
      float eh(float n){ return fract(sin(n * 91.3458) * 47453.5453); } float en(float x){ float i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(eh(i), eh(i + 1.0), f); }` };
  // z: the way the head faces, y: up. The white is never white, the iris is rays round a dark hole with a darker rim, and the lid's shade lies over the top of both
  const LOOK = `{ vec3 d = normalize(vEye); float c = clamp(dot(d, uGaze), -1.0, 1.0), a = acos(c); vec3 up = normalize(vec3(0.0, 1.0, 0.0) - uGaze * uGaze.y), rt = cross(up, uGaze); float t = atan(dot(d, up), dot(d, rt)), px = max(fwidth(a), 0.004);
        float ray = 0.55 * en(t * 13.0 + 40.0) + 0.45 * en(t * 31.0 + 90.0 + a * 6.0); vec3 iris = uIris * (0.55 + 0.95 * ray) * mix(1.45, 0.75, smoothstep(0.20, 0.44, a)); iris = mix(iris, uIris * 0.25, smoothstep(0.40, 0.475, a)); iris = mix(vec3(0.004), iris, smoothstep(0.175 - px, 0.175 + px, a));
        vec3 white = mix(vec3(0.54, 0.50, 0.465), vec3(0.46, 0.31, 0.27), smoothstep(0.75, 1.35, a)); white *= 1.0 - 0.06 * en(t * 9.0 + a * 14.0); vec3 col = mix(iris, white, smoothstep(0.475 - px - 0.02, 0.475 + px + 0.02, a));
        float shade = smoothstep(0.50, -0.06, d.y + uLid) * mix(1.0, 0.70, smoothstep(0.10, 0.60, -d.y)) * mix(1.0, 0.42, smoothstep(0.30, 0.90, abs(d.x))); diffuseColor.rgb = col * (0.14 + 0.86 * shade); fbIn = 1.0 - smoothstep(0.44, 0.50, a); }`;
  // the light in it: a window high to one side, mirrored in the wet of the eye. An eye with no light in it is a dead one, whatever the sky is doing
  const GLINT = `if (normalize(vEye).y < 0.30) { vec3 v = normalize(vViewPosition), rr = reflect(-v, normalize(vNormal)); vec3 to = normalize(vec3(0.42, 0.62, 0.66)); float g = smoothstep(0.962, 0.985, dot(rr, to)) + 0.35 * smoothstep(0.975, 0.99, dot(rr, normalize(vec3(-0.45, 0.30, 0.84)))); outgoingLight += vec3(1.0, 0.98, 0.94) * g * (0.20 + 0.9 * dot(uFbSky, vec3(0.333))); }`;
  const BROWN = [[0.105, 0.050, 0.022], [0.070, 0.032, 0.016], [0.150, 0.082, 0.036], [0.085, 0.120, 0.075], [0.085, 0.118, 0.140]]; let ball = null, many = 0;
  const IRIS = { lou: 4, rosa: 2, sal: 4, nia: 0, tasha: 1, dre: 1, mari: 2, june: 1, wes: 1, theo: 0, skater: 3 }; // whose eyes are which
  function eyeMat(T, tone) { const m = new T.MeshStandardMaterial({ color: 0xffffff, roughness: 0.12, metalness: 0, envMapIntensity: 0.9 }), U = { uGaze: { value: new T.Vector3(0, 0, 1) }, uIris: { value: new T.Vector3(...tone) }, uLid: { value: 0 }, uFbSky: { value: new T.Vector3(1, 1, 1) } }; m.name = 'eye'; m.userData.U = U;
    m.onBeforeCompile = sh => { Object.assign(sh.uniforms, U); sh.vertexShader = EYE.vert + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvEye = position;'); sh.fragmentShader = EYE.frag + '\nuniform vec3 uFbSky; float fbIn;\n' + sh.fragmentShader.replace('#include <map_fragment>', LOOK).replace('#include <opaque_fragment>', GLINT + '\n#include <opaque_fragment>'); }; m.customProgramCacheKey = () => 'fb-eye'; return m; }

  // teeth: one soft row in the shade of the lips. Drawn as they were pictured, white with a black line between each, they are a comb
  function teeth(m) { if (m.userData.fbTeeth) return; m.userData.fbTeeth = true; m.onBeforeCompile = sh => { sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
      { vec3 c = diffuseColor.rgb; float gum = smoothstep(1.35, 2.1, (c.r + 0.02) / (c.g + 0.02)); diffuseColor.rgb = mix(mix(c, vec3(0.50, 0.44, 0.36), 0.80) * 0.52, c * 0.36, gum); }`).replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(mix(normal, normalize(vViewPosition), 0.72));'); }; m.customProgramCacheKey = () => 'fb-teeth'; m.needsUpdate = true; }

  function give(T, sc, B, o = {}) {
    learn(T); const V = () => new T.Vector3(), masks = []; let old = null; if (!B.head) return null;
    sc.traverse(n => { if (!n.isMesh) return; const k = n.material.name; if (n.morphTargetInfluences && n.morphTargetInfluences.length) masks.push(n); if (k === 'eyes' && !old) old = n; if (k === 'skin' || k === 'face') skin(n.material); if (k === 'lashes' || k === 'hair') { n.material.side = T.DoubleSide; n.material.transparent = false; n.material.alphaTest = k === 'hair' ? 0.40 : 0.30; n.material.alphaToCoverage = true; n.material.depthWrite = true; n.castShadow = k === 'hair'; } if (k === 'teeth') { n.material.roughness = 0.42; n.material.envMapIntensity = 0.16; n.castShadow = false; n.receiveShadow = true; teeth(n.material); } });
    if (!old && !masks.length) return null;
    // the model's own eyes say where they are and how big; ours are put in their place, on the head, looking the way it faces
    const eyes = []; if (old) { sc.updateWorldMatrix(true, false); sc.updateMatrixWorld(true); const p = V(), side = [[], []], n = old.geometry.attributes.position.count, inv = B.head.matrixWorld.clone().invert(); for (let i = 0; i < n; i++) { old.getVertexPosition(i, p); old.localToWorld(p); side[p.x > 0 ? 0 : 1].push(p.clone()); }
      const mid = V(); for (const s of side) for (const q of s) mid.add(q); mid.multiplyScalar(1 / n); { const L = [], R = [], axis = V().set(1, 0, 0); /* which way is across: the way the two balls lie apart */ let best = 0; for (const ax of [V().set(1, 0, 0), V().set(0, 1, 0), V().set(0, 0, 1)]) { let v = 0; for (const s of side) for (const q of s) v += (q.dot(ax) - mid.dot(ax)) ** 2; if (v > best) { best = v; axis.copy(ax); } } for (const s of side) for (const q of s) (q.dot(axis) > mid.dot(axis) ? L : R).push(q); side[0] = L; side[1] = R; }
      ball ||= new T.SphereGeometry(1, 28, 20); const tone = BROWN[IRIS[o.who] ?? many++ % 3], m = eyeMat(T, tone), q = new T.Quaternion(), fwd = V(), up = V();
      for (const s of side) { if (!s.length) continue; const lo = V().setScalar(1e9), hi = V().setScalar(-1e9); for (const v of s) { lo.min(v); hi.max(v); } const c = lo.clone().add(hi).multiplyScalar(0.5), R = Math.max(hi.x - lo.x, hi.y - lo.y, hi.z - lo.z) / 2 * 0.985, e = new T.Mesh(ball, m); e.position.copy(c).applyMatrix4(inv); e.scale.setScalar(R * 0.985 / B.head.getWorldScale(V()).x); e.castShadow = false; e.receiveShadow = true; e.frustumCulled = false; e.userData.c = c; B.head.add(e); eyes.push(e); }
      // the head's own frame, as it was made to stand: across from one eye to the other, up the world, and forward out of the face
      const world = sc.getWorldQuaternion(new T.Quaternion()); up.set(0, 1, 0).applyQuaternion(world); const across = V().subVectors(eyes[0].userData.c, eyes[1].userData.c).normalize(); fwd.crossVectors(across, up).normalize(); const headAt = B.head.getWorldPosition(V()); if (fwd.dot(V().subVectors(mid, headAt)) < 0) { fwd.negate(); across.negate(); } const basis = new T.Matrix4().makeBasis(across, up, fwd); q.setFromRotationMatrix(basis); const inHead = B.head.getWorldQuaternion(new T.Quaternion()).invert().multiply(q); for (const e of eyes) e.quaternion.copy(inHead); old.visible = false; }
    const U = eyes.length ? eyes[0].material.userData.U : null, S = {}, now = {}, set = (k, v) => { for (const m of masks) { const i = m.morphTargetDictionary[k]; if (i != null) m.morphTargetInfluences[i] = v; } }; for (const k of ['open', 'wide', 'round', 'smile', 'up', 'down', 'blink']) S[k] = 0;
    const easy = EASY[o.who] ?? 0.30; let t = Math.random() * 9, blink = 1 + Math.random() * 3, shut = 0, dart = 0, dx = 0, dy = 0, gx = 0, gy = 0, wx = 0, wy = 0, beat = 0; const p = V(), inv = new T.Quaternion();
    function update(dt, s = {}) {
      t += dt; const M = MOOD[s.mood] || MOOD.rest, loud = clamp(s.loud || 0, 0, 1), sh = s.shape || [0, 0];
      // blinks: every few seconds, sometimes two together, and when the eyes go a long way
      if ((blink -= dt) <= 0) { shut = 1e-3; blink = Math.random() < 0.16 ? 0.28 : 1.8 + Math.random() * 3.6; } if (shut > 0) { shut += dt; if (shut > 0.24) shut = 0; } const lid = shut > 0 ? (shut < 0.07 ? shut / 0.07 : shut < 0.11 ? 1 : 1 - (shut - 0.11) / 0.13) : 0;
      // the mouth: how far open is how loud; what shape, the sound of it. A word is over in a tenth of a second, so it follows fast
      const f = s.face, goal = f || { open: loud * (1 - 0.35 * sh[0]) + (M.open || 0), wide: loud * sh[0] * 0.9, round: loud * sh[1] * 0.9, smile: Math.max(0, (M.smile || 0) * (1 - loud * 0.45)), up: (M.up || 0) + 0.10 * Math.max(0, Math.sin(t * 0.7) * Math.sin(t * 0.31)) + (loud > 0.5 ? beat : 0), down: M.down || 0 }; beat += ((loud > 0.55 ? 0.35 : 0) - beat) * ease(dt, 5);
      for (const k in S) { if (k === 'blink') continue; const g = clamp(goal[k] || 0, 0, 1.2), fast = k === 'open' || k === 'wide' || k === 'round' ? 26 : 5; S[k] += (g - S[k]) * (f ? 1 : ease(dt, fast)); if (now[k] !== S[k]) set(k, now[k] = S[k]); } S.blink = f ? f.blink || 0 : Math.max(lid, clamp(easy + (M.smile || 0) * 0.16 - (M.up || 0) * 0.12 - gy * 0.35, 0, 0.55)); /* a lid at rest sits over the top of the iris, comes down with the eye, and narrows in a smile */ if (now.blink !== S.blink) set('blink', now.blink = S.blink);
      if (!U) return;
      // the eyes: on what they are looking at if they can turn that far, else ahead; and never fixed, they step about it several times a second
      if ((dart -= dt) <= 0) { dart = 0.35 + Math.random() * (s.at ? 1.6 : 2.4); const k = s.at ? 0.045 : 0.16; dx = (Math.random() - 0.5) * 2 * k; dy = (Math.random() - 0.5) * 1.2 * k; } wx = dx; wy = dy;
      if (s.at) { p.set(...s.at); eyes[0].parent.worldToLocal(p); p.sub(eyes[0].position).applyQuaternion(inv.copy(eyes[0].quaternion).invert()).normalize(); if (p.z > 0.55) { wx += clamp(Math.asin(clamp(p.x, -1, 1)), -0.52, 0.52); wy += clamp(Math.asin(clamp(p.y, -1, 1)), -0.32, 0.26); } }
      const k = ease(dt, 34); gx += (wx - gx) * k; gy += (wy - gy) * k; U.uGaze.value.set(Math.sin(gx) * Math.cos(gy), Math.sin(gy), Math.cos(gx) * Math.cos(gy)); U.uLid.value = -0.10 * S.up + 0.16 * S.smile + 0.10 * S.down - gy * 0.35;
    }
    return { update, eyes, masks, get now() { return { ...S, gaze: [gx, gy] }; }, light(c) { if (U) U.uFbSky.value.setScalar(c); } };
  }
  // ---------- the people on the street ----------
  // One picture and one drawing for the whole of them (crowd.js), so what is skin and what is an eye is told by where on the picture it is: the front of
  // the face top right, the rest of the skin below it, the eyes beside that. Their eyes shine, blink, and their skin takes the light as skin does.
  const SEEN = `float fbSkin = step(0.5, vMapUv.x) * max(step(vMapUv.y, 0.5), step(vMapUv.y, 0.75) * step(vMapUv.x, 0.75)), fbEye = step(0.75, vMapUv.x) * step(0.5, vMapUv.y) * step(vMapUv.y, 0.75);`;
  function passer(T, mat, x = {}) { learn(T); const lid = x.lid || [0.45, 0.30, 0.22], U = { uFbNow: x.now || { value: 0 }, uFbLid: { value: new T.Vector3(...lid) } }, was = mat.onBeforeCompile, key = mat.customProgramCacheKey ? mat.customProgramCacheKey.call(mat) : '';
    mat.onBeforeCompile = function (sh, r) { if (was) was.call(this, sh, r); Object.assign(sh.uniforms, U);
      sh.vertexShader = 'uniform float uFbNow; varying float vFbShut;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
          float fbId = float(gl_InstanceID) * 1.618;
        #else
          float fbId = 0.3;
        #endif
        vFbShut = step(0.965, fract(uFbNow * (0.21 + 0.06 * fract(fbId * 3.7)) + fbId));`);
      sh.fragmentShader = 'varying float vFbShut; uniform vec3 uFbLid;\n' + sh.fragmentShader.replace('#include <lights_physical_pars_fragment>', T_LIGHTS).replace('#include <map_fragment>', '#include <map_fragment>\n' + SEEN + ' diffuseColor.rgb *= mix(vec3(1.0), vec3(0.86, 0.75, 0.68), fbSkin); if (fbEye > 0.5) diffuseColor.rgb = vFbShut > 0.5 ? uFbLid : diffuseColor.rgb * 0.66;')
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.55, fbSkin); if (fbEye > 0.5 && vFbShut < 0.5) roughnessFactor = 0.10;')
        .replace('#include <opaque_fragment>', `if (fbEye > 0.5 && vFbShut < 0.5) { vec3 v = normalize(vViewPosition), rr = reflect(-v, normalize(vNormal)); outgoingLight += vec3(1.0, 0.98, 0.94) * smoothstep(0.90, 0.97, dot(rr, normalize(vec3(0.30, 0.52, 0.80)))) * 0.55; }
          #include <opaque_fragment>`); };
    mat.customProgramCacheKey = () => key + '|passer'; mat.needsUpdate = true; return mat; }
  window.FBFace = { give, skin, passer, MOOD };
})();
