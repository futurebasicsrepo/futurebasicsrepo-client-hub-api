/* City Circuit: the locals met on the street (docs/race.md, "The story").
 *
 * Who they are and what they ask is in story.js. This is the person on the pavement, what they hold and stand beside, the pin over them, and the
 * talk: the two of them face to face, filmed close, a cut for each thing said. It has the face of the games she can hop off for (pitch.js,
 * court.js), so the skate run treats them alike.
 *
 *   FBFolk.build(T, scene, place, { person, ground, night }) → { people(gltf, SK), idle(dt, near, now, done, friend), match(), group }
 *   FBFolk.goal(T, scene, spot) → { show(on, near, now) }        where a bag is to be taken
 */
(function () {
  'use strict';
  const TAU = Math.PI * 2, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), lerp = (a, b, t) => a + (b - a) * t;
  const talkFace = g => { g.fillStyle = '#17171a'; g.beginPath(); g.roundRect ? g.roundRect(34, 40, 60, 38, 12) : g.rect(34, 40, 60, 38); g.fill(); g.beginPath(); g.moveTo(50, 74); g.lineTo(48, 92); g.lineTo(66, 76); g.fill(); g.fillStyle = '#f6c343'; for (const x of [49, 64, 79]) { g.beginPath(); g.arc(x, 59, 4.6, 0, TAU); g.fill(); } };
  const bagFace = g => { g.fillStyle = '#17171a'; g.fillRect(42, 48, 44, 44); g.strokeStyle = '#17171a'; g.lineWidth = 6; g.beginPath(); g.arc(64, 48, 12, Math.PI, 0); g.stroke(); };

  // what somebody has in their hands, made round where the hands are
  function held(T, kind) {
    const g = new T.Group(), std = (c, x = {}) => new T.MeshStandardMaterial({ color: c, roughness: 0.6, envMapIntensity: 0.8, ...x }), add = (geo, m, x = 0, y = 0, z = 0) => { const e = new T.Mesh(geo, m); e.position.set(x, y, z); e.castShadow = true; g.add(e); return e; };
    if (kind === 'camera') { const ink = std(0x1a1b1e, { roughness: 0.45 }); add(new T.BoxGeometry(0.09, 0.17, 0.11), ink); add(new T.BoxGeometry(0.06, 0.07, 0.035), ink, 0, 0, 0.07); const lens = add(new T.CylinderGeometry(0.04, 0.046, 0.10, 20), std(0x2a2c31, { metalness: 0.5, roughness: 0.35 }), 0.09, 0, 0); lens.rotation.z = Math.PI / 2; const eye = add(new T.CircleGeometry(0.034, 20), std(0x223a5a, { roughness: 0.05, metalness: 0.6 }), 0.142, 0, 0); eye.rotation.y = Math.PI / 2; add(new T.BoxGeometry(0.012, 0.03, 0.012), std(0xc8553a), 0.03, 0.06, 0.06); }
    else { const c = window.FBPitch.tools.canvas(256, 256, (q, w, h) => { const r = window.FBPitch.tools.rng(3); q.fillStyle = '#b98f5e'; q.fillRect(0, 0, w, h); for (let i = 0; i < 2400; i++) { q.fillStyle = r() < 0.5 ? 'rgba(80,50,20,.10)' : 'rgba(255,235,200,.10)'; q.fillRect(r() * w, r() * h, 1 + r() * 9, 1); } if (window.FBWord) window.FBWord.draw(q, w / 2, h * 0.55, w * 0.74, '#17171a'); }), t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; const m = std(0xffffff, { map: t, roughness: 0.95 }); add(new T.BoxGeometry(0.12, 0.20, 0.27), m, 0.07, 0, 0.185); add(new T.BoxGeometry(0.02, 0.20, 0.05), std(0x9c764a, { roughness: 1 }), 0.07, 0, 0.34); }
    return g;
  }
  // a street cart under a striped umbrella
  function cart(T, sign) {
    const g = new T.Group(), std = (c, x = {}) => new T.MeshStandardMaterial({ color: c, roughness: 0.6, envMapIntensity: 0.8, ...x }), add = (geo, m, x = 0, y = 0, z = 0) => { const e = new T.Mesh(geo, m); e.position.set(x, y, z); e.castShadow = e.receiveShadow = true; g.add(e); return e; }, steel = std(0xb4babd, { metalness: 0.7, roughness: 0.35 }), dark = std(0x1c1d20);
    const c = window.FBPitch.tools.canvas(512, 256, (q, w, h) => { q.fillStyle = '#c8553a'; q.fillRect(0, 0, w, h); q.fillStyle = '#e9dfcb'; q.fillRect(0, h * 0.74, w, h * 0.08); q.font = '700 74px "Space Grotesk",Arial,sans-serif'; q.textAlign = 'center'; q.textBaseline = 'middle'; q.fillText(sign, w / 2, h * 0.42, w * 0.9); }), t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; const front = std(0xffffff, { map: t }), side = std(0xc8553a);
    add(new T.BoxGeometry(1.5, 0.78, 0.62), [side, side, front, front, side, side], 0, 0, 0.66); { const uv = g.children[0].geometry.attributes.uv, p = g.children[0].geometry.attributes.position, n = g.children[0].geometry.attributes.normal; for (let i = 0; i < p.count; i++) if (Math.abs(n.getY(i)) > 0.5) uv.setXY(i, (n.getY(i) < 0 ? 1 : -1) * p.getX(i) / 1.5 + 0.5, p.getZ(i) / 0.62 + 0.5); }
    add(new T.BoxGeometry(1.6, 0.88, 0.05), steel, 0, 0, 0.995); add(new T.BoxGeometry(0.7, 0.5, 0.26), std(0xdfe9ec, { transparent: true, opacity: 0.35, roughness: 0.05 }), 0.3, 0, 1.15); for (let i = 0; i < 6; i++) { const e = add(new T.TorusGeometry(0.07, 0.025, 8, 16), std(0x9a5a24, { roughness: 0.55 }), 0.08 + (i % 3) * 0.2, i < 3 ? -0.1 : 0.12, 1.06); e.rotation.x = 0.3; } add(new T.CylinderGeometry(0.06, 0.06, 0.24, 12), steel, -0.5, 0, 1.13).rotation.x = Math.PI / 2;
    for (const x of [-0.5, 0.5]) for (const y of [-0.42, 0.42]) { const w = add(new T.TorusGeometry(0.2, 0.035, 8, 22), dark, x, y, 0.235); w.rotation.x = Math.PI / 2; add(new T.CylinderGeometry(0.03, 0.03, 0.06, 8), steel, x, y, 0.235); } add(new T.CylinderGeometry(0.02, 0.02, 1.5, 8), steel, -0.62, 0, 1.7).rotation.x = Math.PI / 2;
    { const pos = [], col = [], a = new T.Color(0xc8553a), b = new T.Color(0xe9dfcb), R = 1.15; for (let i = 0; i < 10; i++) { const p = i / 10 * TAU, q = (i + 1) / 10 * TAU, k = i % 2 ? a : b; for (const [x, y, z] of [[0, 0, 0.42], [Math.cos(p) * R, Math.sin(p) * R, 0], [Math.cos(q) * R, Math.sin(q) * R, 0]]) { pos.push(x, y, z); col.push(k.r, k.g, k.b); } } const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); geo.setAttribute('color', new T.Float32BufferAttribute(col, 3)); geo.computeVertexNormals(); add(geo, new T.MeshStandardMaterial({ vertexColors: true, side: T.DoubleSide, roughness: 0.9 }), -0.62, 0, 2.18); }
    return g;
  }

  function build(T, scene, P, o = {}) {
    const X0 = window.FBPitch.tools, who = o.person, G = new T.Group(), out = -P.side, up = o.ground || (() => 0), c = Math.cos(P.h), s = Math.sin(P.h), Z = (u, v) => up(P.x + u * c - v * s, P.y + u * s + v * c) + 0.02, base = Z(0, 0); G.userData.hill = 'own'; G.position.set(P.x, P.y, base); G.rotation.z = P.h;
    const mark = X0.marker(T, G, [0, 0], talkFace), stall = who.holds === 'bag' ? cart(T, who.id === 'wes' ? 'COFFEE' : 'PRETZELS') : null; if (stall) { stall.position.set(1.9, P.side * 0.7, Z(1.9, P.side * 0.7) - base); stall.rotation.z = P.side > 0 ? 0 : Math.PI; G.add(stall); }
    scene.add(G); let me = null, npc = null, prop = null, t = 0, still = false, voice = null, loud = 0; const faceOut = out * Math.PI / 2, pose = who.holds ? [0.30, 0, who.holds === 'camera' ? 1.24 : 0.96] : null, soft = new T.CanvasTexture(X0.canvas(64, 64, g => { const q = g.createRadialGradient(32, 32, 2, 32, 32, 31); q.addColorStop(0, 'rgba(0,0,0,.75)'); q.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = q; g.fillRect(0, 0, 64, 64); })), shade = () => { const e = new T.Mesh(new T.PlaneGeometry(1, 1), new T.MeshBasicMaterial({ map: soft, transparent: true, opacity: 0.55, depthWrite: false })); e.position.z = 0.01; e.renderOrder = 2; return e; };
    function people(gltf, SK, pal = {}) { if (npc || !window.FBPlayer) return; const F = window.FBPlayer, l = who.look; npc = F.make(T, SK, pal.gltf || gltf, { ...F.kit(T, gltf, { shirt: l.shirt, shorts: l.shorts }), skin: l.skin, hair: l.hair, cap: l.cap }, l.size); npc.root.add(shade()); if (who.holds) { prop = held(T, who.holds); prop.position.set(...pose); npc.root.add(prop); } me = F.make(T, SK, gltf, {}, 1); me.root.add(shade()); me.root.visible = false; G.add(npc.root, me.root); }
    const eyesOf = man => { const e = man && man.face && man.face.eyes[0]; return e ? e.getWorldPosition(new T.Vector3()).toArray() : null; };
    const stand = (dt, look, act = 'run', x = {}) => npc.update(dt, { x: 0, y: 0, z: 0, h: faceOut, v: 0, act, t: 1, look, ball: act === 'run' ? pose : null, hold: true, mouth: 0, ...x });
    // on the street: looking up it for the board, and waving once they are friends
    function idle(dt, near, now, done, friend) { G.visible = near < 260; mark.show(!done, near, now); if (!npc || near > 120) return; if (still && near > 60) return; still = true; const wave = friend && near < 34; if (prop) prop.visible = !wave; stand(dt, 0.7 * out + Math.sin(now * 0.4) * 0.2, wave ? 'cheer' : 'run', { mood: 'warm' }); }
    function match() { mark.show(false); me.root.visible = true; if (prop) prop.visible = true; let shot = 0, from = 0; t = 0; const at = [0.12, out * 1.35], z = Z(...at) - base;
      return { talk: true, person: who, line(i, said) { shot = i; from = t; voice = said || null; }, frame(dt, camera) { t += dt; const nod = Math.sin(t * 2.3) * 0.05, lv = voice ? voice.level() : 0; loud = lerp(loud, lv, Math.min(1, dt * (lv > loud ? 14 : 3))); /* the hands and the head go with what is being said, the mouth with every syllable */ stand(dt, nod, !who.holds && loud > 0.04 ? 'talk' : 'run', { loud, nod: loud * 0.09 * Math.sin(t * 5.2), mouth: clamp(lv * 1.15 - 0.05, 0, 1), shape: voice && voice.shape ? voice.shape() : null, mood: 'warm', eyes: eyesOf(me) }); me.update(dt, { x: at[0], y: at[1], z, h: -faceOut, v: 0, act: 'run', t: 0, look: -nod, mood: 'warm', eyes: eyesOf(npc) });
          const tall = camera.aspect < 1, k = 1 - Math.exp(-(t - from) * 0.5), wide = shot % 2 === 1; let cu, cv, cz, au, av, az, fov; if (wide) { cu = lerp(-3.1, -2.7, k); cv = out * 0.75; cz = 1.42; au = 0.05; av = out * 0.68; az = tall ? 0.86 : 1.12; fov = tall ? 50 : 36; } else { cu = lerp(-0.78, -0.62, k); cv = out * lerp(2.15, 1.95, k); cz = 1.66; au = 0.02; av = 0; az = tall ? 1.18 : 1.40; fov = tall ? 46 : 33; }
          const X = (u, v) => P.x + u * c - v * s, Y = (u, v) => P.y + u * s + v * c; camera.position.set(X(cu, cv), Y(cu, cv), base + cz); camera.lookAt(X(au, av), Y(au, av), base + az); if (!tall) camera.rotateY(-0.17); /* the words are on the right of a wide screen */ camera.fov = fov; camera.updateProjectionMatrix(); },
        end() { me.root.visible = false; voice = null; } }; }
    return { group: G, people, idle, match, hush() { mark.show(false); }, get ready() { return Boolean(npc); }, get npc() { return npc; } };
  }
  // where a bag is to be taken: a pin that can be seen from a long way up the street
  function goal(T, scene, at) { const G = new T.Group(); G.userData.hill = 'own'; G.position.set(at.x, at.y, at.z || 0); scene.add(G); const m = window.FBPitch.tools.marker(T, G, [0, 0], bagFace); m.show(false); return m; }
  window.FBFolk = { size: [1.2, 1.2], name: '', build, goal };
})();
