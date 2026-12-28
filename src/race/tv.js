/* City Circuit: the cameras round the course (docs/race.md, "The broadcast").
 *
 * A race is filmed the way a broadcast is: from the car itself while it is driven, and from cameras round the course before the start and
 * after the flag. The race is written down as it happens (tape), so what is shown afterwards is the race that was driven.
 *
 *   FBTV.tape(cars)                 → { add(clock), at(t), start, end }          where every car was, thirty times a second, for the last 75 s
 *   FBTV.director(track, clear)     → { grid(u, me), replay(t, cars, me) }       each gives a shot: { x, y, z, to: [x, y, z], fov, focus, lens, cut, tv }
 *
 * clear(x, y, idx) brings a spot back over the road and its pavements: a camera is never put where a building might stand.
 */
(function () {
  'use strict';
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), lerp = (a, b, t) => a + (b - a) * t, ease = t => t * t * (3 - 2 * t);
  const turnTo = (a, b, t) => { let d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return a + d * t; };
  const RATE = 30, KEEP = 75 * RATE, F = 7; // for each car: x, y, the way it points, speed, steer, braking, point of the course

  function tape(cars) {
    const buf = new Float32Array(KEEP * cars.length * F), when = new Float64Array(KEEP); let count = 0, last = -Infinity;
    const slot = i => ((i % KEEP) + KEEP) % KEEP;
    return {
      get start() { return count ? when[slot(Math.max(0, count - KEEP))] : 0; }, get end() { return count ? when[slot(count - 1)] : 0; },
      add(clock) { if (clock - last < 1000 / RATE - 2) return; last = clock; const s = slot(count++); when[s] = clock; cars.forEach((k, c) => { const o = (s * cars.length + c) * F; buf[o] = k.x; buf[o + 1] = k.y; buf[o + 2] = k.yaw ?? k.h; buf[o + 3] = k.v; buf[o + 4] = k.show ? k.show.steer : 0; buf[o + 5] = k.show && k.show.braking ? 1 : 0; buf[o + 6] = k.idx; }); },
      // every car at a moment of the race, between the two frames either side of it
      at(t) { if (count < 2) return null; let lo = Math.max(0, count - KEEP), hi = count - 1; t = clamp(t, when[slot(lo)], when[slot(hi)]); while (hi - lo > 1) { const m = (lo + hi) >> 1; if (when[slot(m)] <= t) lo = m; else hi = m; }
        const a = slot(lo), b = slot(hi), f = clamp((t - when[a]) / Math.max(1, when[b] - when[a]), 0, 1); return cars.map((_, c) => { const p = (a * cars.length + c) * F, q = (b * cars.length + c) * F; return { x: lerp(buf[p], buf[q], f), y: lerp(buf[p + 1], buf[q + 1], f), h: turnTo(buf[p + 2], buf[q + 2], f), v: lerp(buf[p + 3], buf[q + 3], f), steer: lerp(buf[p + 4], buf[q + 4], f), braking: buf[p + 5] > 0.5, idx: buf[p + 6] }; }); } };
  }

  function director(track, clear) {
    const { P, n } = track, put = (x, y, z, idx, out) => { const e = clear(x, y, idx, out); return { x: e.x, y: e.y, z }; };
    const from = (k, ahead, side, z) => { const c = Math.cos(k.h), s = Math.sin(k.h); return put(k.x + c * ahead - s * side, k.y + s * ahead + c * side, z, k.idx); };
    const spot = (k, ahead, side, up = 0) => { const c = Math.cos(k.h), s = Math.sin(k.h); return [k.x + c * ahead - s * side, k.y + s * ahead + c * side, up]; };
    const far = (e, t) => Math.hypot(e.x - t[0], e.y - t[1], e.z - t[2]);
    let shot = null, seq = 0;
    // The shots of a replay. Each says how long it runs and, for a moment u of it (0 to 1), where the camera is and what it looks at.
    const kinds = {
      // from a post at the kerb, low, the car coming at the lens and away past it, the zoom closing in when it is far
      post: { len: 4.2, set(k, side) { const ahead = clamp(k.v * 2.3, 40, 150), i = (Math.round(k.idx + ahead / 8)) % n, p = P[i]; return { i, x: p.x - p.ty * side * 9.4, y: p.y + p.tx * side * 9.4 }; },
        at(k, u, m) { const e = { x: m.x, y: m.y, z: 0.62 }, to = spot(k, 0.4, 0, 0.55), d = far(e, to); return { ...e, to, fov: clamp(1300 / Math.max(d, 1) * 0.62, 13, 62), focus: d, lens: 0.5 }; } },
      // running beside the car at wheel height
      side: { len: 3.4, set: () => ({}), at(k, u, m, side) { const e = from(k, lerp(-2.2, 2.6, ease(u)), side * 5.4, 0.72), to = spot(k, 0.25, 0, 0.5); return { ...e, to, fov: 46, focus: far(e, to), lens: 0.12 }; } },
      // ahead of the nose, looking back at it and at whoever is behind
      nose: { len: 3.2, set: () => ({}), at(k, u, m, side) { const e = from(k, lerp(8.5, 6.2, u), side * lerp(2.2, 0.7, u), 0.5), to = spot(k, 0.6, 0, 0.55); return { ...e, to, fov: 40, focus: far(e, to), lens: 0.16 }; } },
      // low behind the rear wing, in the spray
      tail: { len: 2.8, set: () => ({}), at(k, u, m, side) { const e = from(k, lerp(-6.4, -5.0, u), side * 1.5, 0.78), to = spot(k, 3, 0, 0.62); return { ...e, to, fov: 50, focus: 5.5, lens: 0.1 }; } },
      // from the air, over the street
      heli: { len: 4.0, set: () => ({}), at(k, u, m, side) { const e = from(k, lerp(-26, -8, u), side * 5, lerp(24, 19, u)), to = spot(k, 4, 0, 0); return { ...e, to, fov: 40, focus: 30, lens: 0 }; } },
      // the camera over the driver's head
      board: { len: 3.2, open: true, set: () => ({}), at(k) { const c = Math.cos(k.h), s = Math.sin(k.h); return { x: k.x - c * 0.78, y: k.y - s * 0.78, z: 1.3, to: spot(k, 12, 0, 0.35), fov: 72, focus: 12, lens: 0 }; } },
    };
    const reel = ['post', 'side', 'heli', 'nose', 'board', 'post', 'tail', 'side', 'nose'];
    return {
      kinds,
      // Before the lights: along the grid at wheel height, then across the nose of the player's car, then up behind it. u runs 0 to 1.
      grid(u, me) { if (u >= 1) return null; const cut = u < 0.42 ? 0 : 1, moved = shot !== 'grid' + cut; shot = 'grid' + cut;
        if (cut === 0) { const w = u / 0.42, e = from(me, lerp(46, 20, w), -7.2, lerp(0.9, 0.6, w)), to = spot(me, lerp(30, 6, w), 0.5, 0.6); return { ...e, to, fov: 44, focus: far(e, to), lens: 0.14, cut: moved, tv: true }; }
        const w = (u - 0.42) / 0.58, e = from(me, lerp(6.4, 4.4, ease(w)), lerp(3.4, 1.5, ease(w)), lerp(0.55, 0.9, w)), to = spot(me, 0.3, 0, 0.55); return { ...e, to, fov: 40, focus: far(e, to), lens: 0.16, cut: moved, tv: true }; },
      // After the flag: one shot after another round the car k, at t seconds of the replay
      replay(t, k, open) { let cut = false; if (!shot || !shot.kind || t < shot.t0 || t > shot.t0 + shot.len) { let name = reel[seq++ % reel.length]; if (kinds[name].open && !open) name = reel[seq++ % reel.length]; const side = seq % 2 ? 1 : -1; shot = { kind: kinds[name], t0: t, len: kinds[name].len, side, m: kinds[name].set(k, side) }; cut = true; }
        return { ...shot.kind.at(k, clamp((t - shot.t0) / shot.len, 0, 1), shot.m, shot.side), cut, tv: true }; },
      reset() { shot = null; seq = 0; } };
  }

  window.FBTV = { tape, director };
})();
