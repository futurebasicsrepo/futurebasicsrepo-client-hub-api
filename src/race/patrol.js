/* City Circuit: the patrol cars as they are seen and heard (docs/race.md, "Trouble, and the patrol"). The rules are heat.js.
 *
 * An ordinary saloon of the city's, painted white, with a bar of lights across the roof, a dark panel along its side and PATROL on it: the city's own, and
 * nobody's real one. The lamps go red and blue by turns, each with a glow round it and a wash of its colour on the road and on whatever is beside it.
 *
 *   FBPatrol.create({ T, scene, look, parked, ride, ground, night, sound(), cop }) → { frame(dt, now, cars, me, dir, on), stop() }
 */
(function () {
  'use strict';
  const hyp = Math.hypot, clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  function create(X) {
    const { T, scene, look } = X, shown = new Map(), RED = 0xff1a22, BLUE = 0x1f5bff; let art = null, glowTex = null;
    const pic = (w, h, draw) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; return t; };
    const panel = () => art ||= pic(1024, 128, (g, w, h) => { g.fillStyle = '#16233f'; g.beginPath(); g.moveTo(0, h * 0.2); g.lineTo(w, 0); g.lineTo(w, h); g.lineTo(0, h); g.fill(); g.fillStyle = '#f6c343'; g.fillRect(0, h - 12, w, 12); g.fillStyle = '#fff'; g.font = '800 78px "Space Grotesk",Arial,sans-serif'; g.textBaseline = 'middle'; g.textAlign = 'center'; const s = 'PATROL'; [...s].forEach((q, i) => g.fillText(q, w * 0.5 + (i - 2.5) * 66, h * 0.52)); });
    const glow = () => glowTex ||= pic(128, 128, (g, w) => { const q = g.createRadialGradient(64, 64, 1, 64, 64, 64); q.addColorStop(0, 'rgba(255,255,255,1)'); q.addColorStop(0.18, 'rgba(255,255,255,.55)'); q.addColorStop(0.5, 'rgba(255,255,255,.12)'); q.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = q; g.fillRect(0, 0, w, w); });
    function dressed(d) {
      const c = d.car; X.parked.show(c.src, false); const m = X.ride.whole(c, 0.5), K = d.spec, G = new T.Group(), own = [], keep = q => { q.userData.keep = true; own.push(q); return q; }, black = new T.MeshStandardMaterial({ color: 0x15161a, roughness: 0.4, metalness: 0.3 });
      const body = m.userData.body || m; const top = 1.445; body.add(G);
      // the bar: a dark base on two feet, three lenses each side of a white one
      const base = keep(new T.Mesh(new T.BoxGeometry(0.27, 1.16, 0.055), black)); base.position.set(-0.22, 0, top + 0.035); base.castShadow = true; G.add(base);
      const lens = (side, col) => { const mat = new T.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.4, roughness: 0.18, metalness: 0 }), geo = new T.BoxGeometry(0.235, 0.47, 0.085, 3, 5, 2), p = geo.attributes.position; for (let i = 0; i < p.count; i++) { const z = p.getZ(i), k = z > 0 ? 0.80 : 1; p.setX(i, p.getX(i) * k); p.setY(i, p.getY(i) * (z > 0 ? 0.95 : 1)); } geo.computeVertexNormals(); const q = keep(new T.Mesh(geo, mat)); q.position.set(-0.22, side * 0.325, top + 0.105); G.add(q); return mat; };
      const red = lens(1, RED), blue = lens(-1, BLUE), mid = keep(new T.Mesh(new T.BoxGeometry(0.2, 0.15, 0.07), new T.MeshStandardMaterial({ color: 0xe9edf2, roughness: 0.15, metalness: 0.2 }))); mid.position.set(-0.22, 0, top + 0.098); G.add(mid);
      // the panel along each side, let in to the doors
      for (const s of [1, -1]) { const q = keep(new T.Mesh(new T.PlaneGeometry(2.15, 0.27), new T.MeshStandardMaterial({ map: panel(), roughness: 0.35, transparent: true, polygonOffset: true, polygonOffsetFactor: -2 }))); q.rotation.set(Math.PI / 2, s > 0 ? Math.PI : 0, 0, 'XYZ'); q.position.set(-0.05, s * (K.W / 2 + 0.004), 0.60); G.add(q); }
      // the glow of each lamp, and what it throws on the road
      const halo = (side, col) => { const q = new T.Sprite(new T.SpriteMaterial({ map: glow(), color: col, transparent: true, depthWrite: false, blending: T.AdditiveBlending, opacity: 0 })); q.position.set(-0.22, side * 0.34, top + 0.13); q.renderOrder = 41; q.userData.keep = true; m.add(q); return q; };
      const wash = (side, col) => { const q = keep(new T.Mesh(new T.PlaneGeometry(11, 11), new T.MeshBasicMaterial({ map: glow(), color: col, transparent: true, opacity: 0, depthWrite: false, blending: T.AdditiveBlending }))); q.position.set(0, side * 2.6, 0.10); q.renderOrder = 13; m.add(q); return q; };
      if (look.steady) look.steady(G); return { d, m, G, own, red, blue, hr: halo(1, RED), hb: halo(-1, BLUE), wr: wash(1, RED), wb: wash(-1, BLUE), at: Math.random() * 9 };
    }
    const undress = v => { for (const q of v.own) { q.geometry.dispose(); if (q.material.map !== art && q.material.map !== glowTex && q.material.map) q.material.map.dispose(); q.material.dispose(); if (q.parent) q.parent.remove(q); } for (const q of [v.hr, v.hb]) { v.m.remove(q); q.material.dispose(); } X.ride.bin(v.m); X.parked.show(v.d.car.src, true, v.d.car.x, v.d.car.y, v.d.car.a); };
    return {
      get count() { return shown.size; },
      frame(dt, now, cars, me, on) {
        for (const [d, v] of shown) if (!cars.includes(d)) { shown.delete(d); undress(v); }
        let near = null, bd = 1e9; for (const d of cars) { let v = shown.get(d); if (!v) { v = dressed(d); shown.set(d, v); } const { m } = v; m.position.set(d.x, d.y, d.z); m.rotation.set(d.roll, -d.pitch, d.h); m.userData.update(dt, { v: d.u, steer: clamp(-d.wheel - d.slip * 1.2, -1, 1), braking: d.brk > 0.08, load: d.load, lat: clamp(d.lat / d.spec.grip, -1, 1) });
          const t = (now / 1000 + v.at) % 0.62, lit = !d.off, pulse = k => { const q = ((t - k + 0.62) % 0.62) / 0.31; if (q > 1) return 0; const z = (q * 3) % 1; return z < 0.6 ? 1 : 0.15; }, a = lit ? pulse(0) : 0, b = lit ? pulse(0.31) : 0, s = X.night ? 1 : 0.5; v.red.emissiveIntensity = 0.25 + a * 7; v.blue.emissiveIntensity = 0.25 + b * 9; const far = hyp(d.x - me.x, d.y - me.y), big = 1.5 + clamp(far / 50, 0, 2.6); v.hr.scale.setScalar(big); v.hb.scale.setScalar(big); v.hr.material.opacity = a * (0.55 + s * 0.4); v.hb.material.opacity = b * (0.6 + s * 0.4); v.wr.material.opacity = a * 0.34 * s; v.wb.material.opacity = b * 0.46 * s;
          if (Math.abs(d.slip) > 0.25 && Math.random() < 0.35) look.fx.smoke(d.x - Math.cos(d.h) * 1.3, d.y - Math.sin(d.h) * 1.3); for (const e of d.hits || []) if (far < 60) { const S = X.sound(); if (S) S.crash(clamp(e.dv / 26, 0, 1) / (1 + far / 14), 0); look.fx.sparks(d.x + Math.cos(d.h) * 2.2, d.y + Math.sin(d.h) * 2.2, -Math.cos(d.h), -Math.sin(d.h), 6); } d.hits = null;
          if (lit && far < bd) { bd = far; near = d; } }
        const S = X.sound(); if (S && S.siren) S.siren(on && near ? { far: bd, side: ((near.x - me.x) * Math.sin(me.dir) - (near.y - me.y) * Math.cos(me.dir)) / Math.max(bd, 1), close: near.sees && bd < 40 } : null);
      },
      stop() { const S = X.sound(); if (S && S.siren) S.siren(null); for (const v of shown.values()) undress(v); shown.clear(); if (art) art.dispose(); if (glowTex) glowTex.dispose(); art = glowTex = null; },
    };
  }
  window.FBPatrol = { create };
})();
