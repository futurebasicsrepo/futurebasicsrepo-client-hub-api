/* City Circuit: street hoops (docs/race.md, "Hopping off").
 *
 * Two against two at one basket, first to five: one point from inside the arc, two from behind it. A shot is timed: hold, and let go at the
 * top of the jump. Close to the rim it is a layup, or a dunk with a run at it. After the other side's miss, or a steal, the ball has to be
 * taken back behind the arc before it counts. Whoever was scored on gets the ball next.
 *
 * This half is the rules, with no browser in them, so the tests play whole games: newMatch, step. The court is laid along u (towards the
 * basket is +u) and v, in metres from its middle. FBCourt (court.js) is the picture.
 *
 *   FBHoops.newMatch(seed, { to, secs, auto, level }) → m        FBHoops.step(m, dt, { x, y, shoot, pass, extra })     x along +u, y along +v, from -1 to 1
 *   extra: with the ball, a crossover, which can leave a defender on the floor; without it, a sprint. Shoot held under the rim as a pass comes: an
 *   alley-oop. Three baskets in a row and the player is on fire, until a miss. level: 0 to 4, how good the other two are.
 *   What happened is left in m.events: check, pass, shot, perfect, swish, rim, dunk, oop, cross, ankles, fire, cold, block, steal, grab, clear, uncleared, call, clock (out of time), score, golden, over.
 */
(function () {
  'use strict';
  const HL = 6.5, HW = 6.5, RIM = [4.75, 0], HIGH = 3.05, ARC = 5.6, G = 9.8;      // half the court each way, where the rim is and how high, the arc
  const ME = 5.0, THEM = 4.3, BEST = 0.46, NICE = 0.055, FAIR = 0.24, HAVE = 14;   // running speeds; when to let go of a shot, and by how much it can be missed; seconds a side has to shoot
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), lerp = (a, b, t) => a + (b - a) * t, hyp = Math.hypot;
  const rng = seed => { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
  const far = p => hyp(RIM[0] - p.u, RIM[1] - p.v), say = (m, kind, o) => m.events.push({ kind, ...(o || {}) });
  const foes = (m, p) => m.men.filter(q => q.team !== p.team), mate = (m, p) => m.men.find(q => q.team === p.team && q !== p), man = (m, p) => m.men[(p.i + 2) % 4];
  const near = (list, u, v) => list.reduce((b, q) => { const d = hyp(q.u - u, q.v - v); return d < b.d ? { q, d } : b; }, { q: null, d: Infinity });

  function newMatch(seed = 1, o = {}) {
    const m = { rand: rng(seed), to: o.to || 5, secs: o.secs || 150, clock: 0, score: [0, 0], phase: 'check', wait: 1.6, off: 0, cleared: true, over: false, won: false, golden: false, events: [], level: clamp(o.level || 0, 0, 4), wind: 1, inRow: 0, fire: false, stats: { shots: [0, 0], made: [0, 0], blocks: [0, 0], steals: [0, 0] }, auto: Boolean(o.auto), owner: 0, shot: null, pass: null, beat: 0,
      ball: { u: 0, v: 0, z: 1, du: 0, dv: 0, dz: 0, cool: 0 }, men: Array.from({ length: 4 }, (_, i) => ({ i, team: i < 2 ? 0 : 1, me: i === 0, u: 0, v: 0, z: 0, du: 0, dv: 0, h: 0, act: 'run', t: 0, cool: 0, stun: 0, think: 0.5, held: 0, spot: 0, spotT: 0, jumpAt: 0, called: false })) };
    line(m); return m;
  }
  function line(m) { // the ball is checked in at the top, each defender between their man and the basket
    for (const p of m.men) { const on = p.team === m.off, first = p.i % 2 === 0; p.u = on ? (first ? -3.0 : 0.9) : (first ? -1.2 : 2.2); p.v = first ? 0 : 4.6 - (on ? 0 : 1.4); p.z = p.du = p.dv = 0; p.h = on ? 0 : Math.PI; p.act = 'run'; p.t = 0; p.cool = 0.4; p.stun = 0; p.think = 0.6 + m.rand() * 0.4; p.held = 0; p.called = false; p.spotT = 0; p.jumpAt = 0; }
    m.owner = m.off * 2; m.cleared = true; m.have = HAVE; m.shot = m.pass = null; m.phase = 'check'; m.wait = 1.1; Object.assign(m.ball, { du: 0, dv: 0, dz: 0, cool: 0 }); carry(m, 0); say(m, 'check', { team: m.off });
  }

  // where the ball is while somebody has it: bouncing beside them, gathered to the chest, over the head, or up at the rim
  function carry(m, dt) {
    const p = m.men[m.owner], b = m.ball, c = Math.cos(p.h), s = Math.sin(p.h), put = (x, y, z) => { b.u = p.u + x * c - y * s; b.v = p.v + x * s + y * c; b.z = z + p.z; }; b.du = p.du; b.dv = p.dv; b.dz = 0;
    if (p.act === 'shoot') { const k = clamp(p.t / 0.34, 0, 1); put(lerp(0.34, 0.20, k), lerp(-0.2, -0.06, k), lerp(1.05, 2.02, k * k * (3 - 2 * k))); }
    else if (p.act === 'layup' || p.act === 'dunk') { const k = clamp(p.t / 0.36, 0, 1); put(lerp(0.34, 0.36, k), -0.16, lerp(1.0, 2.2, k * k)); }
    else if (m.phase === 'check') put(0.36, 0, 1.12);
    else { const was = m.beat; m.beat += dt * (1.75 + hyp(p.du, p.dv) * 0.16); if (Math.floor(was) !== Math.floor(m.beat)) say(m, 'bounce', { by: p.i }); const f = m.beat % 1; put(0.34, -0.32, 0.12 + 0.86 * Math.abs(2 * f - 1) ** 0.75); }
  }
  // how likely a shot is: from how far, how well it was timed (0 to 1), and who was in the way (0 to 1)
  const odds = (d, timed, crowd, perfect) => clamp(perfect ? 1 - 0.55 * crowd * crowd : (d < 2.4 ? 0.88 : lerp(0.74, 0.52, clamp((d - 2.4) / 4, 0, 1))) * (0.30 + 0.70 * timed) * (1 - 0.60 * crowd), 0.03, 1);
  const crowded = (m, p) => foes(m, p).reduce((c, q) => { const d = hyp(q.u - p.u, q.v - p.v), front = (q.u - p.u) * (RIM[0] - p.u) + (q.v - p.v) * (RIM[1] - p.v) > -0.2; return Math.max(c, clamp(1 - (d - 0.7) / 1.4, 0, 1) * (q.z > 0.12 ? 1 : 0.5) * (front ? 1 : 0.5)); }, 0);

  const cooled = m => { m.inRow = 0; if (m.fire) { m.fire = false; say(m, 'cold'); } };
  function release(m, p, sure = null) {
    m.stats.shots[p.team]++;
    const d = far(p), late = Math.abs(p.t - BEST), perfect = p.act === 'shoot' && late < NICE, timed = p.act === 'shoot' ? clamp(1 - (late - NICE) / FAIR, 0, 1) : 0.92, crowd = crowded(m, p), b = m.ball; p.held = 0;
    // a hand in the way at the right moment
    for (const q of foes(m, p)) if (q.act === 'block' && q.z > 0.22 && hyp(q.u - p.u, q.v - p.v) < 1.05 && m.rand() < (p.act === 'dunk' ? 0.22 : p.act === 'layup' ? 0.45 : 0.55)) { const a = Math.atan2(p.v - q.v, p.u - q.u) + (m.rand() - 0.5) * 1.8; m.owner = -1; Object.assign(b, { du: Math.cos(a) * 3.6, dv: Math.sin(a) * 3.6, dz: 1.6, cool: 0.25 }); p.cool = 0.5; m.stats.blocks[q.team]++; if (p.me) cooled(m); say(m, 'block', { by: q.i, on: p.i }); return; }
    const keen = p.team ? clamp(m.score[0] - m.score[1], -2, 3) * 0.02 + m.level * 0.045 : p.me && m.fire ? 0.16 : 0, make = m.rand() < (sure != null ? sure : p.act === 'dunk' ? 0.98 : odds(d, timed, crowd, perfect) + keen), pts = d > ARC ? 2 : 1;
    if (p.act === 'dunk') { m.owner = -1; m.shot = { by: p.i, pts: 1, make, dunk: true, oop: Boolean(p.oop), t: 0, T: 0.05, from: [b.u, b.v, b.z], to: [RIM[0], RIM[1], HIGH + 0.1] }; p.oop = false; say(m, 'shot', { by: p.i, pts: 1 }); return; }
    const a = m.rand() * Math.PI * 2, off = make ? 0 : 0.20 + m.rand() * 0.07; m.owner = -1; m.shot = { by: p.i, pts, make, t: 0, T: (p.act === 'layup' ? 0.42 : 0.62) + d * 0.075, from: [b.u, b.v, b.z], to: [RIM[0] + Math.cos(a) * off, RIM[1] + Math.sin(a) * off, HIGH] }; p.cool = 0.3;
    say(m, 'shot', { by: p.i, pts, perfect, late: p.act === 'shoot' ? p.t - BEST : 0 }); if (perfect && p.act === 'shoot') say(m, 'perfect', { by: p.i });
  }
  function rise(m, p) { // the shot begins: a jump shot, or near the rim a layup, or with a run at it a dunk
    const d = far(p), pace = ((RIM[0] - p.u) * p.du + (RIM[1] - p.v) * p.dv) / Math.max(0.3, d), F = near(foes(m, p), p.u, p.v).d; p.h = Math.atan2(RIM[1] - p.v, RIM[0] - p.u); p.t = 0;
    if (d < 2.7) { p.act = pace > 2.0 && d > 0.8 && (F > 1.0 || m.rand() < 0.4) ? 'dunk' : 'layup'; const go = Math.max(0, d - (p.act === 'dunk' ? 0.55 : 0.75)) / 0.40; p.du = Math.cos(p.h) * go; p.dv = Math.sin(p.h) * go; } else { p.act = 'shoot'; p.du *= 0.35; p.dv *= 0.35; }
  }
  function give(m, p, q) { const b = m.ball, d = hyp(q.u - p.u, q.v - p.v), T = clamp(d / 10.5, 0.16, 0.8); m.owner = -1; m.pass = { by: p.i, to: q.i, t: 0, T, from: [b.u, b.v, Math.max(1.1, b.z)], tried: new Set() }; p.cool = 0.4; p.held = 0; p.h = Math.atan2(q.v - p.v, q.u - p.u); say(m, 'pass', { by: p.i }); }
  function take(m, p, kind, on) { const b = m.ball; const other = p.team !== m.off; m.owner = p.i; m.shot = m.pass = null; if (other || kind === 'grab') m.have = HAVE; if (other) { m.off = p.team; m.cleared = false; } if (far(p) > ARC) m.cleared = true; p.held = 0; p.think = 0.25 + m.rand() * 0.2; p.cool = 0; if (kind === 'steal') m.stats.steals[p.team]++; if (p.act !== 'run') { p.act = 'run'; p.t = 0; } b.dz = 0; say(m, kind, { by: p.i, on, off: other }); }
  const points = (m, s) => { const by = m.men[s.by], team = by.team; m.score[team] += s.pts; m.stats.made[team]++; if (by.me && !m.auto) { m.inRow++; if (m.inRow >= 3 && !m.fire) { m.fire = true; say(m, 'fire'); } } m.off = 1 - team; m.phase = 'score'; m.wait = 2.0; m.shot = null; m.owner = -1; Object.assign(m.ball, { u: RIM[0], v: RIM[1], z: HIGH - 0.1, du: 0.2, dv: 0, dz: -2.2, cool: 9 }); say(m, 'score', { team, by: s.by, pts: s.pts, dunk: Boolean(s.dunk), oop: Boolean(s.oop), score: [...m.score] }); for (const p of m.men) if (p.team === team && p.act === 'run') { p.act = 'cheer'; p.t = 0; } };

  // ---------- how the locals play ----------
  const SPOTS = [[1.4, 5.0], [1.4, -5.0], [-1.8, 3.4], [-1.8, -3.4], [4.6, 4.6], [4.6, -4.6]];
  function mind(m, p, dt) { // → { u, v: where to go, k: how hard }
    const b = m.ball, own = m.owner >= 0 ? m.men[m.owner] : null, F = foes(m, p), stay = { u: p.u, v: p.v, k: 0 }; p.think -= dt;
    if (own === p) {
      p.held += dt; const d = far(p), open = near(F, p.u, p.v).d, pal = mate(m, p), palOpen = near(F, pal.u, pal.v).d;
      if (p.called) { p.called = false; if (palOpen > 0.7) { give(m, p, pal); return stay; } }
      if (!m.cleared) return { u: RIM[0] - (ARC + 1.0), v: clamp(p.v * 0.8, -3.5, 3.5), k: 0.95 };
      if (p.think <= 0) { p.think = 0.22 + m.rand() * 0.28; const tired = clamp((p.held - 3) / 4, 0, 1);
        if (d < 2.4 ? m.rand() < 0.75 : d < ARC + 0.9 && open > 1.25 - tired * 0.6 && m.rand() < 0.26 + tired * 0.5) { rise(m, p); p.letGo = BEST + (m.rand() + m.rand() - 1) * 0.24; return stay; }
        if (palOpen > 1.5 && palOpen > open + 0.4 && m.rand() < 0.34) { give(m, p, pal); return stay; }
        if (p.held > 0.5 && m.rand() < 0.25) p.weave = (m.rand() < 0.5 ? -1 : 1) * (0.6 + m.rand()); }
      let du = RIM[0] - p.u, dv = RIM[1] - p.v; const L = hyp(du, dv) || 1; du /= L; dv /= L; const w = (p.weave || 0) * (open < 2 ? 0.9 : 0.4); p.weave = (p.weave || 0) * (1 - dt * 1.6); let x = du - dv * w, y = dv + du * w; for (const q of F) { const a = q.u - p.u, c = q.v - p.v, e = hyp(a, c); if (e < 1.7 && a * du + c * dv > 0) { const k = (1.7 - e) / 1.7, turn = a * -dv + c * du > 0 ? -1 : 1; x += -dv * turn * k * 1.7; y += du * turn * k * 1.7; } } return { u: p.u + x * 3, v: p.v + y * 3, k: 0.86 };
    }
    if (!own) { if (m.pass) { if (m.pass.to === p.i) return { ...stay, k: 0 }; } else { const team = m.men.filter(q => q.team === p.team && (!q.me || m.auto)), at = m.shot ? { u: RIM[0] - 1.0, v: RIM[1] + (p.i - 1.5) * 0.7 } : { u: b.u + b.du * 0.25, v: b.v + b.dv * 0.25 }; if (near(team, at.u, at.v).q === p || m.shot) return { ...at, k: 1 }; } }
    if ((own ? own.team : m.off) === p.team) { p.spotT -= dt; const ref = own || mate(m, p); if (p.spotT <= 0) { p.spotT = 1.6 + m.rand() * 1.8; const l = SPOTS.map((s, i) => [hyp(s[0] - ref.u, s[1] - ref.v) + near(F, s[0], s[1]).d * 0.7 + m.rand() * 2, i]).sort((x, y) => y[0] - x[0]); p.spot = l[0][1]; } const s = SPOTS[p.spot]; return { u: s[0], v: s[1], k: 0.72 }; }
    // defending: between their man and the basket, closer when he has the ball, and up with him when he shoots
    const q = man(m, p), has = own === q, d = far(q) || 1, gap = has ? (d > ARC + 0.6 ? 1.5 : 0.95) : 1.7, u = q.u + (RIM[0] - q.u) / d * gap, v = q.v + (RIM[1] - q.v) / d * gap, D = hyp(q.u - p.u, q.v - p.v);
    if (has && /shoot|layup|dunk/.test(q.act) && p.act === 'run') { if (!p.jumpAt) p.jumpAt = m.rand() < 0.62 + (p.team ? m.level * 0.07 : 0) ? 0.10 + m.rand() * 0.26 : 9; if (q.t > p.jumpAt && D < 1.7) { p.act = 'block'; p.t = 0; p.jumpAt = 0; p.h = Math.atan2(q.v - p.v, q.u - p.u); } } else p.jumpAt = 0;
    if (has && D < 1.05 && p.cool <= 0 && q.act === 'run' && m.rand() < dt * 0.55) { p.cool = 1.3; p.act = 'reach'; p.t = 0; if (m.rand() < (q.me ? 0.30 + m.level * 0.05 : 0.26)) { take(m, p, 'steal', q.i); q.stun = 0.35; q.cool = 0.6; } else p.stun = 0.35; }
    return { u, v, k: has ? 1 : 0.85, set: has && D < 1.6 };
  }

  const AIR = { block: 0.62, shoot: 0.80, layup: 0.66, dunk: 0.78 };
  function step(m, dt, inp = {}) {
    if (m.over) return; const b = m.ball, keen = clamp(m.score[0] - m.score[1], -2, 3);
    for (const p of m.men) { p.t += dt; p.cool = Math.max(0, p.cool - dt); p.stun = Math.max(0, p.stun - dt); const long = AIR[p.act]; p.z = p.act === 'block' ? 0.62 * Math.sin(clamp(p.t / 0.62, 0, 1) * Math.PI) : p.act === 'shoot' ? 0.40 * Math.sin(clamp((p.t - 0.18) / 0.60, 0, 1) * Math.PI) : p.act === 'layup' ? 0.62 * Math.sin(clamp((p.t - 0.06) / 0.6, 0, 1) * Math.PI) : p.act === 'dunk' ? 0.86 * Math.sin(clamp((p.t - 0.04) / 0.74, 0, 1) * Math.PI) : 0; if ((long && p.t > long && m.owner !== p.i) || (p.act === 'reach' && p.t > 0.38)) { p.act = 'run'; p.t = 0; p.z = 0; } }
    if (m.phase === 'check') { m.wait -= dt; if (m.wait <= 0) m.phase = 'play'; }
    else if (m.phase === 'score') { m.wait -= dt; if (m.wait <= 0) { if (Math.max(...m.score) >= m.to || m.golden) return finish(m); if (m.clock >= m.secs) { if (m.score[0] !== m.score[1]) return finish(m); m.golden = true; say(m, 'golden'); } line(m); return; } }
    else { m.clock += dt; if (m.clock >= m.secs && !m.golden && !m.shot) { if (m.score[0] !== m.score[1]) return finish(m); m.golden = true; say(m, 'golden'); } }
    if (!m.men[0].fast) m.wind = Math.min(1, m.wind + dt * 0.10);
    const live = m.phase === 'play';
    if (live && m.owner >= 0 && !AIR[m.men[m.owner].act]) { m.have -= dt; if (m.have <= 0) { m.off = 1 - m.men[m.owner].team; say(m, 'clock', { team: 1 - m.off }); line(m); return; } }
    for (const p of m.men) {
      let wu = 0, wv = 0, top = p.me && !m.auto ? ME * (m.fire ? 1.06 : 1) : THEM + (p.team ? keen * 0.08 + m.level * 0.17 : 0); const has = m.owner === p.i, air = Boolean(AIR[p.act]);
      if (p.me && !m.auto) { const L = hyp(inp.x || 0, inp.y || 0), k = Math.min(1, L); if (L > 0.05 && live) { wu = inp.x / L * k; wv = inp.y / L * k; }
        if (live) { const S = Boolean(inp.shoot), Q = Boolean(inp.pass), E = Boolean(inp.extra), own = m.owner >= 0 ? m.men[m.owner] : null;
          if (E && !p.wasE && has && !air && !p.skill && m.wind > 0.38) { // the ball put across: past whoever is there, who may not stay on his feet. Done again too soon it is read, and picked
            const f = near(foes(m, p), p.u, p.v), to = Math.atan2(RIM[1] - p.v, RIM[0] - p.u), side = L > 0.25 ? Math.sign(Math.sin(Math.atan2(wv, wu) - to)) || 1 : (p.way = -(p.way || 1)); p.way = side; p.skill = 0.30; p.go = to + side * 0.95; m.wind -= 0.38; const again = m.clock - (p.crossed ?? -99) < 6; p.crossed = m.clock; say(m, 'cross', { by: 0 }); if (f.d < 1.5 && m.rand() < 0.10 + m.level * 0.06 + (again ? 0.3 : 0)) { p.skill = 0; take(m, f.q, 'steal', 0); p.stun = 0.5; p.cool = 0.7; } else if (f.d < 1.9 && m.rand() < 0.5 - m.level * 0.06) { const down = m.rand() < 0.34; f.q.stun = down ? 1.15 : 0.6; f.q.cool = f.q.stun; if (down) { f.q.act = 'down'; f.q.t = 0; say(m, 'ankles', { on: f.q.i }); } } }
          if (E && !has && L > 0.3 && m.wind > 0) { top *= 1.2; m.wind = Math.max(0, m.wind - dt * 0.34); p.fast = true; } else p.fast = false; p.wasE = E;
          if (has && !air) { if (S && !p.wasS) { if (m.cleared) rise(m, p); else say(m, 'uncleared'); } else if (Q && !p.wasQ) give(m, p, mate(m, p)); }
          else if (has && p.act === 'shoot' && !S && p.t > 0.20) release(m, p);
          else if (!has && !air) { if (own && own.team === 0) { if ((Q && !p.wasQ) || (S && !p.wasS)) { own.called = true; say(m, 'call'); } }
            else { if (S && !p.wasS) { p.act = 'block'; p.t = 0; const q = own || null; if (q && hyp(q.u - p.u, q.v - p.v) < 2.4) p.h = Math.atan2(q.v - p.v, q.u - p.u); }
              else if (Q && !p.wasQ && p.cool <= 0) { p.act = 'reach'; p.t = 0; p.cool = 0.75; if (own && own.act === 'run' && hyp(own.u - p.u, own.v - p.v) < 1.35 && m.rand() < 0.42) { take(m, p, 'steal', own.i); own.stun = 0.4; own.cool = 0.7; } else if (own) p.stun = 0.18; } } }
          p.wasS = S; p.wasQ = Q; } }
      else if (live && !p.stun && !air) { const w = mind(m, p, dt), du = w.u - p.u, dv = w.v - p.v, L = hyp(du, dv); p.set = Boolean(w.set); if (L > 0.15) { const k = Math.min(1, L / 0.8) * w.k; wu = du / L * k; wv = dv / L * k; } }
      if (m.owner === p.i && p.act === 'shoot' && (p.me && !m.auto ? p.t > 0.70 : p.t > clamp(p.letGo ?? BEST, 0.26, 0.68))) release(m, p);
      if (m.owner === p.i && (p.act === 'layup' || p.act === 'dunk') && p.t > 0.40) release(m, p);
      if (p.act === 'down') { p.du *= 1 - dt * 5; p.dv *= 1 - dt * 5; if (p.t > 1.0) { p.act = 'run'; p.t = 0; } }
      else if (p.skill > 0 && !AIR[p.act]) { p.skill = Math.max(0, p.skill - dt); p.du = Math.cos(p.go) * 6.0; p.dv = Math.sin(p.go) * 6.0; p.h = p.go; }
      else if (AIR[p.act]) { if (p.act === 'shoot' || p.act === 'block') { const f = Math.max(0, 1 - dt * 3); p.du *= f; p.dv *= f; } else if (p.t > 0.42) { p.du *= 1 - dt * 5; p.dv *= 1 - dt * 5; } }
      else { if (m.owner === p.i) top *= 0.90; if (p.stun) top *= 0.3; const pull = Math.min(1, dt * 8.5); p.du += (wu * top - p.du) * pull; p.dv += (wv * top - p.dv) * pull; const sp = hyp(p.du, p.dv), own = m.owner >= 0 ? m.men[m.owner] : null, watch = m.owner === p.i ? (sp > 0.7 ? Math.atan2(p.dv, p.du) : Math.atan2(RIM[1] - p.v, RIM[0] - p.u)) : p.set && own ? Math.atan2(own.v - p.v, own.u - p.u) : sp > 0.8 ? Math.atan2(p.dv, p.du) : Math.atan2(b.v - p.v, b.u - p.u); let t = watch - p.h; while (t > Math.PI) t -= 2 * Math.PI; while (t < -Math.PI) t += 2 * Math.PI; if (p.act !== 'reach') p.h += t * Math.min(1, dt * 10); p.turn = clamp(t * sp * 0.4, -1, 1); }
      p.u = clamp(p.u + p.du * dt, -HL + 0.3, HL - 0.5); p.v = clamp(p.v + p.dv * dt, -HW + 0.3, HW - 0.3);
    }
    for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) { const p = m.men[i], q = m.men[j], du = q.u - p.u, dv = q.v - p.v, d = hyp(du, dv) || 1e-3; if (d < 0.66) { const k = (0.66 - d) / 2 / d; p.u -= du * k; p.v -= dv * k; q.u += du * k; q.v += dv * k; } }
    // the ball: carried, passed, in the air to the rim, or loose
    b.cool = Math.max(0, b.cool - dt);
    if (m.owner >= 0) { carry(m, dt); if (live && !m.cleared && far(m.men[m.owner]) > ARC + 0.15) { m.cleared = true; say(m, 'clear', { by: m.owner }); } }
    else if (m.pass) { const s = m.pass, q = m.men[s.to]; s.t += dt; const k = clamp(s.t / s.T, 0, 1); b.u = lerp(s.from[0], q.u, k); b.v = lerp(s.from[1], q.v, k); b.z = lerp(s.from[2], 1.2, k) + Math.sin(k * Math.PI) * 0.15; for (const f of foes(m, m.men[s.by])) if (k > 0.2 && !s.tried.has(f.i) && hyp(f.u - b.u, f.v - b.v) < 0.5) { s.tried.add(f.i); if (m.rand() < 0.42) { take(m, f, 'steal', s.by); return; } } if (k >= 1) { m.owner = q.i; m.pass = null; q.think = 0.15 + m.rand() * 0.25; q.held = 0; q.cool = 0; if (far(q) > ARC) m.cleared = true; /* caught at the rim: straight down through it */ const d = far(q), by = m.men[s.by]; if (m.cleared && d < 3.1 && !m.auto && (q.me ? q.wasS : by.me && near(foes(m, q), q.u, q.v).d > 0.7 && m.rand() < 0.75)) { q.act = 'dunk'; q.t = 0.10; q.oop = true; q.h = Math.atan2(RIM[1] - q.v, RIM[0] - q.u); const go = Math.max(0, d - 0.55) / 0.32; q.du = Math.cos(q.h) * go; q.dv = Math.sin(q.h) * go; say(m, 'oop', { by: s.by, to: q.i }); } } }
    else if (m.shot) { const s = m.shot; s.t += dt; const k = clamp(s.t / s.T, 0, 1), t = s.t, vz = (s.to[2] - s.from[2] + 0.5 * G * s.T * s.T) / s.T; b.u = lerp(s.from[0], s.to[0], k); b.v = lerp(s.from[1], s.to[1], k); b.z = s.dunk ? s.to[2] : s.from[2] + vz * Math.min(t, s.T) - 0.5 * G * Math.min(t, s.T) ** 2;
      if (k >= 1) { if (s.make) { say(m, s.dunk ? 'dunk' : 'swish', { by: s.by }); points(m, s); } else { const a = Math.atan2(s.to[1] - RIM[1], s.to[0] - RIM[0]) + (m.rand() - 0.5) * 1.2, v = 1.0 + m.rand() * 2.0; m.shot = null; Object.assign(b, { z: HIGH + 0.12, du: Math.cos(a) * v - 0.5, dv: Math.sin(a) * v, dz: 1.4 + m.rand() * 1.8, cool: 0.18 }); if (m.men[s.by].me && !m.auto) cooled(m); say(m, 'rim', { by: s.by }); } } }
    else { b.dz -= G * dt; b.u += b.du * dt; b.v += b.dv * dt; b.z += b.dz * dt; if (b.z < 0.12) { b.z = 0.12; if (b.dz < -0.8) { if (m.phase !== 'check') say(m, 'bounce', {}); b.dz *= -0.7; } else b.dz = 0; b.du *= 0.86; b.dv *= 0.86; } if (Math.abs(b.u) > HL - 0.15) { b.u = Math.sign(b.u) * (HL - 0.15); b.du *= -0.6; } if (Math.abs(b.v) > HW - 0.15) { b.v = Math.sign(b.v) * (HW - 0.15); b.dv *= -0.6; }
      if (live && b.cool <= 0) { let best = null, bd = Infinity; for (const p of m.men) { if (p.cool > 0 || p.stun) continue; const d = hyp(p.u - b.u, p.v - b.v), up = p.act === 'block'; if (d < (up ? 1.05 : 0.72) && b.z < p.z + (up ? 2.75 : 2.0) && d - (up ? 0.4 : 0) < bd) { best = p; bd = d - (up ? 0.4 : 0); } } if (best) take(m, best, 'grab'); } }
  }
  function finish(m) { m.over = true; m.phase = 'over'; m.won = m.score[0] > m.score[1]; say(m, 'over', { won: m.won, score: [...m.score] }); for (const p of m.men) { p.act = (p.team === 0) === m.won ? 'cheer' : 'run'; p.t = 0; p.z = p.du = p.dv = 0; } }
  // what a game is worth to the run it was hopped off from
  const worth = m => Math.min(8000 + m.level * 1000, m.score[0] * 700 + (m.won ? 4500 + m.level * 1000 : 0));
  window.FBHoops = { newMatch, step, worth, odds, HL, HW, RIM, HIGH, ARC, BEST, NICE, FAIR, HAVE };
})();
