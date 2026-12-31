/* City Circuit: crashes, as they are seen (docs/race.md, "Crashes and damage"). How hard a knock is, and what it does to the driving, is in game.js.
 *
 * A car is bent where it is hit. The skin near the knock is pushed in and crumpled, and stays that way; the paint there is scraped back to metal; a
 * lamp in the middle of it goes out and glass goes white with cracks. What stands proud (wings, mirrors, the splitter) first hangs loose, then
 * comes off and tumbles down the road behind the car, among smaller pieces that stay where they fall.
 *
 *   const W = FBCrash.wrap(T, materials)          before a car is first drawn: teaches its paint to show scrapes
 *   W.fit(body, loose) → hit(at, way, force)      at: [ahead, left, up] on the car; way: the push, the same axes; force 0..1 → { fell: [parts] }
 *   FBCrash.debris(T, scene, ground(x, y)) → { burst, toss, update, clear }
 */
(function () {
  'use strict';
  const HITS = 8, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), GIVE = 0.34; // GIVE: the furthest any of the skin is pushed, in metres
  const noise = (x, y, z) => { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return s - Math.floor(s); };

  const SCAR = `varying vec3 vScar; uniform vec4 uHit[${HITS}]; uniform float uHurt; float fbScar, fbBare;
    float scH(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float scN(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(scH(i), scH(i + vec2(1.0, 0.0)), f.x), mix(scH(i + vec2(0.0, 1.0)), scH(i + vec2(1.0, 1.0)), f.x), f.y); }
    `;
  const WEAR = `fbScar = 0.0; fbBare = 0.0;
    if (uHurt > 0.0) { vec3 q = vScar; for (int i = 0; i < ${HITS}; i++) { vec4 h = uHit[i]; if (h.w > 0.0) fbScar = max(fbScar, h.w * smoothstep(1.0, 0.1, distance(q, h.xyz) / (0.30 + h.w * 0.95))); }
      if (fbScar > 0.01) { float along = scN(vec2(q.x * 2.6 + q.y * 1.7, q.z * 88.0 + q.y * 41.0)), chip = scN(vec2(q.x * 31.0 + q.y * 17.0, q.z * 33.0 - q.y * 23.0)), big = scN(vec2(q.x * 7.0 + q.y * 5.0, q.z * 8.0));
        fbBare = smoothstep(0.98 - fbScar * 0.62, 1.10 - fbScar * 0.56, along * 0.62 + chip * 0.30 + big * 0.22);
        #ifdef FB_ROAD
        // glass near the knock: white cracks running out from it
        if (fbM.r > 0.4) { vec3 c = q; float w = 1.0; for (int i = 0; i < ${HITS}; i++) if (uHit[i].w > 0.0 && distance(q, uHit[i].xyz) < distance(q, c) + 9.0 * w) { c = uHit[i].xyz; w = 0.0; } vec3 d = q - c; float a = atan(d.z + d.x * 0.6, d.y + d.x * 0.35), r = length(d), web = abs(fract(a * 2.4 + scN(vec2(a * 3.0, r * 5.0)) * 0.5) - 0.5), ring = abs(fract(r * 5.5 + scN(vec2(a * 5.0, 1.0)) * 0.8) - 0.5); fbBare = smoothstep(0.06, 0.0, min(web * (0.5 + r), ring * 0.8)) * smoothstep(0.05, 0.3, fbScar); fbM.r *= 1.0 - fbBare; }
        fbM.gb *= 1.0 - smoothstep(0.22, 0.42, fbScar);
        #endif
        diffuseColor.rgb = mix(diffuseColor.rgb * (1.0 - 0.45 * fbScar * chip), mix(vec3(0.46, 0.46, 0.47), vec3(0.17, 0.165, 0.16), big), fbBare * 0.9); } }`;

  function wrap(T, mats) {
    const hits = Array.from({ length: HITS }, () => new T.Vector4(0, 0, 0, 0)), uHurt = { value: 0 }, uHit = { value: hits };
    for (const mat of new Set(mats)) { if (!mat || mat.userData.scar) continue; mat.userData.scar = true; mat.defines = { ...mat.defines, FB_REST: '' }; if (mat.userData.own) mat.defines.FB_ROAD = '';
      const was = mat.onBeforeCompile, key = mat.customProgramCacheKey ? mat.customProgramCacheKey.call(mat) : '';
      mat.onBeforeCompile = function (sh, r) { if (was) was.call(this, sh, r); sh.uniforms.uHit = uHit; sh.uniforms.uHurt = uHurt; if (!/attribute vec3 rest/.test(sh.vertexShader)) sh.vertexShader = 'attribute vec3 rest;\n' + sh.vertexShader;
        sh.vertexShader = 'varying vec3 vScar;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvScar = rest;');
        sh.fragmentShader = SCAR + sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n' + WEAR).replace('#include <lights_physical_fragment>', 'roughnessFactor = mix(roughnessFactor, 0.62, fbBare * 0.9 + fbScar * 0.2); metalnessFactor = mix(metalnessFactor, 0.55, fbBare);\n#include <lights_physical_fragment>'); };
      mat.customProgramCacheKey = () => key + '|scar'; }

    // Every mesh keeps where its skin was when the car was new (`rest`), so the paint stays on the panel as the panel moves
    const fit = (body, loose = {}) => { const skins = []; body.traverse(m => { if (m.isMesh && !m.material.transparent) { const p = m.geometry.attributes.position; m.geometry.setAttribute('rest', p); skins.push(m); } });
      let next = 0; const parts = Object.values(loose).map(p => ({ p, mid: p.userData.mid, hurt: 0, gone: false }));
      return function hit(at, way, force) { const fell = [], f = clamp(force, 0, 1), R = 0.42 + f * 0.75, deep = 0.05 + f * 0.30, L = Math.hypot(...way) || 1, w = way.map(v => v / L); if (f <= 0) return { fell };
        // the marks: a knock where there is one already makes that one worse
        let h = hits.find(q => q.w > 0 && Math.hypot(q.x - at[0], q.y - at[1], q.z - at[2]) < 0.45); if (!h) { h = hits[next = (next + 1) % HITS]; h.set(at[0], at[1], at[2], 0); } h.w = Math.min(1, h.w + 0.16 + f * 0.9); uHurt.value = 1;
        for (const m of skins) { const g = m.geometry, rest = g.attributes.rest; if (!m.parent) continue; const pos = g.attributes.position === rest ? g.setAttribute('position', rest.clone()).attributes.position : g.attributes.position, P = pos.array, O = rest.array; let moved = false;
          for (let i = 0; i < P.length; i += 3) { const dx = O[i] - at[0], dy = O[i + 1] - at[1], dz = O[i + 2] - at[2], d = Math.sqrt(dx * dx + dy * dy + dz * dz * 0.7) / R; if (d >= 1) continue;
            // in by most at the knock, less further off, and never evenly: metal folds. A little of it goes up and out, as a bonnet buckles
            const fall = (1 - d * d) * (1 - d * d), fold = 0.55 + 0.9 * noise(Math.round(O[i] * 5.5), Math.round(O[i + 1] * 5.5), Math.round(O[i + 2] * 5.5)), rip = Math.sin((O[i] + O[i + 1] * 1.3) * 26) * 0.12, k = deep * fall * (fold + rip); P[i] += w[0] * k; P[i + 1] += w[1] * k; P[i + 2] += w[2] * k + k * 0.16 * (fold - 0.9);
            const ox = P[i] - O[i], oy = P[i + 1] - O[i + 1], oz = P[i + 2] - O[i + 2], o = Math.hypot(ox, oy, oz); if (o > GIVE) { const q = GIVE / o; P[i] = O[i] + ox * q; P[i + 1] = O[i + 1] + oy * q; P[i + 2] = O[i + 2] + oz * q; } moved = true; }
          if (moved) { pos.needsUpdate = true; g.computeVertexNormals(); g.attributes.normal.needsUpdate = true; } else if (g.attributes.position !== rest && g.userData.fbClean !== false) g.setAttribute('position', rest); if (moved) g.userData.fbClean = false; }
        for (const q of parts) { if (q.gone) continue; const d = Math.hypot(q.mid[0] - at[0], q.mid[1] - at[1]); if (d > 1.15) continue; q.hurt += f * (1.25 - d * 0.6); if (q.hurt > 0.40) { q.gone = true; fell.push(q.p); } else if (q.hurt > 0.12) { const tilt = (0.08 + q.hurt * 0.3) * (at[1] >= q.mid[1] ? -1 : 1); const c = Math.cos(tilt), sn = Math.sin(tilt); q.p.rotation.x = tilt; q.p.position.set(0, q.mid[1] * (1 - c) + q.mid[2] * sn, q.mid[2] * (1 - c) - q.mid[1] * sn - 0.03); } }
        return { fell }; }; };
    return { fit, hits, worst: () => Math.max(...hits.map(h => h.w)) };
  }

  // What flies off: small bent plates and slivers of glass, sixty at most, each used again once it has lain in the road a while; and the parts themselves
  function debris(T, scene, ground = null) { const base = (x, y) => (ground ? ground(x, y) : 0);
    const N = 60, geo = new T.BufferGeometry(); geo.setAttribute('position', new T.Float32BufferAttribute([-0.5, -0.32, 0, 0.42, -0.46, 0.10, 0.52, 0.22, -0.06, -0.18, 0.5, 0.08], 3)); geo.setIndex([0, 1, 2, 0, 2, 3]); geo.computeVertexNormals();
    const mesh = new T.InstancedMesh(geo, new T.MeshStandardMaterial({ color: 0xffffff, metalness: 0.35, roughness: 0.42, side: T.DoubleSide }), N); mesh.frustumCulled = false; mesh.castShadow = true; mesh.count = N; const dummy = new T.Object3D(), tint = new T.Color(), bits = [], big = []; dummy.scale.setScalar(0); dummy.updateMatrix(); for (let i = 0; i < N; i++) { bits.push({ on: false }); mesh.setMatrixAt(i, dummy.matrix); mesh.setColorAt(i, tint.set(0xffffff)); } scene.add(mesh); let next = 0, live = 0;
    const fall = (b, dt, low) => { b.vz -= 13 * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt; if (b.z < low) { b.z = low; if (b.vz < -1.2) { b.vz *= -0.34; b.vx *= 0.66; b.vy *= 0.66; b.wx *= 0.6; b.wy *= 0.6; } else { b.vz = 0; const k = Math.exp(-3.2 * dt); b.vx *= k; b.vy *= k; b.wx *= Math.exp(-7 * dt); b.wy *= Math.exp(-7 * dt); b.wz *= k; } } b.rx += b.wx * dt; b.ry += b.wy * dt; b.rz += b.wz * dt; };
    return {
      burst(x, y, z, vx, vy, n, colour) { for (let j = 0; j < n; j++) { const i = next = (next + 1) % N, r = () => Math.random() - 0.5, kind = Math.random(); bits[i] = { on: true, x: x + r() * 0.5, y: y + r() * 0.5, z: Math.max(base(x, y) + 0.1, z + r() * 0.4), vx: vx * (0.45 + Math.random() * 0.6) + r() * 7, vy: vy * (0.45 + Math.random() * 0.6) + r() * 7, vz: 1.5 + Math.random() * 4.5, rx: r() * 6, ry: r() * 6, rz: r() * 6, wx: r() * 26, wy: r() * 26, wz: r() * 18, s: kind < 0.4 ? 0.05 + Math.random() * 0.05 : 0.09 + Math.random() * 0.17, life: 9 + Math.random() * 4 }; mesh.setColorAt(i, tint.set(kind < 0.4 ? 0xcfdbe0 : kind < 0.62 ? 0x141518 : colour)); live = 14; } mesh.instanceColor.needsUpdate = true; },
      // a whole part: it keeps the car's speed, turns over, and slides to a stop
      toss(part, vx, vy) { scene.attach(part); big.push({ part, x: part.position.x, y: part.position.y, z: part.position.z, vx: vx * 0.82, vy: vy * 0.82, vz: 2.2 + Math.random() * 2, rx: part.rotation.x, ry: part.rotation.y, rz: part.rotation.z, wx: (Math.random() - 0.5) * 9, wy: (Math.random() - 0.5) * 9, wz: (Math.random() - 0.5) * 7, life: 14 }); },
      update(dt) { if (live > 0) { live -= dt; for (let i = 0; i < N; i++) { const b = bits[i]; if (!b.on) continue; b.life -= dt; fall(b, dt, base(b.x, b.y) + 0.03); dummy.position.set(b.x, b.y, b.z); dummy.rotation.set(b.rx, b.ry, b.rz); dummy.scale.setScalar(b.life > 0 ? b.s * Math.min(1, b.life) : 0); if (b.life <= 0) b.on = false; dummy.updateMatrix(); mesh.setMatrixAt(i, dummy.matrix); } mesh.instanceMatrix.needsUpdate = true; }
        for (let i = big.length - 1; i >= 0; i--) { const b = big[i]; b.life -= dt; fall(b, dt, base(b.x, b.y) + 0.12); b.part.position.set(b.x, b.y, b.z); b.part.rotation.set(b.rx, b.ry, b.rz); if (b.life <= 0) { scene.remove(b.part); big.splice(i, 1); } } },
      get lying() { return bits.filter(b => b.on).length + big.length; } };
  }

  window.FBCrash = { wrap, debris, HITS, GIVE };
})();
