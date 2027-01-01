/* City Circuit: driving about the city (docs/race.md, "Getting in and out of cars").
 *
 * In a free skate the cars at the kerb can be got into. This file is the rules of it, with no browser in it, so the tests can drive the city too:
 * which car is near enough, how it goes, what it meets, and where there is room to step out. The picture is ride.js.
 *
 * It is driven with the same pedals, gears and tyres as a race car (game.js), but over open ground instead of along a course, so here a car has a
 * speed of its own in every direction: it slides when it is going one way and pointing another, spins when it is hit at a corner, leaves the ground
 * over the top of a hill, and rolls back down one. The world is the skater's (roam.js): the same walls, trees, posts, steps and other cars.
 *
 *   FBDrive.fleet(world, [{ x, y, a, kind }, …]) → the cars at the kerb, tied to what stands for them in the world: { cars, near(x, y, r), move(dt) }
 *   FBDrive.start(world, fleet, car) → the car, being driven      FBDrive.step(d, dt, { x, g, b, hand }) → what happened: d.events
 *   FBDrive.doorway(d) → where the driver stands to get in        FBDrive.stepOut(d) → where there is room to get out, or null
 */
(function () {
  'use strict';
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), lerp = (a, b, t) => a + (b - a) * t, hyp = Math.hypot, ease = (k, dt) => 1 - Math.exp(-k * dt), wrap = a => { a = (a + Math.PI) % (Math.PI * 2); return (a < 0 ? a + Math.PI * 2 : a) - Math.PI; };
  const G = 9.8, LOW = 0.32, REVERSE = 11, AIR = 8.6; // what a car rolls over (kerbs and steps), the most it does going backwards, m/s, and how fast it comes down when it is off the ground
  const LIGHT = { rail: 0.94, crate: 0.93, cones: 0.99, bench: 0.88, hydrant: 0.86, table: 0.96 }; // what is sent flying, and the share of its speed the car keeps
  // What people drive every day. top, pull, grip, brake: as in game.js, and a good deal less than a race car's. L, W: length and width; base: from axle to
  // axle; door: the driver's, from its hinge to its lock, measured along the car from its middle (roadcars.js draws it there)
  const KINDS = {
    sedan: { name: 'sedan', shape: 'sedan', top: 46, pull: 9.6, grip: 12.4, brake: 15, L: 4.72, W: 1.90, base: 2.80, door: [0.68, -0.16], lock: 0.60 },
    hatch: { name: 'hatchback', shape: 'hatch', top: 42, pull: 9.2, grip: 13.4, brake: 15, L: 4.06, W: 1.92, base: 2.54, door: [0.72, -0.52], lock: 0.62 },
    mini: { name: 'little hatchback', shape: 'mini', top: 38, pull: 8.6, grip: 14.2, brake: 15.5, L: 3.60, W: 1.77, base: 2.35, door: [0.78, -0.42], lock: 0.66 },
    // Two wheels (twos.js). two: she sits on it and not in it. back: the most it does backwards, paddled with her feet. mass: against a car's, when one meets the
    // other. spill: a knock harder than this, in m/s, and she is off it. sound: its engine, if it has one
    bicycle: { name: 'bicycle', shape: 'bicycle', two: true, top: 11.5, pull: 3.6, grip: 9.5, brake: 8, L: 1.76, W: 0.56, base: 1.08, door: [0.05, -0.45], lock: 0.78, back: 1.1, mass: 0.06, spill: 5.5, sound: null },
    scooter: { name: 'scooter', shape: 'scooter', two: true, top: 22, pull: 5.4, grip: 10.5, brake: 10, L: 1.84, W: 0.70, base: 1.28, door: [0.0, -0.55], lock: 0.72, back: 1.1, mass: 0.12, spill: 7, sound: 'scooter' },
    twin: { name: 'motorcycle', shape: 'blacktop', two: true, top: 50, pull: 11.5, grip: 12.6, brake: 14, L: 2.38, W: 0.86, base: 1.66, door: [-0.1, -0.7], lock: 0.58, back: 1.1, mass: 0.24, spill: 9, sound: 'blacktop' },
    sport: { name: 'sport bike', shape: 'hairpin', two: true, top: 62, pull: 14.5, grip: 14.2, brake: 16, L: 2.06, W: 0.78, base: 1.42, door: [-0.05, -0.65], lock: 0.54, back: 1.1, mass: 0.20, spill: 9, sound: 'hairpin' },
  };
  const COLOURS = [[0xe9e9e6, 'white'], [0xb9bcc0, 'silver'], [0x6d7176, 'grey'], [0x17181b, 'black'], [0x23365c, 'navy'], [0x8a1c20, 'red'], [0x2f4a3c, 'green'], [0xc9bfa9, 'sand'], [0x3f6f9a, 'blue']], called = c => `${(COLOURS.find(q => q[0] === c.coat) || [0, 'parked'])[1]} ${KINDS[c.kind].name}`;

  const topOf = (b, x, y) => (b.slope ? b.h * clamp(((x - b.x) * b.c + (y - b.y) * b.s + b.l) / (2 * b.l), 0, 1) : b.h);

  // ---------- the cars at the kerb ----------
  function fleet(W, list) {
    const by = new Map(), spot = (x, y) => Math.round(x) * 65536 + Math.round(y); for (const b of W.boxes) if (b.kind === 'car') by.set(spot(b.x, b.y), b); // (there are thousands, so each is looked up by where it stands)
    const cars = list.map((c, i) => { let box = null, best = 0.5; for (let u = -1; u <= 1; u++) for (let v = -1; v <= 1; v++) { const b = by.get(spot(c.x + u, c.y + v)); if (!b) continue; const d = Math.abs(b.x - c.x) + Math.abs(b.y - c.y); if (d < best) { best = d; box = b; } } return { i, x: c.x, y: c.y, a: c.a, kind: c.kind, coat: c.coat, home: [c.x, c.y, c.a], box, src: c }; }).filter(c => c.box && KINDS[c.kind]), rolling = new Set();
    // some of them are two-wheelers instead (twos.js): the same place at the kerb, and a good deal less of it
    if (window.FBTwos) for (const [c, kind] of window.FBTwos.choose(cars)) { const K = KINDS[kind]; c.kind = kind; c.two = true; c.mass = K.mass; W.set(c.box, c.x, c.y, c.a, K.L, K.W); }
    const stand = (c, x, y, a) => { const K = KINDS[c.kind]; c.x = x; c.y = y; c.a = a; c.moved = true; W.set(c.box, x, y, a, K.L, K.W); };
    // a car that has been run into goes with it, turning, and scrubs to a stop within a few metres; a wall stops it
    const shove = (c, vx, vy, w) => { if (c.driver) { const q = c.driver; q.vx += vx; q.vy += vy; q.w = clamp(q.w + w, -3, 3); return; } /* somebody is driving it (missions.js) */ const m = c.roll ||= { vx: 0, vy: 0, w: 0 }; m.vx += vx; m.vy += vy; m.w = clamp(m.w + w, -2.4, 2.4); rolling.add(c); };
    const move = dt => { const moved = []; for (const c of rolling) { const m = c.roll, v = hyp(m.vx, m.vy), k = Math.max(0, 1 - 5.5 * dt / Math.max(v, 0.01)); const x = c.x + m.vx * dt, y = c.y + m.vy * dt, a = c.a + m.w * dt, K = KINDS[c.kind], C = Math.cos(a), S = Math.sin(a); let ok = true; for (const [u, q] of [[1, 1], [1, -1], [-1, 1], [-1, -1], [1, 0], [-1, 0]]) { const px = x + C * u * K.L / 2 - S * q * K.W / 2, py = y + S * u * K.L / 2 + C * q * K.W / 2; if (blocked(W, px, py, c.box)) { ok = false; break; } } if (ok) { stand(c, x, y, a); moved.push(c); } else { m.vx = m.vy = m.w = 0; } m.vx *= k; m.vy *= k; m.w *= Math.exp(-3.4 * dt); if (hyp(m.vx, m.vy) < 0.05 && Math.abs(m.w) < 0.05) { c.roll = null; rolling.delete(c); } } return moved; };
    return { cars, stand, shove, move, near(x, y, r = 5) { let best = null, bd = r; for (const c of cars) { if (c.gone) continue; const dx = x - c.x, dy = y - c.y; if (Math.abs(dx) > r + 3 || Math.abs(dy) > r + 3) continue; const C = Math.cos(c.a), S = Math.sin(c.a), K = KINDS[c.kind], d = hyp(Math.max(0, Math.abs(dx * C + dy * S) - K.L / 2), Math.max(0, Math.abs(-dx * S + dy * C) - K.W / 2)); if (d < bd) { bd = d; best = c; } } return best; } };
  }
  // is there something here a car cannot stand in? (not counting `but`)
  function blocked(W, x, y, but, pad = 0, up = 0) {
    if (W.field && W.field.high(x, y) > W.field.top(x, y) + LOW) return true;
    for (const b of W.about('boxes', x, y, 0)) { if (b === but || topOf(b, x, y) < up + LOW) continue; const dx = x - b.x, dy = y - b.y; if (Math.abs(dx * b.c + dy * b.s) < b.l + pad && Math.abs(-dx * b.s + dy * b.c) < b.w + pad) return true; }
    for (const p of W.about('posts', x, y, 0)) if (!p.soft && hyp(x - p.x, y - p.y) < p.r + pad) return true;
    for (const w of W.about('walls', x, y, 0)) { const dx = x - w.x, dy = y - w.y, t = dx * w.tx + dy * w.ty, d = dx * w.nx + dy * w.ny; if (t > 0 && t < w.L && d < pad && d > -1.6) return true; } return false;
  }

  // ---------- behind the wheel ----------
  // The ground, and whatever stands on it that a wheel can be on: a kerb, a ramp, a raised square, a flight of steps. up: how high off the ground the car is
  // already, so it climbs a ramp from its foot and not from its back
  const base = (W, x, y) => (W.height ? W.height(x, y) : 0), heightAt = (W, x, y, up = 0) => base(W, x, y) + window.FBRoam.floorAt(W, x, y, up + LOW);
  function start(W, F, car, o = {}) {
    const spec = { ...KINDS[car.kind], color: car.coat }; W.lift(car.box); car.gone = true; car.roll = null;
    return { world: W, fleet: F, car, spec, x: car.x, y: car.y, h: car.a, vx: 0, vy: 0, w: 0, u: 0, s: 0, v: 0, z: heightAt(W, car.x, car.y), vz: 0, air: 0, wheel: 0, slip: 0, lat: 0, load: 0, thr: 0, brk: 0, gr: 1, rev: 0, back: false, gone: 0, stuck: 0, aid: { damage: spec.two ? 'off' : o.damage || 'full' }, dmg: car.dmg || null, pitch: 0, roll: 0, clock: 0, events: [], safe: [car.x, car.y, car.a] };
  }
  // where it stands when it is left
  function leave(d) { const c = d.car; d.fleet.stand(c, d.x, d.y, d.h); c.gone = false; c.dmg = d.dmg; }
  const doorway = d => { const K = d.spec || KINDS[d.kind], h = d.h ?? d.a, u = (K.door[0] + K.door[1]) / 2 - 0.05, v = K.W / 2 + 0.52, C = Math.cos(h), S = Math.sin(h); return { x: d.x + C * u - S * v, y: d.y + S * u + C * v, h: h - Math.PI / 2 }; };
  // where there is room to get out: her own door, or across and out of the other one, or off the back
  function stepOut(d) { const K = d.spec, C = Math.cos(d.h), S = Math.sin(d.h), u = (K.door[0] + K.door[1]) / 2 - 0.05; for (const [a, b, side] of [[u, K.W / 2 + 0.55, 1], [u, -K.W / 2 - 0.55, -1], [-K.L / 2 - 0.6, 0, 0], [K.L / 2 + 0.6, 0, 0]]) { const x = d.x + C * a - S * b, y = d.y + S * a + C * b; if (!window.FBRoam.solid(d.world, x, y, 0.1, 0.24)) return { x, y, side, h: side ? d.h + side * Math.PI / 2 : d.h }; } return null; }

  function step(d, dt, inp) { const n = Math.max(1, Math.ceil(dt / 0.0126)); for (let i = 0; i < n; i++) move(d, dt / n, inp || {}); return d; }
  function move(d, dt, inp) {
    const W = d.world, R = window.FBRace, s = R.hurt(d, d.spec), say = (kind, e) => d.events.push({ kind, ...(e || {}) }); d.clock += dt;
    let g = clamp(+inp.g || 0, 0, 1), b = clamp(+inp.b || 0, 0, 1); const hand = Boolean(inp.hand) && !d.air;
    // the brake, once the car has stopped, is reverse; the gas then brakes it, and drives off forwards again
    if (!d.back && b > 0.1 && g < 0.1 && d.u < 0.5) d.back = true; else if (d.back && (d.u > -0.4 && g > 0.05 || (b < 0.05 && Math.abs(d.u) < 0.3))) d.back = false;
    let C = Math.cos(d.h), S = Math.sin(d.h); d.u = d.vx * C + d.vy * S; d.s = -d.vx * S + d.vy * C;
    const slope = W.slope ? W.slope(d.x, d.y) : [0, 0], down = -(slope[0] * C + slope[1] * S), across = -(-slope[0] * S + slope[1] * C), fwd = Math.max(0, d.u); let along;
    if (d.back) { along = R.pedals(d, dt, { g: 0, b: g }, s, 0, s.top, false); const most = d.spec.back || REVERSE; d.thr = lerp(d.thr, b, ease(8, dt)); d.rev = clamp(-d.u / most, 0, 1); d.gr = 1; along = (d.spec.two ? 2.2 : 7) * b * (1 - clamp(-d.u / most, 0, 1) ** 2); along = -along + (d.u < 0 ? s.brake * g + (b < 0.05 ? 2.2 : 0) : 0); d.load = lerp(d.load, clamp(along / s.brake, -1, 1), ease(7, dt)); }
    else { along = R.pedals(d, dt, { g, b }, s, fwd, s.top, false); if (d.u < 0) along = g > 0.05 ? s.pull * g : 6; }
    if (hand) along -= Math.sign(d.u) * 6.5 * Math.min(1, Math.abs(d.u));

    // the wheel is heavier the faster it goes, and turns less; held right over, the car goes round as tightly as its tyres will hold
    const want = clamp((+inp.x || 0) + R.pullOf(d) * clamp(d.v / 20, 0, 1), -1, 1), aim = Math.sign(want) * Math.pow(Math.abs(want), 1.35), quick = clamp(d.v / 40, 0, 1); d.wheel = lerp(d.wheel, aim, ease(Math.abs(aim) < Math.abs(d.wheel) || aim * d.wheel < 0 ? 16 : lerp(12, 8, quick), dt));
    const grip = R.cornering(d, s, d.v) * (d.dusty ? 0.82 : 1);
    if (!d.air) {
      const lock = lerp(d.spec.lock, 0.13, Math.pow(clamp(d.v / 32, 0, 1), 0.7)), wk = d.u * Math.tan(-d.wheel * lock) / d.spec.base, most = grip * (hand ? 1.65 : 1.02) / Math.max(Math.abs(d.u), 4), turn = clamp(wk * (hand && d.v > 3 ? 1.5 : 1), -most, most);
      // with the tail out the front wheels pull it straight again, unless they are held into it
      d.w = lerp(d.w, turn + (hand ? 0 : clamp(d.slip * 1.5, -1.1, 1.1) * clamp(d.v / 8, 0, 1)), ease(hand ? 5.5 : lerp(11, 6.5, quick), dt));
    } else d.w *= Math.exp(-0.5 * dt);
    d.h = wrap(d.h + d.w * dt); C = Math.cos(d.h); S = Math.sin(d.h); d.u = d.vx * C + d.vy * S; d.s = -d.vx * S + d.vy * C;
    if (!d.air) {
      const still = Math.abs(d.u) < 0.35 && g < 0.03 && b < 0.03, was = d.u; d.u += (along + (still ? 0 : down * G * 0.8)) * dt; if (still) d.u = 0; else if (d.brk > 0.05 && !d.back && was > 0 && d.u < 0) d.u = 0; else if (g < 0.03 && b < 0.03 && Math.sign(was) !== Math.sign(d.u) && Math.abs(down) < 0.02) d.u = 0;
      // sideways the tyres hold as hard as they can and no harder: past that it slides
      const hold = grip * (hand ? 0.42 : Math.abs(d.slip) > 0.35 ? 0.80 : 1) + 0.5; const push = across * G * 0.8 * dt; d.s += Math.abs(d.s) < 0.05 && Math.abs(across) < 0.4 ? 0 : push; d.s -= clamp(d.s * 14 * dt, -hold * dt, hold * dt);
      if (Math.abs(d.slip) > 0.3) d.u -= Math.sign(d.u) * Math.abs(Math.sin(d.slip)) * 4.2 * dt; // going sideways scrubs speed off
    }
    d.vx = d.u * C - d.s * S; d.vy = d.u * S + d.s * C; d.v = hyp(d.vx, d.vy); d.slip = d.v > 1.5 ? Math.atan2(d.s, Math.max(2, Math.abs(d.u))) : d.slip * Math.exp(-6 * dt); d.lat = lerp(d.lat, clamp(-d.w * d.u, -grip, grip), ease(9, dt));
    const ox = d.x, oy = d.y; d.x += d.vx * dt; d.y += d.vy * dt; d.gone += d.v * dt;

    // ---------- up and down ----------
    // Each axle stands on what is under it (hf, hr: how high above the ground). Over the end of a ramp, or a hill that falls away faster than the car can, it
    // is in the air, going up as fast as it was, until the ground comes to meet it
    const f = d.spec.base / 2, FR = window.FBRoam, land = base(W, d.x, d.y), under = (a, h) => FR.floorAt(W, d.x + C * a, d.y + S * a, h + LOW), climb = W.slope ? (g2 => g2[0] * d.vx + g2[1] * d.vy)(W.slope(d.x, d.y)) : 0; d.hf ??= 0; d.hr ??= 0;
    if (!d.air) { const ff = under(f, d.hf), rr = under(-f, d.hr), up = d.v > 0.5 ? clamp((ff - d.hf) / dt, 0, 8) : 0; let fly = false;
      if ((d.hf - ff > 0.2 && d.u > 6.5) || (d.hr - rr > 0.2 && d.u < -5)) { fly = true; d.vz = climb + clamp(d.lift || 0, 0, 7); }
      else { d.lift = lerp(d.lift || 0, up, ease(30, dt)); d.hf = ff > d.hf ? ff : Math.max(ff, d.hf - 3.4 * dt); d.hr = rr > d.hr ? rr : Math.max(rr, d.hr - 3.4 * dt); d.vz = climb;
        if (d.v > 11 && W.height) { const T = 0.34, X = t => base(W, d.x + d.vx * t, d.y + d.vy * t), on = t => land + climb * t - 0.5 * AIR * t * t; if (X(T) < on(T) - 0.09 && X(T / 2) < on(T / 2) - 0.012) fly = true; } }
      d.z = land + (d.hf + d.hr) / 2; if (fly) { d.air = 1e-6; say('jump', { v: d.v }); } }
    if (d.air) { d.air += dt; d.vz -= AIR * dt; d.z += d.vz * dt; const up = Math.max(0, d.z - land), ff = under(f, up), rr = under(-f, up), floor = land + Math.max(ff, rr); d.hf = d.hr = up;
      if (d.z <= floor) { if (d.air < 0.12) { d.z = floor; d.vz = Math.max(d.vz, climb - 0.5); } else { const hard = Math.max(0, climb - d.vz); say('land', { hard, secs: d.air }); d.hf = ff; d.hr = rr; d.z = land + (ff + rr) / 2; d.vz = climb; d.lift = 0; d.air = 0; if (hard > 9) hurtBy(d, 'front', hard - 4, [d.spec.L / 2 - 0.3, 0]); } } }
    { const q = d.spec.W / 2, at = (a, c) => base(W, d.x + C * a - S * c, d.y + S * a + C * c), up = d.air ? clamp(Math.atan2(d.vz, Math.max(6, d.v)) * 0.7, -0.3, 0.3) : Math.atan2(at(f, 0) + d.hf - at(-f, 0) - d.hr, 2 * f), over = d.air ? d.roll * (1 - 0.6 * dt) : Math.atan2(at(0, q) - at(0, -q), 2 * q); d.pitch = lerp(d.pitch, up, ease(d.air ? 2.4 : 15, dt)); d.roll = lerp(d.roll, over, ease(d.air ? 2 : 13, dt)); }

    // ---------- what it meets ----------
    meet(d, dt, say, ox, oy);
    if (W.near && W.reach) { const q = W.near(d.x, d.y), lim = W.reach - 3; d.out = q.d; d.near = q; const e = W.bound ? W.bound(d.x, d.y) : null; if (e) { /* the end of the city: it is brought to a stop there, and can always be backed or turned away from it */ const bx = (e.x - d.x) / e.d, by = (e.y - d.y) / e.d, o = -(d.vx * bx + d.vy * by); if (o > 0) { const k = clamp(e.d / 3, 0.15, 1); d.vx += bx * o * k; d.vy += by * o * k; } if (e.d > 3) { d.x += bx * (e.d - 3); d.y += by * (e.d - 3); } if (!(d.told > d.clock)) { d.told = d.clock + 6; say('edge'); } } if (!W.bound && q.d > lim) { const bx = (q.x - d.x) / q.d, by = (q.y - d.y) / q.d; d.x += bx * (q.d - lim); d.y += by * (q.d - lim); const o = -(d.vx * bx + d.vy * by); if (o > 0) { d.vx += bx * o * 1.1; d.vy += by * o * 1.1; if (o > 1 && !(d.told > d.clock)) { d.told = d.clock + 4; say('edge'); } } } }
    // wedged: on the gas and getting nowhere. After a couple of seconds it is put back where it last had room
    d.stuck = (g > 0.4 || b > 0.4 && d.back) && d.v < 0.6 && !d.air ? d.stuck + dt : 0; if (d.stuck > 2.2) { const again = d.clock - (d.freed ?? -99) < 9, clear = again && clearing(d); d.freed = d.clock; [d.x, d.y, d.h] = clear || d.safe; d.vx = d.vy = d.w = 0; d.stuck = 0; d.hf = d.hr = 0; d.air = 0; d.z = base(W, d.x, d.y); say('freed'); }
    if (d.v > 3 && !d.touching && d.clock - (d.kept || 0) > 0.5) { d.kept = d.clock; if (!closeTo(W, d.x, d.y, d.car.box)) d.safe = [d.x, d.y, d.h]; }
  }
  // the nearest stretch of street with nothing standing in it, facing the way the car was
  function clearing(d) { const W = d.world; if (!W.near) return null; const q = W.near(d.x, d.y), way = Math.cos(d.h) * q.tx + Math.sin(d.h) * q.ty < 0 ? -1 : 1; for (let far = 0; far <= 40; far += 4) for (const s of far ? [1, -1] : [1]) for (const off of [-3.2 * way, 0, 3.2 * way, 5 * way, -5 * way]) { const m = W.near(q.x + q.tx * s * far, q.y + q.ty * s * far), x = m.x - m.ty * off, y = m.y + m.tx * off; if (lane(d, x, y, m.tx * way, m.ty * way, 12) >= 12) return [x, y, Math.atan2(m.ty * way, m.tx * way)]; } return null; }
  // how far a car could go from here in this direction before it met something, up to `most`
  function lane(d, x, y, tx, ty, most) { for (let u = -2.6; u <= most; u += 0.9) for (const v of [-0.9, 0, 0.9]) if (blocked(d.world, x + tx * u - ty * v, y + ty * u + tx * v, d.car.box, 0.46)) return u; return most; }
  const closeTo = (W, x, y, but) => { for (let k = 0; k < 8; k++) if (blocked(W, x + Math.cos(k * Math.PI / 4) * 2.7, y + Math.sin(k * Math.PI / 4) * 2.7, but)) return true; return false; };
  // `dv`: how much speed a knock took up. It is counted against the side it was on, as in a race
  function hurtBy(d, part, dv, at) { const by = window.FBRace.knock(d, part, dv); return { part, dv, at, by }; }

  // The body is a box on the plan. Everything that stands in it is found, the car is pushed clear, and its speed at that corner is turned back: hit off
  // centre it spins, along a wall it slides, and another car is sent off with a share of the blow
  function meet(d, dt, say) {
    const W = d.world, K = d.spec, f = K.L / 2, q = K.W / 2, found = []; let C = Math.cos(d.h), S = Math.sin(d.h); const pts = [[f, q * 0.86], [f, 0], [f, -q * 0.86], [f * 0.5, q], [f * 0.5, -q], [0, q], [0, -q], [-f * 0.5, q], [-f * 0.5, -q], [-f, q * 0.88], [-f, 0], [-f, -q * 0.88]], at = (a, b) => [d.x + C * a - S * b, d.y + S * a + C * b];
    const hit = (nx, ny, depth, px, py, kind, box) => { if (depth > 0) found.push({ nx, ny, depth: Math.min(depth, 0.8), px, py, kind, box }); };
    const hf = d.hf || 0, hr = d.hr || 0, up = Math.min(hf, hr); const boxes = [...W.about('boxes', d.x, d.y, 1)].filter(b => b.h >= up + LOW), posts = W.about('posts', d.x, d.y, 1), walls = W.about('walls', d.x, d.y, 1); if (W.traffic) for (const [x, y, a, l, w, h] of W.traffic({ me: { s: d.along ?? 0, x: d.x, y: d.y }, clock: d.clock * 1000, ...(d.run ? { me: d.run.me, clock: d.run.clock } : {}) })) boxes.push({ x, y, c: Math.cos(a), s: Math.sin(a), l: l / 2, w: w / 2, h, kind: 'cable car', heavy: true });
    for (const [a, b] of pts) { const [px, py] = at(a, b), up = a > 0.1 ? hf : a < -0.1 ? hr : (hf + hr) / 2;
      for (const w of walls) { const dx = px - w.x, dy = py - w.y, t = dx * w.tx + dy * w.ty, n = dx * w.nx + dy * w.ny; if (t > -0.1 && t < w.L + 0.1 && n < 0 && n > -1.8) hit(w.nx, w.ny, -n, px, py, 'wall'); }
      for (const o of boxes) { const dx = px - o.x, dy = py - o.y, u = dx * o.c + dy * o.s, v = -dx * o.s + dy * o.c, pu = o.l - Math.abs(u), pv = o.w - Math.abs(v); if (pu <= 0 || pv <= 0 || topOf(o, px, py) < up + LOW) continue; if (pu < pv) hit(Math.sign(u) * o.c, Math.sign(u) * o.s, pu, px, py, o.kind, o); else hit(-Math.sign(v) * o.s, Math.sign(v) * o.c, pv, px, py, o.kind, o); }
      if (W.field && W.field.high(px, py) > Math.max(W.field.top(px, py), up) + LOW) { let nx = 0, ny = 0; for (let k = 0; k < 8; k++) { const c = Math.cos(k * Math.PI / 4), s = Math.sin(k * Math.PI / 4); if (W.field.high(px + c * 0.5, py + s * 0.5) > W.field.top(px + c * 0.5, py + s * 0.5) + LOW) { nx -= c; ny -= s; } } const L = hyp(nx, ny); if (L < 0.3) { nx = d.x - px; ny = d.y - py; } const M = hyp(nx, ny) || 1; hit(nx / M, ny / M, 0.12, px, py, 'stone'); } }
    // the corners of things, in the car's own box
    const inside = (x, y, kind, box) => { const dx = x - d.x, dy = y - d.y, a = dx * C + dy * S, b = -dx * S + dy * C, pa = f - Math.abs(a), pb = q - Math.abs(b); if (pa <= 0 || pb <= 0) return; if (pa < pb) hit(-Math.sign(a) * C, -Math.sign(a) * S, pa, x, y, kind, box); else hit(Math.sign(b) * S, -Math.sign(b) * C, pb, x, y, kind, box); };
    for (const o of boxes) for (const [u, v] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) { const x = o.x + u * o.l * o.c - v * o.w * o.s, y = o.y + u * o.l * o.s + v * o.w * o.c; const front = (x - d.x) * C + (y - d.y) * S > 0; if (!(o.slope && u < 0) && o.h > (front ? hf : hr) + LOW) inside(x, y, o.kind, o); }
    for (const w of walls) inside(w.x, w.y, 'wall');
    for (const p of posts) { if (p.soft || p.kind === 'person') continue; const dx = p.x - d.x, dy = p.y - d.y, a = dx * C + dy * S, b = -dx * S + dy * C, ca = clamp(a, -f, f), cb = clamp(b, -q, q), ea = ca - a, eb = cb - b, far = hyp(ea, eb); if (far >= p.r) continue; const [px, py] = at(ca, cb); if (far > 1e-3) hit((ea * C - eb * S) / far, (ea * S + eb * C) / far, p.r - far, px, py, p.kind, p); else inside(p.x, p.y, p.kind, p); }
    // rails stand on their feet across the way, with nothing under them: found a step at a time along each
    for (const e of W.about('edges', d.x, d.y, 1)) { if (e.sort !== 'rail' || e.z < up + LOW && e.z + e.dz * e.L < up + LOW) continue; const n = Math.ceil(e.L / 0.6); for (let i = 0; i <= n; i++) { const t = e.L * i / n; if (e.z + e.dz * t > up + LOW) inside(e.x + e.tx * t, e.y + e.ty * t, e.name || 'rail', e); } }
    // what is light goes flying, and the car hardly notices
    for (let i = found.length; i--;) { const e = found[i], keep = LIGHT[e.kind]; if (!keep || !e.box) continue; if (!e.box.up && d.v > 2.2) { W.lift(e.box, e.box.r ? 'posts' : e.box.sort ? 'edges' : 'boxes'); d.vx *= keep; d.vy *= keep; const dv = d.v * (1 - keep); say('knocked', { what: e.kind, x: e.box.x, y: e.box.y, ...(e.box.sort ? { along: [e.box.tx, e.box.ty, e.box.L] } : {}), vx: d.vx, vy: d.vy, ...hurtBy(d, 'front', dv, [f, 0]) }); } if (e.box.up) found.splice(i, 1); }
    d.touching = found.length > 0; if (!found.length) return;
    found.sort((a, b) => b.depth - a.depth); const I = (K.L * K.L + K.W * K.W) / 11, done = [];
    for (const e of found.slice(0, 5)) { if (done.some(o => o.nx * e.nx + o.ny * e.ny > 0.9 && o.depth >= e.depth && hyp(o.px - e.px, o.py - e.py) < 0.4)) continue; const same = done.reduce((m, o) => Math.max(m, o.nx * e.nx + o.ny * e.ny > 0.7 ? o.depth : 0), 0), out = Math.max(0, e.depth - same); d.x += e.nx * out; d.y += e.ny * out; done.push(e);
      const going = e.box && e.box.vx !== undefined, rx = e.px - d.x, ry = e.py - d.y, vx = d.vx - d.w * ry - (going ? e.box.vx : 0), vy = d.vy + d.w * rx - (going ? e.box.vy : 0), /* the traffic is on the move itself */ into = -(vx * e.nx + vy * e.ny); if (into <= 0) continue;
      const other = e.box && e.box.kind === 'car' ? d.fleet.cars.find(c => c.box === e.box) : null, rn = rx * e.ny - ry * e.nx, mine = K.mass || 1, give = other ? 0.95 * mine / (other.mass || 1) : 0, j = (1 + 0.16) * into / (1 + rn * rn / I + give), tx = -e.ny, ty = e.nx, vt = vx * tx + vy * ty, jt = clamp(-vt * 0.7, -0.30 * j, 0.30 * j), rt = rx * ty - ry * tx;
      d.vx += e.nx * j + tx * jt; d.vy += e.ny * j + ty * jt; d.w = clamp(d.w + (rn * j + rt * jt) / I, -3.4, 3.4);
      if (other) { const ax = e.px - other.x, ay = e.py - other.y; const g = 0.9 * mine / (other.mass || 1); d.fleet.shove(other, -e.nx * j * g, -e.ny * j * g, -(ax * e.ny - ay * e.nx) * j * g / I); other.hit = (other.hit || 0) + into; }
      const a = rx * C + ry * S, b = -rx * S + ry * C, part = Math.abs(e.nx * C + e.ny * S) > 0.7 ? (a > 0 ? 'front' : 'rear') : b > 0 ? 'left' : 'right', dv = j;
      if (dv > 1.4) say(other ? 'car' : e.kind === 'wall' || e.kind === 'stone' ? 'wall' : 'thing', { what: e.kind, other, ...hurtBy(d, part, dv, [clamp(a, -f, f), clamp(b, -q, q)]) }); if (K.two && dv > K.spill) say('spill', { dv }); else if (Math.abs(vt) > 3 && !(d.rub > d.clock)) { d.rub = d.clock + 0.12; say('scrape', { dv: Math.abs(vt) * 0.2, part, at: [clamp(a, -f, f), clamp(b, -q, q)] }); } }
    C = Math.cos(d.h); S = Math.sin(d.h); d.u = d.vx * C + d.vy * S; d.s = -d.vx * S + d.vy * C; d.v = hyp(d.vx, d.vy);
  }

  // A driver that drives by itself, along the streets at about `v` metres a second, round what stands in the road: whoever is raced or chased in a
  // mission (missions.js), and the tests and the pictures. It tries a few lines up the street, each from where it is now and across to the line, and takes
  // the one with the most room
  function auto(d, v = 14, way = 1) { const W = d.world, q = W.near(d.x, d.y), keep = W.flow ? -W.flow.LANE : -3.2, bot = d.bot ||= { off: keep, at: -9 }; if (d.clock - bot.at > 0.2) { bot.at = d.clock; const now = q.off * way, over = 7 + d.v * 0.75, far = 24 + d.v * 1.3; let best = -1; for (const off of [bot.off, keep, -3.2, 0, 3.2, -5.6, 5.6]) { let room = 0; for (let u = 3; u < far; u += 3) { const m = W.near(q.x + q.tx * way * u, q.y + q.ty * way * u), k = clamp(u / over, 0, 1), o = lerp(now, off, k * k * (3 - 2 * k)), x = m.x - m.ty * way * o, y = m.y + m.tx * way * o; if (lane(d, x, y, m.tx * way, m.ty * way, 1.2) < 1.2) break; room = u; } const worth = room - (off === bot.off ? 0 : 5) - Math.abs(off - keep) * 0.3; if (worth > best) { best = worth; bot.want = off; bot.room = room; } } bot.off = bot.want ?? bot.off; }
    const look = 6 + d.v * 0.62, m = W.near(q.x + q.tx * way * look, q.y + q.ty * way * look), h = Math.atan2(m.y + m.tx * way * bot.off - d.y, m.x - m.ty * way * bot.off - d.x), e0 = wrap(h - d.h), e = Math.abs(e0) > 1.6 ? (bot.side ||= Math.sign(e0) || 1) * Math.abs(e0) : (bot.side = 0, e0), /* turning round, it keeps to the side it began on */ go = Math.min(v, 4 + Math.sqrt(Math.max(0, (bot.room || 0) - 5) * 14), Math.abs(e) > 0.5 ? 7 : 99); if (d.stuck > 0.7 || bot.back > d.clock) { if (!(bot.back > d.clock)) bot.back = d.clock + 1.3; return { x: clamp(e * 2, -1, 1), b: 1, g: 0 }; } return { x: clamp(-e * 2.6, -1, 1), g: d.v < go ? clamp((go - d.v) * 0.4, 0.15, 1) : 0, b: d.v > go + 2 ? 0.6 : 0 }; }

  window.FBDrive = { KINDS, fleet, start, leave, step, doorway, stepOut, blocked, called, auto, lane, clearing, heightAt, REVERSE };
})();
