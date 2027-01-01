/* City Circuit: pick-up soccer (docs/race.md, "Hopping off").
 *
 * Three against three in a cage, first to three goals. The player keeps the skater the whole match; two locals play with them and three
 * against. Everyone can score, and the last one back on each side minds the goal. The ball comes back off the boards, so it is never out.
 *
 * This half is the rules, with no browser in them, so the tests play whole matches: newMatch, step. The pitch is laid along u (the way the
 * player's side attacks is +u) and v, in metres from its middle. FBPitch (pitch.js) is the picture.
 *
 *   FBSoccer.newMatch(seed, { to, secs, level }) → m        FBSoccer.step(m, dt, { x, y, shoot, pass, extra })     x along +u, y along +v, from -1 to 1
 *   extra: held, a sprint, for as long as there is wind for it; pressed with the ball and a man on you, a turn past him. Shoot held as a pass
 *   comes: struck first time. level: 0 to 4, how good the other side is; it goes up with every match won in a row.
 *   What happened is left in m.events for the game to show and sound: kick, pass, wall, post, save, tackle, skill, volley, goal, whistle, over.
 */
(function () {
  'use strict';
  const HL = 12, HW = 7, GOAL = 1.5, HIGH = 1.75;              // half the pitch each way, half the goal's width, and how high it is
  const ME = 5.7, WITH = 0.88, THEM = 4.6, G = 9.8;           // how fast the player runs, what the ball costs, how fast the locals run
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), lerp = (a, b, t) => a + (b - a) * t, hyp = Math.hypot;
  const rng = seed => { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
  const SPOTS = [[-1.6, 0], [-4.5, 4], [-10.2, 0]];            // where a side lines up: the one who takes it, one wide, and one in goal

  /* A shot on its way: whoever is in that goal goes for it, a moment before it reaches them. How far to the side it will pass and how high is
   * kept on them (look, lt: how long ago; dive, high) for the picture (FBPitch.dive). It is only how they look: what they are doing by the rules
   * (act) is untouched, nothing here decides whether it is saved, and no luck is spent on it. */
  const long = high => 0.93 + 0.22 * (clamp(clamp(high, 0.12, 1.9) - 0.55, 0.38, 1.25) - 0.38) / 0.87; // how long going for one takes: longer from higher (as FBPitch.long)
  function going(m) {
    const b = m.ball; if (!b.shot || b.by < 0 || m.owner >= 0) return; const by = m.men[b.by], k = m.men.find(q => q.team !== by.team && q.role === 2); if (!k || k.look || k.act !== 'run' || k.stun > 0) return;
    const s = side(by), gap = (k.u - b.u) * s, sp = b.du * s; if (!(sp > 6) || !(gap > 0)) return; const t = gap / sp; if (t > 0.4) return;
    const v = b.v + b.dv * t, z = Math.max(0.11, b.z + b.dz * t - 0.5 * G * t * t); if (Math.abs(v) > GOAL + 0.9) return; k.look = 'dive'; k.lt = 0; k.dive = clamp(v - k.v, -2.2, 2.2); k.diveTo = v; k.high = clamp(z, 0.11, 1.9);
  }
  function newMatch(seed = 1, o = {}) {
    const m = { rand: rng(seed), to: o.to || 3, secs: o.secs || 150, clock: 0, score: [0, 0], phase: 'kickoff', wait: 1.6, kick: 0, over: false, won: false, golden: false, events: [], level: clamp(o.level || 0, 0, 4), wind: 1, stats: { shots: [0, 0], saves: [0, 0], won: [0, 0] }, auto: Boolean(o.auto), owner: -1, last: -1,
      ball: { u: 0, v: 0, z: 0.11, du: 0, dv: 0, dz: 0, cool: 0, shot: false, by: -1, tried: new Set() },
      men: Array.from({ length: 6 }, (_, i) => ({ i, team: i < 3 ? 0 : 1, role: i % 3, me: i === 0, u: 0, v: 0, du: 0, dv: 0, h: i < 3 ? 0 : Math.PI, act: 'run', t: 0, cool: 0, stun: 0, think: 0.4, hold: 0, called: false })) };
    line(m); return m;
  }
  const side = p => (p.team ? -1 : 1), tally = (m, what, team) => { m.stats[what][team]++; };
  function line(m) { // everyone back to their own half; whoever is owed the ball stands on it
    for (const p of m.men) { const s = side(p), [u, v] = SPOTS[p.role]; p.u = u * s * (p.role === 0 && p.team !== m.kick ? 2.6 : p.role === 0 ? 0.35 : 1); p.v = v * s; p.du = p.dv = 0; p.h = p.team ? Math.PI : 0; p.act = 'run'; p.t = 0; p.cool = 0; p.stun = 0; p.hold = 0; p.called = false; p.think = 0.5; p.look = null; }
    Object.assign(m.ball, { u: 0, v: 0, z: 0.11, du: 0, dv: 0, dz: 0, cool: 0, shot: false, by: -1 }); m.ball.tried.clear(); m.owner = m.men.find(p => p.team === m.kick && p.role === 0).i; m.phase = 'kickoff'; m.wait = 1.3;
  }
  const say = (m, kind, o) => m.events.push({ kind, ...(o || {}) });
  const foes = (m, p) => m.men.filter(q => q.team !== p.team), mates = (m, p) => m.men.filter(q => q.team === p.team && q !== p);
  const near = (list, u, v) => list.reduce((b, q) => { const d = hyp(q.u - u, q.v - v); return d < b.d ? { q, d } : b; }, { q: null, d: Infinity });
  // how much room there is along a line: how close the nearest of `list` comes to it
  const lane = (list, u0, v0, u1, v1) => { const L = hyp(u1 - u0, v1 - v0) || 1, du = (u1 - u0) / L, dv = (v1 - v0) / L; let room = 9; for (const q of list) { const t = (q.u - u0) * du + (q.v - v0) * dv; if (t < 0.3 || t > L + 0.3) continue; room = Math.min(room, Math.abs((q.u - u0) * -dv + (q.v - v0) * du)); } return room; };

  function strike(m, p, tu, tv, speed, tz, kind) { // the ball leaves for a point on the pitch, to arrive there tz high
    const b = m.ball, L = hyp(tu - b.u, tv - b.v) || 1e-3, t = L / speed; b.du = (tu - b.u) / L * speed; b.dv = (tv - b.v) / L * speed; b.dz = tz > 0.15 ? (tz - b.z + 0.5 * G * t * t) / t : 0; b.cool = 0.22; b.by = p.i; b.shot = kind === 'shot'; b.to = -1; b.tried.clear(); if (b.shot) tally(m, 'shots', p.team); m.owner = -1; m.last = p.team; p.cool = 0.35; p.act = 'kick'; p.t = 0.09; p.h = Math.atan2(b.dv, b.du); say(m, kind === 'shot' ? 'kick' : 'pass', { by: p.i, speed });
  }
  function shoot(m, p, power, aim = null) {
    const s = side(p), d = hyp(s * HL - p.u, p.v), sure = p.me && m.first ? 0.7 : 1, back = m.men.find(q => q.team !== p.team && q.role === 2), corner = aim != null && Math.abs(aim) > 0.25 ? Math.sign(aim) : (back.v > 0 ? -1 : 1), speed = lerp(10.5, 18.5, power), wild = (0.10 + d * 0.035 + (speed - 10) * 0.035) * (p.me ? 1.15 : 1.25) * sure;
    const tv = corner * GOAL * 0.74 + (m.rand() + m.rand() - 1) * wild * 1.5, tz = clamp(0.15 + power * 1.05 + (m.rand() - 0.5) * wild * 1.3, 0, 2.6); strike(m, p, s * (HL + 0.2), tv, speed, tz, 'shot');
  }
  function pass(m, p, q) { const d = hyp(q.u - p.u, q.v - p.v), speed = clamp(6.4 + d * 0.75, 7, 13), t = d / speed; strike(m, p, clamp(q.u + q.du * t * 0.9, -HL + 0.6, HL - 0.6), clamp(q.v + q.dv * t * 0.9, -HW + 0.5, HW - 0.5), speed, d > 9 ? 0.5 : 0, 'pass'); m.ball.to = q.i; }
  // which of the player's side a pass would go to: the one the stick points at, near and free (the picture puts a ring under them)
  function mateFor(m, p, inp) { const L = hyp(inp.x || 0, inp.y || 0), du = L > 0.2 ? inp.x / L : Math.cos(p.h), dv = L > 0.2 ? inp.y / L : Math.sin(p.h); return mates(m, p).map(o => { const d = hyp(o.u - p.u, o.v - p.v) || 1; return [((o.u - p.u) * du + (o.v - p.v) * dv) / d - d * 0.025 + Math.min(1.5, near(foes(m, p), o.u, o.v).d) * 0.12, o]; }).sort((x, y) => y[0] - x[0])[0][1]; }
  const goal = (m, team) => { m.score[team]++; m.kick = 1 - team; m.phase = 'goal'; m.wait = 2.6; say(m, 'goal', { team, by: m.ball.by, score: [...m.score] }); for (const p of m.men) { p.act = p.team === team ? 'cheer' : 'run'; p.t = 0; } };

  // ---------- how the locals play ----------
  function mind(m, p, dt) { // → { u, v: where to run, k: how hard }
    const b = m.ball, s = side(p), own = m.owner >= 0 ? m.men[m.owner] : null, F = foes(m, p); p.think -= dt;
    if (own === p) {
      const gu = s * HL, d = hyp(gu - p.u, p.v), press = near(F, p.u, p.v).d;
      if (p.think <= 0 || p.called) { p.think = 0.24 + m.rand() * 0.24; const M = mates(m, p).map(q => ({ q, room: Math.min(near(F, q.u, q.v).d, lane(F, p.u, p.v, q.u, q.v) * 1.6), on: (q.u - p.u) * s })), clear = lane(F.filter(q => q.role !== 2), p.u, p.v, gu, 0);
        const called = p.called ? M.find(e => e.q.me) : null; p.called = false; if (called && called.room > 0.5) { pass(m, p, called.q); return { u: p.u, v: p.v, k: 0 }; }
        if (d < 10 && clear > 0.7 && m.rand() < (d < 5.5 ? 0.85 : d < 8 ? 0.42 : 0.14)) { shoot(m, p, clamp(0.25 + m.rand() * 0.6, 0, 1)); return { u: p.u, v: p.v, k: 0 }; }
        const best = M.sort((x, y) => (y.room + y.on * 0.25) - (x.room + x.on * 0.25))[0]; if (best && best.room > 1.3 && (press < 1.5 ? m.rand() < 0.6 : p.role === 2 ? m.rand() < 0.5 : m.rand() < 0.10)) { pass(m, p, best.q); return { u: p.u, v: p.v, k: 0 }; } }
      // on towards goal, bending round whoever is in the way
      let du = gu - p.u, dv = -p.v * 0.7; const L = hyp(du, dv) || 1; du /= L; dv /= L; for (const q of F) { const a = q.u - p.u, c = q.v - p.v, e = hyp(a, c); if (e < 2.8 && a * du + c * dv > -0.3) { const w = (2.8 - e) / 2.8, turn = a * -dv + c * du > 0 ? -1 : 1; du += -dv * turn * w * 1.5; dv += du * turn * w * 1.5; } } return { u: p.u + du * 3, v: clamp(p.v + dv * 3, -HW + 0.7, HW - 0.7), k: 0.92 };
    }
    if (p.role === 2 && !(m.owner < 0 && near(m.men, b.u, b.v).q === p && hyp(b.u - p.u, b.v - p.v) < 3)) { // minding the goal: on the line from the ball to it, a step out
      const gu = -s * HL, L = hyp(b.u - gu, b.v) || 1, out = clamp(L * 0.16, 0.7, 1.9); if (own && own.team === p.team) return { u: clamp(b.u - s * 7, -HL + 1.5, HL - 1.5), v: b.v * 0.3, k: 0.6 }; return { u: gu + (b.u - gu) / L * out, v: clamp(b.v / L * out + (b.shot ? b.dv * 0.10 : 0), -GOAL - 0.2, GOAL + 0.2), k: b.shot ? 1.0 : 0.8, set: L < 11 }; }
    if (own && own.team === p.team) { // their side has it: get where it can be passed to
      const wide = p.v >= own.v ? 1 : -1, ahead = p.role === 1 || own.role === 1; return { u: clamp(own.u + s * (ahead ? 4.2 : -2.5), -HL + 1.4, HL - 2), v: clamp(own.v + wide * 4.6, -HW + 1.1, HW - 1.1), k: 0.85 }; }
    // the other side has it, or nobody: the nearest goes to the ball, the other picks somebody up
    const team = m.men.filter(q => q.team === p.team && q.role !== 2), first = near(team.filter(q => !q.me || m.auto), b.u + b.du * 0.3, b.v + b.dv * 0.3).q === p; if (first || m.owner < 0 && hyp(b.u - p.u, b.v - p.v) < 4) return { u: b.u + b.du * 0.35 - (own ? s * 0.25 : 0), v: b.v + b.dv * 0.35, k: 1 };
    const loose = F.filter(q => q !== own && q.role !== 2).sort((x, y) => hyp(x.u - p.u, x.v - p.v) - hyp(y.u - p.u, y.v - p.v))[0] || F[0]; return { u: loose.u - s * 1.3, v: loose.v * 0.85, k: 0.8 };
  }
  // a player who plays by themself, for the tests and the films: the same mind as a local, on faster legs
  function step(m, dt, inp = {}) {
    if (m.over) return; const b = m.ball; for (const p of m.men) { p.t += dt; p.cool = Math.max(0, p.cool - dt); p.stun = Math.max(0, p.stun - dt); if ((p.act === 'kick' && p.t > 0.42) || (p.act === 'slide' && p.t > 0.62) || (p.act === 'down' && p.t > 0.9)) { p.act = 'run'; p.t = 0; } if (p.look) { p.lt += dt; if (p.lt > long(p.high)) p.look = null; } }
    going(m);
    if (m.phase === 'kickoff') { m.wait -= dt; if (m.wait <= 0) { m.phase = 'play'; say(m, 'whistle'); } }
    else if (m.phase === 'goal') { m.wait -= dt; if (m.wait <= 0) { if (m.score[0] >= m.to || m.score[1] >= m.to || m.golden) return finish(m); line(m); return; } }
    else { m.clock += dt; if (m.clock >= m.secs && !m.golden) { if (m.score[0] !== m.score[1]) return finish(m); m.golden = true; say(m, 'golden'); } }
    if (!(m.men[0].fast)) m.wind = Math.min(1, m.wind + dt * 0.10);
    const live = m.phase === 'play', keen = clamp(m.score[0] - m.score[1], -1, 2); // the side that is behind tries harder, and the side ahead eases off
    for (const p of m.men) {
      let wu = 0, wv = 0, top = p.me ? ME : THEM + (p.team ? keen * 0.25 + m.level * 0.13 : 0); const has = m.owner === p.i; if (p.me && m.auto) top = THEM;
      if (m.phase === 'kickoff') { wu = wv = 0; }
      else if (p.me && !m.auto) { const L = hyp(inp.x || 0, inp.y || 0), k = Math.min(1, L); if (L > 0.05) { wu = inp.x / L * k; wv = inp.y / L * k; }
        if (live) { const S = Boolean(inp.shoot), Q = Boolean(inp.pass), E = Boolean(inp.extra), onMe = has ? near(foes(m, p), p.u, p.v) : null, coming = m.owner < 0 && b.to === 0 && b.by > 0 && b.by < 3 && !b.shot;
          if (E && !p.wasE && has && onMe.d < 2.3 && m.wind > 0.4 && !p.skill) { // a turn, away from the man, and he is left looking at where the ball was; done again too soon, or by a good one, it is read
            const q = onMe.q, a = q.u - p.u, c = q.v - p.v, turn = L > 0.2 ? Math.sign(a * wv - c * wu) || 1 : (m.rand() < 0.5 ? -1 : 1), go = Math.atan2(c, a) + turn * 1.15; const read = m.rand() < 0.16 + m.level * 0.07 + (m.clock - (p.turned ?? -99) < 7 ? 0.34 : 0); p.turned = m.clock; m.wind -= 0.4; if (read) { m.owner = q.i; m.last = 1; p.cool = 0.9; p.stun = 0.45; q.cool = 0; q.think = 0.3; tally(m, 'won', 1); say(m, 'tackle', { by: q.i, on: 0, read: true }); } else { p.skill = 0.46; p.way = turn; p.go = L > 0.2 && Math.abs(Math.atan2(Math.sin(Math.atan2(wv, wu) - Math.atan2(c, a)), Math.cos(Math.atan2(wv, wu) - Math.atan2(c, a)))) > 0.6 ? Math.atan2(wv, wu) : go; q.stun = 0.5; q.cool = 0.7; say(m, 'skill', { by: 0, on: q.i }); } }
          if (E && L > 0.3 && m.wind > 0 && !p.skill) { top *= has ? 1.12 : 1.25; m.wind = Math.max(0, m.wind - dt * 0.36); p.fast = true; } else p.fast = false; p.wasE = E;
          if (has) { if (S) p.hold = Math.min(0.75, p.hold + dt); else if (p.wasS && p.hold > 0) { const f = (wu * 1 + 0) > -0.35 || L < 0.1; if (f) shoot(m, p, clamp(p.hold / 0.7, 0.08, 1), L > 0.2 ? wv / Math.max(0.35, Math.abs(wu) + Math.abs(wv)) : null); else strike(m, p, p.u + wu * 9, p.v + wv * 9, 11, 0.3, 'pass'); p.hold = 0; }
            if (Q && !p.wasQ && m.owner === p.i) pass(m, p, mateFor(m, p, inp)); }
          else { p.hold = 0; const own = m.owner >= 0 ? m.men[m.owner] : null; if (Q && !p.wasQ && own && own.team === 0) { own.called = true; say(m, 'call'); }
            if (S && !p.wasS && p.cool <= 0 && !coming && p.act !== 'slide' && !(own && own.team === 0)) { const a = hyp(b.u - p.u, b.v - p.v) < 3.2 ? Math.atan2(b.v - p.v, b.u - p.u) : L > 0.2 ? Math.atan2(wv, wu) : p.h; p.act = 'slide'; p.t = 0; p.cool = 1.0; p.du = Math.cos(a) * 7.6; p.dv = Math.sin(a) * 7.6; p.h = a; p.won = false; say(m, 'slide', { by: 0 }); } }
          p.wasS = S; p.wasQ = Q; p.aimV = L > 0.2 ? wv : 0; } }
      else if (live && !p.stun) { const w = mind(m, p, dt), du = w.u - p.u, dv = w.v - p.v, L = hyp(du, dv); p.set = Boolean(w.set) && L < 0.8; if (L > 0.12) { const k = Math.min(1, L / 0.9) * w.k; wu = du / L * k; wv = dv / L * k; } }
      if (p.act === 'cheer' && m.phase === 'goal' && m.men[b.by] && m.men[b.by].team === p.team && b.by !== p.i) { const q = m.men[b.by], L = hyp(q.u - p.u, q.v - p.v); if (L > 1.4) { wu = (q.u - p.u) / L * 0.7; wv = (q.v - p.v) / L * 0.7; } }
      if (p.skill > 0) { p.skill = Math.max(0, p.skill - dt); p.spin = (1 - p.skill / 0.46) * 2 * Math.PI * p.way; p.du = Math.cos(p.go) * 6.2; p.dv = Math.sin(p.go) * 6.2; if (!p.skill) { p.spin = 0; p.h = p.go; } }
      else if (p.act === 'slide' || p.act === 'down') { const f = Math.max(0, 1 - dt * 3.4); p.du *= f; p.dv *= f; }
      else { if (has) top *= WITH * (p.hold > 0 ? 0.8 : 1); if (p.stun) top *= 0.25; const pull = Math.min(1, dt * (has ? 7.5 : 8.5)); p.du += (wu * top - p.du) * pull; p.dv += (wv * top - p.dv) * pull; const sp = hyp(p.du, p.dv), face = sp > 0.6 ? Math.atan2(p.dv, p.du) : live && !has ? Math.atan2(b.v - p.v, b.u - p.u) : p.h; let d = face - p.h; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; if (p.act !== 'kick') p.h += d * Math.min(1, dt * 11); p.turn = clamp(d * sp * 0.4, -1, 1); }
      p.u = clamp(p.u + p.du * dt, -HL + 0.35, HL - 0.35); p.v = clamp(p.v + p.dv * dt, -HW + 0.35, HW - 0.35);
    }
    // nobody stands inside anybody else
    for (let i = 0; i < 6; i++) for (let j = i + 1; j < 6; j++) { const p = m.men[i], q = m.men[j], du = q.u - p.u, dv = q.v - p.v, d = hyp(du, dv) || 1e-3; if (d < 0.62) { const k = (0.62 - d) / 2 / d; p.u -= du * k; p.v -= dv * k; q.u += du * k; q.v += dv * k; } }
    // taking it off somebody
    if (live && m.owner >= 0) { const own = m.men[m.owner]; for (const p of m.men) { if (own.skill > 0 || p.team === own.team || p.cool > 0 && p.act !== 'slide' || p.stun) continue; const d = hyp(p.u - own.u - Math.cos(own.h) * 0.3, p.v - own.v - Math.sin(own.h) * 0.3);
        if (p.act === 'slide') { if (d < 1.25 && !p.won) { p.won = true; if (m.rand() < 0.85) { m.owner = p.i; m.last = p.team; own.act = 'down'; own.t = 0; own.stun = 0.9; own.cool = 1.2; p.act = 'run'; p.t = 0; p.du *= 0.4; p.dv *= 0.4; tally(m, 'won', p.team); say(m, 'tackle', { by: p.i, on: own.i }); break; } } }
        else if (d < 0.95 && !p.me) { p.cool = own.me ? 1.15 : 0.95; if (m.rand() < (own.me ? 0.50 + keen * 0.08 + m.level * 0.02 : 0.42)) { const a = Math.atan2(own.v - p.v, own.u - p.u) + (m.rand() - 0.5) * 1.6; m.owner = -1; b.du = Math.cos(a) * 3.2; b.dv = Math.sin(a) * 3.2; b.cool = 0.12; b.shot = false; b.by = p.i; own.cool = 0.55; p.cool = 0; m.last = p.team; tally(m, 'won', p.team); say(m, 'tackle', { by: p.i, on: own.i }); break; } p.stun = 0.4; }
        else if (d < 0.8 && p.me && !m.auto && p.cool <= 0) { p.cool = 0.7; if (m.rand() < 0.45) { m.owner = p.i; m.last = 0; own.cool = 0.8; tally(m, 'won', p.team); say(m, 'tackle', { by: p.i, on: own.i }); break; } }
        else if (d < 0.8 && p.me) { p.cool = 0.9; if (m.rand() < 0.42) { m.owner = p.i; m.last = 0; own.cool = 0.8; tally(m, 'won', p.team); say(m, 'tackle', { by: p.i, on: own.i }); break; } } } }
    // the ball
    b.cool = Math.max(0, b.cool - dt);
    if (m.owner >= 0) { const p = m.men[m.owner], sp = hyp(p.du, p.dv), ahead = 0.42 + 0.16 * Math.sin((m.roll = (m.roll || 0) + dt * (4 + sp * 1.6))) * Math.min(1, sp / 3); const tu = p.u + Math.cos(p.h) * ahead, tv = p.v + Math.sin(p.h) * ahead, k = Math.min(1, dt * 22); b.du = p.du; b.dv = p.dv; b.dz = 0; b.u = clamp(b.u + (tu - b.u) * k + p.du * dt * (1 - k), -HL + 0.12, HL - 0.12); b.v = clamp(b.v + (tv - b.v) * k + p.dv * dt * (1 - k), -HW + 0.12, HW - 0.12); b.z = 0.11; b.shot = false; }
    else {
      b.dz -= G * dt; b.z += b.dz * dt; if (b.z < 0.11) { b.z = 0.11; if (b.dz < -1.2) { b.dz *= -0.55; } else b.dz = 0; } const roll = b.z < 0.14 ? 0.62 : 0.12; b.du *= 1 - roll * dt; b.dv *= 1 - roll * dt; const u0 = b.u; b.u += b.du * dt; b.v += b.dv * dt; if (b.z > 3.1) { b.z = 3.1; b.dz = Math.min(0, b.dz); }
      if (Math.abs(b.v) > HW - 0.11) { b.v = Math.sign(b.v) * (HW - 0.11); if (Math.abs(b.dv) > 1.5) say(m, 'wall', { speed: Math.abs(b.dv) }); b.dv *= -0.66; b.du *= 0.92; }
      if (Math.abs(b.u) > HL - 0.11) { const s = Math.sign(b.u), at = Math.abs(b.v);
        if (at < GOAL - 0.06 && b.z < HIGH - 0.06 || (m.phase === 'goal' && at < GOAL) || Math.abs(u0) > HL) { // in the goal, and once in the net it stays in the net
          if (live) goal(m, s > 0 ? 0 : 1); if (Math.abs(b.u) > HL + 0.75) { b.u = s * (HL + 0.75); b.du *= -0.12; b.dv *= 0.3; } if (Math.abs(b.v) > GOAL - 0.14 && Math.abs(b.u) > HL) { b.v = Math.sign(b.v) * (GOAL - 0.14); b.dv *= -0.2; } }
        else { const post = Math.abs(at - GOAL) < 0.14 && b.z < HIGH + 0.1 || Math.abs(b.z - HIGH) < 0.12 && at < GOAL; b.u = s * (HL - 0.11); say(m, post ? 'post' : 'wall', { speed: Math.abs(b.du) }); b.du *= -0.6; b.shot = false; } }
      // who gets to it. A hard shot can beat a man: whoever is minding the goal usually has a chance at it, anyone else mostly gets a foot in
      if (live && b.cool <= 0) { for (const p of [...m.men].sort((x, y) => hyp(x.u - b.u, x.v - b.v) - hyp(y.u - b.u, y.v - b.v))) { const d = hyp(p.u - b.u, p.v - b.v), sp = hyp(b.du, b.dv), long = p.role === 2 && b.shot && p.team !== m.men[b.by].team ? 1.35 : p.act === 'slide' ? 1.1 : 0.72; if (d > long) continue; if (p.cool > 0 && p.act !== 'slide' || p.stun || p.act === 'down' || b.z > (long > 0.9 ? 1.9 : 1.0)) continue;
          if (b.shot && sp > 7.5 && b.by >= 0) { if (p.team === m.men[b.by].team || b.tried.has(p.i)) continue; b.tried.add(p.i); const reach = p.role === 2 ? lerp(0.96, 0.46, clamp((sp - 9) / 9, 0, 1)) - Math.max(0, d - 0.6) * 0.45 + (p.team ? keen * 0.1 + m.level * 0.03 : 0) : 0.34; if (m.rand() > reach) continue; b.du *= -0.28; b.dv = (m.rand() - 0.5) * 7; b.dz = m.rand() * 2.2; b.shot = false; b.cool = 0.16; b.by = p.i; tally(m, 'saves', p.team); say(m, 'save', { by: p.i }); if (p.role === 2) { p.act = 'slide'; p.t = 0.1; p.cool = 0.25; if (!p.look) { p.look = 'dive'; p.lt = 0.12; p.dive = clamp(b.v - p.v, -2.2, 2.2); p.diveTo = b.v; p.high = clamp(b.z, 0.11, 1.9); } } break; }
          const first = p.me && !m.auto && p.wasS && b.to === 0 && b.by > 0 && b.by < 3; m.owner = p.i; m.last = p.team; b.to = -1; if (first) { m.first = true; b.u = p.u + side(p) * 0.3; b.v = p.v; shoot(m, p, 0.62, Math.abs(p.aimV || 0) > 0.25 ? p.aimV : null); m.first = false; say(m, 'volley', { by: p.i }); break; } p.think = Math.min(p.think, 0.35); p.hold = 0; if (p.act === 'slide') { p.act = 'run'; p.t = 0; } break; } } }
  }
  function finish(m) { m.over = true; m.phase = 'over'; m.won = m.score[0] > m.score[1]; say(m, 'over', { won: m.won, score: [...m.score] }); for (const p of m.men) { p.act = (p.team === 0) === m.won ? 'cheer' : 'run'; p.t = 0; p.du = p.dv = 0; } }
  // what a match is worth to the run it was hopped off from
  const worth = m => m.score[0] * 1000 + (m.won ? 5000 + m.level * 1000 : 0);

  window.FBSoccer = { newMatch, step, worth, mateFor, long, HL, HW, GOAL, HIGH };
})();
