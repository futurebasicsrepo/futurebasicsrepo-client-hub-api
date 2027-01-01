/* City Circuit: the adverts (docs/race.md, "The adverts").
 *
 * What Future Basics puts up around the cities are campaigns, not pack shots: each has a line of its own, a layout of its own and, where there is one,
 * somebody in the picture. Two kinds of thing are advertised, turn about:
 *
 *   - What the shop is selling today, read from the shop's own public list of products as the game opens (the same list the store in the game hangs on
 *     its wall, store.js). Nothing of it is kept in the game, so a new product is on the posters the next time somebody plays. A product's campaign
 *     (CAMPAIGNS, by its handle) says which of its own photographs to use: the one with it on somebody, if the shop has one. A product with no campaign
 *     yet gets a layout and a line by its turn and its kind. What is sold out is not advertised, nor is anything the store leaves out (memberships,
 *     services, anything marked for a client). Every piece of clothing and every shoe advertised is one of these: a real one.
 *   - Things made up for the game, none of them clothing or shoes: a deck, a helmet, a bicycle, a scooter. Each is the game's own model photographed
 *     with one of the game's own people carrying, holding or riding it (scripts/race/ads/shots.mjs → real/ad-<shot>-on.webp, cut out from its
 *     background; real/ad-<shot>.webp is the thing alone, for the small strips). They have a name and a line, and no price, as nobody can buy one.
 *
 * A poster is drawn here, on a canvas, in one of three shapes: tall (a bus shelter, a panel on the pavement), wide (a wall) and a strip (the boards
 * along a race). A tall one is in one of six layouts (LOOKS). It is drawn at once with what is known, and again as the shop's list and each photograph
 * come. If the shop cannot be reached, the made-up things are all that is advertised.
 *
 *   FBAds.MADE, FBAds.CAMPAIGNS, FBAds.LOOKS → the made-up things; the campaigns, by the shop's handle; the layouts' names
 *   FBAds.from(products)                     → adverts for what FBStore.tidy made of the shop's list (no browser: a test reads it)
 *   FBAds.mix(live, made)                    → the two, turn about, the shop's first
 *   FBAds.turn(i, n, from, most)             → which of n adverts the i-th place shows: `most` of them one after another, starting at `from`
 *   FBAds.fit(w, h, W, H, fx, fy)            → a photograph filling a space, kept round the point (fx, fy) of it: [sx, sy, sw, sh]
 *   FBAds.float(w, h, W, H)                  → a cut-out stood in a space: [x, y, w, h]
 *   FBAds.use(shop, base)                    → asks the shop, once; Promise of the adverts. base: where the made-up things' pictures are
 *   FBAds.texture(T, shape, i, from, px)     → the i-th place's poster, px wide, for a material's map (one picture to an advert, shared)
 *   FBAds.strips(canvas, cells, from, done)  → posters as strips, drawn into somebody else's canvas as they can be: cells [[x, y, w, h, i], …];
 *                                              done(last) after each
 */
(function () {
  'use strict';
  const FONT = '"Space Grotesk",Arial,sans-serif', MOST = 8, TAU = Math.PI * 2; // (each poster is a picture of its own on the graphics chip, so a city shows this many)
  const INK = '#141416', BONE = '#f1efea', RED = '#c1121f', NAVY = '#1d2f55', GOLD = '#f6c343', GREEN = '#0d7a56', SKY = '#b7cde8', CLAY = '#d9643a';
  const LOOKS = ['bleed', 'block', 'stack', 'stamp', 'frame', 'cut'];
  // the paper a product with no campaign is printed on, by turns: [behind the words, the words, the sticker]
  const PAPER = [[BONE, INK, RED], [INK, BONE, GOLD], [RED, BONE, GOLD], [NAVY, BONE, CLAY], [GOLD, INK, RED], [GREEN, BONE, GOLD]];
  // Made up for the game, and none of it clothing or shoes (those on a poster are the shop's own). head: the word across the poster
  const MADE = [
    { id: 'deck', made: true, look: 'cut', name: 'PARKWAY 8.25', head: 'PARKWAY', line: 'Seven plies of maple.', shot: 'deck', ground: NAVY, ink: BONE, accent: GOLD },
    { id: 'lid', made: true, look: 'cut', name: 'CIRCUIT LID', head: 'CIRCUIT', line: 'For the fast part.', shot: 'lid', ground: BONE, ink: RED, accent: INK },
    { id: 'bicycle', made: true, look: 'cut', name: 'CROSSTOWN', head: 'CROSSTOWN', line: 'Three gears. One city.', shot: 'bicycle', ground: GREEN, ink: BONE, accent: GOLD },
    { id: 'scooter', made: true, look: 'cut', name: 'KERBSIDE 125', head: 'KERBSIDE', line: 'Park it anywhere.', shot: 'scooter', ground: SKY, ink: INK, accent: RED },
  ];
  /* The shop's campaigns, by a product's handle. look: the layout. head: the line (a new line where it breaks). pick: which of the product's own
   * photographs, by a piece of its file's name or by its place, the first that is there (else its first photograph); more: others, for a layout that
   * shows three. focus: the point of the photograph to keep when it is cropped, as parts of its width and height. */
  const CAMPAIGNS = {
    'linear-progress-hat': { look: 'bleed', head: 'STRIKE\nTHE NON.', sub: 'Struck out by hand. No two the same.', pick: ['worn'], focus: [0.5, 0.45], ground: INK, ink: BONE, accent: RED },
    'non-linear-progress-crew-neck': { look: 'stack', head: 'THE LONG\nWAY ROUND.', pick: ['front'], more: ['chest', 'patch'], ground: INK, ink: BONE, accent: CLAY },
    'saturday-button-up': { look: 'block', head: 'EVERY DAY\nIS SATURDAY.', pick: ['on-model', 'model', 'worn'], focus: [0.5, 0.26], ground: SKY, ink: INK, accent: RED },
    'collegiate-t-shirt-1': { look: 'stamp', head: 'MAJOR:\nUNDECLARED.', ground: RED, ink: BONE, accent: GOLD },
    'non-linear-evolution-t-shirt': { look: 'frame', head: 'EVOLVE SIDEWAYS.', ground: GOLD, ink: INK, accent: RED },
    'future-basics-flyer-pant': { look: 'block', head: 'BUTTONS\nAT THE HEM.', pick: ['buttonhem', 'hem'], focus: [0.62, 0.7], ground: NAVY, ink: BONE, accent: GOLD },
    'future-basics-flyer-jacket': { look: 'bleed', head: 'GATE\nTO GATE.', pick: [4], focus: [0.5, 0.3], ground: INK, ink: BONE, accent: GOLD },
    'cytoshift-trainer': { look: 'bleed', head: 'MADE\nTO MOVE.', pick: ['snkr-2', 'snkr-3', 'snkr'], focus: [0.5, 0.5], ground: INK, ink: BONE, accent: '#19c58a' },
  };
  // a product with no campaign yet: a line by its kind, a layout and a paper by its turn
  const LINES = [[/hat|cap|beanie/i, 'HEAD\nFIRST.'], [/tee|t-shirt/i, 'WEAR IT\nOUT.'], [/sweat|crew|hood/i, 'LAYER\nUP.'], [/shirt/i, 'BUTTON\nUP.'], [/pant|trouser|short/i, 'LEGS,\nSORTED.'], [/jacket|coat/i, 'ZIP\nAND GO.'], [/sneaker|shoe|trainer/i, 'MADE\nTO MOVE.'], [/deck|skate/i, 'ROLL\nOUT.']];
  const WORN = /worn|on-?model|model|lifestyle|lookbook/i, GIF = /\.gif(\?|$)/i, TURNS = ['block', 'stamp', 'frame', 'block'], file = src => String(src).split('?')[0].split('/').pop().toLowerCase();
  function plain(p, all, n) { const worn = all.findIndex(i => WORN.test(file(i.src))), line = LINES.find(([re]) => re.test(p.type || '') || re.test(p.title || '')), paper = PAPER[n % PAPER.length]; return { look: worn >= 0 ? 'bleed' : TURNS[n % TURNS.length], head: line ? line[1] : 'NEW IN\nTHE SHOP.', pick: worn >= 0 ? [worn] : [0], focus: worn >= 0 ? [0.5, 0.3] : [0.5, 0.5], ground: paper[0], ink: paper[1], accent: paper[2] }; }
  const price = v => '$' + (Math.round(v * 100) % 100 ? v.toFixed(2) : String(Math.round(v)));
  // what can be bought, first come; a name is said once, in capitals, and kept to a line
  function from(products) {
    const seen = new Set(), out = []; for (const p of Array.isArray(products) ? products : []) { if (!p || !p.left || !p.title) continue; const all = (p.images && p.images.length ? p.images : p.image ? [{ src: p.image }] : []).filter(i => i && i.src && !GIF.test(i.src)); if (!all.length) continue;
      const name = String(p.title).replace(/\s+/g, ' ').trim().toUpperCase(); if (seen.has(name)) continue; seen.add(name);
      const c = CAMPAIGNS[p.handle] || plain(p, all, out.length), find = want => { for (const w of want || []) { const im = typeof w === 'number' ? all[w] : all.find(i => file(i.src).includes(w)); if (im) return im; } return null; }, main = find(c.pick) || all[0], more = (c.more || []).map(w => find([w])).filter(im => im && im !== main);
      out.push({ id: p.handle, made: false, name: name.length > 30 ? name.slice(0, 29).trimEnd() + '…' : name, line: price(p.price), head: c.head, sub: c.sub || '', look: c.look === 'stack' && more.length < 2 ? 'block' : c.look, ground: c.ground, ink: c.ink, accent: c.accent, focus: c.focus || [0.5, 0.5], pics: [main.src, ...more.map(m => m.src)], thumb: all[0].src }); }
    return out;
  }
  // turn about, the shop's first; when one kind runs out the other carries on
  function mix(live, made = MADE) { const out = []; for (let k = 0; k < Math.max(live.length, made.length); k++) { if (live[k]) out.push(live[k]); if (made[k]) out.push(made[k]); } return out; }
  const turn = (i, n, from = 0, most = MOST) => { if (n < 1) return 0; const m = Math.min(n, most); return (((from % n) + n) % n + ((i % m) + m) % m) % n; };
  function fit(w, h, W, H, fx = 0.5, fy = 0.5) { const a = W / H; let sw = w, sh = w / a; if (sh > h) { sh = h; sw = h * a; } return [(w - sw) * fx, (h - sh) * fy, sw, sh]; }
  function float(w, h, W, H) { const a = w / h; let dw = W * 0.86, dh = dw / a; if (dh > H * 0.76) { dh = H * 0.76; dw = dh * a; } return [(W - dw) / 2, (H - dh) / 2, dw, dh]; }

  // ---------- the shop's list, and the photographs ----------
  let asked = null, key = '', ads = mix([]), baseNow = ''; const photos = new Map();
  function use(shop, base) { const s = String(shop || 'https://thefuturebasics.com').replace(/\/$/, ''); if (base) baseNow = base; if (asked && s === key) return asked; key = s; ads = mix([]);
    asked = (window.FBStore ? window.FBStore.catalog(s) : Promise.resolve([])).then(list => { if (s === key) ads = mix(from(list)); return ads; }, () => ads); return asked; }
  const sized = (url, w) => url + (url.includes('?') ? '&' : '?') + 'width=' + w;
  // a photograph, asked for once; let go of a while after it came, as every poster that wants it has drawn it by then
  function load(u) { if (!photos.has(u)) photos.set(u, new Promise(ok => { const im = new Image(); im.crossOrigin = 'anonymous'; im.onload = () => ok(im); im.onerror = () => ok(null); im.src = u; }).then(im => { setTimeout(() => photos.delete(u), 30000); return im; })); return photos.get(u); }
  const shots = ad => Promise.all(ad.made ? [load(`${baseNow}ad-${ad.shot}-on.webp`)] : ad.pics.map(u => load(sized(u, 480)))), thumb = ad => load(ad.made ? `${baseNow}ad-${ad.shot}.webp` : sized(ad.thumb, 240));

  // ---------- drawing ----------
  const word = (g, cx, cy, w, ink) => { if (window.FBWord) window.FBWord.draw(g, cx, cy, w, ink); };
  const named = (g, text, x, y, most, size, weight = 700) => { let s = size; do { g.font = `${weight} ${s}px ${FONT}`; s -= 1; } while (g.measureText(text).width > most && s > 6); g.fillText(text, x, y); return s + 1; };
  const dark = hex => { const n = parseInt(String(hex).slice(1), 16); return ((n >> 16 & 255) * 0.299 + (n >> 8 & 255) * 0.587 + (n & 255) * 0.114) < 140; }, on = hex => (dark(hex) ? BONE : INK);
  const cover = (g, im, x, y, w, h, f = [0.5, 0.5]) => { if (!im) return false; const [sx, sy, sw, sh] = fit(im.width, im.height, w, h, f[0], f[1]); g.drawImage(im, sx, sy, sw, sh, x, y, w, h); return true; };
  // a line said as large as its space lets it be, one row under another; from the bottom of the space if asked. → the size it was said at
  function shout(g, text, x, y, w, h, o = {}) {
    const rows = String(text).split('\n'), lead = o.lead || 0.88; let s = h / (rows.length * lead); g.font = `700 ${s}px ${FONT}`; const widest = Math.max(...rows.map(r => g.measureText(r).width)); if (widest > w) s *= w / widest; g.font = `700 ${s}px ${FONT}`; g.textBaseline = 'alphabetic'; g.textAlign = o.align || 'left';
    const x0 = o.align === 'center' ? x + w / 2 : o.align === 'right' ? x + w : x, top = o.bottom ? y + h - rows.length * s * lead : y; rows.forEach((r, i) => { const yy = top + s * lead * (i + 1) - s * 0.1; if (o.line) { g.lineWidth = Math.max(1, s * 0.028); g.strokeText(r, x0, yy); } else g.fillText(r, x0, yy); }); return s;
  }
  // the price, on a sticker with a cut edge
  function sticker(g, cx, cy, r, text, fill, tilt = -0.2) { g.save(); g.translate(cx, cy); g.rotate(tilt); g.fillStyle = fill; g.beginPath(); for (let i = 0; i < 40; i++) { const a = i / 40 * TAU, k = r * (i % 2 ? 0.92 : 1); g[i ? 'lineTo' : 'moveTo'](Math.cos(a) * k, Math.sin(a) * k); } g.closePath(); g.fill(); g.fillStyle = on(fill); g.textAlign = 'center'; g.textBaseline = 'middle'; named(g, text, 0, r * 0.05, r * 1.5, r * 0.72); g.restore(); }
  // along the foot of a poster: the name on the left, the wordmark on the right, under a rule
  function foot(g, W, H, ad, ink, y = H * 0.935) { const m = W * 0.075; g.fillStyle = ink; g.globalAlpha = 0.5; g.fillRect(m, y - H * 0.034, W - m * 2, Math.max(1, H * 0.003)); g.globalAlpha = 1; g.textAlign = 'left'; g.textBaseline = 'middle'; named(g, ad.name, m, y, W * 0.52, H * 0.03, 700); word(g, W - m - W * 0.15, y, W * 0.3, ink); }
  const blank = (g, x, y, w, h, ad) => { g.fillStyle = dark(ad.ground) ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.08)'; g.fillRect(x, y, w, h); };

  // 1. The photograph is the poster, and the line is across the foot of it
  function bleed(g, W, H, ad, ims) {
    const m = W * 0.075; g.fillStyle = ad.ground; g.fillRect(0, 0, W, H); cover(g, ims[0], 0, 0, W, H, ad.focus);
    let gr = g.createLinearGradient(0, H * 0.36, 0, H); gr.addColorStop(0, 'rgba(10,10,12,0)'); gr.addColorStop(0.55, 'rgba(10,10,12,0.78)'); gr.addColorStop(1, 'rgba(10,10,12,0.94)'); g.fillStyle = gr; g.fillRect(0, H * 0.36, W, H * 0.64);
    gr = g.createLinearGradient(0, 0, 0, H * 0.16); gr.addColorStop(0, 'rgba(10,10,12,0.55)'); gr.addColorStop(1, 'rgba(10,10,12,0)'); g.fillStyle = gr; g.fillRect(0, 0, W, H * 0.16); word(g, m + W * 0.15, H * 0.05, W * 0.3, BONE);
    g.fillStyle = ad.accent; g.fillRect(m, H * 0.585, W * 0.16, H * 0.012); g.fillStyle = BONE; shout(g, ad.head, m, H * 0.61, W - m * 2, H * 0.235, { bottom: true });
    g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillStyle = BONE; if (ad.sub) { g.globalAlpha = 0.86; named(g, ad.sub, m, H * 0.885, W - m * 2, H * 0.03, 500); g.globalAlpha = 1; }
    named(g, ad.name, m, H * 0.945, W * 0.62, H * 0.032, 700); g.textAlign = 'right'; g.fillStyle = ad.accent; named(g, ad.line, W - m, H * 0.945, W * 0.24, H * 0.042, 700);
  }
  // 2. The line on a block of colour, the photograph under it, and the price on a sticker where they meet
  function block(g, W, H, ad, ims) {
    const m = W * 0.075, top = Math.round(H * 0.37), low = Math.round(H * 0.885); g.fillStyle = ad.ground; g.fillRect(0, 0, W, H); if (!cover(g, ims[0], 0, top, W, low - top, ad.focus)) blank(g, 0, top, W, low - top, ad);
    g.fillStyle = ad.ink; shout(g, ad.head, m, H * 0.04, W - m * 2, top - H * 0.075); sticker(g, W * 0.79, top + H * 0.012, W * 0.155, ad.line, ad.accent); foot(g, W, H, ad, ad.ink, H * 0.945);
  }
  // 3. Three photographs of it, and the line under them
  function stack(g, W, H, ad, ims) {
    const m = W * 0.075, a = Math.round(H * 0.47), b = Math.round(H * 0.715), gap = Math.max(2, Math.round(W * 0.012)); g.fillStyle = ad.ground; g.fillRect(0, 0, W, H);
    if (!cover(g, ims[0], 0, 0, W, a, ad.focus)) blank(g, 0, 0, W, a, ad); if (!cover(g, ims[1], 0, a + gap, (W - gap) / 2, b - a - gap)) blank(g, 0, a + gap, (W - gap) / 2, b - a - gap, ad); if (!cover(g, ims[2], (W + gap) / 2, a + gap, (W - gap) / 2, b - a - gap)) blank(g, (W + gap) / 2, a + gap, (W - gap) / 2, b - a - gap, ad);
    g.fillStyle = ad.ink; shout(g, ad.head, m, b + H * 0.03, W - m * 2, H * 0.15); sticker(g, W * 0.8, a + gap / 2, W * 0.14, ad.line, ad.accent, 0.16); foot(g, W, H, ad, ad.ink, H * 0.945);
  }
  // 4. The line across the head of a strong colour, the photograph pinned under it askew
  function stamp(g, W, H, ad, ims) {
    const m = W * 0.075; g.fillStyle = ad.ground; g.fillRect(0, 0, W, H); g.fillStyle = ad.ink; shout(g, ad.head, m, H * 0.04, W - m * 2, H * 0.25);
    const w = W * 0.74, h = H * 0.5, cx = W * 0.5, cy = H * 0.595; g.save(); g.translate(cx, cy); g.rotate(-0.055); g.fillStyle = 'rgba(0,0,0,0.28)'; g.fillRect(-w / 2 + W * 0.02, -h / 2 + W * 0.03, w, h); g.fillStyle = BONE; g.fillRect(-w / 2 - W * 0.012, -h / 2 - W * 0.012, w + W * 0.024, h + W * 0.024); if (!cover(g, ims[0], -w / 2, -h / 2, w, h, ad.focus)) { g.fillStyle = '#d8d4ca'; g.fillRect(-w / 2, -h / 2, w, h); } g.restore();
    sticker(g, W * 0.8, H * 0.815, W * 0.15, ad.line, ad.accent, 0.2); foot(g, W, H, ad, ad.ink, H * 0.945);
  }
  // 5. The photograph framed to one side, and the line run up the other
  function frame(g, W, H, ad, ims) {
    const m = W * 0.075, x = W * 0.25, y = H * 0.05, w = W * 0.75 - m, h = H * 0.7; g.fillStyle = ad.ground; g.fillRect(0, 0, W, H); if (!cover(g, ims[0], x, y, w, h, ad.focus)) blank(g, x, y, w, h, ad);
    g.save(); g.translate(W * 0.2, y + h); g.rotate(-Math.PI / 2); g.fillStyle = ad.ink; shout(g, String(ad.head).replace(/\n/g, ' '), 0, -W * 0.15, h, W * 0.16); g.restore();
    g.fillStyle = ad.ink; g.textAlign = 'left'; g.textBaseline = 'alphabetic'; named(g, ad.name, m, H * 0.835, W - m * 2, H * 0.05, 700); g.fillStyle = ad.accent; named(g, ad.line, m, H * 0.885, W * 0.4, H * 0.046, 700); foot(g, W, H, { ...ad, name: 'IN THE SHOP NOW' }, ad.ink, H * 0.945);
  }
  // 6. Somebody with it, cut out, in front of its name said three times
  function cut(g, W, H, ad, ims) {
    const m = W * 0.075, im = ims[0], ink = dark(ad.ground) ? BONE : INK; g.fillStyle = ad.ground; g.fillRect(0, 0, W, H); g.fillStyle = g.strokeStyle = ad.ink; const s = shout(g, ad.head, -W * 0.02, H * 0.045, W * 1.04, H * 0.2); g.globalAlpha = 0.55; for (let k = 1; k < 3; k++) shout(g, ad.head, -W * 0.02, H * 0.045 + s * 0.9 * k, W * 1.04, s / 0.88, { line: true }); g.globalAlpha = 1;
    if (im) { const a = im.width / im.height; let h = H * 0.7, w = h * a; if (w > W * 0.98) { w = W * 0.98; h = w / a; } const x = (W - w) / 2, y = H * 0.875 - h; g.fillStyle = 'rgba(0,0,0,0.22)'; g.beginPath(); g.ellipse(W / 2, H * 0.872, w * 0.42, H * 0.016, 0, 0, TAU); g.fill(); g.drawImage(im, x, y, w, h); }
    g.fillStyle = ink; g.textAlign = 'left'; g.textBaseline = 'middle'; named(g, ad.line, m, H * 0.905, W - m * 2, H * 0.034, 500); foot(g, W, H, ad, ink, H * 0.958);
  }
  const DRAW = { bleed, block, stack, stamp, frame, cut };
  function tall(g, W, H, ad, ims = []) { g.save(); g.globalAlpha = 1; (DRAW[ad.look] || block)(g, W, H, ad, ims); g.restore(); }
  // On a wall: the picture to one side (by turns), the line beside it. Somebody cut out stands in front of the word
  function wide(g, W, H, ad, ims = [], flip = false) {
    const m = W * 0.04, im = ims[0]; g.save(); g.fillStyle = ad.ground; g.fillRect(0, 0, W, H);
    if (ad.made) { g.fillStyle = g.strokeStyle = ad.ink; const s = shout(g, ad.head, m, H * 0.06, W * 0.7, H * 0.42); g.globalAlpha = 0.55; shout(g, ad.head, m, H * 0.06 + s * 0.9, W * 0.7, s / 0.88, { line: true }); g.globalAlpha = 1; if (im) { const a = im.width / im.height; let h = H * 0.94, w = h * a; if (w > W * 0.44) { w = W * 0.44; h = w / a; } g.drawImage(im, W - m - w, H * 0.97 - h, w, h); }
      const ink = dark(ad.ground) ? BONE : INK; g.fillStyle = ink; g.textAlign = 'left'; g.textBaseline = 'middle'; named(g, `${ad.name}. ${ad.line}`, m, H * 0.78, W * 0.5, H * 0.075, 500); word(g, m + W * 0.11, H * 0.9, W * 0.22, ink); g.restore(); return; }
    const P = Math.round(W * 0.48), px = flip ? W - P : 0, x = flip ? m : P + m, w = W - P - m * 2; if (!cover(g, im, px, 0, P, H, ad.focus)) blank(g, px, 0, P, H, ad);
    g.fillStyle = ad.ink; shout(g, ad.head, x, H * 0.09, w, H * 0.5); g.textAlign = 'left'; g.textBaseline = 'middle'; named(g, ad.name, x, H * 0.69, w * 0.72, H * 0.075, 700); g.fillRect(x, H * 0.775, w, Math.max(1, H * 0.006)); word(g, x + W * 0.11, H * 0.885, W * 0.22, ad.ink);
    sticker(g, flip ? P * 0.06 + W - P : P * 0.94, H * 0.8, H * 0.15, ad.line, ad.accent, flip ? 0.18 : -0.18); g.restore();
  }
  // along a race: the thing, its name, the wordmark
  function strip(g, x, y, w, h, ad, im) {
    const P = h * 1.7; g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.fillStyle = ad.ground; g.fillRect(x, y, w, h); const ink = ad.made ? (dark(ad.ground) ? BONE : INK) : ad.ink;
    g.fillStyle = ad.made ? 'rgba(255,255,255,0.16)' : '#e3ded2'; g.fillRect(x, y, P, h); if (im) { if (ad.made) { const [dx, dy, dw, dh] = float(im.width, im.height, P, h); g.drawImage(im, x + dx, y + dy, dw, dh); } else cover(g, im, x, y, P, h); }
    g.fillStyle = ink; g.textAlign = 'left'; g.textBaseline = 'middle'; named(g, ad.name, x + P + h * 0.3, y + h * 0.53, w * 0.38, h * 0.46); word(g, x + w * 0.865, y + h * 0.5, w * 0.22, ink); g.restore();
  }
  // One picture for each advert of a shape, shared by every place that shows it. It is the page's to keep (look.js lets go of a canvas once the graphics
  // chip has it) until its photographs are on it, as it is drawn again then
  const made = new Map();
  function texture(T, shape, i, from = 0, px = shape === 'tall' ? 320 : 640) {
    const slot = ((i % MOST) + MOST) % MOST, k = [shape, slot, from, px, key].join('|'); if (made.has(k)) return made.get(k);
    const W = px, H = Math.round(shape === 'tall' ? px * 1.5625 : px / 2), c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'), t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4; t.userData.kept = true; made.set(k, t);
    let shown = null; const paint = (ad, ims) => { if (shape === 'tall') tall(g, W, H, ad, ims); else wide(g, W, H, ad, ims, slot % 2 === 1); t.needsUpdate = true; }, free = ad => { if (shown === ad) t.userData.kept = false; };
    const show = (list, last) => { const ad = list[turn(slot, list.length, from)]; if (ad === shown) { if (last) shots(ad).then(() => free(ad)); return; } shown = ad; paint(ad, []); shots(ad).then(ims => { if (shown !== ad) return; if (ims.some(Boolean)) paint(ad, ims); if (last) free(ad); }); };
    show(ads, false); (asked || use()).then(list => show(list, true)); return t; // what is known now, and what the shop says when it answers
  }
  // into a canvas that is somebody else's (the boards along a race, look.js): each cell when its photograph has come, and `done` after each
  function strips(canvas, cells, from = 0, done = null) { (asked || use()).then(list => { const g = canvas.getContext('2d'); let left = cells.length; for (const [x, y, w, h, i] of cells) { const ad = list[turn(i, list.length, from)]; thumb(ad).then(im => { g.save(); g.setTransform(1, 0, 0, 1, 0, 0); strip(g, x, y, w, h, ad, im); g.restore(); if (done) done(--left === 0); }); } }); }

  window.FBAds = { MOST, PAPER, MADE, CAMPAIGNS, LOOKS, from, mix, turn, fit, float, use, texture, strips, tall, wide, strip, get list() { return ads; } };
})();
