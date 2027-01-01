/* City Circuit: the Future Basics store (docs/race.md, "The store").
 *
 * One beside each skate run, open to the street: white walls, a concrete floor, the wordmark over the front, a counter with an espresso
 * machine and somebody behind it. What hangs on the wall is what the real shop is selling today: the pictures, names, prices and sizes are
 * read from the shop's own public list of products as the run loads, so nothing here has to be kept up to date. Pick a size, put it in the
 * bag, and Check out opens the shop's real checkout with those things in it. An espresso at the counter is on the house.
 *
 * The room lights itself: everything in it glows a little in its own colour, as a bright shop does, so it reads the same at noon and at night.
 *
 *   FBStore.catalog(shop) → Promise<[{ id, handle, title, type, price, image, url, sizes: [{ id, name, price, left }] }]>     left: it can be bought
 *   FBStore.tidy(list) → the same, from the shop's own JSON (no browser: a test reads it)      FBStore.checkout(shop, bag, code) → the link
 *   FBStore.build(T, scene, place, { night, level, assets, name }) → { people(gltf, SK), stock(list), idle(dt, near, now, done), match(), stands(), hush(), ready }
 *   match() → { talk, store, frame(dt, camera), show(i), counter(), sip(done), end(), busy }
 */
(function () {
  'use strict';
  const HU = 5.2, HV = 3.7, TALL = 3.4, TAU = Math.PI * 2, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), lerp = (a, b, t) => a + (b - a) * t, ease = t => t * t * (3 - 2 * t);
  const BACK = [-4.3, -3.1, -1.9, -0.7, 0.5, 1.7], LEFT = [1.5, 2.7, 3.9], EYE = 1.56, FW = 0.88, FH = 1.10; // where the pictures hang: along the back wall, then down the left one; how high; and how large each is
  const COUNTER = { x: HU - 1.55, d0: 1.5, d1: 5.0, w: 0.72, h: 1.02 }, MACHINE = 2.25, KEEP = { x: HU - 0.62, d: 3.1 }; // the counter runs down the right wall; the machine stands on it; whoever keeps the shop stands behind it

  // ---------- what the shop sells (no browser in this half) ----------
  // Things that are not for a shopper in a game: memberships, services, gift cards, and anything marked for a client
  const NOT = /member|service|gift|deposit|sample|client|b2b|wholesale/i, money = v => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
  function tidy(list) {
    const out = []; for (const p of Array.isArray(list) ? list : []) {
      if (!p || !p.handle || !p.title || NOT.test(p.product_type || '') || NOT.test(p.handle) || (p.tags || []).some(t => NOT.test(String(t)))) continue; const im = (p.images || [])[0], vs = (p.variants || []).filter(v => v && v.id); if (!im || !im.src || !vs.length) continue;
      const one = vs.length === 1 && /default title/i.test(vs[0].title || ''), sizes = vs.map(v => ({ id: v.id, name: one ? 'One size' : String(v.title || ''), price: money(v.price), left: v.available !== false }));
      out.push({ id: p.id, handle: p.handle, title: String(p.title), type: String(p.product_type || ''), price: Math.min(...sizes.map(s => s.price)), image: im.src, wide: im.width && im.height ? im.width / im.height : 1, images: (p.images || []).filter(i => i && i.src).slice(0, 12).map(i => ({ src: i.src })), sizes, left: sizes.some(s => s.left) }); }
    return out.sort((a, b) => Number(b.left) - Number(a.left)); // what can be bought hangs first
  }
  const catalog = shop => fetch(`${shop}/products.json?limit=250`, { credentials: 'omit' }).then(r => (r.ok ? r.json() : { products: [] })).then(j => tidy(j.products).map(p => ({ ...p, url: `${shop}/products/${p.handle}` })));
  // The shop's own link for a cart: /cart/<variant>:<how many>,… goes straight to its checkout. A code won in the game comes off there.
  function checkout(shop, bag, code) { const n = new Map(); for (const b of bag || []) { const id = String(b.id).replace(/\D/g, ''); if (id) n.set(id, Math.min(9, (n.get(id) || 0) + Math.max(1, Math.round(b.n || 1)))); } if (!n.size) return ''; const q = ['attributes[From]=City+Circuit']; if (code && /^[\w-]{3,40}$/.test(code)) q.unshift('discount=' + encodeURIComponent(code)); return `${String(shop).replace(/\/$/, '')}/cart/${[...n].map(([id, k]) => `${id}:${k}`).join(',')}?${q.join('&')}`; }
  const sized = (url, w) => url + (url.includes('?') ? '&' : '?') + 'width=' + w; // the shop's picture server makes any size asked for
  const price = v => '$' + (Math.round(v * 100) % 100 ? v.toFixed(2) : String(Math.round(v)));
  // the pin over it, and its mark on the map: a carrier bag
  const face = g => { g.fillStyle = '#17171a'; g.fillRect(40, 48, 48, 50); g.lineWidth = 7; g.strokeStyle = '#17171a'; g.beginPath(); g.arc(64, 48, 15, Math.PI, 0); g.stroke(); g.fillStyle = '#f6c343'; g.fillRect(50, 66, 28, 6); };

  // ---------- the room ----------
  function build(T, scene, P, o = {}) {
    const X = window.FBPitch.tools, G = new T.Group(), out = -P.side, D = d => out * (-HV + d), glowK = o.night ? 0.5 : 0.2; G.userData.hill = 'own'; G.position.set(P.x, P.y, P.z); G.rotation.z = P.h; scene.add(G);
    // everything glows a little in its own colour: a shop lit from its ceiling, whatever the sky is doing
    const std = (c, x = {}) => new T.MeshStandardMaterial({ color: c, roughness: 0.8, emissive: c, emissiveIntensity: glowK, ...x }), add = (geo, m, x, y, z, to = G) => { const e = new T.Mesh(geo, m); e.position.set(x, y, z); e.castShadow = e.receiveShadow = true; to.add(e); return e; };
    const box = (l, w, h, m, x, d, z, to) => add(new T.BoxGeometry(l, w, h), m, x, D(d), z + h / 2, to), rod = (r, h, m, x, d, z, n = 12) => { const e = add(new T.CylinderGeometry(r, r, h, n), m, x, D(d), z + h / 2); e.rotation.x = Math.PI / 2; return e; };
    const white = std(0xe4e1da), floorM = std(0xa9a7a1, { roughness: 0.55 }), dark = std(0x17171a, { roughness: 0.5 }), wood = std(0xc9a77c, { roughness: 0.6 }), steel = std(0xb9bcc0, { metalness: 0.9, roughness: 0.28, emissiveIntensity: 0.12 }), lamp = new T.MeshBasicMaterial({ color: new T.Color(0xfff6e6).multiplyScalar(o.night ? 1.6 : 1.15) });
    // the shell: a floor down to the ground it stands on, three walls, a roof, and a band over the open front with the name on it
    const drop = Math.max(0.2, P.z - (P.low ?? P.z) + 0.1); box(2 * HU + 0.5, 2 * HV + 0.5, drop, floorM, 0, HV, -drop); box(2 * HU + 0.36, 0.18, TALL, white, 0, -0.09, 0); for (const s of [-1, 1]) box(0.18, 2 * HV, TALL, white, s * (HU + 0.09), HV, 0); box(2 * HU + 0.5, 2 * HV + 0.4, 0.16, white, 0, HV, TALL);
    box(2 * HU + 0.5, 0.22, 0.74, dark, 0, 2 * HV + 0.02, TALL - 0.74); for (const s of [-1, 1]) box(0.22, 0.22, TALL - 0.74, dark, s * (HU + 0.07), 2 * HV + 0.02, 0);
    const word = (w, h, fg, bg) => X.paint(T, X.canvas(w, h, g => { if (bg) { g.fillStyle = bg; g.fillRect(0, 0, w, h); } if (window.FBWord) window.FBWord.draw(g, w / 2, h / 2, w * 0.86, fg); else { g.fillStyle = fg; g.font = `600 ${h * 0.5}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('FUTURE BASICS', w / 2, h / 2); } }), {});
    const plane = (w, h, m, x, d, z, turn) => { const e = new T.Mesh(new T.PlaneGeometry(w, h), m); e.position.set(x, D(d), z); e.rotation.order = 'ZXY'; e.rotation.x = Math.PI / 2; e.rotation.z = turn; G.add(e); return e; }, toRoom = out > 0 ? Math.PI : 0, toStreet = toRoom; // a plane stood up faces away from the street until it is turned; the back wall's pictures and the name over the front both face the street
    plane(5.6, 0.50, new T.MeshBasicMaterial({ map: word(1024, 96, '#ffffff', '#17171a') }), 0, 2 * HV + 0.14, TALL - 0.37, toStreet); plane(3.4, 0.30, new T.MeshBasicMaterial({ map: word(768, 72, '#17171a', null), transparent: true }), -1.3, 0.012, 2.72, toRoom);
    for (const x of [-3.2, 0, 3.2]) for (const d of [1.9, 5.2]) box(1.5, 0.5, 0.03, lamp, x, d, TALL - 0.035); // the lights in the ceiling
    // the counter, and on it the machine: a steel box with two groups, a wand, and cups warming on top
    box(COUNTER.w, COUNTER.d1 - COUNTER.d0, COUNTER.h - 0.05, white, COUNTER.x, (COUNTER.d0 + COUNTER.d1) / 2, 0); box(COUNTER.w + 0.08, COUNTER.d1 - COUNTER.d0 + 0.08, 0.05, wood, COUNTER.x, (COUNTER.d0 + COUNTER.d1) / 2, COUNTER.h - 0.05);
    { const mx = COUNTER.x + 0.06, z = COUNTER.h; box(0.46, 0.62, 0.36, steel, mx, MACHINE, z + 0.06); box(0.50, 0.66, 0.05, dark, mx, MACHINE, z + 0.42); box(0.40, 0.58, 0.04, dark, mx, MACHINE, z); for (const s of [-1, 1]) { rod(0.034, 0.05, dark, mx + 0.27, MACHINE + s * 0.15, z + 0.22); box(0.14, 0.022, 0.018, dark, mx + 0.36, MACHINE + s * 0.15, z + 0.215); } rod(0.007, 0.20, steel, mx + 0.27, MACHINE + 0.36, z + 0.12); for (let i = 0; i < 4; i++) rod(0.033, 0.055, white, mx + 0.02 + (i % 2) * 0.10 - 0.05, MACHINE - 0.16 + Math.floor(i / 2) * 0.12, z + 0.47); box(0.16, 0.24, 0.22, dark, mx, MACHINE + 0.62, z); rod(0.05, 0.12, steel, mx, MACHINE + 0.62, z + 0.22, 14); }
    // a table of folded things, a rail of hanging ones, and a plinth
    box(1.9, 0.9, 0.06, wood, -0.6, 4.1, 0.74); for (const [x, d] of [[-1.45, 3.75], [0.25, 3.75], [-1.45, 4.45], [0.25, 4.45]]) box(0.06, 0.06, 0.74, dark, x, d, 0); for (const [i, c] of [0x17171a, 0xe9e6dc, 0x2f4a3c, 0x23365c, 0xc9bfa9].entries()) for (let k = 0; k < 3; k++) box(0.30, 0.26, 0.035, std(c, { roughness: 0.95 }), -1.32 + i * 0.36, 4.1 + (k % 2 ? 0.02 : -0.02), 0.80 + k * 0.037);
    box(1.9, 0.03, 0.03, steel, -3.6, 5.6, 1.66); for (const x of [-4.5, -2.7]) box(0.03, 0.03, 1.66, steel, x, 5.6, 0); for (const [i, c] of [0x17171a, 0x17171a, 0x2f4a3c, 0xe9e6dc, 0x23365c, 0x17171a, 0xc9bfa9, 0x8a1c20].entries()) box(0.045, 0.46, 0.78, std(c, { roughness: 0.95 }), -4.35 + i * 0.215, 5.6, 0.84);
    box(0.6, 0.6, 0.9, white, 2.2, 5.5, 0);
    const mark = X.marker(T, G, [0, D(2 * HV + 2.4)], face);
    // outside, on each side wall, an advert (ads.js) large enough to be read from along the street
    if (window.FBAds) for (const s of [-1, 1]) plane(4.4, 2.2, new T.MeshBasicMaterial({ map: window.FBAds.texture(T, 'wide', s > 0 ? 0 : 2, 0) }), s * (HU + 0.2), HV, 1.72, s * Math.PI / 2);

    // ---------- what hangs on the wall ----------
    // a picture and the card under it, for each of the first nine things the shop has. The pictures are fetched when she comes near
    const spots = [...BACK.map(x => ({ x, d: 0.02, turn: toRoom, nx: 0, nd: 1 })), ...LEFT.map(d => ({ x: -HU + 0.02, d, turn: Math.PI / 2, nx: 1, nd: 0 }))], hung = []; let list = [], fetched = false;
    const card = p => X.paint(T, X.canvas(512, 112, g => { g.fillStyle = '#f1efea'; g.fillRect(0, 0, 512, 112); g.fillStyle = '#17171a'; g.textBaseline = 'middle'; g.font = '600 34px system-ui, sans-serif'; let t = p.title; while (g.measureText(t).width > 480 && t.length > 6) t = t.slice(0, -2); g.fillText(t === p.title ? t : t + '…', 16, 36); g.font = '400 28px system-ui, sans-serif'; g.fillStyle = p.left ? '#17171a' : '#8a8a86'; g.fillText(p.left ? price(p.price) : 'Sold out', 16, 82); }), {});
    function stock(products) { list = (products || []).slice(0, spots.length); for (const h of hung) { G.remove(h.pic, h.tag, h.rim); } hung.length = 0;
      list.forEach((p, i) => { const s = spots[i], off = 0.012, rim = plane(FW + 0.06, FH + 0.06, dark, s.x + s.nx * off, s.d + s.nd * off, EYE, s.turn), pic = plane(FW, FH, new T.MeshBasicMaterial({ color: 0xdddad4 }), s.x + s.nx * off * 2, s.d + s.nd * off * 2, EYE, s.turn), tag = plane(FW, FW * 112 / 512, new T.MeshBasicMaterial({ map: card(p) }), s.x + s.nx * off * 2, s.d + s.nd * off * 2, EYE - FH / 2 - 0.16, s.turn); hung.push({ p, s, pic, tag, rim }); }); fetched = false; }
    // a picture fills its frame whatever its own shape is: the middle of it is shown
    const fit = (t, im) => { const a = im.width / im.height, want = FW / FH; if (a > want) { t.repeat.set(want / a, 1); t.offset.set((1 - want / a) / 2, 0); } else { t.repeat.set(1, a / want); t.offset.set(0, (1 - a / want) / 2); } };
    function hang() { if (fetched || !hung.length) return; fetched = true; const L = new T.TextureLoader(); L.setCrossOrigin('anonymous'); for (const h of hung) L.load(sized(h.p.image, (o.level ?? 2) > 1 ? 640 : 420), t => { t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4; fit(t, t.image); h.pic.material.map = t; h.pic.material.color.setHex(0xffffff); h.pic.material.needsUpdate = true; }, undefined, () => {}); }

    // ---------- the people ----------
    let me = null, keeper = null, t = 0, still = false; const faceRoom = Math.PI, cup = add(new T.CylinderGeometry(0.030, 0.022, 0.055, 14), std(0xf1efea), 0, 0, 0); cup.rotation.x = Math.PI / 2; cup.visible = false; cup.castShadow = false;
    const LEAN = s => { const w = 0.02 * Math.sin(s * 0.7); return { hip: [-0.05, w, 0.92], neck: [0.09, w * 0.6, 1.37], hL: [0.46, 0.28, COUNTER.h + 0.03], hR: [0.46, -0.28, COUNTER.h + 0.03], fL: [0.02, 0.15, 0.075], fR: [-0.10, -0.14, 0.075] }; };
    function people(gltf, SK) { const F = window.FBPlayer; if (me || !F) return; me = F.make(T, SK, gltf, {}, 1); G.add(me.root); me.root.visible = false; keeper = F.make(T, SK, gltf, F.kit(T, gltf, { shirt: 0xe9e6dc, shorts: 0x17171a, cap: 0x17171a }), 0.96); G.add(keeper.root); }
    const keep = (dt, x = {}) => keeper && keeper.update(dt, { x: KEEP.x, y: D(KEEP.d), z: 0, h: faceRoom, v: 0, act: 'posed', pose: LEAN(t), t: 1, look: 0, mood: 'warm', ...x });
    function idle(dt, near, now, done) { G.visible = near < 300; mark.show(!done, near, now); if (near < 70) hang(); if (!keeper || (near > 60 && still)) return; still = true; t = now; keep(dt, { look: Math.sin(now * 0.4) * 0.5 }); }

    // she is in the shop: in front of one of the pictures, or at the counter with a cup
    function match() {
      mark.show(false); hang(); if (me) me.root.visible = true; t = 0; let at = 0, doing = 'look', from = 0, then = null; const eye = new T.Vector3(), aim = new T.Vector3(), to = new T.Vector3(), p3 = new T.Vector3(), here = (x, d, z) => G.localToWorld(p3.set(x, D(d), z)); let set = false;
      const M = { talk: true, store: true, lens: null, get busy() { return doing === 'sip'; }, next() {}, skip() {},
        show(i) { at = clamp(i, 0, Math.max(0, hung.length - 1)); doing = 'look'; cup.visible = false; }, counter() { if (doing !== 'sip') doing = 'counter'; },
        sip(done) { doing = 'sip'; from = t; then = done; },
        frame(dt, camera) {
          t += dt; hang(); /* a list that came while she was inside is hung now */ const tall = camera.aspect < 1; let hx, hd, hh, act = 'idle', cx, cd, cz, lx, ld, lz, held = null, raise = 0, tip = 0;
          if (doing === 'look' && hung.length) { const s = hung[at].s, back = tall ? 2.75 : 2.3; hx = s.x + s.nx * 1.25 - s.nd * 0.62; hd = s.d + s.nd * 1.25 + s.nx * 0.62; hh = Math.atan2(D(s.d) - D(hd), s.x - hx); cx = s.x + s.nx * back + s.nd * 0.22; cd = s.d + s.nd * back - s.nx * 0.22; cz = 1.5; lx = s.x; ld = s.d; lz = EYE - (tall ? 0.62 : 0.12); /* on a phone the panel takes the lower half: the picture is held in the upper one */ }
          else { hx = COUNTER.x - 0.78; hd = MACHINE + 0.75; hh = 0; const k = doing === 'sip' ? clamp((t - from) / 4.2, 0, 1) : 0; act = doing === 'sip' ? 'sip' : 'idle'; if (doing === 'sip') { const up = ease(clamp(k / 0.26, 0, 1)) * (1 - ease(clamp((k - 0.74) / 0.26, 0, 1))); held = [lerp(0.30, 0.135, up), lerp(-0.17, -0.035, up), lerp(1.10, 1.485, up)]; raise = up; tip = clamp((k - 0.28) / 0.12, 0, 1) * (1 - clamp((k - 0.62) / 0.1, 0, 1)); } cx = COUNTER.x - (tall ? 3.3 : 2.9); cd = MACHINE + 2.0; cz = 1.55; lx = COUNTER.x - 0.2; ld = MACHINE + 0.55; lz = 1.22; if (doing === 'sip' && k >= 1) { doing = 'counter'; cup.visible = false; const f = then; then = null; if (f) f(); } }
          if (me) { me.update(dt, act === 'sip' ? { x: hx, y: D(hd), z: 0, h: hh, v: 0, act, t: raise, lift: raise, tip, cup: held } : { x: hx, y: D(hd), z: 0, h: hh, v: 0, act, t }); if (doing === 'sip') { cup.visible = true; me.root.updateMatrixWorld(true); me.root.localToWorld(p3.set(held[0], held[1], held[2])); G.worldToLocal(p3); cup.position.copy(p3); cup.rotation.y = -tip * 1.1; } }
          keep(dt, { look: doing === 'look' ? -0.5 : 0.1 }); here(cx, cd, cz); to.copy(p3); here(lx, ld, lz); if (!set) { eye.copy(to); aim.copy(p3); set = true; } else { const k = 1 - Math.exp(-4.2 * dt); eye.lerp(to, k); aim.lerp(p3, k); }
          camera.near = 0.2; camera.position.copy(eye); camera.up.set(0, 0, 1); camera.lookAt(aim); camera.fov = lerp(camera.fov, tall ? 62 : 46, 1 - Math.exp(-5 * dt)); camera.updateProjectionMatrix(); },
        end() { if (me) me.root.visible = false; cup.visible = false; } };
      return M;
    }
    return { people, stock, idle, match, stands: () => [], hush() {}, ready: true, get list() { return list; } };
  }

  window.FBStore = { size: [HU + 0.3, HV + 0.3], name: 'the Future Basics store', them: '#17171a', build, face, tidy, catalog, checkout, price, sized };
})();
