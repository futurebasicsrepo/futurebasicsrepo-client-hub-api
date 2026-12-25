/* City Circuit: the cars (docs/race.md).
 *
 * Each car is built here from its description in game.js (CARS): a smooth body lofted through a row of cross-sections, glossy paint that
 * mirrors the sky, dark glass, tyres on rims that turn with the road and steer, lamps that glow at night and brake lights that come on.
 * They are our own shapes: an open-wheel racer, a quad, and five road cars told apart by proportion, not copies of any maker's model.
 *
 *   FBCars.build(T, spec, { night }) → a group, x forward, z up, standing on the ground, with group.userData.update(dt, { v, steer, braking })
 */
(function () {
  'use strict';
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), lerp = (a, b, t) => a + (b - a) * t;

  function build(T, spec, o = {}) {
    const night = Boolean(o.night), g = new T.Group(), body = new T.Group(); g.add(body);
    const paint = new T.MeshPhysicalMaterial({ color: spec.color, metalness: 0.45, roughness: 0.34, clearcoat: 1, clearcoatRoughness: 0.06, envMapIntensity: 1.25 });
    const accent = new T.MeshPhysicalMaterial({ color: spec.accent ?? 0xf4f4f0, metalness: 0.3, roughness: 0.4, clearcoat: 0.8, clearcoatRoughness: 0.1 });
    const carbon = new T.MeshStandardMaterial({ color: 0x17181c, metalness: 0.4, roughness: 0.42 });
    const glass = new T.MeshPhysicalMaterial({ color: 0x0a0e14, metalness: 0.9, roughness: 0.06, envMapIntensity: 1.8, clearcoat: 1 });
    const rubber = new T.MeshStandardMaterial({ color: 0x101012, roughness: 0.92, metalness: 0 });
    const alloy = new T.MeshStandardMaterial({ color: spec.rim ?? 0xc9ccd2, metalness: 0.95, roughness: 0.22 });
    const lamp = (color, power) => new T.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: power, roughness: 0.3 });
    const head = lamp(0xfff4d6, night ? 2.6 : 1.1), tail = lamp(0xff1a1a, night ? 1.4 : 0.5);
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
      const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); geo.setIndex(idx); geo.computeVertexNormals(); const m = new T.Mesh(geo, mat); m.material = mat; m.geometry = geo; if (mat.side !== T.DoubleSide) { m.material = mat.clone(); m.material.side = T.DoubleSide; } return add(parent, m); };

    // a wheel: a tyre with rounded shoulders on a spoked rim, on a pivot so it can steer. The axle runs across the car.
    const wheels = [];
    const wheel = (x, y, r, w, steer, stripe) => { const pivot = new T.Group(), spin = new T.Group(); pivot.position.set(x, y, r); pivot.add(spin); g.add(pivot);
      const pr = [[r - 0.13, -w / 2], [r - 0.03, -w / 2], [r, -w / 2 + 0.05], [r, w / 2 - 0.05], [r - 0.03, w / 2], [r - 0.13, w / 2]].map(([a, b]) => new T.Vector2(a, b));
      add(spin, new T.Mesh(new T.LatheGeometry(pr, 24), rubber)); const face = y > 0 ? 1 : -1;
      const rim = add(spin, new T.Mesh(new T.CylinderGeometry(r - 0.125, r - 0.125, w * 0.86, 20), alloy)); rim.userData.keep = 1;
      for (let i = 0; i < 5; i++) { const s = new T.Mesh(BOX, alloy); s.scale.set((r - 0.13) * 2, 0.03, 0.07); s.rotation.y = i / 5 * Math.PI; s.position.y = face * (w * 0.44); spin.add(s); }
      const hub = new T.Mesh(new T.CylinderGeometry(0.07, 0.07, 0.04, 10), carbon); hub.position.y = face * (w * 0.46); spin.add(hub);
      if (stripe != null) { const ring = new T.Mesh(new T.TorusGeometry(r - 0.07, 0.012, 6, 28), new T.MeshBasicMaterial({ color: stripe })); ring.rotation.x = Math.PI / 2; ring.position.y = face * (w / 2 + 0.002); spin.add(ring); }
      wheels.push({ pivot, spin, r, steer }); return pivot; };

    let brakeLamps = [tail];
    if (spec.shape === 'open') {
      // the tub: nose to gearbox
      loft(body, [[2.78, 0.07, 0.2, 0.3], [2.3, 0.14, 0.18, 0.4], [1.6, 0.22, 0.16, 0.5], [0.9, 0.3, 0.14, 0.62], [0.35, 0.35, 0.13, 0.7, 3.6], [-0.4, 0.37, 0.13, 0.72, 3.6], [-1.1, 0.31, 0.13, 0.66], [-1.9, 0.2, 0.15, 0.52], [-2.45, 0.1, 0.2, 0.4]], paint);
      // the engine cover and airbox rising behind the driver
      loft(body, [[-0.32, 0.13, 0.68, 0.98, 2.6], [-0.7, 0.17, 0.66, 1.06, 2.4], [-1.3, 0.12, 0.6, 0.94, 2.4], [-2.05, 0.04, 0.5, 0.66, 2]], paint);
      // sidepods, pulled in at the back
      for (const s of [-1, 1]) loft(body, [[0.62, 0.2, 0.15, 0.46, 4, s * 0.52], [0.2, 0.27, 0.13, 0.54, 4, s * 0.6], [-0.7, 0.27, 0.13, 0.52, 4, s * 0.6], [-1.5, 0.16, 0.14, 0.4, 3, s * 0.44], [-2.0, 0.06, 0.16, 0.3, 3, s * 0.3]], paint);
      for (const s of [-1, 1]) box(body, 0.05, 0.3, 0.22, 0.64, s * 0.56, 0.32, carbon); // the intakes
      box(body, 3.7, 1.42, 0.035, -0.35, 0, 0.1, carbon); box(body, 1.0, 1.3, 0.16, -2.2, 0, 0.2, carbon); // the floor and diffuser
      // the cockpit, the helmet in it, and the hoop over it
      ball(body, 0.26, 0.05, 0, 0.7, carbon, 1.5, 0.9, 0.34); ball(body, 0.165, -0.12, 0, 0.84, accent); ball(body, 0.168, -0.085, 0, 0.845, glass, 0.9, 0.9, 0.42);
      const halo = add(body, new T.Mesh(new T.TorusGeometry(0.33, 0.032, 8, 20, Math.PI), carbon)); halo.rotation.set(0, 0, -Math.PI / 2); halo.position.set(-0.08, 0, 0.93); halo.scale.set(1, 1.35, 1); rod(body, new T.Vector3(0.48, 0, 0.66), new T.Vector3(0.36, 0, 0.93), 0.03, carbon);
      // front wing: a main plane, two flaps, plates at its ends, and the pylons that hang it from the nose
      box(body, 0.46, 1.9, 0.03, 2.5, 0, 0.14, carbon); for (const s of [-1, 1]) { const f1 = box(body, 0.3, 0.72, 0.025, 2.36, s * 0.56, 0.24, accent); f1.rotation.y = -0.25; const f2 = box(body, 0.22, 0.7, 0.02, 2.24, s * 0.57, 0.31, paint); f2.rotation.y = -0.45; box(body, 0.56, 0.025, 0.26, 2.42, s * 0.95, 0.24, paint); rod(body, new T.Vector3(2.5, s * 0.1, 0.15), new T.Vector3(2.4, s * 0.1, 0.24), 0.015, carbon); }
      // rear wing on its pillar, with the lower beam
      box(body, 0.44, 1.02, 0.035, -2.42, 0, 0.96, carbon).rotation.y = -0.16; box(body, 0.26, 1.02, 0.025, -2.56, 0, 1.06, accent).rotation.y = -0.5; for (const s of [-1, 1]) box(body, 0.62, 0.028, 0.56, -2.44, s * 0.52, 0.82, paint); box(body, 0.1, 0.05, 0.5, -2.3, 0, 0.66, carbon); box(body, 0.26, 0.9, 0.025, -2.44, 0, 0.44, carbon);
      for (const s of [-1, 1]) { rod(body, new T.Vector3(0.36, s * 0.36, 0.72), new T.Vector3(0.44, s * 0.55, 0.78), 0.012, carbon); box(body, 0.05, 0.13, 0.07, 0.45, s * 0.6, 0.79, paint); } // mirrors
      box(body, 0.04, 0.12, 0.16, -2.72, 0, 0.36, tail); // the rain light
      // wheels standing clear of the body on their arms
      for (const [x, y, r, w, st] of [[1.78, 0.84, 0.35, 0.34, 1], [1.78, -0.84, 0.35, 0.34, 1], [-1.58, 0.82, 0.36, 0.42, 0], [-1.58, -0.82, 0.36, 0.42, 0]]) { wheel(x, y, r, w, st, 0xf6c343); const s = Math.sign(y), inb = st ? 0.3 : 0.24; for (const dx of [-0.26, 0.26]) { rod(body, new T.Vector3(x + dx, s * inb, 0.42), new T.Vector3(x, y - s * 0.2, 0.47), 0.014, carbon); rod(body, new T.Vector3(x + dx, s * inb, 0.2), new T.Vector3(x, y - s * 0.2, 0.22), 0.014, carbon); } }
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
    if (night) { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'), gr = x.createRadialGradient(32, 32, 2, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.4, 'rgba(255,255,255,.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = gr; x.fillRect(0, 0, 64, 64); const t = new T.CanvasTexture(c);
      const pool = (len, wid, px, color, op) => { const m = new T.Mesh(new T.PlaneGeometry(len, wid), new T.MeshBasicMaterial({ map: t, color, transparent: true, opacity: op, blending: T.AdditiveBlending, depthWrite: false })); m.position.set(px, 0, 0.09); m.renderOrder = 9; g.add(m); };
      pool(26, 9, 14, 0xfff0c8, 0.2); pool(6, 4, -4, 0xff2222, 0.12); }
    const shadow = new T.Mesh(new T.CircleGeometry(2.3, 20), new T.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: night ? 0.3 : 0.16, depthWrite: false })); shadow.position.z = 0.08; shadow.scale.set(1.2, 0.56, 1); shadow.renderOrder = 8; g.add(shadow);

    // what moves: the wheels turn with the road and the front pair steer; the body leans out of a corner and dips under braking
    let lean = 0, dip = 0, turn = 0, glow = 0;
    g.userData.update = (dt, s) => { const v = s.v || 0, st = clamp(s.steer || 0, -1, 1), k = Math.min(1, dt * 8);
      turn = lerp(turn, st * 0.3 * clamp(1.2 - v / 90, 0.25, 1), k); lean = lerp(lean, -st * clamp(v / 60, 0, 1) * 0.05, k); dip = lerp(dip, s.braking ? 0.022 : -0.004 * clamp(v / 40, 0, 1), k);
      for (const w of wheels) { w.spin.rotation.y += v / w.r * dt; if (w.steer) w.pivot.rotation.z = turn; }
      body.rotation.x = lean; body.rotation.y = dip;
      glow = lerp(glow, s.braking ? 1 : 0, Math.min(1, dt * 14)); tail.emissiveIntensity = (night ? 1.4 : 0.5) + glow * (night ? 4 : 3.5); };
    return g;
  }

  window.FBCars = { build };
})();
