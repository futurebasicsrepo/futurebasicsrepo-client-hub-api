/* City Circuit: the cars (docs/race.md).
 *
 * Each car is built here from its description in game.js (CARS): a smooth body lofted through a row of cross-sections, glossy paint that
 * mirrors the sky, dark glass, tyres on rims that turn with the road and steer, lamps that glow at night and brake lights that come on.
 * They are our own shapes: an open-wheel racer, a quad, road cars (roadcars.js, stable.js) and motorcycles (bikes.js), not copies of any maker's model.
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
  function livery(T, L, half) { // half: a rival on a phone, never seen that close
    const W = half ? 768 : 1536, H = half ? 151 : 302, c = document.createElement('canvas'); c.width = W; c.height = H * 2; const g = c.getContext('2d'), X = m => (m - FLANK.x0) / FLANK.len * W, Z = m => H - m / FLANK.high * H, k = W / FLANK.len;
    const side = left => { g.fillStyle = css(L.base); g.fillRect(0, 0, W, H);
      // the dark sweeps up from the floor to the back, with a line of the second colour riding on it
      const sweep = up => { g.beginPath(); g.moveTo(X(2.9), Z(0.2 + up)); g.bezierCurveTo(X(1.6), Z(0.24 + up), X(0.9), Z(0.17 + up), X(0.3), Z(0.2 + up)); g.bezierCurveTo(X(-0.6), Z(0.26 + up), X(-1.0), Z(0.5 + up), X(-1.7), Z(0.98 + up * 1.4)); g.lineTo(X(-2.7), Z(1.3)); g.lineTo(X(-2.7), Z(0)); g.lineTo(X(2.9), Z(0)); g.closePath(); };
      g.fillStyle = css(L.two); sweep(0.055); g.fill(); g.fillStyle = css(L.low); sweep(0); g.fill();
      // a flash of the second colour over the nose
      g.fillStyle = css(L.two); g.beginPath(); g.moveTo(X(2.9), Z(0.6)); g.lineTo(X(2.35), Z(0.6)); g.lineTo(X(2.15), Z(0.1)); g.lineTo(X(2.9), Z(0.1)); g.closePath(); g.fill();
      const text = (t, x, z, size, col, max, it) => { g.font = `${it ? 'italic ' : ''}900 ${Math.round(size * k)}px "Arial Black", Arial, Helvetica, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = col; g.save(); g.translate(X(x), Z(z)); if (left) g.scale(-1, 1); g.fillText(t, 0, 0, max * k); g.restore(); };
      const named = (x, z, size, col, wide) => { if (L.name !== 'FUTURE BASICS' || !window.FBWord) return text(L.name, x, z, size, col, wide); g.save(); g.translate(X(x), Z(z)); if (left) g.scale(-1, 1); window.FBWord.draw(g, 0, 0, wide * k, col); g.restore(); }; // ours is the wordmark, never type
      const pale = c => ((c >> 16 & 255) * 0.3 + (c >> 8 & 255) * 0.59 + (c & 255) * 0.11) > 130, ink = pale(L.base) ? '#101114' : '#ffffff';
      named(-0.05, 0.36, 0.17, ink, 1.12); text(String(L.no), 1.32, 0.40, 0.2, ink, 0.4, 1); text(String(L.no), -0.98, 0.82, 0.24, ink, 0.4, 1); named(1.95, 0.33, 0.055, ink, 0.4); };
    for (const [y, left] of [[H, false], [0, true]]) { g.save(); g.translate(0, y); g.beginPath(); g.rect(0, 0, W, H); g.clip(); side(left); g.restore(); }
    const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; return t;
  }

  function build(T, spec, o = {}) {
    const night = Boolean(o.night), wet = Boolean(o.wet), race = spec.shape === 'open', skin = race ? (o.livery || { ...LIVERIES[0] }) : null, g = new T.Group(), body = new T.Group(); g.add(body);
    // (the player's car is lacquered: a clear coat over the paint. The others are the same colours in plainer paint, which is half the work to draw.)
    const Paint = o.plain ? T.MeshStandardMaterial : T.MeshPhysicalMaterial, coat = o.plain ? { roughness: 0.2 } : { clearcoat: 1, clearcoatRoughness: 0.1 };
    const paint = new Paint({ color: race ? 0xffffff : spec.color, metalness: race ? 0.15 : 0.45, roughness: 0.32, envMapIntensity: 1.25, side: T.DoubleSide, ...coat });
    const accent = new Paint({ color: race ? skin.two : spec.accent ?? 0xf4f4f0, metalness: 0.2, roughness: 0.36, side: T.DoubleSide, ...coat });
    const second = race ? new Paint({ color: skin.base, metalness: 0.2, roughness: 0.32, side: T.DoubleSide, ...coat }) : paint;
    if (race) { const art = livery(T, skin, o.plain && window.FBLook && window.FBLook.hand && window.FBLook.hand()); paint.map = art; paint.onBeforeCompile = sh => { sh.uniforms.uArt = { value: art }; sh.vertexShader = 'varying vec3 vFbB;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n#ifdef FB_REST\nvFbB = rest;\n#else\nvFbB = position;\n#endif');
      sh.fragmentShader = 'uniform sampler2D uArt; varying vec3 vFbB;\n' + sh.fragmentShader.replace('#include <map_fragment>', `{ vec2 a = vec2((vFbB.x - (${FLANK.x0.toFixed(2)})) / ${FLANK.len.toFixed(2)}, clamp(vFbB.z / ${FLANK.high.toFixed(2)}, 0.01, 0.99) * 0.5); vec2 dx = dFdx(a), dy = dFdy(a); if (vFbB.y > 0.0) a.y += 0.5; diffuseColor *= textureGrad(uArt, a, dx, dy); }`); }; paint.customProgramCacheKey = () => 'livery'; }
    const carbon = new T.MeshStandardMaterial({ color: 0x131418, metalness: 0.45, roughness: 0.36, side: T.DoubleSide });
    const glass = new T.MeshPhysicalMaterial({ color: 0x0a0e14, metalness: 0.9, roughness: 0.06, envMapIntensity: 1.8, clearcoat: 1, side: T.DoubleSide });
    const rubber = new T.MeshStandardMaterial({ color: 0x0e0e10, roughness: wet ? 0.38 : 0.92, metalness: 0 });
    const alloy = new T.MeshStandardMaterial({ color: spec.rim ?? (race ? 0x2a2c31 : spec.shape === 'quad' ? 0x34373c : 0x9a9ea6), metalness: 0.95, roughness: 0.34 });
    const lamp = (color, power) => new T.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: power, roughness: 0.3 });
    const head = lamp(0xfff4d6, wet ? 14 : night ? 2.6 : 1.1), rest = wet ? 9 : night ? 1.4 : 0.5, tail = lamp(0xff1a1a, rest); tail.color.setHex(0x3a0406);
    const BOX = new T.BoxGeometry(1, 1, 1);
    // what can come off in a crash is built in a group of its own (crash.js); on a car that is never hit it is all one body
    const loose = {}, part = name => { if (!o.wreck || o.plain) return body; if (!loose[name]) { loose[name] = new T.Group(); body.add(loose[name]); } return loose[name]; }, skins = [paint, accent, second];
    // the driver, and what hides the view from where they sit: put away when the picture is from the driver's seat (cabin.js draws the inside)
    const mine = Boolean(o.wreck && !o.plain), driver = mine ? new T.Group() : body; if (mine) body.add(driver);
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
      const lip = race ? 0.115 : 0.165, pr = [[r - lip, -w / 2 + 0.012], [r - lip * 0.6, -w / 2], [r - 0.035, -w / 2 + 0.008], [r - 0.01, -w / 2 + 0.035], [r, -w / 2 + 0.075], ...(wet ? [-0.3, -0.1, 0.1, 0.3].flatMap(u => [[r, u * w * 0.8 - 0.012], [r - 0.012, u * w * 0.8 - 0.008], [r - 0.012, u * w * 0.8 + 0.008], [r, u * w * 0.8 + 0.012]]) : []), [r, w / 2 - 0.075], [r - 0.01, w / 2 - 0.035], [r - 0.035, w / 2 - 0.008], [r - lip * 0.6, w / 2], [r - lip, w / 2 - 0.012]].map(([a, b]) => new T.Vector2(a, b));
      add(spin, new T.Mesh(new T.LatheGeometry(pr, 32), rubber)); const face = y > 0 ? 1 : -1;
      add(spin, new T.Mesh(new T.CylinderGeometry(r - lip + 0.004, r - lip + 0.004, w * 0.8, 24), alloy));
      for (let i = 0; i < (race ? 9 : 5); i++) { const m = new T.Mesh(BOX, race ? carbon : alloy); m.scale.set((r - lip) * 2, 0.024, race ? 0.03 : 0.07); m.rotation.y = i / (race ? 9 : 5) * Math.PI; m.position.y = face * (w * 0.42); spin.add(m); }
      const hub = new T.Mesh(new T.CylinderGeometry(race ? 0.045 : 0.07, 0.07, 0.05, 12), carbon); hub.position.y = face * (w * 0.45); spin.add(hub);
      if (stripe != null) for (const [from, to] of [[0.2, 2.6], [3.34, 5.74]]) { const ring = new T.Mesh(new T.RingGeometry(r - 0.078, r - 0.055, 24, 1, from, to - from), new T.MeshStandardMaterial({ color: stripe, emissive: stripe, emissiveIntensity: 0.12, roughness: 0.6, side: T.DoubleSide })); ring.rotation.x = Math.PI / 2; ring.position.y = face * (w / 2 + 0.004); spin.add(ring); }
      wheels.push({ pivot, spin, r, steer }); return pivot; };

    let road = null, bike = null;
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
      { // the opening: dark right up to the padding, whichever way it is looked into
        const rim = [[0.62, 0.10], [0.52, 0.165], [0.35, 0.25], [0.12, 0.272], [-0.1, 0.27], [-0.36, 0.20]], pos = [], idx = []; for (const [x, y] of rim) for (let j = 0; j <= 8; j++) pos.push(x, y * (j / 4 - 1), 0.7075); for (let i = 0; i < rim.length - 1; i++) for (let j = 0; j < 8; j++) { const q = i * 9 + j; idx.push(q, q + 1, q + 9, q + 1, q + 10, q + 9); }
        const pit = new T.BufferGeometry(); pit.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); pit.setIndex(idx); pit.computeVertexNormals(); add(driver, new T.Mesh(pit, new T.MeshStandardMaterial({ color: 0x08090a, roughness: 1, side: T.DoubleSide }))); }
      for (const q of [-1, 1]) tube(driver, [[0.6, q * 0.12, 0.7], [0.35, q * 0.25, 0.715], [-0.1, q * 0.27, 0.73], [-0.36, q * 0.2, 0.77]], 0.04, pad, 14); for (const q of [-1, 1]) ball(driver, 0.04, 0.6, q * 0.12, 0.7, pad); ball(driver, 0.17, -0.34, 0, 0.8, pad, 0.6, 1.2, 0.8);
      { const lid = window.FBGear.lid(T, { base: skin.two, flash: skin.base, trim: skin.low, plain: Boolean(o.plain) || !mine }); lid.position.set(-0.095, 0, 0.845); lid.rotation.y = 0.05; driver.add(lid); }
      // the shoulders, the yoke that holds the head in a crash, and the belts
      flow(driver, [[-0.31, 0.13, 0.58, 0.735, 2.1], [-0.22, 0.205, 0.55, 0.757, 2.1], [-0.10, 0.232, 0.52, 0.742, 2.1], [0.02, 0.215, 0.50, 0.700, 2.1], [0.16, 0.17, 0.48, 0.64, 2.1]], suit, 30, 6);
      tube(driver, [[0.05, 0.088, 0.712], [-0.06, 0.100, 0.752], [-0.19, 0.090, 0.770], [-0.245, 0, 0.785], [-0.19, -0.090, 0.770], [-0.06, -0.100, 0.752], [0.05, -0.088, 0.712]], 0.019, carbon, 26);
      const rack = new T.Group(); rack.position.set(0.33, 0, 0.665); rack.rotation.y = -0.42; driver.add(rack); { const wheelMat = new T.MeshStandardMaterial({ color: 0x1a1b1f, roughness: 0.5 }), scr = new T.MeshBasicMaterial({ color: new T.Color(0x7fd6ff).multiplyScalar(night ? 0.7 : 0.5) }); box(rack, 0.03, 0.27, 0.13, 0, 0, 0, wheelMat); box(rack, 0.012, 0.1, 0.055, -0.02, 0, 0.022, scr); for (const [y, c] of [[-0.06, 0xff3b30], [-0.03, 0xffcc00], [0.03, 0x34c759], [0.06, 0x3a86ff]]) box(rack, 0.01, 0.012, 0.012, -0.02, y, -0.035, new T.MeshBasicMaterial({ color: c })); for (const q of [-1, 1]) { ball(rack, 0.045, -0.01, q * 0.15, 0.005, glove, 1.1, 0.8, 1.35); } } for (const q of [-1, 1]) rod(driver, V(0.31, q * 0.15, 0.65), V(0.02, q * 0.21, 0.62), 0.042, suit);
      const halo = [[0.62, 0, 0.67], [0.56, 0, 0.86], [0.5, 0.02, 0.925]]; tube(driver, halo, 0.026, carbon, 10); tube(driver, [[-0.60, 0.27, 0.655], [-0.42, 0.29, 0.77], [-0.2, 0.31, 0.88], [0.15, 0.275, 0.935], [0.42, 0.14, 0.945], [0.5, 0, 0.945], [0.42, -0.14, 0.945], [0.15, -0.275, 0.935], [-0.2, -0.31, 0.88], [-0.42, -0.29, 0.77], [-0.60, -0.27, 0.655]], 0.034, second, 44, 1);
      { const t = box(body, 0.13, 0.05, 0.05, -0.6, 0, 1.09, accent); t.rotation.y = 0.05; box(body, 0.03, 0.03, 0.05, -0.6, 0, 1.05, carbon); } // the camera pod
      // front wing: four elements that dip and twist from the nose to the tips, on two pylons, between curved plates
      const nose = part('nose'), wing = part('tail');
      const span = [-0.95, -0.7, -0.42, -0.14, 0, 0.14, 0.42, 0.7, 0.95];
      foil(nose, span.map(y => { const a = Math.abs(y); return [y, 2.86 - a * a * 0.28, 0.115 + (a < 0.2 ? 0.055 : 0.02 * Math.cos(a * 4)), 0.3, -0.06 - a * 0.03, 0.09]; }), carbon);
      for (const q of [-1, 1]) for (let e = 0; e < 3; e++) foil(nose, [0.13, 0.35, 0.6, 0.93].map(a => [q * a, 2.63 - e * 0.13 - a * a * 0.24, 0.165 + e * 0.05 + a * 0.012, 0.19 - e * 0.015, -0.26 - e * 0.2 + (a < 0.2 ? 0.16 : 0), 0.075]), e === 2 ? second : e === 1 ? accent : carbon);
      for (const q of [-1, 1]) { plate(nose, [[2.72, 0.07], [2.66, 0.2], [2.4, 0.33], [2.12, 0.35], [2.06, 0.07]], q * 0.955 - 0.006, paint, q * 0.045); rod(nose, V(2.72, q * 0.055, 0.15), V(2.6, q * 0.05, 0.25), 0.02, carbon); }
      // rear wing: a dished main plane and flap on a swan neck, big curved plates, the lower beam, and the rain light under it
      const rs = [-0.5, -0.36, -0.15, 0, 0.15, 0.36, 0.5], dish = y => -0.05 * Math.cos(Math.min(1, Math.abs(y) / 0.5) * Math.PI / 2) + 0.02;
      foil(wing, rs.map(y => [y, -2.18, 0.865 + dish(y), 0.34, -0.2, 0.09]), carbon); foil(wing, rs.map(y => [y, -2.47, 0.955 + dish(y) * 0.6, 0.2, -0.72, 0.08]), second); foil(wing, [[-0.44, -2.3, 0.4, 0.2, -0.35, 0.09], [0, -2.3, 0.46, 0.2, -0.35, 0.09], [0.44, -2.3, 0.4, 0.2, -0.35, 0.09]], carbon);
      for (const q of [-1, 1]) { plate(wing, [[-2.1, 0.5], [-2.12, 0.86], [-2.2, 0.98], [-2.66, 1.06], [-2.68, 0.66], [-2.5, 0.3], [-2.3, 0.28]], q * 0.515 - 0.006, accent, q * 0.012); box(wing, 0.012, 0.014, 0.26, -2.685, q * 0.527, 0.84, tail); }
      tube(wing, [[-2.12, 0, 0.44], [-2.2, 0, 0.7], [-2.3, 0, 0.92], [-2.42, 0, 0.9]], 0.022, carbon, 14); box(wing, 0.05, 0.13, 0.17, -2.5, 0, 0.36, carbon); for (let i = 0; i < 3; i++) box(wing, 0.03, 0.1, 0.035, -2.525, 0, 0.305 + i * 0.052, tail);
      for (const q of [-1, 1]) { const M = part(q > 0 ? 'mirrorL' : 'mirrorR'); tube(M, [[0.42, q * 0.34, 0.68], [0.46, q * 0.48, 0.74], [0.46, q * 0.58, 0.76]], 0.011, carbon, 8); ball(M, 0.09, 0.46, q * 0.63, 0.775, second, 0.55, 1.15, 0.46); box(M, 0.008, 0.15, 0.055, 0.408, q * 0.63, 0.775, glass);
        ball(body, 0.035, 2.02, q * 0.15, 0.36, head, 1.3, 0.6, 0.7); } // mirrors, and a small lamp each side of the nose for the dark
      // the wheels stand clear of the body on slim arms, a duct behind each front one
      for (const [x, y, r, w, st] of [[1.78, 0.82, 0.355, 0.33, 1], [1.78, -0.82, 0.355, 0.33, 1], [-1.58, 0.8, 0.36, 0.42, 0], [-1.58, -0.8, 0.36, 0.42, 0]]) { wheel(x, y, r, w, st, wet ? 0x2f7bff : 0xf6c343); const q = Math.sign(y), inb = st ? 0.15 : 0.2, out = y - q * (w / 2 + 0.01), arm = (a, b, c) => { const m = rod(body, a, b, 0.021, c || carbon); m.scale.set(1, 1, 0.42); return m; };
        arm(V(x + 0.3, q * inb, st ? 0.42 : 0.42), V(x + 0.02, out, 0.47)); arm(V(x - 0.32, q * (inb + 0.02), st ? 0.45 : 0.42), V(x - 0.02, out, 0.47)); arm(V(x + 0.26, q * inb, 0.22), V(x + 0.03, out, 0.23)); arm(V(x - 0.34, q * (inb + 0.04), 0.24), V(x - 0.02, out, 0.22)); arm(V(x - 0.02, q * inb, st ? 0.44 : 0.22), V(x, out, st ? 0.22 : 0.45)); ball(body, 0.17, x - 0.02, out - q * 0.02, 0.35, carbon, 1.05, 0.3, 1.05); if (st) foil(body, [[q * 0.62, x + 0.3, 0.6, 0.5, 0.1, 0.05], [q * 0.8, x + 0.32, 0.735, 0.62, 0.02, 0.05]], carbon); }
      g.userData.rack = rack; g.userData.lamps = { x: 2.06, y: 0.16, z: 0.36 };
    } else if (spec.shape === 'quad') {
      // The quad: a plated nose and four wide guards on a tube frame, long-travel springs, knobbly tyres, racks front and back, and a rider sat into it
      const V = (x, y, z) => new T.Vector3(x, y, z), plain = Boolean(o.plain), seat = new T.MeshStandardMaterial({ color: 0x141518, roughness: 0.85 }), spring = new T.MeshStandardMaterial({ color: 0xc1121f, metalness: 0.3, roughness: 0.4 });
      flow(body, [[0.98, 0.10, 0.62, 0.74, 3], [0.80, 0.19, 0.55, 0.86, 3.4], [0.45, 0.24, 0.50, 0.93, 3.4], [0.10, 0.20, 0.50, 0.90, 3], [-0.20, 0.17, 0.50, 0.82, 3]], paint, plain ? 18 : 30, plain ? 3 : 5); // nose and tank
      flow(body, [[0.02, 0.13, 0.80, 0.90, 3], [-0.25, 0.19, 0.76, 0.905, 3.2], [-0.70, 0.20, 0.76, 0.93, 3.2], [-0.92, 0.15, 0.80, 0.94, 3]], seat, plain ? 14 : 24, 4);
      flow(body, [[-0.55, 0.15, 0.60, 0.78, 3], [-0.95, 0.17, 0.66, 0.82, 3], [-1.08, 0.12, 0.72, 0.80, 3]], paint, plain ? 14 : 24, 3);
      loft(body, [[0.50, 0.15, 0.28, 0.52, 4], [0.05, 0.17, 0.26, 0.54, 4], [-0.45, 0.15, 0.28, 0.54, 4]], carbon); for (const s of [-1, 1]) { tube(body, [[0.92, s * 0.16, 0.50], [0.5, s * 0.21, 0.30], [-0.4, s * 0.21, 0.29], [-0.92, s * 0.16, 0.52], [-1.02, s * 0.14, 0.72]], 0.019, carbon, 20); box(body, 0.42, 0.13, 0.02, 0.05, s * 0.30, 0.31, carbon); }
      // each guard: a plate swept over its wheel, thick at the edge
      const guard = (x0, y, dir) => { const NA = plain ? 8 : 14, NB = plain ? 5 : 8, pos = [], idx = []; for (let i = 0; i <= NA; i++) for (let k = 0; k <= NB; k++) { const t = i / NA, u = k / NB, a = lerp(0.18, Math.PI - 0.42, t), rr = 0.415 + 0.018 * Math.sin(t * Math.PI), yy = lerp(0.17, 0.655, u) , drop = 0.055 * Math.pow(u, 3); pos.push(x0 + dir * Math.cos(a) * rr * (1.06 - 0.10 * u), Math.sign(y) * yy, 0.40 + Math.sin(a) * rr * 0.98 - drop); }
        for (let i = 0; i < NA; i++) for (let k = 0; k < NB; k++) { const a = i * (NB + 1) + k, b = a + NB + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); } const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); geo.setIndex(idx); geo.computeVertexNormals(); add(body, new T.Mesh(geo, paint));
        const edge = []; for (let i = 0; i <= NA; i++) { const q = (i * (NB + 1) + NB) * 3; edge.push([pos[q], pos[q + 1], pos[q + 2]]); } tube(body, edge, 0.013, carbon, NA * 2); };
      const knob = new T.BoxGeometry(0.052, 0.062, 0.026), knobs = (piv, w) => { const n = plain ? 14 : 22; for (let i = 0; i < n; i++) for (const k of [-0.36, 0, 0.36]) { const m = new T.Mesh(knob, rubber), a = (i + (k ? 0.5 : 0)) / n * Math.PI * 2; m.position.set(Math.sin(a) * 0.336, k * w, Math.cos(a) * 0.336); m.rotation.y = a; piv.children[0].add(m); } };
      for (const [x, y] of [[0.70, 0.52], [0.70, -0.52], [-0.72, 0.52], [-0.72, -0.52]]) { const s = Math.sign(y), front = x > 0; knobs(wheel(x, y, 0.33, front ? 0.24 : 0.30, front ? 1 : 0), front ? 0.24 : 0.30); guard(x, y, front ? 1 : -1);
        for (const [dx, z] of [[0.13, 0.40], [-0.13, 0.40]]) rod(body, V(x + dx, s * 0.16, z), V(x + dx * 0.15, s * 0.42, 0.34), 0.016, carbon); rod(body, V(x - 0.02, s * 0.36, 0.36), V(x - (front ? 0.10 : -0.10), s * 0.18, 0.72), 0.030, spring); rod(body, V(x - 0.03, s * 0.33, 0.42), V(x - (front ? 0.08 : -0.08), s * 0.21, 0.66), 0.012, alloy); }
      // racks, a bumper bar, lamps, handlebar and screen
      for (const [x0, x1, z, w2] of [[0.52, 0.98, 0.985, 0.30], [-0.66, -1.12, 0.985, 0.32]]) { for (const s of [-1, 1]) { tube(body, [[x0, s * w2, z], [x1, s * w2 * 0.92, z + 0.01]], 0.012, carbon, 6); rod(body, V(lerp(x0, x1, 0.4), s * w2 * 0.9, z), V(lerp(x0, x1, 0.4), s * 0.16, z - 0.17), 0.010, carbon); } for (let i = 0; i <= 4; i++) { const x = lerp(x0, x1, i / 4); rod(body, V(x, -w2, z + 0.004), V(x, w2, z + 0.004), 0.009, carbon); } }
      tube(body, [[0.92, -0.26, 0.44], [1.10, -0.20, 0.58], [1.12, 0, 0.62], [1.10, 0.20, 0.58], [0.92, 0.26, 0.44]], 0.018, carbon, 18); for (const s of [-1, 1]) { ball(body, 0.062, 0.945, s * 0.115, 0.755, carbon, 0.7, 1.35, 0.9); ball(body, 0.050, 0.972, s * 0.115, 0.755, head, 0.6, 1.4, 0.85); box(body, 0.03, 0.12, 0.05, -1.085, s * 0.075, 0.755, tail); }
      rod(body, V(0.42, 0, 0.90), V(0.27, 0, 1.13), 0.022, carbon); tube(body, [[0.10, -0.40, 1.16], [0.24, -0.26, 1.19], [0.28, 0, 1.14], [0.24, 0.26, 1.19], [0.10, 0.40, 1.16]], 0.014, carbon, 18); for (const s of [-1, 1]) { rod(body, V(0.16, s * 0.345, 1.178), V(0.08, s * 0.44, 1.152), 0.021, seat); box(body, 0.05, 0.10, 0.085, 0.22, s * 0.36, 1.19, paint); } box(body, 0.05, 0.13, 0.075, 0.33, 0, 1.12, carbon).rotation.y = -0.5;
      tube(body, [[0.2, -0.20, 0.46], [-0.4, -0.25, 0.50], [-0.85, -0.24, 0.62]], 0.022, alloy, 14); { const m = new T.Mesh(new T.CylinderGeometry(0.048, 0.044, 0.36, 16), alloy); m.rotation.z = Math.PI / 2 + 0.12; m.position.set(-0.92, -0.24, 0.65); add(body, m); }
      // the wordmark on the tank, each side
      { const c = document.createElement('canvas'); c.width = 512; c.height = 64; const x = c.getContext('2d'); if (window.FBWord) window.FBWord.draw(x, 256, 32, 490, '#ffffff'); const tx = new T.CanvasTexture(c); tx.colorSpace = T.SRGBColorSpace; for (const s of [-1, 1]) { const m = new T.Mesh(new T.PlaneGeometry(0.42, 0.0525), new T.MeshStandardMaterial({ map: tx, transparent: true, roughness: 0.4, polygonOffset: true, polygonOffsetFactor: -2 })); m.rotation.set(Math.PI / 2, s > 0 ? Math.PI : 0, 0); m.position.set(0.42, s * 0.246, 0.72); body.add(m); } }
      // the rider: weight forward, elbows out, knees against the tank, boots on the plates; a suit in the car's colour over black
      const suit = new T.MeshStandardMaterial({ color: 0x1b1d22, roughness: 0.78 }), vest = new T.MeshStandardMaterial({ color: spec.color, roughness: 0.62 }), N1 = plain ? 14 : 22;
      const limb = (a, b, c, r0, r1, r2, mat, into = body) => { const p = [a, b, c].map(q => V(...q)), cv = new T.CatmullRomCurve3(p, false, 'centripetal'), n = plain ? 8 : 14, m = plain ? 7 : 11, fr = cv.computeFrenetFrames(n), pos = [], idx = []; for (let i = 0; i <= n; i++) { const t = i / n, q = cv.getPoint(t), rad = t < 0.5 ? lerp(r0, r1, t * 2) : lerp(r1, r2, t * 2 - 1); for (let k = 0; k < m; k++) { const a2 = k / m * Math.PI * 2, v = fr.normals[i].clone().multiplyScalar(Math.cos(a2) * rad).addScaledVector(fr.binormals[i], Math.sin(a2) * rad).add(q); pos.push(v.x, v.y, v.z); } } for (let i = 0; i < n; i++) for (let k = 0; k < m; k++) { const a2 = i * m + k, b2 = i * m + (k + 1) % m; idx.push(a2, b2, a2 + m, b2, b2 + m, a2 + m); } const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); geo.setIndex(idx); geo.computeVertexNormals(); const me = new T.Mesh(geo, mat); return add(into, me); };
      { // the trunk leans forward, so it is lofted standing up and tipped over
        const trunk = new T.Group(); trunk.position.set(-0.40, 0, 0.93); trunk.rotation.y = 0.40; driver.add(trunk); const ring = (z, a, b, x = 0) => ({ z, a, b, x }), R = [ring(-0.06, 0.13, 0.17), ring(0.06, 0.135, 0.175), ring(0.20, 0.115, 0.155, 0.01), ring(0.36, 0.135, 0.195, 0.015), ring(0.48, 0.125, 0.215, 0.005), ring(0.555, 0.085, 0.13), ring(0.60, 0.058, 0.060)], pos = [], idx = []; R.forEach(q => { for (let k = 0; k < N1; k++) { const t = k / N1 * Math.PI * 2, c = Math.cos(t), s = Math.sin(t); pos.push(q.x + q.a * Math.sign(c) * Math.pow(Math.abs(c), 0.85), q.b * Math.sign(s) * Math.pow(Math.abs(s), 0.85), q.z); } }); for (let i = 0; i < R.length - 1; i++) for (let k = 0; k < N1; k++) { const a = i * N1 + k, b = i * N1 + (k + 1) % N1; idx.push(a, b, a + N1, b, b + N1, a + N1); } const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); geo.setIndex(idx); geo.computeVertexNormals(); add(trunk, new T.Mesh(geo, vest));
        // the helmet: shell, chin bar, peak, visor
        const hd = new T.Group(); hd.position.set(0.055, 0, 0.735); hd.rotation.y = -0.36; trunk.add(hd); { const lid = window.FBGear.lid(T, { base: 0xf4efe4, flash: spec.color, trim: 0x141416, peak: true, plain: Boolean(o.plain) || !mine }); lid.position.set(-0.012, 0, 0.045); hd.add(lid); } }
      for (const s of [-1, 1]) { limb([-0.19, s * 0.205, 1.40], [-0.10, s * 0.42, 1.22], [0.12, s * 0.40, 1.175], 0.066, 0.050, 0.036, vest, driver); ball(driver, 0.047, 0.12, s * 0.40, 1.172, suit, 1.2, 1.1, 0.95); limb([-0.42, s * 0.12, 0.96], [0.06, s * 0.285, 0.885], [-0.02, s * 0.30, 0.42], 0.092, 0.072, 0.052, suit); ball(body, 0.060, 0.045, s * 0.285, 0.895, vest, 0.9, 0.9, 1.1); loft(body, [[0.16, 0.040, 0.325, 0.385, 3, s * 0.305], [0.05, 0.050, 0.325, 0.43, 3, s * 0.305], [-0.08, 0.048, 0.325, 0.46, 3, s * 0.305]], seat, 12); }
      g.userData.lamps = { x: 0.97, y: 0.12, z: 0.75 };
    } else if (window.FBBike && window.FBBike.SHAPES[spec.shape]) { bike = window.FBBike.build(T, spec, { g, body, driver, part, skins, wheels, add, box, rod, ball, loft, flow, foil, plate, tube, paint, accent, carbon, glass, rubber, alloy, head, tail, night, wet, plain: Boolean(o.plain) }); g.userData.lamps = bike.lamps; g.userData.rider = on => { for (const r of bike.rider) r.visible = on; }; // bikes.js
    } else {
      road = window.FBRoad.build(T, spec, { g, body, part, skins, wheels, add, box, rod, ball, loft, flow, foil, plate, tube, paint, accent, carbon, glass, rubber, alloy, head, tail, night, wet, plain: Boolean(o.plain), doors: Boolean(o.doors), scale: o.scale }); // roadcars.js
    }

    // at night: pools of light thrown ahead on the road, and a red glow behind
    if (night && !wet && !o.lit) { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'), gr = x.createRadialGradient(32, 32, 2, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.4, 'rgba(255,255,255,.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = gr; x.fillRect(0, 0, 64, 64); const t = new T.CanvasTexture(c);
      const pool = (len, wid, px, color, op) => { const m = new T.Mesh(new T.PlaneGeometry(len, wid), new T.MeshBasicMaterial({ map: t, color, transparent: true, opacity: op, blending: T.AdditiveBlending, depthWrite: false })); m.position.set(px, 0, 0.09); m.renderOrder = 9; g.add(m); };
      pool(26, 9, 14, 0xfff0c8, 0.2); pool(road ? 4.5 : 6, road ? 3 : 4, road ? -3.6 : -4, 0xff2222, road ? 0.05 : 0.12); }
    const soft = (() => { const c = document.createElement('canvas'); c.width = 128; c.height = 64; const x = c.getContext('2d'); x.filter = 'blur(7px)'; x.fillStyle = '#000'; x.fillRect(16, 14, 96, 36); return new T.CanvasTexture(c); })();
    const shadow = new T.Mesh(new T.PlaneGeometry(...(race ? [6.4, 2.9] : road ? [road.long * 1.16, road.wide * 2.75] : bike ? [bike.long * 1.15, 1.15] : [2.9, 2.1])), new T.MeshBasicMaterial({ map: soft, color: 0x000000, transparent: true, opacity: wet ? 0.8 : night ? 0.7 : 0.72, depthWrite: false })); shadow.position.z = 0.08; shadow.renderOrder = o.doors ? 11 : 8; g.add(shadow);

    // Everything that does not move against its neighbours becomes one mesh to a material: a car of a hundred and fifty parts is drawn in about twenty.
    const fuse = (root, stop) => { const by = new Map(), out = []; root.updateMatrixWorld(true); const inv = new T.Matrix4().copy(root.matrixWorld).invert(), walk = (x) => { for (const k of [...x.children]) { if (stop && stop.has(k)) continue; if (k.isMesh && !k.material.transparent && !k.userData.whole) { const l = by.get(k.material) || []; l.push(k); by.set(k.material, l); out.push(k); } walk(k); } }; walk(root);
      for (const [mat, list] of by) { const pos = [], nor = [], idx = [], v = new T.Vector3(), nm = new T.Matrix3(), m4 = new T.Matrix4(); let base = 0;
        for (const k of list) { m4.multiplyMatrices(inv, k.matrixWorld); nm.getNormalMatrix(m4); const P = k.geometry.attributes.position, N = k.geometry.attributes.normal, I = k.geometry.index, flip = m4.determinant() < 0; for (let i = 0; i < P.count; i++) { v.fromBufferAttribute(P, i).applyMatrix4(m4); pos.push(v.x, v.y, v.z); v.fromBufferAttribute(N, i).applyMatrix3(nm).normalize(); nor.push(v.x, v.y, v.z); } const c = I ? I.count : P.count; for (let i = 0; i < c; i += 3) { const a = I ? I.getX(i) : i, b = I ? I.getX(i + 1) : i + 1, d = I ? I.getX(i + 2) : i + 2; flip ? idx.push(base + a, base + d, base + b) : idx.push(base + a, base + b, base + d); } base += P.count; }
        const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); geo.setAttribute('normal', new T.Float32BufferAttribute(nor, 3)); geo.setAttribute('uv', new T.Float32BufferAttribute(new Float32Array(pos.length / 3 * 2), 2)); geo.setIndex(idx); const m = new T.Mesh(geo, mat); m.castShadow = true; root.add(m); }
      for (const k of out) k.parent.remove(k); };
    { const rack = g.userData.rack; if (rack) fuse(rack); for (const p of Object.values(loose)) { p.userData.mid = new T.Box3().setFromObject(p).getCenter(new T.Vector3()).toArray(); fuse(p); } if (mine) fuse(driver, new Set(rack ? [rack] : [])); const riders = bike ? bike.rider.filter(r => r !== driver && r !== body) : []; for (const r of riders) fuse(r); /* a motorcycle's rider stays a piece of their own, so it can stand with nobody on it (twos.js) */ fuse(body, new Set([...(mine ? [driver] : []), ...(rack ? [rack] : []), ...Object.values(loose), ...(road && road.door ? [road.door.group, road.door.tub] : []), ...(bike ? [...wheels.map(w => w.pivot), ...riders] : [])])); if (road && road.door) { const D = road.door; fuse(D.leaf); fuse(D.tub, new Set([D.tub.userData.wheel])); D.from(body.children.find(m => m.isMesh && m.material === road.paint)); g.userData.door = D; } for (const w of wheels) { fuse(w.spin); if (bike) { for (const m of w.pivot.children) m.castShadow = true; } } }
    // a car that can be hit: its paint shows scrapes, its skin bends, and what is loose comes away
    if (o.wreck && window.FBCrash) { const W = window.FBCrash.wrap(T, skins); g.userData.hit = W.fit(body, loose); g.userData.worst = W.worst; }
    g.userData.body = body; g.userData.wheels = wheels; g.userData.loose = loose; g.userData.inside = on => { if (mine) driver.visible = !on; if (road) road.inside(on); };

    // what moves: the wheels turn with the road and the front pair steer; the body leans out of a corner and dips under braking
    const give = race ? 0.02 : 0.055; let tilt = 0, lean = 0, dip = 0, turn = 0, glow = 0, clock = Math.random(); // give: how far it leans, a racer hardly at all
    g.userData.update = (dt, s) => { const v = s.v || 0, st = clamp(s.steer || 0, -1, 1), k = Math.min(1, dt * 8);
      turn = lerp(turn, st * 0.3 * clamp(1.2 - v / 90, 0.25, 1), k); lean = lerp(lean, s.lat !== undefined ? -s.lat * give * 1.3 : st * clamp(v / 60, 0, 1) * 0.05, k); dip = lerp(dip, s.load !== undefined ? -s.load * (s.load < 0 ? 0.036 : 0.026) * (give / 0.05) : s.braking ? 0.022 : -0.004 * clamp(v / 40, 0, 1), k); /* the driver's own car says where its weight is */
      for (const w of wheels) { w.spin.rotation.y += v / w.r * dt; if (w.steer) w.pivot.rotation.z = turn; }
      if (bike) { tilt = lerp(tilt, s.lat !== undefined ? s.lat * 0.88 : -st * clamp(v / 26, 0, 1) * 0.62, Math.min(1, dt * 5.5)); lean = tilt; dip *= 0.6; } // a motorcycle leans in, and takes a moment to go over
      body.rotation.x = lean; body.rotation.y = dip;
      if (g.userData.rack) g.userData.rack.rotation.x = -turn * 4;
      glow = lerp(glow, s.braking ? 1 : 0, Math.min(1, dt * 14)); clock += dt; tail.emissiveIntensity = wet && !s.braking && race ? (clock * 4 % 1 < 0.5 ? rest * 1.5 : rest * 0.35) : rest + glow * (wet ? 14 : night ? 4 : 3.5); if (road) road.set(Math.min(wet ? 4.2 : 2, head.emissiveIntensity), tail.emissiveIntensity * 0.75); }; // in the wet a racer's rain light flashes
    return g;
  }

  window.FBCars = { build, LIVERIES };
})();
