/* City Circuit: trouble (docs/race.md, "Trouble, and the patrol").
 *
 * At the wheel in the free city, running into things is noticed. Every car hit, hydrant flattened and person shouldered aside adds to the trouble; it dies down
 * by itself when she behaves. Enough of it and a patrol car is sent, from somewhere out of sight; a good deal more, and there is a second. They come by the
 * streets, on the same tyres as anybody (drive.js), and try to sit on her bumper. Out of their sight for long enough and they have lost her, which is worth
 * points. Stopped with one of them beside her, she is pulled over: some of the score goes on the ticket, and that is the end of it. On foot or on the board she
 * is harder to follow: a park has no road through it. It wins nothing but points, and a run for the prize has none of it.
 *
 * The rules only, with no browser in them, so the tests can be chased too. What is seen is patrol.js.
 *
 *   FBHeat.create(world, { net, fleet, most }) → { step(dt, X) → events, cars: [the cars driven], on, trouble (0 to 1), level, unseen (0 to 1), quit(X) }
 *     net: every street (streets.js); most: how many cars this device can have
 *     X: { me, driven: the car she is driving or null, calm: nothing is minded just now, score, clear(x0, y0, x1, y1): 1 when nothing stands between, events: what happened }
 *     events: { kind: 'called' | 'more' | 'lost' (pts) | 'fined' (fine) | 'seen' | 'hidden' }
 */
(function () {
  'use strict';
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), hyp = Math.hypot, wrap = a => { a = (a + Math.PI) % (Math.PI * 2); return (a < 0 ? a + Math.PI * 2 : a) - Math.PI; };
  const SENT = 60, SECOND = 135, FULL = 170;     // the trouble at which one is sent, and another, and the most it can be
  const HIDE = 7.5, HOLD = 2.2;                  // the seconds out of sight that lose them, and stopped beside one that end it
  const COAT = 0xf1f0ea;
  // what each thing is worth, by how hard it was
  const worth = e => (e.kind === 'person' ? 16 : e.kind !== 'bump' || e.what === 'land' ? 0 : e.other ? 9 + clamp((e.dv - 1.4) * 2.2, 0, 26) : e.what === 'thing' ? 4 : e.what === 'knocked' ? 10 : 0);

  function create(W, o) {
    const D = window.FBDrive, F = o.fleet, net = o.net, most = o.most || 1, cars = []; let trouble = 0, quiet = 9, on = false, unseen = 0, held = 0, wait = 0, lasted = 0, saw = true, found = false, seed = (o.seed || 7) * 7907 % 2147483647; const r = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    const sit = d => F.stand(d.car, d.x, d.y, d.h), room = (x, y, but) => !D.blocked(W, x, y, but, 1.25);

    // One is sent: from a street corner a hundred metres or so off, by the road, that she cannot see. It takes the place of a parked car far away
    function send(X, near = 85, far = 210) {
      const me = X.me; let car = null, best = -1; for (const c of F.cars) { if (c.gone || c.flow || c.moved || c.driver || c.kind !== 'sedan' || c === X.keep) continue; const e = hyp(c.x - me.x, c.y - me.y); if (e > 260 && e < 1e9 && e > best) { best = e; car = c; } } if (!car) return null;
      let at = null, score = -Infinity; for (let i = 0; i < 70; i++) { const n = net.nodes[Math.floor(r() * net.nodes.length)], e = n && hyp(n.x - me.x, n.y - me.y); if (!n || e < near || e > far) continue; const to = n.to.filter(q => q[2] >= 7 && q[1] > 14); if (!to.length) continue; const [m, L] = to[Math.floor(r() * to.length)], k = clamp(9 / L, 0, 0.5), x = n.x + (m.x - n.x) * k, y = n.y + (m.y - n.y) * k; if (!room(x, y)) continue; const way = net.way({ x, y }, me); if (way.d > far * 2.2) continue; const v = -way.d - (X.clear(me.x, me.y, x, y) > 0.98 ? 260 : 0) - cars.reduce((t, d) => t + (hyp(d.x - x, d.y - y) < 40 ? 200 : 0), 0); if (v > score) { score = v; at = { x, y, way }; } }
      if (!at) return null; const p = at.way.pts.find(q => hyp(q[0] - at.x, q[1] - at.y) > 6) || [me.x, me.y], was = { x: car.x, y: car.y, a: car.a, coat: car.coat, moved: car.moved }; car.coat = COAT; F.stand(car, at.x, at.y, Math.atan2(p[1] - at.y, p[0] - at.x));
      const d = D.start(W, F, car, { damage: 'full' }); d.was = was; d.patrol = true; d.path = at.way.pts; d.at = 0; d.asked = -9; car.driver = d; cars.push(d); sit(d); return d;
    }
    // Sent home: it is put back where it was taken from, once she is too far off to see it go
    function home(d) { const i = cars.indexOf(d); if (i >= 0) cars.splice(i, 1); d.car.driver = null; d.car.gone = false; d.car.roll = null; d.car.dmg = null; d.car.coat = d.was.coat; F.stand(d.car, d.was.x, d.was.y, d.was.a); d.car.moved = d.was.moved; }

    // The driver: along the streets to where she is, straight at her when there is nothing between, round what stands in the way, and out of a corner backwards
    function drive(d, dt, X, slot) {
      const me = X.me, vx = Math.cos(me.dir) * me.v, vy = Math.sin(me.dir) * me.v, gap = hyp(me.x - d.x, me.y - d.y); let gx, gy, v;
      W.lift(d.car.box);
      if (d.off) { v = 9; if (d.clock - d.asked > 2.5 || !d.path) { d.asked = d.clock; const n = net.nodes[Math.floor(r() * net.nodes.length)]; if (!d.goal || hyp(d.goal.x - d.x, d.goal.y - d.y) < 30) d.goal = n; d.path = net.way(d, d.goal).pts; d.at = 0; } }
      else { d.sees = gap < 26 || gap < 120 && X.clear(d.x, d.y, me.x, me.y) > 0.98; if (d.sees) d.last = { x: me.x, y: me.y, vx, vy }; if (d.sees) found = true; const to = found && d.last && !d.sees && unseen > 1.5 ? d.last : me; // it is told where she is until one of them has seen her; after that, out of sight, it goes to where she was last seen
        if (gap > 24 || !d.sees) { if (d.clock - d.asked > 0.9) { d.asked = d.clock + r() * 0.2; d.path = net.way(d, to).pts; d.at = 0; } } else d.path = null;
        v = gap > 70 ? 27 : gap > 26 ? clamp(me.v + 7, 13, 30) : clamp(me.v + (gap > 9 ? 3.2 : 0.4), me.v < 2 ? (gap > 8.5 ? 5 : 0) : 6, 32); }
      if (d.path) { while (d.at < d.path.length - 1 && hyp(d.path[d.at][0] - d.x, d.path[d.at][1] - d.y) < 7 + d.v * 0.42) d.at++; [gx, gy] = d.path[Math.min(d.at, d.path.length - 1)];
        const n = d.path[Math.min(d.at + 1, d.path.length - 1)], turn = Math.abs(wrap(Math.atan2(n[1] - gy, n[0] - gx) - Math.atan2(gy - d.y, gx - d.x))), to = hyp(gx - d.x, gy - d.y); if (turn > 0.5) v = Math.min(v, Math.sqrt(60 + Math.max(0, to - 8) * 17)); }
      else { const lead = clamp(gap / 22, 0, 0.9), side = slot ? 3.0 : 0; /* the second sits off her shoulder */ gx = me.x + vx * lead - Math.sin(me.dir) * side; gy = me.y + vy * lead + Math.cos(me.dir) * side; }
      // the straightest way there that a car fits through
      const h0 = Math.atan2(gy - d.y, gx - d.x), look = clamp(8 + d.v * 0.9, 9, 28); let h = h0, best = -1, free = 0; if (d.clock - (d.tried || -9) > 0.12) { d.tried = d.clock; for (const a of [0, 0.18, -0.18, 0.38, -0.38, 0.65, -0.65]) { const C = Math.cos(h0 + a), S = Math.sin(h0 + a); let u = 3; for (; u < look; u += 1.6) if (!room(d.x + C * u, d.y + S * u, d.car.box) && !(hyp(d.x + C * u - me.x, d.y + S * u - me.y) < 3.4)) break; const q = u - Math.abs(a) * 9; if (q > best) { best = q; h = h0 + a; free = u; } } d.lean = h - h0; d.free = free; } else { h = h0 + (d.lean || 0); free = d.free ?? look; }
      const e = wrap(h - d.h); v = Math.min(v, 3.5 + Math.sqrt(Math.max(0, free - 3) * 15), Math.abs(e) > 0.6 ? 7.5 : 99); let inp;
      if (d.back > d.clock) inp = { x: clamp(e * 2, -1, 1), b: 1, g: 0 }; else if (d.stuck > 0.8 && v > 1) { d.back = d.clock + 1.1; inp = { x: 0, b: 1, g: 0 }; } else inp = { x: clamp(-e * 2.7, -1, 1), g: d.v < v ? clamp((v - d.v) * 0.45, 0.12, 1) : 0, b: d.u > v + 1.5 ? clamp((d.u - v) * 0.16, 0.2, 1) : 0 };
      D.step(d, dt, inp); d.hits = d.events.splice(0).filter(q => q.dv > 2); sit(d);
    }

    const end = X => { on = false; trouble = 0; unseen = held = 0; quiet = 0; wait = 22; void X; for (const d of cars) { d.off = true; d.sees = false; d.goal = null; d.path = null; d.gone0 = d.clock; } };
    return {
      cars, get on() { return on; }, get trouble() { return clamp(trouble / SENT, 0, 1); }, get level() { return on ? cars.filter(d => !d.off).length || 1 : 0; }, get unseen() { return on ? clamp(unseen / HIDE, 0, 1) : 0; }, get held() { return clamp(held / HOLD, 0, 1); },
      add(n) { trouble = Math.min(FULL, trouble + n); quiet = 0; },
      quit(X) { if (on) end(X); wait = 4; },
      step(dt, X) {
        const out = [], me = X.me; wait = Math.max(0, wait - dt); quiet += dt; if (X.calm) { X.events.length = 0; if (on) end(X); trouble = 0; }
        for (const e of X.events.splice(0)) { if (!X.driven || (e.kind === 'person' && !X.driven)) continue; const n = worth(e) * (e.other && e.other.driver && e.other.driver.patrol ? 0.6 : 1); if (n) { trouble = Math.min(FULL, trouble + n); quiet = 0; } }
        if (!on) { if (quiet > 3.5) trouble = Math.max(0, trouble - dt * 5); if (trouble >= SENT && !wait && X.driven && cars.length < 3) { if (send(X)) { on = true; saw = true; found = false; unseen = held = lasted = 0; trouble = SENT; out.push({ kind: 'called' }); } else wait = 3; } }
        else {
          lasted += dt; if (trouble >= SECOND && cars.filter(d => !d.off).length < Math.min(2, most) && !wait) { if (send(X, 70, 190)) out.push({ kind: 'more' }); wait = 4; }
          const after = cars.filter(d => !d.off), range = X.driven ? 1 : 0.6, seen = after.some(d => d.sees && hyp(d.x - me.x, d.y - me.y) < 120 * range); // on foot she is easier to miss
          unseen = seen || (!found && lasted < 25) ? 0 : unseen + dt * /* on its way does not count, unless it is a long time coming */ (after.some(d => hyp(d.x - me.x, d.y - me.y) < 32) ? 0.5 : 1); if (seen !== saw && (seen || unseen > 0.6)) { saw = seen; if (lasted > 4) out.push({ kind: seen ? 'seen' : 'hidden' }); }
          const beside = after.some(d => hyp(d.x - me.x, d.y - me.y) < 7.6 && d.v < 6); held = beside && me.v < 1.5 ? held + dt : Math.max(0, held - dt * 2);
          if (held >= HOLD) { const fine = Math.min(Math.round((X.score || 0) * 0.1 / 50) * 50, 2500); out.push({ kind: 'fined', fine }); end(X); }
          else if (unseen >= HIDE && lasted > 6) { const pts = Math.round((600 * after.length + Math.min(1400, lasted * 14)) / 50) * 50; out.push({ kind: 'lost', pts }); end(X); }
        }
        cars.slice().forEach((d, i) => { drive(d, dt, X, i % 2); if (d.off && d.clock - (d.gone0 || 0) > 4) { const g = hyp(d.x - me.x, d.y - me.y); if (g > 170 || g > 60 && X.clear(d.x, d.y, me.x, me.y) < 0.98) home(d); } });
        return out;
      },
      stop() { for (const d of cars.slice()) home(d); on = false; },
    };
  }
  window.FBHeat = { create, worth, SENT, SECOND, HIDE, HOLD };
})();
