/* City Circuit: cars parked along an everyday street (docs/race.md, "An everyday street").
 *
 * They are the game's own road cars (roadcars.js) without their stripes, wings and names, in the colours people really buy. Each stands in
 * the street twice: as a thousand triangles, for down the street, and, for the dozen nearest the skater, as the whole car with its wheels,
 * mirrors and lamps. Which dozen changes as she goes along; the light one is put away while the whole one stands in its place.
 *
 *   FBParked.build(T, scene, [[x, y, angle], ...], { night, hill, level }) → { tick(x, y) }
 */
(function () {
  'use strict';
  const KINDS = [['sedan', 0.46], ['hatch', 0.32], ['mini', 0.22]], NEAR = 12, REACH = 58, BLOCK = 130, FAR = 430;
  const COATS = [[0xe9e9e6, 0.17], [0xb9bcc0, 0.16], [0x6d7176, 0.17], [0x17181b, 0.19], [0x23365c, 0.11], [0x8a1c20, 0.08], [0x2f4a3c, 0.05], [0xc9bfa9, 0.04], [0x3f6f9a, 0.03]];
  const rng = s => () => ((s = (s * 16807) % 2147483647) / 2147483647), deal = (v, list) => { for (const [k, p] of list) { if ((v -= p) < 0) return k; } return list[0][0]; };

  function build(T, scene, list, o = {}) {
    if (!window.FBCars || !window.FBRoad) return { tick() {} };
    const r = rng(4021), M = new T.Matrix4(), NONE = new T.Matrix4().makeScale(0, 0, 0), C = new T.Color(), up = new T.Vector3(0, 0, 1);
    const cars = list.map(([x, y, a]) => { const m = new T.Matrix4().makeRotationAxis(up, a).setPosition(x, y, 0.02); if (o.hill) m.premultiply(o.hill.stand(x, y)); return { x, y, m, kind: deal(r(), KINDS), coat: deal(r(), COATS), at: null, slot: -1 }; });
    const own = m => { m.userData.hill = 'set'; scene.add(m); return m; }, pools = {};
    for (const [kind] of KINDS) { const mine = cars.filter(c => c.kind === kind); if (!mine.length) continue;
      const whole = window.FBCars.build(T, { shape: kind, color: 0xffffff, street: true }, { plain: true, night: o.night }), S = window.FBRoad.SHAPES[kind], F = window.FBRoad.lines(S); whole.updateMatrixWorld(true);
      // everything of the car in four meshes: the painted skin, what else is in its colour, what is dull and what shines (each part keeping its own colour)
      const bins = {}; let coat = null; whole.traverse(k => { if (!k.isMesh || k.material.transparent) return; const mat = k.material, key = mat.userData.own ? 'skin' : mat.userData.tint ? 'coat' : (mat.metalness || 0) > 0.4 ? 'metal' : 'dull'; if (key === 'skin') coat = mat; (bins[key] = bins[key] || []).push(k); });
      const fuse = ks => { const pos = [], nor = [], col = [], idx = [], v = new T.Vector3(), N3 = new T.Matrix3(); for (const k of ks) { const P = k.geometry.attributes.position, N = k.geometry.attributes.normal, I = k.geometry.index, b = pos.length / 3, turned = k.matrixWorld.determinant() < 0; N3.getNormalMatrix(k.matrixWorld); C.copy(k.material.color); for (let i = 0; i < P.count; i++) { v.fromBufferAttribute(P, i).applyMatrix4(k.matrixWorld); pos.push(v.x, v.y, v.z); v.fromBufferAttribute(N, i).applyMatrix3(N3).normalize(); nor.push(v.x, v.y, v.z); col.push(C.r, C.g, C.b); } const n = I ? I.count : P.count; for (let i = 0; i < n; i += 3) { const t = [0, 1, 2].map(j => b + (I ? I.getX(i + j) : i + j)); idx.push(t[0], t[turned ? 2 : 1], t[turned ? 1 : 2]); } }
        const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3)); g.setAttribute('color', new T.Float32BufferAttribute(col, 3)); g.setIndex(idx); return g; };
      const plain = x => new T.MeshStandardMaterial({ side: T.DoubleSide, ...x }), parts = []; for (const [key, ks] of Object.entries(bins)) { const g = fuse(ks), tinted = key === 'skin' || key === 'coat'; if (tinted) g.deleteAttribute('color'); parts.push([g, key === 'skin' ? coat : key === 'coat' ? plain({ color: 0xffffff, metalness: 0.3, roughness: 0.3 }) : key === 'metal' ? plain({ vertexColors: true, metalness: 0.8, roughness: 0.34 }) : plain({ vertexColors: true, roughness: 0.85 }), tinted]); }
      pools[kind] = { parts: parts.map(([g, mat, tinted]) => { const m = new T.InstancedMesh(g, mat, NEAR); for (let i = 0; i < NEAR; i++) { m.setMatrixAt(i, NONE); if (tinted) m.setColorAt(i, C.setHex(0xffffff)); } m.count = 0; m.frustumCulled = false; m.castShadow = true; m.receiveShadow = true; m.userData.tinted = tinted; return own(m); }), used: new Array(NEAR).fill(null) };
      // the light one: the same skin in few triangles, on four plain wheels
      const far = window.FBRoad.skin(T, S, F, 'far'), wheel = [], tyre = []; for (const x of [S.front, S.rear]) for (const s of [1, -1]) { const y = s * (F.wide(x) - S.tyre / 2); tyre.push([new T.CylinderGeometry(S.r, S.r, S.tyre, 12), x, y, 0x0d0d0f]); wheel.push([new T.CylinderGeometry(S.r * 0.66, S.r * 0.66, 0.02, 10), x, y + s * (S.tyre / 2 + 0.004), 0x8f9297]); }
      const wheels = fuse([...tyre, ...wheel].map(([g, x, y, c]) => ({ geometry: g, material: { color: new T.Color(c) }, matrixWorld: new T.Matrix4().makeTranslation(x, y, S.r) })).concat([{ geometry: new T.BoxGeometry(S.L * 0.86, S.W * 1.5, 0.1), material: { color: new T.Color(0x060607) }, matrixWorld: new T.Matrix4().makeTranslation(0, 0, S.low + 0.03) }])), rubber = plain({ vertexColors: true, roughness: 0.7 });
      const blocks = new Map(); for (const c of mine) { const k = Math.floor(c.x / BLOCK) + ',' + Math.floor(c.y / BLOCK); if (!blocks.has(k)) blocks.set(k, []); blocks.get(k).push(c); }
      for (const set of blocks.values()) { const a = new T.InstancedMesh(far, coat, set.length), b = new T.InstancedMesh(wheels, rubber, set.length); set.forEach((c, i) => { a.setMatrixAt(i, c.m); b.setMatrixAt(i, c.m); a.setColorAt(i, C.setHex(c.coat)); c.at = [a, b, i]; }); for (const m of [a, b]) { m.castShadow = m === a; m.receiveShadow = true; m.computeBoundingSphere(); own(m); const q = m.boundingSphere; (scene.userData.fbNear = scene.userData.fbNear || []).push([m, q.center.x, q.center.y, (FAR + q.radius) ** 2]); } } } // past FAR a block of them is put away (street.js, near)
    // the dark under a car
    { const c = document.createElement('canvas'); c.width = 64; c.height = 32; const g = c.getContext('2d'); g.filter = 'blur(4px)'; g.fillStyle = '#000'; g.fillRect(7, 6, 50, 20); const m = new T.InstancedMesh(new T.PlaneGeometry(5.0, 2.5), new T.MeshBasicMaterial({ map: new T.CanvasTexture(c), color: 0, transparent: true, opacity: 0.72, depthWrite: false }), cars.length); cars.forEach((k, i) => m.setMatrixAt(i, M.copy(k.m).multiply(new T.Matrix4().makeTranslation(0, 0, 0.03)))); m.renderOrder = 10; m.computeBoundingSphere(); own(m); }

    let lx = Infinity, ly = 0; const put = (c, slot) => { const p = pools[c.kind], on = slot >= 0; for (const m of p.parts) { m.setMatrixAt(on ? slot : c.slot, on ? c.m : NONE); if (on && m.userData.tinted) { m.setColorAt(slot, C.setHex(c.coat)); m.instanceColor.needsUpdate = true; } m.instanceMatrix.needsUpdate = true; } p.used[on ? slot : c.slot] = on ? c : null; const [a, b, i] = c.at; for (const m of [a, b]) { m.setMatrixAt(i, on ? NONE : c.m); m.instanceMatrix.needsUpdate = true; } c.slot = slot; let n = NEAR; while (n && !p.used[n - 1]) n--; for (const m of p.parts) m.count = n; }; // only as many as are standing there are drawn
    // which cars are whole ones just now: looked at again every few metres. A slow device keeps them all light.
    const tick = (x, y) => { if (Math.hypot(x - lx, y - ly) < 5) return; lx = x; ly = y; const most = o.level && o.level() < 2 ? 0 : NEAR, want = new Set(cars.map(c => [Math.hypot(c.x - x, c.y - y), c]).filter(e => e[0] < REACH).sort((a, b) => a[0] - b[0]).slice(0, most).map(e => e[1])); for (const c of cars) if (c.slot >= 0 && !want.has(c)) put(c, -1); for (const c of want) if (c.slot < 0) { const s = pools[c.kind].used.indexOf(null); if (s >= 0) put(c, s); } };
    return { tick, cars: cars.length };
  }
  window.FBParked = { build };
})();
