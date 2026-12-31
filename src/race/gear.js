/* City Circuit: the two things people wear and stand on that are seen close up (docs/race.md, "The driver and the board").
 *
 *   FBGear.lid(T, { base, flash, trim, peak, plain }) → a full-face helmet: one shell with a chin bar, an eyeport with its seal, a wrapped
 *       visor on two pivots, the maker's strip along the top of it, vents, and a small lip at the back. About 0.29 m high, looking along x, z up,
 *       its middle at the wearer's eyes. Every mark on it is ours.
 *   FBGear.board(T, { art }) → a street deck: seven plies, pressed with a dish across it and a kick at each end, round at the nose and tail, grip on
 *       top and the graphic beneath, with trucks, bolts, bushings and round-edged wheels. x along it, z up, its wheels on z = 0.
 *   FBGear.loosen(T, mesh) → a figure's clothes, eased off the body
 *   FBGear.cloth(T, mesh) → those clothes as cloth: creases where a body bends, deeper the more it is bent, and an edge that the wind gets under.
 *       → { set({ wind, left, right, t }) }: how hard it blows (0 to 1), how far each knee is bent (0 to 1), and the time
 */
(function () {
  'use strict';
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), lerp = (a, b, t) => a + (b - a) * t, css = c => '#' + c.toString(16).padStart(6, '0'), rgb = c => [c >> 16 & 255, c >> 8 & 255, c & 255];
  const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

  // ---------- the helmet ----------
  // the shell, in slices from the collar to the crown: [height, how far forward, how far back, half width]
  const SHELL = [[-0.142, 0.100, 0.070, 0.086], [-0.128, 0.138, 0.098, 0.104], [-0.098, 0.163, 0.120, 0.118], [-0.060, 0.166, 0.137, 0.126], [-0.018, 0.158, 0.146, 0.130], [0.024, 0.146, 0.149, 0.130], [0.064, 0.126, 0.142, 0.123], [0.098, 0.096, 0.121, 0.105], [0.124, 0.060, 0.086, 0.076], [0.140, 0.026, 0.046, 0.041], [0.146, 0.001, 0.002, 0.002]], LOW = SHELL[0][0], TOP = SHELL[SHELL.length - 1][0];
  const cr = (a, b, c, d, t) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
  const slice = f => { const n = SHELL.length - 1, i = Math.min(n - 1, Math.floor(f * n)), t = f * n - i, q = [SHELL[Math.max(0, i - 1)], SHELL[i], SHELL[i + 1], SHELL[Math.min(n, i + 2)]]; return [0, 1, 2, 3].map(k => cr(q[0][k], q[1][k], q[2][k], q[3][k], t)); };
  const share = z => { let a = 0, b = 1; for (let i = 0; i < 18; i++) { const m = (a + b) / 2; if (slice(m)[0] < z) a = m; else b = m; } return (a + b) / 2; }; // which slice is at a height
  // round: 0 in front, on to the wearer's left; off: how far out from the shell
  const at = (s, round, off = 0) => { const c = Math.cos(round), n = Math.sin(round), p = 0.90; return [(c >= 0 ? s[1] + off : s[2] + off) * Math.sign(c) * Math.pow(Math.abs(c), p), (s[3] + off) * Math.sign(n) * Math.pow(Math.abs(n), p), s[0]]; };

  function lid(T, o = {}) {
    const base = o.base ?? 0xf4efe4, flash = o.flash ?? 0xc1121f, trim = o.trim ?? 0x141416, plain = Boolean(o.plain), G = new T.Group(), N = plain ? 24 : 56, M = plain ? 14 : 34;
    const put = (geo, mat) => { const m = new T.Mesh(geo, mat); m.castShadow = true; m.userData.whole = Boolean(mat.map); G.add(m); return m; }; // whole: painted from a picture, so left alone when a car's parts are fused (cars.js)
    const skin = (rows, cols, where) => { const pos = [], uv = [], idx = []; for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) { const u = i / cols, v = j / rows; pos.push(...where(u, v)); uv.push(u, v); } for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) { const a = j * (cols + 1) + i; idx.push(a, a + 1, a + cols + 1, a + 1, a + cols + 2, a + cols + 1); } const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); return g; };
    // the paint: worked out point by point on the shell, so a stripe over the crown stays a stripe
    const W = plain ? 256 : 768, H = plain ? 128 : 384, c = canvas(W, H), g = c.getContext('2d'), im = g.createImageData(W, H), d = im.data, B = rgb(base), F = rgb(flash), K = rgb(trim), mix = (a, b, t) => a.map((q, i) => q + (b[i] - q) * t), edge = v => clamp(v / 0.0016 + 0.5, 0, 1);
    for (let j = 0; j < H; j++) { const s = slice(1 - (j + 0.5) / H); for (let i = 0; i < W; i++) { const [x, y, z] = at(s, (i + 0.5) / W * Math.PI * 2 - Math.PI), side = Math.abs(y), k = (j * W + i) * 4; let q = B;
      q = mix(q, F, edge(0.036 - side) * edge(z - 0.03)); q = mix(q, K, edge(0.0045 - Math.abs(side - 0.0425)) * edge(z - 0.03)); // over the crown
      const sweep = -0.056 - 0.42 * x + 0.30 * (Math.sqrt((x + 0.02) ** 2 + 0.0016) - 0.04); q = mix(q, F, edge(sweep - z) * edge(z + 0.121)); q = mix(q, K, edge(0.0035 - Math.abs(z - sweep - 0.007))); // round the jaw, rising to the back
      q = mix(q, K, edge(-0.121 - z)); // the collar
      if (x > 0.1 && z > -0.103 && z < -0.071 && side < 0.05 && Math.abs((side + 0.009) % 0.018 - 0.009) > 0.003) q = mix(q, K, 0.94); // the mouth vents
      d[k] = q[0]; d[k + 1] = q[1]; d[k + 2] = q[2]; d[k + 3] = 255; } }
    g.putImageData(im, 0, 0); const row = z => (1 - share(z)) * H; if (!plain && window.FBWord) for (const u of [0.235, 0.765]) window.FBWord.draw(g, u * W, row(-0.086), W * 0.135, css(base));
    const art = new T.CanvasTexture(c); art.colorSpace = T.SRGBColorSpace; art.anisotropy = 8;
    put(skin(M, N, (u, v) => at(slice(v), u * Math.PI * 2 - Math.PI)), new T.MeshPhysicalMaterial({ map: art, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.08, envMapIntensity: 0.8, side: T.DoubleSide }));
    // the eyeport: a strip round the front of the shell, tall in the middle and rounded off at the pivots
    const REACH = 1.72, port = (more, off) => skin(plain ? 5 : 12, plain ? 20 : 48, (u, v) => { const r = (u * 2 - 1) * (REACH + more * 7), t = Math.abs(u * 2 - 1), end = Math.sqrt(Math.max(0, 1 - Math.pow(t, 7))), top = lerp(0.068, 0.045, t * t) + more, low = lerp(-0.030, -0.002, t * t) - more, mid = (top + low) / 2, z = mid + (top - low) / 2 * (v * 2 - 1) * end; return at(slice(share(z)), r, off); });
    put(port(0.0055, 0.0012), new T.MeshStandardMaterial({ color: 0x0b0b0d, roughness: 0.75, side: T.DoubleSide }));
    put(port(0, 0.0042), new T.MeshPhysicalMaterial({ color: 0x1a2130, metalness: 0.92, roughness: 0.07, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 1.7, side: T.DoubleSide }));
    if (plain) return G;
    { const s = canvas(1024, 64), x = s.getContext('2d'); x.fillStyle = css(flash); x.fillRect(0, 0, 1024, 64); if (window.FBWord) window.FBWord.draw(x, 512, 33, 420, css(base)); const t = new T.CanvasTexture(s); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8;
      put(skin(3, 40, (u, v) => { const r = (u * 2 - 1) * 1.22, q = Math.abs(r) / REACH, top = lerp(0.068, 0.045, q * q); return at(slice(share(top - 0.0165 * (1 - v) * Math.sqrt(Math.max(0, 1 - Math.pow(Math.abs(u * 2 - 1), 6))))), r, 0.0052); }), new T.MeshStandardMaterial({ map: t, roughness: 0.35, side: T.DoubleSide })); } // the strip that keeps the sun out
    const dark = new T.MeshStandardMaterial({ color: 0x17181b, roughness: 0.45, metalness: 0.4, side: T.DoubleSide });
    for (const s of [-1, 1]) { const p = at(slice(share(0.021)), s * 1.60, 0.004), m = put(new T.CylinderGeometry(0.0165, 0.0185, 0.008, 22), dark); m.position.set(...p); const b = put(new T.CylinderGeometry(0.006, 0.006, 0.011, 10), new T.MeshStandardMaterial({ color: 0xb9bec4, roughness: 0.3, metalness: 0.9 })); b.position.set(...p); } // the pivots
    put(skin(4, 24, (u, v) => { const r = Math.PI + (u * 2 - 1) * 0.92, e = 1 - Math.pow(Math.abs(u * 2 - 1), 2.4); return at(slice(share(lerp(0.092 - 0.042 * Math.sqrt(Math.max(0, e)), 0.092, v))), r, 0.0008 + 0.0165 * e * Math.pow(1 - v, 1.6)); }), dark); // the lip that keeps it steady at speed
    if (o.peak) put(skin(6, 26, (u, v) => { const t = u * 2 - 1, r = t * 0.95, p = at(slice(share(lerp(0.104, 0.080, t * t))), r, 0.004); return [p[0] + v * (0.118 - 0.050 * t * t * t * t), p[1] * (1 + v * 0.04 - v * v * 0.10 * t * t), p[2] + v * (0.020 - 0.006 * v)]; }), new T.MeshStandardMaterial({ color: flash, roughness: 0.4, side: T.DoubleSide }));
    return G;
  }

  // ---------- the board ----------
  const LONG = 0.412, WIDE = 0.1045, PLY = 0.0115, HIGH = 0.1155;
  const half = x => { const a = Math.abs(x), t = clamp((a - 0.275) / (LONG - 0.275), 0, 1); return WIDE * (a < 0.275 ? 1 - 0.02 * (a / 0.275) ** 2 : 0.98 * Math.pow(Math.max(0, 1 - Math.pow(t, 2.5)), 0.5)); }; // straight along the middle, round at the ends
  const lift = x => { const t = clamp((Math.abs(x) - 0.245) / (LONG - 0.245), 0, 1); return 0.047 * Math.pow(t, 1.55); }; // the kick, bent and not folded
  const dish = (x, t) => 0.0075 * t * t * (1 - clamp((Math.abs(x) - 0.20) / 0.16, 0, 1) * 0.75);

  function board(T, o = {}) {
    const G = new T.Group(), n = 72, m = 12, cast = q => { q.castShadow = true; q.frustumCulled = false; G.add(q); return q; }, X = Array.from({ length: n + 1 }, (_, i) => -LONG * Math.cos(i / n * Math.PI)), top = (x, t) => HIGH + lift(x) + dish(x, t);
    const face = (up, mat) => { const pos = [], uv = [], idx = []; for (const x of X) for (let j = 0; j <= m; j++) { const t = j / m * 2 - 1; pos.push(x, half(x) * t, top(x, t) - (up ? 0 : PLY)); up ? uv.push(x * 4, half(x) * t * 4) : uv.push(0.5 - x / (LONG * 2), 0.5 + half(x) * t / (WIDE * 2)); } for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const a = i * (m + 1) + j, b = a + m + 1; up ? idx.push(a, b, a + 1, b, b + 1, a + 1) : idx.push(a, a + 1, b, b, a + 1, b + 1); } const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); return cast(new T.Mesh(g, mat)); };
    // the grip: black, with a glint of grit in it
    const grit = canvas(256, 256), gx = grit.getContext('2d'); { const im = gx.createImageData(256, 256); let s = 77; for (let i = 0; i < im.data.length; i += 4) { s = (s * 16807) % 2147483647; const r = s / 2147483647, v = r > 0.985 ? 96 : 17 + r * 20; im.data[i] = im.data[i + 1] = v; im.data[i + 2] = v + 2; im.data[i + 3] = 255; } gx.putImageData(im, 0, 0); }
    const tape = new T.CanvasTexture(grit); tape.colorSpace = T.SRGBColorSpace; tape.wrapS = tape.wrapT = T.RepeatWrapping; tape.anisotropy = 8; face(true, new T.MeshStandardMaterial({ map: tape, roughness: 0.96 }));
    // the graphic
    const pic = canvas(1536, 392), g = pic.getContext('2d'); g.fillStyle = '#c1121f'; g.fillRect(0, 0, 1536, 392); g.fillStyle = '#a50e19'; for (let i = 0; i < 9; i++) { g.beginPath(); g.moveTo(-60 + i * 190, 392); g.lineTo(20 + i * 190, 392); g.lineTo(150 + i * 190, 0); g.lineTo(70 + i * 190, 0); g.fill(); } if (window.FBWord) window.FBWord.draw(g, 768, 196, 540, '#f6f1e6'); g.strokeStyle = '#f6f1e6'; g.lineWidth = 7; for (const x of [152, 1384]) { g.beginPath(); g.arc(x, 196, 62, 0, 7); g.stroke(); g.beginPath(); g.arc(x, 196, 30, 0, 7); g.stroke(); }
    const under = new T.CanvasTexture(pic); under.colorSpace = T.SRGBColorSpace; under.anisotropy = 8; face(false, new T.MeshPhysicalMaterial({ map: under, roughness: 0.42, clearcoat: 0.5, clearcoatRoughness: 0.25 }));
    // the edge: seven plies of maple, one of them dyed
    const ply = canvas(8, 56), px = ply.getContext('2d'); ['#d9b27a', '#b98a52', '#dcb680', '#b3202a', '#d9b27a', '#b98a52', '#e0bc88'].forEach((q, i) => { px.fillStyle = q; px.fillRect(0, i * 8, 8, 8); }); const plies = new T.CanvasTexture(ply); plies.colorSpace = T.SRGBColorSpace;
    { const pos = [], uv = [], idx = [], ring = [...X.map(x => [x, 1]), ...X.slice(1, -1).reverse().map(x => [x, -1])], L = ring.length, D = [[0, 0], [0.0016, 0.25], [0.0016, 0.75], [0, 1]]; ring.forEach(([x, t], i) => { const a = ring[(i + L - 1) % L], b = ring[(i + 1) % L], dx = b[0] - a[0], dy = half(b[0]) * b[1] - half(a[0]) * a[1], l = Math.hypot(dx, dy) || 1; for (const [out, v] of D) { pos.push(x + -dy / l * -1 * out * -1, half(x) * t + dx / l * out, top(x, t) - PLY * v); uv.push(i / L * 40, 1 - v); } }); for (let i = 0; i < L; i++) for (let k = 0; k < 3; k++) { const a = i * 4 + k, b = (i + 1) % L * 4 + k; idx.push(a, a + 1, b, b, a + 1, b + 1); } const q = new T.BufferGeometry(); q.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); q.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); q.setIndex(idx); q.computeVertexNormals(); cast(new T.Mesh(q, new T.MeshStandardMaterial({ map: plies, roughness: 0.62, side: T.DoubleSide }))); }
    // the trucks: plate, bushings on a pin, a hanger that narrows to its pivot, the axle and its nuts; and the bolts, seen from above
    const metal = new T.MeshStandardMaterial({ color: 0xc3c7cc, metalness: 0.88, roughness: 0.32 }), soft = new T.MeshStandardMaterial({ color: 0xc1121f, roughness: 0.6 }), steel = new T.MeshStandardMaterial({ color: 0x8b8f95, metalness: 0.9, roughness: 0.3 }), tyre = new T.MeshStandardMaterial({ color: 0xd8d1c2, roughness: 0.5 }), core = new T.MeshStandardMaterial({ color: 0x24262b, roughness: 0.5, metalness: 0.3 });
    const cyl = (r0, r1, h, mat, x, y, z, along, seg = 18) => { const q = cast(new T.Mesh(new T.CylinderGeometry(r0, r1, h, seg), mat)); if (along === 'z') q.rotation.x = Math.PI / 2; q.position.set(x, y, z); return q; }, R = 0.0305, wheel = new T.LatheGeometry([[0.008, -0.0175], [0.0232, -0.0175], [0.0274, -0.0142], [0.0301, -0.0088], [R, 0], [0.0301, 0.0088], [0.0274, 0.0142], [0.0232, 0.0175], [0.008, 0.0175]].map(([a, b]) => new T.Vector2(a, b)), 30), base = HIGH - PLY - 0.006;
    for (const s of [1, -1]) { const x = s * 0.205, plate = cast(new T.Mesh(new T.BoxGeometry(0.084, 0.057, 0.007), metal)); plate.position.set(x, 0, base - 0.0035); const riser = cast(new T.Mesh(new T.BoxGeometry(0.086, 0.059, 0.008), core)); riser.position.set(x, 0, base + 0.002); cyl(0.0165, 0.0135, 0.012, metal, x + s * 0.004, 0, base - 0.013, 'z'); cyl(0.0125, 0.0125, 0.010, soft, x + s * 0.004, 0, base - 0.024, 'z'); cyl(0.0105, 0.0125, 0.008, soft, x + s * 0.004, 0, base - 0.044, 'z'); cyl(0.0035, 0.0035, 0.045, steel, x + s * 0.004, 0, base - 0.031, 'z', 8);
      const hanger = new T.LatheGeometry([[0.0052, -0.0665], [0.0095, -0.066], [0.0098, -0.05], [0.0125, -0.026], [0.0165, -0.008], [0.0165, 0.008], [0.0125, 0.026], [0.0098, 0.05], [0.0095, 0.066], [0.0052, 0.0665]].map(([a, b]) => new T.Vector2(a, b)), 20), h = cast(new T.Mesh(hanger, metal)); h.scale.x = 0.85; h.position.set(x, 0, R + 0.004); const arm = cast(new T.Mesh(new T.CylinderGeometry(0.0055, 0.011, 0.052, 12), metal)); arm.position.set(x - s * 0.020, 0, base - 0.031); arm.rotation.set(Math.PI / 2, 0, 0); arm.rotation.z = 0; arm.rotation.y = -s * 0.72;
      cyl(0.0040, 0.0040, 0.206, steel, x, 0, R, 'y', 10); for (const y of [0.083, -0.083]) { const w = cast(new T.Mesh(wheel, tyre)); w.position.set(x, y, R); cyl(0.0112, 0.0112, 0.0345, core, x, y, R, 'y', 16); cyl(0.0062, 0.0062, 0.006, steel, x, y + Math.sign(y) * 0.0185, R, 'y', 6); }
      for (const [bx, by] of [[0.027, 0.021], [0.027, -0.021], [-0.027, 0.021], [-0.027, -0.021]]) cyl(0.0042, 0.0042, 0.0022, bx > 0 && by > 0 && s > 0 ? soft : steel, x + bx, by, HIGH + dish(x, by / WIDE) + 0.0006, 'z', 10); }
    return G;
  }

  // Clothes hang a few millimetres clear of the body under them, so an elbow does not come through its sleeve when the arm bends. Once a shape.
  function loosen(T, mesh, by = 0.006) {
    const g = mesh.geometry, p = g.attributes.position, n = g.attributes.normal; if (!p || !n || g.userData.loose) return; g.userData.loose = true; g.computeBoundingBox(); const size = g.boundingBox.getSize(new T.Vector3()), k = by * Math.max(size.x, size.y, size.z) / 1.45, out = new Float32Array(p.count * 3); // the shape may be packed to a unit of its own: from collar to ankle it is 1.45 m
    for (let i = 0; i < p.count; i++) { out[i * 3] = p.getX(i) + n.getX(i) * k; out[i * 3 + 1] = p.getY(i) + n.getY(i) * k; out[i * 3 + 2] = p.getZ(i) + n.getZ(i) * k; } g.setAttribute('position', new T.BufferAttribute(out, 3));
  }

  // ---------- cloth ----------
  // Worked out on the clothes as they were cut, before the body in them moves: `vCut` is where a point is on the suit, in metres (0 at the cuffs, 1.45 at the
  // collar, x to the wearer's left). Creases gather at the knees, the hips, the waist and the elbows, and stack over the shoes; the tee hangs in long soft
  // folds. Each has a lit side and a dark bottom. The wind gets under the tail of the tee and the legs of the trousers.
  const CREASE = `
    varying vec3 vCut; uniform vec4 uCloth; uniform float uBaggy;
    float ch(vec3 p){ p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
    float cn(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(mix(ch(i), ch(i + vec3(1,0,0)), f.x), mix(ch(i + vec3(0,1,0)), ch(i + vec3(1,1,0)), f.x), f.y), mix(mix(ch(i + vec3(0,0,1)), ch(i + vec3(1,0,1)), f.x), mix(ch(i + vec3(0,1,1)), ch(i + vec3(1,1,1)), f.x), f.y), f.z); }
    float cr(float n){ n = 1.0 - abs(n * 2.0 - 1.0); return n * n; }   // a crease: a sharp line with soft banks
    float around(float y, float at, float wide){ float d = (y - at) / wide; return exp(-d * d); }
    float folds(vec3 p){ float side = sign(p.x), leg = 1.0 - smoothstep(0.84, 0.90, p.y), bent = side > 0.0 ? uCloth.y : uCloth.z, lean = p.z * 9.0 * side;
      float knee = around(p.y, 0.43, 0.13) * (0.30 + 0.95 * bent), hip = around(p.y, 0.74, 0.10) * (0.30 + 0.70 * max(uCloth.y, uCloth.z)), cuff = around(p.y, 0.03, 0.11) * 0.95;
      float h = 0.0;
      if (leg > 0.0) { if (knee > 0.04) h += leg * knee * cr(cn(vec3(p.x * 7.0, p.y * 27.0 + lean * 1.6, p.z * 7.0 + 3.0)));
        if (hip > 0.04) h += leg * hip * cr(cn(vec3(p.x * 9.0 + 5.0, p.y * 17.0 - abs(p.x) * 34.0, p.z * 6.0)));
        if (cuff > 0.04) h += leg * cuff * cr(cn(vec3(p.x * 6.0, p.y * 38.0 + lean * 0.8 + 9.0, p.z * 6.0)));
        h += leg * 0.34 * cr(cn(vec3(p.x * 13.0, p.y * 3.6 + 2.0, p.z * 13.0))); }
      if (leg < 1.0) { float arm = smoothstep(0.17, 0.23, abs(p.x)), tail = around(p.y, 0.93, 0.13); float tee = 1.0 - leg, pit = around(abs(p.x), 0.19, 0.045);
        if (arm < 0.96) h += tee * (1.0 - arm) * (0.42 + 0.35 * tail) * cr(cn(vec3(p.x * 11.0, p.y * 5.5 - p.x * 7.0 * side, p.z * 10.0 + 6.0)));
        if (tail > 0.04) h += tee * tail * 0.55 * cr(cn(vec3(p.x * 8.0, p.y * 25.0 + p.x * 16.0, p.z * 8.0)));
        if (pit > 0.04) h += tee * pit * 0.75 * cr(cn(vec3(p.x * 30.0 * side + p.y * 12.0, p.y * 11.0, p.z * 9.0)));
        if (arm > 0.04) h += tee * arm * 0.45 * cr(cn(vec3(p.x * 24.0, p.y * 9.0, p.z * 14.0))); }
      return h; }`;
  const cut = new WeakMap();
  function cloth(T, mesh, o = {}) {
    const mat = mesh.material, g = mesh.geometry; if (!mat || !g || !g.attributes.position) return null; if (cut.has(mat)) return cut.get(mat);
    g.computeBoundingBox(); const b = g.boundingBox, k = 1.45 / Math.max(1e-6, b.max.y - b.min.y), U = { uCloth: { value: new T.Vector4(0, 0.3, 0.3, 0) }, uCutK: { value: k }, uCutAt: { value: new T.Vector3((b.max.x + b.min.x) / 2, b.min.y, (b.max.z + b.min.z) / 2) }, uBaggy: { value: o.baggy ?? 1 } };
    const was = mat.onBeforeCompile, key = mat.customProgramCacheKey ? mat.customProgramCacheKey.call(mat) : '';
    mat.onBeforeCompile = function (sh, r) { if (was) was.call(this, sh, r); Object.assign(sh.uniforms, U);
      sh.vertexShader = 'varying vec3 vCut; uniform vec4 uCloth; uniform float uCutK, uBaggy; uniform vec3 uCutAt;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        vCut = (position - uCutAt) * uCutK;
        { float y = vCut.y, leg = 1.0 - smoothstep(0.80, 0.86, y), calf = leg * smoothstep(0.62, 0.20, y), tail = (1.0 - leg) * smoothstep(1.12, 0.90, y) * (1.0 - smoothstep(0.15, 0.20, abs(vCut.x))), sleeve = smoothstep(0.24, 0.31, abs(vCut.x));
          float loose = uBaggy * (0.004 * leg + 0.013 * calf + 0.012 * tail + 0.007 * sleeve), t = uCloth.w;
          float flap = uCloth.x * (sin(t * 17.0 + y * 21.0 + vCut.x * 9.0) + 0.6 * sin(t * 26.0 - y * 34.0 + vCut.z * 15.0)) * (0.0055 * calf + 0.0090 * tail + 0.005 * sleeve);
          transformed += objectNormal * (loose + flap + uCloth.x * 0.010 * (calf * 0.7 + tail) * step(vCut.z, 0.0)) / uCutK; }`);
      sh.fragmentShader = CREASE + '\nfloat fbFold = 0.0;\n' + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
        { float seen = 1.0 - smoothstep(9.0, 22.0, length(vViewPosition)); if (seen > 0.0) fbFold = folds(vCut) * seen; float lum = dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1));
          diffuseColor.rgb += vec3(0.0125, 0.0125, 0.0135) * smoothstep(0.035, 0.0, lum);                       // washed black is not quite black
          diffuseColor.rgb *= 1.10 - 0.42 * smoothstep(0.35, 0.95, fbFold) + 0.10 * (cn(vCut * 55.0) - 0.5); }`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        { vec3 px = dFdx(vViewPosition), py = dFdy(vViewPosition); float hx = -dFdx(fbFold) * 0.0170, hy = -dFdy(fbFold) * 0.0170; vec3 r1 = cross(py, normal), r2 = cross(normal, px); float det = dot(px, r1); vec3 gr = sign(det) * (hx * r1 + hy * r2); normal = normalize(abs(det) * normal + gr); }`)
        // the nap of cotton catches light along its edges
        .replace('#include <opaque_fragment>', `{ float rim = pow(1.0 - clamp(abs(dot(normal, normalize(vViewPosition))), 0.0, 1.0), 3.0); outgoingLight += (diffuseColor.rgb * 0.6 + 0.012) * rim * reflectedLight.indirectDiffuse / max(diffuseColor.rgb, vec3(0.02)) * 0.5; }
        #include <opaque_fragment>`); };
    mat.customProgramCacheKey = () => key + '|cloth'; mat.needsUpdate = true;
    const out = { set(s) { U.uCloth.value.set(clamp(s.wind || 0, 0, 1), clamp(s.left ?? 0.3, 0, 1), clamp(s.right ?? 0.3, 0, 1), (s.t || 0) % 1000); } }; cut.set(mat, out); return out;
  }

  window.FBGear = { lid, board, loosen, cloth, half, lift, LONG, WIDE, UNDER: HIGH - PLY };
})();
