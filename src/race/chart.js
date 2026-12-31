/* City Circuit: the map in a skate run (docs/race.md, "The map").
 *
 * A round map in the corner turns with the skater and shows who is about: people with something to ask, the soccer cage, the hoops court, and where
 * a bag is to go. Pressed, it opens the whole neighbourhood, and the run waits. A place picked there, or a job that has a place, is the
 * destination: a line on both maps, arrows on the ground, and its name with the way and how far.
 *
 * The map is drawn from the same real streets and buildings the city is built from (src/race/real), so it needs nothing from anybody else.
 *
 *   net: the streets as a net (streets.js), where the whole city can be gone to
 *
 *   FBChart.create({ $, hud, T, scene, c, track, course, real, at, ground, marks, flights, places, buzz, hold(on), title }) →
 *     { tick(me, now), open(), close(), pick(id), get dest() }
 *   places() → [{ id, face: 'talk' | 'soccer' | 'hoops' | 'bar' | 'bag' | 'star' | 'car', name, sub, x, y, s, open }], s: metres along the course; open: it can be gone to now
 */
(function () {
  'use strict';
  const TAU = Math.PI * 2, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), feet = m => (m < 300 ? Math.max(10, Math.round(m * 3.281 / 10) * 10) + ' ft' : (m / 1609.34).toFixed(1) + ' mi');
  const INK = '#17171a', GOLD = '#f6c343', C = { ground: '#24272b', park: '#2d4a34', water: '#22506a', block: '#3a3f46', edge: '#4a5058', road: '#5d646d', main: '#9aa1aa' };
  // the little pictures on the pins, each in a circle of radius r at (x, y)
  function face(g, kind, x, y, r, on = true) {
    g.save(); g.translate(x, y); g.beginPath(); g.arc(0, 0, r, 0, TAU); g.fillStyle = on ? GOLD : '#8b9098'; g.fill(); g.lineWidth = r * 0.16; g.strokeStyle = INK; g.stroke(); const k = r / 12; g.scale(k, k); g.fillStyle = g.strokeStyle = INK; g.lineWidth = 1.4; g.lineCap = 'round';
    if (kind === 'talk') { g.beginPath(); g.moveTo(-6, -5); g.lineTo(6, -5); g.lineTo(6, 3); g.lineTo(-1, 3); g.lineTo(-4, 6.5); g.lineTo(-4, 3); g.lineTo(-6, 3); g.closePath(); g.fill(); g.fillStyle = on ? GOLD : '#8b9098'; for (const q of [-3, 0, 3]) { g.beginPath(); g.arc(q, -1, 1, 0, TAU); g.fill(); } }
    else if (kind === 'soccer') { g.beginPath(); g.arc(0, 0, 6.6, 0, TAU); g.fillStyle = '#fff'; g.fill(); g.stroke(); g.fillStyle = INK; g.beginPath(); for (let i = 0; i < 5; i++) g.lineTo(2.7 * Math.sin(i * TAU / 5), -2.7 * Math.cos(i * TAU / 5)); g.fill(); for (let i = 0; i < 5; i++) { const a = i * TAU / 5; g.beginPath(); g.moveTo(2.7 * Math.sin(a), -2.7 * Math.cos(a)); g.lineTo(6.2 * Math.sin(a), -6.2 * Math.cos(a)); g.stroke(); } }
    else if (kind === 'hoops') { g.beginPath(); g.arc(0, 0, 6.6, 0, TAU); g.fillStyle = '#e07b39'; g.fill(); g.stroke(); g.beginPath(); g.moveTo(-6.6, 0); g.lineTo(6.6, 0); g.moveTo(0, -6.6); g.lineTo(0, 6.6); g.stroke(); for (const s of [-1, 1]) { g.beginPath(); g.arc(s * 8.4, 0, 5.6, s > 0 ? 2.25 : -0.9, s > 0 ? 4.03 : 0.9); g.stroke(); } }
    else if (kind === 'bar') { g.beginPath(); g.moveTo(-5, -5); g.lineTo(3.5, -5); g.lineTo(2.6, 6.5); g.lineTo(-4.1, 6.5); g.closePath(); g.fill(); g.beginPath(); g.arc(4, 0, 2.6, -Math.PI / 2, Math.PI / 2); g.stroke(); g.fillStyle = '#fff'; g.beginPath(); g.arc(-3, -5, 2, 0, TAU); g.arc(0, -5.6, 2.3, 0, TAU); g.arc(2.6, -5, 1.8, 0, TAU); g.fill(); }
    else if (kind === 'star') { g.beginPath(); for (let i = 0; i < 10; i++) { const q = i % 2 ? 3.2 : 7.6, a = i * Math.PI / 5 - Math.PI / 2; g.lineTo(q * Math.cos(a), q * Math.sin(a)); } g.fill(); }
    else if (kind === 'car') { g.beginPath(); g.moveTo(-7, 3); g.lineTo(-6, -1); g.lineTo(-3.4, -1.6); g.lineTo(-1.6, -4.6); g.lineTo(3, -4.6); g.lineTo(4.8, -1.6); g.lineTo(7, -0.8); g.lineTo(7, 3); g.fill(); for (const q of [-3.6, 3.8]) { g.beginPath(); g.arc(q, 3.4, 2, 0, TAU); g.fill(); } }
    else { g.fillRect(-5, -2.5, 10, 8.5); g.beginPath(); g.arc(0, -2.5, 3, Math.PI, 0); g.stroke(); }
    g.restore();
  }

  function create(o) {
    const { T, track, course, c, real } = o, P = course.pts, cx = c.center[1], cy = c.center[0], kx = 111320 * Math.cos(cy * Math.PI / 180), XY = q => [(q[1] - cx) * kx, (q[0] - cy) * 110540];
    // ---------- the ground of the map, drawn once: north up ----------
    const PAD = 150; let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const p of P) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); } if (o.net) for (const p of o.net.nodes) { x0 = Math.min(x0, p.x + 90); y0 = Math.min(y0, p.y + 90); x1 = Math.max(x1, p.x - 90); y1 = Math.max(y1, p.y - 90); } /* all of the city there is to go to */ x0 -= PAD; y0 -= PAD; x1 += PAD; y1 += PAD;
    const W = x1 - x0, H = y1 - y0, sc = Math.min(1.6, (o.net ? 2000 : 1700) / Math.max(W, H)), base = document.createElement('canvas'); base.width = Math.ceil(W * sc); base.height = Math.ceil(H * sc); const X = x => (x - x0) * sc, Y = y => (y1 - y) * sc;
    { const g = base.getContext('2d'), line = (pts, w, color) => { g.strokeStyle = color; g.lineWidth = w * sc; g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(X(p[0]), Y(p[1])) : g.moveTo(X(p[0]), Y(p[1])))); g.stroke(); }, poly = (pts, color) => { g.fillStyle = color; g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(X(p[0]), Y(p[1])) : g.moveTo(X(p[0]), Y(p[1])))); g.closePath(); g.fill(); };
      g.fillStyle = C.ground; g.fillRect(0, 0, base.width, base.height); g.lineJoin = g.lineCap = 'round'; for (const p of c.parks || []) poly(p.map(XY), C.park); for (const w of c.water || []) (w.poly ? poly(w.poly.map(XY), C.water) : line(w.line.map(XY), w.w, C.water));
      for (const r of (real && real.roads) || []) { const pts = []; for (let i = 1; i + 1 < r.length; i += 2) pts.push([r[i] / 10, r[i + 1] / 10]); line(pts, Math.max(5, r[0] / 10), C.road); }
      const all = track.P.map(p => [p.x, p.y]); line([...all, all[0]].filter(p => p[0] > x0 - 60 && p[0] < x1 + 60 && p[1] > y0 - 60 && p[1] < y1 + 60), 13, C.road); line(P.map(p => [p.x, p.y]), 15, C.main);
      g.strokeStyle = C.edge; g.lineWidth = 1; for (const b of (real && real.buildings) || []) { if (b[1] >= 10) continue; const pts = []; for (let i = 6; i + 1 < b.length; i += 2) pts.push([b[i] / 10, b[i + 1] / 10]); poly(pts, C.block); g.stroke(); }
      for (const f of o.flights || []) { g.save(); g.translate(X(f.x), Y(f.y)); g.rotate(-f.a); g.fillStyle = '#cfd4da'; for (let i = 0; i < 4; i++) g.fillRect((-6 + i * 4) * sc, -3.4 * sc, 2 * sc, 6.8 * sc); g.restore(); } }

    // ---------- the way there: along the street, then across to it ----------
    const along = (x, y) => { let b = P[0], bd = Infinity; for (const p of P) { const d = (p.x - x) ** 2 + (p.y - y) ** 2; if (d < bd) { bd = d; b = p; } } return { s: b.s, d: Math.sqrt(bd) }; };
    function way(me, to) { const d = Math.hypot(to.x - me.x, to.y - me.y), out = [[me.x, me.y]]; if (d < 45) return { pts: [...out, [to.x, to.y]], d }; if (o.net) return o.net.way(me, to); /* by the streets, wherever she is */ const a = along(me.x, me.y).s, b = along(to.x, to.y).s, dir = Math.sign(b - a) || 1; for (let s = a + dir * 6; (b - s) * dir > 0; s += dir * 6) { const p = o.at(course, s); out.push([p.x, p.y]); } out.push([to.x, to.y]); let L = 0; for (let i = 1; i < out.length; i++) L += Math.hypot(out[i][0] - out[i - 1][0], out[i][1] - out[i - 1][1]); return { pts: out, d: L }; }

    // ---------- on the screen ----------
    const el = o.$(`<div class="fbr-nav"><button class="fbr-dial" data-map aria-label="Open the map"><canvas width="224" height="224"></canvas></button><p class="fbr-way" hidden><i><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l7 17-7-4-7 4z"/></svg></i><span><b></b><small></small></span></p></div>`), big = o.$(`<div class="fbr-chart" data-chart hidden role="dialog" aria-label="Map"><canvas></canvas><header><div><small>${c.name}</small><b>${o.title.charAt(0).toUpperCase() + o.title.slice(1)}</b></div><button data-shut aria-label="Close the map">✕</button></header><div class="fbr-places"></div></div>`);
    o.hud.append(el, big); const dial = el.querySelector('canvas'), dg = dial.getContext('2d'), wayEl = el.querySelector('.fbr-way'), plate = big.querySelector('canvas'), pg = plate.getContext('2d'), list = big.querySelector('.fbr-places');
    let me = { x: P[0].x, y: P[0].y, dir: 0 }, chosen = null, shown = null, route = null, routed = 0, n = 0, view = null, opened = false;
    // arrows on the ground, along the way
    const shape = new T.BufferGeometry(); shape.setAttribute('position', new T.Float32BufferAttribute([-0.5, -0.62, 0, 0.05, -0.62, 0, 0.62, 0, 0, 0.07, 0, 0, 0.05, 0.62, 0, -0.5, 0.62, 0], 3)); shape.setIndex([0, 1, 2, 0, 2, 3, 3, 2, 4, 3, 4, 5]); const arrows = new T.InstancedMesh(shape, new T.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.92, depthWrite: false, side: T.DoubleSide }), 9); arrows.frustumCulled = false; arrows.renderOrder = 7; arrows.userData.hill = 'own'; arrows.visible = false; o.scene.add(arrows); const M = new T.Object3D();
    const lay = now => { arrows.visible = Boolean(route && route.d > 14); if (!arrows.visible) return; let left = 5 - (now / 1000 * 3.2) % 3.6 + 3.6, i = 1, k = 0, [ax, ay] = route.pts[0]; for (; i < route.pts.length && k < 9; i++) { const [bx, by] = route.pts[i], L = Math.hypot(bx - ax, by - ay) || 1e-6; let u = left; while (u < L && k < 9) { const x = ax + (bx - ax) * u / L, y = ay + (by - ay) * u / L, fade = Math.min(1, (k + 0.4) / 2) * Math.min(1, (9 - k) / 3); M.position.set(x, y, (o.ground ? o.ground(x, y) : 0) + 0.07); M.rotation.set(0, 0, Math.atan2(by - ay, bx - ax)); M.scale.set(fade * 1.25, fade * 1.1, 1); M.updateMatrix(); arrows.setMatrixAt(k++, M.matrix); u += 3.6; } left = u - L; ax = bx; ay = by; } M.scale.set(0, 0, 0); M.updateMatrix(); for (; k < 9; k++) arrows.setMatrixAt(k, M.matrix); arrows.instanceMatrix.needsUpdate = true; };
    // where to: what was picked, for as long as it is still there to go to; otherwise what the job in hand asks for
    const target = () => { const all = o.places(); if (chosen && !all.some(p => p.id === chosen && p.open)) chosen = null; return all.find(p => p.id === chosen) || all.find(p => p.wanted && p.open) || null; };
    const mapped = (g, x, y, z, turn, w, h) => { g.save(); g.translate(w / 2, h / 2); g.rotate(turn); g.scale(z / sc, z / sc); g.drawImage(base, -X(x), -Y(y)); g.restore(); };
    const trail = (g, pts, put, w) => { if (!pts) return; g.lineJoin = g.lineCap = 'round'; for (const [lw, color] of [[w + 3, INK], [w, GOLD]]) { g.lineWidth = lw; g.strokeStyle = color; g.beginPath(); pts.forEach((p, i) => { const q = put(p[0], p[1]); i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]); }); g.stroke(); } };
    const arrow = (g, x, y, r, turn) => { g.save(); g.translate(x, y); g.rotate(turn); g.beginPath(); g.moveTo(0, -r); g.lineTo(r * 0.74, r * 0.82); g.lineTo(0, r * 0.42); g.lineTo(-r * 0.74, r * 0.82); g.closePath(); g.lineWidth = r * 0.42; g.strokeStyle = INK; g.lineJoin = 'round'; g.stroke(); g.fillStyle = '#fff'; g.fill(); g.restore(); };
    function drawDial(all) {
      const w = 224, R = w / 2, z = 0.92, turn = me.dir - Math.PI / 2, co = Math.cos(turn), si = Math.sin(turn), put = (x, y) => { const vx = (x - me.x) * z, vy = -(y - me.y) * z; return [R + vx * co - vy * si, R + vx * si + vy * co + 26]; };
      dg.save(); dg.clearRect(0, 0, w, w); dg.beginPath(); dg.arc(R, R, R - 3, 0, TAU); dg.clip(); dg.fillStyle = C.ground; dg.fillRect(0, 0, w, w); dg.save(); dg.translate(0, 26); mapped(dg, me.x, me.y, z, turn, w, w); dg.restore(); trail(dg, route && route.pts, put, 7);
      for (const p of all) { if (!p.open && p.id !== (shown && shown.id)) continue; let [x, y] = put(p.x, p.y); const dx = x - R, dy = y - R, L = Math.hypot(dx, dy), far = L > R - 22; if (far && !(shown && shown.id === p.id) && L > R * 5) continue; if (far) { x = R + dx / L * (R - 22); y = R + dy / L * (R - 22); } face(dg, p.face, x, y, far ? 14 : 18, true); }
      arrow(dg, R, R + 26, 15, 0); dg.restore(); dg.beginPath(); dg.arc(R, R, R - 3, 0, TAU); dg.lineWidth = 5; dg.strokeStyle = 'rgba(255,255,255,.85)'; dg.stroke(); }
    function drawPlate() {
      const dpr = Math.min(2, window.devicePixelRatio || 1), w = big.clientWidth, h = big.clientHeight; if (!w) return; if (plate.width !== Math.round(w * dpr)) { plate.width = Math.round(w * dpr); plate.height = Math.round(h * dpr); } pg.setTransform(dpr, 0, 0, dpr, 0, 0); pg.fillStyle = C.ground; pg.fillRect(0, 0, w, h);
      const { x, y, z } = view, put = (a, b) => [w / 2 + (a - x) * z, h / 2 - (b - y) * z]; mapped(pg, x, y, z, 0, w, h); trail(pg, route && route.pts, put, 5);
      pg.font = '600 11px "Space Grotesk",Arial,sans-serif'; pg.textAlign = 'center'; for (const m of o.marks || []) { if (!m.call || m.minor) continue; const [a, b] = put(m.x, m.y); if (a < -40 || a > w + 40 || b < 60 || b > h) continue; pg.lineWidth = 3.5; pg.strokeStyle = 'rgba(20,20,22,.85)'; pg.lineJoin = 'round'; pg.strokeText(m.name, a, b); pg.fillStyle = '#d5dae0'; pg.fillText(m.name, a, b); }
      for (const p of o.places()) { const [a, b] = put(p.x, p.y), on = shown && shown.id === p.id; face(pg, p.face, a, b, on ? 19 : 15, p.open); if (on) { pg.beginPath(); pg.arc(a, b, 25, 0, TAU); pg.lineWidth = 2.5; pg.strokeStyle = '#fff'; pg.stroke(); } }
      const [a, b] = put(me.x, me.y); arrow(pg, a, b, 12, Math.PI / 2 - me.dir); }
    function fill() { const all = o.places().map(p => ({ ...p, d: way(me, p).d })).sort((a, b) => b.open - a.open || a.d - b.d); list.innerHTML = '<p>Where to?</p>'; for (const p of all) { const e = o.$(`<button ${p.open ? '' : 'disabled'} class="${shown && shown.id === p.id ? 'on' : ''}"><canvas width="72" height="72"></canvas><span><b></b><small></small></span><i></i></button>`); face(e.querySelector('canvas').getContext('2d'), p.face, 36, 36, 30, p.open); e.querySelector('b').textContent = p.name; e.querySelector('small').textContent = p.sub; e.querySelector('i').textContent = p.open ? feet(p.d) : 'Done'; e.onclick = () => { if (shown && shown.id === p.id) { chosen = null; api.close(); return; } api.pick(p.id); api.close(); }; list.append(e); } }
    const refresh = () => { shown = target(); route = shown ? way(me, shown) : null; };
    const api = {
      // the same map on a screen in a car (cabin.js): the box it is drawn in, and which way the car faces
      screen(g, x, y, w, h, car) { const z = 1.5, turn = car.h - Math.PI / 2, co = Math.cos(turn), si = Math.sin(turn), low = h * 0.2; g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.translate(x, y); g.fillStyle = C.ground; g.fillRect(0, 0, w, h); g.save(); g.translate(0, low); mapped(g, car.x, car.y, z, turn, w, h); g.restore(); trail(g, route && route.pts, (a, b) => { const vx = (a - car.x) * z, vy = -(b - car.y) * z; return [w / 2 + vx * co - vy * si, h / 2 + low + vx * si + vy * co]; }, 9); arrow(g, w / 2, h / 2 + low, 17, 0); g.restore(); },
      get dest() { return shown; }, get opened() { return opened; },
      pick(id) { chosen = id; o.buzz(14); refresh(); },
      open() { if (opened) return; opened = true; o.hold(true); o.buzz(10); big.hidden = false; refresh(); const w = big.clientWidth, h = big.clientHeight, room = Math.max(160, h - 330), spanX = W - PAD * 1.2, spanY = H - PAD * 1.2, z = Math.max(0.24, Math.min(w / spanX, room / spanY)) * (o.net ? 2.1 : 1.55); view = w > h || w >= 820 ? { x: me.x + 165 / z, y: me.y, z } : { x: me.x, y: me.y - 90 / z, z }; /* clear of the list */ fill(); drawPlate(); },
      close() { if (!opened) return; opened = false; big.hidden = true; o.hold(false); n = 0; },
      tick(at, now) { me = at; if (opened) return; if (now - routed > 260) { routed = now; refresh(); wayEl.hidden = !shown; if (shown) { wayEl.querySelector('b').textContent = shown.name; wayEl.querySelector('small').textContent = feet(route.d); } } else if (route) route.pts[0] = [me.x, me.y];
        lay(now); if (shown && route) { let i = 1, L = 0; while (i < route.pts.length - 1 && L < 16) { L += Math.hypot(route.pts[i][0] - route.pts[i - 1][0], route.pts[i][1] - route.pts[i - 1][1]); i++; } const q = route.pts[Math.min(i, route.pts.length - 1)], turn = me.dir - Math.atan2(q[1] - me.y, q[0] - me.x); wayEl.querySelector('i').style.transform = `rotate(${(turn * 180 / Math.PI).toFixed(0)}deg)`; }
        if (n++ % 3 === 0) drawDial(o.places()); },
      key(e) { if (e.key === 'Escape' && opened) { api.close(); return true; } if (e.key === 'm' || e.key === 'M') return false; return false; } };
    el.querySelector('[data-map]').onclick = e => { e.stopPropagation(); api.open(); }; big.querySelector('[data-shut]').onclick = () => api.close();
    // the big map is moved with a finger, and made larger with two or the wheel; a press on a pin is a choice
    { const down = new Map(); let moved = 0, gap = 0; const spot = e => { const r = plate.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }, zoom = (k, x, y) => { const w = big.clientWidth, h = big.clientHeight, z = clamp(view.z * k, 0.2, 4); view.x += (x - w / 2) * (1 / view.z - 1 / z); view.y -= (y - h / 2) * (1 / view.z - 1 / z); view.z = z; };
      plate.addEventListener('pointerdown', e => { try { plate.setPointerCapture(e.pointerId); } catch { /* it was let go already */ } if (!down.size) moved = 0; down.set(e.pointerId, spot(e)); gap = 0; });
      plate.addEventListener('pointermove', e => { const was = down.get(e.pointerId); if (!was) return; const now = spot(e), dx = now[0] - was[0], dy = now[1] - was[1]; down.set(e.pointerId, now); moved += Math.abs(dx) + Math.abs(dy); if (down.size === 1) { view.x -= dx / view.z; view.y += dy / view.z; } else { const [a, b] = [...down.values()], g = Math.hypot(a[0] - b[0], a[1] - b[1]); if (gap) zoom(g / gap, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); gap = g; } view.x = clamp(view.x, x0, x1); view.y = clamp(view.y, y0, y1); drawPlate(); });
      const up = e => { const was = down.get(e.pointerId); down.delete(e.pointerId); gap = 0; if (!was || down.size || moved > 9 || e.type !== 'pointerup') return; const w = big.clientWidth, h = big.clientHeight; let best = null, bd = 34; for (const p of o.places()) { if (!p.open) continue; const d = Math.hypot(w / 2 + (p.x - view.x) * view.z - was[0], h / 2 - (p.y - view.y) * view.z - was[1]); if (d < bd) { bd = d; best = p; } } if (best) { api.pick(best.id); fill(); drawPlate(); } };
      for (const k of ['pointerup', 'pointercancel', 'lostpointercapture']) plate.addEventListener(k, up); plate.addEventListener('wheel', e => { e.preventDefault(); const [x, y] = spot(e); zoom(Math.exp(-e.deltaY * 0.0015), x, y); drawPlate(); }, { passive: false }); }
    return api;
  }
  window.FBChart = { create, feet };
})();
