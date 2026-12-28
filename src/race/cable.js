/* City Circuit: the cable car line (docs/race.md, "The cable cars").
 *
 * Two tracks down the middle of the street: rails, and between each pair the slot the cable runs under. Cars climb the left-hand one to meet
 * the skater, at the ten miles an hour the cable goes; where each is, is the run's own business (skate.js, movers: it is skated into like
 * anything else), so this only draws it there. The car is our own drawing of the kind: a closed middle, open benches at both ends, a
 * clerestory roof, lamps front and back, and people riding on it.
 *
 *   FBCable.build(T, scene, track, course, { ground, night, at, moverAt }) → { tick(run, dt), cars }
 */
(function () {
  'use strict';
  const GAUGE = 1.07;
  function build(T, scene, track, course, o) {
    const { P } = track, off = Math.abs(course.movers[0].off), i0 = Math.max(0, course.from - 5), i1 = course.to + 4;
    // ---------- the track, laid flat in the road (hills.js sets it down with the rest) ----------
    const lay = (bands, z, order, mat) => { const pos = [], uv = [], idx = []; let k = 0; for (const [a, b] of bands) for (let i = i0; i <= i1; i++) { const p = P[i % track.n]; for (const e of [a, b]) { pos.push(p.x - p.ty * e, p.y + p.tx * e, 0); uv.push((e - a) / 1.2, p.s / 1.2); } if (i > i0) idx.push(k - 2, k - 1, k, k - 1, k + 1, k); k += 2; }
      const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); const m = new T.Mesh(g, mat); m.position.z = z; m.renderOrder = order; m.receiveShadow = true; scene.add(m); return m; };
    const bedTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d'); let s = 7; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647); g.fillStyle = '#54524e'; g.fillRect(0, 0, 256, 256); for (let i = 0; i < 9000; i++) { const v = 58 + Math.floor(r() * 62); g.fillStyle = `rgba(${v},${v - 2},${v - 6},.5)`; g.fillRect(r() * 256, r() * 256, 2, 2); } for (let i = 0; i < 9; i++) { g.fillStyle = `rgba(20,20,22,${0.08 + r() * 0.16})`; g.fillRect(r() * 256, 0, 5 + r() * 26, 256); } g.fillStyle = 'rgba(24,24,26,.55)'; g.fillRect(0, 0, 256, 3); const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = 8; return t; })();
    const both = list => [off, -off].flatMap(c => list.map(([a, b]) => [c + a, c + b])), flat = x => new T.MeshStandardMaterial({ depthWrite: false, side: T.DoubleSide, ...x }), R = GAUGE / 2;
    lay(both([[-R - 0.24, R + 0.24]]), 0.052, 7, flat({ map: bedTex, color: 0xd6d2ca, roughness: 0.92 })); // the concrete the rails are set in
    lay(both([[-R - 0.06, -R + 0.05], [R - 0.05, R + 0.06], [-0.055, 0.055]]), 0.054, 8, flat({ color: 0x17171a, roughness: 0.9 }));
    lay(both([[-R - 0.05, -R + 0.005], [R - 0.005, R + 0.05], [-0.05, -0.016], [0.016, 0.05]]), 0.056, 9, flat({ color: 0x8b8a86, roughness: 0.46, metalness: 0.8, envMapIntensity: 0.55 }));

    // ---------- the car: everything of one finish in one mesh ----------
    const RED = 0x6d1a1e, CREAM = 0xe8dcbc, WOOD = 0x8a5a32, DARK = 0x1c1d20, IRON = 0x34373b, BRASS = 0xb98a3a, GOLD = 0xd8b25a, bins = { paint: [], metal: [], glass: [], lamp: [] }, C = new T.Color();
    const put = (bin, g, hex, x, y, z, rx = 0, ry = 0, rz = 0) => { const q = g.index ? g.toNonIndexed() : g; q.rotateX(rx); q.rotateY(ry); q.rotateZ(rz); q.translate(x, y, z); C.setHex(hex); const n = q.attributes.position.count, c = new Float32Array(n * 3); for (let i = 0; i < n; i++) c.set([C.r, C.g, C.b], i * 3); q.setAttribute('color', new T.BufferAttribute(c, 3)); q.deleteAttribute('uv'); bins[bin].push(q); };
    const box = (l, w, h, x, y, z, hex, bin = 'paint', ...r) => put(bin, new T.BoxGeometry(l, w, h), hex, x, y, z + h / 2, ...r), rod = (r, len, x, y, z, hex, axis = 'z', bin = 'metal') => put(bin, new T.CylinderGeometry(r, r, len, 10), hex, x, y, z, axis === 'z' ? Math.PI / 2 : 0, 0, axis === 'x' ? Math.PI / 2 : 0);
    const L = 8.4, W = 2.3, FL = 0.72; // long, wide, and how high the floor is
    box(L, W - 0.3, 0.2, 0, 0, FL - 0.2, DARK); for (const s of [1, -1]) { box(L - 0.5, 0.34, 0.05, 0, s * (W / 2 + 0.05), 0.42, WOOD); box(L - 0.3, 0.05, 0.24, 0, s * (W / 2 - 0.1), FL - 0.24, RED); for (let i = -4; i <= 4; i++) box(0.05, 0.3, 0.05, i * 0.95, s * (W / 2 - 0.02), 0.46, IRON, 'metal'); }
    for (const tx of [2.35, -2.35]) { box(1.9, 1.3, 0.2, tx, 0, 0.32, IRON, 'metal'); for (const wx of [-0.62, 0.62]) for (const s of [1, -1]) rod(0.29, 0.09, tx + wx, s * R, 0.3, 0x53575c, 'y'); }
    // the closed middle: panels below, windows above
    const CL = 3.5; for (const s of [1, -1]) { box(CL, 0.07, 0.86, 0, s * (W / 2 - 0.1), FL, RED); box(CL, 0.085, 0.05, 0, s * (W / 2 - 0.1), FL + 0.86, GOLD); box(CL, 0.075, 0.1, 0, s * (W / 2 - 0.1), FL + 0.14, 0x4e1114); box(CL, 0.085, 0.24, 0, s * (W / 2 - 0.1), FL + 1.72, CREAM); for (let i = 0; i <= 5; i++) box(0.08, 0.085, 0.86, -CL / 2 + i * CL / 5, s * (W / 2 - 0.1), FL + 0.88, WOOD); for (let i = 0; i < 5; i++) box(CL / 5 - 0.08, 0.02, 0.82, -CL / 2 + (i + 0.5) * CL / 5, s * (W / 2 - 0.1), FL + 0.9, 0x9fb2b8, 'glass'); }
    for (const e of [1, -1]) { for (const s of [1, -1]) { box(0.07, 0.72, 1.96, e * CL / 2, s * 0.72, FL, RED); box(0.02, 0.5, 0.78, e * (CL / 2 + 0.03), s * 0.72, FL + 0.92, 0x9fb2b8, 'glass'); } box(0.07, 0.8, 0.24, e * CL / 2, 0, FL + 1.72, CREAM); }
    // the open ends: slatted benches facing out, turned posts, a panel and a lamp at the nose
    for (const e of [1, -1]) { for (const s of [1, -1]) { for (let k = 0; k < 4; k++) box(1.9, 0.1, 0.035, e * 2.78, s * (0.42 + k * 0.125), FL + 0.42, WOOD); for (let k = 0; k < 3; k++) box(1.9, 0.03, 0.1, e * 2.78, s * 0.34, FL + 0.52 + k * 0.14, WOOD); box(1.9, 0.06, 0.42, e * 2.78, s * 0.4, FL, DARK); for (const x of [1.95, 2.85, 3.75]) { rod(0.028, 1.94, e * x, s * (W / 2 - 0.09), FL + 0.98, BRASS); } }
      box(0.08, W - 0.36, 0.92, e * (L / 2 - 0.3), 0, FL, RED); box(0.09, W - 0.4, 0.05, e * (L / 2 - 0.3), 0, FL + 0.92, GOLD); box(0.1, 1.3, 0.22, e * (L / 2 - 0.29), 0, FL + 0.6, CREAM); put('metal', new T.CylinderGeometry(0.17, 0.19, 0.16, 18), BRASS, e * (L / 2 - 0.2), 0, FL + 0.36, 0, 0, Math.PI / 2); put('lamp', new T.CylinderGeometry(0.135, 0.135, 0.02, 18), 0xfff0cc, e * (L / 2 - 0.11), 0, FL + 0.36, 0, 0, Math.PI / 2); box(0.36, 1.7, 0.1, e * (L / 2 - 0.04), 0, 0.3, IRON, 'metal');
      box(0.05, 1.1, 0.3, e * (L / 2 - 0.16), 0, FL + 1.98, DARK); }
    rod(0.03, 1.2, 0.25, 0.1, FL + 0.6, IRON); rod(0.03, 1.2, 0.5, -0.1, FL + 0.6, IRON); // the grip and the brake
    // the roof: a shallow curve, and the raised clerestory along it with its own row of little windows
    { const s = new T.Shape(); s.moveTo(-W / 2 - 0.06, 0); s.quadraticCurveTo(0, 0.34, W / 2 + 0.06, 0); s.lineTo(W / 2 + 0.06, -0.09); s.lineTo(-W / 2 - 0.06, -0.09); s.closePath(); const g = new T.ExtrudeGeometry(s, { depth: L - 0.1, bevelEnabled: false, curveSegments: 8 }); g.translate(0, 0, -(L - 0.1) / 2); put('paint', g, 0xd9cfb4, 0, 0, FL + 2.06, Math.PI / 2, 0, Math.PI / 2); }
    box(5.6, 0.95, 0.24, 0, 0, FL + 2.2, RED); for (const s of [1, -1]) for (let i = 0; i < 9; i++) box(0.46, 0.02, 0.13, -2.4 + i * 0.6, s * 0.48, FL + 2.26, 0xf2e2b4, 'glass'); { const s = new T.Shape(); s.moveTo(-0.56, 0); s.quadraticCurveTo(0, 0.17, 0.56, 0); s.lineTo(0.56, -0.05); s.lineTo(-0.56, -0.05); s.closePath(); const g = new T.ExtrudeGeometry(s, { depth: 5.8, bevelEnabled: false, curveSegments: 6 }); g.translate(0, 0, -2.9); put('paint', g, 0xd9cfb4, 0, 0, FL + 2.5, Math.PI / 2, 0, Math.PI / 2); }
    for (const s of [1, -1]) box(L - 0.2, 0.05, 0.13, 0, s * (W / 2 + 0.03), FL + 1.95, RED);
    // people: seated on the benches, and one or two hanging off the running board
    const COAT = [0x23395d, 0x7a7f86, 0x2f4a3a, 0xb0472f, 0xd9d3c4, 0x1d1e22, 0x93683c, 0x4a5d7a], SKIN = [0xd9a577, 0x8d5a3a, 0xf0c8a4, 0xb97f55]; let q = 0;
    const rider = (x, y, z, face, sit) => { const coat = COAT[(q * 5 + 2) % COAT.length], skin = SKIN[(q * 3) % 4], hair = [0x1c1512, 0x4a3220, 0x8a8178, 0x2a2a2d][q++ % 4], fy = Math.sin(face); put('paint', new T.CapsuleGeometry(0.15, 0.3, 4, 10), coat, x, y, z + 0.3, Math.PI / 2); put('paint', new T.SphereGeometry(0.105, 12, 10), skin, x, y, z + 0.7); put('paint', new T.SphereGeometry(0.115, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), hair, x, y, z + 0.715, Math.PI / 2);
      for (const s of [1, -1]) { if (sit) { put('paint', new T.CapsuleGeometry(0.07, 0.28, 3, 8), 0x2b303a, x + s * 0.09, y + fy * 0.2, z + 0.06); put('paint', new T.CapsuleGeometry(0.058, 0.3, 3, 8), 0x2b303a, x + s * 0.09, y + fy * 0.38, z - 0.18, Math.PI / 2); } else put('paint', new T.CapsuleGeometry(0.075, 0.62, 3, 8), 0x2b303a, x + s * 0.08, y, z - 0.38, Math.PI / 2); put('paint', new T.CapsuleGeometry(0.045, 0.34, 3, 8), coat, x + s * 0.19, y + fy * 0.08, z + 0.32, Math.PI / 2 - fy * 0.35); } };
    for (const e of [1, -1]) for (const s of [1, -1]) for (const x of [2.2, 2.8, 3.35]) if ((q + (e > 0 ? 1 : 0)) % 5 !== 3) rider(e * x, s * 0.62, FL + 0.46, s * Math.PI / 2, true); else q++;
    rider(1.98, W / 2 + 0.08, 1.3, -Math.PI / 2, false); rider(-3.1, -W / 2 - 0.08, 1.3, Math.PI / 2, false); rider(0.4, 0, FL + 0.86, 0, false);
    const merge = list => { const n = list.reduce((t, g) => t + g.attributes.position.count, 0), out = new T.BufferGeometry(); for (const k of ['position', 'normal', 'color']) { const a = new Float32Array(n * 3); let at = 0; for (const g of list) { a.set(g.attributes[k].array, at); at += g.attributes[k].array.length; } out.setAttribute(k, new T.BufferAttribute(a, 3)); } out.computeBoundingSphere(); return out; };
    const mats = { paint: new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.05 }), metal: new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.85 }), glass: new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.06, metalness: 0.3, transparent: true, opacity: 0.42, envMapIntensity: 1.6 }), lamp: new T.MeshStandardMaterial({ vertexColors: true, emissive: 0xffe2a8, emissiveIntensity: 2.4 }) };
    const proto = new T.Group(); for (const [k, list] of Object.entries(bins)) if (list.length) { const m = new T.Mesh(merge(list), mats[k]); m.castShadow = k !== 'glass'; m.receiveShadow = true; proto.add(m); }
    const cars = course.movers.map(() => { const g = proto.clone(); g.rotation.order = 'ZYX'; g.userData.hill = 'own'; g.visible = false; scene.add(g); return g; });
    const last = course.length + 26, H = o.ground ? o.ground.at : () => 0;
    const tick = run => course.movers.forEach((m, i) => { const s = o.moverAt(m, run), g = cars[i]; g.visible = s > -30 && s < last && Math.abs(s - run.me.s) < 420; if (!g.visible) return; const a = o.at(course, Math.max(0, s)), beyond = s < 0 ? s : s > course.length ? s - course.length : 0, x = a.x + a.tx * beyond - a.ty * m.off, y = a.y + a.ty * beyond + a.tx * m.off, fx = -a.tx, fy = -a.ty, up = (H(x + fx * 2.4, y + fy * 2.4) - H(x - fx * 2.4, y - fy * 2.4)) / 4.8;
      g.position.set(x, y, (H(x + fx * 2.4, y + fy * 2.4) + H(x - fx * 2.4, y - fy * 2.4)) / 2 + 0.05); g.rotation.set(0, -Math.atan(up), Math.atan2(fy, fx)); });
    tick({ clock: 0, me: { s: 0 } }); return { tick, cars };
  }
  window.FBCable = { build };
})();
