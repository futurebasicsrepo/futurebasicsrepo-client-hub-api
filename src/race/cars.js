/* City Circuit: the cars (docs/race.md).
 *
 * Each car is built here from its description in game.js (CARS): a smooth body lofted through a row of cross-sections, glossy paint that
 * mirrors the sky, dark glass, tyres on rims that turn with the road and steer, lamps that glow at night and brake lights that come on.
 * They are our own shapes: an open-wheel racer, a quad, and five road cars told apart by proportion, not copies of any maker's model.
 *
 * The racer carries a livery (LIVERIES): its team's colours, name and number, painted on its flanks from one picture. The teams are invented.
 *
 *   FBCars.build(T, spec, { night, wet, livery }) → a group, x forward, z up, standing on the ground, with group.userData.update(dt, { v, steer, braking })
 */
(function () {
  'use strict';
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), lerp = (a, b, t) => a + (b - a) * t;

  // The grid's teams, all made up: base colour, second colour, the dark of the lower body, name and number. The first is the player's.
  const LIVERIES = [
    { base: 0xc1121f, two: 0xf4efe4, low: 0x141416, name: 'FUTURE BASICS', no: 1 },
    { base: 0x0d5c63, two: 0xf2a541, low: 0x0a1f22, name: 'TESSARO', no: 14 },
    { base: 0xe8e6df, two: 0x1c3fae, low: 0x15182a, name: 'ONDAVAR', no: 27 },
    { base: 0x15171c, two: 0xb8f03a, low: 0x0a0b0d, name: 'QUILLON', no: 8 },
    { base: 0xf08a1d, two: 0x20242e, low: 0x14161b, name: 'MOORHEN', no: 33 },
    { base: 0x2b4fd8, two: 0xf6f6f2, low: 0x0d1330, name: 'HALCYN', no: 62 },
  ];
  const css = c => '#' + c.toString(16).padStart(6, '0');
  // The picture on a racer's flanks: 5.6 m of car by 1.1 m, the right side in the lower half and the left side above it, its words turned round because it is seen from the other way
  const FLANK = { x0: -2.7, len: 5.6, high: 1.1 };
  function livery(T, L) {
    const W = 1536, H = 302, c = document.createElement('canvas'); c.width = W; c.height = H * 2; const g = c.getContext('2d'), X = m => (m - FLANK.x0) / FLANK.len * W, Z = m => H - m / FLANK.high * H, k = W / FLANK.len;
    const side = left => { g.fillStyle = css(L.base); g.fillRect(0, 0, W, H);
      // the dark sweeps up from the floor to the back, with a line of the second colour riding on it
      const sweep = up => { g.beginPath(); g.moveTo(X(2.9), Z(0.2 + up)); g.bezierCurveTo(X(1.6), Z(0.24 + up), X(0.9), Z(0.17 + up), X(0.3), Z(0.2 + up)); g.bezierCurveTo(X(-0.6), Z(0.26 + up), X(-1.0), Z(0.5 + up), X(-1.7), Z(0.98 + up * 1.4)); g.lineTo(X(-2.7), Z(1.3)); g.lineTo(X(-2.7), Z(0)); g.lineTo(X(2.9), Z(0)); g.closePath(); };
      g.fillStyle = css(L.two); sweep(0.055); g.fill(); g.fillStyle = css(L.low); sweep(0); g.fill();
      // a flash of the second colour over the nose
      g.fillStyle = css(L.two); g.beginPath(); g.moveTo(X(2.9), Z(0.6)); g.lineTo(X(2.35), Z(0.6)); g.lineTo(X(2.15), Z(0.1)); g.lineTo(X(2.9), Z(0.1)); g.closePath(); g.fill();
      const text = (t, x, z, size, col, max, it) => { g.font = `${it ? 'italic ' : ''}900 ${Math.round(size * k)}px "Arial Black", Arial, Helvetica, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = col; g.save(); g.translate(X(x), Z(z)); if (left) g.scale(-1, 1); g.fillText(t, 0, 0, max * k); g.restore(); };
      const pale = c => ((c >> 16 & 255) * 0.3 + (c >> 8 & 255) * 0.59 + (c & 255) * 0.11) > 130, ink = pale(L.base) ? '#101114' : '#ffffff';
      text(L.name, -0.05, 0.36, 0.17, ink, 1.12); text(String(L.no), 1.32, 0.40, 0.2, ink, 0.4, 1); text(String(L.no), -0.98, 0.82, 0.24, ink, 0.4, 1); text(L.name, 1.95, 0.33, 0.055, ink, 0.4); };
    for (const [y, left] of [[H, false], [0, true]]) { g.save(); g.translate(0, y); g.beginPath(); g.rect(0, 0, W, H); g.clip(); side(left); g.restore(); }
    const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; return t;
  }

  function build(T, spec, o = {}) {
    const night = Boolean(o.night), wet = Boolean(o.wet), race = spec.shape === 'open', skin = race ? (o.livery || { ...LIVERIES[0] }) : null, g = new T.Group(), body = new T.Group(); g.add(body);
    // (the player's car is lacquered: a clear coat over the paint. The others are the same colours in plainer paint, which is half the work to draw.)
    const Paint = o.plain ? T.MeshStandardMaterial : T.MeshPhysicalMaterial, coat = o.plain ? { roughness: 0.2 } : { clearcoat: 1, clearcoatRoughness: 0.05 };
    const paint = new Paint({ color: race ? 0xffffff : spec.color, metalness: race ? 0.15 : 0.45, roughness: 0.32, envMapIntensity: 1.25, side: T.DoubleSide, ...coat });
    const accent = new Paint({ color: race ? skin.two : spec.accent ?? 0xf4f4f0, metalness: 0.2, roughness: 0.36, side: T.DoubleSide, ...coat });
    const second = race ? new Paint({ color: skin.base, metalness: 0.2, roughness: 0.32, side: T.DoubleSide, ...coat }) : paint;
    if (race) { const art = livery(T, skin); paint.map = art; paint.onBeforeCompile = sh => { sh.uniforms.uArt = { value: art }; sh.vertexShader = 'varying vec3 vFbB;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvFbB = position;');
      sh.fragmentShader = 'uniform sampler2D uArt; varying vec3 vFbB;\n' + sh.fragmentShader.replace('#include <map_fragment>', `{ vec2 a = vec2((vFbB.x - (${FLANK.x0.toFixed(2)})) / ${FLANK.len.toFixed(2)}, clamp(vFbB.z / ${FLANK.high.toFixed(2)}, 0.01, 0.99) * 0.5); vec2 dx = dFdx(a), dy = dFdy(a); if (vFbB.y > 0.0) a.y += 0.5; diffuseColor *= textureGrad(uArt, a, dx, dy); }`); }; paint.customProgramCacheKey = () => 'livery'; }
    const carbon = new T.MeshStandardMaterial({ color: 0x131418, metalness: 0.45, roughness: 0.36, side: T.DoubleSide });
    const glass = new T.MeshPhysicalMaterial({ color: 0x0a0e14, metalness: 0.9, roughness: 0.06, envMapIntensity: 1.8, clearcoat: 1, side: T.DoubleSide });
    const rubber = new T.MeshStandardMaterial({ color: 0x0e0e10, roughness: wet ? 0.38 : 0.92, metalness: 0 });
    const alloy = new T.MeshStandardMaterial({ color: spec.rim ?? (race ? 0x2a2c31 : 0xc9ccd2), metalness: 0.95, roughness: 0.26 });
    const lamp = (color, power) => new T.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: power, roughness: 0.3 });
    const head = lamp(0xfff4d6, wet ? 14 : night ? 2.6 : 1.1), rest = wet ? 9 : night ? 1.4 : 0.5, tail = lamp(0xff1a1a, rest); tail.color.setHex(0x3a0406);
    const BOX = new T.BoxGeometry(1, 1, 1);
    const add = (parent, m) => { m.castShadow = true; parent.add(m); return m; };
    const box = (parent, l, w, h, x, y, z, mat) => { const m = new T.Mesh(BOX, mat); m.scale.set(l, w, h); m.position.set(x, y, z); return add(parent, m); };
    const rod = (parent, a, b, r, mat) => { const d = new T.Vector3().subVectors(b, a), m = new T.Mesh(new T.CylinderGeometry(r, r, d.length(), 6), mat); m.position.copy(a).addScaledVector(d, 0.5); m.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), d.clone().normalize()); return add(parent, m); };
    const ball = (parent, r, x, y, z, mat, sx = 1, sy = 1, sz = 1) => { const m = new T.Mesh(new T.SphereGeometry(r, 18, 12), mat); m.position.set(x, y, z); m.scale.set(sx, sy, sz); return add(parent, m); };

    // A body drawn through cross-sections. Each is [x, half width, bottom, top, squareness, y]: a rounded shape standing across the car at x.
    // Squareness 2 is an ellipse, 6 nearly a box. The skin is stretched from one to the next and closed at both ends.
    const loft = (parent, secs, mat, N = 22) => { const pos = [], idx = [];
      secs.forEach(([x, w, z0, z1, k = 3.2, y = 0]) => { const zc = (z0 + z1) / 2, hz = (z1 - z0) / 2; for (let i = 0; i < N; i++) { const t = i / N * Math.PI * 2, c = Math.cos(t), s = Math.sin(t); pos.push(x, y + w * Math.sign(c) * Math.pow(Math.abs(c), 2 / k), zc + hz * Math.sign(s) * Math.pow(Math.abs(s), 2 / k)); } });
      for (let a = 0; a < secs.length - 1; a++) for (let i = 0; i < N; i++) { const p = a * N + i, q = a * N + (i + 1) % N; idx.push(p, q, p + N, q, q + N, p + N); }
      const cap = (a, flip) => { const [x, , z0, z1, , y = 0] = secs[a], c = pos.length / 3; pos.push(x, y, (z0 + z1) / 2); for (let i = 0; i < N; i++) { const p = a * N + i, q = a * N + (i + 1) % N; flip ? idx.push(c, q, p) : idx.push(c, p, q); } }; cap(0, false); cap(secs.length - 1, true);
      const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); geo.setIndex(idx); geo.computeVertexNormals(); const m = new T.Mesh(geo, mat); return add(parent, m); };
    // the same, with the sections between drawn in on a curve, for a skin with no creases
    const flow = (parent, secs, mat, N = 32, per = 5) => { const out = [], full = secs.map(q => [q[0], q[1], q[2], q[3], q[4] ?? 3.2, q[5] ?? 0]), cr = (a, b, c, d, t) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
      for (let i = 0; i < full.length - 1; i++) for (let j = 0; j < per; j++) { const t = j / per, a = full[Math.max(0, i - 1)], b = full[i], c = full[i + 1], d = full[Math.min(full.length - 1, i + 2)]; out.push(b.map((_, q) => cr(a[q], b[q], c[q], d[q], t))); } out.push(full[full.length - 1]); return loft(parent, out, mat, N); };
    // a wing: an aerofoil carried across the car through stations [y, leading edge x, z, chord, angle, thickness]; nose-down is positive
    const foil = (parent, st, mat) => { const pr = [[0, 0], [0.06, 0.55], [0.25, 1], [0.6, 0.62], [1, 0.04], [0.6, -0.1], [0.25, -0.3], [0.06, -0.3]], M = pr.length, pos = [], idx = [];
      st.forEach(([y, x, z, c, a, th = 0.05]) => { const ca = Math.cos(a), sa = Math.sin(a); for (const [u, t] of pr) { const lx = -u * c, lz = t * th * c - 0.25 * th * c; pos.push(x + lx * ca, y, z - lx * sa + lz * ca); } });
      for (let i = 0; i < st.length - 1; i++) for (let j = 0; j < M; j++) { const p = i * M + j, q = i * M + (j + 1) % M; idx.push(p, q, p + M, q, q + M, p + M); }
      for (const e of [0, st.length - 1]) for (let j = 1; j < M - 1; j++) idx.push(e * M, e * M + j, e * M + j + 1);
      let geo = new T.BufferGeometry(); geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); geo.setIndex(idx); geo.computeVertexNormals(); return add(parent, new T.Mesh(geo, mat)); };
    // a plate standing along the car: an outline in x and z at a given y, bent outward by bow
    const plate = (parent, pts, y, mat, bow = 0, thick = 0.012) => { const sh = new T.Shape(pts.map(q => new T.Vector2(q[0], q[1]))), geo = new T.ExtrudeGeometry(sh, { depth: thick, bevelEnabled: false, curveSegments: 6 }); geo.rotateX(Math.PI / 2); const a = geo.attributes.position, z0 = Math.min(...pts.map(q => q[1])), z1 = Math.max(...pts.map(q => q[1])); for (let i = 0; i < a.count; i++) { const u = (a.getZ(i) - z0) / (z1 - z0 || 1); a.setY(i, a.getY(i) + y + bow * u * u); } geo.computeVertexNormals(); return add(parent, new T.Mesh(geo, mat)); };
    const tube = (parent, pts, r, mat, n = 26, flat = 1) => { const m = new T.Mesh(new T.TubeGeometry(new T.CatmullRomCurve3(pts.map(q => new T.Vector3(...q))), n, r, 9), mat); m.scale.z = flat; return add(parent, m); };

    // a wheel: a tyre with rounded shoulders on a spoked rim, on a pivot so it can steer. The axle runs across the car.
    const wheels = [];
    const wheel = (x, y, r, w, steer, stripe) => { const pivot = new T.Group(), spin = new T.Group(); pivot.position.set(x, y, r); pivot.add(spin); g.add(pivot);
      const lip = race ? 0.115 : 0.13, pr = [[r - lip, -w / 2 + 0.012], [r - lip * 0.6, -w / 2], [r - 0.035, -w / 2 + 0.008], [r - 0.01, -w / 2 + 0.035], [r, -w / 2 + 0.075], ...(wet ? [-0.3, -0.1, 0.1, 0.3].flatMap(u => [[r, u * w * 0.8 - 0.012], [r - 0.012, u * w * 0.8 - 0.008], [r - 0.012, u * w * 0.8 + 0.008], [r, u * w * 0.8 + 0.012]]) : []), [r, w / 2 - 0.075], [r - 0.01, w / 2 - 0.035], [r - 0.035, w / 2 - 0.008], [r - lip * 0.6, w / 2], [r - lip, w / 2 - 0.012]].map(([a, b]) => new T.Vector2(a, b));
      add(spin, new T.Mesh(new T.LatheGeometry(pr, 32), rubber)); const face = y > 0 ? 1 : -1;
      add(spin, new T.Mesh(new T.CylinderGeometry(r - lip + 0.004, r - lip + 0.004, w * 0.8, 24), alloy));
      for (let i = 0; i < (race ? 9 : 5); i++) { const m = new T.Mesh(BOX, race ? carbon : alloy); m.scale.set((r - lip) * 2, 0.024, race ? 0.03 : 0.07); m.rotation.y = i / (race ? 9 : 5) * Math.PI; m.position.y = face * (w * 0.42); spin.add(m); }
      const hub = new T.Mesh(new T.CylinderGeometry(race ? 0.045 : 0.07, 0.07, 0.05, 12), carbon); hub.position.y = face * (w * 0.45); spin.add(hub);
      if (stripe != null) for (const [from, to] of [[0.2, 2.6], [3.34, 5.74]]) { const ring = new T.Mesh(new T.RingGeometry(r - 0.078, r - 0.055, 24, 1, from, to - from), new T.MeshStandardMaterial({ color: stripe, emissive: stripe, emissiveIntensity: 0.12, roughness: 0.6, side: T.DoubleSide })); ring.rotation.x = Math.PI / 2; ring.position.y = face * (w / 2 + 0.004); spin.add(ring); }
      wheels.push({ pivot, spin, r, steer }); return pivot; };

    let brakeLamps = [tail];
    if (race) {
      const V = (x, y, z) => new T.Vector3(x, y, z);
      // the tub: a long low nose, the shoulders of the cockpit, and in to a narrow gearbox
      flow(body, [[2.86, 0.075, 0.2, 0.3, 2.6], [2.6, 0.115, 0.18, 0.36, 3], [2.1, 0.15, 0.2, 0.46, 3.4], [1.5, 0.2, 0.2, 0.56, 3.8], [0.95, 0.27, 0.17, 0.645, 4], [0.5, 0.345, 0.14, 0.685, 4.2], [0.1, 0.37, 0.13, 0.7, 4], [-0.5, 0.36, 0.13, 0.7, 4], [-1.1, 0.29, 0.13, 0.64, 3.4], [-1.8, 0.17, 0.16, 0.52, 3], [-2.4, 0.085, 0.24, 0.42, 2.6]], paint, 36);
      // the airbox over the driver's head, running down into the engine cover, with a thin fin behind it
      flow(body, [[-0.42, 0.115, 0.66, 1.03, 2.5], [-0.62, 0.15, 0.6, 1.05, 2.5], [-1.0, 0.16, 0.56, 0.98, 2.3], [-1.5, 0.115, 0.5, 0.8, 2.2], [-2.0, 0.06, 0.42, 0.62, 2], [-2.3, 0.03, 0.38, 0.5, 2]], paint, 30);
      plate(body, [[-0.85, 0.98], [-1.5, 0.96], [-2.12, 0.88], [-2.16, 0.6], [-1.6, 0.72], [-1.1, 0.86]], 0.006, paint, 0, 0.012);
      const mouth = ball(body, 0.1, -0.425, 0, 0.92, carbon, 0.25, 0.92, 1.0); mouth.userData.dark = 1;
      // sidepods: wide shoulders over a deep undercut, falling away to the back between the wheels
      for (const q of [-1, 1]) { flow(body, [[0.66, 0.2, 0.33, 0.55, 4.6, q * 0.545], [0.4, 0.26, 0.28, 0.575, 4.6, q * 0.585], [-0.1, 0.285, 0.21, 0.565, 4.2, q * 0.6], [-0.7, 0.265, 0.15, 0.49, 3.6, q * 0.57], [-1.25, 0.2, 0.13, 0.37, 3, q * 0.48], [-1.75, 0.1, 0.13, 0.25, 2.6, q * 0.36]], paint, 28);
        flow(body, [[0.672, 0.165, 0.365, 0.52, 5, q * 0.55], [0.64, 0.165, 0.365, 0.52, 5, q * 0.55]], carbon, 20, 1); // the intake
        // the floor's raised edge, its little fences, and the turning vanes ahead of the pod
        plate(body, [[0.98, 0.09], [0.86, 0.3], [0.6, 0.24], [0.2, 0.15], [-1.12, 0.13], [-1.2, 0.085], [0.9, 0.075]], q * 0.79 - 0.006, carbon, q * 0.05); for (let i = 0; i < 3; i++) plate(body, [[1.02 - i * 0.05, 0.1], [0.94 - i * 0.05, 0.36 - i * 0.03], [0.76 - i * 0.05, 0.33 - i * 0.03], [0.74 - i * 0.05, 0.1]], q * (0.36 + i * 0.13), carbon, q * 0.05); }
      { const fl = new T.Shape([[1.0, -0.3], [0.86, -0.78], [-1.15, -0.8], [-1.35, -0.55], [-2.3, -0.52], [-2.3, 0.52], [-1.35, 0.55], [-1.15, 0.8], [0.86, 0.78], [1.0, 0.3]].map(q => new T.Vector2(...q))), m = new T.Mesh(new T.ExtrudeGeometry(fl, { depth: 0.025, bevelEnabled: false }), carbon); m.position.z = 0.075; add(body, m); }
      foil(body, [[-0.5, -1.75, 0.1, 0.72, -0.3, 0.03], [0.5, -1.75, 0.1, 0.72, -0.3, 0.03]], carbon); for (const y of [-0.5, -0.25, 0, 0.25, 0.5]) plate(body, [[-1.8, 0.08], [-2.5, 0.08], [-2.5, 0.31], [-2.35, 0.29]], y, carbon); // the diffuser and its strakes
      // the cockpit: a dark opening with a padded rim, the seat, the driver's helmet and visor, the wheel in their gloves
      const pad = new T.MeshStandardMaterial({ color: 0x1b1d22, roughness: 0.75, side: T.DoubleSide }), suit = new T.MeshStandardMaterial({ color: skin.two, roughness: 0.72 }), glove = new T.MeshStandardMaterial({ color: skin.base, roughness: 0.6 });
      ball(body, 0.3, 0.12, 0, 0.665, pad, 1.75, 0.86, 0.14); for (const q of [-1, 1]) tube(body, [[0.6, q * 0.12, 0.7], [0.35, q * 0.25, 0.715], [-0.1, q * 0.27, 0.73], [-0.36, q * 0.2, 0.77]], 0.04, pad, 14); ball(body, 0.17, -0.34, 0, 0.8, pad, 0.6, 1.2, 0.8);
      ball(body, 0.142, -0.11, 0, 0.83, accent, 1.12, 0.94, 1.02); ball(body, 0.145, -0.085, 0, 0.838, glass, 1.05, 0.93, 0.36); tube(body, [[-0.265, 0, 0.86], [-0.2, 0, 0.945], [-0.1, 0, 0.983], [0.0, 0, 0.96]], 0.02, second, 10); loft(body, [[-0.18, 0.17, 0.56, 0.71, 3], [0.08, 0.2, 0.54, 0.7, 3]], suit);
      const rack = new T.Group(); rack.position.set(0.33, 0, 0.665); rack.rotation.y = -0.42; body.add(rack); { const wheelMat = new T.MeshStandardMaterial({ color: 0x1a1b1f, roughness: 0.5 }), scr = new T.MeshBasicMaterial({ color: new T.Color(0x7fd6ff).multiplyScalar(night ? 0.7 : 0.5) }); box(rack, 0.03, 0.27, 0.13, 0, 0, 0, wheelMat); box(rack, 0.012, 0.1, 0.055, -0.02, 0, 0.022, scr); for (const [y, c] of [[-0.06, 0xff3b30], [-0.03, 0xffcc00], [0.03, 0x34c759], [0.06, 0x3a86ff]]) box(rack, 0.01, 0.012, 0.012, -0.02, y, -0.035, new T.MeshBasicMaterial({ color: c })); for (const q of [-1, 1]) { ball(rack, 0.045, -0.01, q * 0.15, 0.005, glove, 1.1, 0.8, 1.35); } } for (const q of [-1, 1]) rod(body, V(0.31, q * 0.15, 0.65), V(0.02, q * 0.21, 0.62), 0.042, suit);
      const halo = [[0.62, 0, 0.67], [0.56, 0, 0.86], [0.5, 0.02, 0.925]]; tube(body, halo, 0.026, carbon, 10); tube(body, [[-0.42, 0.29, 0.77], [-0.2, 0.31, 0.88], [0.15, 0.275, 0.935], [0.42, 0.14, 0.945], [0.5, 0, 0.945], [0.42, -0.14, 0.945], [0.15, -0.275, 0.935], [-0.2, -0.31, 0.88], [-0.42, -0.29, 0.77]], 0.034, second, 44, 1);
      { const t = box(body, 0.13, 0.05, 0.05, -0.6, 0, 1.09, accent); t.rotation.y = 0.05; box(body, 0.03, 0.03, 0.05, -0.6, 0, 1.05, carbon); } // the camera pod
      // front wing: four elements that dip and twist from the nose to the tips, on two pylons, between curved plates
      const span = [-0.95, -0.7, -0.42, -0.14, 0, 0.14, 0.42, 0.7, 0.95];
      foil(body, span.map(y => { const a = Math.abs(y); return [y, 2.86 - a * a * 0.28, 0.115 + (a < 0.2 ? 0.055 : 0.02 * Math.cos(a * 4)), 0.3, -0.06 - a * 0.03, 0.09]; }), carbon);
      for (const q of [-1, 1]) for (let e = 0; e < 3; e++) foil(body, [0.13, 0.35, 0.6, 0.93].map(a => [q * a, 2.63 - e * 0.13 - a * a * 0.24, 0.165 + e * 0.05 + a * 0.012, 0.19 - e * 0.015, -0.26 - e * 0.2 + (a < 0.2 ? 0.16 : 0), 0.075]), e === 2 ? second : e === 1 ? accent : carbon);
      for (const q of [-1, 1]) { plate(body, [[2.72, 0.07], [2.66, 0.2], [2.4, 0.33], [2.12, 0.35], [2.06, 0.07]], q * 0.955 - 0.006, paint, q * 0.045); rod(body, V(2.72, q * 0.055, 0.15), V(2.6, q * 0.05, 0.25), 0.02, carbon); }
      // rear wing: a dished main plane and flap on a swan neck, big curved plates, the lower beam, and the rain light under it
      const rs = [-0.5, -0.36, -0.15, 0, 0.15, 0.36, 0.5], dish = y => -0.05 * Math.cos(Math.min(1, Math.abs(y) / 0.5) * Math.PI / 2) + 0.02;
      foil(body, rs.map(y => [y, -2.18, 0.865 + dish(y), 0.34, -0.2, 0.09]), carbon); foil(body, rs.map(y => [y, -2.47, 0.955 + dish(y) * 0.6, 0.2, -0.72, 0.08]), second); foil(body, [[-0.44, -2.3, 0.4, 0.2, -0.35, 0.09], [0, -2.3, 0.46, 0.2, -0.35, 0.09], [0.44, -2.3, 0.4, 0.2, -0.35, 0.09]], carbon);
      for (const q of [-1, 1]) { plate(body, [[-2.1, 0.5], [-2.12, 0.86], [-2.2, 0.98], [-2.66, 1.06], [-2.68, 0.66], [-2.5, 0.3], [-2.3, 0.28]], q * 0.515 - 0.006, accent, q * 0.012); box(body, 0.012, 0.014, 0.26, -2.685, q * 0.527, 0.84, tail); }
      tube(body, [[-2.12, 0, 0.44], [-2.2, 0, 0.7], [-2.3, 0, 0.92], [-2.42, 0, 0.9]], 0.022, carbon, 14); box(body, 0.05, 0.13, 0.17, -2.5, 0, 0.36, carbon); for (let i = 0; i < 3; i++) box(body, 0.03, 0.1, 0.035, -2.525, 0, 0.305 + i * 0.052, tail);
      for (const q of [-1, 1]) { tube(body, [[0.42, q * 0.34, 0.68], [0.46, q * 0.48, 0.74], [0.46, q * 0.58, 0.76]], 0.011, carbon, 8); ball(body, 0.09, 0.46, q * 0.63, 0.775, second, 0.55, 1.15, 0.46); box(body, 0.008, 0.15, 0.055, 0.408, q * 0.63, 0.775, glass);
        ball(body, 0.035, 2.02, q * 0.15, 0.36, head, 1.3, 0.6, 0.7); } // mirrors, and a small lamp each side of the nose for the dark
      // the wheels stand clear of the body on slim arms, a duct behind each front one
      for (const [x, y, r, w, st] of [[1.78, 0.82, 0.355, 0.33, 1], [1.78, -0.82, 0.355, 0.33, 1], [-1.58, 0.8, 0.36, 0.42, 0], [-1.58, -0.8, 0.36, 0.42, 0]]) { wheel(x, y, r, w, st, wet ? 0x2f7bff : 0xf6c343); const q = Math.sign(y), inb = st ? 0.15 : 0.2, out = y - q * (w / 2 + 0.01), arm = (a, b, c) => { const m = rod(body, a, b, 0.021, c || carbon); m.scale.set(1, 1, 0.42); return m; };
        arm(V(x + 0.3, q * inb, st ? 0.42 : 0.42), V(x + 0.02, out, 0.47)); arm(V(x - 0.32, q * (inb + 0.02), st ? 0.45 : 0.42), V(x - 0.02, out, 0.47)); arm(V(x + 0.26, q * inb, 0.22), V(x + 0.03, out, 0.23)); arm(V(x - 0.34, q * (inb + 0.04), 0.24), V(x - 0.02, out, 0.22)); arm(V(x - 0.02, q * inb, st ? 0.44 : 0.22), V(x, out, st ? 0.22 : 0.45)); ball(body, 0.17, x - 0.02, out - q * 0.02, 0.35, carbon, 1.05, 0.3, 1.05); if (st) foil(body, [[q * 0.62, x + 0.3, 0.6, 0.5, 0.1, 0.05], [q * 0.8, x + 0.32, 0.735, 0.62, 0.02, 0.05]], carbon); }
      g.userData.rack = rack; g.userData.lamps = { x: 2.06, y: 0.16, z: 0.36 };
    } else if (spec.shape === 'quad') {
      loft(body, [[0.85, 0.2, 0.5, 0.74], [0.4, 0.27, 0.42, 0.86], [-0.2, 0.25, 0.42, 0.8], [-0.85, 0.2, 0.46, 0.7]], paint);
      box(body, 1.5, 0.5, 0.1, 0, 0, 0.36, carbon); loft(body, [[0.05, 0.2, 0.8, 0.93, 3], [-0.75, 0.22, 0.8, 0.92, 3]], carbon); // the frame and the seat
      for (const [x, y] of [[0.72, 0.5], [0.72, -0.5], [-0.72, 0.5], [-0.72, -0.5]]) { wheel(x, y, 0.33, 0.3, x > 0 ? 1 : 0); ball(body, 0.4, x, y, 0.56, paint, 1.1, 0.52, 0.42); rod(body, new T.Vector3(x, Math.sign(y) * 0.2, 0.4), new T.Vector3(x, y - Math.sign(y) * 0.16, 0.33), 0.03, carbon); }
      rod(body, new T.Vector3(0.5, 0, 0.84), new T.Vector3(0.32, 0, 1.2), 0.03, carbon); rod(body, new T.Vector3(0.32, -0.42, 1.2), new T.Vector3(0.32, 0.42, 1.2), 0.025, carbon); box(body, 0.5, 0.56, 0.04, 0.86, 0, 0.82, carbon); box(body, 0.06, 0.28, 0.12, 0.98, 0, 0.66, head);
      // the rider
      const suit = new T.MeshStandardMaterial({ color: 0x23252b, roughness: 0.7 }); loft(body, [[0.0, 0.2, 0.92, 1.1, 3], [-0.12, 0.21, 1.1, 1.52, 3], [-0.02, 0.17, 1.52, 1.62, 3]], suit); ball(body, 0.17, 0.06, 0, 1.76, accent); ball(body, 0.172, 0.1, 0, 1.765, glass, 0.88, 0.9, 0.42);
      for (const s of [-1, 1]) { rod(body, new T.Vector3(-0.04, s * 0.2, 1.5), new T.Vector3(0.3, s * 0.4, 1.22), 0.05, suit); rod(body, new T.Vector3(-0.12, s * 0.16, 0.98), new T.Vector3(0.1, s * 0.3, 0.62), 0.07, suit); }
      box(body, 0.05, 0.3, 0.08, -0.9, 0, 0.66, tail);
    } else {
      // Road cars, told apart by proportion. L long, W wide; nose, bonnet, roof and boot heights; where the cabin starts and ends (as a
      // share of the length from the middle); how far the tail drops; and whether it carries a wing.
      const S = { coupe: { L: 4.5, W: 0.93, nose: 0.6, hood: 0.78, roof: 1.24, deck: 0.9, c0: 0.2, c1: -0.36, wing: 1, r: 0.34 },
        super: { L: 4.55, W: 0.99, nose: 0.5, hood: 0.66, roof: 1.1, deck: 0.84, c0: 0.3, c1: -0.26, wing: 1, r: 0.35 },
        hatch: { L: 3.95, W: 0.88, nose: 0.66, hood: 0.86, roof: 1.42, deck: 1.3, c0: 0.2, c1: -0.47, wing: 0, r: 0.32 },
        sedan: { L: 4.65, W: 0.91, nose: 0.66, hood: 0.84, roof: 1.4, deck: 0.94, c0: 0.2, c1: -0.3, wing: 0, r: 0.33 },
        mini: { L: 3.4, W: 0.83, nose: 0.7, hood: 0.9, roof: 1.42, deck: 1.32, c0: 0.22, c1: -0.47, wing: 0, r: 0.3 } }[spec.shape] || { L: 4.4, W: 0.9, nose: 0.62, hood: 0.8, roof: 1.3, deck: 0.92, c0: 0.2, c1: -0.34, wing: 0, r: 0.33 };
      const { L, W, r } = S, h = L / 2, low = 0.2;
      loft(body, [[h, W * 0.62, low + 0.14, S.nose, 4], [h - 0.28, W * 0.92, low + 0.02, S.nose + 0.1, 4.6], [h * 0.62, W, low, S.hood, 5], [S.c0 * L, W, low, S.hood + 0.05, 5], [S.c1 * L, W, low, S.deck, 5], [-h + 0.3, W * 0.94, low + 0.02, S.deck - 0.02, 4.6], [-h, W * 0.7, low + 0.16, S.deck - 0.1, 4]], paint);
      // the cabin: dark glass, with the roof skin laid over the top of it
      const cabin = [[S.c0 * L + 0.42, W * 0.66, S.hood, S.hood + 0.06, 4], [S.c0 * L - 0.12, W * 0.76, S.hood, S.roof - 0.06, 4.4], [lerp(S.c0, S.c1, 0.45) * L, W * 0.78, S.hood, S.roof, 4.4], [S.c1 * L + 0.2, W * 0.75, S.deck - 0.02, S.roof - 0.05, 4.4], [S.c1 * L - (S.deck > 1.2 ? 0.18 : 0.5), W * 0.66, S.deck - 0.04, S.deck + 0.05, 4]];
      loft(body, cabin, glass); loft(body, [[cabin[1][0] - 0.06, W * 0.7, S.roof - 0.1, S.roof - 0.03, 5], [cabin[2][0], W * 0.72, S.roof - 0.06, S.roof + 0.012, 5], [cabin[3][0] + 0.04, W * 0.69, S.roof - 0.1, S.roof - 0.035, 5]], paint);
      for (const s of [-1, 1]) for (const x of [cabin[1][0] - 0.12, cabin[3][0]]) rod(body, new T.Vector3(x + (x > 0 ? 0.5 : -0.25), s * W * 0.72, S.hood + 0.02), new T.Vector3(x, s * W * 0.7, S.roof - 0.07), 0.035, paint); // the pillars
      box(body, L * 0.9, W * 1.96, 0.06, 0, 0, low - 0.02, carbon); // the sill line and underside
      for (const s of [-1, 1]) { box(body, 0.06, W * 0.52, 0.11, h - 0.1, s * W * 0.5, S.nose - 0.06, head).rotation.z = -s * 0.5; box(body, 0.05, W * 0.6, 0.09, -h + 0.06, s * W * 0.5, S.deck - 0.16, tail).rotation.z = s * 0.4; rod(body, new T.Vector3(S.c0 * L + 0.2, s * W * 0.9, S.hood + 0.08), new T.Vector3(S.c0 * L + 0.26, s * (W + 0.14), S.hood + 0.12), 0.02, paint); box(body, 0.1, 0.16, 0.1, S.c0 * L + 0.26, s * (W + 0.16), S.hood + 0.13, paint); }
      box(body, 0.03, W * 0.9, 0.16, h + 0.005, 0, low + 0.22, carbon); box(body, 0.03, W * 1.0, 0.14, -h - 0.005, 0, low + 0.16, carbon); // grille and rear valance
      if (S.wing) { box(body, 0.34, W * 1.86, 0.035, -h + 0.22, 0, S.deck + 0.26, carbon).rotation.y = -0.12; for (const s of [-1, 1]) box(body, 0.12, 0.04, 0.26, -h + 0.26, s * W * 0.66, S.deck + 0.12, carbon); }
      for (const [x, y, st] of [[h - 0.82, W - 0.06, 1], [h - 0.82, -W + 0.06, 1], [-h + 0.78, W - 0.06, 0], [-h + 0.78, -W + 0.06, 0]]) wheel(x, y, r, 0.24, st);
    }

    // at night: pools of light thrown ahead on the road, and a red glow behind
    if (night && !wet && !o.lit) { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'), gr = x.createRadialGradient(32, 32, 2, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.4, 'rgba(255,255,255,.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = gr; x.fillRect(0, 0, 64, 64); const t = new T.CanvasTexture(c);
      const pool = (len, wid, px, color, op) => { const m = new T.Mesh(new T.PlaneGeometry(len, wid), new T.MeshBasicMaterial({ map: t, color, transparent: true, opacity: op, blending: T.AdditiveBlending, depthWrite: false })); m.position.set(px, 0, 0.09); m.renderOrder = 9; g.add(m); };
      pool(26, 9, 14, 0xfff0c8, 0.2); pool(6, 4, -4, 0xff2222, 0.12); }
    const soft = (() => { const c = document.createElement('canvas'); c.width = 128; c.height = 64; const x = c.getContext('2d'); x.filter = 'blur(7px)'; x.fillStyle = '#000'; x.fillRect(16, 14, 96, 36); return new T.CanvasTexture(c); })();
    const shadow = new T.Mesh(new T.PlaneGeometry(6.4, 2.9), new T.MeshBasicMaterial({ map: soft, color: 0x000000, transparent: true, opacity: wet ? 0.75 : night ? 0.5 : 0.35, depthWrite: false })); shadow.position.z = 0.08; shadow.renderOrder = 8; g.add(shadow);

    // Everything that does not move against its neighbours becomes one mesh to a material: a car of a hundred and fifty parts is drawn in about twenty.
    const fuse = (root, stop) => { const by = new Map(), out = []; root.updateMatrixWorld(true); const inv = new T.Matrix4().copy(root.matrixWorld).invert(), walk = (x) => { for (const k of [...x.children]) { if (stop && stop.has(k)) continue; if (k.isMesh && !k.material.transparent) { const l = by.get(k.material) || []; l.push(k); by.set(k.material, l); out.push(k); } walk(k); } }; walk(root);
      for (const [mat, list] of by) { const pos = [], nor = [], idx = [], v = new T.Vector3(), nm = new T.Matrix3(), m4 = new T.Matrix4(); let base = 0;
        for (const k of list) { m4.multiplyMatrices(inv, k.matrixWorld); nm.getNormalMatrix(m4); const P = k.geometry.attributes.position, N = k.geometry.attributes.normal, I = k.geometry.index, flip = m4.determinant() < 0; for (let i = 0; i < P.count; i++) { v.fromBufferAttribute(P, i).applyMatrix4(m4); pos.push(v.x, v.y, v.z); v.fromBufferAttribute(N, i).applyMatrix3(nm).normalize(); nor.push(v.x, v.y, v.z); } const c = I ? I.count : P.count; for (let i = 0; i < c; i += 3) { const a = I ? I.getX(i) : i, b = I ? I.getX(i + 1) : i + 1, d = I ? I.getX(i + 2) : i + 2; flip ? idx.push(base + a, base + d, base + b) : idx.push(base + a, base + b, base + d); } base += P.count; }
        const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); geo.setAttribute('normal', new T.Float32BufferAttribute(nor, 3)); geo.setAttribute('uv', new T.Float32BufferAttribute(new Float32Array(pos.length / 3 * 2), 2)); geo.setIndex(idx); const m = new T.Mesh(geo, mat); m.castShadow = true; root.add(m); }
      for (const k of out) k.parent.remove(k); };
    { const rack = g.userData.rack; if (rack) fuse(rack); fuse(body, rack ? new Set([rack]) : null); for (const w of wheels) fuse(w.spin); }

    // what moves: the wheels turn with the road and the front pair steer; the body leans out of a corner and dips under braking
    let lean = 0, dip = 0, turn = 0, glow = 0, clock = Math.random();
    g.userData.update = (dt, s) => { const v = s.v || 0, st = clamp(s.steer || 0, -1, 1), k = Math.min(1, dt * 8);
      turn = lerp(turn, st * 0.3 * clamp(1.2 - v / 90, 0.25, 1), k); lean = lerp(lean, -st * clamp(v / 60, 0, 1) * 0.05, k); dip = lerp(dip, s.braking ? 0.022 : -0.004 * clamp(v / 40, 0, 1), k);
      for (const w of wheels) { w.spin.rotation.y += v / w.r * dt; if (w.steer) w.pivot.rotation.z = turn; }
      body.rotation.x = lean; body.rotation.y = dip;
      if (g.userData.rack) g.userData.rack.rotation.x = -turn * 4;
      glow = lerp(glow, s.braking ? 1 : 0, Math.min(1, dt * 14)); clock += dt; tail.emissiveIntensity = wet && !s.braking && race ? (clock * 4 % 1 < 0.5 ? rest * 1.5 : rest * 0.35) : rest + glow * (wet ? 14 : night ? 4 : 3.5); }; // in the wet a racer's rain light flashes
    return g;
  }

  window.FBCars = { build, LIVERIES };
})();
