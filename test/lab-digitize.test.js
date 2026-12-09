import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { separate, findInks, halftone, choke } from '../src/lab-separate.js';
import { digitize, dstOf, expOf, readDst, stitchSvg, digitizeOptions, trimClear, threadsFor } from '../src/lab-digitize.js';

const svg = s => sharp(Buffer.from(s)).png().toBuffer();
const rgba = async (png, w) => { const { data, info } = await sharp(png).ensureAlpha().resize(w ? { width: w } : undefined).raw().toBuffer({ resolveWithObject: true }); return { data, W: info.width, H: info.height }; };
// a badge: black ring, cream inside, red lettering, a small yellow star (about 1%), thin navy text (well under 1%)
const BADGE = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1200"><circle cx="600" cy="600" r="560" fill="#111111"/><circle cx="600" cy="600" r="470" fill="#f4f1ea"/><text x="600" y="660" font-family="DejaVu Sans" font-weight="bold" font-size="190" text-anchor="middle" fill="#c8202a">BASICS</text><polygon points="600,180 625,250 700,250 640,292 662,362 600,320 538,362 560,292 500,250 575,250" fill="#f2c200"/><text x="600" y="900" font-family="DejaVu Sans" font-size="60" text-anchor="middle" fill="#1d3f8a">EST 2024</text></svg>`;

test('separation: every colour that fills an area keeps its ink, however small; soft edges are not inks', async () => {
  for (const w of [600, 1200, 2400]) {
    const { data, W, H } = await rgba(await svg(BADGE), w), inks = findInks(data, W * H, { width: W });
    assert.equal(inks.length, 5, `${w}px: ${inks.map(i => i.hex).join()}`);
    for (const want of ['#111111', '#c8202a', '#f2c200', '#1d3f8a']) assert.ok(inks.some(i => Math.abs(parseInt(i.hex.slice(1, 3), 16) - parseInt(want.slice(1, 3), 16)) < 12 && Math.abs(parseInt(i.hex.slice(5, 7), 16) - parseInt(want.slice(5, 7), 16)) < 12), `${w}px has ${want}`);
  }
  // grey between black and white is an ink when it fills an area; a resampled edge of mid-grey is not
  const bars = await svg('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="300"><rect x="0" width="200" height="300" fill="#000"/><rect x="200" width="200" height="300" fill="#8a8a8a"/><rect x="400" width="200" height="300" fill="#fff"/></svg>');
  let r = await rgba(bars); assert.equal(findInks(r.data, r.W * r.H, { width: r.W }).length, 3);
  const edge = await svg('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400"><rect width="600" height="400" fill="#fff"/><rect x="200" y="170" width="200" height="60" fill="#111"/></svg>');
  r = await rgba(edge, 1200); assert.equal(findInks(r.data, r.W * r.H, { width: r.W }).length, 2, 'the grey line a 2× resample leaves along the bar is not an ink');
});

test('separation: a gradient is two inks shared as tones; soft edges go to one ink; a JPG background is left out but white inside the art is not', async () => {
  const grad = await svg('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><defs><linearGradient id="g" x1="0" x2="1"><stop offset="0" stop-color="#f6a623"/><stop offset="1" stop-color="#c2185b"/></linearGradient></defs><rect width="400" height="300" fill="url(#g)"/></svg>');
  let r = await rgba(grad), s = separate(r.data, r.W, r.H, { dropBackground: false });
  assert.equal(s.inks.length, 2); assert.ok(s.tonal > .6, String(s.tonal));
  const mid = 150 * r.W + 200; assert.ok(Math.abs(s.cover[0][mid] + s.cover[1][mid] - 255) <= 2 && s.cover[0][mid] > 60 && s.cover[1][mid] > 60, 'the middle is a mix of both');
  const badge = await rgba(await svg(BADGE)), b = separate(badge.data, badge.W, badge.H, {});
  assert.equal(b.tonal, 0, 'a flat badge has no tones: every edge pixel goes to one ink');
  for (let p = 0; p < badge.W * badge.H; p++) for (const c of b.cover) assert.ok(c[p] === 0 || c[p] === 255);
  const jpg = await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="900" height="600"><rect width="900" height="600" fill="#fff"/><rect x="100" y="100" width="700" height="400" rx="40" fill="#0b6e4f"/><text x="450" y="340" font-family="DejaVu Sans" font-weight="bold" font-size="120" text-anchor="middle" fill="#fff">GREEN</text></svg>')).jpeg({ quality: 80 }).toBuffer();
  r = await rgba(jpg); s = separate(r.data, r.W, r.H, {});
  assert.equal(s.inks.length, 2, 'JPEG noise makes no extra inks'); assert.equal(s.background, s.inks.find(i => i.background).hex);
  assert.equal(s.hard[5 * r.W + 5], -1, 'the white around the art is not printed');
  const white = s.inks.findIndex(i => i.background); assert.ok(s.cover[white].some(v => v === 255), 'the white lettering inside still prints');
  // the garment's own colour is not printed
  r = await rgba(await svg(BADGE)); s = separate(r.data, r.W, r.H, { garment: '#141414' }); assert.ok(s.inks.find(i => i.hex === '#111111').knockout);
});

test('a halftone holds the tone it screens, and a choke pulls a mask in all round', () => {
  const W = 300, H = 300, cov = new Uint8Array(W * H);
  for (const t of [.2, .5, .8]) { cov.fill(Math.round(t * 255)); const d = halftone(cov, W, H, { lpi: 55, dpi: 300, angle: 22.5 }); const got = d.reduce((s, v) => s + v, 0) / d.length; assert.ok(Math.abs(got - t) < .06, `${t} → ${got}`); }
  const m = new Uint8Array(100 * 100); for (let y = 20; y < 80; y++) for (let x = 20; x < 80; x++) m[y * 100 + x] = 255;
  const c = choke(m, 100, 100, 2); assert.equal(c[50 * 100 + 20], 0); assert.equal(c[50 * 100 + 21], 0); assert.equal(c[50 * 100 + 22], 255); assert.equal(c[50 * 100 + 50], 255);
});

test('digitizing: lettering and thin shapes as satin, wide areas as fill over an underlay, each thread in turn, with ties and trims', async () => {
  const d = await digitize(await svg(BADGE), { widthIn: 4 });
  assert.equal(d.threads.length, 5); assert.equal(d.stats.colourChanges, 4);
  assert.deepEqual([d.widthMm, d.heightMm], [101.6, 101.6]);
  const kinds = d.objects.reduce((m, o) => ({ ...m, [o.kind]: (m[o.kind] || 0) + 1 }), {});
  assert.ok(kinds.fill >= 2 && kinds.satin >= 10, JSON.stringify(kinds)); // the ring and the cream are fills; the letters, star and small text satin
  assert.ok(d.objects.filter(o => o.kind === 'satin').every(o => o.widthMm <= 7));
  assert.ok(d.stats.stitches > 6000 && d.stats.stitches < 20000, String(d.stats.stitches));
  assert.ok(d.stats.trims >= 15 && d.stats.trims < 90, `trims ${d.stats.trims}: one per separate shape, not one per row`);
  // the 4 mm-high text has strokes under 1 mm: sewn at least 1 mm wide by default (the minimum column width), so nothing is too thin to hold
  const thin = d.objects.filter(o => o.kind === 'satin' && o.widthMm < 1);
  assert.ok(thin.length && thin.every(o => o.sewnMm >= .99) && !d.warnings.some(w => /under 1 mm/.test(w)), 'thin strokes are widened to 1 mm');
  const raw = await digitize(await svg(BADGE), { widthIn: 4, minColumnMm: 0 });
  assert.ok(raw.warnings.some(w => /under 1 mm/.test(w)), 'with no minimum column the 4 mm-high text is flagged as too thin');
  assert.ok(d.stats.stitches >= raw.stats.stitches * .95, 'widening does not drop stitches');
  // every stitch a machine can sew: none longer than the split length plus the pull, none under 0.3 mm except the lock stitches
  for (const b of d.plan) { let prev = null; for (const q of b.pts) { if (prev && !q.jump && !q.trim && !q.tie && !prev.trim) { const L = Math.hypot(q.p[0] - prev[0], q.p[1] - prev[1]); assert.ok(L <= 76, `stitch of ${L / 10} mm`); } prev = q.p; } }
  assert.ok(d.plan.every(b => b.pts.some(q => q.tie)), 'lock stitches in every thread');
  assert.ok(d.plan.every(b => b.pts.at(-1).trim), 'every thread ends in a trim');
});

test('the settings change the design: density, underlay, satin width and the garment colour', async () => {
  const art = await svg('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="400"><rect x="20" y="20" width="760" height="230" rx="20" fill="#1d3f8a"/><rect x="60" y="300" width="680" height="30" fill="#c8202a"/></svg>');
  const std = await digitize(art, { widthIn: 4 }), light = await digitize(art, { widthIn: 4, rowMm: .6 }), bare = await digitize(art, { widthIn: 4, underlay: false });
  assert.ok(light.stats.stitches < std.stats.stitches * .8 && bare.stats.stitches < std.stats.stitches);
  assert.deepEqual(std.objects.map(o => o.kind), ['fill', 'satin'], 'the bar (3.8 mm) is satin');
  const narrow = await digitize(art, { widthIn: 4, satinMaxMm: 3 }); assert.deepEqual(narrow.objects.map(o => o.kind), ['fill', 'fill']);
  const onNavy = await digitize(art, { widthIn: 4, garment: '#1d3f8a' }); assert.equal(onNavy.threads.length, 1, 'the navy is the garment: only the red is sewn'); assert.deepEqual(onNavy.knockouts, ['#1d3f8a']);
  // pull compensation: the fill reaches past the art's edge by about the pull
  const xs = std.plan[0].pts.filter(q => !q.jump && !q.trim).map(q => q.p[0]), artHalf = 760 / 800 * 1016 / 2;
  assert.ok(Math.max(...xs) > artHalf && Math.max(...xs) < artHalf + 6, `${Math.max(...xs)} vs ${artHalf}`);
  assert.deepEqual(digitizeOptions({ rowMm: '9', fillAngle: '135', underlay: false, junk: 1 }), { fillAngle: 135, rowMm: 1, underlay: false });
});

test('the files: a Tajima DST that reads back stitch for stitch, a Melco EXP, and a preview', async () => {
  const d = await digitize(await svg(BADGE), { widthIn: 3 });
  const dst = dstOf(d, 'Badge'), head = dst.file.subarray(0, 512).toString('latin1'), back = readDst(dst.file);
  assert.match(head, /^LA:Badge/); assert.match(head, /CO:  4/); assert.equal((dst.file.length - 512) % 3, 0);
  assert.equal(back.filter(m => m.kind === 'color').length, 4); assert.equal(back.at(-1).kind, 'end');
  assert.equal(back.filter(m => m.kind === 'stitch').length, dst.stitches);
  const last = d.plan.at(-1).pts.at(-1).p, end = back.at(-2); assert.deepEqual([end.x, end.y], last);
  let px = 0, py = 0; for (const m of back) { assert.ok(Math.abs(m.x - px) <= 121 && Math.abs(m.y - py) <= 121); px = m.x; py = m.y; }
  // EXP: two signed bytes a stitch; walk it back and land where the design ends
  const e = expOf(d).file; let x = 0, y = 0, colours = 0;
  for (let i = 0; i < e.length;) { if (e[i] === 0x80) { if (e[i + 1] === 0x01) { colours++; i += 4; continue; } i += 2; } const s8 = v => (v > 127 ? v - 256 : v); x += s8(e[i]); y -= s8(e[i + 1]); i += 2; }
  assert.equal(colours, 4); assert.deepEqual([x, y], last);
  const pic = await sharp(Buffer.from(stitchSvg(d, { px: 400, garment: '#222222' }))).png().toBuffer(); assert.equal((await sharp(pic).metadata()).width, 400);
});

// the longest top satin stitch in a design, in 0.1 mm (underlay, ties and travel runs left out)
const longestSatin = d => { let m = 0; for (const b of d.plan) { let prev = null; for (const q of b.pts) { if (q.trim) { prev = null; continue; } if (prev && !q.jump && !q.u && !q.tie && !q.run && d.objects[q.o]?.kind === 'satin') m = Math.max(m, Math.hypot(q.p[0] - prev[0], q.p[1] - prev[1])); prev = q.p; } } return m; };
const RING = '<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="1000"><circle cx="500" cy="500" r="420" fill="none" stroke="#c8202a" stroke-width="30"/></svg>';
const S_STROKE = '<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="1000"><path d="M720 220 C 600 100, 280 120, 300 330 C 320 520, 700 460, 700 680 C 700 900, 340 900, 260 780" fill="none" stroke="#1d3f8a" stroke-width="30" stroke-linecap="round"/></svg>';

test('turning satin: a ring and an S curve are sewn square to the stroke all the way round, with no long floats', async () => {
  const { digitizeReview } = await import('../src/lab-sewout.js');
  for (const art of [RING, S_STROKE]) {
    const png = await svg(art), d = await digitize(png, { widthIn: 4 }), [ob] = d.objects;
    assert.equal(d.objects.length, 1); assert.equal(ob.kind, 'satin'); assert.ok(ob.turning, 'the satin turns with the stroke');
    const L = longestSatin(d); assert.ok(L <= 16 * ob.widthMm, `longest stitch ${L / 10} mm on a ${ob.widthMm} mm stroke`); // one angle left floats of 10–15 mm here
    assert.ok(d.plan[0].pts.some(q => q.u) && d.plan[0].pts.every(q => q.o === 0 || q.tie || q.trim), 'a centre-walk underlay, and every point carries its shape');
    const r = await digitizeReview(d, png, { widthIn: 4 });
    assert.ok(!r.items.some(i => i.code === 'long-stitch'), JSON.stringify(r.items.filter(i => i.level !== 'ok')));
    assert.ok(r.fidelity.coverage >= .98 && r.fidelity.iou >= .8, JSON.stringify(r.fidelity));
    // the same edges as one angle gave (with the pull compensation off: it now widens the column all the way round, not only where rows crossed it)
    const bare = await digitize(png, { widthIn: 4, pullMm: 0 }), rb = await digitizeReview(bare, png, { widthIn: 4 }); assert.ok(rb.fidelity.iou >= .89, JSON.stringify(rb.fidelity));
    // the file reads back stitch for stitch
    const dst = dstOf(d, 'Ring'), back = readDst(dst.file); assert.equal(back.filter(m => m.kind === 'stitch').length, dst.stitches); assert.deepEqual([back.at(-2).x, back.at(-2).y], d.plan.at(-1).pts.at(-1).p);
  }
  // a ring in a badge: the review no longer asks for it to be sewn as fill
  const badge = await svg('<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1200"><circle cx="600" cy="600" r="560" fill="#14284b"/><circle cx="600" cy="600" r="455" fill="none" stroke="#e8b923" stroke-width="40"/><text x="600" y="680" font-family="DejaVu Sans" font-weight="bold" font-size="220" text-anchor="middle" fill="#e8b923">FB</text></svg>');
  const d = await digitize(badge, { widthIn: 4 }), r = await digitizeReview(d, badge, { widthIn: 4 });
  assert.ok(!r.items.some(i => i.code === 'long-stitch')); assert.ok(r.fidelity.iou > .95, JSON.stringify(r.fidelity)); assert.ok(longestSatin(d) <= 70);
});

test('turning satin: a straight bar keeps its one angle, and branches and corners become columns of their own', async () => {
  const bar = await digitize(await svg('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="400"><rect x="60" y="180" width="680" height="30" fill="#c8202a"/></svg>'), { widthIn: 4 });
  assert.equal(bar.objects[0].angle, 90); assert.ok(!bar.objects[0].turning); assert.ok(bar.stats.stitches > 440 && bar.stats.stitches < 530, String(bar.stats.stitches)); // satin rows 0.2 mm apart
  // an arch with a post through it and a crossbar: every column follows its own stroke, none of them runs along another
  const arcs = await digitize(await svg('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="800"><path d="M100 600 Q 400 0 700 600" fill="none" stroke="#a00" stroke-width="26"/><path d="M100 700 L 700 700" stroke="#a00" stroke-width="26"/><path d="M400 300 L 400 760" stroke="#a00" stroke-width="20"/></svg>'), { widthIn: 4 });
  assert.equal(arcs.objects.length, 1); assert.ok(arcs.objects[0].turning); assert.ok(longestSatin(arcs) <= 16 * arcs.objects[0].widthMm, String(longestSatin(arcs)));
  // a square-cornered letter: the corner is butted, not fanned (no stitch wider than the stroke allows)
  const f = await digitize(await svg('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600"><path d="M150 520 V 80 H 450 M 150 300 H 380" fill="none" stroke="#111" stroke-width="40"/></svg>'), { widthIn: 3, satinMaxMm: 7 }); // 6 mm across where the bars meet: over the 6 mm satin default
  assert.equal(f.objects.length, 1); assert.equal(f.objects[0].kind, 'satin'); assert.ok(f.objects[0].turning); assert.ok(longestSatin(f) <= 16 * f.objects[0].widthMm, String(longestSatin(f)));
});

test('turning satin: the counters of letters (B, O, A, e) stay open, at badge size and at an inch', async () => {
  const art = await svg('<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="400"><text x="500" y="300" font-family="DejaVu Sans" font-weight="bold" font-size="300" text-anchor="middle" fill="#e8b923">BOAe</text></svg>');
  for (const widthIn of [4, 1.2]) {
    // at 4 in the strokes are over the 6 mm satin default, so satin is asked for up to 7 mm
    const d = await digitize(art, { widthIn, satinMaxMm: 7 }); assert.ok(d.objects.filter(o => o.turning).length >= 2, `${widthIn} in: ${d.objects.map(o => o.kind + (o.turning ? ' turning' : '')).join()}`);
    // the art on a 0.05 mm grid: its counters (the pieces of ground the letters close round) and how far each point of ground is from a letter
    const pr = .05, W = Math.round(d.widthMm / pr), H = Math.round(d.heightMm / pr), { data } = await sharp(art).flatten({ background: '#ffffff' }).resize(W, H).raw().toBuffer({ resolveWithObject: true });
    const ink = new Uint8Array(W * H), seen = new Uint8Array(W * H), dist = new Float32Array(W * H), counters = [];
    for (let p = 0; p < W * H; p++) { ink[p] = data[p * 3 + 2] < 140 ? 1 : 0; dist[p] = ink[p] ? 0 : 1e6; }
    for (let s = 0; s < W * H; s++) { if (ink[s] || seen[s]) continue; const px = [s], st = [s]; let edge = false; seen[s] = 1;
      while (st.length) { const p = st.pop(), x = p % W, y = (p - x) / W; if (!x || !y || x === W - 1 || y === H - 1) edge = true; for (const q of [x ? p - 1 : -1, x < W - 1 ? p + 1 : -1, y ? p - W : -1, y < H - 1 ? p + W : -1]) if (q >= 0 && !ink[q] && !seen[q]) { seen[q] = 1; px.push(q); st.push(q); } }
      if (!edge) counters.push(px); }
    assert.ok(counters.length >= 4, `${widthIn} in: ${counters.length} counters`); // the B's two, the O's, the A's and the e's
    for (const [a, z, s] of [[0, W * H, 1], [W * H - 1, -1, -1]]) for (let i = a; i !== z; i += s) { const x = i % W; for (const [dx, dy, c] of [[-1, 0, 1], [0, -1, 1], [-1, -1, 1.414], [1, -1, 1.414]]) { const X = x + dx * s, j = i + (dy * W + dx) * s; if (X >= 0 && X < W && j >= 0 && j < W * H) dist[i] = Math.min(dist[i], dist[j] + c); } }
    // the stitches drawn as thread 0.42 mm wide, as the review draws them. Thread within the pull compensation and its own half width of an
    // edge is expected; any further into a counter is stitching on the ground
    const lay = new Uint8Array(W * H), r = .21 / pr, k = 1 / (pr * 10); let prev = null;
    for (const q of d.plan[0].pts) { if (q.trim) { prev = null; continue; } if (prev && !q.jump) { const ax = prev[0] * k + W / 2, ay = prev[1] * k + H / 2, bx = q.p[0] * k + W / 2, by = q.p[1] * k + H / 2, dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1e-9;
      for (let y = Math.max(0, Math.floor(Math.min(ay, by) - r)); y <= Math.min(H - 1, Math.ceil(Math.max(ay, by) + r)); y++) for (let x = Math.max(0, Math.floor(Math.min(ax, bx) - r)); x <= Math.min(W - 1, Math.ceil(Math.max(ax, bx) + r)); x++) { const wx = x + .5 - ax, wy = y + .5 - ay, t = Math.max(0, Math.min(1, (wx * dx + wy * dy) / L2)); if ((wx - dx * t) ** 2 + (wy - dy * t) ** 2 <= r * r) lay[y * W + x] = 1; } }
      prev = q.p; }
    const beyond = (d.settings.pullMm + .21 + .05) / pr;
    for (const c of counters) { const over = c.filter(p => lay[p] && dist[p] > beyond).length / c.length; assert.ok(over < .05, `${widthIn} in: ${(over * 100).toFixed(1)}% of a ${(c.length * pr * pr).toFixed(1)} mm² counter sewn over`); }
  }
});

test('a distressed graphic sews with clean, straight edges: cracks, nicks and specks are not stitched', async () => {
  // a block whose edges are nicked every few pixels, with hairline cracks and specks of ground inside it: the way a vintage, cracked print looks
  let nicks = '', cracks = ''; for (let x = 100; x < 700; x += 9) nicks += `<rect x="${x}" y="${x % 2 ? 98 : 100}" width="5" height="${3 + (x % 4)}" fill="#ffffff"/><rect x="${x + 2}" y="${497 - (x % 3)}" width="4" height="${3 + (x % 3)}" fill="#ffffff"/>`;
  for (let k = 0; k < 14; k++) cracks += `<path d="M${140 + k * 38} ${160 + (k % 5) * 50} l 26 ${k % 2 ? 18 : -14} l 20 9" stroke="#ffffff" stroke-width="1.5" fill="none"/><circle cx="${170 + k * 36}" cy="${300 + (k % 4) * 40}" r="2" fill="#ffffff"/>`;
  const art = await svg(`<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><rect x="100" y="100" width="600" height="400" fill="#b0181f"/>${nicks}${cracks}</svg>`);
  const ends = d => { const top = []; for (const b of d.plan) for (const q of b.pts) if (!q.u && !q.jump && !q.trim && !q.run && !q.tie) top.push(q.p); const ys = top.map(p => p[1]), lo = Math.min(...ys); return top.filter(p => p[1] < lo + 12).map(p => p[1]); };
  const spread = v => { const s = v.slice().sort((a, b) => a - b); return s[Math.floor(s.length * .9)] - s[Math.floor(s.length * .1)]; };
  const clean = await digitize(art, { widthIn: 4 }), raw = await digitize(art, { widthIn: 4, smoothMm: 0 });
  assert.equal(clean.objects.length, 1, JSON.stringify(clean.objects.map(o => [o.kind, o.areaMm2]))); // one fill: no cracks or specks sewn as shapes of their own
  assert.ok(clean.settings.rowMm === .4 && clean.settings.satinSpacingMm === .2, 'the standard densities'); // fill rows 0.4 mm apart (the review's standard), satin 0.2 mm
  assert.ok(spread(ends(clean)) <= 4, `the top edge wanders ${spread(ends(clean)) / 10} mm`); // the needle points along the top edge lie within 0.4 mm of a line
  assert.ok(spread(ends(clean)) < spread(ends(raw)), `cleaned ${spread(ends(clean))} vs raw ${spread(ends(raw))}`);
});


test('a thin border joined to a solid block is sewn as satin along the border, not as fill rows that step along its edges', async () => {
  // a shield-like frame 2 mm wide (at 4 in) running into a solid band at the bottom, round a panel of another colour
  const art = await svg('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="800"><rect x="100" y="100" width="600" height="600" fill="#111111"/><rect x="116" y="116" width="568" height="300" fill="#c8202a"/></svg>');
  const d = await digitize(art, { widthIn: 4 }), black = d.objects.filter(o => o.colour === d.objects.find(x => x.kind === 'fill' && x.areaMm2 > 600 && x.widthMm > 20)?.colour);
  assert.ok(black.some(o => o.kind === 'satin' && o.widthMm >= 1.5 && o.widthMm <= 3), JSON.stringify(d.objects.map(o => [o.thread, o.kind, o.widthMm])));
  assert.ok(black.some(o => o.kind === 'fill'), 'the solid band stays fill');
  // the frame borders the red panel, sewn after the black: so the frame is held back and sewn last, over the red's row ends
  assert.equal(d.plan.length, 3, d.plan.map(b => b.hex).join()); assert.equal(d.plan[0].hex, d.plan[2].hex); assert.ok(d.threads[2].outlines);
  const off = await digitize(art, { widthIn: 4, strokes: false, outlinesLast: false });
  assert.ok(off.objects.every(o => !(o.kind === 'satin' && o.widthMm >= 1.5 && o.widthMm <= 3)) && off.plan.length === 2, 'both can be turned off');
  // a wide strip (here 6 mm) is left as fill: only strokes up to 3 mm are split off
  const wide = await digitize(await svg('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="800"><rect x="100" y="100" width="600" height="600" fill="#111111"/><rect x="160" y="160" width="480" height="400" fill="#c8202a"/></svg>'), { widthIn: 4 });
  assert.ok(wide.objects.filter(o => o.kind === 'satin').length === 0, JSON.stringify(wide.objects.map(o => [o.kind, o.widthMm])));
});

test('a crack in a colour that covers a real area elsewhere is folded into its neighbour without failing', async () => {
  // red with hairline cracks through it, beside a big red area: the cracks are slivers of the cream behind
  let cracks = ''; for (let k = 0; k < 10; k++) cracks += `<rect x="${150 + k * 50}" y="200" width="3" height="200" fill="#f2ead8"/>`;
  const art = await svg(`<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><rect width="800" height="600" fill="#f2ead8"/><rect x="100" y="150" width="600" height="300" fill="#b0181f"/>${cracks}</svg>`);
  const d = await digitize(art, { widthIn: 4, garment: '#ffffff' });
  assert.ok(d.stats.stitches > 0); assert.ok(d.objects.every(o => o.widthMm >= .45), JSON.stringify(d.objects.map(o => o.widthMm)));
});

test('a thread can be left out, sewn as another thread in the design, or recoloured; and satin density is a setting', async () => {
  const art = await svg(BADGE), d = await digitize(art, { widthIn: 4 }), hexes = [...new Set(d.threads.map(t => t.hex.toLowerCase()))];
  const [a, b] = hexes, small = d.threads.slice().sort((x, y) => x.stitches - y.stitches)[0].hex.toLowerCase();
  const skip = await digitize(art, { widthIn: 4, inkMap: { [small]: 'skip' } });
  assert.ok(!skip.threads.some(t => t.hex.toLowerCase() === small) && skip.stats.stitches < d.stats.stitches, 'left out: that thread is not sewn');
  const merged = await digitize(art, { widthIn: 4, inkMap: { [a]: b } });
  assert.ok(!merged.threads.some(t => t.hex.toLowerCase() === a) && new Set(merged.threads.map(t => t.hex)).size === hexes.length - 1, 'sewn as another: one thread fewer');
  const recol = await digitize(art, { widthIn: 4, inkMap: { [a]: '#00ff00' } });
  assert.ok(recol.threads.some(t => t.hex.toLowerCase() === '#00ff00') && !recol.threads.some(t => t.hex.toLowerCase() === a) && Math.abs(recol.stats.stitches - d.stats.stitches) < d.stats.stitches * .02, 'recoloured: the same stitches in another thread');
  const dense = await digitize(art, { widthIn: 4, satinSpacingMm: .16 }); assert.ok(dense.stats.stitches > d.stats.stitches, 'denser satin, more stitches');
  assert.deepEqual(digitizeOptions({ inkMap: { '#ABCDEF': 'skip', '#111111': '#222222', bad: 'x', '#333333': '#333333' }, satinSpacingMm: 9, minColumnMm: 1.2 }), { satinSpacingMm: .6, minColumnMm: 1.2, inkMap: { '#abcdef': 'skip', '#111111': '#222222' } }, 'held to what a machine sews; nonsense dropped');
});

test('Refine with AI: Claude\'s answer is held to the controls; the facts name the threads, the review and the client\'s words', async () => {
  const { cleanRefine, refineFacts, fixtureRefine } = await import('../src/lab-emb-refine.js');
  const c = cleanRefine({ look: ' The  M outline  is ragged. ', changes: ['thinnest column 1.2 mm'], settings: { rowMm: .4, satinSpacingMm: null, minColumnMm: 1.2, maxThreads: 99, underlay: null, fillAngle: 400 },
    threads: [{ thread: '#AABBCC', to: 'skip' }, { thread: '#123456', to: '#aabbcc' }, { thread: '#ffffff', to: 'skip' }], redraw: ' thicken the outline ', widthIn: 40 }, { inks: ['#aabbcc', '#123456'] });
  assert.deepEqual(c.settings, { rowMm: .4, minColumnMm: 1.2, maxThreads: 15, fillAngle: 179 }, 'nulls left out, numbers held to what a machine sews');
  assert.deepEqual(c.inkMap, { '#aabbcc': 'skip', '#123456': '#aabbcc' }, 'only threads in the design');
  assert.equal(c.look, 'The M outline is ragged.'); assert.equal(c.redraw, 'thicken the outline'); assert.equal(c.widthIn, null, 'a size past 16 in is dropped');
  const r = { widthMm: 89, heightMm: 40, stitches: 9000, stats: { trims: 20, minutes: 14 }, threads: [{ hex: '#111111', pantone: 'PANTONE Black 6 C', stitches: 5000, shapes: 3, satin: 2, fill: 1 }, { hex: '#e02020', stitches: 400, shapes: 6, satin: 6, fill: 0 }], review: { score: 61, items: [{ level: 'warn', code: 'jumps', text: 'Jumps left on top', fix: { trimMm: 3 } }, { level: 'ok', code: 'hoop', text: 'fits' }] } };
  const f = refineFacts({ r, settings: { rowMm: .35, widthIn: 3.5, garment: '' }, widthIn: 3.5, prompt: 'make it denser' });
  assert.ok(/3\.5 in wide/.test(f) && /PANTONE Black 6 C/.test(f) && /\[warn\] Jumps left on top/.test(f) && !/fits/.test(f) && /The client asks: "make it denser"/.test(f), f);
  assert.deepEqual(fixtureRefine({ r, prompt: 'make it denser' }).settings, { rowMm: .3, satinSpacingMm: .16 }, 'the stand-in reads the common asks');
  assert.deepEqual(fixtureRefine({ r }).settings, { trimMm: 3 }, 'with no words it applies the review\'s fixes');
});

test('a sun sewn as one fill: its rays are sewn as the needle passes them, not cut off behind finished stitching, and no stitch runs back over a row', async () => {
  let rays = ''; for (let k = 0; k < 12; k++) rays += `<rect x="590" y="90" width="20" height="260" fill="#d72f32" transform="rotate(${k * 30} 600 600)"/>`;
  const d = await digitize(await svg(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1200"><circle cx="600" cy="600" r="290" fill="#d72f32"/>${rays}</svg>`), { widthIn: 4, strokes: false });
  assert.deepEqual(d.objects.map(o => o.kind), ['fill']);
  assert.ok(d.stats.trims <= 9, `trims ${d.stats.trims}`); // 17 when every section was sewn nearest-first and a ragged edge cut the fill into one-row sections
  let L = 0; for (const b of d.plan) { let prev = null; for (const q of b.pts) { if (prev && !q.jump && !q.trim && !q.tie && !prev.trim) L = Math.max(L, Math.hypot(q.p[0] - prev.p[0], q.p[1] - prev.p[1])); prev = q; } }
  assert.ok(L <= 70, `stitch of ${L / 10} mm`);
});

test('the clear margin round artwork is cut away, so the width is the artwork\'s own; a picture with no clear margin is left as it is', async () => {
  const wide = await svg('<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="1000"><rect x="0" y="400" width="1000" height="200" fill="#123456"/></svg>');
  const t = await trimClear(wide), m = await sharp(t).metadata();
  assert.equal(m.width, 1000); assert.ok(m.height >= 200 && m.height <= 222, String(m.height)); // 1% border
  assert.equal(await trimClear(wide), t, 'cut once');
  const flat = await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400"><rect width="400" height="400" fill="#ffffff"/><rect x="100" y="100" width="200" height="200" fill="#123456"/></svg>')).jpeg().toBuffer();
  assert.equal(await trimClear(flat), flat);
  assert.deepEqual([threadsFor(1.5), threadsFor(3), threadsFor(4)], [3, 6, 9]);
});

test('a thin outline drawn round a shape is kept and sewn all the way round, while the clean-up still takes cracks and specks', async () => {
  // white clouds with a grey line 1.5 px wide round them (0.16 mm at 6 in): thinner than the clean-up keeps, but drawn on purpose
  const art = await svg('<svg xmlns="http://www.w3.org/2000/svg" width="1400" height="600"><g fill="#ffffff" stroke="#8a8a8a" stroke-width="1.5"><circle cx="300" cy="320" r="180"/><circle cx="560" cy="260" r="200"/><circle cx="860" cy="320" r="190"/><circle cx="1120" cy="300" r="170"/></g></svg>');
  const d = await digitize(art, { widthIn: 6 }), grey = d.threads.find(t => parseInt(t.hex.slice(1, 3), 16) < 200);
  assert.ok(grey, d.threads.map(t => t.hex).join());
  const line = d.objects.filter(o => o.thread === grey.n), long = line.reduce((s, o) => s + o.areaMm2, 0);
  assert.ok(line.every(o => o.kind === 'satin') && long > 50, JSON.stringify(line.map(o => [o.kind, o.areaMm2])));
  const none = await digitize(art, { widthIn: 6, keepLines: false });
  assert.ok(!none.threads.some(t => parseInt(t.hex.slice(1, 3), 16) < 200), 'without it the clean-up wipes the line out');
});
