/* Future Basics: City Circuit. A street racer on real city streets, played on the shop.
 *
 * One file, no build step. It mounts into an element, loads three.js, and draws the race one of two ways:
 *   - on Google's tilted 3D map (when a Maps key is given): the cars are drawn into the map itself (WebGLOverlayView), and the map's camera
 *     follows the player, so the streets and buildings are the real ones;
 *   - on its own city (no key, or the map failed to load): the same circuit with a road, kerbs and plain blocks either side.
 * Everything else is shared: the circuits (src/race/circuits.json, real street lines), the driving, the rivals, the screens.
 *
 * The world is flat metres around the circuit's centre: x east, y north, z up. A circuit is a closed line with a point every 8 m.
 * Winning (a podium) unlocks the city's car and the next city. The hub keeps a signed-in player's wins and issues their discount code
 * (src/race-routes.js); with no hub, or signed out, progress stays on the device and a win is kept to claim after signing in.
 */
(function () {
  'use strict';
  const THREE_PATH = '/vendor/three/build/three.module.js'; // three.js, served by the hub beside the game (src/race-routes.js)
  const ORDER = ['philadelphia', 'san-francisco', 'las-vegas', 'paris', 'tokyo', 'hong-kong', 'london'];
  // The car each city unlocks, and how it drives: top speed (m/s), pull (m/s²), cornering grip (m/s² sideways), brakes (m/s²).
  const CARS = {
    formula: { name: 'FB-01', kind: 'Open-wheel racer', shape: 'formula', color: 0xc1121f, top: 82, pull: 17, grip: 30, brake: 34 },
    philadelphia: { name: 'Broad Street Quad', kind: 'Quad', shape: 'quad', color: 0x1f8a4c, top: 52, pull: 21, grip: 22, brake: 26 },
    'san-francisco': { name: 'Hill Climber', kind: 'Muscle coupe', shape: 'coupe', color: 0xe07a1f, top: 74, pull: 15, grip: 23, brake: 27 },
    'las-vegas': { name: 'Neon Strip', kind: 'Supercar', shape: 'super', color: 0x7b2ff7, top: 90, pull: 18, grip: 27, brake: 31 },
    paris: { name: 'Rally Rive', kind: 'Rally hatch', shape: 'hatch', color: 0x1d4ed8, top: 66, pull: 16, grip: 28, brake: 30 },
    tokyo: { name: 'Bayshore R', kind: 'Twin-turbo coupe', shape: 'gt', color: 0x8d99ae, top: 86, pull: 19, grip: 28, brake: 32 },
    'hong-kong': { name: 'Harbour Drift', kind: 'Drift sedan', shape: 'sedan', color: 0xd62828, top: 72, pull: 16, grip: 24, brake: 28 },
    london: { name: 'Mews Sprint', kind: 'City hatch', shape: 'mini', color: 0x0b6e4f, top: 60, pull: 15, grip: 29, brake: 29 },
    // One more is there from the start, and seven are for winning outright: `first` is the city whose race has to be won, not only finished in the first three (stable.js, bikes.js)
    kessel: { name: 'Kessel 6', kind: 'Rear-engined coupe', shape: 'kessel', color: 0xd9d9ca, accent: 0x1c1c1e, top: 84, pull: 18, grip: 28.5, brake: 34 },
    ironbridge: { name: 'Ironbridge GT', kind: 'Endurance GT', shape: 'ironbridge', color: 0x16357a, accent: 0xf08c1d, top: 92, pull: 18, grip: 29, brake: 33, first: 'philadelphia' },
    blacktop: { name: 'Blacktop Twin', kind: 'Big twin motorcycle', shape: 'blacktop', color: 0x17171c, accent: 0xc0964a, top: 58, pull: 14, grip: 19, brake: 21, half: 0.55, first: 'san-francisco' },
    boulevard: { name: 'Boulevard XL', kind: 'Full-size SUV', shape: 'boulevard', color: 0x17171c, accent: 0xc9c9d1, top: 64, pull: 12.5, grip: 19.5, brake: 23, half: 1.08, first: 'las-vegas' },
    volata: { name: 'Volata V8', kind: 'Mid-engined berlinetta', shape: 'volata', color: 0xb3121d, accent: 0xf2efea, top: 91, pull: 19, grip: 28.5, brake: 33, first: 'paris' },
    hairpin: { name: 'Hairpin 1000', kind: 'Superbike', shape: 'hairpin', color: 0xf3eeea, accent: 0xc1121f, top: 88, pull: 23, grip: 26, brake: 27, half: 0.5, first: 'tokyo' },
    spigolo: { name: 'Spigolo 12', kind: 'V12 flagship', shape: 'spigolo', color: 0xd4e02f, accent: 0x1c1c1e, top: 94, pull: 19.5, grip: 27.5, brake: 33, first: 'hong-kong' },
    highfield: { name: 'Highfield', kind: 'Luxury four-by-four', shape: 'highfield', color: 0x9c8f78, accent: 0x121416, top: 68, pull: 13, grip: 21, brake: 25, half: 1.05, first: 'london' },
  };
  // the garage, in the order it is walked round: the two that are there from the start, then what each city gives, for a podium and for first place
  const FLEET = ['formula', 'kessel', ...ORDER.flatMap(id => [id, ...Object.keys(CARS).filter(k => CARS[k].first === id)])];
  // Who lines up against what: like with like. A grid is five of the player's own class, starting further along the list in each city; short classes
  // go round again in other paint
  const CLASS = { quad: ['philadelphia', 'london', 'paris'], road: ['tokyo', 'san-francisco', 'hong-kong', 'paris', 'london', 'kessel'], fast: ['volata', 'ironbridge', 'las-vegas', 'kessel', 'spigolo', 'tokyo'], big: ['boulevard', 'highfield', 'san-francisco'], bike: ['hairpin', 'blacktop'] };
  const classOf = id => (id === 'philadelphia' ? 'quad' : ['volata', 'ironbridge', 'las-vegas', 'spigolo', 'kessel'].includes(id) ? 'fast' : id === 'boulevard' || id === 'highfield' ? 'big' : id === 'hairpin' || id === 'blacktop' ? 'bike' : 'road');
  const PAINTS = [0x1d4ed8, 0xe07a1f, 0x0b6e4f, 0xf2efe6, 0x7b2ff7, 0x8d99ae, 0xf2c12e, 0x15171c]; // what the second and third of a kind are painted
  const SKIES = { random: 'Random', clear: 'Clear', golden: 'Golden hour', overcast: 'Overcast', dusk: 'Dusk', rain: 'Rain', storm: 'Rain at night' }; // the weather setting; each is drawn by storm.js
  const HALF = 8, WALL = 5, RIVALS = 5, GRID_GAP = 9;
  const STEER = 8.5, COAST = 1.6; // the stick pushed right over moves the car's line 8.5 m a second; off the gas a car loses 1.6 m/s², and more the faster it is going
  const $ = (h) => { const t = document.createElement('template'); t.innerHTML = h.trim(); return t.content.firstElementChild; };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), lerp = (a, b, t) => a + (b - a) * t;
  const fmt = (ms) => { const s = Math.max(0, ms) / 1000, m = Math.floor(s / 60); return `${m}:${(s - m * 60).toFixed(2).padStart(5, '0')}`; };
  const load = (src) => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.async = false; s.onload = ok; s.onerror = () => no(new Error('could not load ' + src)); document.head.appendChild(s); });
  const store = { get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode: progress lasts the visit */ } } };

  // ---------- the circuit: a closed line in metres, with what a car needs to know at each point ----------
  // Touches on the controls. A phone does not always say that a finger has lifted: a long press (Ollie is held for a grab), a swipe that
  // starts at the edge of the screen or a touch on something the HUD then takes away can each swallow it, and the button would stay held.
  // So nothing here relies on that one message. The HUD itself holds every touch from the moment it lands (hold). Each time any finger
  // lifts, what is still held is checked against the fingers that are really on the screen, and anything without a finger is let go; with
  // no finger left, everything is. A first finger landing clears whatever an earlier touch left behind, and so does putting the page away.
  const hold = (hud, e) => { try { hud.setPointerCapture(e.pointerId); } catch (err) { /* a pointer that is already gone */ } };
  const hands = (hud, up, letGo, held) => { const at = new Map(), note = e => { if (e.type === 'pointerdown' && e.isPrimary && e.pointerType === 'touch' && held().length) letGo(); at.set(e.pointerId, [e.clientX, e.clientY]); };
    const lifted = e => { const on = e.touches ? Array.from(e.touches) : []; if (!on.length) { at.clear(); return letGo(); } for (const id of held()) { const p = at.get(id); if (p && !on.some(t => Math.hypot(t.clientX - p[0], t.clientY - p[1]) < 90)) { at.delete(id); up({ pointerId: id }); } } };
    const away = () => { if (document.hidden) letGo(); }, menu = e => e.preventDefault();
    hud.addEventListener('pointerdown', note, true); hud.addEventListener('pointermove', note, true); hud.addEventListener('lostpointercapture', up); hud.addEventListener('contextmenu', menu);
    window.addEventListener('touchend', lifted, true); window.addEventListener('touchcancel', lifted, true); window.addEventListener('blur', letGo); document.addEventListener('visibilitychange', away);
    return () => { window.removeEventListener('touchend', lifted, true); window.removeEventListener('touchcancel', lifted, true); window.removeEventListener('blur', letGo); document.removeEventListener('visibilitychange', away); }; };
  // A spot kept over the road: if (x, y) is further from the middle of the course than the kerb, it is brought back to the kerb. The camera
  // uses it: the road's corridor is the one place a city's buildings are known not to stand (scripts/race/build-real.mjs keeps it clear).
  const OVER = { x: 0, y: 0 };
  function overRoad(track, x, y, from, lim = HALF + 0.5) { const p = track.P[track.near(x, y, from, 6, 6)], off = (x - p.x) * -p.ty + (y - p.y) * p.tx, k = Math.abs(off) > lim ? Math.sign(off) * (Math.abs(off) - lim) : 0; OVER.x = x + p.ty * k; OVER.y = y - p.tx * k; return OVER; }
  function buildTrack(c) {
    const k = Math.cos(c.center[0] * Math.PI / 180), P = c.points.map(p => ({ x: (p[1] - c.center[1]) * 111320 * k, y: (p[0] - c.center[0]) * 110540 })), n = P.length;
    let len = 0;
    for (let i = 0; i < n; i++) { const a = P[i], b = P[(i + 1) % n], d = Math.hypot(b.x - a.x, b.y - a.y) || 1e-6; a.s = len; a.d = d; a.tx = (b.x - a.x) / d; a.ty = (b.y - a.y) / d; len += d; }
    // how tight the line is here (1/radius), from the turn between the points either side
    for (let i = 0; i < n; i++) { const a = P[(i - 2 + n) % n], b = P[(i + 2) % n]; let t = Math.atan2(b.ty, b.tx) - Math.atan2(a.ty, a.tx); while (t > Math.PI) t -= 2 * Math.PI; while (t < -Math.PI) t += 2 * Math.PI; P[i].k0 = Math.abs(t) / (P[i].d * 4); P[i].ks = t / (P[i].d * 4); } // ks keeps the side: + bends left
    for (let i = 0; i < n; i++) P[i].k = Math.max(P[(i - 1 + n) % n].k0, P[i].k0, P[(i + 1) % n].k0); // the tightest of the points either side, so a sharp kink is seen coming
    // the fastest a car with this grip can take each point, having to brake for what is coming: the rivals drive this, and the guide line shows it
    const profile = (car) => { const v = P.map(p => Math.min(car.top, Math.sqrt(car.grip * 0.86 / Math.max(p.k, 1e-4)))); for (let r = 0; r < 2; r++) for (let i = n - 1; i >= 0; i--) { const j = (i + 1) % n; v[i] = Math.min(v[i], Math.sqrt(v[j] * v[j] + 2 * car.brake * 0.8 * P[i].d)); } return v; };
    const laps = Math.max(1, Math.ceil(3000 / len)); // a race is at least 3 km: one lap of most circuits, two of the shortest (Hong Kong)
    return { P, n, len, laps, total: n * laps, profile, lat0: c.center[0], lng0: c.center[1], k,
      // nearest point to (x, y), looking only just behind and just ahead of where the car was. A car moves under 2 m a frame and points are
      // 8 m apart, so this is all it can have reached, and at a hairpin it cannot hop across to the other leg of the corner.
      near(x, y, from, back = 2, fwd = 4) { let best = from, bd = Infinity; for (let o = -back; o <= fwd; o++) { const i = ((from + o) % n + n) % n, d = (P[i].x - x) ** 2 + (P[i].y - y) ** 2; if (d < bd) { bd = d; best = i; } } return best; },
      toLatLng(x, y) { return { lat: c.center[0] + y / 110540, lng: c.center[1] + x / (111320 * k) }; },
      toXY(lat, lng) { return { x: (lng - c.center[1]) * 111320 * k, y: (lat - c.center[0]) * 110540 }; },
      // the street a point of the circuit is on (circuits.json lists them as runs: [[first point, name], …])
      street(i) { let name = ''; for (const st of c.streets || []) { if (st[0] <= i) name = st[1]; else break; } return name || (c.streets?.length ? c.streets[c.streets.length - 1][1] : ''); } };
  }

  // ---------- the cars, built from boxes and wheels (forward is +x, up is +z) ----------
  function carModel(T, spec) {
    const g = new T.Group(), mat = (c, e) => new T.MeshLambertMaterial({ color: c, emissive: e || 0 });
    const box = (l, w, h, x, y, z, c, e) => { const m = new T.Mesh(new T.BoxGeometry(l, w, h), mat(c, e)); m.position.set(x, y, z); g.add(m); return m; };
    const wheel = (x, y, r, w) => { const m = new T.Mesh(new T.CylinderGeometry(r, r, w, 16), mat(0x17171a)); m.position.set(x, y, r); g.add(m); const hub = new T.Mesh(new T.CylinderGeometry(r * 0.5, r * 0.5, w + 0.02, 10), mat(0xb9bcc4)); hub.position.copy(m.position); g.add(hub); };
    const c = spec.color, dark = 0x1b1c20, glass = 0x23303d;
    if (spec.shape === 'formula') {
      box(3.3, 0.72, 0.42, 0, 0, 0.5, c); box(1.7, 0.36, 0.26, 2.2, 0, 0.42, c); box(0.34, 1.9, 0.07, 3.0, 0, 0.24, dark); box(1.5, 0.5, 0.36, -0.2, 0.62, 0.46, c); box(1.5, 0.5, 0.36, -0.2, -0.62, 0.46, c);
      box(0.4, 1.7, 0.09, -1.95, 0, 1.08, dark); box(0.5, 0.06, 0.5, -1.95, 0.84, 0.9, c); box(0.5, 0.06, 0.5, -1.95, -0.84, 0.9, c); box(0.7, 0.3, 0.42, -0.9, 0, 0.9, c);
      const helm = new T.Mesh(new T.SphereGeometry(0.2, 12, 10), mat(0xf5f5f5)); helm.position.set(0.25, 0, 0.86); g.add(helm);
      [[1.75, 0.9], [1.75, -0.9], [-1.5, 0.92], [-1.5, -0.92]].forEach(([x, y]) => wheel(x, y, 0.36, 0.4));
    } else if (spec.shape === 'quad') {
      box(1.5, 0.62, 0.42, 0, 0, 0.72, c); box(0.5, 1.0, 0.1, 0.72, 0, 0.72, dark); box(0.5, 1.0, 0.1, -0.72, 0, 0.72, dark); box(0.1, 0.9, 0.08, 0.55, 0, 1.22, dark);
      box(0.42, 0.44, 0.6, -0.2, 0, 1.3, 0x2b2d33); const helm = new T.Mesh(new T.SphereGeometry(0.2, 12, 10), mat(0xf5f5f5)); helm.position.set(-0.12, 0, 1.78); g.add(helm);
      [[0.72, 0.6], [0.72, -0.6], [-0.72, 0.6], [-0.72, -0.6]].forEach(([x, y]) => wheel(x, y, 0.4, 0.42));
    } else {
      const S = { coupe: [4.5, 1.86, 0.62, 2.0, 0.5, -0.35, 1], super: [4.5, 1.98, 0.5, 1.8, 0.42, -0.2, 1], hatch: [3.9, 1.76, 0.66, 2.2, 0.58, -0.25, 0], sedan: [4.6, 1.82, 0.66, 2.3, 0.56, -0.1, 0], mini: [3.3, 1.66, 0.64, 1.9, 0.6, -0.1, 0] }[spec.shape] || [4.4, 1.8, 0.62, 2, 0.5, -0.2, 0];
      const [L, W, bh, cl, ch, co, wing] = S;
      box(L, W, bh, 0, 0, 0.34 + bh / 2, c); box(cl, W * 0.86, ch, co, 0, 0.34 + bh + ch / 2, glass); box(cl * 0.96, W * 0.88, 0.06, co, 0, 0.34 + bh + ch + 0.03, c);
      box(0.06, W * 0.8, 0.14, L / 2, 0, 0.62, 0xfff6d5, 0x554a20); box(0.06, W * 0.8, 0.12, -L / 2, 0, 0.66, 0xb00000, 0x550000);
      if (wing) { box(0.36, W * 0.9, 0.06, -L / 2 + 0.25, 0, 0.34 + bh + 0.42, dark); box(0.1, 0.08, 0.4, -L / 2 + 0.25, W * 0.36, 0.34 + bh + 0.2, dark); box(0.1, 0.08, 0.4, -L / 2 + 0.25, -W * 0.36, 0.34 + bh + 0.2, dark); }
      [[L * 0.31, W / 2 - 0.08], [L * 0.31, -W / 2 + 0.08], [-L * 0.31, W / 2 - 0.08], [-L * 0.31, -W / 2 + 0.08]].forEach(([x, y]) => wheel(x, y, 0.34, 0.26));
    }
    const sh = new T.Mesh(new T.CircleGeometry(2.4, 20), new T.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.22, depthWrite: false })); sh.position.z = 0.03; sh.scale.set(1.15, 0.6, 1); sh.renderOrder = 30; g.add(sh);
    return g;
  }

  // ---------- what is drawn: the road, its edges, the guide line, the start, and (with no map) a city ----------
  function buildScene(T, track, onMap, city) {
    const scene = new T.Scene(), { P, n } = track, th = (city && city.theme) || {};
    scene.add(new T.AmbientLight(0xffffff, 0.78)); const sun = new T.DirectionalLight(0xffffff, 0.62); sun.position.set(-0.5, -0.8, 1.4); scene.add(sun);
    const ribbon = (inner, outer, z, color, opacity, colors, hard) => {
      if (hard) { // one colour to each stretch, with a clean edge between them (a kerb's stripes), so each stretch has its own corners
        const pos = new Float32Array(n * 12), col = new Float32Array(n * 12), idx = [];
        for (let i = 0; i < n; i++) { const a = P[i], b = P[(i + 1) % n], c = colors(i); pos.set([a.x - a.ty * inner, a.y + a.tx * inner, z, a.x - a.ty * outer, a.y + a.tx * outer, z, b.x - b.ty * inner, b.y + b.tx * inner, z, b.x - b.ty * outer, b.y + b.tx * outer, z], i * 12); for (let k = 0; k < 4; k++) col.set([c.r, c.g, c.b], i * 12 + k * 3); idx.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 1, i * 4 + 3, i * 4 + 2); }
        const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(pos, 3)); g.setAttribute('color', new T.BufferAttribute(col, 3)); g.setIndex(idx);
        const m = new T.Mesh(g, new T.MeshBasicMaterial({ vertexColors: true, transparent: opacity < 1, opacity, side: T.DoubleSide, depthWrite: false })); m.renderOrder = Math.round(z * 100); scene.add(m); return m;
      }
      const pos = new Float32Array((n + 1) * 6), col = colors ? new Float32Array((n + 1) * 6) : null, idx = [];
      for (let i = 0; i <= n; i++) { const p = P[i % n], nx = -p.ty, ny = p.tx; pos.set([p.x + nx * inner, p.y + ny * inner, z, p.x + nx * outer, p.y + ny * outer, z], i * 6); if (col) { const c = colors(i % n); col.set([c.r, c.g, c.b, c.r, c.g, c.b], i * 6); } if (i < n) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2); }
      const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(pos, 3)); if (col) g.setAttribute('color', new T.BufferAttribute(col, 3)); g.setIndex(idx);
      const m = new T.Mesh(g, new T.MeshBasicMaterial({ color: col ? 0xffffff : color, vertexColors: Boolean(col), transparent: opacity < 1, opacity, side: T.DoubleSide, depthWrite: false })); m.renderOrder = Math.round(z * 100); scene.add(m); return m; // flat on the ground and painted in order of height, so layers never flicker against each other
    };
    // the road, in the tarmac of the street it is on where that street is known for its colour (The Mall is red)
    const tar = new T.Color(th.night ? 0x1d1e24 : 0x2a2b30), tints = Object.entries(th.tint || {}).map(([k, v]) => [new RegExp(k, 'i'), new T.Color(v)]), tarAt = i => { const st = track.street(i), hit = tints.find(t => t[0].test(st)); return hit ? hit[1] : tar; };
    if (onMap) ribbon(-HALF, HALF, 0.02, 0x2a2b30, 0.34); else ribbon(-HALF, HALF, 0.02, 0, 1, tarAt, tints.length > 0);
    // kerbs in the city's two colours, a car's length of each
    const kA = new T.Color((th.kerb || [0xffffff, 0xffffff])[0]), kB = new T.Color((th.kerb || [0xffffff, 0xffffff])[1]), kerb = i => (Math.floor(i / 2) % 2 ? kA : kB);
    ribbon(HALF - 0.9, HALF, 0.05, 0, 1, kerb, true); ribbon(-HALF, -HALF + 0.9, 0.05, 0, 1, kerb, true);
    // the guide line: green where a racer is flat out, through amber to red where they are braking
    const fast = track.profile(CARS.formula), G = new T.Color(0x29c46a), A = new T.Color(0xf4b63f), R = new T.Color(0xe5383b);
    ribbon(-0.35, 0.35, 0.06, 0, onMap ? 0.9 : 0.8, i => { const t = clamp((fast[i] - 18) / 45, 0, 1); return t > 0.5 ? A.clone().lerp(G, (t - 0.5) * 2) : R.clone().lerp(A, t * 2); });
    // the start line: a chequered band across the road
    const s0 = P[0], chk = new T.Group(); for (let a = 0; a < 16; a++) for (let b = 0; b < 2; b++) { const m = new T.Mesh(new T.PlaneGeometry(1, 1), new T.MeshBasicMaterial({ color: (a + b) % 2 ? 0x111111 : 0xffffff })); m.position.set(b - 0.5, a - 7.5, 0); chk.add(m); }
    chk.position.set(s0.x, s0.y, 0.07); chk.rotation.z = Math.atan2(s0.ty, s0.tx); scene.add(chk);
    // the city round the road: its sky, water, parks, buildings and landmarks (city.js). On a Google map only the landmarks' names are kept.
    if (city && window.FBCity) { if (!onMap) { ribbon(HALF, HALF + WALL, 0.01, th.night ? 0x2b2d36 : 0xcfd2cc, 1); ribbon(-HALF - WALL, -HALF, 0.01, th.night ? 0x2b2d36 : 0xcfd2cc, 1); } try { scene.userData.city = window.FBCity.build(T, scene, track, city, { onMap }); } catch (e) { scene.userData.city = null; } }
    if (!onMap && !scene.userData.city) {
      scene.background = new T.Color(0xdfe6ea); scene.fog = new T.Fog(0xdfe6ea, 260, 900);
      const ground = new T.Mesh(new T.PlaneGeometry(9000, 9000), new T.MeshLambertMaterial({ color: 0xe9e9e4 })); ground.position.z = -0.05; scene.add(ground);
      ribbon(HALF, HALF + WALL, 0.01, 0xcfd2cc, 1); ribbon(-HALF - WALL, -HALF, 0.01, 0xcfd2cc, 1);
      // plain blocks either side, kept clear of every part of the circuit (it folds back on itself in places)
      const cell = 24, grid = new Set(); P.forEach(p => { for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) grid.add(`${Math.round(p.x / cell) + a},${Math.round(p.y / cell) + b}`); });
      const spots = []; let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
      for (let i = 0; i < n; i += 4) for (const side of [-1, 1]) for (const row of [0, 1]) { const p = P[i], off = HALF + WALL + 16 + row * 34 + rnd() * 8, x = p.x - p.ty * off * side, y = p.y + p.tx * off * side; if (grid.has(`${Math.round(x / cell)},${Math.round(y / cell)}`)) continue; grid.add(`${Math.round(x / cell)},${Math.round(y / cell)}`); spots.push([x, y, 14 + rnd() * 12, 14 + rnd() * 12, 10 + rnd() * rnd() * 70, Math.atan2(p.ty, p.tx), rnd()]); }
      const inst = new T.InstancedMesh(new T.BoxGeometry(1, 1, 1), new T.MeshLambertMaterial({ color: 0xffffff }), spots.length), d = new T.Object3D(), tint = new T.Color();
      spots.forEach(([x, y, w, l, h, r, t], i) => { d.position.set(x, y, h / 2); d.rotation.set(0, 0, r); d.scale.set(w, l, h); d.updateMatrix(); inst.setMatrixAt(i, d.matrix); inst.setColorAt(i, tint.setHSL(0.6, 0.04, 0.74 + t * 0.2)); });
      scene.add(inst);
    }
    return scene;
  }

  // ---------- the grid and one step of the race (no drawing: the tests and the tuning drive these directly) ----------
  // Rivals start ahead in pairs with the player at the back. They are matched to the car the player chose (so any car can win, and a
  // faster car is a faster race), and each city's rivals are closer to its full pace than the last city's: 90% in the first, 97% in the seventh.
  function makeGrid(track, me, level, mine) {
    const kin = mine === 'formula' ? ['formula'] : CLASS[classOf(mine)].filter((id, i, all) => id !== mine || all.length < 3), pool = Array.from({ length: RIVALS }, (_, i) => { const id = kin[(i + level) % kin.length], again = i >= kin.length || id === mine; return again && mine !== 'formula' ? { ...CARS[id], color: PAINTS[(i * 3 + level) % PAINTS.length] } : CARS[id]; }), cars = [], f = 0.9 + level * 0.012, rival = { top: me.top * f, grip: me.grip * f * f, brake: me.brake * f, pull: me.pull * 0.96 };
    for (let i = 0; i <= RIVALS; i++) {
      const isMe = i === RIVALS, spec = isMe ? me : pool[i], back = (i + 1) * GRID_GAP, idx = ((track.n - Math.round(back / 8)) % track.n + track.n) % track.n, p = track.P[idx], lane = (i % 2 ? 1 : -1) * 3;
      cars.push({ me: isMe, spec, x: p.x - p.ty * lane, y: p.y + p.tx * lane, h: Math.atan2(p.ty, p.tx), v: 0, idx, prog: -Math.round(back / 8), lane, pace: 1 - i * 0.015, done: 0 });
    }
    return { cars, rival };
  }
  // Rain: every car on the grid has less grip and longer brakes, by the same share, so a wet race is slower but no less fair
  const inRain = s => ({ ...s, grip: s.grip * 0.88, brake: s.brake * 0.9, pull: s.pull * 0.96, wet: true });
  // Seven gears. Where in its gear a car is, 0 to 1; it changes up at the top of one and down a little below the bottom, so it does not hunt between two
  const GEARS = 7, gearFloor = g => Math.pow((g - 1) / GEARS, 1 / 0.9), revsIn = (fr, g) => clamp((fr - gearFloor(g)) / (gearFloor(g + 1) - gearFloor(g)), 0, 1);
  const ease = (k, dt) => 1 - Math.exp(-k * dt); // the share of the way to go in one step: the same drive at any frame rate
  const lean = (from, to, up, down, dt) => (to > from ? Math.min(to, from + up * dt) : Math.max(to, from - down * dt));
  // How the player's car is driven, from the thumbs to the road.
  //   run.thr, run.brk  the pedals, 0 to 1: they squeeze in and come off again over a moment, and can be held part way
  //   run.load          where the weight is: +1 over the back wheels (on the gas), -1 over the front (on the brake)
  //   run.lat           how hard the car is turning, m/s² to the right: the tyres take a moment to load up, longer the faster it goes
  // The tyres have so much grip and share it: what goes into braking or pulling away is not there for the corner.
  function pedals(run, dt, input, s, v, top, assist) {
    const gas = clamp(Number(input.g) || 0, 0, 1), foot = clamp(Number(input.b) || 0, 0, 1), brk = Math.max(foot, assist ? 0.85 : 0);
    run.brk = lean(run.brk || 0, brk, 6.5, 9, dt); run.thr = lean(run.thr || 0, brk > 0.02 ? 0 : gas, 3.8, 7, dt);
    const fr = v / s.top; let gr = run.gr || 1; if (gr < GEARS && fr >= gearFloor(gr + 1)) { gr++; if (run.thr > 0.2) run.shift = 0.07; } else if (gr > 1 && fr < gearFloor(gr) - 0.022) gr--; run.gr = gr; run.rev = revsIn(fr, gr); run.shift = Math.max(0, (run.shift || 0) - dt);
    // the engine pulls hardest two thirds of the way up each gear, and lets go for a moment at each change
    const pull = s.pull * 1.12 * (run.tow ? 1.3 : 1) * (0.93 + 0.12 * Math.sin(Math.PI * Math.min(1, run.rev * 0.75))) * (run.shift > 0 ? 0.35 : 1) * (1 - (v / top) ** 2);
    // off the gas the engine holds the car back, more in a low gear
    const drag = (COAST + v * 0.09) * (1 + 0.25 * (1 - (gr - 1) / 6)), along = pull * run.thr - drag * (1 - run.thr) - s.brake * run.brk * (0.94 + 0.1 * fr);
    run.load = lerp(run.load || 0, clamp(along / s.brake, -1, 1), ease(7, dt)); return along;
  }
  // what is left for the corner, and how well the front bites: weight over the front turns the car in, power pushes it wide
  const cornering = (run, s, v) => s.grip * 1.06 * Math.sqrt(1 - 0.3 * run.brk * run.brk) * (1 - 0.07 * run.thr * clamp(1 - v / 55, 0, 1)) * (1 - 0.06 * clamp(run.load, -1, 1)) * (1 - clamp(Math.abs(run.slip || 0) - 0.2, 0, 0.3) * 0.8);
  // Knocks. `dv` is how much speed the knock took up, in m/s, square on to what was hit: a brush is 1 or 2, running into the back of a car
  // that is braking 10, a wall head on 40. Under 3 it only scuffs. Each side of the car keeps its own count, from 0 (as new) to 1 (wrecked).
  // run.aid.damage: 'full' (to begin with) bends the car and hurts how it drives, 'looks' only bends it, 'off' does neither.
  const SOFT = 3, hurtBy = dv => clamp((dv - SOFT) / 34, 0, 0.55), PARTS = ['front', 'rear', 'left', 'right'];
  function knock(run, part, dv) { if ((run.aid || {}).damage === 'off') return 0; const d = run.dmg ||= { front: 0, rear: 0, left: 0, right: 0 }, by = hurtBy(dv) * (1 - 0.35 * d[part]); d[part] = Math.min(1, d[part] + by); return by; }
  // What the damage does. A bent nose lets the front lift and the engine run hot: less top speed, less bite. A bent side drags a wheel: less grip,
  // and the car pulls that way. It is never enough to put a race out of reach: a wreck still has seven eighths of its speed.
  function hurt(run, s) { const d = run.dmg; if (!d || (run.aid || {}).damage === 'looks') return s; const all = d.front + d.rear + d.left + d.right; if (all < 0.05) return s;
    return Object.assign(run.hurtSpec ||= {}, s, { top: s.top * (1 - 0.08 * d.front - 0.05 * d.rear), pull: s.pull * (1 - 0.08 * d.front), grip: s.grip * (1 - 0.05 * d.front - 0.04 * d.rear - 0.07 * Math.max(d.left, d.right)), brake: s.brake * (1 - 0.06 * d.front) }); }
  const pullOf = run => (run.dmg && (run.aid || {}).damage !== 'looks' ? (run.dmg.right - run.dmg.left) * 0.07 : 0);

  // How far a vehicle's bodywork stands out from its middle toward a wall: turn is its heading from the road's, side is which wall (1 left, -1
  // right). It is the bodywork that meets a wall, so a car going in nose first stops a nose's length short of it. [ahead, behind, half its width]
  const BODY = { formula: [2.88, 2.7, 1.02], quad: [1.14, 1.15, 0.68], hairpin: [1.04, 1.04, 0.36], blacktop: [1.22, 1.16, 0.38], boulevard: [2.71, 2.71, 1.13], highfield: [2.52, 2.52, 1.02], coupe: [2.39, 2.39, 1.02], super: [2.32, 2.32, 1.11], hatch: [2.06, 2.06, 1.01], gt: [2.34, 2.34, 1.01], sedan: [2.4, 2.4, 0.98], mini: [1.84, 1.84, 0.92], kessel: [2.24, 2.24, 1.0], ironbridge: [2.43, 2.43, 1.08], volata: [2.33, 2.33, 1.06], spigolo: [2.43, 2.43, 1.16] };
  const bodyOf = spec => BODY[spec.shape] || BODY.gt;
  const reach = (spec, turn, side) => { const [f, r, w] = bodyOf(spec), into = Math.sin(turn) * side; return (into > 0 ? f : r) * Math.abs(into) + w * Math.abs(Math.cos(turn)); };
  // one step: the player from their thumbs, the rivals along the line. input: { x, g, b }: the stick from -1 (full left) to 1 (full right), the gas
  // and the brake from 0 to 1 (held part way they are part on). bump(e) is told of every knock: { kind: 'wall' | 'car' | 'scrape', dv, by (how much
  // it hurt), part, at: [ahead, left] where on the player's car, k and kat: the rival it met and where on that car }
  function step(run, dt, input, profile, bump = () => {}) {
    const { track, cars } = run, P = track.P, me = cars[cars.length - 1], s = hurt(run, me.spec);
    // the braking aid (a setting, on to begin with) also brakes for a corner the car would not make: a little late, so braking early by hand is still the quick way round
    const safe = run.mine && (run.aid || {}).brake !== false ? run.mine[(me.idx + 1) % track.n] * 0.98 : Infinity, assist = me.v > safe, topNow = s.top * (run.tow ? 1.07 : 1) * (run.dusty ? 0.93 : 1), along = pedals(run, dt, input, s, me.v, topNow, assist);
    const n = track.n, here = P[me.idx], off0 = (me.x - here.x) * -here.ty + (me.y - here.y) * here.tx, aid = run.aid || {};
    if (aid.steer) {
      // Assisted steering (a setting): the stick moves the line the car is holding across the road, faster the further it is pushed, and the
      // car steers itself onto that line along the road ahead. How fast it can swing is still the car's grip at this speed.
      run.steer = -clamp(Number(input.x) || 0, -1, 1);
      run.line = clamp((run.line ?? off0) + run.steer * STEER * dt, -(HALF - 0.9), HALF - 0.9);
      const A = P[(me.idx + Math.max(1, Math.round((7 + me.v * 0.28) / 8))) % n];
      let d = Math.atan2(A.y + A.tx * run.line - me.y, A.x - A.ty * run.line - me.x) - me.h; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
      const turn = Math.min(2.4, cornering(run, s, me.v) / Math.max(me.v, 7)); run.yaw = lerp(run.yaw || 0, clamp(d * 8, -turn, turn), ease(22, dt)); me.h += run.yaw * dt; run.lat = -run.yaw * me.v;
    } else {
      // The stick turns the wheel, and the wheel loads the tyres, and the tyres turn the car: each takes a moment, and at speed the wheel is heavier
      // and the car slower to answer. Let go and it comes back to straight by itself. Right over, the car turns as hard as the tyres can hold at this
      // speed, so a corner taken too fast runs wide whatever the stick does. Small movements near the middle are gentle, for a line down a straight.
      const want = clamp((Number(input.x) || 0) + pullOf(run) * clamp(me.v / 20, 0, 1), -1, 1), aim = Math.sign(want) * Math.pow(Math.abs(want), 1.4), was = run.wheel ?? 0, fast = clamp(me.v / 80, 0, 1), back = Math.abs(aim) < Math.abs(was) || aim * was < 0;
      run.wheel = lerp(was, aim, ease(back ? 22 : lerp(16, 12, fast), dt)); const hold = Math.min(cornering(run, s, me.v), me.v * me.v / 5.5); // under about 45 km/h it is the turning circle, not the grip, that says how tight
      run.lat = lerp(run.lat || 0, run.wheel * hold, ease(lerp(36, 23, fast), dt)); me.h -= run.lat / Math.max(me.v, 1.5) * dt; run.steer = -run.wheel; run.line = off0;
      // facing back down the road for more than a couple of seconds: the car is put back on it, pointing the right way
      const fwd = Math.cos(me.h) * here.tx + Math.sin(me.h) * here.ty; run.wrong = fwd < -0.25; run.wrongFor = run.wrong ? (run.wrongFor || 0) + dt : 0;
      if (run.wrongFor > 2.5) { me.x = here.x; me.y = here.y; me.h = run.wasH = Math.atan2(here.ty, here.tx); run.slip = run.slipV = run.lat = 0; me.v = Math.min(me.v, 8); run.wheel = 0; run.wrongFor = 0; run.wrong = false; }
    }
    // The tyres slide. The harder the car is turning for its speed the further its tail hangs out; braking into the turn, a heavy foot on the way
    // out of a slow one, and rain, let it go further. It swings like a weight on a spring, so flicking the stick the other way throws the tail across. A big slide costs a little speed.
    { let dh = me.h - (run.wasH ?? me.h); while (dh > Math.PI) dh -= 2 * Math.PI; while (dh < -Math.PI) dh += 2 * Math.PI; if (Math.abs(dh) > 0.4) dh = 0; run.wasH = me.h; const load = clamp(-dh / Math.max(dt, 1e-3) * Math.max(me.v, 7) / s.grip, -1.1, 1.1), loose = (0.07 + run.brk * 0.13 + run.thr * 0.22 * clamp(1 - me.v / 42, 0, 1) * (s.pull / 17) + (s.wet ? 0.06 : 0)) * clamp((me.v - 5) / 17, 0, 1), want = load * Math.abs(load) * loose;
      run.slipV = (run.slipV || 0) + ((want - (run.slip || 0)) * 70 - (run.slipV || 0) * 10) * Math.min(dt, 0.034); run.slip = clamp((run.slip || 0) + run.slipV * Math.min(dt, 0.034), -0.5, 0.5); me.v -= Math.max(0, Math.abs(run.slip) - 0.1) * me.v * 0.35 * dt; }
    // tucked in behind a rival the air is thinner: a tow, worth a little more speed until the player pulls out to pass
    run.tow = cars.some(k => !k.me && k.prog - me.prog >= 1 && k.prog - me.prog <= 5 && (k.x - me.x) ** 2 + (k.y - me.y) ** 2 < 44 * 44 && Math.abs((k.x - me.x) * -here.ty + (k.y - me.y) * here.tx) < 2.6);
    // the last couple of metres by each kerb are dusty: fine for a pass, slower to sit on, so hugging one edge all race is not a way to win
    run.dusty = Math.abs(off0) > 5.6;
    me.v = clamp(me.v + along * dt, 0, Math.max(topNow, me.v - 8 * dt)); run.assist = assist && !input.b;
    // a car is solid: right behind a rival and in its line, the player goes at its speed until they pull out to pass
    // (measured along the road and across it, not from the car's nose, so a rival cannot be driven through on the inside of a corner)
    const ch = Math.cos(me.h), sh = Math.sin(me.h), sMe = here.s + (me.x - here.x) * here.tx + (me.y - here.y) * here.ty, ahead = k => { let g = (k.s ?? P[k.idx].s) - sMe; if (g > track.len / 2) g -= track.len; if (g < -track.len / 2) g += track.len; return g; };
    run.held = false; run.shove = (run.shove || 0) * Math.exp(-4.5 * dt); // shove: thrown sideways by a knock, m/s to the left
    // Closer than a car's length (4.5 m) it is pushed back, so the nose never rides up into the car ahead. Arriving there much faster than the car
    // ahead is running into the back of it: the two share the speed, and both are the worse for it.
    // The gap to pass through has to be on the line the player is holding as well as where the car is now, so a car that only drifts wide in
    // a corner does not slip by: passing takes a thumb.
    const across0 = me.v * (ch * -here.ty + sh * here.tx);
    for (const k of cars) { if (k.me) continue; const g = ahead(k), ko = k.off ?? k.lane, d = off0 - ko, wide = (s.half || 1.02) + (k.spec.half || 1.02);
      // door to door: neither is behind the other, so they lean on each other and are thrown apart
      if (run.clock > 2500 && Math.abs(g) < 3.1 && Math.abs(d) < wide) { const sg = Math.sign(d) || 1, deep = wide - Math.abs(d), dv = Math.max(0, -sg * across0) + (k.at !== undefined ? Math.max(0, sg * (k.lane - k.at) * 1.6) : 0), room = HALF - 1.1 - Math.abs(ko), give = sg * ko < 0 && room < deep * 0.5 ? clamp(room, 0, deep * 0.5) : deep * 0.5;
        me.x += -here.ty * sg * (deep - give); me.y += here.tx * sg * (deep - give); if (k.at !== undefined) { k.at -= sg * give; k.lane = clamp(k.lane - sg * (give + 0.25), -6.9, 6.9); }
        if (dv > 0.8 && run.clock - (k.metAt ?? -1e9) > 380) { k.metAt = run.clock; const part = sg > 0 ? 'right' : 'left', by = knock(run, part, dv * 1.5); run.shove += sg * Math.min(3.2, dv * 0.55); run.slipV = (run.slipV || 0) + sg * Math.min(1.6, dv * 0.22) * (g > 0 ? 1 : -1); k.wob = (k.wob || 0) - sg * Math.min(0.16, 0.03 + dv * 0.02); me.v *= 1 - Math.min(0.08, dv * 0.012); k.v *= 1 - Math.min(0.10, dv * 0.016); bump({ kind: 'car', dv: dv * 1.5, by, part, at: [clamp(g / 2, -1.7, 1.7), -sg * 0.95], k, kat: [clamp(-g / 2, -1.7, 1.7), sg * 0.95] }); }
        continue; }
      if (g > 0 && g < 6 && (Math.abs(ko - off0) < 2.2 || Math.abs(ko - run.line) < 2.2) && (me.v > k.v || g < 4.5)) {
        const dv = me.v - k.v; if (g < 4.7 && dv > 2.2 && Math.abs(d) < 2.2 && run.clock - (k.metAt ?? -1e9) > 380) { k.metAt = run.clock; const by = knock(run, 'front', dv * 1.15); me.v -= dv * 0.72; k.v += dv * 0.34; k.wob = (k.wob || 0) + (Math.sign(-d) || 1) * Math.min(0.2, dv * 0.012); run.slipV = (run.slipV || 0) + (Math.sign(d) || 1) * Math.min(1.2, dv * 0.07); bump({ kind: 'car', dv: dv * 1.15, by, part: 'front', at: [2.1, clamp(-d / 2, -0.7, 0.7)], k, kat: [-2.1, clamp(d / 2, -0.7, 0.7)] }); }
        if (g < 4.7 || me.v - k.v < 5) me.v = Math.min(me.v, Math.max(k.v * 0.99, me.v - 60 * dt)); if (g < 4.5) me.v = Math.min(me.v, Math.max(0, k.v - (4.5 - g) * 3)); run.held = true; } }
    me.x += (ch * me.v - here.ty * run.shove) * dt; me.y += (sh * me.v + here.tx * run.shove) * dt;
    const before = me.idx; me.idx = track.near(me.x, me.y, me.idx); let moved = me.idx - before; if (moved > n / 2) moved -= n; if (moved < -n / 2) moved += n; me.prog += moved;
    const p = P[me.idx], off = (me.x - p.x) * -p.ty + (me.y - p.y) * p.tx, out = Math.abs(off) - HALF, edge = WALL - reach(me.spec, me.h - (run.slip || 0) - Math.atan2(p.ty, p.tx), Math.sign(off)); run.off = off;
    // Off the road the verge drags a fast car down to about 85 km/h. The wall is a hard edge, and what it costs is how hard the car goes in: the
    // speed it had toward the wall is what is lost. Side on it is a scrape and a shower of sparks; nose first it is a crash, which stops the car
    // short, throws it back off and swings its tail round. Then it scrapes along, slowing, until it is steered away.
    // Going in turns it: for half a second after a knock the nose is carried round along the wall, so one crash is one crash and not a string of them.
    if (run.glance > 0) { run.glance -= dt; let a = Math.atan2(p.ty, p.tx) - me.h; while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; if (a * run.glanced < 0) me.h += a * Math.min(1, dt * 6.5); }
    if (out > 0) { me.v -= Math.max(0, me.v - 24) * Math.min(1, dt * 1.3); if (out > edge - (run.wall ? 0.22 : 0)) { const sgn = Math.sign(off), pull = Math.max(0, out - edge); me.x -= -p.ty * pull * sgn; me.y -= p.tx * pull * sgn; const into = Math.max(0, me.v * (ch * -p.ty + sh * p.tx) * sgn), part = sgn > 0 ? 'left' : 'right'; if (!run.wall) { run.glance = 0.55; run.glanced = sgn; const dv = into, nose = into > me.v * 0.5, on = nose ? 'front' : part, by = dv > 0.8 ? knock(run, on, dv) + (nose ? 0 : knock(run, 'front', dv * 0.6)) : 0; me.v *= 1 - clamp(0.06 + dv / 26, 0.06, 0.72); run.shove = -sgn * Math.min(6, dv * 0.32); run.slipV = (run.slipV || 0) + sgn * Math.min(2.6, dv * 0.16); bump({ kind: 'wall', dv, by, part: on, at: nose ? [2.1, sgn * 0.45] : [1.55, sgn * 0.95] }); } else { run.rub = (run.rub || 0) + dt; if (run.rub > 0.12 && me.v > 6) { run.rub = 0; if (run.dmg && (run.aid || {}).damage !== 'off') run.dmg[part] = Math.min(1, run.dmg[part] + 0.0016 * me.v / 20); bump({ kind: 'scrape', dv: me.v / 14, by: 0, part, at: [Math.random() * 3 - 1.4, sgn * 0.97] }); } } me.v -= Math.max(0, me.v - 12) * Math.min(1, dt * 2); run.wall = true; let a = Math.atan2(p.ty, p.tx) - me.h; while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; me.h += a * Math.min(1, dt * 8); } else run.wall = false; } else run.wall = false;
    // The rival just ahead defends: while the player is closing from a way back it moves across to cover their line. Inside 8 m it has made
    // its move and holds, which is the player's chance: close up, then pull out. A player who never steers stays behind it.
    const front = cars.filter(k => !k.me && !k.done).map(k => [ahead(k), k]).filter(e => e[0] > 0).sort((x, y) => x[0] - y[0])[0];
    if (front && front[0] > 8 && front[0] < 30) front[1].lane = clamp(run.line, -5.2, 5.2);
    for (const k of cars) {
      if (k.me) continue;
      // a rival holds the line's speed for its pace, eases off when far ahead of the player and pushes when far behind
      const gap = (k.prog - me.prog) * 8, band = clamp(1 - gap / 1100, 0.93, 1.06), want = profile[k.idx] * k.pace * band;
      k.v += clamp(want - k.v, -30 * dt, run.rival.pull * (1 - (k.v / (run.rival.top * 1.03)) ** 2) * dt); k.s = (k.s ?? P[k.idx].s) + k.v * dt / clamp(1 - P[k.idx].ks * (k.off ?? k.lane), 0.5, 1.6); if (k.s >= track.len) k.s -= track.len; // the inside of a bend is the shorter way round, for a rival as for the player
      let i = k.idx, on = k.s - P[i].s; if (on < -track.len / 2) on += track.len; for (let g = 0; g < 40 && on >= P[i].d; g++) { on -= P[i].d; i = (i + 1) % track.n; k.prog++; } // how far it is past the point it was on, carried from point to point, so a slow frame that jumps several of them (or the line itself) loses nothing
      k.idx = i; const a = P[i], f = clamp((k.s - a.s) / a.d, 0, 1);
      k.at = lerp(k.at ?? k.lane, k.lane, Math.min(1, dt * 1.6)); const ln = k.at + Math.sin(run.clock / 2600 + k.pace * 40) * 0.5; k.off = ln;
      k.x = a.x + a.tx * a.d * f - a.ty * ln; k.y = a.y + a.ty * a.d * f + a.tx * ln; if (k.wob) { k.wobT = (k.wobT || 0) + dt; k.wob *= Math.exp(-1.9 * dt); if (Math.abs(k.wob) < 0.004) k.wob = k.wobT = 0; } k.h = Math.atan2(a.ty, a.tx) + (k.wob ? k.wob * Math.cos(k.wobT * 9) : 0); // knocked, it fishtails and gathers itself up
      if (!k.done && k.prog >= track.total) k.done = run.clock;
      // and a rival is held up by the player the same way: after a moment stuck behind, it moves over to the other side to get by
      const fwd = -ahead(k), lat = off - k.off;
      if (fwd > 3.1 && fwd < 4.7 && Math.abs(lat) < 2 && k.v > me.v + 3 && run.clock - (k.metAt ?? -1e9) > 600) { const dv = k.v - me.v; k.metAt = run.clock; const by = knock(run, 'rear', dv * 0.7); me.v += dv * 0.4; k.v -= dv * 0.6; run.slipV = (run.slipV || 0) + (Math.sign(lat) || 1) * Math.min(1, dv * 0.05); bump({ kind: 'car', dv: dv * 0.7, by, part: 'rear', at: [-2.1, clamp(-lat / 2, -0.7, 0.7)], k, kat: [2.1, clamp(lat / 2, -0.7, 0.7)] }); }
      if (fwd > 0 && fwd < 4.5 && Math.abs(lat) < 2.2) k.v = Math.min(k.v, Math.max(0, me.v - (4.5 - fwd) * 3));
      if (fwd > 0 && fwd < 6 && Math.abs(lat) < 2.2 && k.v > me.v) { k.v = Math.max(me.v * 0.99, k.v - 60 * dt); k.stuck = (k.stuck || 0) + dt; if (k.stuck > 0.7) { k.lane = (run.off > 0 ? -1 : 1) * 3.4; k.stuck = 0; } } else k.stuck = 0;
    }
  }
  const placeOf = (cars, who) => [...cars].sort((a, b) => (b.done ? 1e9 - b.done : b.prog) - (a.done ? 1e9 - a.done : a.prog)).indexOf(who) + 1;

  // ---------- signing in ----------
  // A win made while signed out is a receipt the hub signed, kept in this browser for this site. Signing in ends on the shop's page of the game, so
  // when the game is being played somewhere else (the hub's page) the receipts go along in the address the shop comes back to, and are read there.
  function signInLink(url, receipts, here) { if (!url) return '#'; let u; try { u = new URL(url, here); } catch { return url; } if (u.origin === here || !receipts || !receipts.length) return url;
    const key = u.searchParams.has('return_to') && !u.searchParams.has('return_url') ? 'return_to' : 'return_url', back = u.searchParams.get(key) || '/'; u.searchParams.set(key, back + (back.includes('?') ? '&' : '?') + 'win=' + receipts.slice(-8).map(r => r.receipt).join('~')); return u.href; }
  const carried = search => (new URLSearchParams(search || '').get('win') || '').split('~').filter(r => /^receipt\.[\w-]+\.[\w-]+$/.test(r)).slice(0, 8);

  // The page was closed under the player if the note of what they were playing is still there when it loads (see begun, below): where to open it, and
  // how much detail to ask for next time (was: what was asked for last time, null if nothing had gone wrong yet). A note over two hours old is let go.
  const reopen = (note, was, now = Date.now()) => (!note || !note.page || !note.kind || now - note.at > 72e5 ? null : { page: note.page, kind: note.kind, level: was == null || was > 2 ? 2 : 1 });

  // ---------- the game ----------
  function mount(root, opts = {}) {
    const api = (opts.api || '').replace(/\/$/, ''), assets = (opts.assets || '').replace(/\/$/, ''), shop = (opts.shopUrl || '').replace(/\/$/, '');
    let T = null, circuits = [], runs = [], prog = store.get('fbrace.progress', { wins: {}, rewards: [], receipts: [], car: 'formula' }), signedIn = Boolean(opts.customer), sound = store.get('fbrace.sound', true), race = null, raf = 0, audio = null;
    prog.wins ||= {}; prog.rewards ||= []; prog.receipts ||= [];
    // wins made on another site of ours before signing in (the hub's own page of the game) come along in the address: see signInLink
    { const got = carried(location.search); if (got.length) { for (const r of got) prog.receipts = [...prog.receipts.filter(x => x.receipt !== r), { city: 'carried-' + r.slice(-8), receipt: r }].slice(-12); store.set('fbrace.progress', prog); try { history.replaceState(null, '', location.pathname + location.hash); } catch { /* the address stays as it was */ } } }
    const signIn = () => signInLink(opts.signInUrl, prog.receipts, location.origin);
    const save = () => store.set('fbrace.progress', prog);
    // the crew: kept with the rest of the progress on this device. gearOn: what the player has put on, from what the crew gave them
    let tale0 = null; const story = () => (window.FBStory ? tale0 ||= window.FBStory.create(prog.story ||= {}, save) : null), gearOn = () => { const on = {}, t = story(); if (t) for (const k of ['cap', 'tee']) { const id = prog.gear && prog.gear[k], q = id && window.FBMissions && window.FBMissions.LIST.find(m => 'm:' + m.id === id && m.gear); if (q) { if (prog.missions && prog.missions[q.id]) on[k] = q.gear.color; } else if (id && t.person(id) && t.joined(id)) on[k] = t.person(id).gear.color; } return on; };
    const won = id => Boolean(prog.wins[id]), open = id => { const i = ORDER.indexOf(id); return i <= 0 || won(ORDER[i - 1]); }, owned = id => { const c = CARS[id]; return Boolean(c) && (id === 'formula' || id === 'kessel' || (c.first ? prog.wins[c.first]?.pos === 1 : won(id))); };
    const call = async (path, body) => { if (!api) return null; try { const r = await fetch(api + '/v1/public/race' + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...body, customer: opts.customer || undefined }) }); return r.ok ? await r.json() : { error: (await r.json().catch(() => ({}))).error || 'The reward service did not answer' }; } catch { return { error: 'offline' }; } };
    const takeProgress = p => { if (!p) return; for (const [id, w] of Object.entries(p.wins || {})) { const was = prog.wins[id]; prog.wins[id] = was ? { ...was, bestMs: Math.min(was.bestMs, w.bestMs), pos: Math.min(was.pos || 9, w.pos || 9) } : w; } if (p.rewards) prog.rewards = p.rewards; save(); };

    root.classList.add('fbr'); root.innerHTML = '';
    const ui = $(`<div class="fbr-ui"></div>`), stage = $(`<div class="fbr-stage" aria-hidden="true"><div class="fbr-map"></div><canvas class="fbr-gl"></canvas></div>`);
    root.append(stage, ui);
    const show = (el) => { ui.innerHTML = ''; ui.append(el); requestAnimationFrame(() => el.classList.add('in')); return el; };
    let feeling = null; const feel = () => feeling ||= window.FBFeel ? window.FBFeel.create({ on: () => store.get('fbrace.feel', true) !== false }) : { buzz() {}, hit() {}, rough() {}, tick() {}, still() {}, has: {} }, buzz = ms => feel().buzz(ms); // feel.js
    const calm = () => { try { return matchMedia('(prefers-reduced-motion:reduce)').matches; } catch { return false; } };

    // ----- screens -----
    // the home screen: a page per city over its own film (home.js); home(id) opens it at a city, home() at the next one to win
    let H = null; const home = (id, said) => { if (radio) radio.pause(); if (audio) audio.quiet(); return H.open(typeof id === 'string' ? id : undefined, said); };
    // the trees, walls and street objects are pictures that come over the network: the loading screen waits for them, but not for long
    const settled = scene => Promise.race([Promise.all(scene.userData.fbWait || []), new Promise(ok => setTimeout(ok, 5000))]).catch(() => {});
    const menu = () => window.FBHome.create({ $, root, ui, show, assets, shop, store, buzz, feel, ORDER, CARS, SKIES, fmt, shape, circuits: () => circuits, runs: () => runs, wins: () => prog.wins, won, open, signedIn: () => signedIn, get signInUrl() { return signIn(); }, google: Boolean(opts.mapsKey), stop: stopRace,
      reward: () => prog.rewards.find(r => r.percent === 20) || prog.rewards[0], openReward: () => reward(prog.rewards.find(r => r.percent === 20) || prog.rewards[0]), skateBest: id => prog.skate && prog.skate[id], get story() { return story(); }, missions: () => prog.missions || {}, gear: () => prog.gear || {}, setGear: (k, id) => { prog.gear = { ...prog.gear, [k]: id }; save(); }, sound: () => sound !== false, setSound: v => { sound = v; store.set('fbrace.sound', v); }, race: startRace, skate: startSkate, owned, car: () => owned(prog.car) ? prog.car : 'formula', setCar: id => { prog.car = id; save(); }, fleet: FLEET, parts, blip, paint: id => (prog.paint || {})[id], setPaint: (id, c) => { prog.paint = { ...prog.paint }; if (c == null) delete prog.paint[id]; else prog.paint[id] = c; save(); } });
    const shape = c => { const xs = c.points.map(p => p[1]), ys = c.points.map(p => p[0]), k = Math.cos(c.center[0] * Math.PI / 180), w = (Math.max(...xs) - Math.min(...xs)) * k, h = Math.max(...ys) - Math.min(...ys), s = 84 / Math.max(w, h); return c.points.filter((_, i) => i % 3 === 0).map(p => `${(50 + ((p[1] - (Math.max(...xs) + Math.min(...xs)) / 2) * k) * s).toFixed(1)},${(50 - (p[0] - (Math.max(...ys) + Math.min(...ys)) / 2) * s).toFixed(1)}`).join(' '); };
    function reward(r) {
      const url = `${shop}/discount/${encodeURIComponent(r.code)}?redirect=${encodeURIComponent('/collections/all')}`;
      const el = show($(`<section class="fbr-screen fbr-won"><p class="fbr-mono">Your reward</p><h2 class="fbr-big">${r.percent}% off</h2><p class="fbr-lede">One order, on your account. ${r.expires ? 'Good until ' + new Date(r.expires).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) + '.' : ''}</p>
        <button class="fbr-code" data-copy><b>${r.code}</b><span class="fbr-mono">Tap to copy</span></button>
        <div class="fbr-row"><a class="fbr-btn fbr-go" href="${url}">Shop with ${r.percent}% off</a><button class="fbr-btn fbr-ghost" data-back>Back</button></div>
        <p class="fbr-mono fbr-foot">${r.sent ? 'Also sent to ' + r.sent : 'It is saved to your account'}</p></section>`));
      el.querySelector('[data-copy]').onclick = async e => { try { await navigator.clipboard.writeText(r.code); e.currentTarget.querySelector('span').textContent = 'Copied'; } catch { /* shown on screen to type */ } };
      el.querySelector('[data-back]').onclick = home;
    }

    // ----- a race -----
    // three.js and the game's other files, fetched the first time a race or a skate run starts. The garage needs only the cars, and may have come first
    let whole = false; const got = new Map(), bring = list => Promise.all(list.map(f => { if (!got.has(f)) got.set(f, load(assets + f).catch(() => { got.delete(f); })); return got.get(f); })), engine = async () => (T ||= await import(assets + THREE_PATH));
    const parts = async () => { try { await engine(); await bring(['/wordmark.js', '/gear.js', '/crash.js', '/roadcars.js', '/stable.js', '/bikes.js', '/hands.js', '/cabin.js', '/cars.js', '/sound.js']); if (window.FBHands) window.FBHands.load(T, assets).catch(() => {}); return window.FBCars ? T : null; } catch { return null; } };
    // the engine of the car just chosen, blipped once
    const blip = shape => { if (sound === false) return; const a = makeAudio(shape); if (!a) return; audio = a; const t0 = performance.now(), tick = () => { const t = (performance.now() - t0) / 1000; if (audio !== a || t > 1.7) { if (audio === a) a.quiet(); return; } const k = t < 0.18 ? t / 0.18 : Math.exp(-(t - 0.18) * 2.6); a.engine({ rev: 0.14 + 0.72 * k, throttle: t < 0.22 ? 1 : 0, gr: 0, v: 0, run: t < 1.5 }); setTimeout(tick, 25); }; tick(); };
    async function ready(c, kind) {
      const L = H.loading(c, kind); wake(); if (!radio && window.FBRadio) radio = window.FBRadio.create({ assets, store, context: () => mixer, on: () => sound !== false, tell: radioSays }); if (radio) radio.play(); // the music starts with the tap, while the city is built
      await L.step(0.08); if (whole) return L;
      try { await engine(); await bring(['/gear.js', '/city.js', '/pictures.js', '/look.js', '/cars.js', '/park.js', '/skate.js', '/falls.js', '/roam.js', '/pads.js', '/chart.js', '/voice.js', '/crowd.js', '/green.js', '/soccer.js', '/hoops.js', '/player.js', '/pitch.js', '/court.js', '/bar.js', '/story.js', '/folk.js', '/storm.js', '/tv.js', '/fronts.js', '/hills.js', '/cable.js', '/parked.js', '/street.js', '/places.js', '/bits.js', '/europe.js', '/nights.js', '/wordmark.js', '/crash.js', '/roadcars.js', '/stable.js', '/bikes.js', '/hands.js', '/cabin.js', '/sound.js', '/drive.js', '/ride.js', '/missions.js', '/errand.js']); whole = true; return L; }
      catch { T = null; show($(`<section class="fbr-screen fbr-load"><p class="fbr-lede">The game could not load. Check your connection and try again.</p><button class="fbr-btn fbr-go" onclick="location.reload()">Try again</button></section>`)); return false; }
    }
    async function startRace(round) {
      begun(round.id, 'race'); const L = await ready(round, 'race'); if (!L) return begun(null); await L.step(0.3, 'Warming the tyres');
      // the weather: left to chance unless the player has set it, and never the same two races running (storm.js)
      const drawn = Boolean(window.FBStorm && window.FBLook && !(opts.mapsKey && opts.mapRace)), set = store.get('fbrace.sky', 'random'), sky = !drawn ? null : set !== 'random' && window.FBStorm.WEATHER[set] ? set : window.FBStorm.pick(store.get('fbrace.lastSky', null)); if (sky) store.set('fbrace.lastSky', sky);
      const p0 = round.points[0], p1 = round.points[Math.min(12, round.points.length - 1)], way = Math.atan2((p1[1] - p0[1]) * Math.cos(p0[0] * Math.PI / 180), p1[0] - p0[0]) * 180 / Math.PI;
      const c = sky ? { ...round, theme: window.FBStorm.dress(sky, round.theme || {}, way) } : round, wet = Boolean(sky && c.theme.wet);
      stopRace(); begun(round.id, 'race');
      const track = buildTrack(c), myId = owned(prog.car) ? prog.car : 'formula', mine = { ...CARS[myId], color: (prog.paint || {})[myId] ?? CARS[myId].color }, me = wet ? inRain(mine) : mine;
      let gmap = null; if (opts.mapsKey && opts.mapRace) gmap = await loadMap(track).catch(() => null); // a Maps key alone does not swap the built city for the map: that is asked for by name
      // the picture: on a Google map the road and cars are laid over it; otherwise look.js lights and draws a city of our own (city.js)
      const gl = stage.querySelector('.fbr-gl'), mapEl = stage.querySelector('.fbr-map'), pin = opts.quality ?? store.get('fbrace.quality', null);
      let look = null; if (!gmap && window.FBLook) look = await window.FBLook.create(T, { canvas: gl, assets, theme: c.theme, quality: pin == null ? null : Number(pin), most: easier('race'), pace: pulse() }).catch(() => null);
      // a city that has its real buildings (circuits.json says so) brings them now; without them the city is drawn from made-up blocks as before
      let real = null; if (look && c.real) { try { const got = await fetch(assets + '/real/' + c.id + '.json'); if (got.ok) real = await got.json(); } catch { real = null; } }
      await L.step(0.52, 'Laying the road'); const scene = look ? look.scene : buildScene(T, track, Boolean(gmap), c);
      const seen = new Set(scene.children); if (look) { window.FBLook.road(T, look, track, c, track.profile(CARS.formula), real); if (window.FBCabin) { scene.traverse(x => { if (x.isLight) x.layers.enable(window.FBCabin.LAYER); }); for (const x of scene.children) if (!seen.has(x) || (x.isMesh && x.renderOrder === -100)) x.traverse(y => y.layers.enable(window.FBCabin.LAYER)); } await L.step(0.7, 'Raising the buildings'); try { scene.userData.city = window.FBCity ? window.FBCity.build(T, scene, track, c, { stage: look, real, base: assets + '/real/' }) : null; } catch (e) { scene.userData.city = null; } await settled(scene); }
      await L.step(0.92, 'Rolling out the grid'); const sights = scene.userData.city; window.fbrScenery = sights ? sights.stats : null; // what the city put beside the road (for looking, and the tests)
      const camera = gmap ? new T.Camera() : new T.PerspectiveCamera(60, 1, 0.2, 9000); camera.up.set(0, 0, 1);
      // the grid: rivals ahead in pairs, the player at the back
      const level = ORDER.indexOf(c.id), { cars, rival } = makeGrid(track, me, level, myId);
      const dark = Boolean(look && c.theme && c.theme.night);
      // in the open-wheel car it is an open-wheel grid, each car in its own team's colours; in a city's car the rivals are the other cities' cars
      const teams = window.FBCars ? [{ ...window.FBCars.LIVERIES[0], ...(me.shape === 'formula' ? { base: me.color } : {}) }, ...window.FBCars.LIVERIES.slice(1)] : [], openGrid = me.shape === 'formula';
      audio = makeAudio(me.shape);
      cars.forEach((k, i) => { const open = openGrid || k.spec.shape === 'formula'; k.sounds = open ? 'formula' : k.spec.shape; k.model = window.FBCars ? window.FBCars.build(T, { ...k.spec, shape: open ? 'open' : k.spec.shape }, { night: dark, wet, lit: Boolean(sky), plain: !k.me, wreck: true, livery: k.me ? teams[0] : teams[1 + i % (teams.length - 1)] }) : carModel(T, k.spec); scene.add(k.model); });
      // the rain, and the light of the street on everything (the road and the pavements are made wet first, so they are not taken for dry ground)
      let storm = null; if (sky && look && (wet || dark)) { const lit = scene.userData.city || {}; storm = window.FBStorm.create(T, look, track, { day: !dark, dry: !wet, lamps: lit.lamps, heads: dark ? lit.heads : [], lit: c.theme.lit, neon: c.theme.neon, small: look.level < 2 }); if (wet) for (const [m, deep] of look.wetOnes || []) storm.wet(m, deep); storm.dress(scene); look.storm = storm; }
      const player = cars[RIVALS], profile = track.profile(rival); let cabin = null; if (look && window.FBCabin) { if (window.FBHands) { try { await Promise.race([window.FBHands.load(T, assets), new Promise(r => setTimeout(r, 4000))]); } catch { /* the plain hands do */ } } try { cabin = window.FBCabin.build(T, me, { model: player.model, night: dark, wet, livery: teams[0], level: look.level }); } catch (e) { cabin = null; } for (const k of cars) if (!k.me) k.model.traverse(x => x.layers.enable(window.FBCabin.LAYER)); } // the inside of the player's own car (cabin.js)
      if (look && look.steady) for (const k of cars) look.steady(k.model); if (cabin) { try { cabin.show(true); look.renderer.compile(scene, camera); } catch { /* it is made ready the first time it is seen */ } cabin.show(false); } // the cars travel with the camera, so the shutter leaves them sharp
      const tv = window.FBTV && look ? window.FBTV.director(track, (x, y, i) => overRoad(track, x, y, i, HALF + 1.5)) : null, film = tv ? window.FBTV.tape(cars) : null;
      const hud = show($(`<section class="fbr-hud"><div class="fbr-top"><div><span class="fbr-mono">Pos</span><b data-pos>P6</b><small>/6</small></div><div><span class="fbr-mono">Lap</span><b data-lap>1</b><small>/${track.laps}</small></div><div><span class="fbr-mono">Time</span><b data-time>0:00.00</b></div><button class="fbr-pause fbr-cam" data-cam aria-label="Change the camera view">Cam</button><button class="fbr-pause" data-quit aria-label="Leave the race">✕</button></div>
        <canvas class="fbr-mini" width="220" height="220"></canvas><div class="fbr-lights"><i></i><i></i><i></i><i></i><i></i></div><p class="fbr-tip"><span class="fbr-touch">The stick steers · hold Gas, slide down to ease off · Brake for corners</span><span class="fbr-keys">Arrows or WASD to drive · Space to brake</span><br>${sky ? `<b>${window.FBStorm.WEATHER[sky].name}${wet ? ' · less grip, brake early' : ''}</b>` : 'Close up, then pull out to pass'}</p><p class="fbr-flag" data-flag></p><i class="fbr-flash" data-flash aria-hidden="true"></i><svg class="fbr-hurt" data-hurt viewBox="0 0 40 64" role="img" aria-label="No damage"><path class="f" d="M9 17C9 7 13 3 20 3s11 4 11 14l-3 3H12z"/><path class="l" d="M8 21l4 2v20l-4 2z"/><path class="r" d="M32 21l-4 2v20l4 2z"/><path class="b" d="M9 49l3-3h16l3 3c0 9-3 12-11 12S9 58 9 49z"/></svg><p class="fbr-where"><b data-sight></b><span data-street></span>${RADIO}</p>
        <div class="fbr-speed"><u><s data-rev></s></u><i data-gear>N</i><b data-kmh>0</b><span class="fbr-mono">km/h</span></div><div class="fbr-stick" data-stick><i></i></div><div class="fbr-btns"><i class="fbr-brake" data-b>Brake</i><i class="fbr-gas" data-g>Gas</i></div></section>`));
      const q = s => hud.querySelector(s), mini = q('.fbr-mini').getContext('2d'), lights = [...hud.querySelectorAll('.fbr-lights i')];
      H.clear(); radioButton(); q('[data-quit]').onclick = () => home(c.id);
      // three views, as a racing game has: close behind the car (to begin with), further back and higher, and from the nose
      // (and from the driver's own seat: cabin.js)
      const VIEWS = ['chase', 'cockpit', 'far', 'hood'].filter(v => v !== 'cockpit' || cabin); let view = VIEWS.includes(store.get('fbrace.view', 'chase')) ? store.get('fbrace.view', 'chase') : 'chase';
      const nextView = () => { view = VIEWS[(VIEWS.indexOf(view) + 1) % VIEWS.length]; store.set('fbrace.view', view); }; q('[data-cam]').onclick = nextView;
      // The controls. Left thumb: a stick. It starts wherever the thumb lands on the left half of the screen, and how far it is pushed is how
      // fast the car moves across the road. Right thumb: Gas and Brake, and it can roll from one to the other without lifting.
      // A pedal is pressed all the way where the thumb lands; sliding the thumb down from there eases it off, for holding a corner on part gas.
      // On a keyboard: arrows or WASD, with space as a second brake. On a controller: the left stick and the two triggers.
      const held = { x: 0, g: 0, b: 0 }, stickEl = q('[data-stick]'), knob = stickEl.firstElementChild, btn = { g: q('[data-g]'), b: q('[data-b]') }, presses = new Map();
      const stick = { id: null, ox: 0, oy: 0 }, reach = () => Math.max(38, stickEl.offsetWidth * 0.38);
      const moveStick = e => { const R = reach(); let dx = e.clientX - stick.ox, dy = e.clientY - stick.oy; if (Math.abs(dx) > R) { stick.ox = e.clientX - Math.sign(dx) * R; dx = Math.sign(dx) * R; } // pushed past the edge, the stick comes with the thumb, so turning back answers at once
        const len = Math.hypot(dx, dy), k = len > R ? R / len : 1, x = dx / R; held.x = Math.abs(x) < 0.1 ? 0 : (x - Math.sign(x) * 0.1) / 0.9; knob.style.transform = `translate(${(dx * k).toFixed(1)}px,${(dy * k).toFixed(1)}px)`; };
      const overBtn = e => { let best = null, bd = Infinity; for (const k of ['g', 'b']) { const r = btn[k].getBoundingClientRect(), d = Math.hypot(e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2)); if (d < r.width * 0.72 && d < bd) { bd = d; best = k; } } return best; };
      const syncBtns = () => { let g = 0, b = 0; presses.forEach(t => { if (t.k === 'g') g = Math.max(g, t.p); else if (t.k === 'b') b = Math.max(b, t.p); }); if ((g && !held.g) || (b && !held.b)) buzz(8); held.g = g; held.b = b; btn.g.classList.toggle('on', !!(g || keys.g)); btn.b.classList.toggle('on', !!(b || keys.b)); };
      const down = e => { if (e.target.closest && e.target.closest('[data-quit],[data-cam],[data-radio]')) return; e.preventDefault(); hold(hud, e); const box = root.getBoundingClientRect(), k = overBtn(e);
        if (!k && stick.id == null && e.clientX < box.left + box.width / 2) { stick.id = e.pointerId; stick.ox = e.clientX; stick.oy = e.clientY; const sr = stickEl.getBoundingClientRect(), home = stickEl.classList.contains('on') ? null : sr; if (home) { stick.hx = sr.left + sr.width / 2; stick.hy = sr.top + sr.height / 2; } stickEl.style.transform = `translate(${(e.clientX - stick.hx).toFixed(1)}px,${(e.clientY - stick.hy).toFixed(1)}px)`; stickEl.classList.add('on'); moveStick(e); }
        else if (k || e.clientX >= box.left + box.width / 2) { presses.set(e.pointerId, { k, y: e.clientY, p: 1 }); syncBtns(); } };
      const move = e => { if (e.pointerId === stick.id) moveStick(e); else if (presses.has(e.pointerId)) { const k = overBtn(e), t = presses.get(e.pointerId); if (k && k !== t.k) { t.k = k; t.y = e.clientY; } t.y = Math.min(t.y, e.clientY + 8); t.p = clamp(1 - (e.clientY - t.y - 14) / 44, 0.25, 1); syncBtns(); } };
      const up = e => { if (e.pointerId === stick.id) { stick.id = null; held.x = 0; knob.style.transform = ''; stickEl.style.transform = ''; stickEl.classList.remove('on'); } if (presses.delete(e.pointerId)) syncBtns(); };
      hud.addEventListener('pointerdown', down); hud.addEventListener('pointermove', move); hud.addEventListener('pointerup', up); hud.addEventListener('pointercancel', up); hud.addEventListener('pointerleave', up);
      const letGo = () => { stick.id = null; held.x = 0; knob.style.transform = ''; stickEl.style.transform = ''; stickEl.classList.remove('on'); presses.clear(); syncBtns(); }, off = hands(hud, up, letGo, () => [...presses.keys(), ...(stick.id != null ? [stick.id] : [])]);
      const keys = {}, key = e => { if ((e.key === 'c' || e.key === 'C') && e.type === 'keydown' && !e.repeat) return nextView(); if ((e.key === 'r' || e.key === 'R') && e.type === 'keydown' && !e.repeat && radio) return radio.tune(); const k = { ArrowLeft: 'l', a: 'l', A: 'l', ArrowRight: 'r', d: 'r', D: 'r', ArrowUp: 'g', w: 'g', W: 'g', ArrowDown: 'b', s: 'b', S: 'b', ' ': 'b' }[e.key]; if (!k) return; keys[k] = e.type === 'keydown'; e.preventDefault(); hud.classList.add('keys'); syncBtns(); if (stick.id == null) knob.style.transform = keys.l === keys.r ? '' : `translate(${keys.l ? -reach() : reach()}px,0)`; };
      let padCam = false; const pad = () => { let g = null; for (const p of navigator.getGamepads ? navigator.getGamepads() : []) if (p && p.connected && p.buttons.length >= 8) { g = p; break; } if (!g) return null; const v = i => (g.buttons[i] ? g.buttons[i].value : 0), x = g.axes[0] || 0, c = v(3) > 0.5; if (c && !padCam) nextView(); padCam = c; return { x: Math.abs(x) < 0.12 ? v(15) - v(14) : (x - Math.sign(x) * 0.12) / 0.88, g: v(7) > 0.04 ? v(7) : v(0), b: v(6) > 0.04 ? v(6) : v(2) }; };
      const input = () => { const p = pad(); return { x: stick.id != null ? held.x : (keys.r ? 1 : 0) - (keys.l ? 1 : 0) || (p ? p.x : 0), g: Math.max(held.g, keys.g ? 1 : 0, p ? p.g : 0), b: Math.max(held.b, keys.b ? 1 : 0, p ? p.b : 0) }; };
      window.addEventListener('keydown', key); window.addEventListener('keyup', key);

      gl.style.display = gmap ? 'none' : 'block'; mapEl.style.display = gmap ? 'block' : 'none';
      let renderer = null; if (!gmap && !look) renderer = new T.WebGLRenderer({ canvas: gl, antialias: true, powerPreference: 'high-performance' });
      const size = () => { if (!renderer && !look) return; const w = root.clientWidth, h = root.clientHeight; if (look) look.resize(w, h); else { renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2)); renderer.setSize(w, h, false); } camera.aspect = w / h; camera.updateProjectionMatrix(); };
      size(); window.addEventListener('resize', size);
      if (gmap) gmap.attach(scene, camera, T);

      const run = { c: round, track, cars, clock: 0, go: false, over: false, steer: 0, cam: player.h, token: null, level, rival, mine: track.profile(me), t0: performance.now(), aid: { steer: store.get('fbrace.steer', 'manual') === 'assist', brake: store.get('fbrace.brake', true) !== false, damage: store.get('fbrace.damage', 'full') } };
      const bits = look && window.FBCrash ? window.FBCrash.debris(T, scene) : null, gentle = calm(), hurtEl = q('[data-hurt]'), flashEl = q('[data-flash]');
      // the course and the cars on it, for a screen in a dashboard
      const chart = (g, x, y, w, h, col) => { const P = track.P, B = track.box; if (!B) return; const s = Math.min(w, h) / 220, X = p => x + w / 2 + (p.x - B.cx) * B.s * s, Y = p => y + h / 2 - (p.y - B.cy) * B.s * s; g.lineJoin = 'round'; g.lineWidth = 7 * s + 2; g.strokeStyle = 'rgba(255,255,255,.85)'; g.beginPath(); for (let i = 0; i <= track.n; i += 3) { const p = P[i % track.n]; g[i ? 'lineTo' : 'moveTo'](X(p), Y(p)); } g.closePath(); g.stroke(); for (const k of cars) { g.fillStyle = k.me ? '#ff3b30' : col; g.beginPath(); g.arc(X(k), Y(k), (k.me ? 9 : 6) * s + 1, 0, 6.3); g.fill(); } };
      // A knock, as it is seen, heard and felt: bodywork bends where it was hit (on both cars), pieces fly, the camera is thrown, and a hard one is
      // shown for a moment in slow motion (the race's clock slows with it, so it costs nothing)
      const PUSH = { front: [-1, 0, 0], rear: [1, 0, 0], left: [0, -1, 0], right: [0, 1, 0] };
      const struck = e => { const c = Math.cos(player.yaw ?? player.h), sn = Math.sin(player.yaw ?? player.h), side = -Math.sign(e.at[1] || 0) * (e.part === 'front' || e.part === 'rear' ? 0.3 : 1), x = player.x + c * e.at[0] - sn * e.at[1], y = player.y + sn * e.at[0] + c * e.at[1], vx = Math.cos(player.h) * player.v, vy = Math.sin(player.h) * player.v;
        if (e.kind === 'scrape') { run.rough = Math.max(run.rough || 0, 0.75); if (audio) audio.rub(e.dv / 5, side); if (look) look.fx.sparks(x, y, -c, -sn, 4); return; }
        const hard = clamp(e.dv / 26, 0, 1); feel().hit(hard); if (audio) audio.crash(hard, side); if (look && e.dv > 1.5) look.fx.sparks(x, y, -c, -sn, Math.round(4 + hard * 14)); run.jolt = Math.max(run.jolt || 0, hard); run.joltTo = -Math.sign(e.at[1] || 1);
        if (!gentle && e.dv > 4) { flashEl.style.setProperty('--x', `${50 + side * 50}%`); flashEl.style.setProperty('--y', e.part === 'rear' ? '100%' : e.part === 'front' ? '0%' : '55%'); flashEl.style.transition = 'none'; flashEl.style.opacity = clamp(0.2 + hard, 0, 0.9); void flashEl.offsetWidth; flashEl.style.transition = ''; flashEl.style.opacity = 0; }
        if (run.aid.damage !== 'off' && e.dv > 3) { const f = clamp(0.05 + (e.dv - 3) / 40, 0, 0.8), hitOn = (k, at, part, share, colour) => { const m = k.model.userData; if (!m.hit) return; const way = [...PUSH[part]]; if (part === 'front' || part === 'rear') way[1] = -at[1] * 0.35; else way[0] = -0.25; const got = m.hit([at[0], at[1], k.high || 0.55], way, f * share); if (bits) for (const p of got.fell) bits.toss(p, Math.cos(k.h) * k.v, Math.sin(k.h) * k.v); };
          hitOn(player, e.at, e.part, 1); if (e.k) hitOn(e.k, e.kat, { front: 'rear', rear: 'front', left: 'right', right: 'left' }[e.part], 0.8);
          if (bits && e.dv > 5) bits.burst(x, y, 0.55, vx, vy, Math.round(3 + hard * 24), player.spec.shape === 'formula' ? 0xc1121f : player.spec.color); }
        if (cabin && run.aid.damage !== 'off' && e.part === 'front' && e.dv > 11) cabin.shatter(hard, side); // the windscreen
        if (!gentle && e.dv > 15 && now0() - (run.slowAt || -1e9) > 5000) { run.slow = 0.62; run.slowAt = now0(); } }, now0 = () => performance.now();
      race = { run, look, stop() { cancelAnimationFrame(raf); window.removeEventListener('resize', size); window.removeEventListener('keydown', key); window.removeEventListener('keyup', key); off(); if (cabin) cabin.dispose(); if (renderer) renderer.dispose(); if (look) look.dispose(); if (gmap) gmap.detach(); if (audio) audio.quiet(); feel().still(); } };
      call('/start', { city: c.id, car: prog.car }).then(r => { if (r && r.run) run.token = r.run; });

      // the lights: five on, one a second, then all out
      let lit = 0; const tick = setInterval(() => { if (race?.run !== run) return clearInterval(tick); if (lit < 5) { lights[lit++].classList.add('on'); if (audio) audio.beep(440, 0.12); buzz(20); } else { clearInterval(tick); lights.forEach(l => l.classList.remove('on')); hud.classList.add('go'); run.go = true; run.gear = null; if (audio) audio.beep(880, 0.4); buzz(60); } }, 800);

      let last = performance.now();
      const frame = now => {
        if (race?.run !== run) return; raf = requestAnimationFrame(frame); if (noPicture(look, () => startRace(c))) { last = now; return; }
        let dt = Math.min(0.05, (now - last) / 1000); last = now; if (run.slow > 0) { run.slow -= dt; dt *= 0.26 + 0.74 * clamp(1 - run.slow / 0.2, 0, 1); } // in the thick of a crash
        if (run.go && !run.over) { run.clock += dt * 1000; step(run, dt, input(), profile, struck);
          // what comes up through the seat: dust and kerbs, tyres sliding, a scrape along a wall, and a tick at each change of gear
          run.rough = Math.max((run.rough || 0) - dt * 5, run.dusty && player.v > 8 ? 0.18 + player.v / 260 : 0, Math.abs(run.slip || 0) > 0.12 ? Math.abs(run.slip) * 1.6 : 0); feel().rough(dt, run.rough); if (run.gr !== run.felt) { if (run.felt) feel().tick(); run.felt = run.gr; }
          const d = run.dmg; if (d && look && run.aid.damage !== 'off' && d.front > 0.35 && Math.random() < dt * (6 + d.front * 26)) { const c = Math.cos(player.h), sn = Math.sin(player.h); look.fx.steam(player.x + c * 1.6, player.y + sn * 1.6, 0.8, d.front); }
          if (d) { const key = ['front', 'rear', 'left', 'right'].map(k => Math.round(d[k] * 20)).join(); if (key !== run.dmgKey) { run.dmgKey = key; const most = Math.max(d.front, d.rear, d.left, d.right); if (most > 0.04) hurtEl.classList.add('on'); hurtEl.setAttribute('aria-label', `Damage ${Math.round(most * 100)}%`); for (const k of ['front', 'rear', 'left', 'right']) hurtEl.style.setProperty('--' + k, d[k] < 0.04 ? 'rgba(255,255,255,.5)' : `hsl(${Math.round(46 - 46 * Math.min(1, d[k] * 1.5))} 95% ${Math.round(58 - d[k] * 8)}%)`); } } }
        if (bits) bits.update(dt); run.jolt = (run.jolt || 0) * Math.exp(-5.5 * dt);
        // smoke off the rear tyres under hard braking, dust off the kerb's edge
        if (look) { const hard = run.go && !run.over && ((player.v > 22 && run.brk > 0.6) || Math.abs(run.slip || 0) > 0.13 || (run.thr > 0.6 && player.v > 1 && player.v < 13)); if ((hard || (run.dusty && player.v > 20)) && Math.random() < 0.5) { const c = Math.cos(player.h), sn = Math.sin(player.h), sd = Math.random() < 0.5 ? 0.8 : -0.8; look.fx.smoke(player.x - c * 1.6 - sn * sd, player.y - sn * 1.6 + c * sd, run.dusty && !hard); } look.fx.update(dt); }
        // after the flag the race is shown again from the cameras round the course, from the tape
        if (film && run.go && !run.over) film.add(run.clock);
        let reel = null; if (film && run.over && !gmap) { run.after = (run.after || 0) + dt; if (run.after > 1.6 && film.end - film.start > 4000) { const long = (film.end - film.start) / 1000; run.play = (run.play ?? Math.max(0, long - 45)) + dt; if (run.play > long) { run.play = 0; tv.reset(); } reel = film.at(film.start + run.play * 1000); } }
        if (reel) reel.forEach((q, i) => { const k = cars[i]; k.model.position.set(q.x, q.y, 0); k.model.rotation.z = q.h; k.model.visible = true; k.at2 = q; if (k.model.userData.update) k.model.userData.update(dt, q); });
        // the cars on the road
        for (const k of cars) { const yaw = k.yaw = k.me ? k.h - (run.slip || 0) : k.h; if (reel) continue; k.model.position.set(k.x, k.y, 0); k.model.rotation.z = yaw;
          // what the model shows of the driving: wheels turning and steering, the body leaning, the brake lights
          if (k.model.userData.update) { let turn = k.h - (k.ph ?? k.h); while (turn > Math.PI) turn -= 2 * Math.PI; while (turn < -Math.PI) turn += 2 * Math.PI; const braking = k.me ? run.brk > 0.08 : k.v < (k.pv ?? k.v) - 0.03; k.show = { v: k.v, steer: k.me && run.wheel !== undefined ? clamp(-run.wheel - (run.slip || 0) * 2.6, -1, 1) : clamp(turn / Math.max(dt, 1e-3) * 1.6 - (k.me ? (run.slip || 0) * 2.2 : 0), -1, 1), braking: braking && run.go, ...(k.me && run.go ? { load: run.load, lat: clamp((run.lat || 0) / k.spec.grip, -1.1, 1.1) } : {}) }; k.model.userData.update(dt, k.show); k.ph = k.h; k.pv = k.v; } }
        // the camera, behind and above, swinging round a little later than the car does
        let d = player.h - run.cam; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; run.cam += d * Math.min(1, dt * 5);
        // the driver's head feels the car: thrown back on the gas, forward on the brake, and leant by the corner, a moment after the car itself
        { const k = Math.min(1, dt * 5), on = run.go && !run.over; run.gx = lerp(run.gx || 0, on ? run.load || 0 : 0, k); run.gy = lerp(run.gy || 0, on ? clamp((run.lat || 0) / player.spec.grip, -1, 1) : 0, k); }
        const fx = Math.cos(run.cam), fy = Math.sin(run.cam);
        if (gmap) gmap.follow(track.toLatLng(player.x + fx * 14, player.y + fy * 14), 90 - run.cam * 180 / Math.PI, player.v);
        else { // on a tall screen the view is opened up and lifted, so the skyline and what stands beside the road are in the picture
          const tall = camera.aspect < 1, sp = player.v, V = view === 'far' ? { back: (tall ? 10.5 : 9) + sp * 0.05, high: (tall ? 5.3 : 4.1) + sp * 0.012, ahead: tall ? 18 : 10, lookZ: tall ? 2.4 : 0.2, fov: (tall ? 80 : 60) + sp * 0.16 }
            : view === 'cockpit' && cabin ? { back: 0, high: 1.2, ahead: 12, lookZ: 1, fov: (tall ? cabin.view.tall : cabin.view.fov) + sp * 0.05 }
            : view === 'hood' ? { back: -0.7, high: 1.02, ahead: 40, lookZ: 0.7, fov: (tall ? 84 : 66) + sp * 0.1 }
            : { back: (tall ? 7.6 : 6.6) + sp * 0.028, high: (tall ? 3.1 : 2.4) + sp * 0.005, ahead: tall ? 5 : 6, lookZ: tall ? 0 : 0.2, fov: (tall ? 74 : 58) + sp * 0.14 }, back = V.back + (view === 'chase' || view === 'far' ? run.gx * (run.gx > 0 ? 1.1 : 0.8) : 0), high = V.high, ahead = V.ahead;
          if (player.model.visible !== (view !== 'hood')) player.model.visible = view !== 'hood'; if (view === 'hood') run.cam = player.h; if (view === 'cockpit') run.cam = player.yaw ?? player.h; /* bolted to the car */
          // before the lights go out the camera comes down from above and in front of the car, round to its place behind it
          run.intro = (run.intro || 0) + dt; const e = run.t0 < 0 || run.go ? 1 : clamp(run.intro / 3.8, 0, 1), ease = 1 - Math.pow(1 - e, 3), swing = (1 - ease) * 2.6, dist = lerp(30, back, ease), ox = Math.cos(run.cam + Math.PI + swing), oy = Math.sin(run.cam + Math.PI + swing);
          // a little shake at speed and on the dusty edge
          const shake = run.go && !run.over ? (clamp((player.v - 55) / 40, 0, 1) * 0.035 + (run.dusty ? 0.05 : 0) + run.jolt * (gentle ? 0.12 : 0.55)) : 0, jx = (Math.random() - 0.5) * shake, jz = (Math.random() - 0.5) * shake;
          // before the lights: two shots along the grid, then the driver's own camera (tv.js)
          const shot = run.tvwant && tv ? { ...tv.kinds[run.tvwant].at(player, run.tvU ?? 0.5, run.tvM ||= tv.kinds[run.tvwant].set(player, 1), 1), tv: true } /* one shot held, for a picture */ : reel ? tv.replay(run.play, reel[cars.length - 1], openGrid) : tv && !run.go && !run.eye ? tv.grid(e / 0.82, player) : null; if (shot && shot.cut) look.cut(); if (run.shot && !shot) { look.cut(); run.t0 = -1e9; } run.shot = shot; if (Boolean(shot) !== run.onAir) { run.onAir = Boolean(shot); hud.classList.toggle('tv', run.onAir); }
          const eye = overRoad(track, player.x + ox * dist + jx, player.y + oy * dist, player.idx); /* at a corner the camera would swing out past the kerb and into the building on it */ camera.position.set(eye.x, eye.y, lerp(16, high, ease) + jz); camera.lookAt(player.x + fx * ahead * ease, player.y + fy * ahead * ease, lerp(0.8, V.lookZ, ease)); camera.fov = V.fov + run.gx * 2.2; camera.rotateZ((gentle ? 0 : run.jolt * (run.joltTo || 0) * 0.07) - run.gy * (view === 'cockpit' || view === 'hood' ? 0.03 : 0.022)); run.scene = scene; run.setView ||= v => { view = v; }; run.tape = film; /* for looking at what is drawn (the pictures and the speed checks use it) */ if (run.eye) { camera.position.set(run.eye[0], run.eye[1], run.eye[2]); camera.lookAt(run.eye[3], run.eye[4], run.eye[5]); camera.fov = run.eye[6] || 50; } /* run.eye: look from anywhere (the pictures of landmarks use it) */ if (shot) { camera.position.set(shot.x, shot.y, shot.z); camera.lookAt(shot.to[0], shot.to[1], shot.to[2]); camera.fov = shot.fov * (tall ? 1.35 : 1); player.model.visible = true; } if (run.view !== view) { run.view = view; look && look.cut && look.cut(); }
          const inside = Boolean(cabin && view === 'cockpit' && !shot && !run.eye); if (cabin) { if (inside !== cabin.on) { cabin.show(inside); hud.classList.toggle('inside', inside); camera.near = inside ? cabin.view.near : 0.2; look.cut(); }
            if (inside) { // the driver's eyes: where their head is, thrown about by the car, looking a little into the corner
              const b = player.model.userData.body.rotation, yaw = player.yaw ?? player.h, c = Math.cos(yaw), sn = Math.sin(yaw), e = cabin.eyeAt(), to = yaw + run.gy * -0.05, dn = cabin.view.down + (tall ? cabin.view.low : 0), fore = -run.gx * 0.022, left = run.gy * 0.018;
              camera.position.set(e.x + c * fore - sn * left + jx * 0.25, e.y + sn * fore + c * left, e.z + jz * 0.25); camera.lookAt(camera.position.x + Math.cos(to) * 10, camera.position.y + Math.sin(to) * 10, camera.position.z - 10 * dn); camera.rotateX(-b.y * 0.6); camera.rotateZ(-b.x * (cabin.view.lean ?? 0.7) + (gentle ? 0 : run.jolt * (run.joltTo || 0) * 0.05));
              const ahead = cars.filter(k => !k.me && k.prog > player.prog).sort((x, y) => x.prog - y.prog)[0], d = run.dmg || (run.noDmg ||= { front: 0, rear: 0, left: 0, right: 0 });
              cabin.update(dt, { v: player.v * 3.6, rev: run.go ? run.revs ?? 0.3 : run.idle ?? 0.14, gear: run.go ? String(run.gr || 1) : 'N', time: run.clock, pos: placeOf(cars, player), lap: Math.min(track.laps, Math.floor(Math.max(0, player.prog) / track.n) + 1), laps: track.laps, wheel: run.go ? clamp(run.wheel !== undefined ? run.wheel + (run.slip || 0) * 1.2 : -(run.steer || 0) * 0.5, -1, 1) : 0, thr: run.thr || 0, brk: run.brk || 0, hot: clamp(0.25 + d.front * 0.7, 0, 1), used: clamp(player.prog / track.total, 0, 1), slide: clamp(Math.abs(run.slip || 0) * 4, 0, 1), lean: b.x, dmg: d, gap: ahead && run.go ? (ahead.prog - player.prog) * 8 / Math.max(player.v, 8) : null, tow: run.tow, dirty: run.held, wet, flag: run.wrong, street: run.street, map: chart });
              cabin.mirror(look.renderer, scene); } }
          camera.updateProjectionMatrix(); const star = reel ? reel[cars.length - 1] : player; if (storm) storm.update(dt, reel ? cars.map((k, i) => Object.assign(k.ghost ||= { me: k.me, model: k.model }, reel[i])) : cars.map(k => Object.assign(k.ghost ||= { me: k.me, model: k.model }, { x: k.x, y: k.y, h: k.yaw ?? k.h, v: k.v })), camera, now / 1000, { x: star.x, y: star.y, h: star.yaw ?? star.h });
          if (look) { look.follow(star.x, star.y); look.render(camera, { dt, speed: shot ? 0 : clamp((player.v - 28) / 62, 0, 1), drops: wet && !shot && (view === 'cockpit' || view === 'hood') ? 0.9 : 0, focus: shot ? shot.focus : 0, lens: shot ? shot.lens * 0.02 : 0 }); } else renderer.render(scene, camera); }
        // the dials
        const pos = placeOf(cars, player);
        q('[data-pos]').textContent = 'P' + pos; q('[data-lap]').textContent = Math.min(track.laps, Math.floor(Math.max(0, player.prog) / track.n) + 1); q('[data-kmh]').textContent = Math.round(player.v * 3.6);
        if (run.go && !run.over) q('[data-time]').textContent = fmt(run.clock);
        const flag = run.go && !run.over ? (run.wrong ? 'Wrong way' : run.held ? 'Blocked · pull out' : run.tow ? 'Slipstream' : run.dusty ? 'Dusty edge' : '') : ''; if (flag !== run.flag) { run.flag = flag; const el = q('[data-flag]'); el.textContent = flag; el.className = 'fbr-flag' + (flag ? ' on' : '') + (run.held || run.wrong ? ' warn' : ''); }
        // seven gears: the rev bar and the engine's note climb through each one and drop at the change
        { const gr = run.gr || 1, rev = run.revs = lerp(run.revs ?? 0.3, clamp(0.3 + 0.7 * (run.rev || 0), 0, 1), Math.min(1, dt * 22));
          // on the grid the gas revs the engine in neutral
          const gas = input().g > 0.1; for (const [k, v] of [['g', run.thr || 0], ['b', run.brk || 0]]) if (Math.abs(v - (btn[k].at ?? -1)) > 0.02 || (v === 0 && btn[k].at)) { btn[k].at = v; btn[k].style.setProperty('--p', v.toFixed(2)); } run.idle = lerp(run.idle ?? 0.14, gas ? 0.86 + Math.random() * 0.1 : 0.14, Math.min(1, dt * (gas ? 7 : 4))); const shown = run.go ? rev : run.idle;
          if (gr !== run.gear) { run.gear = gr; q('[data-gear]').textContent = run.go ? gr : 'N'; } q('[data-rev]').style.transform = `scaleX(${shown.toFixed(3)})`; q('[data-rev]').classList.toggle('hot', shown > 0.9);
          if (audio) audio.weather(wet && !run.over ? 1 : 0, run.go && !run.over ? player.v / 80 : 0, run.go && !run.over ? Math.max(0, Math.abs(run.slip || 0) - 0.07) * 6 : 0);
          if (audio) { audio.engine({ rev: run.go ? rev : run.idle, throttle: run.go ? run.thr || 0 : gas ? 1 : 0, gr: run.go ? gr : 0, v: run.go ? player.v : 0, run: !run.over });
            // the rival nearest the player, heard on its own side, rising as it closes and falling as it goes
            let by = null, far = 70; if (run.go && !run.over) for (const k of cars) if (!k.me) { const d = Math.hypot(k.x - player.x, k.y - player.y); if (d < far) { far = d; by = k; } }
            if (by) { const c = Math.cos(player.h), sn = Math.sin(player.h), across = (by.x - player.x) * sn - (by.y - player.y) * c, was = by.heard && now - by.heardAt < 200 ? by.heard : far, tf = clamp(by.v / by.spec.top, 0, 1), tg = Math.min(7, 1 + Math.floor(Math.pow(tf, 0.9) * 7)), lo = Math.pow((tg - 1) / 7, 1 / 0.9), hi = Math.pow(tg / 7, 1 / 0.9); by.closing = lerp(by.closing || 0, clamp((was - far) / Math.max(dt, 0.004), -90, 90), 0.2); by.heard = far; by.heardAt = now; audio.rival({ kind: by.sounds, far, side: clamp(across / Math.max(far, 2.5), -1, 1), closing: by.closing, rev: clamp(0.3 + 0.7 * (tf - lo) / (hi - lo), 0, 1) }); } else audio.rival(null); } }
        // where the car is: the street, and the landmark it is passing
        if (sights) sights.tick(now / 1000, player.x, player.y);
        const street = track.street(player.idx); if (street !== run.street) { run.street = street; q('[data-street]').textContent = street; }
        let sight = ''; if (sights) { let best = Infinity; for (const m of sights.marks) { if (!m.call) continue; const dd = Math.hypot(m.x - player.x, m.y - player.y), rank = dd / m.call + (m.minor ? 1 : 0); if (dd < m.call && rank < best) { best = rank; sight = m.name; } } } // a landmark of the city's comes before a building that is only named
        if (sight !== run.sight) { run.sight = sight; const el = q('[data-sight]'); if (sight) el.textContent = sight; el.parentNode.classList.toggle('sight', Boolean(sight)); }
        drawMini(mini, track, cars, sights ? sights.marks : null);
        if (!run.over && player.prog >= track.total) { run.over = true; run.film = film && film.end - film.start > 4000; finish(run, pos, run.clock); }
      };
      raf = requestAnimationFrame(frame);
    }
    // ----- the skate run: the same city on a board, for points (the rules and the skater are src/race/skate.js) -----
    async function startSkate(c, o = {}) {
      const page = c.city ? 'skate-' + c.city : 'skate'; begun(page, 'skate'); const L = await ready(c, 'skate'); if (!L) return begun(null); await L.step(0.3, 'Checking the trucks');
      const S = window.FBSkate, M = window.FBRoam, fail = () => { begun(null); show($(`<section class="fbr-screen fbr-load"><p class="fbr-lede">The skate run could not load. Check your connection and try again.</p><button class="fbr-btn fbr-go" data-home>Home</button></section>`)).querySelector('[data-home]').onclick = () => home(page); };
      if (!S || !M || !window.FBPads || !window.FBLook || !c.skate) return fail();
      stopRace(); begun(page, 'skate'); audio = makeAudio('');
      const figure = S.model ? S.model(assets) : null; // the real skater's model starts coming down while the street is built
      // a street on a hill brings the real height of its ground (hills.js); if it does not come there is no run, as the street is nothing without it
      const place = c.city || c.id, track = buildTrack(c); let ground = null; // place: the city a win here is kept under
      if (c.hill) { try { const got = await fetch(assets + '/real/' + c.id + '-hill.json'); if (got.ok && window.FBHills) ground = window.FBHills.make(T, await got.json()); } catch { ground = null; } if (!ground) return fail(); }
      const course = S.plan(track, c.skate, 7, ground && ground.at), gl = stage.querySelector('.fbr-gl'), pin = opts.quality ?? store.get('fbrace.quality', null);
      const fly = opts.mapsKey && !ground && !flown[c.id] && !(c.theme && c.theme.night) ? flyOver(c, track, course) : null; // the real city from the air, put up while the street is built
      if (fly) H.clear(); if (fly) show($(`<section class="fbr-flyover"><p class="fbr-mono">${c.name}</p><h2>${c.skate.name ? 'Skate ' + c.skate.name : 'Skate run'}</h2><button class="fbr-btn" data-skip>Skip</button></section>`));
      // A skate run is skated in the golden hour: a low sun behind and to one side of the way she is going (so the fronts she passes are lit and
      // the shadows run long down the street), under a clear evening sky, with the whole picture a little warmer and deeper.
      const mid = track.P[Math.round((c.skate.from + c.skate.to) / 2) % track.n], way = Math.atan2(mid.tx, mid.ty) * 180 / Math.PI, dark = Boolean(c.theme && c.theme.night);
      const theme = dark ? c.theme : { ...c.theme, photoSky: 'gold', sun: [(way + (c.skate.sun ? c.skate.sun[0] : 125) + 360) % 360, c.skate.sun ? c.skate.sun[1] : 21], sunColor: 0xffd9ad, sunPower: c.skate.sun ? 2.55 : 3.1, fill: 1.5, exposure: c.skate.sun ? 0.86 : 0.95, bloom: c.skate.sun ? 0.15 : 0.28, reflect: 1.05, grade: { sat: 1.12, contrast: 1.04, tint: 0xfff4e4, vignette: 0.4 } }, city = { ...c, theme };
      const look = await window.FBLook.create(T, { canvas: gl, assets, theme, crowded: true, quality: pin == null ? null : Number(pin), most: easier('skate'), pace: pulse() }).catch(() => null); if (!look) return fail();
      let real = null; if (c.real) { try { const got = await fetch(assets + '/real/' + c.id + '.json'); if (got.ok) real = await got.json(); } catch { real = null; } }
      await L.step(0.52, 'Laying the street'); const KINDS = { soccer: window.FBPitch, hoops: window.FBCourt, bar: window.FBBar, talk: window.FBFolk }, cast = story() ? story().of(place) : [], folk = window.FBFolk ? cast.filter(p => !p.game).map(p => ({ kind: 'talk', at: p.at, side: p.side, off: p.off || 9.9, person: p })) : [], spots = (window.FBPitch && window.FBPlayer ? [...c.skate.spots || [], ...folk] : []).filter(d => KINDS[d.kind] && (!KINDS[d.kind].needs || window[KINDS[d.kind].needs])).map(d => ({ def: d, person: d.person || cast.find(p => p.game === d.kind) || null, kind: KINDS[d.kind], at: window.FBPitch.place(course, S.at, d, ground && ground.at, KINDS[d.kind].size), done: false })); // where she can hop off and play
      const stairs = course.steps.map(f => { const p = S.at(course, f.at), x = p.x - p.ty * f.off, y = p.y + p.tx * f.off, L = (f.deck || 8) / 2 + 9, w = (f.w || 6) / 2 + 2.2; return (a, b) => { const dx = a - x, dy = b - y; return Math.abs(dx * p.tx + dy * p.ty) < L && Math.abs(dy * p.tx - dx * p.ty) < w; }; }); // the flights of steps keep their ground clear
      const scene = look.scene, sky0 = new Set(scene.children); window.FBLook.road(T, look, track, city, null, real, { open: true, kerbside: theme.kerbside }); if (o.free && window.FBCabin) { scene.traverse(x => { if (x.isLight) x.layers.enable(window.FBCabin.LAYER); }); for (const x of scene.children) if (!sky0.has(x) || (x.isMesh && x.renderOrder === -100)) x.traverse(y => y.layers.enable(window.FBCabin.LAYER)); } /* what the mirrors of a car show */ await L.step(0.7, 'Raising the buildings'); try { scene.userData.city = window.FBCity ? window.FBCity.build(T, scene, track, city, { stage: look, real, base: assets + '/real/', hill: ground, keep: [...spots.map(p => (p.kind === window.FBFolk ? window.FBPitch.holds(p.at, 5, 7, 5) : p.kind === window.FBBar ? window.FBPitch.holds(p.at, 1.5, 2, 6) : window.FBPitch.holds(p.at))), ...stairs] }) : null; } catch (e) { scene.userData.city = null; } await settled(scene);
      const sights = scene.userData.city; window.fbrScenery = sights ? sights.stats : null;
      const cable = course.movers.length && window.FBCable ? window.FBCable.build(T, scene, track, course, { ground, night: Boolean(c.theme && c.theme.night), at: S.at, moverAt: S.moverAt }) : null; // the cable car line, and what climbs it
      for (const p of spots) p.view = p.kind.build(T, scene, p.at, { night: dark, level: look.level, person: p.person, ground: ground && ground.at, assets, name: p.def.name, keeper: p.def.keeper }); let play = null, spot = null, near = null, peopled = null; // play: the match while it is on, at spot; near: the one on offer
      if (spots.length && figure) { const crowd = async g => { if (!g) return; if (window.FBPlayer.dress) window.FBPlayer.dress(T, g, gearOn()); try { const SK = await import(assets + THREE_PATH.replace(/build\/[^/]*$/, 'examples/jsm/utils/SkeletonUtils.js')); const come = await Promise.all(spots.map(p => (p.person && window.FBPlayer.person ? Promise.race([window.FBPlayer.person(T, assets, p.person.id, g), new Promise(ok => setTimeout(ok, 9000, null))]) : null))); spots.forEach((p, i) => p.view.people(g, SK, p.person ? { look: p.person.look, gltf: come[i] } : undefined)); peopled = { T, SK, gltf: g, spots }; } catch { /* the courts stand empty, and cannot be played */ } }; await Promise.race([figure.then(crowd), new Promise(ok => setTimeout(ok, 5000))]); }
      // what the landmarks are really shaped like, measured before the street is lifted onto its hill
      const shape = sights && sights.shapes.length ? M.survey(put => { const a = new T.Vector3(), b = new T.Vector3(), d = new T.Vector3(); for (const g of sights.shapes) { g.updateMatrixWorld(true); g.traverse(m => { if (!m.isMesh || m.material.transparent || !m.geometry.attributes.position) return; const p = m.geometry.attributes.position, ix = m.geometry.index, n = ix ? ix.count : p.count, at = i => (ix ? ix.getX(i) : i); for (let i = 0; i + 2 < n; i += 3) { a.fromBufferAttribute(p, at(i)).applyMatrix4(m.matrixWorld); b.fromBufferAttribute(p, at(i + 1)).applyMatrix4(m.matrixWorld); d.fromBufferAttribute(p, at(i + 2)).applyMatrix4(m.matrixWorld); put(a.x, a.y, a.z, b.x, b.y, b.z, d.x, d.y, d.z); } }); } }, (x, y, wide) => { let best = Infinity; for (let i = 0; i < track.n; i += 4) { const q = track.P[i], dd = (q.x - x) ** 2 + (q.y - y) ** 2; if (dd < best) best = dd; } return best < (82 + wide) ** 2; }) : null;
      if (ground) ground.lift(scene);
      const camera = new T.PerspectiveCamera(64, 1, 0.3, 9000); camera.up.set(0, 0, 1);
      const folkNow = window.FBCrowd && window.FBPlayer && sights && sights.people ? sights.people() : null; // the people on the pavement: who the city stood where (crowd.js brings them to life)
      const world = M.city(track, course, { field: shape, at: S.at, moverAt: S.moverAt, hill: ground, real, solids: sights ? sights.solids.filter(v => !folkNow || v[0] !== 'person') : [], spots: spots.map(p => ({ at: p.at, sort: p.def.kind })) }); // what she can skate: roam.js
      const set = S.build(T, scene, course, { night: dark, base: assets + '/real/', ground: ground && ground.at, level: look.level, kerbside: theme.kerbside, cross: real && real.cross ? real.cross.map(x => x[0]) : [], keep: [...spots.map(p => window.FBPitch.holds(p.at, 3, 3, 3)), ...stairs], flights: world.flights }), run = M.newRun(world, { seed: 11, secs: o.free ? Infinity : 120 }); run.course = course; run.free = Boolean(o.free);
      for (const v of set.solids || []) { if (v[0] === 'table') world.post(v[1], v[2], v[3], v[4], 'table'); else world.box(v[1], v[2], v[3], v[4], v[5], v[6], { kind: v[0], ride: false, lips: v[0] === 'planter' ? 'long' : 'none' }); } if (window.fbrScenery) Object.assign(window.fbrScenery, set.dressed);
      // she is worn as soon as she arrives: a few seconds are waited for her before the lights, and a late arrival still steps in
      if (figure) { const worn = g => { if (g && set.skater.wear(g)) { if (window.fbrScenery) window.fbrScenery.skater = 'real'; if (look.steady) look.steady(set.skater.root); } }; if (look.steady) look.steady(set.skater.root); const g = await Promise.race([figure, new Promise(ok => setTimeout(ok, 5000, null))]); if (g) worn(g); else figure.then(worn); }
      // everybody else on the street, and the voices
      const tongue = window.FBVoice ? window.FBVoice.create({ assets, context: () => mixer, on: () => sound !== false }) : null, minds = folkNow && folkNow.seeds.length ? window.FBCrowd.minds(world, folkNow.seeds, { regulars: spots.filter(p => p.kind === window.FBBar).flatMap(p => p.view.stands().map(([u, v, a]) => { const C = Math.cos(p.at.h), S2 = Math.sin(p.at.h), x = p.at.x + u * C - v * S2, y = p.at.y + u * S2 + v * C; return [x, y, p.at.z - (ground ? ground.at(x, y) : 0), a + p.at.h]; })), max: [12, 20, 30, 38][look.level] || 30, seed: 5 + (Math.random() * 1e6 | 0) }) : null; let crowd = null;
      if (minds) { const come = window.FBCrowd.create(T, scene, { assets, three: assets + THREE_PATH.replace(/build\/[^/]*$/, ''), minds, ground: ground && ground.at, level: look.level, far: folkNow }).then(x => { if (!x || race && race.run !== run) return; crowd = x; world.folk = minds.live; if (window.fbrScenery) window.fbrScenery.walkers = x.slots.filter(Boolean).length; }).catch(() => {}); await Promise.race([come, new Promise(ok => setTimeout(ok, 6000))]); }
      if (tongue) tongue.load([...(cast.map(p => 'crew-' + p.id)), ...(o.free && window.FBMissions ? [...new Set(window.FBMissions.of(place).map(m => 'ring-' + m.from))] : []), ...spots.filter(p => p.def.voice).map(p => 'bar-' + p.def.voice), ...(minds ? window.FBCrowd.WHO.map(w => 'walk-' + w[0]) : [])]);
      run.c = c; run.track = track; run.token = null; run.minds = minds; run.people = () => peopled; // for the crew's pictures (scripts/race/film.mjs)
      // the street is built: now the camera comes down over the real city to the start (if it is there to fly), and the lights wait for it
      if (fly) await fly.go(ui.querySelector('[data-skip]')).catch(() => false);
      run.t0 = performance.now();
      const num = v => Math.round(v).toLocaleString('en-US');
      const hud = show($(`<section class="fbr-hud fbr-skate"><div class="fbr-top"><div><span class="fbr-mono">Score</span><b data-score>0</b></div><div><span class="fbr-mono">${o.free ? 'Skating' : 'Time'}</span><b data-time>${o.free ? '0:00' : '2:00'}</b></div><div><span class="fbr-mono">Combo</span><b data-best>0</b></div><button class="fbr-pause fbr-cam" data-view aria-label="Change the camera view" hidden>Cam</button><button class="fbr-pause" data-quit aria-label="Leave the run">✕</button></div>
        <div class="fbr-goal" title="The score that wins"${o.free ? ' hidden' : ''}><i data-goal></i><span class="fbr-mono">${num(course.target)} wins</span></div>
        <div class="fbr-lights"><i></i><i></i><i></i></div><p class="fbr-tip"><span class="fbr-touch">Go anywhere. The further up the stick, the faster. Pull down to slide to a stop; down and across to slide round.<br>Hold Ollie and let go as it lights up for the best pop.<br>Slide off a button as you press it for a different trick.</span><span class="fbr-keys">Arrows to steer, up to push, down to slide to a stop · Hold Space and let go as she is right down for the best ollie · J flip · L grab · I grind · M manual<br>Hold left, right, down or Q as you press for a different trick</span></p>
        <div class="fbr-call" data-call></div><div class="fbr-combo" data-combo><b data-cpts></b><i data-cmult></i><u><s data-ctime></s></u></div><div class="fbr-bal" data-bal><i></i></div>
        <p class="fbr-where"><b data-sight></b><span data-street></span>${RADIO}</p>
        <div class="fbr-match" data-match><span><i class="us"></i><b data-us>0</b></span><time data-mclock>2:30</time><span><b data-them>0</b><i class="them"></i></span></div><button class="fbr-hop" data-hop hidden><b>Hop off</b><span data-what></span></button><div class="fbr-job" data-job><p><em></em><b></b><span></span></p><i><u></u></i></div><div class="fbr-msg" data-msg role="status"><b></b><span></span><em></em></div><div class="fbr-talk" data-talk hidden></div><div class="fbr-ring" data-ring hidden role="status"><img alt=""><p><small></small><b></b></p><button class="fbr-btn fbr-go" data-answer>Answer</button><button class="fbr-no" data-ignore aria-label="Not now">✕</button></div><div class="fbr-end" data-end hidden role="status"></div><div class="fbr-phone" data-phones hidden role="dialog" aria-label="Missions"></div><div class="fbr-bubbles" data-words aria-live="polite"></div><div class="fbr-say" data-say role="status"><b></b><span></span></div><div class="fbr-result" data-result hidden></div><div class="fbr-cut" data-cut></div><p class="fbr-again"><b>Replay</b><span>Tap to skip</span></p>
        <div class="fbr-speed"><b data-mph>0</b><span class="fbr-mono">mph</span></div>${window.FBPads.HTML}</section>`));
      const q = s => hud.querySelector(s), lights = [...hud.querySelectorAll('.fbr-lights i')]; H.clear(); radioButton(); q('[data-quit]').onclick = () => { if (play) return leave(); if (o.free && run.score > 0 && !run.over) { run.over = true; return; } home(c.city ? 'skate-' + c.city : 'skate'); }; // a free skate ends when she says so
      // The controls (pads.js): the stick under the left thumb; Ollie, Flip, Grab, Grind and Manual under the right; or a controller; or keys
      const pads = window.FBPads.create(hud, { hold, hands, buzz, go: () => (play && play.talk ? play.next() : play && play.intro ? play.skip() : hopOff()), view: () => ride && ride.driving && ride.next(), pause: () => q('[data-quit]').click(), map: () => showMap() });
      const down = e => { if (e.target.closest && e.target.closest('[data-quit],[data-radio],[data-hop],[data-result],[data-talk],[data-map],[data-chart],[data-view],[data-ring],[data-end],[data-phone],[data-phones]')) return; e.preventDefault(); if (play && play.talk) return play.next(); if (play && play.intro) play.skip(); if (play && play.replay) return play.skip(); pads.down(e); }; hud.addEventListener('pointerdown', down);
      const key = e => { const on = e.type === 'keydown', first = on && !e.repeat; if (e.metaKey || e.ctrlKey) return; if ((e.key === 'r' || e.key === 'R') && first && radio) return radio.tune(); if (first && chart && ((e.key === 'n' || e.key === 'N') || (e.key === 'Escape' && chart.opened))) return showMap(); if (chart && chart.opened) return; if (tour && first && (e.key === 't' || e.key === 'T' || (e.key === 'Escape' && !q('[data-phones]').hidden))) return ringing ? answer() : phone(q('[data-phones]').hidden); if (tour && !q('[data-phones]').hidden) return; if ((e.key === 'e' || e.key === 'E') && first) return hopOff(); if ((e.key === 'c' || e.key === 'C') && ride && ride.driving) { if (first) ride.next(); return; } if (play && play.talk && on && (e.key === ' ' || e.key === 'Enter')) { if (e.target.closest && e.target.closest('button')) return; e.preventDefault(); if (first) play.next(); return; } if (play && play.intro && on && (e.key === ' ' || e.key === 'Enter')) play.skip(); if (e.target.closest && e.target.closest('button') && (e.key === ' ' || e.key === 'Enter')) return; pads.key(e); };
      window.addEventListener('keydown', key); window.addEventListener('keyup', key);
      gl.style.display = 'block'; stage.querySelector('.fbr-map').style.display = 'none'; if (fly) setTimeout(fly.away, 120); // the game is drawing underneath: the city above it fades away
      const size = () => { const w = root.clientWidth, h = root.clientHeight; look.resize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix(); }; size(); window.addEventListener('resize', size);
      race = { run, look, stop() { cancelAnimationFrame(raf); window.removeEventListener('resize', size); window.removeEventListener('keydown', key); window.removeEventListener('keyup', key); pads.off(); if (errand) errand.stop(); if (ride) ride.stop(); if (fly) fly.away(); if (audio) audio.quiet(); if (tongue) tongue.hush(); look.dispose(); } };
      call('/start', { city: place, mode: 'skate' }).then(r => { if (r && r.run) run.token = r.run; });
      // three lights, then go
      let lit = 0; const tick = setInterval(() => { if (race?.run !== run) return clearInterval(tick); if (lit < 3) { lights[lit++].classList.add('on'); if (audio) audio.beep(440, 0.12); buzz(20); } else { clearInterval(tick); lights.forEach(l => l.classList.remove('on')); hud.classList.add('go'); run.go = true; if (audio) audio.beep(880, 0.4); buzz(60); } }, 700);
      // the call-outs: a trick's name as it lands on the combo, what a combo banked, a bail
      const callEl = q('[data-call]'); let callT = 0; const shout = (text, kind, sub) => { callEl.innerHTML = `<b></b><small></small>`; callEl.firstChild.textContent = text; callEl.lastChild.textContent = sub || ''; callEl.className = 'fbr-call on ' + (kind || ''); callT = performance.now(); };
      // Hopping off: near the cage a button offers the match. The run waits where it is (its clock too), the match is played, and she gets back on
      // at the same place with what the match was worth (soccer.js) added to the score. Once a run.
      const hush = () => { for (const p of spots) p.view.hush(); if (bag) bag.m.show(false); }, cut = then => { const el = q('[data-cut]'); el.classList.add('on'); setTimeout(() => { if (race?.run !== run) return; then(); requestAnimationFrame(() => requestAnimationFrame(() => el.classList.remove('on'))); }, 260); };
      const mode = on => { hud.classList.toggle('soccer', on); pads.mode(on); }, speak = (who, line) => { const el = q('[data-say]'); el.classList.toggle('on', Boolean(line)); if (line) { el.firstChild.textContent = who; el.lastChild.textContent = line; } };
      const cheers = [], told = (kind, e, m) => { if (kind === 'replay') { hud.classList.toggle('replay', e.on); if (e.on) callEl.classList.remove('on'); return; } if ((kind === 'goal' || kind === 'score') && e.team === 0) cheers.push({ kind: 'trick', pts: 1500 }); else if (/^(skill|ankles|oop|volley)$/.test(kind)) cheers.push({ kind: 'trick', pts: 700 }); if (kind === 'over') played.push({ kind: 'over', won: Boolean(e.won), game: spot.def.kind }); notes(tale ? tale.game([e], place) : []); const x = spot.kind.tell(kind, e, spot.person ? spot.person.name : undefined); if (!x) return; for (const h of x.hit || []) if (audio) audio.hit(h); if (x.buzz) buzz(x.buzz); if (x.say) shout(...x.say); };
      let ride = null, nearCar = null, rideSays = ''; // the cars at the kerb (ride.js), in a free skate
      const played = []; // how a match came out, for a mission that asked for one
      const told2 = [], me0 = run.me; // what happens at the wheel that the street should know of
      let hopping = false; // asked for in the middle of a trick, it waits for the wheels to be down
      function hopOff() { if (ringing && !near && !nearCar && !(ride && ride.on)) return answer(); if (ride && ride.on) { if (ride.can && ride.out()) { buzz(20); q('[data-hop]').hidden = true; } return; } if (nearCar && !near && !play && !run.over) { hopping = 'car'; q('[data-hop]').hidden = true; buzz(20); return; } if (!near || hopping || play || run.over) return; hopping = true; spot = near; q('[data-hop]').hidden = true; buzz(20); }
      function stepOff() { if (spot.kind === window.FBFolk) return meet(); if (spot.kind === window.FBBar) return visit(); cut(() => { mode(true); hush(); hud.style.setProperty('--them', spot.kind.them); callEl.classList.remove('on'); callT = 0; set.skater.root.visible = false; kickOff(); near = null; hopping = false; if (audio) audio.quiet(); if (minds && crowd && spot.view.stands) { const { x: X0, y: Y0, h } = spot.at, C = Math.cos(h), S2 = Math.sin(h); minds.guests(spot.view.stands().map(([u, v, a]) => [X0 + u * C - v * S2, Y0 + u * S2 + v * C, a + h])); } const who = spot.person, ask = tale && who && tale.step(who.id); if (ask && tale.offer(who.id)) tale.take(who.id); if (tale) tale.playing(spot.def.kind); speak(who ? who.name : spot.def.who, ask ? ask.ask[0] : spot.def.line); if (ask && tongue) tongue.say('crew-' + who.id, `a${tale.state(who.id).step}-0`, { gain: 1.4 }); }); }
      // a match begins. The other side is better for every match won in a row, up to four; a loss and they ease off
      const kickOff = again => { const row = ((prog.games ||= {})[spot.def.kind] ||= { played: 0, won: 0, row: 0, best: 0 }).row; if (play) play.end(); play = spot.view.match({ on: told, seed: (Math.random() * 1e9) | 0, level: Math.min(4, row), again }); run.play = play; };
      function settle() { const m = play.m, book = prog.games[spot.def.kind], worth = spot.paid ? 0 : play.worth(), el = q('[data-result]'); spot.paid = true; spot.owed = (spot.owed || 0) + worth; book.played++; if (m.won) { book.won++; book.row++; book.best = Math.max(book.best, book.row); } else book.row = 0; save(); // only the first match of a run counts for its score
        el.innerHTML = `<p class="fbr-mono">${spot.def.name}</p><h3>${m.won ? 'You won' : 'You lost'} ${m.score[0]} – ${m.score[1]}</h3><table><tr><th></th><th>You</th><th>Them</th></tr>${play.stats().map(([n, a, b]) => `<tr><td>${n}</td><td>${a}</td><td>${b}</td></tr>`).join('')}</table><p>${m.won ? (book.row > 1 ? `${book.row} in a row. ` : '') + (book.row < 5 ? 'They’ll be better next time.' : 'Nobody here beats you.') : `Won ${book.won} of ${book.played} here.`}${worth ? ` <b>+${num(worth)}</b> on your score.` : ''}</p><div><button class="fbr-btn fbr-go" data-back>Back on the board</button><button class="fbr-btn fbr-ghost" data-rematch>Play again</button></div>`; el.hidden = false; el.querySelector('[data-back]').onclick = () => leave(spot.owed); el.querySelector('[data-rematch]').onclick = () => { el.hidden = true; cut(() => { kickOff(true); if (tale) tale.playing(spot.def.kind); }); }; }
      function leave(worth = 0) { if (!play || play.left) return; play.left = true; cut(() => { play.end(); play = null; run.play = null; spot.done = true; spot.owed = 0; hud.classList.remove('replay'); if (minds) minds.dismiss(); cheers.length = 0; if (tale) tale.playing(null); hud.classList.remove('talk'); q('[data-talk]').hidden = true; mode(false); speak(); q('[data-result]').hidden = true; set.skater.root.visible = true; camH = camUp = null; last = performance.now(); if (worth) { run.score += worth; shout('+' + num(worth), 'bank', spot.kind.name); if (audio) audio.beep(990, 0.22); } }); }
      q('[data-hop]').onclick = hopOff;
      // ---------- the crew (story.js): who has something to ask, what is being done for whom, and what they say when it is done ----------
      const tale = story(), inbox = []; let msgT = 0, msgFor = 3800, bag = null; if (tale) tale.begin(run);
      const notes = list => { for (const n of list) inbox.push(n); }, post = now => { const el = q('[data-msg]'); if (msgT && now - msgT > msgFor) { el.classList.remove('on'); msgT = 0; if (inbox.length) return; } if (msgT || !inbox.length || (play && play.talk) || (inbox[0].kind === 'hello' && run.clock < 2600)) return; const n = inbox.shift(); el.children[0].textContent = n.kind === 'join' ? n.who + ' joins the crew' : n.who; el.children[1].textContent = n.text; el.children[2].textContent = n.gear ? 'New to wear: ' + n.gear.name : ''; el.className = 'fbr-msg on ' + n.kind; msgT = now; { const said = n.voice && tongue ? tongue.say((n.kind === 'call' ? 'ring-' : 'crew-') + n.id, n.voice, { gain: 1.3 }) : null; msgFor = Math.max(n.kind === 'join' ? 5200 : n.kind === 'call' ? 2400 : 3800, said ? said.secs * 1000 + 350 : 0); } buzz(n.kind === 'join' ? [40, 30, 40, 30, 90] : 20); if (audio) { audio.beep(n.kind === 'late' ? 330 : 880, 0.12); if (n.kind === 'join') audio.hit('cheer'); } };
      let shownJob = ''; const jobs = (now, s, x, y) => { if (tour && tour.on) { missionBox(now); return; } const j = tale.jobs(place)[0], el = q('[data-job]'), text = j ? j.id + j.now + '|' + (j.left == null ? '' : Math.ceil(j.left)) : ''; if (text !== shownJob) { shownJob = text; el.classList.toggle('on', Boolean(j)); el.classList.remove('mission'); if (j) { el.querySelector('em').textContent = ''; el.querySelector('b').textContent = j.task; el.querySelector('span').textContent = j.left != null ? Math.max(0, Math.ceil(j.left)) + ' s' : num(j.now) + ' / ' + num(j.of); el.querySelector('u').style.transform = `scaleX(${(j.left != null ? clamp(j.left / tale.step(j.id).job.secs, 0, 1) : j.share).toFixed(3)})`; el.classList.toggle('hurry', j.left != null && j.left < 8); } }
        const d = tale.jobs(place).find(k => k.to != null); if (d && (!bag || bag.to !== d.to)) { const p = S.at(course, Math.min(d.to, course.length - 1)), at = { x: p.x + p.ty * 7, y: p.y - p.tx * 7 }; at.z = ground ? ground.at(at.x, at.y) : 0; if (bag) bag.m.show(false); bag = { to: d.to, at, m: window.FBFolk.goal(T, scene, at) }; } if (bag) bag.m.show(Boolean(d), Math.min(140, Math.hypot(x - bag.at.x, y - bag.at.y)), now / 1000); };
      // ---------- the map (chart.js): who and what is about, and the way to it. The run waits while it is open ----------
      const places = () => { const mv = tour && tour.on ? tour.view(MX) : null, lead = mv && mv.at ? { id: 'mission', face: 'star', x: mv.at.x, y: mv.at.y, name: mv.name, sub: mv.task, open: true, wanted: true } : mv && (mv.do === 'car' || mv.need === 'car') ? (k => (k ? { id: 'mission', face: 'car', x: k.x, y: k.y, name: 'The nearest car', sub: mv.task, open: true, wanted: true } : null))(ride.fleet.near(run.me.x, run.me.y, 160)) : null, out = spots.map((p, i) => { const who = p.person, talk = p.kind === window.FBFolk, bar = p.kind === window.FBBar, st = who && tale ? tale.state(who.id) : null, offer = who && tale ? tale.offer(who.id) : null, on = st && st.on && tale.step(who.id); return { id: 'spot' + i, face: talk ? 'talk' : p.def.kind, x: p.at.x, y: p.at.y, name: talk ? who.name : bar ? p.def.name : p.kind.name, sub: bar ? 'A drink, and the gossip' : on ? on.task : talk ? (offer ? 'Has something to ask' : tale && tale.joined(who.id) ? 'In your crew' : who.role) : (who ? who.name + ' · ' : '') + p.def.name, open: Boolean(p.view.ready) && (talk ? Boolean(offer) : !p.done), wanted: Boolean(on && !talk && !p.done) }; });
        const d = tale && tale.jobs(place).find(k => k.to != null); if (d && bag) out.push({ id: 'bag', face: 'bag', x: bag.at.x, y: bag.at.y, name: 'Drop the bag', sub: d.task, open: true, wanted: true }); if (lead) out.unshift(lead); return out; };
      const chart = window.FBChart && !dark ? window.FBChart.create({ $, hud, T, scene, c, track, course, real, at: S.at, ground: ground && ground.at, marks: sights ? sights.marks : [], flights: world.flights, places, buzz, title: c.skate.name, hold: on => { run.held = on; hud.classList.toggle('mapped', on); pads.letGo(); last = performance.now(); if (audio && on) audio.quiet(); } }) : null, dialled = chart && hud.querySelector('.fbr-dial'), showMap = () => { if (!chart || play || run.over) return; chart.opened ? chart.close() : chart.open(); };
      const boost = dialled ? $('<p class="fbr-boost" hidden></p>') : null; if (dialled) dialled.after(hud.querySelector('.fbr-speed'), boost); // the speed goes under the map, clear of the thumb on the stick
      // the talk: face to face, a tap for each line, then the ask
      function meet() { cut(() => { mode(true); hush(); hud.classList.add('talk'); callEl.classList.remove('on'); callT = 0; set.skater.root.visible = false; const who = spot.person, ask = tale.step(who.id), el = q('[data-talk]'); let i = 0, said = null; play = spot.view.match(); run.play = play; near = null; hopping = false; if (audio) audio.quiet(); el.innerHTML = '<p class="who"><b></b><span></span></p><p class="line"></p><button class="fbr-more" data-more>Next</button><div class="ask" hidden><p><small>The job</small><b></b></p><div><button class="fbr-btn fbr-go" data-take>I’m in</button><button class="fbr-btn" data-later>Not now</button></div></div>'; const at = k => el.querySelector(k); at('.who b').textContent = who.name; at('.who span').textContent = who.role; at('.ask b').textContent = ask.task + (ask.job.secs ? ` in ${Math.round(ask.job.secs)} seconds` : ''); el.hidden = false;
          const say = () => { at('.line').textContent = ask.ask[i]; at('.line').style.animation = 'none'; void at('.line').offsetWidth; at('.line').style.animation = ''; if (said && said.stop) said.stop(); said = tongue ? tongue.say('crew-' + who.id, `a${tale.state(who.id).step}-${i}`, { gain: 1.5 }) : null; play.line(i, said); const last = i === ask.ask.length - 1; at('.ask').hidden = !last; at('[data-more]').hidden = last; if (audio) audio.beep(300 + i * 40, 0.05); }; play.next = () => { if (i < ask.ask.length - 1) { i++; buzz(8); say(); } }; at('[data-more]').onclick = play.next; at('[data-take]').onclick = () => { if (said && said.stop) said.stop(); buzz([20, 30, 20]); tale.take(who.id); leave(); }; at('[data-later]').onclick = () => { if (said && said.stop) said.stop(); leave(); }; say(); }); }
      // the taproom: what'll it be? A beer makes the board wander for a while, a root beer makes it quicker, and three beers is all anybody gets
      function visit() { cut(() => { mode(true); hush(); hud.classList.add('talk'); callEl.classList.remove('on'); callT = 0; set.skater.root.visible = false; const d = spot.def, el = q('[data-talk]'); play = spot.view.match(); play.next = () => {}; run.play = play; near = null; hopping = false; if (audio) audio.quiet(); let said = null;
          el.innerHTML = '<p class="who"><b></b><span></span></p><p class="line"></p><div class="fbr-order"></div>'; el.querySelector('.who b').textContent = d.who; el.querySelector('.who span').textContent = d.name; el.hidden = false; const line = el.querySelector('.line'), row = el.querySelector('.fbr-order'), quiet = () => { if (said && said.stop) said.stop(); };
          const say = (kind, n) => { quiet(); const all = [0, 1, 2, 3].filter(i => tongue && tongue.has('bar-' + d.voice, kind + i)), i = n ?? all[Math.floor(Math.random() * all.length)]; said = tongue ? tongue.say('bar-' + d.voice, kind + i, { gain: 1.5 }) : null; line.textContent = said ? said.text : d.line; play.say(said); return said ? said.secs * 1000 : 900; };
          const later = (ms, f) => setTimeout(() => { if (race?.run === run && play && play.bar && !play.left) f(); }, ms), offer = () => { row.innerHTML = ''; for (const [text, f] of [['A beer', beer], ['Root beer', () => serve('soda')], ['Anything going on?', () => { play.told = ((play.told ?? Math.floor(Math.random() * 3)) + 1) % 3; say('news', play.told); }], ['Head out', () => { say('bye'); row.innerHTML = ''; later(900, () => leave()); }]]) { const b = document.createElement('button'); b.className = 'fbr-btn'; b.textContent = text; b.onclick = () => { if (!play.busy) { buzz(10); f(); } }; row.append(b); } };
          const serve = what => { row.innerHTML = ''; const pour = () => { if (audio) { later(450, () => audio.hit('pour')); later(3300, () => audio.hit('glass')); } play.serve(what, () => { if (what === 'beer') { run.drinks = (run.drinks || 0) + 1; run.loose = 45; } else if (what === 'soda') run.rush = 45; else run.loose = 0; offer(); line.textContent = what === 'beer' ? (run.drinks > 2 ? 'That’s three. The board is going to feel it.' : 'The board may wander for a bit.') : what === 'soda' ? 'Pure sugar. You’ll be quicker for a while.' : 'Water. Steady again.'; }); }; later(Math.min(1500, say(what === 'water' ? 'cut' : what)), pour); };
          const beer = () => { if ((run.drinks || 0) >= 3) return serve('water'); if (!prog.bar) { row.innerHTML = ''; prog.bar = 1; save(); return later(say('id') + 250, () => serve('beer')); } serve('beer'); };
          offer(); say('hello', run.drinks ? 2 : Math.floor(Math.random() * 2)); }); }
      const talkFrame = (dt, now) => { if (play.bar && crowd) { minds.tick({ x: spot.at.x, y: spot.at.y, dir: 0, v: 0, mode: 'off' }, dt, []); crowd.tick(dt); }
         look.follow(spot.at.x, spot.at.y, spot.at.z); if (sights) { sights.tick(now / 1000); sights.unnamed(); } pads.read(); play.frame(dt, camera); if (run.eye) { camera.position.set(run.eye[0], run.eye[1], run.eye[2]); camera.lookAt(run.eye[3], run.eye[4], run.eye[5]); camera.fov = run.eye[6] || 50; camera.updateProjectionMatrix(); } look.fx.update(dt); look.render(camera, { dt, speed: 0 }); };
      if (tale && !Object.keys(prog.story || {}).length) notes([{ who: 'Future Basics', kind: 'hello', text: 'We’re putting a crew together. The map in the corner shows who to talk to and where to play.' }]);
      const matchFrame = (dt, now) => { const m = play.m; look.follow(spot.at.x, spot.at.y, spot.at.z); if (sights) { sights.tick(now / 1000); sights.unnamed(); } play.frame(dt, pads.read(), camera, now / 1000); if (run.eye) { camera.position.set(run.eye[0], run.eye[1], run.eye[2]); camera.lookAt(run.eye[3], run.eye[4], run.eye[5]); camera.fov = run.eye[6] || 50; camera.updateProjectionMatrix(); }
        look.fx.update(dt); look.render(camera, { dt, speed: 0 }); if (!play.intro) speak(); const [a, b, ex] = play.labels; pads.label('j', a); pads.label('t', b); pads.label('e', ex); pads.wind(play.wind.toFixed(2)); if (crowd) { for (const w of minds.tick({ x: spot.at.x, y: spot.at.y, dir: 0, v: 0, mode: 'off' }, dt, cheers.splice(0))) talkUp(w.p, w.kind); crowd.tick(dt); if (said.length) wordsFrame(now); }
        pads.fill(Math.min(1, play.fill()).toFixed(2)); q('[data-us]').textContent = m.score[0]; q('[data-them]').textContent = m.score[1]; const left = typeof play.time === 'string' ? play.time : Math.max(0, Math.ceil(play.time)); q('[data-mclock]').textContent = typeof left === 'string' ? left : Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0');
        post(now); if (tale) jobs(now, 0, 0, 0); if (callT && now - callT > 1300) { callEl.classList.remove('on'); callT = 0; } if (play.over && !play.told) { play.told = true; callEl.classList.remove('on'); settle(); } };
      // what somebody on the pavement says: heard from where they are, and shown over their head for as long as it takes to say
      let fiveTip = false; const said = [], over = new T.Vector3(), talkUp = (p, kind) => { if (!tongue || !p.voice) return; const all = [0, 1, 2, 3].filter(i => tongue.has(p.voice, kind + i)), pick = all.filter(i => i !== p.last)[Math.floor(Math.random() * Math.max(1, all.length - (all.includes(p.last) ? 1 : 0)))] ?? all[0]; if (pick == null) return; p.last = pick; const dx = p.x - camera.position.x, dy = p.y - camera.position.y, d = Math.hypot(dx, dy) || 1, right = Math.cos(camH || 0) * -dy + Math.sin(camH || 0) * dx, line = tongue.say(p.voice, kind + pick, { gain: 1.7 / (1 + d / 7), pan: clamp(right / d, -1, 1) * 0.8 }); if (!line) return;
        const el = document.createElement('p'); el.textContent = line.text; q('[data-words]').append(el); said.push({ p, el, wide: el.offsetWidth / 2 + 6, until: last + Math.max(1300, line.secs * 1000 + 500) }); if (said.length > 3) said.shift().el.remove(); };
      const wordsFrame = now => { for (let i = said.length; i--;) { const w = said[i]; if (now > w.until || !w.p.live) { w.el.remove(); said.splice(i, 1); continue; } crowd.head(w.p, over); over.z += 0.16; const far = over.distanceTo(camera.position); over.project(camera); const seen = over.z < 1 && Math.abs(over.x) < 1.05 && far < 34; w.el.classList.toggle('on', seen); if (seen) w.el.style.transform = `translate(-50%,-100%) translate(${clamp((over.x + 1) / 2 * hud.clientWidth, w.wide, hud.clientWidth - w.wide).toFixed(1)}px,${clamp((1 - over.y) / 2 * hud.clientHeight, 120, hud.clientHeight).toFixed(1)}px) scale(${clamp(1.12 - far / 60, 0.72, 1).toFixed(2)})`; } };
      // the cars at the kerb: any of them can be got into (ride.js). Only in a free skate: a run for the prize is skated
      if (o.free && window.FBRide && window.FBDrive && window.FBCars && sights && sights.parked && sights.parked.list && !dark) { const kept = store.get('fbrace.ride', 'chase'); ride = window.FBRide.create({ T, scene, look, run, world, parked: sights.parked, ground, assets, night: dark, gentle: calm(), damage: store.get('fbrace.damage', 'full'), view: kept, keep: v => store.set('fbrace.ride', v), cast: () => peopled, skater: set.skater, sound: () => audio, buzz, feel, shout, events: told2, loose: () => scene.children.filter(x => x !== set.skater.root), tip: text => notes([{ who: 'Future Basics', kind: 'tip', text }]), inside: on => hud.classList.toggle('inside', on), map: chart ? (g, x, y, w, h, car) => chart.screen(g, x, y, w, h, car) : null, first: () => { if (!prog.drove) { prog.drove = 1; save(); notes([{ who: 'Future Basics', kind: 'tip', text: 'Hold Gas to go. Brake again when stopped to reverse. The hand brake swings the tail round.' }]); } }, back: () => { camH = me0.dir; camHV = 0; camUp = null; zoom = 1; handed = { p: camera.position.clone(), q: camera.quaternion.clone(), fov: camera.fov, t: 0 }; } }); run.ride = ride; }
      // ---------- the missions (missions.js, errand.js): the crew ring, she answers, and the city has something going on in it ----------
      const tour = ride && tale && window.FBMissions && window.FBErrand && window.FBMissions.of(place).length ? window.FBMissions.create(prog.missions ||= {}, save) : null, MX = tour ? { world, me: run.me, course, place: window.FBMissions.placer(world, course, S.at), fleet: ride.fleet, driven: null, away: false, keep: null, events: [] } : null;
      const errand = tour ? window.FBErrand.create({ T, scene, look, world, ground, assets, ride, parked: sights.parked, damage: store.get('fbrace.damage', 'full'), cast: () => peopled, person: id => tale.person(id), sound: () => audio, buzz }) : null;
      let ringing = null, ringT = 0, ringAt = 9000, ringN = 0, endT = 0, shownMission = ''; const face = id => `${assets}/film/crew-${id}.jpg`, quietCalls = () => { for (let i = inbox.length; i--;) if (/call|hello/.test(inbox[i].kind)) inbox.splice(i, 1); }, call1 = e => { if (e.who === 'fb') return notes([{ who: 'Future Basics', kind: 'tip', text: e.text }]); let i = 0; while (i < inbox.length && inbox[i].kind === 'call') i++; inbox.splice(i, 0, { who: tale.person(e.who).name, id: e.who, kind: 'call', text: e.text, voice: e.voice }); if (msgT && /tip|hello/.test(q('[data-msg]').className)) msgFor = 0; }; // whoever is on the phone comes before any tip
      const ring = id => { const m = tour.get(id), p = tale.person(m.from), el = q('[data-ring]'); ringing = id; ringT = run.clock; ringN = 0; el.querySelector('img').src = face(m.from); el.querySelector('small').textContent = 'Calling'; el.querySelector('b').textContent = p.name; el.hidden = false; }, unring = (wait = 75000) => { ringing = null; ringAt = run.clock + wait; q('[data-ring]').hidden = true; };
      const begin = id => { unring(); phone(false); q('[data-end]').hidden = true; endT = 0; quietCalls(); errand.clear(); buzz([20, 30, 20]); if (audio) audio.beep(660, 0.12); for (const e of tour.start(id, MX)) react(e); shout(tour.get(id).name, 'mission', tale.person(tour.get(id).from).name); };
      function answer() { if (ringing) begin(ringing); }
      const stopMission = () => { tour.quit(MX); errand.clear(); quietCalls(); q('[data-end]').hidden = true; endT = 0; ringAt = run.clock + 45000; };
      // how it came out: a card to try again from, or what it was worth
      const ended = (kind, e) => { const el = q('[data-end]'); el.className = 'fbr-end ' + kind; if (kind === 'fail') { el.innerHTML = '<p><small></small><b></b></p><div><button class="fbr-btn fbr-go" data-retry>Try again</button><button class="fbr-btn" data-drop>Leave it</button></div>'; el.querySelector('small').textContent = e.name; el.querySelector('b').textContent = { late: 'Out of time', broke: 'They’re broken', lost: 'It got away', beaten: 'Beaten to it' }[e.why] || 'Not this time'; el.querySelector('[data-retry]').onclick = () => { el.hidden = true; endT = 0; quietCalls(); errand.clear(); buzz(14); for (const x of tour.retry(MX)) react(x); }; el.querySelector('[data-drop]').onclick = stopMission; endT = 0; }
        else { el.innerHTML = '<p><small>Mission passed</small><b></b><span></span></p>'; el.querySelector('b').textContent = e.name; el.querySelector('span').textContent = `+${num(e.first ? e.pay : e.pay / 4)}${e.gear ? ' · New to wear: ' + e.gear.name : ''}`; endT = run.clock + 6500; } el.hidden = false; };
      function react(e) {
        const me = run.me, car = MX.driven; errand.tell(e, me, car);
        if (e.kind === 'line') call1(e); else if (e.kind === 'stage') { if (audio) audio.beep(740, 0.10); } else if (e.kind === 'got') { if (e.of > 1) shout(`${e.n} of ${e.of}`, 'hot'); } else if (e.kind === 'hit') shout(e.n >= e.of ? 'That did it' : 'Hit', 'hot', `${Math.min(e.of, Math.floor(e.n))} of ${e.of}`);
        else if (e.kind === 'count') { shout(String(e.n), 'count'); if (audio) audio.beep(440, 0.12); buzz(20); } else if (e.kind === 'go') { shout('Go', 'hot'); if (audio) audio.beep(880, 0.4); buzz(60); } else if (e.kind === 'short') shout(`${Math.round(e.m)} m`, '', `${e.of} to get`); else if (e.kind === 'knock') buzz(30);
        else if (e.kind === 'fail') { quietCalls(); call1(e); ended('fail', e); buzz([80, 50, 80]); if (audio) { audio.beep(300, 0.4); audio.hit('groan'); } }
        else if (e.kind === 'pass') { quietCalls(); call1(e); run.score += Math.round(e.first ? e.pay : e.pay / 4); ended('pass', e); slowT = 0.9; ringAt = run.clock + 16000; buzz([40, 30, 40, 30, 90]); if (audio) { audio.hit('cheer'); [660, 880, 1100, 1320].forEach((hz, i) => setTimeout(() => { if (audio && race?.run === run) audio.beep(hz, 0.16); }, i * 130)); } } }
      // what is asked for just now, how long there is, and how it is going: in the same place as a job
      const missionBox = now => { const v = tour.view(MX), el = q('[data-job]'); if (!v) return; const far = v.at ? Math.hypot(v.at.x - run.me.x, v.at.y - run.me.y) : 999, bits = []; if (v.left != null) bits.push(Math.ceil(v.left) + ' s'); if (v.count) bits.push(v.count[0] + ' / ' + v.count[1]); if (v.whole != null && v.whole < 100) bits.push('Intact ' + Math.ceil(v.whole) + '%'); if (v.gap != null) bits.push(Math.abs(v.gap) < 3 ? 'Level' : `${Math.round(Math.abs(v.gap))} m ${v.gap > 0 ? 'ahead' : 'behind'}`); if (v.stop && !v.need && far < 14) bits.push('Stop in the ring'); if (v.wait) bits.push('Ready');
        const bar = v.left != null ? v.left / v.secs : v.whole != null ? v.whole / 100 : v.share != null ? v.share : v.stage / v.of, text = v.task + bits.join() + bar.toFixed(2); if (text === shownMission && el.classList.contains('mission')) return; shownMission = text; shownJob = 'mission'; el.classList.add('on', 'mission'); el.querySelector('em').textContent = v.name; el.querySelector('b').textContent = v.task; el.querySelector('span').textContent = bits.join(' · '); el.querySelector('u').style.transform = `scaleX(${clamp(bar, 0, 1).toFixed(3)})`; el.classList.toggle('hurry', (v.left != null && v.left < 8) || (v.whole != null && v.whole < 35)); };
      const missionFrame = (dt, now, heard) => { MX.driven = ride.driving ? ride.car : null; MX.away = ride.on; MX.keep = ride.car ? ride.car.car : ride.standing ? ride.standing.car : null; MX.events = [...heard, ...played.splice(0)]; if (run.go && !run.over) for (const e of tour.step(dt, MX)) react(e); errand.frame(dt, now, tour.view(MX), tour.rival, run.me, MX.driven);
        if (endT && run.clock > endT) { q('[data-end]').hidden = true; endT = 0; if (tour.phase === 'passed') tour.quit(MX); }
        const next = tour.phase ? null : tour.next(place); q('[data-phone]')?.classList.toggle('new', Boolean(next) && !tour.phase); if (!run.go || run.over) return; if (ringing) { if (tour.phase || run.clock - ringT > 15000) return unring(tour.phase ? 0 : 75000); const beat = Math.floor((run.clock - ringT) / 260) % 12; if (beat !== ringN) { ringN = beat; if (beat < 4) { if (audio) audio.beep(beat % 2 ? 1180 : 960, 0.09); if (beat === 0) buzz([60, 60, 60]); } } } else if (next && run.clock > ringAt && !msgT && !inbox.length && !near && !tale.jobs(place).some(j => j.left != null)) ring(next.id); };
      // the phone: every mission here, which are done, and one to play again
      function phone(on) { const el = q('[data-phones]'); if (!tour || el.hidden === !on || (on && (play || run.over))) return; el.hidden = !on; run.held = on; hud.classList.toggle('mapped', on); pads.letGo(); last = performance.now(); if (audio && on) audio.quiet(); if (!on) return; el.innerHTML = `<header><div><small>${c.name}</small><b>Missions</b></div><button data-shut aria-label="Close">✕</button></header><p>Tonight Future Basics has a drop, and nothing is where it should be.</p><div class="list"></div>`; el.querySelector('[data-shut]').onclick = () => phone(false); const list = el.querySelector('.list');
        for (const m of tour.of(place)) { const st = tour.state(m.id), now1 = tour.mission && tour.mission.id === m.id && tour.phase, p = tale.person(m.from), row = $(`<div class="${st}"><img src="${face(m.from)}" alt=""><p><b></b><small></small></p><button class="fbr-btn"></button></div>`), b = row.querySelector('button'); row.querySelector('b').textContent = m.name; row.querySelector('small').textContent = now1 ? 'Going on now' : st === 'later' ? 'Not yet' : `${p.name} · ${st === 'done' ? 'Done' : num(m.pay) + ' points'}`; b.textContent = now1 ? 'Leave it' : st === 'done' ? 'Again' : 'Start'; b.classList.toggle('fbr-go', st === 'open' && !now1); b.hidden = st === 'later'; b.onclick = () => { if (now1) { stopMission(); phone(false); } else { if (tour.phase) stopMission(); begin(m.id); } }; list.append(row); } }
      if (tour) { q('[data-answer]').onclick = answer; q('[data-ignore]').onclick = () => unring(); const b = $('<button class="fbr-dialler" data-phone aria-label="Missions"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6.6 10.8a15 15 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.57 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1 11.4 11.4 0 0 0 .57 3.6 1 1 0 0 1-.25 1z"/></svg><i></i></button>'); b.onclick = e => { e.stopPropagation(); ringing ? answer() : phone(true); }; (hud.querySelector('.fbr-nav') || hud).append(b); run.tour = tour; run.errand = Object.assign(errand, { begin, MX }); }
      let last = performance.now(), camH = null, camUp = null, camSteep = 0, shake = 0, shownScore = 0, slowT = 0, drama = 0, floored = 0, beyond = 0, scraped = 0, zoom = 1, camHV = 0, dip = 0, dipV = 0, surge = 0, joint = 0, handed = null; // handed: where the camera was as she got out of a car, eased away from
      const frame = now => {
        if (race?.run !== run) return; raf = requestAnimationFrame(frame); if (noPicture(look, () => startSkate(c, o))) { last = now; return; }
        // a big trick landing on the combo, or the board locking onto a rail, slows the world for a beat
        const real_dt = clamp((now - last) / 1000, 0, 0.05), me = run.me, dt = real_dt * (slowT > 0 ? 0.42 : 1); last = now; slowT = Math.max(0, slowT - real_dt);
        if (play) return play.talk ? talkFrame(real_dt, now) : matchFrame(real_dt, now);
        const inp = pads.read(), away = Boolean(ride && ride.on); if (!run.held) { if (away) ride.step(dt, tour && tour.waiting ? { x: 0, g: 0, b: ride.car && ride.car.u > 0.3 ? 1 : 0 } : run.at || inp.car); else M.step(run, dt, inp); } // away: off the board, and at a car or in one
        const px = me.x, py = me.y, h = me.dir, tx = Math.cos(h), ty = Math.sin(h), p = S.at(course, me.s), up = ground ? ground.at(px, py) : 0, slope = ground ? ground.grade(px, py) : null, steep = slope ? -(slope[0] * tx + slope[1] * ty) : 0; look.follow(px, py, up); // steep: how much it falls away, the way she is going
        const heard = [...run.events.splice(0), ...told2.splice(0)]; if (tour && !run.held) missionFrame(dt, now, heard); if (tale && run.go && !run.over) { notes(tale.ride(run, dt, heard, place)); jobs(now, me.s, px, py); }
        for (const e of heard) {
          if (e.kind === 'trick') { shout(e.name, e.mult > 1 ? 'hot' : '', '+' + num(e.pts) + (e.mult > 1 ? '  ×' + e.mult : '')); buzz(10); if (me.mode === 'air' && (e.pts >= 600 || e.mult >= 4)) slowT = 0.3; if (audio) audio.beep(520 + Math.min(8, e.mult) * 60, 0.07); }
          else if (e.kind === 'banked') { shout('+' + num(e.total) + (e.mult > 1 ? ' · ×' + e.mult : ''), 'bank'); buzz([12, 30, 24]); if (audio) audio.beep(990, 0.22); }
          else if (e.kind === 'bail') { const K = window.FBFalls ? window.FBFalls.KINDS : {}, all = Object.keys(K).length, book = prog.falls ||= {}, first = !book[e.fall]; book[e.fall] = (book[e.fall] || 0) + 1; save(); const had = Object.keys(book).filter(k => K[k]).length; // the crashes there are, and which of them have been had
            shout(K[e.fall] ? K[e.fall].name : 'Bail', 'bail', first ? `New crash · ${had} of ${all}` : e.kept ? 'kept ' + num(e.kept) + (e.lost ? ' of ' + num(e.kept + e.lost) : '') : ''); if (first && had === all) { run.score += 10000; notes([{ who: 'Future Basics', kind: 'done', text: 'That is every crash there is. Ten thousand points for the bruises.' }]); }
            const hard = { over: 0.55, tumble: 0.5, wall: 0.3, rail: 0.35, pole: 0.25, splash: 0.25 }[e.fall] || 0; slowT = hard; shake = e.fall === 'run' ? 0.15 : 0.5; buzz(e.fall === 'run' ? 30 : e.fall === 'tumble' ? [90, 60, 70, 60, 50] : 140); pads.rumble(e.fall === 'run' ? 80 : 260, 0.9); const later = (ms, what) => setTimeout(() => { if (audio && race?.run === run) audio.hit(what); }, ms);
            if (audio) audio.hit(e.why === 'car' ? 'tin' : e.fall === 'splash' ? 'splash' : e.fall === 'pole' || e.fall === 'rail' ? 'clang' : e.fall === 'wall' ? 'wall' : 'bail'); if (e.why === 'car') later(10, 'alarm'); if (e.fall === 'over') later(980, 'thud'); if (e.fall === 'tumble') { later(420, 'thud'); later(850, 'thud'); } if (e.fall === 'splash') look.fx.smoke(px, py, true); }
          else if (e.kind === 'person') { const flat = e.hard >= 5.2; if (audio && e.hard > 2.4) audio.hit('body'); if (e.hard > 2.4) { buzz(flat ? [50, 30, 30] : 24); pads.rumble(flat ? 180 : 90, flat ? 0.8 : 0.4); shake = Math.max(shake, flat ? 0.28 : 0.12); } }
          else if (e.kind === 'pop' || e.kind === 'launch') { buzz(6); if (audio) audio.hit('pop'); }
          else if (e.kind === 'push') { if (audio) audio.hit('push'); } else if (e.kind === 'pump') { buzz(7); surge = Math.min(1, surge + 0.6); if (audio) audio.hit('pump'); } else if (e.kind === 'full') buzz(5); // right down: let go now
          else if (e.kind === 'crisp') { shout('Perfect pop', '', ''); buzz(16); surge = 1; if (audio) audio.hit('crisp'); }
          else if (e.kind === 'slide') { buzz(22); pads.rumble(160, 0.45); } else if (e.kind === 'bite') { buzz(12); dipV -= 0.5; if (audio) audio.hit('lock'); }
          else if (e.kind === 'land') { buzz(e.rough ? [30, 24, 18] : 14); dipV -= clamp(e.hard * 0.30, 0.4, 3); if (e.rough) { shout('Sketchy', '', ''); if (audio) audio.hit('rough'); for (let i = 0; i < 4; i++) look.fx.grit(px, py, 1.3); } pads.rumble(70, clamp(e.hard / 12, 0.15, 0.7)); if (e.hard > 4) look.fx.smoke(px, py, true); shake = Math.max(shake, clamp((e.hard - 6) * 0.03, 0, 0.18)); if (audio) audio.hit('land'); }
          else if (e.kind === 'grind' || e.kind === 'wallride') { buzz(18); pads.rumble(90, 0.4); slowT = 0.14; if (audio) audio.hit('lock'); }
          else if (e.kind === 'scrape') { if (now - scraped > 400) { scraped = now; buzz(20); if (audio) audio.hit('land'); } }
          else if (e.kind === 'grab') { buzz(8); if (audio) audio.beep(440, 0.05); } }
        if (crowd) { if (!run.held) for (const w of minds.tick(me, dt, heard)) { if (w.kind === 'five') { run.gift = { name: 'High Five', pts: 250 }; me.five = { side: w.side, t: 0.42 }; if (audio) audio.hit('slap'); buzz([10, 20, 16]); pads.rumble(60, 0.5); prog.fives = (prog.fives || 0) + 1; save(); } talkUp(w.p, w.kind); } if (!prog.fives && !fiveTip && !run.held && minds.live.some(p => p.seq && p.seq[p.at] && p.seq[p.at].offer)) { fiveTip = true; notes([{ who: 'Future Basics', kind: 'tip', text: 'A hand held out? Ride close and slap it. It counts towards your combo.' }]); } crowd.tick(dt); }
        if (audio) { audio.roll(run.go && !run.over ? clamp(me.v / 14, 0, 1) : 0, me.mode === 'ride' || me.mode === 'manual'); audio.skid(run.go && me.mode === 'ride' ? clamp((Math.abs(me.slip || 0) - 0.22) * 1.5, 0, 1) : 0, clamp(me.v / 12, 0, 1)); if (me.mode === 'ride' && Math.abs(me.off || 0) > 8.4 && Math.floor(me.gone / 1.52) !== joint) { joint = Math.floor(me.gone / 1.52); if (me.v > 2) audio.hit('joint'); } /* over the joints of the pavement */ audio.grind(me.mode === 'grind', me.grind && me.grind.e.sort !== 'rail'); }
        if (me.mode === 'grind' && Math.random() < 0.6) look.fx.sparks(px, py, -tx, -ty); if (me.mode === 'ride' && Math.abs(me.slip || 0) > 0.45 && me.v > 2.5 && Math.random() < 0.7) look.fx.grit(px, py, clamp(me.v / 8, 0.6, 1.5)); look.fx.update(dt);
        if (!away) set.skater.pose(me, dt, now / 1000, { x: px, y: py, h, z: up, pitch: Math.atan(steep) }); set.tick(me, dt); if (cable) cable.tick(run, dt);
        // the camera: close behind and a little to one side, low, lifting with the board in the air and easing round the corners
        if (camH == null) camH = h; let dh = h - camH; while (dh > Math.PI) dh -= 2 * Math.PI; while (dh < -Math.PI) dh += 2 * Math.PI; { const K = me.mode === 'ride' ? 24 : 13, n = Math.max(1, Math.ceil(dt / 0.02)), q = dt / n; for (let i = 0; i < n; i++) { camHV += (dh * K - camHV * (me.mode === 'ride' ? 9.4 : 7)) * q; camH += camHV * q; dh -= camHV * q; } } // on an arm with some give in it: it swings wide of a carve and catches up
        { dipV += (-dip * 130 - dipV * 15) * Math.min(real_dt, 0.03); dip = clamp(dip + dipV * Math.min(real_dt, 0.03), -0.4, 0.3); surge = Math.max(0, surge - real_dt * 2.2); } const quick = clamp(me.v / 14, 0, 1), bank = clamp(me.lean || 0, -1, 1) * (me.mode === 'ride' ? 1 : 0.4);
        const tall = camera.aspect < 1; if (ride) ride.frame(run.held ? 0 : dt, now, camera, tall); if (!ride || !ride.on) { const fx = Math.cos(camH), fy = Math.sin(camH), e0 = clamp((now - run.t0) / 2600, 0, 1), ease = 1 - Math.pow(1 - e0, 3), back = lerp(9, (tall ? 3.9 : 3.6) + me.v * 0.05 + clamp((me.gx || 0) * 0.045, -0.3, 0.3) * (me.mode === 'ride' ? 1 : 0) - drama * 0.9 + floored * 1.5 - beyond * 2.1, ease), high = lerp(4.5, (tall ? 2.0 : 1.75) - quick * quick * 0.42 + me.z * 0.42 + dip - drama * 0.8 + floored * 0.5 + beyond * 1.9, ease), side = lerp(3.5, 0.7 + clamp(me.slip || 0, -1.3, 1.3) * (me.slide ? -0.8 : 0) + drama * (tall ? 0.8 : 1.9), ease);
        floored = lerp(floored, me.mode === 'bail' && me.fall && me.fall.kind !== 'run' ? 1 : 0, Math.min(1, real_dt * 3)); // a fall is seen from further back, and one over a car from above
        beyond = lerp(beyond, me.fall && me.fall.to ? 1 : 0, Math.min(1, real_dt * 3.4));
        drama = lerp(drama, me.mode === 'grind' ? 1 : 0, Math.min(1, real_dt * 3.2)); // on a rail the camera drops and swings out to the side
        shake = Math.max(0, shake - real_dt * 1.6); const jx = (Math.random() - 0.5) * shake, jz = (Math.random() - 0.5) * shake;
        // on a hill the camera stands on the slope behind her, a little higher for the steepness, and looks where the street goes
        let cx = px - fx * back + fy * side + jx, cy = py - fy * back - fx * side; { const free = Math.max(0.24, M.clear(world, px, py, cx, cy)); zoom = free < zoom ? free : lerp(zoom, free, Math.min(1, real_dt * 3)); cx = px + (cx - px) * zoom; cy = py + (cy - py) * zoom; } const seen = (tall ? 4 : 5) * (1 - floored * 0.4 - beyond * 0.45), into = bank * (0.5 + quick * 1.3), ax = px + fx * seen + fy * into, ay = py + fy * seen - fx * into; /* looking into the turn */ camUp = ground ? (camUp == null ? ground.at(cx, cy) : lerp(camUp, ground.at(cx, cy), Math.min(1, real_dt * 12))) : 0; camSteep = lerp(camSteep, Math.max(0, steep), Math.min(1, real_dt * 2.5));
        camera.position.set(cx, cy, camUp + high + jz + camSteep * 2.2); camera.lookAt(ax, ay, (ground ? ground.at(ax, ay) : 0) + 0.95 + me.z * 0.68 + dip * 0.5); camera.rotateZ(-bank * (0.018 + quick * 0.055) + (me.shaky > 0.2 && me.mode === 'ride' ? Math.sin(now / 31) * 0.006 * me.shaky : 0)); if (run.loose > 0) camera.rotateZ(Math.sin(now / 900) * 0.045 * Math.min(1, run.loose / 6)); camera.fov = (tall ? 70 : 58) + me.v * 0.28 + quick * quick * 8 + surge * 2.2;
          if (handed) { handed.t += real_dt / 1.1; const k = 1 - clamp(handed.t, 0, 1), e = k * k * (3 - 2 * k); camera.position.lerp(handed.p, e); camera.position.z += Math.sin(e * Math.PI) * 0.9; const was = camera.quaternion.clone(); camera.lookAt(px, py, up + 0.95); /* on her all the way */ camera.quaternion.slerp(was, 1 - Math.min(1, e * 2.2)); if (e > 0.9) camera.quaternion.slerp(handed.q, (e - 0.9) * 10); camera.fov = lerp(camera.fov, handed.fov, e); if (k <= 0) handed = null; } }
        run.scene = scene; if (run.eye) { camera.position.set(run.eye[0], run.eye[1], run.eye[2]); camera.lookAt(run.eye[3], run.eye[4], run.eye[5]); camera.fov = run.eye[6] || 50; } camera.updateProjectionMatrix();
        look.render(camera, { dt, speed: ride && ride.on ? clamp((me.v - 16) / 34, 0, 0.8) : clamp((me.v - 9) / 12, 0, 0.75) }); if (said.length) wordsFrame(now);
        // the dials
        const cb = run.combo, live = cb.pts > 0, onNow = me.mode === 'grind' ? cb.pts + Math.round(250 + Math.abs(me.grind.t - me.grind.from) * 55) : cb.pts;
        shownScore = lerp(shownScore, run.score, Math.min(1, dt * 9)); q('[data-score]').textContent = num(shownScore); q('[data-best]').textContent = num(run.best); q('[data-mph]').textContent = Math.round(me.v * 2.237); if (run.go && !run.over) { const left = Math.max(0, Math.ceil(o.free ? run.clock / 1000 : run.secs - run.clock / 1000)), text = Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0'), el = q('[data-time]'); if (el.textContent !== text) { el.textContent = text; el.classList.toggle('hurry', !o.free && left <= 10); if (!o.free && left <= 5 && left > 0 && audio) audio.beep(660, 0.06); } }
        if (boost) { const left = run.loose > 0 ? run.loose : run.rush, text = left > 0 ? (run.loose > 0 ? 'Wobbly ' : 'Sugar rush ') + Math.ceil(left) + ' s' : ''; if (boost.textContent !== text) { boost.textContent = text; boost.hidden = !text; } }
        if (!away) { const say = M.offers(run, inp); pads.show(say, say.near); { const c = me.mode === 'ride' || me.mode === 'manual' || me.mode === 'grind' ? me.charge : 0; pads.pop(c.toFixed(2), c >= 1 && me.full < 0.2 && me.mode !== 'grind'); } }
        q('[data-goal]').style.transform = `scaleX(${clamp(run.score / course.target, 0, 1).toFixed(3)})`; q('[data-goal]').classList.toggle('won', run.score >= course.target);
        const cEl = q('[data-combo]'); cEl.classList.toggle('on', live || me.mode === 'grind'); if (live || me.mode === 'grind') { q('[data-cpts]').textContent = num(onNow); q('[data-cmult]').textContent = '×' + Math.max(1, cb.mult); q('[data-ctime]').style.transform = `scaleX(${me.mode === 'ride' ? clamp(cb.t / M.COMBO, 0, 1).toFixed(2) : 1})`; }
        const bEl = q('[data-bal]'), tip = me.mode === 'grind' || me.mode === 'manual'; bEl.classList.toggle('on', tip); if (tip) { bEl.firstElementChild.style.transform = `translateX(${(clamp(me.bal, -1, 1) * 100).toFixed(0)}%)`; bEl.classList.toggle('warn', Math.abs(me.bal) > 0.62); }
        if (callT && now - callT > 1100) { callEl.classList.remove('on'); callT = 0; }
        if (run.go) post(now);
        if (sights) { sights.tick(now / 1000, px, py); sights.unnamed(); /* the map and the line under the street's name say what is near */ } if (chart) chart.tick(me, now);
        { let is = null, best = Infinity; for (const p of spots) { const ask = p.kind !== window.FBFolk || Boolean(tale && tale.offer(p.person.id)); if (p.done && (o.free || p.kind === window.FBFolk || p.kind === window.FBBar) && Math.hypot(px - p.at.x, py - p.at.y) > 38) p.done = false; /* gone away and come back: asked again */ p.view.idle(dt, Math.hypot(px - p.at.x, py - p.at.y), now / 1000, p.done || !ask, tale && p.person && tale.joined(p.person.id)); const to = Math.hypot(px - p.at.x, py - p.at.y) - (p.at.hu || 1); if (run.go && !run.over && !p.done && ask && p.view.ready && to < (p.kind === window.FBFolk ? 14 : 17) && to < best) { best = to; is = p; } }
          if (ride && ride.on) is = null; if (is !== near) { near = is; q('[data-hop]').hidden = !is || Boolean(hopping); if (is) { const talk = is.kind === window.FBFolk; q('[data-hop]').firstElementChild.textContent = talk ? 'Talk to ' + is.person.name : is.kind === window.FBBar ? 'Go in' : 'Hop off'; q('[data-what]').textContent = (talk ? is.person.role : is.kind === window.FBBar ? is.def.name : is.kind.name) + ', on the ' + (tx * (is.at.y - py) - ty * (is.at.x - px) < 0 ? 'right' : 'left'); buzz(12); } }
          if (ride) { // a car she could get into, or the one she is in
            const c = !ride.on && !near && run.go && !hopping ? ride.near(me) : null, text = ride.on ? (ride.can ? 'out' : '') : c ? 'in' + c.i : ''; nearCar = c || (hopping === 'car' ? nearCar : null); if (text !== rideSays || (near && rideSays)) { rideSays = near ? '' : text; if (!near) { q('[data-hop]').hidden = !text; if (text) { q('[data-hop]').firstElementChild.textContent = c ? 'Get in' : 'Get out'; q('[data-what]').textContent = c ? 'The ' + ride.called(c) : 'And back on the board'; if (c) buzz(8); } } }
            const at = ride.on ? ride.phase : ''; if (at !== hud.dataset.ride) { hud.dataset.ride = at; q('[data-view]').hidden = at !== 'drive'; pads.mode(at === 'drive'); if (at === 'drive') { pads.label('j', 'Gas'); pads.label('t', 'Brake'); pads.label('e', 'Hand brake'); pads.wind('1'); } }
            if (hopping === 'car' && nearCar && (me.mode === 'ride' || me.mode === 'manual')) { hopping = false; const c2 = nearCar; nearCar = null; ride.enter(c2); } else if (hopping === 'car' && (!nearCar || me.mode === 'bail')) hopping = false; }
          if (hopping === true && !run.over && (me.mode === 'ride' || me.mode === 'manual')) { hopping = 'off'; stepOff(); } }
        const street = track.street(p.i); if (street !== run.street) { run.street = street; q('[data-street]').textContent = street; }
        let sight = ''; if (sights) { let best = Infinity; for (const m of sights.marks) { if (!m.call) continue; const dd = Math.hypot(m.x - px, m.y - py), rank = dd / m.call + (m.minor ? 1 : 0); if (dd < m.call && rank < best) { best = rank; sight = m.name; } } }
        if (sight !== run.sight) { run.sight = sight; const el = q('[data-sight]'); if (sight) el.textContent = sight; el.parentNode.classList.toggle('sight', Boolean(sight)); }
        if (run.over && !run.done) { run.done = true; setTimeout(() => { if (race?.run === run) finishSkate(run); }, 900); }
      };
      raf = requestAnimationFrame(frame);
    }
    async function finishSkate(run) {
      const c = run.c, place = c.city || c.id, score = run.score, target = run.course.target, win = !run.free && score >= target, ms = Math.round(run.clock), num = v => Math.round(v).toLocaleString('en-US');
      prog.skate ||= {}; const was = prog.skate[place], record = !was || score > was.best; if (!run.free) prog.skate[place] = { best: Math.max(score, was ? was.best : 0), win: win || Boolean(was && was.win) }; save();
      buzz(win ? [60, 40, 120] : 40); if (audio) { audio.quiet(); audio.beep(win ? 1040 : 300, 0.5); }
      const out = win ? await call('/finish', { run: run.token, city: place, mode: 'skate', score, timeMs: ms }) : null;
      if (out && !out.error) { takeProgress(out.progress); if (out.receipt && !signedIn) { prog.receipts = [...prog.receipts.filter(r => r.city !== 'skate-' + place), { city: 'skate-' + place, receipt: out.receipt }]; save(); } }
      const got = out && out.reward, medal = run.free ? '' : score >= target * 2 ? 'Gold' : win ? 'Silver' : score >= target / 2 ? 'Bronze' : '';
      const el = show($(`<section class="fbr-screen fbr-won ${win ? '' : 'lost'}"><p class="fbr-mono">${c.name} · ${run.course.name} · ${fmt(ms)}</p><h2 class="fbr-big fbr-pts">${num(score)}</h2>
        <p class="fbr-lede">${win ? `${medal}. ${num(target)} was the score to beat${record ? ', and this is your best run' : ''}.` : `${medal ? medal + '. ' : ''}${run.free ? `A free skate, with no clock. ${num(target)} in a two-minute run wins the code.` : `${num(target)} wins the code. Link your tricks: press Grind as you come out of a flip, and hold Manual from one thing to the next.`}`}</p>
        <p class="fbr-mono fbr-foot">${run.tricks} tricks · best combo ${num(run.best)} · ${run.bails} bail${run.bails === 1 ? '' : 's'}${window.FBFalls ? ` · ${Object.keys(prog.falls || {}).filter(k => window.FBFalls.KINDS[k]).length} of ${Object.keys(window.FBFalls.KINDS).length} crashes found` : ''}</p>
        ${(() => { const t = story(); if (!t) return ''; const next = t.of(place).filter(p => t.step(p.id)).sort((x, y) => t.state(y.id).step - t.state(x.id).step)[0], n = t.crew().length; return `<p class="fbr-next"><b>Crew ${n} of ${t.CAST.length}</b> ${next ? `<span>${next.name} ${t.state(next.id).on ? 'is still waiting: ' + t.step(next.id).task.toLowerCase() : 'has something for you. ' + next.where}</span>` : '<span>Everybody here has joined</span>'}</p>`; })()}
        ${got ? `<button class="fbr-reward" data-reward><span class="fbr-mono">You won · ${got.percent}% off</span><b>${got.code}</b><span>Tap to use it</span></button>`
          : win && !signedIn ? `<a class="fbr-reward" href="${signIn()}"><span class="fbr-mono">10% off is waiting</span><b>Sign in to get your code</b><span>Your run is saved on this device</span></a>`
          : win && out && out.error ? `<p class="fbr-mono fbr-foot">Your run is saved. The code could not be made just now: open the game again later.</p>` : ''}
        <div class="fbr-row"><button class="fbr-btn fbr-go" data-again>Skate again</button><button class="fbr-btn fbr-ghost" data-home>Home</button></div></section>`));
      const b = s => el.querySelector(s); b('[data-again]').onclick = () => startSkate(c, { free: run.free }); b('[data-home]').onclick = () => home(c.city ? 'skate-' + c.city : 'skate'); if (b('[data-reward]') && got) b('[data-reward]').onclick = () => reward(got);
    }
    // A browser can take a page's picture away (the graphics chip is overloaded, or short of memory: a laptop with many tabs open). The race waits,
    // says so, and carries on when the picture is back; from then on, and for the next week, the game asks less of that device. If the picture
    // is not back in a few seconds the player can start again on a fresh canvas.
    let veil = null, veilAt = 0;
    // How often this browser gives a frame when there is little to draw: about 17 ms, or 33 in Low Power Mode, which is not to be taken for a slow phone.
    // Counted on the menu and while a run loads, never during one.
    const beats = []; let beat = 0; const count = now => { if (!race) { const d = now - beat; if (beat && d > 4 && d < 120) { beats.push(d); if (beats.length > 80) beats.shift(); } beat = now; } else beat = 0; requestAnimationFrame(count); }; requestAnimationFrame(count);
    const pulse = () => (beats.length < 24 ? 0 : [...beats].sort((a, b) => a - b)[Math.floor(beats.length * 0.2)]);
    const easier = kind => { const lv = [store.get('fbrace.lighter', null), kind ? store.get('fbrace.lighter-' + kind, null) : null].filter(e => e && Date.now() - e.at < 7 * 864e5).map(e => e.level); return lv.length ? Math.min(...lv) : null; };
    // A phone short of memory does more than take the picture away: it closes the whole page and loads it afresh, with nothing said, and the player who
    // chose a city is back on the home screen at another one. So what is being played is written down while it is, and crossed out when it is left
    // or the page goes out of sight. A page that begins with a note still there was closed under the player: it opens where they were, says so,
    // and that kind of run is drawn more simply on this device for a week.
    let noted = null; const NOTE = 'fbrace.playing', begun = (page, kind) => { noted = page ? { page, kind, at: Date.now() } : null; store.set(NOTE, noted); };
    window.addEventListener('pagehide', () => store.set(NOTE, null)); window.addEventListener('pageshow', () => { if (noted) store.set(NOTE, noted); });
    document.addEventListener('visibilitychange', () => { if (noted) store.set(NOTE, document.hidden ? null : noted); });
    const closed = () => { const n = store.get(NOTE, null); store.set(NOTE, null); const go = reopen(n, n && easier(n.kind)); if (go) store.set('fbrace.lighter-' + go.kind, { level: go.level, at: Date.now() }); return go; };
    function noPicture(look, again) {
      if (!look || !look.lost) { if (veil) { veil.remove(); veil = null; } return false; }
      if (!veil) { veilAt = performance.now(); store.set('fbrace.lighter', { level: Math.max(0, Math.min(look.level, easier() ?? 9)), at: Date.now() }); veil = $(`<div class="fbr-veil" role="status"><p>Bringing the picture back</p><button class="fbr-btn fbr-go" data-fresh hidden>Start again</button></div>`); ui.append(veil); veil.querySelector('[data-fresh]').onclick = () => { stopRace(); again(); }; }
      if (audio) audio.quiet(); if (performance.now() - veilAt > 4000) { veil.querySelector('p').textContent = 'Your browser stopped the picture'; veil.querySelector('[data-fresh]').hidden = false; }
      return true;
    }
    function stopRace() { begun(null); const gone = race && race.look && race.look.lost; if (veil) { veil.remove(); veil = null; } if (race) { race.stop(); race = null; } if (gone) { const old = stage.querySelector('.fbr-gl'); old.replaceWith(old.cloneNode()); } stage.querySelector('.fbr-gl').style.display = 'none'; stage.querySelector('.fbr-map').style.display = 'none'; }

    function drawMini(g, track, cars, marks) {
      const W = 220, P = track.P; if (!track.box) { const xs = P.map(p => p.x), ys = P.map(p => p.y); track.box = { cx: (Math.max(...xs) + Math.min(...xs)) / 2, cy: (Math.max(...ys) + Math.min(...ys)) / 2, s: (W - 36) / Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) }; }
      const { cx, cy, s } = track.box, X = x => W / 2 + (x - cx) * s, Y = y => W / 2 - (y - cy) * s;
      g.clearRect(0, 0, W, W); g.lineJoin = 'round'; g.beginPath(); for (let i = 0; i <= track.n; i += 2) { const p = P[i % track.n]; i ? g.lineTo(X(p.x), Y(p.y)) : g.moveTo(X(p.x), Y(p.y)); } g.closePath();
      g.strokeStyle = 'rgba(255,255,255,.95)'; g.lineWidth = 9; g.stroke(); g.strokeStyle = '#141416'; g.lineWidth = 5; g.stroke();
      if (marks) for (const m of marks) { if (!m.call || m.minor) continue; const x = X(m.x), y = Y(m.y); if (x < 4 || y < 4 || x > W - 4 || y > W - 4) continue; g.fillStyle = '#f6c343'; g.strokeStyle = '#141416'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(x, y - 5); g.lineTo(x + 5, y); g.lineTo(x, y + 5); g.lineTo(x - 5, y); g.closePath(); g.fill(); g.stroke(); }
      for (const k of cars) { g.beginPath(); g.arc(X(k.x), Y(k.y), k.me ? 8 : 5.5, 0, 6.3); g.fillStyle = k.me ? '#C1121F' : '#fff'; g.fill(); g.lineWidth = 2; g.strokeStyle = '#141416'; g.stroke(); }
    }

    async function finish(run, pos, ms) {
      const c = run.c, podium = pos <= 3, first = !won(c.id), car = CARS[c.id]; buzz(podium ? [60, 40, 120] : 40); if (audio) { audio.quiet(); audio.beep(podium ? 1040 : 300, 0.5); }
      const prize = pos === 1 && prog.wins[c.id]?.pos !== 1 ? Object.values(CARS).find(x => x.first === c.id) : null; // winning outright gives another car
      if (podium) { const was = prog.wins[c.id]; prog.wins[c.id] = { bestMs: Math.min(was ? was.bestMs : Infinity, Math.round(ms)), pos: Math.min(was ? was.pos || 9 : 9, pos) }; save(); }
      const out = podium ? await call('/finish', { run: run.token, city: c.id, timeMs: Math.round(ms), position: pos }) : null;
      if (out && !out.error) { takeProgress(out.progress); if (out.receipt && !signedIn) { prog.receipts = [...prog.receipts.filter(r => r.city !== c.id), { city: c.id, receipt: out.receipt }]; save(); } }
      const got = out && out.reward, all = ORDER.every(won), nextId = ORDER[ORDER.indexOf(c.id) + 1];
      const el = show($(`<section class="fbr-screen fbr-won ${podium ? '' : 'lost'}"><p class="fbr-mono">${c.name} · ${fmt(ms)}</p><h2 class="fbr-big">P${pos}</h2>
        <p class="fbr-lede">${podium ? (first ? `Podium. You unlocked the <b>${car.name}</b>${nextId ? ` and <b>${circuits.find(x => x.id === nextId).name}</b>` : ''}.` : prize ? '' : 'Podium again. Your best time is kept.') + (prize ? ` First place: the <b>${prize.name}</b> is yours too.` : '') : 'Off the podium. Brake where the line turns red, and get on the power early.'}</p>
        ${got ? `<button class="fbr-reward" data-reward><span class="fbr-mono">You won · ${got.percent}% off</span><b>${got.code}</b><span>Tap to use it</span></button>`
          : podium && !signedIn ? `<a class="fbr-reward" href="${signIn()}"><span class="fbr-mono">${all ? '20' : '10'}% off is waiting</span><b>Sign in to get your code</b><span>Your win is saved on this device</span></a>`
          : podium && out && out.error ? `<p class="fbr-mono fbr-foot">Your win is saved. The code could not be made just now: open the race again later.</p>` : ''}
        <div class="fbr-row">${podium && nextId ? '<button class="fbr-btn fbr-go" data-next>Next city</button>' : '<button class="fbr-btn fbr-go" data-again>Race again</button>'}<button class="fbr-btn fbr-ghost" data-home>Home</button>${run.film ? '<button class="fbr-btn fbr-ghost" data-watch>Watch replay</button>' : ''}</div></section>`));
      // the replay runs behind the result (the panel is glass over it); Watch replay clears the panel away, and a tap brings it back
      if (run.film) { el.classList.add('fbr-glass'); el.querySelector('[data-watch]').onclick = e => { e.stopPropagation(); el.classList.add('watch'); }; el.addEventListener('click', () => el.classList.remove('watch')); }
      const b = s => el.querySelector(s); if (b('[data-next]')) b('[data-next]').onclick = () => home(nextId); if (b('[data-again]')) b('[data-again]').onclick = () => startRace(c); b('[data-home]').onclick = home; if (b('[data-reward]') && got) b('[data-reward]').onclick = () => reward(got);
    }

    // ----- Google's script, fetched once (needs opts.mapsKey) -----
    let mapsUp = null;
    const loadMaps = () => mapsUp || (mapsUp = new Promise((ok, no) => { if (window.google?.maps?.importLibrary) return ok(window.google.maps); window.__fbrMaps = () => ok(window.google.maps); const s = document.createElement('script'); s.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(opts.mapsKey)}&v=weekly&loading=async&callback=__fbrMaps`; s.async = true; s.onerror = no; window.gm_authFailure = no; document.head.appendChild(s); setTimeout(no, 9000); }).catch(e => { mapsUp = null; throw e; }));
    // ----- The fly-in: Google's photographed 3D city, seen from the air before a skate run. From up there it is the real place; at
    // street level it is not sharp enough to skate in, so the run itself is on the street the game builds. The city is put up at once
    // (its pieces arrive while the street is being built), then the camera comes down the course to where the run starts, looking the
    // way the board will go, and the picture gives way to the game. Once a visit for each city; a tap skips it; without a Maps key, or
    // if the map does not come, the run just starts.
    const flown = {};
    function flyOver(c, track, course) {
      const S = window.FBSkate, el = $(`<div class="fbr-fly3d"></div>`), wait = ms => new Promise(ok => setTimeout(ok, ms)), ll = (m, alt = 0) => { const q = S.at(course, m), g = track.toLatLng(q.x, q.y); return { lat: g.lat, lng: g.lng, altitude: alt }; };
      const a = S.at(course, 40), bearing = (Math.atan2(a.tx, a.ty) * 180 / Math.PI + 360) % 360; // the way the run sets off, clockwise from north
      const high = { center: ll(course.length * 0.5), range: 1500, tilt: 52, heading: (bearing - 16 + 360) % 360 }, low = { center: ll(150), range: 340, tilt: 66, heading: bearing }; // it stops well above the roofs: lower than this the photographed city goes soft
      let map = null, up = false, gone = false; stage.append(el);
      const loaded = (async () => { const lib = await (await loadMaps()).importLibrary('maps3d'); if (gone) return;
        map = new lib.Map3DElement({ ...high, mode: (lib.MapMode && lib.MapMode.SATELLITE) || 'SATELLITE', defaultUIHidden: true }); el.append(map);
        await Promise.race([new Promise(ok => map.addEventListener('gmp-steadychange', e => { if (e.isSteady) ok(); })), new Promise((ok, no) => map.addEventListener('gmp-error', no)), wait(7000)]); up = true; el.classList.add('in'); })().catch(() => { up = false; });
      const away = () => { if (gone) return; gone = true; el.classList.add('out'); setTimeout(() => el.remove(), 800); };
      return { el, away,
        // the flight itself; resolves when the camera has arrived, the player has skipped it, or it could not be flown
        async go(skip) { await Promise.race([loaded, wait(opts.flyWait || 8000)]); if (!up || !map || gone) return false; flown[c.id] = true;
          // A phone that is still busy with the street it has just built would show the flight as a few jerks, or not at all. So the flight
          // waits for the picture to be running smoothly (or six seconds), and what ends it if Google never says it has landed is counted
          // in time the picture was really moving, not time on the clock.
          await new Promise(ok => { const t0 = performance.now(); let last = t0, good = 0; const tick = now => { good = now - last < 120 ? good + 1 : 0; last = now; if (good >= 6 || now - t0 > 6000 || gone) ok(); else requestAnimationFrame(tick); }; requestAnimationFrame(tick); });
          await new Promise(done => { let over = false, moving = 0, last = performance.now(); const fin = () => { if (over) return; over = true; try { map.stopCameraAnimation(); } catch (e) { /* not flying */ } done(); };
            const tick = now => { if (over) return; moving += Math.min(120, now - last); last = now; if (moving > 8200 || gone) fin(); else requestAnimationFrame(tick); };
            map.addEventListener('gmp-animationend', fin, { once: true }); if (skip) skip.onclick = fin; try { map.flyCameraTo({ endCamera: low, durationMillis: 6200 }); requestAnimationFrame(tick); } catch (e) { fin(); } });
          return true; } };
    }
    // ----- Google's 3D map: the cars are drawn into the map, and the map's camera follows the player -----
    async function loadMap(track) {
      await loadMaps(); if (!window.google.maps.WebGLOverlayView) await window.google.maps.importLibrary('maps');
      const el = stage.querySelector('.fbr-map'); el.style.display = 'block';
      const map = new google.maps.Map(el, { center: { lat: track.lat0, lng: track.lng0 }, zoom: 19, tilt: 67.5, heading: 0, mapId: opts.mapId || 'DEMO_MAP_ID', renderingType: google.maps.RenderingType?.VECTOR, disableDefaultUI: true, gestureHandling: 'none', keyboardShortcuts: false, clickableIcons: false, isFractionalZoomEnabled: true });
      await new Promise(ok => google.maps.event.addListenerOnce(map, 'tilesloaded', ok));
      const overlay = new google.maps.WebGLOverlayView(); let renderer = null, scene = null, camera = null, three = null;
      overlay.onContextRestored = ({ gl }) => { renderer = new three.WebGLRenderer({ canvas: gl.canvas, context: gl, ...gl.getContextAttributes() }); renderer.autoClear = false; };
      overlay.onContextLost = () => { renderer = null; };
      overlay.onDraw = ({ transformer }) => { if (!renderer || !scene) return; camera.projectionMatrix = new three.Matrix4().fromArray(transformer.fromLatLngAltitude({ lat: track.lat0, lng: track.lng0, altitude: 0 })); renderer.render(scene, camera); renderer.resetState(); };
      return { attach(s, c, t) { scene = s; camera = c; three = t; overlay.setMap(map); }, detach() { overlay.setMap(null); },
        follow(center, heading, v) { map.moveCamera({ center, heading, tilt: 67.5, zoom: 20 - Math.min(0.9, v / 90) }); overlay.requestRedraw(); } };
    }

    // ----- sound: the engine and the road are made in sound.js, the radio is radio.js; both play through one mixer, begun by the tap that starts a race -----
    let mixer = null, radio = null;
    const wake = () => { if (sound === false) return null; try { mixer = mixer || new (window.AudioContext || window.webkitAudioContext)(); if (mixer.state === 'suspended') mixer.resume(); } catch { mixer = null; } return mixer; };
    const makeAudio = kind => { if (audio) audio.close(); try { return sound !== false && wake() && window.FBSound ? window.FBSound.create(mixer, { kind, on: () => sound !== false }) : null; } catch { return null; } };
    // the radio says what it is playing on its button in the race: the station always, the track for a few seconds
    let told = 0; const radioSays = () => { const b = ui.querySelector('[data-radio]'); if (!b || !radio) return; const at = radio.station, t = radio.track; b.querySelector('b').textContent = at ? at.name : 'Radio off'; b.querySelector('span').textContent = at && t ? `${t[1]} · ${t[2]}` : ''; b.classList.add('full'); clearTimeout(told); told = setTimeout(() => b.classList.remove('full'), 5200); };
    const radioButton = () => { const b = ui.querySelector('[data-radio]'); if (!b) return; if (!radio || sound === false) return b.remove(); b.onclick = e => { e.stopPropagation(); radio.tune(); buzz(8); b.blur(); }; radioSays(); };
    const RADIO = '<button class="fbr-radio" data-radio aria-label="Radio: change the station"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/></svg><b></b><span></span></button>';
    document.addEventListener('visibilitychange', () => { if (!mixer) return; if (document.hidden) { mixer.suspend(); if (radio && race) { radio.pause(); } } else { mixer.resume(); if (radio && race) radio.play(); } });

    // ----- begin: the circuits, then what the hub knows about this player (and any wins waiting to be claimed) -----
    (async () => {
      show($(`<section class="fbr-screen fbr-load"><p class="fbr-mono">City Circuit</p><div class="fbr-spin"></div></section>`));
      try { const page = window.FBHome ? null : Promise.all([load(assets + '/home.js'), load(assets + '/radio.js').catch(() => {}), load(assets + '/story.js').catch(() => {}), load(assets + '/missions.js').catch(() => {}), load(assets + '/feel.js').catch(() => {}), load(assets + '/garage.js').catch(() => {})]); const doc = opts.circuits ? { circuits: opts.circuits } : await (await fetch(assets + '/circuits.json')).json(); circuits = doc.circuits; runs = doc.runs || []; await page; H = menu(); } catch { return show($(`<section class="fbr-screen fbr-load"><p class="fbr-lede">The circuits could not load. Check your connection and try again.</p></section>`)); }
      const s = await call('/session', { receipts: signedIn ? prog.receipts.map(r => r.receipt) : [] });
      if (s && !s.error) { signedIn = Boolean(s.signedIn); takeProgress(s.progress); if (signedIn && prog.receipts.length) { prog.receipts = []; save(); } }
      const n = closed(); home(n ? n.page : undefined, n ? 'Your browser closed the game while it was busy. It will load lighter this time.' : undefined);
    })();
    return { home, destroy() { stopRace(); root.innerHTML = ''; }, get run() { return race ? race.run : null; } }; // run: the race in progress (the journeys drive it)
  }
  window.FBRace = { pedals, cornering, hurt, knock, pullOf, reopen, classOf, reach, bodyOf, FLEET, mount, signInLink, carried, inRain, CARS, ORDER, buildTrack, makeGrid, step, placeOf, overRoad };
})();
