/* City Circuit: the fronts of the buildings (docs/race.md, "The fronts").
 *
 * A front is not a picture. Every wall of the city is one mesh, and one shader draws it in metres: bays across, floors up, and in each a
 * window set back into the wall, with its frame, sill and lintel, the shadow the sun throws into it, and a room behind the glass that
 * shifts as the car goes by. So a front is as sharp at three metres as at three hundred, its windows have depth from every side, and a
 * whole city is one draw. What tells one building from another is its kind (KINDS: how wide its bays are, how deep its windows, brick or
 * stone or tile), its colour, and a number of its own that deals out blinds, curtains, lights and shops.
 *
 * Along the course the fronts also get what stands out from a wall: cornices, awnings, hanging signs, fire escapes, tanks on the roofs.
 *
 *   FBFronts.make(T, { night, sun, wet, neon }) → { wall(...), cornice(...), street(...), mesh() }
 */
(function () {
  'use strict';
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  // Each kind: bay and floor in metres; the window as shares of them (half its width, sill, head); how far it is set back (m); its joinery
  // (0 sash, 1 casement, 2 long panes, 3 curtain wall); what the wall is made of (0 plain, 1 brick, 2 ashlar, 3 boards, 4 tile, 5 panels);
  // extras (1 iron balconies, 2 piers, 3 arched heads, 4 air-conditioners, 5 painted surrounds); and the colours it comes in.
  const KINDS = {
    brick: { bay: 2.7, floor: 3.3, w: [0.21, 0.25, 0.80, 0.17], join: 0, skin: 1, extra: 0, rough: 0.92, col: [0x82503f, 0x744436, 0x935f4b, 0x9a7058, 0x694238, 0x8a5c48, 0xa07a62] },
    brownbrick: { bay: 3.0, floor: 3.4, w: [0.24, 0.24, 0.80, 0.18], join: 0, skin: 1, extra: 0, rough: 0.92, col: [0x7a5a46, 0x8b6a50, 0x6a4c3c, 0x9b7b5c, 0x84705c] },
    stone: { bay: 2.7, floor: 3.9, w: [0.22, 0.17, 0.83, 0.3], join: 1, skin: 2, extra: 0, rough: 0.86, col: [0xc9bda4, 0xbdb096, 0xd3c8b2, 0xb2a78f, 0xc4b79c] },
    office: { bay: 1.75, floor: 3.7, w: [0.35, 0.22, 0.86, 0.2], join: 2, skin: 5, extra: 2, rough: 0.7, col: [0xb8b0a2, 0xa8a49a, 0xc4bcae, 0x97958f, 0xb0a696] },
    band: { bay: 3.2, floor: 3.6, w: [0.5, 0.30, 0.82, 0.2], join: 2, skin: 5, extra: 0, rough: 0.8, col: [0xa9a59c, 0xb9b3a6, 0x98968f, 0xc4beb1, 0xa39a8c] },
    panel: { bay: 3.4, floor: 3.4, w: [0.33, 0.25, 0.80, 0.2], join: 1, skin: 5, extra: 0, rough: 0.82, col: [0xbab6ad, 0xa7a39b, 0xc8c2b5, 0x98958f, 0xb3a894] },
    glass: { bay: 1.5, floor: 3.9, w: [0.485, 0.17, 0.985, 0.05], join: 3, skin: 0, extra: 0, rough: 0.4, col: [0x6d8494, 0x5f7a8c, 0x7f949f, 0x5c7480, 0x74898f] },
    darkglass: { bay: 1.6, floor: 3.9, w: [0.48, 0.15, 0.985, 0.06], join: 3, skin: 0, extra: 0, rough: 0.35, col: [0x2f3a42, 0x3a4248, 0x28323a, 0x434a4e] },
    limestone: { bay: 5.0, floor: 7.4, w: [0.17, 0.2, 0.80, 0.5], join: 1, skin: 2, extra: 3, rough: 0.86, col: [0xcfc4ad, 0xd6ccb8, 0xc3b89f] },
    empire: { bay: 4.6, floor: 8.6, w: [0.185, 0.15, 0.78, 0.7], join: 1, skin: 2, extra: 3, rough: 0.86, col: [0xcdc4b0, 0xd4cbb8] },
    haussmann: { bay: 2.5, floor: 3.45, w: [0.215, 0.04, 0.80, 0.26], join: 1, skin: 2, extra: 1, rough: 0.86, col: [0xd8ccb2, 0xd0c3a6, 0xe0d6c0, 0xc8ba9d, 0xd9cdb8] },
    stucco: { bay: 3.0, floor: 3.4, w: [0.18, 0.2, 0.78, 0.18], join: 0, skin: 0, extra: 5, rough: 0.85, col: [0xe4dfd2, 0xe9e5da, 0xd9d2c0, 0xdccdb2, 0xcfc7b6] },
    victorian: { bay: 2.4, floor: 3.5, w: [0.23, 0.2, 0.82, 0.16], join: 0, skin: 3, extra: 5, rough: 0.8, col: [0xb9c4c0, 0xd9cfb4, 0xa9b7c4, 0xc9a9a0, 0xb7bd9c, 0xe0dccb, 0x8fa3a6] },
    tile: { bay: 3.0, floor: 3.1, w: [0.34, 0.30, 0.79, 0.18], join: 2, skin: 4, extra: 4, rough: 0.55, col: [0xb9b3a4, 0xa79f90, 0xc7c2b6, 0x9c8f80, 0xbfb09a, 0x8f8a84, 0xc9bfa9] },
    deco: { bay: 2.2, floor: 3.6, w: [0.27, 0.22, 0.86, 0.34], join: 0, skin: 2, extra: 2, rough: 0.84, col: [0xc7b999, 0xbcae90, 0xd0c5ab, 0xb09f80] },
    mansard: { bay: 2.5, floor: 3.4, w: [0.15, 0.2, 0.74, 0.1], join: 1, skin: 4, extra: 5, rough: 0.6, col: [0x565d66, 0x4c535c, 0x60666d] },
  };
  const NAMES = Object.keys(KINDS), INDEX = Object.fromEntries(NAMES.map((k, i) => [k, i]));
  const f = v => { const s = String(Math.round(v * 10000) / 10000); return /\./.test(s) ? s : s + '.0'; };
  const table = (name, row) => `const vec4 ${name}[${NAMES.length}] = vec4[${NAMES.length}](${NAMES.map(k => `vec4(${row(KINDS[k]).map(f).join(', ')})`).join(', ')});`;

  // ---------- the names over the shops: plain words for what is sold, no real business ----------
  const SHOPS0 = ['BAKERY', 'BOOKS', 'FLOWERS', 'CAFE', 'BARBER', 'DELI', 'HARDWARE', 'PIZZA', 'RECORDS', 'OPTICIAN', 'TAILOR', 'NOODLES', 'PHARMACY', 'WINE & SPIRITS', 'BICYCLES', 'COFFEE'];
  // What the shops are called where they are: sixteen boards over the windows, and sixteen upright signs hung out over the pavement where a city has them
  const WORDS = {
    paris: { shops: ['BOULANGERIE', 'LIBRAIRIE', 'FLEURISTE', 'CAFÉ', 'COIFFEUR', 'TRAITEUR', 'BISTROT', 'CRÊPERIE', 'FROMAGERIE', 'OPTIQUE', 'TAILLEUR', 'BRASSERIE', 'PHARMACIE', 'VINS', 'PÂTISSERIE', 'TABAC'] },
    london: { shops: ['BAKERS', 'BOOKSELLER', 'FLORIST', 'TEA ROOMS', 'BARBERS', 'SANDWICHES', 'IRONMONGER', 'FISH & CHIPS', 'RECORDS', 'OPTICIANS', 'TAILORS', 'THE CROWN', 'CHEMIST', 'WINE BAR', 'CYCLES', 'COFFEE'] },
    'las-vegas': { shops: ['CASINO', 'SLOTS', 'GIFTS', 'CAFE', 'SHOWS', 'BUFFET', 'POKER ROOM', 'PIZZA', 'SOUVENIRS', 'SUNGLASSES', 'LOUNGE', 'STEAKHOUSE', 'TICKETS', 'COCKTAILS', 'CHAPEL', 'DINER'], blades: ['CASINO', 'JACKPOT', 'SLOTS', 'SHOWS', 'HOTEL', 'BUFFET', 'POKER', 'OPEN 24', 'LIVE', 'DINER', 'COCKTAILS', 'WINNERS', 'STEAKS', 'CHAPEL', 'MOTEL', 'LOUNGE'] },
    tokyo: { shops: ['ラーメン', '書店', '花屋', '喫茶店', '理容室', '寿司', '文房具', '居酒屋', 'レコード', 'メガネ', '呉服', 'うどん', '薬局', '酒店', '時計店', 'コーヒー'], blades: ['居酒屋', 'ラーメン', 'カラオケ', '寿司', '薬局', '喫茶', '焼肉', '酒場', '天ぷら', '書店', '時計', '焼鳥', 'ホテル', '眼鏡', '歌舞伎', '麻雀'] },
    'hong-kong': { shops: ['茶餐廳', '書局', '花店', '冰室', '理髮', '燒味', '五金', '粥麵', '唱片', '眼鏡', '洋服', '酒家', '藥房', '餅店', '鐘錶', '涼茶'], blades: ['茶餐廳', '金行', '藥房', '大押', '酒家', '海鮮', '麵家', '涼茶', '珠寶', '鐘錶', '燒味', '餅店', '冰室', '書局', '電器', '酒店'] },
  };
  // the upright signs, side by side in one picture: letters one above another where the script is written that way
  function boards(T, list, neon) { const W = 128, H = 640, c = document.createElement('canvas'); c.width = W * 16; c.height = H; const g = c.getContext('2d'); g.textAlign = 'center'; g.textBaseline = 'middle';
    list.forEach((s, i) => { const x = i * W, hex = '#' + neon[i % neon.length].toString(16).padStart(6, '0'), full = i % 3 === 1, latin = /^[\x00-\x7f]+$/.test(s); g.fillStyle = full ? hex : i % 3 ? '#f3efe4' : '#0b0c12'; g.fillRect(x, 0, W, H); g.strokeStyle = full ? '#fff8e6' : hex; g.lineWidth = 7; g.strokeRect(x + 9, 9, W - 18, H - 18); if (i % 3 === 0) { g.lineWidth = 2; g.strokeRect(x + 19, 19, W - 38, H - 38); }
      const n = [...s].length, step = Math.min(latin ? 74 : 112, (H - 70) / n), size = Math.min(latin ? 78 : 92, step * (latin ? 1.02 : 0.88)); g.font = `${latin ? 900 : 800} ${size}px ${latin ? 'Arial, sans-serif' : '"Hiragino Sans","PingFang HK","Noto Sans CJK JP","Yu Gothic","Microsoft JhengHei",sans-serif'}`; g.fillStyle = full ? '#fffaf0' : i % 3 ? (i % 2 ? '#c01e2a' : '#17318a') : hex; const y0 = H / 2 - (n - 1) * step / 2; [...s].forEach((ch, j) => { if (ch === 'ー') { g.save(); g.translate(x + W / 2, y0 + j * step); g.rotate(Math.PI / 2); g.fillText(ch, 0, 0); g.restore(); } else g.fillText(ch, x + W / 2, y0 + j * step, W - 30); }); });
    const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; return t; }
  function signs(T, names) { const SHOPS = names, c = document.createElement('canvas'); c.width = 1024; c.height = 512; const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, 1024, 512); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#fff';
    SHOPS.forEach((s, i) => { const faces = ['700 58px Georgia, serif', '800 54px Arial, sans-serif', 'italic 700 60px Georgia, serif', '700 52px "Trebuchet MS", sans-serif']; g.font = faces[i % 4]; g.fillText(s, (i % 4) * 256 + 128, (i >> 2) * 128 + 66, 232); });
    const t = new T.CanvasTexture(c); t.colorSpace = T.NoColorSpace; t.anisotropy = 8; t.generateMipmaps = true; return t; }

  // surfaces stacked in one picture, taken apart into the layers of one texture (kept, so a second race does not read them again)
  const kept = {}, LAYERS = 6;
  const even = (T, v) => { const d = new Uint8Array(4 * LAYERS).fill(Math.round(v)), t = new T.DataArrayTexture(d, 1, 1, LAYERS); t.needsUpdate = true; return t; };
  const layers = (T, url) => kept[url] || (kept[url] = new Promise(done => { if (typeof Image === 'undefined') return done(null); /* the tests have no pictures */ const im = new Image(); im.crossOrigin = 'anonymous'; im.onerror = () => { delete kept[url]; done(null); }; im.onload = () => { try { const S = im.width, c = document.createElement('canvas'); c.width = S; c.height = S; const g = c.getContext('2d', { willReadFrequently: true }), d = new Uint8Array(S * S * 4 * LAYERS);
      g.translate(0, S); g.scale(1, -1); for (let i = 0; i < LAYERS; i++) { g.drawImage(im, 0, i * S, S, S, 0, 0, S, S); d.set(g.getImageData(0, 0, S, S).data, i * S * S * 4); } // each the right way up
      const t = new T.DataArrayTexture(d, S, S, LAYERS); t.wrapS = t.wrapT = T.RepeatWrapping; t.minFilter = T.LinearMipmapLinearFilter; t.magFilter = T.LinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; done(t); } catch (e) { done(null); } }; im.src = url; }));

  const HEAD = `
    varying vec2 vM; varying vec3 vFbQ; flat varying vec4 vA; flat varying vec4 vB; uniform sampler2D uSigns; uniform sampler2DArray uSkin, uSkinN; uniform vec3 uSunW, uSkyC, uStreetC; uniform float uRich; uniform float uDark, uSunOn;
    ${table('K1', k => k.w)}
    ${table('K2', k => [k.join, k.skin, k.extra, k.rough])}
    float fbRough, fbMetal; vec3 fbEmit; vec2 fbTilt, fbBump, fbDx, fbDy; float fbUpEdge, fbFine;
    float h1(float n){ return fract(sin(n * 12.9898) * 43758.5453); }
    float h2(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h2(i), h2(i + vec2(1.0, 0.0)), f.x), mix(h2(i + vec2(0.0, 1.0)), h2(i + vec2(1.0, 1.0)), f.x), f.y); }
    float above(float v, float w){ return smoothstep(-w, w, v); }                     // 1 past an edge, soft over a pixel
    float box(vec2 p, vec2 a, vec2 b, vec2 w){ return above(p.x - a.x, w.x) * above(b.x - p.x, w.x) * above(p.y - a.y, w.y) * above(b.y - p.y, w.y); }
    // a room seen through a pane: where the line of sight, going in from p along d, meets its back wall, a side, the ceiling or the floor
    vec3 room(vec3 p, vec3 d, vec3 size, float seed, float lit){ vec3 e = vec3(d.x > 0.0 ? size.x : 0.0, d.y > 0.0 ? size.y : 0.0, size.z), t = (e - p) / (abs(d) + 1e-4) * sign(e - p + 1e-5); float k = min(min(abs(t.x), abs(t.y)), abs(t.z)); vec3 q = p + d * k;
      vec3 paint = mix(vec3(0.62, 0.56, 0.47), vec3(0.42, 0.47, 0.50), h1(seed + 3.1)); paint = mix(paint, vec3(0.50, 0.32, 0.24), step(0.8, h1(seed + 9.7)));
      vec3 c = k == abs(t.z) ? paint : k == abs(t.x) ? paint * 0.72 : d.y > 0.0 ? vec3(0.66) : vec3(0.20, 0.15, 0.11);
      if (k == abs(t.z)) { vec2 u = q.xy / size.xy; c *= 1.0 - 0.6 * step(abs(u.x - 0.25 - 0.5 * h1(seed + 1.3)), 0.16) * step(u.y, 0.34 + 0.3 * h1(seed + 2.2)); }  // something standing against it
      // a lamp in the ceiling: bright under it, falling away to the corners and the floor
      vec3 lamp = vec3(size.x * (0.3 + 0.4 * h1(seed + 5.5)), size.y - 0.35, size.z * 0.45); float dl = length((q - lamp) * vec3(0.8, 1.0, 0.7)); c *= 0.28 + 1.5 / (1.0 + 0.9 * dl * dl); return c * mix(1.0, 0.7, q.z / size.z) * lit; }
    // what a pane mirrors: the sky above a skyline, and below it the fronts across the way
    vec3 mirror(vec3 D, vec3 Ng, float y, float seed){ vec3 R = reflect(D, Ng); float az = atan(R.y, R.x), up = R.z / max(length(R.xy), 0.05) + (y - 14.0) * 0.012, one = h1(floor(az * 5.0 + seed * 3.0)), line = 0.30 + 0.34 * one + 0.10 * h1(floor(az * 13.0)), sky = smoothstep(line - 0.02, line + 0.02, up), fr = 0.07 + 0.93 * pow(1.0 - clamp(dot(-D, Ng), 0.0, 1.0), 4.0);
      vec3 across = uStreetC * (0.55 + 0.6 * h1(one * 77.0)) * (0.62 + 0.38 * step(0.42, fract(up * 9.0)) * step(0.35, fract(az * 60.0))); return mix(across, uSkyC * (0.75 + 0.5 * smoothstep(0.2, 1.4, up)), sky) * fr; }`;

  // The wall itself, in metres: photographed surfaces (real/walls.jpg, one under another: 0 plaster, 1 brick, 2 weathered stone, 3 cast
  // concrete, 4 granite, 5 the streaks water leaves), each evened out to an average of one so the building's own colour carries. The same
  // weathered stone is laid over every wall again very large, which is what keeps a repeat from being seen, and leaves no two walls alike.
  const SKIN = `
    vec3 scan(float layer, vec2 at, float k){ vec3 c = textureGrad(uSkin, vec3(at * k, layer), fbDx * k, fbDy * k).rgb; return 4.0 * c * c; }
    vec2 relief(float layer, vec2 at, float k){ if (fbFine < 0.02) return vec2(0.0); return fbFine * ( textureGrad(uSkinN, vec3(at * k, layer), fbDx * k, fbDy * k).rg * 2.0 - 1.0); }
    vec3 fbSkin(vec3 base, float skin, vec2 m, vec2 w, float seed){ vec2 o = vec2(seed * 41.0, seed * 17.0); vec3 old = pow(scan(2.0, m + o, 0.083), vec3(0.55)) * (0.90 + 0.20 * h1(seed * 9.0)); vec3 c = base * old;
      if (skin < 0.5) { fbBump = relief(0.0, m + o, 0.5) * 0.5; return c * scan(0.0, m + o, 0.5); }
      if (skin < 1.5) { fbBump = relief(1.0, m + o, 0.4) * 1.1; vec3 b = scan(1.0, m + o, 0.4); return c * mix(vec3(1.0), b, 0.92); }
      if (skin < 2.5) { float k = 1.0 - smoothstep(0.05, 0.22, w.y); vec2 g = m / vec2(1.05, 0.52); float row = floor(g.y); g.x += 0.5 * mod(row, 2.0); vec2 q = fract(g); float t = h2(vec2(floor(g.x), row) + seed), ex = min(q.x, 1.0 - q.x) * 1.05, ey = min(q.y, 1.0 - q.y) * 0.52; float joint = max(smoothstep(0.020, 0.006, ex), smoothstep(0.020, 0.006, ey));
        vec2 at = m + o + vec2(t * 7.0, t * 3.0); fbBump = relief(2.0, at, 0.42) * 0.7 + k * vec2(smoothstep(0.035, 0.0, ex) * sign(q.x - 0.5), smoothstep(0.035, 0.0, ey) * sign(q.y - 0.5)) * 0.7; vec3 grainy = pow(scan(2.0, at, 0.42), vec3(0.42)); return c * grainy * mix(1.0, (0.94 + 0.11 * t) * (1.0 - 0.45 * joint), k); }
      if (skin < 3.5) { float k = 1.0 - smoothstep(0.02, 0.09, w.y), q = fract(m.y / 0.15); fbBump = vec2(0.0, 0.5 * k * (smoothstep(0.80, 1.0, q) - 0.12)); return c * mix(vec3(1.0), scan(0.0, m + o, 0.45), 0.6) * mix(1.0, 1.04 - 0.5 * smoothstep(0.86, 1.0, q) - 0.06 * q, k); }
      if (skin < 4.5) { float k = 1.0 - smoothstep(0.02, 0.10, w.y); vec2 g = m / vec2(0.24, 0.12), q = fract(g); float t = h2(floor(g) + seed); float joint = max(smoothstep(0.07, 0.02, min(q.x, 1.0 - q.x)), smoothstep(0.12, 0.04, min(q.y, 1.0 - q.y))); fbBump = vec2(t - 0.5, h1(t * 91.0) - 0.5) * 0.10 * k; return c * mix(1.0, (0.90 + 0.18 * t) * (1.0 - 0.38 * joint), k); }
      fbBump = relief(3.0, m + o, 0.37) * 0.8; return c * scan(3.0, m + o, 0.37); }`;

  const BODY = `
    { vec3 N = normalize((vec4(vNormal, 0.0) * viewMatrix).xyz); vec3 Tn = normalize(vec3(-N.y, N.x, 0.0)); vec3 D = normalize(vFbQ - cameraPosition), d = vec3(dot(D, Tn), D.z, max(-dot(D, N), 0.06)); vec3 S = vec3(dot(uSunW, Tn), uSunW.z, dot(uSunW, N));
      int kd = int(vA.w + 0.5); vec4 k1 = K1[kd], k2 = K2[kd]; float seed = vA.z, bw = vB.x, fh = vB.y, shop = vB.z, L = vA.x, H = vA.y; vec2 fw = fwidth(vM) * 0.75; fbDx = dFdx(vM); fbDy = dFdy(vM); fbBump = vec2(0.0); fbFine = uRich * (1.0 - smoothstep(0.02, 0.07, max(fw.x, fw.y))); vec3 base = vColor.rgb; float aged = 0.35 + 0.65 * h1(seed * 377.0);
      vec3 trim = mix(base * 1.25 + 0.06, vec3(0.80, 0.77, 0.70), k2.z > 4.5 ? 0.85 : 0.35), col; fbRough = k2.w; fbMetal = 0.0; fbEmit = vec3(0.0); fbTilt = vec2(0.0); fbUpEdge = 0.0; float shade = 1.0;
      float grain = vn(vM * vec2(1.3, 0.22) + seed * 3.0);
      if (vM.y < 0.0) { // the plinth of a building on a hill: coursed stone from its ground floor down to the pavement
        vec2 st = vec2(vM.x / 1.1 + 0.5 * mod(floor(vM.y / 0.45), 2.0), vM.y / 0.45), q = abs(fract(st) - 0.5), w = fwidth(st); float joint = max(smoothstep(0.5 - 0.025 - w.x, 0.5, q.x), smoothstep(0.5 - 0.05 - w.y, 0.5, q.y)) * (1.0 - smoothstep(0.3, 0.8, max(w.x, w.y)));
        col = mix(base, vec3(0.46, 0.43, 0.39), 0.72) * (0.66 + 0.30 * grain + 0.16 * h2(floor(st) + seed * 7.0)); col *= 1.0 - 0.42 * joint; col *= smoothstep(-0.02, -0.16, vM.y) * 0.18 + 0.82; fbRough = 0.93; }
      else if (vM.y < shop) {
        // ---------- the shops along the pavement ----------
        float n = max(1.0, floor(L / 5.6 + 0.5)), sw = L / n, id = floor(vM.x / sw), x = vM.x - id * sw, y = vM.y; float s1 = h1(id * 7.3 + seed * 91.0), s2 = h1(id * 3.7 + seed * 53.0 + 4.0); vec2 w = fw; float far = smoothstep(0.15, 0.7, w.x);
        vec3 paint = s1 < 0.18 ? vec3(0.035, 0.05, 0.045) : s1 < 0.34 ? vec3(0.03, 0.045, 0.09) : s1 < 0.48 ? vec3(0.17, 0.022, 0.022) : s1 < 0.60 ? vec3(0.02, 0.075, 0.045) : s1 < 0.76 ? vec3(0.045, 0.04, 0.038) : s1 < 0.88 ? vec3(0.42, 0.36, 0.26) : vec3(0.30, 0.17, 0.05);
        col = paint * (0.9 + 0.2 * grain); fbRough = 0.45; vec2 a = vec2(0.32, 0.55), b = vec2(sw - 0.32, 3.05); float door = step(0.35, s2) * step(3.6, sw); float dx = s2 > 0.68 ? 0.9 : sw - 0.9;
        float glass = box(vec2(x, y), a, b, w); vec2 g = vec2(x, y) + d.xy / d.z * 0.16; float onDoor = door * above(0.55 - abs(x - dx), w.x) * above(2.45 - y, w.y); glass = max(glass, onDoor * above(y - 0.10, w.y));
        float bars = max(above(0.05 - abs(fract((g.x - a.x) / max(1.2, (b.x - a.x) / 3.0)) * max(1.2, (b.x - a.x) / 3.0)), w.x), above(0.04 - abs(g.y - 2.42), w.y)); bars = max(bars, door * above(0.06 - abs(abs(g.x - dx) - 0.55), w.x));
        float open = step(0.12, h1(id + seed * 7.7)); vec3 in3 = room(vec3(clamp(g.x, 0.0, sw), clamp(g.y, 0.0, 3.2), 0.0), d, vec3(sw, 3.2, 6.0), id + seed * 31.0, 1.0);
        { // inside: shelves of goods against the back, a counter nearer, lamps hanging in a row
          float back = 3.4; vec2 q = g + d.xy / d.z * back; float bay2 = 1.15, sh = floor(q.y / 0.46), fy = fract(q.y / 0.46) * 0.46, bx2 = fract(q.x / bay2) * bay2, id2 = floor(q.x / bay2); float iw = 0.09 + 0.13 * h2(vec2(sh, id2 + id)), it = h2(vec2(floor(bx2 / iw), sh * 3.0 + id2) + id), tall = 0.13 + 0.25 * it;
          vec3 good = 0.5 + 0.5 * cos(6.283 * (it * 1.7 + vec3(0.0, 0.33, 0.62))); good = mix(vec3(dot(good, vec3(0.33))), good, 0.38) * mix(vec3(1.0, 0.86, 0.68), vec3(0.9, 0.95, 1.0), step(0.6, s2)) * (0.25 + 0.6 * h1(it * 33.0)); float shelf = step(q.y, 2.45) * step(0.0, q.y) * step(0.30, s1 + 0.25);
          vec3 rack = mix(vec3(0.075, 0.055, 0.04), good, step(fy, tall) * step(0.02, fy) * step(0.18, it) * step(0.05, bx2) * step(fract(bx2 / iw), 0.88)); rack *= 0.55 + 0.75 * smoothstep(0.0, 2.4, q.y); rack = mix(rack, vec3(0.16, 0.11, 0.07), step(fy, 0.02) + step(bx2, 0.05)); in3 = mix(in3, rack, shelf * (1.0 - 0.75 * far));
          vec2 k = g + d.xy / d.z * 1.7; float bar2 = step(k.y, 0.95) * step(h1(id * 5.1 + seed), 0.6) * step(0.8, k.x) * step(k.x, sw - 1.4); in3 = mix(in3, vec3(0.20, 0.13, 0.08) * (0.6 + 0.4 * step(0.9, k.y)), bar2); vec2 p2 = g + d.xy / d.z * 1.9; vec2 lp = vec2(abs(fract(p2.x / 1.4) - 0.5) * 1.4, p2.y - 2.45); in3 += vec3(1.6, 1.35, 1.0) * (smoothstep(0.10, 0.05, length(lp)) + 0.16 / (1.0 + 26.0 * dot(lp, lp))) * (1.0 - far * 0.6); }
        float glow = open * mix(0.26, 1.15, uDark); vec3 warm = mix(vec3(1.0, 0.80, 0.56), vec3(0.88, 0.95, 1.0), step(0.72, s2)); vec3 pane = in3 * warm; 
        col = mix(col, mix(vec3(0.02), paint * 0.6, bars), glass); fbEmit = (pane * glow * mix(1.0, 0.65, far) + mirror(D, normalize(N + Tn * (s1 - 0.5) * 0.04), y, seed) * 1.6) * glass * (1.0 - bars); fbRough = mix(fbRough, 0.06, glass * (1.0 - bars)); fbMetal = glass * (1.0 - bars) * 0.12;
        // the name over the window
        float band = box(vec2(x, y), vec2(0.22, 3.2), vec2(sw - 0.22, 3.95), w); vec3 board = s1 < 0.76 ? paint * 1.6 + 0.012 : paint * 0.9; col = mix(col, board, band); float wide = min(sw - 0.7, 3.4); vec2 sg = vec2((x - (sw - wide) * 0.5) / wide, (y - 3.2) / 0.75); float who = floor(h1(id * 1.7 + seed * 29.0) * 16.0);
        if (sg.x > 0.0 && sg.x < 1.0 && sg.y > 0.0 && sg.y < 1.0) { vec2 at = vec2((mod(who, 4.0) + sg.x) * 0.25, 1.0 - (floor(who / 4.0) + 1.0 - (0.22 + sg.y * 0.56)) * 0.25); float ink = textureGrad(uSigns, at, dFdx(vM) * vec2(0.25 / wide), dFdy(vM) * vec2(0.25 / wide)).r; vec3 letter = s1 > 0.76 && s1 < 0.88 ? vec3(0.05) : vec3(0.92, 0.86, 0.70); col = mix(col, letter, ink); fbEmit += letter * ink * uDark * 0.9; }
        col = mix(col, trim * 0.8, above(y - 4.02, w.y)); shade *= 1.0 - 0.5 * smoothstep(0.35, 0.0, abs(y - 3.98)) * step(y, 3.98);
        col *= mix(0.72, 1.0, smoothstep(0.0, 0.7, y));
      } else {
        // ---------- a floor of the building ----------
        float y0 = vM.y - shop, fl = floor(y0 / fh), nF = floor((H - shop) / fh + 0.5), bx = floor(vM.x / bw), nB = floor(L / bw + 0.5); vec2 q = vec2(vM.x - bx * bw, y0 - fl * fh), w = fw; float cell = h2(vec2(bx, fl) + seed * 71.0), cell2 = h2(vec2(bx + 31.0, fl) + seed * 37.0);
        float hx = k1.x * bw, lo = k1.y * fh, hi = k1.z * fh, dep = k1.w, cx = bw * 0.5; bool curtain = k2.x > 2.5, ribbon = k1.x > 0.495; if (L < 1.7 && !curtain) hx = 0.0;
        // how much of a window a pixel covers: past that, a front is its own average colour, so far streets do not shimmer
        float far = smoothstep(0.30, 0.95, max(w.x * 1.5 / bw, w.y * 1.5 / fh));
        float skin = k2.y; col = fbSkin(base, skin, vM, fw, seed);
        // stains run down from the sills and gather at the foot of the wall
        { float roofward = H - vM.y, under = lo - 0.13 - q.y; vec2 lk = vec2(0.0); if (uRich > 0.5 && roofward < 6.5) lk = textureGrad(uSkin, vec3(vM.x * 0.21 + seed * 7.0, 1.0 - clamp(roofward / 6.5, 0.02, 0.98), 5.0), fbDx * 0.21, fbDy * 0.16).rg; float run = lk.r * smoothstep(6.5, 0.6, roofward);
          if (uRich > 0.5 && !curtain && under > 0.0 && under < 1.5 && far < 0.9 && abs(q.x - cx) < hx + 0.16) run = max(run, textureGrad(uSkin, vec3(vM.x * 0.45 + cell, 1.0 - clamp(under / 1.5, 0.02, 0.98), 5.0), fbDx * 0.45, fbDy * 0.6).g * smoothstep(hx + 0.16, hx - 0.1, abs(q.x - cx)) * 0.8 * (1.0 - far));
          col *= 1.0 - run * aged * (skin > 2.5 && skin < 4.5 ? 0.22 : 0.42) * vec3(0.92, 1.0, 1.08); col *= 1.0 - 0.10 * aged * smoothstep(0.45, 0.9, grain); }
        if (k2.z > 1.5 && k2.z < 2.5) { float pier = above(abs(q.x - cx) - (bw * 0.5 - 0.17 * bw), w.x); col = mix(col * 0.70, base * (0.98 + 0.12 * grain), pier); shade *= 1.0 - 0.35 * smoothstep(0.12, 0.0, abs(abs(q.x - cx) - (bw * 0.5 - 0.19 * bw))) * (1.0 - far); }
        if (skin > 4.5) { float jx = min(q.x, bw - q.x), jy = min(q.y, fh - q.y); col *= 1.0 - 0.38 * max(above(0.02 - jx, w.x), above(0.025 - jy, w.y)) * (1.0 - far); }
        // bands of stone: over the shops, and under the top floor
        if (skin > 1.5 && skin < 2.5 || k2.z > 4.5) { float s = min(abs(y0 - 0.12), abs(y0 - (nF - 1.0) * fh)); float band = above(0.16 - s, w.y); col = mix(col, trim, band * 0.8); shade *= 1.0 - 0.35 * smoothstep(0.42, 0.16, s) * (1.0 - band) * step(fract(y0 / fh), 0.9999); }
        // the opening
        float top = hi; if (k2.z > 2.5 && k2.z < 3.5) top = hi - hx + sqrt(max(0.0, hx * hx - (q.x - cx) * (q.x - cx)));
        vec2 wa = vec2(cx - hx, lo), wb = vec2(cx + hx, top); float open = ribbon ? above(q.y - lo, w.y) * above(top - q.y, w.y) : box(q, wa, wb, w); if (hx < 0.05 || nF < 0.5) open = 0.0;
        // round it: a painted or stone surround, a sill that catches the light and throws a shadow, a lintel
        if (!curtain && hx > 0.05) { float sx = above(hx + 0.10 - abs(q.x - cx), w.x); float sill = sx * above(q.y - (lo - 0.13), w.y) * above(lo - q.y, w.y); float under = sx * smoothstep(0.42, 0.0, lo - 0.13 - q.y) * step(q.y, lo - 0.13); float lint = above(hx + 0.12 - abs(q.x - cx), w.x) * above(q.y - top, w.y) * above(top + 0.24 - q.y, w.y); float jam = k2.z > 4.5 ? above(hx + 0.14 - abs(q.x - cx), w.x) * above(q.y - lo, w.y) * above(top - q.y, w.y) : 0.0;
          float st = ribbon ? 0.35 : 1.0; col = mix(col, trim, max(max(sill, lint * (skin < 1.5 || k2.z > 4.5 ? 0.9 : 0.45)), jam) * st * (1.0 - far)); shade *= 1.0 - 0.42 * under * (1.0 - far) * st; fbUpEdge = sill * 0.5; }
        if (open > 0.001) { // look in: the sides of the opening first, then what is at the back of it
          vec2 p = q + d.xy / d.z * dep; vec3 wall3 = base; vec3 seen; float rg = 0.8, mt = 0.0; vec3 em = vec3(0.0);
          bool side = !ribbon && abs(p.x - cx) > hx, up = p.y > top, dn = p.y < lo;
          if ((side || up || dn) && !curtain) { seen = (k2.z > 4.5 ? trim : wall3) * (up ? 0.38 : dn ? 1.05 : 0.62); }
          else { float fr = curtain ? 0.035 : 0.055; vec2 e = vec2(hx - abs(p.x - cx), min(p.y - lo, top - p.y)); float bar = max(ribbon ? 0.0 : above(fr - e.x, w.x), above(fr - e.y, w.y));
            if (k2.x < 0.5) bar = max(bar, above(0.035 - abs(p.y - mix(lo, top, 0.5)), w.y)); else if (k2.x < 1.5) { bar = max(bar, above(0.045 - abs(p.x - cx), w.x)); bar = max(bar, above(0.025 - abs(p.y - mix(lo, top, 0.68)), w.y)); } else if (k2.x < 2.5) { float n3 = max(1.0, floor(bw / 1.15 + 0.5)); float mx = abs(fract(q.x / bw * n3 + 0.5) - 0.5) * bw / n3; bar = max(bar, above(0.035 - mx, w.x)); }
            vec3 frame = curtain ? base * 0.35 + 0.03 : k2.y > 0.5 && k2.y < 1.5 || k2.z > 4.5 ? vec3(0.62, 0.60, 0.55) : mix(vec3(0.05, 0.055, 0.06), vec3(0.42, 0.40, 0.36), step(0.5, h1(seed * 13.0)));
            float on = step(curtain ? 0.66 : 0.60, cell); if (curtain) on = max(on, step(0.88, h2(vec2(fl, floor(bx / 6.0)) + seed)) * 0.8);
            vec3 sz = vec3(bw, fh, curtain ? 7.0 : 4.2); vec3 in3 = room(vec3(clamp(ribbon || curtain ? q.x + d.x / d.z * dep : p.x, 0.01, bw - 0.01), clamp(p.y, 0.01, fh - 0.01), 0.0), d, sz, cell * 91.0, 1.0);
            // blinds part of the way down, and curtains drawn to the sides
            float bl = step(0.52, cell2) * (0.15 + 0.75 * h1(cell2 * 77.0)); float blind = above(p.y - mix(top, lo, bl), w.y) * step(0.52, cell2); vec3 cloth = mix(vec3(0.66, 0.62, 0.53), vec3(0.50, 0.52, 0.53), step(0.8, cell)) * (0.92 + 0.08 * step(0.5, fract(p.y / 0.07))); float drape = curtain ? 0.0 : step(cell2, 0.30) * above(abs(p.x - cx) - hx * (0.42 + 0.4 * cell), w.x); cloth = mix(cloth, mix(vec3(0.52, 0.42, 0.33), vec3(0.62, 0.60, 0.56), step(0.5, cell)) * (0.8 + 0.2 * sin(p.x * 60.0)), drape);
            float cover = max(blind, drape); vec3 inside = mix(in3 * 0.20, cloth * 0.42, cover * (curtain ? 0.7 : 1.0)); vec3 lampC = cell2 < 0.62 ? vec3(1.0, 0.70, 0.38) : cell2 < 0.86 ? vec3(1.0, 0.86, 0.66) : vec3(0.70, 0.85, 1.0);
            em = mix(in3, cloth * 0.75, cover) * lampC * on * uDark * (curtain ? 0.85 : 1.15) * (0.45 + 0.8 * h1(cell * 13.0));
            // the shadow of the lintel and of the side the sun is on, thrown on the glass
            if (S.z > 0.02 && !curtain) { vec2 off = S.xy / S.z * dep; float sh = max(above(p.y - (top - off.y), 0.03), ribbon ? 0.0 : above((S.x > 0.0 ? 1.0 : -1.0) * (p.x - cx) - (hx - abs(off.x)), 0.03)); inside *= 1.0 - 0.45 * sh * uSunOn; }
            seen = mix(curtain ? mix(base * 0.55, inside, 0.45) : inside, frame, bar); em *= 1.0 - bar; rg = mix(0.05, 0.5, bar); mt = (1.0 - bar) * (curtain ? 0.72 : 0.16); fbTilt = (vec2(h1(cell * 71.0), h1(cell2 * 71.0)) - 0.5) * (curtain ? 0.022 : 0.030) * (1.0 - bar); }
          if (uRich > 0.5 && mt > 0.0 && !curtain && far < 0.95) em += mirror(D, normalize(N + Tn * fbTilt.x * 2.0 + vec3(0.0, 0.0, fbTilt.y * 2.0)), vM.y, seed);
          col = mix(col, seen, open); shade = mix(shade, 1.0, open); fbRough = mix(fbRough, rg, open); fbMetal = mt * open; fbEmit = em * open; fbBump *= 1.0 - open; }
        else if (curtain) { col = base * (0.42 + 0.1 * cell); fbRough = 0.25; fbMetal = 0.55; }
        // iron: a balcony the length of the front at two floors, and a rail at each window
        if (k2.z > 0.5 && k2.z < 1.5 && hx > 0.05) { bool longB = fl == 1.0 || fl == nF - 1.0; float in1 = longB ? 1.0 : above(hx + 0.12 - abs(q.x - cx), w.x); vec2 r = q; float zone = in1 * above(1.0 - r.y, w.y) * above(r.y - 0.06, w.y); float bars2 = above(0.014 - abs(fract(vM.x / 0.12) - 0.5) * 0.12, w.x) * (1.0 - smoothstep(0.03, 0.09, w.x)) + 0.22 * smoothstep(0.03, 0.09, w.x); float rail = max(above(0.03 - abs(r.y - 0.98), w.y), above(0.02 - abs(r.y - 0.14), w.y)); float curl = above(0.02 - abs(length(vec2(fract(vM.x / 0.48) - 0.5, (r.y - 0.52) / 0.48) * 0.48) - 0.17), w.x) * (1.0 - smoothstep(0.03, 0.09, w.x)); col = mix(col, vec3(0.022, 0.024, 0.026), zone * clamp(max(max(bars2, rail), curl), 0.0, 1.0) * (1.0 - 0.6 * far)); fbEmit *= 1.0 - zone * max(bars2, rail); if (longB) { col = mix(col, trim * 0.9, above(0.10 - q.y, w.y)); float us = fh - q.y; } }
        // air-conditioners under some windows
        if (k2.z > 3.5 && k2.z < 4.5 && cell2 > 0.62 && L > 2.5) { vec2 a = q - vec2(cx + hx * 0.35, lo - 0.42); float u = above(0.40 - abs(a.x), w.x) * above(0.27 - abs(a.y), w.y); float fan = above(0.19 - length(a - vec2(0.1, 0.0)), w.x); col = mix(col, mix(vec3(0.60, 0.60, 0.57), vec3(0.20), fan * (0.6 + 0.4 * step(0.5, fract(a.y / 0.05)))), u * (1.0 - far)); shade *= 1.0 - 0.4 * above(0.42 - abs(a.x - 0.06), w.x) * smoothstep(-0.62, -0.27, a.y) * step(a.y, -0.27) * (1.0 - far); fbRough = mix(fbRough, 0.6, u); fbEmit *= 1.0 - u; }
        // the last metre under the roof is in the cornice's shade
        if (!curtain) shade *= 1.0 - 0.38 * smoothstep(1.3, 0.35, H - vM.y);
        if (shop < 0.5) col *= mix(0.70, 1.0, smoothstep(0.0, 2.2, vM.y));
      }
      if (!(vM.y < shop) && vM.y >= 0.0) { // far off, single windows are lost, but a wall is still not one flat tone: rooms lit and dark in clumps, a floor of plant
        float gone = smoothstep(0.35, 1.0, max(fw.x, fw.y)); if (gone > 0.0) { vec2 big = vec2(floor(vM.x / (bw * 3.0)), floor((vM.y - shop) / (fh * 2.0))); col *= 1.0 + gone * (0.42 * (h2(big + seed * 19.0) - 0.5) + 0.26 * (step(0.5, fract((vM.y - shop) / (fh * 2.0))) - 0.5)) * (1.0 - smoothstep(2.0, 5.0, fw.y)); if (h1(floor(vM.y / (fh * 14.0)) + seed) > 0.5 && fract(vM.y / (fh * 14.0)) < 0.09) col *= 1.0 - 0.35 * gone; } }
      col = max(col, vec3(0.0)) * shade; diffuseColor.rgb = col; if (!(vM.y < shop)) fbTilt += fbBump * 0.85; }`;

  function make(T, o = {}) {
    const pos = [], nor = [], aM = [], aA = [], aB = [], col = [], idx = [], bits = { cornice: { pos: [], nor: [], col: [], idx: [] }, boxes: [] }, tint = new T.Color(), white = new T.Color(1, 1, 1); let walls = 0;
    // one wall from a to b (metres), z0 to z1. shopH: how much of its foot is shops (0: none). lean: how far its top leans in (a mansard)
    const wall = (ax, ay, bx, by, z0, z1, kind, seed, c, shopH = 0, top = null) => { const L = Math.hypot(bx - ax, by - ay), H = z1 - z0; if (L < 0.05 || H < 0.2) return; const K = KINDS[kind] || KINDS.panel, k = pos.length / 3, nx = (by - ay) / L, ny = -(bx - ax) / L, bays = Math.max(1, Math.round(L / K.bay)), floors = Math.max(1, Math.round((H - shopH) / K.floor)), t = top || [ax, ay, bx, by];
      pos.push(ax, ay, z0, bx, by, z0, t[2], t[3], z1, t[0], t[1], z1); for (let i = 0; i < 4; i++) { nor.push(nx, ny, 0); aA.push(L, H, seed, INDEX[kind] ?? INDEX.panel); aB.push(L / bays, (H - shopH) / floors, shopH, 0); col.push(c.r, c.g, c.b); } aM.push(0, 0, L, 0, L, H, 0, H); idx.push(k, k + 1, k + 2, k, k + 2, k + 3); walls++; };
    // the colour of a building: one of its kind's own, shifted by the shade the city's list gives it
    const colour = (kind, seed, shade) => { const K = KINDS[kind] || KINDS.panel; tint.setHex(K.col[Math.floor(seed * 997) % K.col.length]); if (shade != null) { white.setHex(shade); tint.multiply(white); } return tint.offsetHSL(0, (seed * 31 % 1 - 0.5) * 0.05, (seed * 57 % 1 - 0.5) * 0.07).clone(); };
    // an outline moved out (or in, if by is negative) by so many metres, corners kept square
    const ring = (pts, by) => pts.map((p, i) => { const a = pts[(i - 1 + pts.length) % pts.length], b = pts[(i + 1) % pts.length]; let ux = p.x - a.x, uy = p.y - a.y, vx = b.x - p.x, vy = b.y - p.y; const lu = Math.hypot(ux, uy) || 1, lv = Math.hypot(vx, vy) || 1; ux /= lu; uy /= lu; vx /= lv; vy /= lv; const nx = uy + vy, ny = -ux - vx, l = Math.hypot(nx, ny) || 1, cos = Math.max(by < 0 ? 0.8 : 0.5, (uy * nx - ux * ny) / l); return { x: p.x + nx / l * by / cos, y: p.y + ny / l * by / cos }; });
    // an outline moved in that is still a clean one: every side runs the way it did and is not turned inside out (or null)
    const inset = (pts, by) => { const q = ring(pts, -by); for (let i = 0; i < pts.length; i++) { const j = (i + 1) % pts.length, ax = pts[j].x - pts[i].x, ay = pts[j].y - pts[i].y, bx = q[j].x - q[i].x, bz = q[j].y - q[i].y; if (ax * bx + ay * bz < 0.12 * (ax * ax + ay * ay) - 0.02) return null; } return q; };
    // a cornice round the top of a wall: four steps out and back
    const cornice = (pts, z, c, big = 1) => { const B = bits.cornice, prof = [[0.02, -0.95], [0.14, -0.86], [0.18, -0.5], [0.46, -0.3], [0.5, -0.02], [0.02, 0.0]].map(([a, b]) => [a * big, b * big]), rings = prof.map(([d, dz]) => ring(pts, d).map(p => [p.x, p.y, z + dz])), m = pts.length;
      for (let j = 0; j + 1 < prof.length; j++) for (let i = 0; i < m; i++) { const a = rings[j][i], b = rings[j][(i + 1) % m], d = rings[j + 1][(i + 1) % m], e = rings[j + 1][i], k = B.pos.length / 3, L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = (b[1] - a[1]) / L, ny = -(b[0] - a[0]) / L, dd = prof[j + 1][0] - prof[j][0], dz = prof[j + 1][1] - prof[j][1], s = Math.hypot(dd, dz) || 1; B.pos.push(...a, ...b, ...d, ...e); for (let q = 0; q < 4; q++) { B.nor.push(nx * dz / s, ny * dz / s, -dd / s); B.col.push(c.r, c.g, c.b); } B.idx.push(k, k + 1, k + 2, k, k + 2, k + 3); } };
    const addBox = (x, y, z, l, w, h, rot, hex, tilt = 0) => bits.boxes.push([x, y, z, l, w, h, rot, hex, tilt]);
    // what hangs on a front beside the street: from a to b is the wall, z how high the building is
    const NEON = o.neon || [0xff3a4a, 0x35d0ff, 0xffd23f, 0x4dff9a], CLOTH = [0x7a1420, 0x14402c, 0x1a2c52, 0xb9a888, 0x2a2a2d, 0x8a5a1c];
    const street = (a, b, h, kind, seed, shopH, floorH) => { const L = Math.hypot(b.x - a.x, b.y - a.y); if (L < 4) return; const tx = (b.x - a.x) / L, ty = (b.y - a.y) / L, nx = ty, ny = -tx, rot = Math.atan2(ty, tx); let s = Math.floor(seed * 2147483) + 1; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
      if (shopH) { const n = Math.max(1, Math.round(L / 5.6)), sw = L / n; for (let i = 0; i < n; i++) { const m = (i + 0.5) * sw, q = r(); if (q < 0.42) addBox(a.x + tx * m + nx * 0.62, a.y + ty * m + ny * 0.62, 2.96, sw - 0.5, 1.35, 0.05, rot, CLOTH[Math.floor(r() * CLOTH.length)], 0.42); if (r() < 0.3) { const e = (i + 0.92) * sw; addBox(a.x + tx * e + nx * 0.62, a.y + ty * e + ny * 0.62, 3.9 + r() * 0.8, 0.09, 0.95, 0.7 + r() * 0.8, rot, o.night && !(WORDS[o.city] && WORDS[o.city].blades) && r() < 0.6 ? -NEON[Math.floor(r() * NEON.length)] : CLOTH[Math.floor(r() * CLOTH.length)]); } } }
      // the upright signs of a street that lives at night, hung out from the wall one after another at their own heights
      const lists = WORDS[o.city] && WORDS[o.city].blades; if (lists && shopH && h > 8) { const n = Math.floor(L / 4.6); for (let i = 0; i < n; i++) { if (r() < 0.38) continue; const m = (i + 0.3 + r() * 0.4) * L / n, tall = Math.min(h - shopH - 0.6, 3.2 + r() * (o.city === 'tokyo' ? 5.5 : 4)), wide = tall / 5 * (0.95 + r() * 0.3), z0 = shopH + 0.4 + r() * Math.max(0, Math.min(6, h - shopH - tall - 1)), out = wide / 2 + 0.45; if (tall < 2.6) continue; (bits.blades = bits.blades || []).push([a.x + tx * m + nx * out, a.y + ty * m + ny * out, z0, wide, tall, nx, ny, Math.floor(r() * 16)]); addBox(a.x + tx * m + nx * out, a.y + ty * m + ny * out, z0 + tall / 2, 0.2, wide + 0.06, tall + 0.06, rot, 0x15171c); } }
      // an iron fire escape down the front of a brick block
      if (o.escapes && (kind === 'brick' || kind === 'brownbrick') && h > 13 && h < 34 && L > 7 && r() < 0.5) { const m = L * (0.3 + r() * 0.4), iron = 0x1d1f22, floors = Math.min(8, Math.floor((h - 5) / floorH)); for (let j = 0; j < floors; j++) { const z = (shopH || floorH) + j * floorH + 0.3, at = (u, v, zz, l, w, hh, t) => addBox(a.x + tx * (m + u) + nx * v, a.y + ty * (m + u) + ny * v, zz, l, w, hh, rot, iron, t || 0); at(0, 0.55, z, 3.4, 1.0, 0.05); at(0, 1.04, z + 0.95, 3.4, 0.04, 0.04); at(0, 1.04, z + 0.5, 3.4, 0.03, 0.03); for (const u of [-1.7, -0.85, 0, 0.85, 1.7]) at(u, 1.04, z + 0.48, 0.03, 0.03, 0.95); if (j + 1 < floors) bits.boxes.push([a.x + tx * m + nx * 0.8, a.y + ty * m + ny * 0.8, z + floorH / 2, 0.06, 0.55, Math.hypot(floorH, 2.2), rot, iron, 0, (j % 2 ? 1 : -1) * Math.atan2(2.2, floorH)]); } } };
    // a timber water tank on its legs
    const tank = (x, y, z, k) => { bits.tanks = bits.tanks || []; bits.tanks.push([x, y, z, k]); };

    const kindOf = k => KINDS[k] ? k : 'panel';
    // On a hill (city.js): what has been drawn since `from` goes up by dz, and the foot of a wall that stands on the ground runs on down to it
    const mark = () => ({ w: pos.length, c: bits.cornice.pos.length, b: bits.boxes.length, t: (bits.tanks || []).length });
    const raise = (from, dz, ground) => { for (let i = from.w / 3; i < pos.length / 3; i += 4) for (let j = 0; j < 4; j++) { const k = i + j, z = pos[k * 3 + 2]; if (j < 2) { const foot = z < 1 ? Math.min(dz + z, ground(pos[k * 3], pos[k * 3 + 1]) - 0.4) : dz + z - 6; pos[k * 3 + 2] = foot; aM[k * 2 + 1] = foot - dz - z; } else pos[k * 3 + 2] = z + dz; }
      for (let i = from.c + 2; i < bits.cornice.pos.length; i += 3) bits.cornice.pos[i] += dz; for (let i = from.b; i < bits.boxes.length; i++) bits.boxes[i][2] += dz; for (let i = from.t; i < (bits.tanks || []).length; i++) bits.tanks[i][2] += dz; };
    return { kindOf, wall, colour, ring, inset, cornice, street, tank, mark, raise, get walls() { return walls; },
      mesh(scene) { const g = new T.BufferGeometry(), F = (n, a, k) => g.setAttribute(n, new T.Float32BufferAttribute(a, k)); F('position', pos, 3); F('normal', nor, 3); F('aM', aM, 2); F('aA', aA, 4); F('aB', aB, 4); F('color', col, 3); g.setIndex(idx);
        const U = { uRich: window.FBRich || { value: 1 }, uSigns: { value: signs(T, (WORDS[o.city] || {}).shops || SHOPS0) }, uSkin: { value: even(T, 255 / 2) }, uSkinN: { value: even(T, 128) }, uSkyC: { value: new T.Color(o.sky ?? 0x9fc0e6).multiplyScalar(o.night ? 0.03 : o.wet || o.dull ? 0.55 : 0.95) }, uStreetC: { value: new T.Color(o.across ?? 0x8a7a68).multiplyScalar(o.night ? 0.03 : 0.42) }, uSunW: { value: o.sun ? o.sun.clone() : new T.Vector3(0.4, -0.5, 0.7) }, uDark: { value: o.night ? 1 : o.wet ? 0.45 : 0 }, uSunOn: { value: o.night || o.wet || o.dull ? 0 : 1 } };
        // the photographed surfaces arrive a moment later; until then every wall is its own plain colour
        if (o.base) { (scene.userData.fbWait = scene.userData.fbWait || []).push(layers(T, o.base + 'walls.jpg').then(t => { if (t) U.uSkin.value = t; }), layers(T, o.base + 'walls-n.jpg').then(t => { if (t) U.uSkinN.value = t; })); }
        const mat = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0, envMapIntensity: 1 });
        mat.onBeforeCompile = sh => { Object.assign(sh.uniforms, U); sh.vertexShader = 'attribute vec2 aM; attribute vec4 aA, aB; varying vec2 vM; varying vec3 vFbQ; flat varying vec4 vA; flat varying vec4 vB;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvM = aM; vA = aA; vB = aB; vFbQ = (modelMatrix * vec4(position, 1.0)).xyz;');
          sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + HEAD + SKIN).replace('#include <color_fragment>', BODY).replace('#include <roughnessmap_fragment>', 'float roughnessFactor = fbRough;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = fbMetal;')
            .replace('#include <normal_fragment_maps>', '{ vec3 tV = normalize((viewMatrix * vec4(-(vec4(normal, 0.0) * viewMatrix).y, (vec4(normal, 0.0) * viewMatrix).x, 0.0, 0.0)).xyz), uV = normalize((viewMatrix * vec4(0.0, 0.0, 1.0, 0.0)).xyz); normal = normalize(normal + tV * fbTilt.x + uV * (fbTilt.y + fbUpEdge)); }')
            .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += fbEmit;'); }; mat.customProgramCacheKey = () => 'fronts';
        const m = new T.Mesh(g, mat); m.castShadow = true; m.receiveShadow = true; m.name = 'fronts'; scene.add(m);
        const C = bits.cornice; if (C.idx.length) { const cg = new T.BufferGeometry(); cg.setAttribute('position', new T.Float32BufferAttribute(C.pos, 3)); cg.setAttribute('normal', new T.Float32BufferAttribute(C.nor, 3)); cg.setAttribute('color', new T.Float32BufferAttribute(C.col, 3)); cg.setIndex(C.idx); const cm = new T.Mesh(cg, new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: T.DoubleSide })); cm.castShadow = true; cm.receiveShadow = true; scene.add(cm); }
        const d = new T.Object3D(); d.rotation.order = 'ZXY'; const B = new T.BoxGeometry(1, 1, 1), put = (list, mat, colour) => { if (!list.length) return; const im = new T.InstancedMesh(B, mat, list.length); list.forEach((b, i) => { d.position.set(b[0], b[1], b[2]); d.rotation.set(b[8] ? -b[8] : 0, b[9] || 0, b[6]); d.scale.set(b[3], b[4], b[5]); d.updateMatrix(); im.setMatrixAt(i, d.matrix); im.setColorAt(i, colour(b[7])); }); im.castShadow = true; im.receiveShadow = true; im.frustumCulled = false; scene.add(im); };
        const tc = new T.Color(); put(bits.boxes.filter(b => b[7] >= 0), new T.MeshStandardMaterial({ roughness: 0.8 }), h => tc.setHex(h)); put(bits.boxes.filter(b => b[7] < 0), new T.MeshBasicMaterial({}), h => tc.setHex(-h).multiplyScalar(1.7));
        if (bits.blades) { const p = [], u = [], ix = []; bits.blades.forEach(([x, y, z, w, hh, nx, ny, i], k) => { for (const s of [1, -1]) { const ox = -ny * 0.12 * s, oy = nx * 0.12 * s, k0 = p.length / 3; /* seen from either side, its letters the right way round */ const e = s * w / 2; p.push(x + ox + nx * e, y + oy + ny * e, z, x + ox - nx * e, y + oy - ny * e, z, x + ox - nx * e, y + oy - ny * e, z + hh, x + ox + nx * e, y + oy + ny * e, z + hh); u.push(i / 16, 0, (i + 1) / 16, 0, (i + 1) / 16, 1, i / 16, 1); ix.push(k0, k0 + 1, k0 + 2, k0, k0 + 2, k0 + 3); } });
          const bg = new T.BufferGeometry(); bg.setAttribute('position', new T.Float32BufferAttribute(p, 3)); bg.setAttribute('uv', new T.Float32BufferAttribute(u, 2)); bg.setIndex(ix); const bm = new T.Mesh(bg, new T.MeshBasicMaterial({ map: boards(T, WORDS[o.city].blades, NEON), side: T.DoubleSide, color: new T.Color(1, 1, 1).multiplyScalar(o.night ? 0.8 : 0.8) })); bm.frustumCulled = false; bm.name = 'blades'; scene.add(bm); }
        if (bits.tanks) { const wood = new T.MeshStandardMaterial({ color: 0x6b4e37, roughness: 0.95 }), parts = [[new T.CylinderGeometry(1.5, 1.6, 3.0, 14), 3.6, wood], [new T.ConeGeometry(1.7, 1.1, 14), 5.65, new T.MeshStandardMaterial({ color: 0x4a4643, roughness: 0.9 })], [new T.CylinderGeometry(1.35, 1.5, 2.1, 4, 1, true), 1.05, new T.MeshStandardMaterial({ color: 0x33302e, roughness: 0.8, wireframe: false, side: T.DoubleSide, transparent: false })]]; for (const [geo, z, mt] of parts) { geo.rotateX(Math.PI / 2); const im = new T.InstancedMesh(geo, mt, bits.tanks.length); bits.tanks.forEach(([x, y, z0, k], i) => { d.position.set(x, y, z0 + z * k); d.rotation.set(0, 0, x); d.scale.setScalar(k); d.updateMatrix(); im.setMatrixAt(i, d.matrix); }); im.castShadow = true; im.frustumCulled = false; scene.add(im); } }
        return m; } };
  }
  // The same weathered stone for the plain parts of a landmark: laid from the side each face looks to, in metres, with rain marks down it
  let stone = null;
  const weather = (T, mat, base) => { if (!stone) stone = { uSkin: { value: even(T, 255 / 2) }, uRich: window.FBRich || { value: 1 } }; layers(T, base + 'walls.jpg').then(t => { if (t) stone.uSkin.value = t; }); const was = mat.onBeforeCompile;
    mat.onBeforeCompile = function (sh, r) { if (was) was.call(this, sh, r); Object.assign(sh.uniforms, stone); sh.vertexShader = 'varying vec3 vFbP, vFbO;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n{ vec4 q = vec4(position, 1.0); vec3 o = normal;\n#ifdef USE_INSTANCING\nq = instanceMatrix * q; o = mat3(instanceMatrix) * o;\n#endif\nvFbP = (modelMatrix * q).xyz; vFbO = mat3(modelMatrix) * o; }');
      sh.fragmentShader = 'uniform sampler2DArray uSkin; uniform float uRich; varying vec3 vFbP, vFbO;\n' + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
        { vec3 a = abs(vFbO); vec2 at = a.z > max(a.x, a.y) ? vFbP.xy : a.x > a.y ? vFbP.yz : vFbP.xz; vec3 big = texture(uSkin, vec3(at * 0.083, 2.0)).rgb; diffuseColor.rgb *= pow(4.0 * big * big, vec3(0.42)) * vec3(1.13, 1.06, 0.95);
          if (uRich > 0.5) { vec3 fine = texture(uSkin, vec3(at * 0.36, 2.0)).rgb; diffuseColor.rgb *= pow(4.0 * fine * fine, vec3(0.36)); if (a.z < 0.5 * max(a.x, a.y)) { float run = texture(uSkin, vec3(at.x * 0.11, at.y * 0.055, 5.0)).r; diffuseColor.rgb *= 1.0 - 0.22 * run; vec2 g = at / vec2(1.6, 0.8), w = fwidth(g); g.x += 0.5 * mod(floor(g.y), 2.0); vec2 q = min(fract(g), 1.0 - fract(g)); float line = max(smoothstep(0.012 + w.x, 0.004, q.x), smoothstep(0.022 + w.y, 0.008, q.y)); diffuseColor.rgb *= 1.0 - 0.30 * line * (1.0 - smoothstep(0.08, 0.35, w.y)); } } }`); }; mat.customProgramCacheKey = () => 'weather'; return mat; };

  window.FBFronts = { make, weather, KINDS };
})();
