// Parts we draw ourselves, for the shelves the sketch pack leaves short: whole zips, pulls, buttons and hardware. Every one is an original
// drawing in the pack's line style (ink on nothing, white where the part is solid), written to src/flat-parts as a transparent PNG.
//   node scripts/flat-templates/draw-parts.mjs   → src/flat-parts/own-*.png, then rewrites src/lab-flat-parts.js (name-parts.mjs)
import { writeFileSync, readdirSync, unlinkSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
const DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'src', 'flat-parts');
const f = n => +n.toFixed(2), I = '#111';
// shapes, on a drawing whose line is 3 units: s = solid (white inside), n = a line only, k = filled ink
const A = (o = {}) => `fill="${o.fill ?? '#fff'}" stroke="${o.stroke ?? I}" stroke-width="${o.w ?? 3}"${o.dash ? ` stroke-dasharray="${o.dash}"` : ''} stroke-linejoin="round" stroke-linecap="round"`;
const c = (x, y, r, o) => `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}" ${A(o)}/>`, el = (x, y, a, b, o) => `<ellipse cx="${f(x)}" cy="${f(y)}" rx="${f(a)}" ry="${f(b)}" ${A(o)}/>`;
const r = (x, y, w, h, q = 0, o) => `<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" rx="${q}" ${A(o)}/>`, p = (d, o) => `<path d="${d}" ${A(o)}/>`;
const N = { fill: 'none' }, T = { fill: 'none', w: 1.6 }, D = { fill: 'none', w: 1.8, dash: '6 5' }, K = { fill: I, w: 0 }, G = { fill: '#d9d9d9', w: 0 };
// a strap or ring seen through: an outline with its hole cut out, so the cloth shows in the hole
const ring = (outer, inner, o = {}) => `<path fill-rule="evenodd" d="${outer} ${inner}" ${A(o)}/>`;
const rr = (x, y, w, h, q) => `M${x + q} ${y}h${w - 2 * q}a${q} ${q} 0 0 1 ${q} ${q}v${h - 2 * q}a${q} ${q} 0 0 1 ${-q} ${q}h${-(w - 2 * q)}a${q} ${q} 0 0 1 ${-q} ${-q}v${-(h - 2 * q)}a${q} ${q} 0 0 1 ${q} ${-q}z`;
const cc = (x, y, q) => `M${x - q} ${y}a${q} ${q} 0 1 0 ${2 * q} 0a${q} ${q} 0 1 0 ${-2 * q} 0z`;
const webbing = (x, y, w, h) => r(x, y, w, h, 0) + Array.from({ length: Math.floor(h / 9) }, (_, i) => `<path d="M${x + 5} ${f(y + 5 + i * 9)}h${w - 10}" ${A({ fill: 'none', w: 1, stroke: '#8a8a8a' })}/>`).join('');

// ---- zips: a tape, its teeth, one or two sliders with a pull, and how it ends. L is the length in inches; 60 units to the inch ----
const slider = (x, y, up = false, pull = 'bar') => { const g = `${p(`M${x - 13} ${y - 15}q13 -9 26 0l3 14 -7 15h-18l-7 -15z`)}${r(x - 4, y - 13, 8, 20, 3)}`
    + (pull === 'drop' ? p(`M${x} ${y + 8}c-9 22 -9 40 0 50c9 -10 9 -28 0 -50z`) : pull === 'ring' ? ring(cc(x, y + 24, 17), cc(x, y + 24, 12)) : r(x - 7, y + 8, 14, 44, 3) + c(x, y + 42, 3.2));
  return up ? `<g transform="rotate(180 ${x} ${y})">${g}</g>` : g; };
const teeth = (x, y0, y1, kind) => { const out = [];
  if (kind === 'coil') for (let y = y0; y < y1; y += 7) out.push(`M${x - 8} ${f(y)}q8 6 16 0`);
  else if (kind === 'metal') for (let y = y0, i = 0; y < y1; y += 6, i++) out.push(i % 2 ? `M${x - 1} ${f(y)}h10v3h-10z` : `M${x - 9} ${f(y)}h10v3h-10z`);
  else for (let y = y0, i = 0; y < y1; y += 9, i++) out.push(i % 2 ? `M${x - 3} ${f(y)}h13v6h-13z` : `M${x - 10} ${f(y)}h13v6h-13z`);
  return `<path d="${out.join('')}" ${A(kind === 'coil' ? { fill: 'none', w: 2 } : kind === 'metal' ? { fill: '#fff', w: 1.4 } : { fill: I, w: 1 })}/>`; };
const zipper = ({ L, kind = 'coil', top = 1, two = false, box = false, tape = 30, pull }) => { const H = L * 60, x = tape + 6, W = x * 2;
  return { vb: [W, H + 12], s: r(6, 6, tape * 2, H, 0) + `<path d="M${x - tape + 6} 8V${H + 4}M${x + tape - 6} 8V${H + 4}" ${A(D)}/>` + teeth(x, top ? 34 : 10, H - (two ? 34 : 4), kind) + (top ? r(x - 11, 12, 22, 7, 2) : '') + slider(x, top ? 40 : 26, false, pull)
    + (two ? slider(x, H - 28, true, pull) : '') + (box ? r(x - 12, H - 22, 24, 22, 3) + p(`M${x} ${H - 22}v22`, N) : two ? '' : r(x - 11, H - 6, 22, 7, 2)) }; };
const flat = z => ({ vb: [z.vb[1], z.vb[0]], s: `<g transform="translate(0 ${z.vb[0]}) rotate(-90)">${z.s}</g>` });

// ---- buttons, 200 across ----
const holes = (n, d = 20, q = 9) => (n === 2 ? [[-d, 0], [d, 0]] : [[-d, -d], [d, -d], [-d, d], [d, d]]).map(([x, y]) => c(100 + x, 100 + y, q, { fill: '#555', w: 2.4 })).join('');
const disc = (inner = '', o) => c(100, 100, 95, { w: 4, ...o }) + inner;

const P = [
  // id, shelf, name, search words, width in inches, the drawing's box, the drawing, how it is sewn
  ['zip-separating-coil', 'zips', 'Jacket zip, coil', 'separating open end full front hoodie nylon', 1.2, zipper({ L: 24, box: true })],
  ['zip-separating-metal', 'zips', 'Jacket zip, metal', 'separating open end full front brass', 1.2, zipper({ L: 24, kind: 'metal', box: true })],
  ['zip-separating-moulded', 'zips', 'Jacket zip, chunky moulded', 'separating open end full front puffer vislon plastic', 1.4, zipper({ L: 24, kind: 'moulded', box: true, tape: 36 })],
  ['zip-two-way', 'zips', 'Two-way jacket zip', 'double slider parka full front separating', 1.2, zipper({ L: 26, kind: 'moulded', two: true })],
  ['zip-half', 'zips', 'Half zip', 'pullover fleece closed', 1.1, zipper({ L: 11 })],
  ['zip-quarter', 'zips', 'Quarter zip', 'pullover collar closed', 1.1, zipper({ L: 7, pull: 'drop' })],
  ['zip-fly', 'zips', 'Trouser fly zip, metal', 'jeans closed end brass', 1, zipper({ L: 6, kind: 'metal' })],
  ['zip-pocket', 'zips', 'Pocket zip, flat', 'horizontal closed end bag', 7, flat(zipper({ L: 7 })), ''],
  ['zip-pocket-ring', 'zips', 'Pocket zip with ring pull', 'horizontal closed end bag metal', 7, flat(zipper({ L: 7, kind: 'metal', pull: 'ring' })), ''],
  ['pull-cord', 'zips', 'Cord loop pull', 'puller rope outdoor', .5, { vb: [60, 210], s: `<path d="M30 6C14 40 18 90 24 130M30 6C46 40 42 90 36 130" ${A({ fill: 'none', w: 9 })}/><path d="M30 6C14 40 18 90 24 130M30 6C46 40 42 90 36 130" ${A({ fill: 'none', w: 4, stroke: '#fff' })}/>` + r(16, 122, 28, 78, 8) + p('M16 142h28M16 180h28', T) }, ''],
  ['pull-moulded', 'zips', 'Moulded rubber pull', 'puller grip silicone outdoor', .5, { vb: [70, 220], s: ring(rr(24, 4, 22, 34, 9), rr(30, 10, 10, 20, 5)) + p('M18 38h34q8 60 4 150q-2 26 -21 26q-19 0 -21 -26q-4 -90 4 -150z') + [70, 92, 114, 136, 158].map(y => p(`M22 ${y}h26`, { fill: 'none', w: 5 })).join('') }, ''],
  ['pull-ball-chain', 'zips', 'Ball chain pull', 'puller beads metal', .3, { vb: [40, 230], s: Array.from({ length: 13 }, (_, i) => c(20, 12 + i * 17, 7)).join('') + '' }, ''],

  ['button-two-hole', 'buttons', 'Two-hole button', 'shirt plain', .45, { vb: [200, 200], s: disc(c(100, 100, 74, T) + holes(2)) }],
  ['button-four-hole-rim', 'buttons', 'Four-hole button, deep rim', 'coat blazer', .8, { vb: [200, 200], s: disc(c(100, 100, 78) + c(100, 100, 68, T) + holes(4, 17)) }],
  ['button-fisheye', 'buttons', 'Fisheye button', 'two hole trouser shirt', .5, { vb: [200, 200], s: disc(p('M44 100q56 -46 112 0q-56 46 -112 0z') + holes(2, 20, 8)) }],
  ['button-horn', 'buttons', 'Horn button', 'coat natural grain two hole', .9, { vb: [200, 200], s: disc(['M20 70q70 -34 160 -4', 'M10 104q80 -20 92 -10M118 96q40 0 70 14', 'M22 138q60 -14 150 6', 'M50 168q50 -12 96 0'].map(d => p(d, T)).join('') + holes(2)) }],
  ['button-square', 'buttons', 'Square button', 'four hole', .6, { vb: [200, 200], s: r(8, 8, 184, 184, 26, { w: 4 }) + r(30, 30, 140, 140, 16, T) + holes(4, 18) }],
  ['button-flower', 'buttons', 'Flower button', 'kids novelty shirt', .5, { vb: [200, 200], s: p(Array.from({ length: 6 }, (_, i) => { const a = i * Math.PI / 3, b = a + Math.PI / 3, q = t => `${f(100 + 58 * Math.cos(t))} ${f(100 + 58 * Math.sin(t))}`; return `${i ? '' : 'M' + q(a)}A34 34 0 0 1 ${q(b)}`; }).join('') + 'z', { w: 4 }) + holes(2, 16, 8) }],
  ['button-heart', 'buttons', 'Heart button', 'kids novelty', .5, { vb: [200, 190], s: p('M100 180C20 120 6 84 14 54C24 14 78 8 100 48C122 8 176 14 186 54C194 84 180 120 100 180z', { w: 4 }) + `<g transform="translate(0 -14)">${holes(2, 18, 8)}</g>` }],
  ['button-pearl-snap', 'buttons', 'Pearl snap', 'western shirt press stud', .45, { vb: [200, 200], s: disc(Array.from({ length: 24 }, (_, i) => { const a = i * Math.PI / 12; return p(`M${f(100 + 78 * Math.cos(a))} ${f(100 + 78 * Math.sin(a))}L${f(100 + 92 * Math.cos(a))} ${f(100 + 92 * Math.sin(a))}`, T); }).join('') + c(100, 100, 76) + p('M60 78q16 -28 46 -30', T)) }],
  ['button-toggle', 'buttons', 'Duffle toggle', 'horn coat peg', 2, { vb: [300, 76], s: p('M14 38C40 6 90 6 150 6S260 6 286 38C260 70 210 70 150 70S40 70 14 38z', { w: 4 }) + [118, 182].map(x => c(x, 38, 8, { fill: '#555' })).join('') + p('M118 38h64', { fill: 'none', w: 5 }) + p('M40 26q40 -10 60 -8M206 20q30 2 50 12', T) }],
  ['button-toggle-loop', 'buttons', 'Toggle with cord and patches', 'duffle coat closure fastening', 6, { vb: [620, 130], s: p('M10 16h84l40 49 -40 49h-84z') + p('M22 28h66l30 37 -30 37h-66z', D) + p('M610 16h-84l-40 49 40 49h84z') + p('M598 28h-66l-30 37 30 37h66z', D) + `<path d="M128 52h230a14 14 0 0 1 0 26h-230" ${A({ fill: 'none', w: 9 })}/><path d="M128 52h230a14 14 0 0 1 0 26h-230" ${A({ fill: 'none', w: 4, stroke: '#fff' })}/>` + p('M494 58h-140M494 72h-140', N) + p('M344 14q14 0 16 51q-2 51 -16 51q-14 0 -16 -51q2 -51 16 -51z', { w: 4 }) }],
  ['button-frog', 'buttons', 'Knotted frog closure', 'chinese knot cord loop', 3, { vb: [420, 150], s: ['M176 75H120', 'M244 75H300'].map(d => `<path d="${d}" ${A({ fill: 'none', w: 13 })}/><path d="${d}" ${A({ fill: 'none', w: 7, stroke: '#fff' })}/>`).join('') + [[84, 75], [50, 40], [50, 110], [336, 75], [370, 40], [370, 110]].map(([x, y]) => ring(cc(x, y, 28), cc(x, y, 14)) + c(x, y, 21, T)).join('') + c(210, 75, 32) + p('M182 62q28 22 56 0M182 88q28 -22 56 0M197 47q22 28 0 56M223 47q-22 28 0 56', T) }],
  ['button-covered', 'buttons', 'Fabric-covered button', 'self cover blazer dress', .6, { vb: [200, 200], s: disc(Array.from({ length: 13 }, (_, i) => { const x = 22 + i * 13, h = Math.sqrt(Math.max(0, 82 ** 2 - (x - 100) ** 2)); return p(`M${x} ${f(100 - h)}V${f(100 + h)}`, { fill: 'none', w: 1, stroke: '#9a9a9a' }); }).join('') + c(100, 100, 84, T)) }],

  ['snap-ring', 'hardware', 'Ring snap, open', 'press stud popper prong jersey baby', .4, { vb: [200, 200], s: ring(cc(100, 100, 95), cc(100, 100, 52), { w: 4 }) + c(100, 100, 80, T) + c(100, 100, 62, T) }],
  ['snap-cap', 'hardware', 'Snap, capped', 'button press stud popper spring jacket', .6, { vb: [200, 200], s: disc(c(100, 100, 80) + c(100, 100, 70, T) + p('M58 74q14 -26 44 -28', T)) }],
  ['snap-socket', 'hardware', 'Snap, socket side', 'press stud popper back', .6, { vb: [200, 200], s: disc(c(100, 100, 62) + c(100, 100, 30, { fill: '#555' }) + p('M74 44v112M126 44v112', T)) }],
  ['snap-sew-on', 'hardware', 'Sew-on snap', 'press stud popper', .5, { vb: [200, 200], s: disc([[100, 28], [172, 100], [100, 172], [28, 100]].map(([x, y]) => c(x, y, 11, { fill: '#555' })).join('') + c(100, 100, 46) + c(100, 100, 20)) }],
  ['snap-magnetic', 'hardware', 'Magnetic snap', 'bag closure', .75, { vb: [200, 200], s: disc(c(100, 100, 70) + c(100, 100, 58, T) + c(100, 100, 22, { fill: '#555' })) }],
  ['rivet-dome', 'hardware', 'Domed rivet', 'jeans stud denim', .35, { vb: [200, 200], s: disc(c(100, 100, 60) + p('M70 82q10 -22 34 -24', T)) }],
  ['rivet-nipple', 'hardware', 'Nipple rivet', 'jeans copper denim burr', .38, { vb: [200, 200], s: disc(c(100, 100, 40) + c(100, 100, 16, { fill: '#555' }) + c(100, 100, 78, T)) }],
  ['stud-pyramid', 'hardware', 'Pyramid stud', 'punk biker spike', .4, { vb: [200, 200], s: r(8, 8, 184, 184, 4, { w: 4 }) + p('M8 8l184 184M192 8L8 192', N) }],
  ['stud-cone', 'hardware', 'Cone stud', 'spike punk biker', .4, { vb: [200, 200], s: disc(c(100, 100, 10, { fill: I }) + [0, 60, 120, 180, 240, 300].map(a => p(`M${f(100 + 10 * Math.cos(a * Math.PI / 180))} ${f(100 + 10 * Math.sin(a * Math.PI / 180))}L${f(100 + 95 * Math.cos(a * Math.PI / 180))} ${f(100 + 95 * Math.sin(a * Math.PI / 180))}`, T)).join('')) }],
  ['eyelet', 'hardware', 'Metal eyelet', 'drawcord hood hole', .4, { vb: [200, 200], s: ring(cc(100, 100, 95), cc(100, 100, 50), { w: 4 }) + c(100, 100, 72, T) }],
  ['eyelet-stitched', 'hardware', 'Stitched eyelet', 'embroidered drawcord hood hole', .4, { vb: [200, 200], s: ring(cc(100, 100, 92), cc(100, 100, 40), { w: 2 }) + Array.from({ length: 40 }, (_, i) => { const a = i * Math.PI / 20; return p(`M${f(100 + 42 * Math.cos(a))} ${f(100 + 42 * Math.sin(a))}L${f(100 + 90 * Math.cos(a))} ${f(100 + 90 * Math.sin(a))}`, { fill: 'none', w: 2 }); }).join('') }],
  ['grommet', 'hardware', 'Grommet with washer', 'large eyelet bag banner', .9, { vb: [200, 200], s: ring(cc(100, 100, 95), cc(100, 100, 58), { w: 4 }) + c(100, 100, 84, T) + c(100, 100, 68, T) }],
  ['ring-d', 'hardware', 'D-ring', 'strap loop webbing bag', 1.2, { vb: [220, 180], s: ring('M10 14q0 -8 8 -8h184q8 0 8 8c0 100 -40 160 -100 160S10 114 10 14z', 'M32 28h156c-4 78 -34 124 -78 124S36 106 32 28z', { w: 4 }) }],
  ['ring-o', 'hardware', 'O-ring', 'strap loop harness', 1.2, { vb: [200, 200], s: ring(cc(100, 100, 95), cc(100, 100, 74), { w: 4 }) }],
  ['ring-square', 'hardware', 'Square ring', 'strap loop rectangle bag webbing', 1.3, { vb: [240, 150], s: ring(rr(6, 6, 228, 138, 16), rr(28, 28, 184, 94, 6), { w: 4 }) }],
  ['ring-triangle', 'hardware', 'Triangle ring', 'strap loop bag', 1.2, { vb: [220, 190], s: ring('M22 6h176q18 2 10 18l-86 152q-12 16 -24 0L12 24q-8 -16 10 -18z', 'M44 28h132l-66 118z', { w: 4 }) }],
  ['slider-tri-glide', 'hardware', 'Strap adjuster', 'tri-glide slider webbing backpack', 1.4, { vb: [240, 150], s: `<path fill-rule="evenodd" d="${rr(6, 6, 228, 138, 14)} ${rr(28, 26, 184, 36, 6)} ${rr(28, 88, 184, 36, 6)}" ${A({ w: 4 })}/>` }],
  ['slider-ladder', 'hardware', 'Ladder lock', 'strap adjuster webbing backpack', 1.4, { vb: [240, 190], s: `<path fill-rule="evenodd" d="M6 20q0 -14 14 -14h200q14 0 14 14l-10 150q-2 14 -16 14H32q-14 0 -16 -14z ${rr(30, 28, 180, 34, 6)} ${rr(36, 88, 168, 32, 6)}" ${A({ w: 4 })}/>` + p('M34 146h172M36 160h168', T) }],
  ['slider-bra', 'hardware', 'Slim strap slider', 'lingerie swim cami adjuster', .6, { vb: [240, 130], s: `<path fill-rule="evenodd" d="${rr(6, 6, 228, 118, 30)} ${rr(26, 24, 188, 28, 10)} ${rr(26, 78, 188, 28, 10)}" ${A({ w: 4 })}/>` }],
  ['buckle-side-release', 'hardware', 'Side-release buckle', 'clip backpack webbing plastic', 2.6, { vb: [420, 170], s: webbing(0, 45, 60, 80) + webbing(360, 45, 60, 80) + p('M54 22h120l22 -12v150l-22 -12H54z', { w: 4 }) + p('M196 22c40 -14 96 -14 128 0h44v126h-44c-32 14 -88 14 -128 0', { w: 4 }) + p('M196 40h70c22 0 22 24 0 24h-70M196 130h70c22 0 22 -24 0 -24h-70') + r(196, 74, 96, 22, 4) + ring(rr(66, 40, 22, 90, 5), rr(70, 46, 14, 78, 3)) + ring(rr(334, 40, 22, 90, 5), rr(338, 46, 14, 78, 3)) }],
  ['buckle-tactical', 'hardware', 'Quick-release metal buckle', 'cobra style clip belt webbing utility', 2.8, { vb: [440, 180], s: webbing(0, 45, 60, 90) + webbing(380, 45, 60, 90) + r(52, 26, 150, 128, 12, { w: 4 }) + r(202, 34, 60, 112, 4, { w: 4 }) + r(262, 26, 126, 128, 12, { w: 4 }) + r(206, 14, 52, 26, 6, { w: 4 }) + r(206, 140, 52, 26, 6, { w: 4 }) + r(74, 48, 24, 84, 5) + r(342, 48, 24, 84, 5) + [128, 176].map(x => c(x, 90, 7)).join('') }],
  ['buckle-prong', 'hardware', 'Belt buckle with prong', 'frame waist trench strap', 2, { vb: [240, 240], s: ring(rr(8, 8, 200, 224, 24), rr(38, 40, 140, 160, 10), { w: 4 }) + r(98, 12, 14, 216, 4) + p('M98 112h118q14 8 0 16H98z', { w: 4 }) }],
  ['buckle-double-d', 'hardware', 'Double D-ring belt', 'webbing strap waist cinch', 3, { vb: [420, 170], s: webbing(0, 35, 190, 100) + ring('M176 14h30c90 0 120 40 120 71s-30 71 -120 71h-30z', 'M194 32h14c70 0 100 28 100 53s-30 53 -100 53h-14z', { w: 4 }) + ring('M200 14h30c90 0 120 40 120 71s-30 71 -120 71h-30z', 'M218 32h14c70 0 100 28 100 53s-30 53 -100 53h-14z', { w: 4 }) }],
  ['buckle-cam', 'hardware', 'Cam buckle', 'strap lever roll-top webbing', 1.8, { vb: [300, 200], s: webbing(0, 45, 70, 110) + webbing(230, 45, 70, 110) + r(56, 22, 188, 156, 10, { w: 4 }) + r(76, 44, 92, 112, 6) + p('M168 44h60v112h-60z') + p('M182 56v88M194 56v88M206 56v88', T) }],
  ['cord-lock', 'hardware', 'Cord lock', 'toggle stopper drawcord spring', .7, { vb: [170, 250], s: ['M62 4v242', 'M108 4v242'].map(d => `<path d="${d}" ${A({ fill: 'none', w: 13 })}/><path d="${d}" ${A({ fill: 'none', w: 7, stroke: '#fff' })}/>`).join('') + r(20, 92, 130, 96, 22, { w: 4 }) + r(48, 62, 74, 32, 10, { w: 4 }) + c(85, 140, 22) + c(85, 140, 12, { fill: '#555' }) }],
  ['cord-lock-single', 'hardware', 'Cord lock, one cord', 'toggle stopper drawcord ball', .5, { vb: [150, 250], s: `<path d="M75 4v242" ${A({ fill: 'none', w: 15 })}/><path d="M75 4v242" ${A({ fill: 'none', w: 9, stroke: '#fff' })}/>` + c(75, 130, 56, { w: 4 }) + r(48, 56, 54, 26, 8, { w: 4 }) + c(75, 130, 40, T) }],
  ['cord-end', 'hardware', 'Cord end, bell', 'drawcord stopper tip', .4, { vb: [100, 230], s: `<path d="M50 4v80" ${A({ fill: 'none', w: 17 })}/><path d="M50 4v80" ${A({ fill: 'none', w: 11, stroke: '#fff' })}/>` + p('M32 74h36q22 70 18 124q-2 24 -36 24t-36 -24q-4 -54 18 -124z', { w: 4 }) + p('M26 104h48', T) }],
  ['cord-tip', 'hardware', 'Drawcord with metal tip', 'aglet hoodie lace', .25, { vb: [70, 330], s: `<path d="M35 4v210" ${A({ fill: 'none', w: 24 })}/><path d="M35 4v210" ${A({ fill: 'none', w: 18, stroke: '#fff' })}/>` + p(Array.from({ length: 13 }, (_, i) => `M27 ${12 + i * 16}l16 9`).join(''), T) + r(19, 212, 32, 108, 5, { w: 4 }) + p('M19 232h32M19 300h32', T) }],
  ['cord-knot', 'hardware', 'Drawcord with knot', 'hoodie lace flat', .4, { vb: [110, 330], s: p('M43 4h24v190h-24z') + p('M20 196q35 -26 70 0q14 24 -4 46q-31 20 -62 0q-18 -22 -4 -46z', { w: 4 }) + p('M24 204q36 34 66 30M86 200q-30 14 -60 40', N) + p('M40 250h30l8 72h-46z') + p('M44 322l2 -20M55 322v-22M66 322l-2 -20', T) }],
  ['drawcord-pair', 'hardware', 'Drawcord pair with eyelets', 'hoodie laces hood strings', 3.4, { vb: [340, 560], s: [40, 300].map((x, i) => { const d = `M${x} 40C${x + (i ? -20 : 20)} 200 ${x + (i ? 10 : -10)} 320 ${x} 460`; return ring(cc(x, 40, 30), cc(x, 40, 14)) + `<path d="${d}" ${A({ fill: 'none', w: 18 })}/><path d="${d}" ${A({ fill: 'none', w: 12, stroke: '#fff' })}/>` + r(x - 11, 452, 22, 96, 5); }).join('') }],
  ['hook-lobster', 'hardware', 'Swivel snap hook', 'lobster clasp lanyard bag strap clip', 1, { vb: [170, 330], s: ring(rr(35, 6, 100, 66, 16), rr(53, 24, 64, 30, 8), { w: 4 }) + r(70, 72, 30, 34, 4) + ring('M60 106h52q46 60 34 130q-14 84 -72 84q-56 0 -58 -66h28q4 38 32 38q30 0 36 -56q6 -50 -20 -86h-24v70h-24V120z', '', { w: 4 }) + p('M16 254V160l22 -14v108z', { w: 4 }) }],
  ['carabiner', 'hardware', 'Carabiner', 'clip key outdoor climbing', 1.4, { vb: [180, 330], s: ring('M60 6h58q50 6 54 60l-20 196q-10 62 -66 62Q10 324 10 240V70Q14 10 60 6z', 'M64 30h50q34 4 34 38l-20 190q-6 42 -42 42Q34 300 34 238V74Q36 34 64 30z', { w: 4 }) + p('M10 96v130M34 100v122', { fill: 'none', w: 5 }) + r(4, 140, 36, 44, 6, { w: 4 }) }],
  ['hook-g', 'hardware', 'G-hook', 'strap clip bag webbing', 1.2, { vb: [240, 220], s: ring('M14 6h212v90h-40V60H54v100h76v-40h40v80H30q-16 0 -16 -16z', '', { w: 4 }) }],
  ['hook-eye', 'hardware', 'Hook and eye', 'dress lingerie closure', .6, { vb: [260, 130], s: [['M30 34a13 13 0 1 0 14 13M30 96a13 13 0 1 1 14 -13M44 47C60 58 74 58 92 58M44 83C60 72 74 72 92 72M92 58h34q12 0 12 7t-12 7H92'], ['M230 34a13 13 0 1 1 -14 13M230 96a13 13 0 1 0 -14 -13M216 47C196 54 176 40 162 46q-10 6 -10 19t10 19C176 90 196 76 216 83']].map(([d]) => `<path d="${d}" ${A({ fill: 'none', w: 8 })}/><path d="${d}" ${A({ fill: 'none', w: 3, stroke: '#fff' })}/>`).join('') }],
  ['hook-bar', 'hardware', 'Trouser hook and bar', 'waistband closure flat', 1, { vb: [320, 120], s: p('M10 20h70q16 0 16 14v52q0 14 -16 14H10z', { w: 4 }) + p('M96 42h54q22 18 0 36H96z', { w: 4 }) + c(34, 40, 6) + c(34, 80, 6) + r(210, 14, 34, 92, 8, { w: 4 }) + p('M244 30h46q14 30 0 60h-46', { fill: 'none', w: 7 }) }],
  ['velcro-tab', 'hardware', 'Hook-and-loop tab', 'cuff strap velcro closure adjuster', 2.6, { vb: [360, 120], s: p('M6 6h290q58 0 58 54t-58 54H6z', { w: 4 }) + p('M18 18h274q48 0 48 42t-48 42H18z', D) + r(190, 28, 104, 64, 6) + Array.from({ length: 5 }, (_, i) => p(`M200 ${40 + i * 10}h84`, { fill: 'none', w: 3, dash: '2 5' })).join('') }],
  ['tab-button', 'hardware', 'Buttoned tab', 'cuff strap adjuster sleeve waist', 2.6, { vb: [360, 120], s: p('M6 6h280l66 54 -66 54H6z', { w: 4 }) + p('M18 18h264l50 42 -50 42H18z', D) + c(272, 60, 20) + c(265, 60, 3.4, { fill: '#555' }) + c(279, 60, 3.4, { fill: '#555' }) + p('M44 18v84', D) }],
  ['belt-loop', 'hardware', 'Belt loop', 'waistband trouser jeans', .45, { vb: [90, 380], s: r(10, 6, 70, 368, 0, { w: 4 }) + p('M22 8v364M68 8v364', D) + [16, 348].map(y => p(Array.from({ length: 9 }, (_, i) => `M${14 + i * 7} ${y}l5 14`).join(''), { fill: 'none', w: 2.4 })).join('') }],
  ['hang-loop', 'hardware', 'Hang loop', 'neck coat locker tab', 2, { vb: [320, 90], s: p('M10 60C60 0 260 0 310 60l-10 22C250 34 70 34 20 82z', { w: 4 }) + p('M28 58C80 18 240 18 292 58', D) }],
  ['chain', 'hardware', 'Curb chain', 'wallet neck strap metal', 6, { vb: [620, 60], s: Array.from({ length: 19 }, (_, i) => ring(`M${8 + i * 32} 30a22 15 -24 1 0 44 0a22 15 -24 1 0 -44 0z`, `M${18 + i * 32} 30a12 7 -24 1 0 24 0a12 7 -24 1 0 -24 0z`)).join('') }],
  ['label-woven', 'hardware', 'Woven neck label', 'brand tag sewn blank', 2, { vb: [320, 170], s: r(6, 6, 308, 158, 0, { w: 4 }) + p('M14 22h26M280 22h26M14 148h26M280 148h26', { fill: 'none', w: 5 }) + p('M24 40h272M24 130h272', { fill: 'none', w: 1.4, stroke: '#9a9a9a' }) }],
  ['label-flag', 'hardware', 'Flag label', 'side seam tag folded brand blank', .8, { vb: [170, 120], s: r(6, 6, 158, 108, 0, { w: 4 }) + p('M22 8v104', D) }],
  ['patch-leather', 'hardware', 'Leather waist patch', 'jeans brand jacron blank', 3, { vb: [360, 230], s: r(6, 6, 348, 218, 8, { w: 4 }) + r(20, 20, 320, 190, 4, D) }],
  ['patch-morale', 'hardware', 'Round patch, merrowed', 'embroidered badge blank', 2.5, { vb: [240, 240], s: ring(cc(120, 120, 112), cc(120, 120, 94), { w: 3 }) + Array.from({ length: 72 }, (_, i) => { const a = i * Math.PI / 36; return p(`M${f(120 + 95 * Math.cos(a))} ${f(120 + 95 * Math.sin(a))}L${f(120 + 111 * Math.cos(a + .05))} ${f(120 + 111 * Math.sin(a + .05))}`, T); }).join('') + c(120, 120, 94) }],
  ['reflective-tape', 'hardware', 'Reflective tape', 'safety strip hi-vis band', 8, { vb: [640, 90], s: r(4, 4, 632, 82, 0, { w: 4 }) + r(4, 18, 632, 54, 0, { fill: '#dcdcdc', w: 2 }) + p('M6 11h628M6 79h628', D) }],
  ['webbing-loops', 'hardware', 'Utility webbing panel', 'molle laser cut loops tactical bag vest', 6, { vb: [480, 230], s: r(6, 6, 468, 218, 8, { w: 4 }) + [40, 100, 160].map(y => r(14, y, 452, 34, 0) + Array.from({ length: 7 }, (_, i) => p(`M${40 + i * 67} ${y + 2}v30`, { fill: 'none', w: 5 })).join('')).join('') }],
  ['bag-foot', 'hardware', 'Bag foot', 'stud base metal', .5, { vb: [200, 200], s: disc(c(100, 100, 66) + c(100, 100, 40) + p('M80 88q6 -14 22 -16', T)) }],
  ['turn-lock', 'hardware', 'Turn lock', 'bag clasp twist metal', 1.3, { vb: [260, 190], s: `<path fill-rule="evenodd" d="${rr(6, 6, 248, 178, 40)} ${rr(76, 72, 108, 46, 20)}" ${A({ w: 4 })}/>` + r(108, 40, 44, 110, 18, { w: 4 }) + [[36, 40], [224, 40], [36, 150], [224, 150]].map(([x, y]) => c(x, y, 7)).join('') }]
];
export const OWN = [];
for (const [id, kind, label, words, width, d, sew] of P) { const [w, h] = d.vb, pad = 4, k = (w / h < .1 ? 2800 : 1400) / Math.max(w, h); const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-pad} ${-pad} ${w + 2 * pad} ${h + 2 * pad}" width="${Math.round((w + 2 * pad) * k)}" height="${Math.round((h + 2 * pad) * k)}">${d.s}</svg>`;
  OWN.push({ id: `own-${id}`, kind, label, words, width, file: `own-${id}.png`, aspect: +((w + 2 * pad) / (h + 2 * pad)).toFixed(3), svg, ...(sew !== undefined ? { sew } : {}) }); }
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  for (const x of readdirSync(DIR)) if (/^own-/.test(x)) unlinkSync(join(DIR, x));
  await Promise.all(OWN.map(async q => writeFileSync(join(DIR, q.file), await sharp(Buffer.from(q.svg)).png({ palette: true, colours: 32, compressionLevel: 9 }).toBuffer())));
  console.log('drawn', OWN.length);
  execFileSync(process.execPath, [join(dirname(fileURLToPath(import.meta.url)), 'name-parts.mjs')], { stdio: 'inherit' });
}
