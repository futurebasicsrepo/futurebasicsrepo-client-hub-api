/* City Circuit: a street on its hill (docs/race.md, "Hills").
 *
 * The city is built flat, by files that know nothing about hills. A street that climbs (theme or course `hill`) is then set onto the real
 * height of its ground, once, before the first frame: everything is moved straight up, by as much as the ground is high where it stands.
 *
 *   what lies on the ground (asphalt, pavements, paint)   is cut finer, so it can bend, and every corner of it takes the ground's height
 *   what stands on it (trees, lamps, people, cars, ledges) is sheared to the slope: its foot follows the hill and its uprights stay upright
 *   what is built (the fronts)                             goes up level, as a building does, with a plinth down to the pavement (city.js, fronts.js)
 *
 * What is added to the scene later (a scan that arrives a second after the start) is set down the same way as it comes in.
 *
 *   FBHills.make(T, data) → { at(x, y): metres, grade(x, y): [up per metre east, up per metre north], ground(rect), lift(scene), stand(x, y): the matrix that sets something down there }
 *   data is src/race/real/<street>-hill.json (scripts/race/build-hill.mjs)
 */
(function () {
  'use strict';
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  // the heights as the game asks for them. No three.js needed, so the rules and the tests read them too.
  function heights(data) {
    const raw = typeof atob === 'function' ? Uint8Array.from(atob(data.z), c => c.charCodeAt(0)) : new Uint8Array(Buffer.from(data.z, 'base64')), z = new Int16Array(raw.buffer, raw.byteOffset, raw.length >> 1), { x0, y0, ax, ay, du, dv, nu, nv } = data;
    const at = (x, y) => { const u = clamp(((x - x0) * ax + (y - y0) * ay) / du, 0, nu - 1.0001), v = clamp((-(x - x0) * ay + (y - y0) * ax) / dv, 0, nv - 1.0001), i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, k = j * nu + i; return ((z[k] * (1 - a) + z[k + 1] * a) * (1 - b) + (z[k + nu] * (1 - a) + z[k + nu + 1] * a) * b) / 100; };
    const grade = (x, y, d = 1.5) => [(at(x + d, y) - at(x - d, y)) / (2 * d), (at(x, y + d) - at(x, y - d)) / (2 * d)];
    return { at, grade, z, spot: (i, j) => [x0 + ax * i * du - ay * j * dv, y0 + ay * i * du + ax * j * dv, z[j * nu + i] / 100] };
  }

  function make(T, data) {
    const H = heights(data), { at, grade } = H, { nu, nv } = data;
    // The ground itself, as one mesh over the whole survey. rect: the photograph laid on it ({ x0, y0, x1, y1 }), for where each corner is in it.
    function ground(rect) {
      const pos = new Float32Array(nu * nv * 3), uv = new Float32Array(nu * nv * 2), idx = []; for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const k = j * nu + i, [x, y, h] = H.spot(i, j); pos[k * 3] = x; pos[k * 3 + 1] = y; pos[k * 3 + 2] = h; if (rect) { uv[k * 2] = (x - rect.x0) / (rect.x1 - rect.x0); uv[k * 2 + 1] = (y - rect.y0) / (rect.y1 - rect.y0); } if (i && j) idx.push(k - nu - 1, k - nu, k, k - nu - 1, k, k - 1); }
      const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(pos, 3)); g.setAttribute('uv', new T.BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
    }
    // The flat things are painted one over another and write no depth, which is right while the world is flat. On a hill the road beyond a
    // crest must not be painted over the crest, so the ground is first drawn into the depth alone, a little low, and hides what is behind it.
    const mask = () => { const m = new T.Mesh(ground(), new T.MeshBasicMaterial({ colorWrite: false })); m.position.z = -0.45; m.renderOrder = -200; m.frustumCulled = false; m.userData.hill = 'set'; m.name = 'hill'; return m; };

    // cuts a flat mesh's triangles until no side is longer than `max`, always at the middle of a side, so neighbours stay joined
    function finer(g, max) {
      const names = Object.keys(g.attributes), size = names.map(n => g.attributes[n].itemSize), out = names.map(n => Array.from(g.attributes[n].array)), P = out[names.indexOf('position')]; let tri = g.index ? Array.from(g.index.array) : Array.from({ length: g.attributes.position.count }, (_, i) => i), count = g.attributes.position.count;
      const far = (a, b) => (P[a * 3] - P[b * 3]) ** 2 + (P[a * 3 + 1] - P[b * 3 + 1]) ** 2, M2 = max * max, mids = new Map();
      const mid = (a, b) => { const key = a < b ? a * 4194304 + b : b * 4194304 + a, had = mids.get(key); if (had !== undefined) return had; names.forEach((_, n) => { const s = size[n], o = out[n]; for (let c = 0; c < s; c++) o.push((o[a * s + c] + o[b * s + c]) / 2); }); mids.set(key, count); return count++; };
      for (let go = 0; go < 14; go++) { const next = []; let cut = false; for (let i = 0; i < tri.length; i += 3) { const a = tri[i], b = tri[i + 1], c = tri[i + 2], ab = far(a, b), bc = far(b, c), ca = far(c, a), top = Math.max(ab, bc, ca); if (top <= M2 || count > 400000) { next.push(a, b, c); continue; } cut = true; if (top === ab) { const m = mid(a, b); next.push(a, m, c, m, b, c); } else if (top === bc) { const m = mid(b, c); next.push(a, b, m, a, m, c); } else { const m = mid(c, a); next.push(a, b, m, m, b, c); } } tri = next; if (!cut) break; }
      const q = new T.BufferGeometry(); names.forEach((n, i) => q.setAttribute(n, new T.Float32BufferAttribute(out[i], size[i], g.attributes[n].normalized))); q.setIndex(tri); return q;
    }
    const S = new T.Matrix4(), M = new T.Matrix4(), box = new T.Box3(), v = new T.Vector3();
    // up by the ground's height at (x, y), and leaning with it: z' = z + h + gx (X - x) + gy (Y - y)
    const shear = (x, y, lean = 1) => { const [gx, gy] = lean ? grade(x, y, 2) : [0, 0]; return S.set(1, 0, 0, 0, 0, 1, 0, 0, gx, gy, 1, at(x, y) - gx * x - gy * y, 0, 0, 0, 1); };
    const still = o => o.position.x === 0 && o.position.y === 0 && o.rotation.z === 0;
    function set(o) {
      if (!o || o.isLight || o.userData.hill) return; // 'set': already on the hill; 'own': looks after its own height
      if (o.isSprite) { o.userData.hill = 'set'; o.position.z += at(o.position.x, o.position.y); return; }
      if (o.isInstancedMesh) { o.userData = { ...o.userData, hill: 'set' }; o.updateMatrix(); for (let i = 0; i < o.count; i++) { o.getMatrixAt(i, M); v.setFromMatrixPosition(M); o.setMatrixAt(i, M.premultiply(shear(v.x, v.y))); } o.instanceMatrix.needsUpdate = true; o.computeBoundingSphere(); if (o.boundingSphere) o.boundingSphere.radius += 3; return; }
      if (o.isMesh && o.geometry.attributes.iAt) { const a = o.geometry.attributes.iAt; o.userData.hill = 'set'; for (let i = 0; i < a.count; i++) a.setZ(i, a.getZ(i) + at(a.getX(i), a.getY(i))); a.needsUpdate = true; return; } // the trees keep where they stand in a list of their own (street.js)
      if (o.isGroup && still(o)) { watch(o); return; } // a group that only holds things where they are
      o.updateMatrixWorld(true); box.setFromObject(o); if (box.isEmpty()) return; o.userData.hill = 'set'; const wide = Math.max(box.max.x - box.min.x, box.max.y - box.min.y);
      if (o.isMesh && wide > 9) { // laid along the street, or a whole street's worth of something in one mesh
        const flat = [].concat(o.material).some(m => m.depthWrite === false) || box.max.z - box.min.z < 0.25; let g = o.geometry.clone(); g.applyMatrix4(o.matrixWorld); if (flat) g = finer(g, 7);
        const p = g.attributes.position, nn = g.attributes.normal; for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i); p.setZ(i, p.getZ(i) + at(x, y)); if (flat && nn) { const [gx, gy] = grade(x, y, 3), L = Math.hypot(gx, gy, 1), up = nn.getZ(i) < 0 ? -1 : 1; nn.setXYZ(i, -gx / L * up, -gy / L * up, up / L); } }
        o.geometry = g; o.position.set(0, 0, 0); o.rotation.set(0, 0, 0); o.scale.set(1, 1, 1); o.updateMatrix(); g.computeBoundingSphere(); g.computeBoundingBox(); return; }
      const x = (box.min.x + box.max.x) / 2, y = (box.min.y + box.max.y) / 2;
      if (wide > 16) { o.position.z += at(x, y); return; } // a landmark: level, as it is built
      o.updateMatrix(); o.matrix.premultiply(shear(x, y)); o.matrixAutoUpdate = false; o.matrixWorldNeedsUpdate = true;
    }
    // sets down what a group (or the scene) holds, and whatever is added to it from now on
    function watch(g) { if (g.userData.hill) return; g.userData.hill = 'set'; for (const c of [...g.children]) set(c); const add = g.add; g.add = function (...list) { for (const o of list) set(o); return add.apply(this, list); }; }
    const lift = scene => { watch(scene); scene.add(mask()); };
    return { at, grade, ground, lift, stand: (x, y) => shear(x, y).clone() };
  }
  window.FBHills = { make, heights };
})();
