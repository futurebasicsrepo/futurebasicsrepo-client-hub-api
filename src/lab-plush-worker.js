// Draws a plush's full pictures off to the side of the Pattern page (src/lab-pattern.html), so the page never stops while one is drawn. It is sent
// the pictures still to draw (shotsToDraw in src/lab-plush-views.js: each the build, its height, the view and the colours) and sends each back as
// it is done. A new list takes the place of the last: a part swapped twice is not drawn for the first swap.
import { buildPlush } from './lab-plush-parts.js';
import { softImage } from './lab-plush-soft.js';
let jobs = [], busy = false, last = '', toy = null;
function next() {
  const J = jobs.shift(); if (!J) { busy = false; return; } busy = true; const k = JSON.stringify(J.spec);
  try { if (k !== last) { toy = buildPlush(J.spec).soft; last = k; } self.postMessage({ key: J.key, q: softImage(toy, J.o) }); } catch (x) { last = ''; self.postMessage({ key: J.key, error: String(x?.message || x) }); }
  setTimeout(next, 0);
}
self.onmessage = e => { jobs = [...e.data]; if (!busy) next(); };
