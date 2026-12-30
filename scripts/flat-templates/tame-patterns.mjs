// The sketches' own pattern fills (rib, mesh) came out of the drawing program placed thousands of units off the page. A repeating fill looks the
// same moved by whole repeats, but librsvg counts pixels in 16 bits: drawn large enough (a transparent PNG of the crewneck was), the whole
// sketch failed. This moves every pattern to within one repeat of the page, which changes nothing in the picture. Safe to run again.
//   node scripts/flat-templates/tame-patterns.mjs [--check]     --check: change nothing, exit 1 if a sketch needs it
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
const DIR = new URL('../../src/flat-templates/', import.meta.url), FAR = 400, r2 = v => String(Math.round(v * 100) / 100);
const attr = (tag, n) => (new RegExp(`\\s${n}="([^"]*)"`).exec(tag) || [])[1];

// "translate(..) rotate(..) scale(..)" as a matrix [a b c d e f]
export function matrixOf(t = '') {
  let m = [1, 0, 0, 1, 0, 0]; const by = n => { const [a, b, c, d, e, f] = m; m = [a * n[0] + c * n[1], b * n[0] + d * n[1], a * n[2] + c * n[3], b * n[2] + d * n[3], a * n[4] + c * n[5] + e, b * n[4] + d * n[5] + f]; };
  for (const [, k, v] of t.matchAll(/(\w+)\(([^)]*)\)/g)) { const n = v.trim().split(/[\s,]+/).map(Number), q = (n[0] || 0) * Math.PI / 180;
    if (k === 'translate') by([1, 0, 0, 1, n[0], n[1] || 0]); else if (k === 'scale') by([n[0], 0, 0, n[1] ?? n[0], 0, 0]); else if (k === 'matrix') by(n);
    else if (k === 'rotate') { if (n.length > 1) by([1, 0, 0, 1, n[1], n[2]]); by([Math.cos(q), Math.sin(q), -Math.sin(q), Math.cos(q), 0, 0]); if (n.length > 1) by([1, 0, 0, 1, -n[1], -n[2]]); }
    else if (k === 'skewX') by([1, 0, Math.tan(q), 1, 0, 0]); else if (k === 'skewY') by([1, Math.tan(q), 0, 1, 0, 0]); else throw new Error('transform ' + k); }
  return m;
}
export function tame(svg) {
  const tags = [...svg.matchAll(/<pattern\b[^>]*>/g)].map(x => x[0]), byId = new Map(tags.map(t => [attr(t, 'id'), t]));
  const own = (t, n, hops = 0) => attr(t, n) ?? (hops < 9 && attr(t, '(?:xlink:)?href') && byId.get(attr(t, '(?:xlink:)?href').slice(1)) ? own(byId.get(attr(t, '(?:xlink:)?href').slice(1)), n, hops + 1) : undefined);
  return svg.replace(/<pattern\b[^>]*>/g, tag => {
    const said = attr(tag, 'patternTransform'); if (!said) return tag; const [a, b, c, d, e, f] = matrixOf(said); if (Math.abs(e) < FAR && Math.abs(f) < FAR) return tag;
    const w = Number(own(tag, 'width')), h = Number(own(tag, 'height')), det = a * d - b * c; if (own(tag, 'patternUnits') !== 'userSpaceOnUse' || !(w > 0 && h > 0 && Math.abs(det) > 1e-9)) throw new Error('a pattern this cannot move: ' + tag.slice(0, 120));
    const i = Math.round((d * e - c * f) / det / w), j = Math.round((a * f - b * e) / det / h); // how many whole repeats away it is
    const x = e - (a * i * w + c * j * h), y = f - (b * i * w + d * j * h), rest = said.replace(/^\s*translate\([^)]*\)\s*/, '');
    const moved = /^\s*translate\(/.test(said) && !/translate|matrix/.test(rest) ? `translate(${r2(x)} ${r2(y)})${rest ? ' ' + rest : ''}` : `matrix(${[a, b, c, d].map(v => Math.round(v * 1e6) / 1e6).join(' ')} ${r2(x)} ${r2(y)})`;
    return tag.replace(said, moved);
  });
}
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  const need = [];
  for (const f of readdirSync(DIR).filter(f => f.endsWith('.svg'))) { const t = readFileSync(new URL(f, DIR), 'utf8'), n = tame(t); if (n !== t) { need.push(f); if (!process.argv.includes('--check')) writeFileSync(new URL(f, DIR), n); } }
  console.log(need.length ? `${process.argv.includes('--check') ? 'Need it' : 'Moved'}: ${need.join(', ')}` : 'Every pattern is on its page.'); if (need.length && process.argv.includes('--check')) process.exitCode = 1;
}
