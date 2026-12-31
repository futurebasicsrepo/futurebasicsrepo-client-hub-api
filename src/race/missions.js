/* City Circuit: the missions (docs/race.md, "Missions").
 *
 * Tonight Future Basics has a drop, and nothing is where it should be. In a free skate the crew ring up, one after another, with something that needs
 * doing about it: boxes to fetch, somebody to pick up, a car to catch, a race up the Parkway, a car in the air over Nob Hill. Each is a few stages,
 * by car, on the board or on a court, and each opens the next.
 *
 * No browser in here, so the tests can play every one of them through. The picture is errand.js; the crew's voices are in voices/ (key: m-<mission>-<line>).
 * What is kept is only which have been done, with the rest of the player's progress on their device: { samples: 1 }.
 *
 *   FBMissions.create(kept, save) → { LIST, of(city), next(city), state(id), start(id, X), step(dt, X), retry(), quit(), on, phase, view() }
 *   X: { world, me, place(s, off) → { x, y }, anywhere(me, least, most) → { x, y, d } (roamer), fleet, driven: the car being driven (drive.js) or null, events: what has just happened }
 *   step returns what to tell the player: [{ kind: 'line' | 'stage' | 'got' | 'aboard' | 'out' | 'go' | 'hit' | 'stopped' | 'pass' | 'fail', … }]
 */
(function () {
  'use strict';
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), hyp = Math.hypot;
  // to, at: [metres along the course, metres to its left]. by: how it is to be done. fragile: knocks count. check: failing later comes back to here
  const LIST = [
    { id: 'samples', city: 'philadelphia', from: 'nia', name: 'Samples', pay: 4000, call: ['It’s Nia. Tonight’s drop is real, and three boxes of samples are sitting out on the Parkway.', 'Borrow a car, any car. And go easy, they bruise.'],
      stages: [{ do: 'car', task: 'Get in a car' }, { do: 'collect', by: 'car', task: 'Pick up the boxes', at: [[440, -4], [640, 4.4], [830, -4]], fragile: true, check: true }, { do: 'go', by: 'car', task: 'Take them to the museum end', to: [1290, -5], stop: true, secs: 60, fragile: true, check: true, say: 'That’s all three. Up to the museum, before the light goes.' }],
      done: 'Not a corner dented. The drop is on.', late: 'We lost the light. Again, from the last box.', broke: 'I heard that from here. They’re ruined. Go again.' },
    { id: 'shotgun', city: 'philadelphia', from: 'tasha', name: 'Shotgun', pay: 5000, call: ['It’s Tasha. My car’s dead by Love Park and we tip off in two minutes.', 'Come and get me. You drive, I’ll complain.'],
      stages: [{ do: 'car', task: 'Get in a car' }, { do: 'pickup', by: 'car', who: 'tasha', task: 'Pick Tasha up', to: [70, -5.6], check: true }, { do: 'drop', by: 'car', who: 'tasha', task: 'Get Tasha to the court', to: [385, -5.6], secs: 42, say: 'Is that the fastest it goes?', check: true }, { do: 'win', game: 'hoops', task: 'Win a game of hoops with her', to: [385, 14], say: 'You’re with me. Two on two. Come on.' }],
      done: 'You drive like you shoot. I mean it nicely.', late: 'They started without us. Take me round again.' },
    { id: 'grey', city: 'philadelphia', from: 'sal', name: 'The grey sedan', pay: 6000, call: ['It’s Sal! Somebody just drove off with our last box. Grey sedan, up the Parkway!', 'Get after it. A little bump never hurt anybody.'],
      stages: [{ do: 'car', task: 'Get in a car' }, { do: 'chase', by: 'car', task: 'Bump the grey sedan until it stops', rival: { kind: 'sedan', coat: 0x6d7176, v: 17, ahead: 70 }, n: 3, check: true, say: 'There! Don’t let it get away!' }, { do: 'collect', task: 'Get the box back', dropped: true, check: true, say: 'It stopped! Grab the box.' }, { do: 'go', task: 'Take it back to Sal', to: [232, 5.6], stop: true }],
      done: 'There it is. Hardly a scratch on the box. The car, I won’t ask.', lost: 'It got away. It has to come back round. Try again.' },
    { id: 'light', city: 'philadelphia', from: 'nia', name: 'Last light', pay: 9000, gear: { kind: 'tee', name: 'the drop tee', color: 0xd9a62e }, call: ['Nia again. Last shot of the film, and Dre says nobody beats him up the Parkway.', 'Prove him wrong. Then get on your board and finish it for the camera.'],
      stages: [{ do: 'car', task: 'Get in a car' }, { do: 'line', by: 'car', task: 'Line up next to Dre', to: [110, -3.2], rival: { kind: 'hatch', coat: 0x23365c, v: 25, name: 'Dre' }, check: true }, { do: 'race', by: 'car', task: 'Beat Dre to the museum', to: [1290, 0] }, { do: 'board', task: 'Get out, and on your board', check: true, say: 'I got all of that! Now the board.' }, { do: 'combo', by: 'board', n: 2500, task: 'Bank a combo worth 2,500' }],
      done: 'That’s the film. That’s the drop. Put this on, you’re in it.', beaten: 'He’s never going to stop talking about this. Again.' },
    { id: 'coffees', city: 'san-francisco', from: 'wes', name: 'Twelve coffees', pay: 4000, call: ['It’s Wes. Twelve coffees, no lids, and everybody setting up the drop is at the bottom of the hill.', 'Take a car. Brake early, and don’t hit anything.'],
      stages: [{ do: 'car', task: 'Get in a car' }, { do: 'go', by: 'car', task: 'Collect the coffees by Powell', to: [302, -5.4], stop: true, load: true, check: true }, { do: 'go', by: 'car', task: 'Get them down to the pop-up', to: [1190, -5.2], stop: true, secs: 85, fragile: true, check: true, say: 'They’re in. Slowly. No, not that slowly.' }],
      done: 'Eleven and a half coffees. I’ll take it.', late: 'They’re iced coffees now. Go again.', broke: 'That’s all of them. On the seats. Go again.' },
    { id: 'edge', city: 'san-francisco', from: 'june', name: 'Over the edge', pay: 6000, call: ['It’s June. I’ve shot this hill a thousand times, and never with a car in the air.', 'Come over the top by Powell as fast as it will go. I’ll be ready.'],
      stages: [{ do: 'car', task: 'Get in a car' }, { do: 'air', by: 'car', m: 14, task: 'Jump 14 metres off the hill', check: true }, { do: 'go', task: 'Go and see the picture', to: [420, -5.4], stop: true, check: true, say: 'I got it! All four wheels! Come and look.' }],
      done: 'Look at that. That’s the poster.' },
    { id: 'climb', city: 'san-francisco', from: 'mari', name: 'Uphill', pay: 6000, call: ['It’s Mari. I’m down by the banks, and my match is at the top of Nob Hill.', 'I am not walking that. Are you coming?'],
      stages: [{ do: 'car', task: 'Get in a car' }, { do: 'pickup', by: 'car', who: 'mari', task: 'Pick Mari up', to: [1060, 5.6], check: true }, { do: 'drop', by: 'car', who: 'mari', task: 'Get Mari to Huntington Park', to: [120, 5.6], secs: 80, say: 'Cable car. Cable car! Okay. Good.', check: true }, { do: 'win', game: 'soccer', task: 'Win a match with her', to: [105, -14], say: 'We’re one short. You know what that means.' }],
      done: 'Best team on the hill. Best driver, we’ll see.', late: 'That’s the whistle. Go round, we’ll say it was traffic.' },
    { id: 'bay', city: 'san-francisco', from: 'theo', name: 'First to the bay', pay: 9000, gear: { kind: 'cap', name: 'the drop beanie', color: 0xd9a62e }, call: ['It’s Theo. I’ve got a silver sedan, a long lunch, and something to prove.', 'Top of the hill to the bay. Loser carries the boxes.'],
      stages: [{ do: 'car', task: 'Get in a car' }, { do: 'line', by: 'car', task: 'Line up next to Theo', to: [60, -3.2], rival: { kind: 'sedan', coat: 0xb9bcc0, v: 25, name: 'Theo' }, check: true }, { do: 'race', by: 'car', task: 'Beat Theo to the bay', to: [1290, 0] }, { do: 'board', task: 'Get out, and on your board', check: true, say: 'Fine. You win. Now show them why they came.' }, { do: 'combo', by: 'board', n: 3000, task: 'Bank a combo worth 3,000' }],
      done: 'I’ll carry the boxes. This is yours. See you at the drop.', beaten: 'Boxes are over there. Unless you want to go again?' },
  ];
  // The drop run: one for each city, there from the start and never finished. A box here, a door somewhere else in the city, and the next box round the corner
  // from it; every box adds time, a little less of it than the last, and pays for how far it went, how quickly, and how well it was looked after. On the
  // board it is slower, so there is more time and it pays half as much again. It is over when the time is, and the best is kept.
  const RUNS = [
    { id: 'run-phl', city: 'philadelphia', from: 'sal', name: 'The drop run', call: ['Sal again. The drop sold out, and now everybody wants theirs today.', 'Take what you can carry. Any street, any way you like.'], stages: [{ do: 'rounds', secs: 50 }], done: 'Look at you! My mother never worked that fast.', late: 'Not even one? Come on. Go again.' },
    { id: 'run-sf', city: 'san-francisco', from: 'wes', name: 'The drop run', call: ['Wes here. The orders keep coming, and I’ve only got two legs.', 'Board, car, I don’t care. Just keep them moving.'], stages: [{ do: 'rounds', secs: 50 }], done: 'That’s the lot. I’m putting your name on a cup.', late: 'Zero? Okay. We don’t talk about that one. Go again.' },
  ], ALL = [...LIST, ...RUNS];
  const STILL = 2.2; // slow enough to have stopped, m/s

  function create(kept = {}, save = () => {}) {
    let m = null, i = 0, phase = '', st = null, ready = 0; // the mission, its stage, and where it is: '', 'on', 'passed' or 'failed'
    const get = id => ALL.find(q => q.id === id), of = city => LIST.filter(q => q.city === city), next = city => of(city).find(q => !kept[q.id]) || null;
    const state = id => { const q = get(id); return !q ? '' : RUNS.includes(q) ? 'open' : kept[id] ? 'done' : next(q.city) === q ? 'open' : 'later'; };
    let whole = 100, whyLast = ''; const rival = { d: null, bot: null };

    // ---------- the other car ----------
    // It drives itself, on the same tyres as anybody's (drive.js). It stands in the world where it is, so it can be driven into; for its own step it is lifted out
    function hire(X, r, s, off, way) {
      const D = window.FBDrive; let best = null, far = -1; for (const c of X.fleet.cars) { if (c.gone || c.kind !== r.kind || c === X.keep) continue; const e = hyp(c.x - X.me.x, c.y - X.me.y) + (c.coat === r.coat ? 1e4 : 0); if (e > far && hyp(c.x - X.me.x, c.y - X.me.y) > 30) { far = e; best = c; } } if (!best) return null;
      const p = X.place(s, off, way), was = { coat: best.coat }; best.coat = r.coat; X.fleet.stand(best, p.x, p.y, p.h); const d = D.start(X.world, X.fleet, best, { damage: 'full' }); d.way = way; d.bot = { off: off * way || -3.2, at: -9 }; best.driver = d; rival.d = d; rival.was = was; rival.hp = 0; rival.last = -9; rival.idle = false; sit(X); return d;
    }
    const sit = X => { const d = rival.d; X.fleet.stand(d.car, d.x, d.y, d.h); };
    function letGo(X) { const d = rival.d; if (!d) return; window.FBDrive.leave(d); d.car.driver = null; rival.d = null; }
    function drive(dt, X, v, stop) {
      const D = window.FBDrive, d = rival.d; X.world.lift(d.car.box); const q = X.world.near(d.x, d.y); let inp = stop ? { x: 0, g: 0, b: d.u > 0.3 ? 1 : 0 } : D.auto(d, v, d.way);
      // at the end of the street it swings round and comes back
      if (!stop && X.course) { const me = X.world.along({ x: d.x, y: d.y }); d.along = me.s; if (me.s > X.course.length - 60 && d.way > 0) d.way = -1; else if (me.s < 50 && d.way < 0) d.way = 1; } void q;
      D.step(d, dt, inp); d.events.length = 0; sit(X);
    }

    // ---------- the drop run ----------
    // the next place: a box not far off, then somewhere to take it. By car there is less time for the same distance
    function leg(X) { const car = X.driven, r = st, to = X.anywhere(X.me, r.got ? 170 + Math.min(r.n, 8) * 22 : r.n ? 50 : 40, r.got ? 330 + Math.min(r.n, 8) * 35 : r.n ? 130 : 110); r.x = to.x; r.y = to.y; r.far = to.d; r.t0 = st.t; r.leg++; if (!r.got) return; const pace = car ? Math.min(15, 10.5 + r.n * 0.45) : Math.min(8.2, 6 + r.n * 0.22); r.add = 7 + to.d / pace; r.left = Math.min(99, r.left + r.add); r.full = r.left; whole = 100; }
    function rounds(dt, X, out) { const r = st, me = X.me, car = X.driven, v = car ? car.v : me.v; r.left -= dt; if (hyp(r.x - me.x, r.y - me.y) < (car ? 5.2 : 3) && v < (car ? 7.5 : 99)) {
        if (!r.got) { r.got = true; out.push({ kind: 'got', x: r.x, y: r.y, n: 1, of: 1 }); leg(X); out.push({ kind: 'time', secs: Math.round(r.add) }); }
        else { r.got = false; r.n++; const quick = clamp(1 - (st.t - r.t0) / r.add, 0, 1), pts = Math.round((r.far * 3 * (1 + 0.5 * quick) * (0.4 + 0.6 * whole / 100) * (car ? 1 : 1.5) * (1 + 0.1 * Math.min(10, r.n - 1))) / 10) * 10; r.worth += pts; out.push({ kind: 'paid', n: r.n, pts, quick: quick > 0.45, x: r.x, y: r.y }); leg(X); } }
      if (r.left > 0) return; if (!r.n) return fail('late', out); const best = kept['best:' + m.id] || 0, record = r.worth > best; if (record) { kept['best:' + m.id] = r.worth; save(kept); }
      phase = 'passed'; out.push({ kind: 'pass', id: m.id, name: m.name, who: m.from, text: m.done, voice: `m-${m.id}-done`, pay: 0, gear: null, first: false, rounds: r.n, worth: r.worth, record, best: Math.max(best, r.worth) }); }

    // ---------- a stage begins ----------
    function begin(X, out) {
      const s = m.stages[i]; st = { s, t: 0, said: false }; if (s.to) { const p = X.place(...s.to); st.x = p.x; st.y = p.y; } if (s.at) st.items = s.at.map(a => ({ ...X.place(...a), got: false }));
      if (s.dropped && rival.d) { const d = rival.d; let p = { x: d.x - Math.cos(d.h) * 4.2, y: d.y - Math.sin(d.h) * 4.2 }; if (window.FBRoam.solid(X.world, p.x, p.y, 0.4, 0.1)) { const c = X.world.near(d.x, d.y); p = { x: c.x, y: c.y }; } st.items = [{ ...p, got: false }]; }
      if (s.do === 'chase') { const me = X.world.along({ x: X.me.x, y: X.me.y }), way = me.s > X.course.length * 0.6 ? -1 : 1; if (rival.d) letGo(X); hire(X, s.rival, clamp(me.s + way * s.rival.ahead, 20, X.course.length - 20), -3.2 * way, way); st.away = 0; }
      if (s.do === 'line') { if (rival.d) letGo(X); hire(X, s.rival, s.to[0], 3.2, 1); }
      if (s.do === 'rounds') { Object.assign(st, { left: s.secs, full: s.secs, got: false, n: 0, worth: 0, leg: 0 }); leg(X); } if (s.do === 'race') st.wait = 3; if (s.do === 'win') st.won = false; if (s.fragile && s.check && !st.kept) whole = 100;
      if (s.say) out.push({ kind: 'line', who: m.from, text: s.say, voice: `m-${m.id}-s${i}` }); out.push({ kind: 'stage', stage: i, task: s.task }); }
    const fail = (why, out) => { phase = 'failed'; whyLast = why; out.push({ kind: 'fail', why, who: m.from, text: m[why], voice: `m-${m.id}-${why}`, name: m.name }); };
    function advance(X, out) {
      i++; if (i < m.stages.length) return begin(X, out);
      phase = 'passed'; const first = !kept[m.id]; if (first) { kept[m.id] = 1; save(kept); } if (rival.d) letGo(X); out.push({ kind: 'pass', id: m.id, name: m.name, who: m.from, text: m.done, voice: `m-${m.id}-done`, pay: m.pay, gear: first ? m.gear : null, first }); }

    const api = {
      LIST, get, of, next, state, get on() { return phase === 'on'; }, get phase() { return phase; }, get mission() { return m; }, get stage() { return st && st.s; }, get rival() { return rival.d; }, get whole() { return whole; }, get waiting() { return Boolean(phase === 'on' && st && st.s.do === 'race' && st.wait > 0); }, get why() { return whyLast; }, done: city => of(city).filter(q => kept[q.id]).length,
      start(id, X) { const out = []; if (rival.d) letGo(X); m = get(id); i = 0; phase = 'on'; whole = 100; m.call.forEach((text, k) => out.push({ kind: 'line', who: m.from, text, voice: `m-${m.id}-c${k}` })); begin(X, out); return out; },
      // from the last place it can be picked up at
      retry(X) { const out = []; if (phase !== 'failed') return out; while (i > 0 && !m.stages[i].check) i--; phase = 'on'; whole = 100; begin(X, out); for (let k = out.length; k--;) if (out[k].kind === 'line') out.splice(k, 1); return out; },
      quit(X) { if (rival.d) letGo(X); m = null; st = null; phase = ''; },
      step(dt, X) {
        const out = []; if (phase !== 'on') { if (rival.d) drive(dt, X, 0, true); return out; } const s = st.s, me = X.me, car = X.driven, v = car ? car.v : me.v; st.t += dt;
        const has = s.by === 'car' ? Boolean(car) : s.by === 'board' ? !X.away : true;
        // what has been knocked, and how hard
        for (const e of X.events || []) { const dv = e.kind === 'bump' ? e.dv : e.kind === 'bail' ? 9 : 0; if ((s.fragile || (s.do === 'rounds' && st.got)) && dv > 1.6 && e.what !== 'scrape') { whole = Math.max(0, whole - (dv - 1) * (s.fragile ? 5.2 : 4)); out.push({ kind: 'knock', whole }); }
          if (s.do === 'chase' && e.kind === 'bump' && rival.d && e.other === rival.d.car && dv > 1.2 && st.t - rival.last > 0.45) { rival.last = st.t; rival.hp += clamp(dv / 4, 0.7, 1.6); out.push({ kind: 'hit', n: Math.min(s.n, rival.hp), of: s.n }); }
          if (s.do === 'air' && e.kind === 'flight') { st.best = Math.max(st.best || 0, e.m); if (e.m >= s.m) st.flown = true; else out.push({ kind: 'short', m: e.m, of: s.m }); }
          if (s.do === 'combo' && e.kind === 'banked') { st.best = Math.max(st.best || 0, e.total); if (e.total >= s.n) st.flown = true; }
          if (s.do === 'win' && e.kind === 'over' && e.game === s.game) { if (e.won) st.won = true; else out.push({ kind: 'line', who: 'fb', text: 'So close. They’ll play you again.' }); } }
        if (s.fragile && whole <= 0) { fail('broke', out); return out; }
        const near = (p, r) => hyp(p.x - me.x, p.y - me.y) < r;

        if (s.do === 'rounds') { rounds(dt, X, out); return out; }
        if (s.do === 'car') { if (car) advance(X, out); }
        else if (s.do === 'board') { if (!X.away) advance(X, out); }
        else if (s.do === 'collect') { for (const it of st.items) if (!it.got && has && near(it, car ? 3.4 : 2.0)) { it.got = true; out.push({ kind: 'got', x: it.x, y: it.y, n: st.items.filter(q => q.got).length, of: st.items.length }); } if (st.items.every(q => q.got)) advance(X, out); }
        else if (s.do === 'go') { if (has && near(st, s.stop ? 5.5 : 9) && (!s.stop || v < STILL)) { if (s.load) out.push({ kind: 'got', x: st.x, y: st.y, n: 1, of: 1 }); advance(X, out); } }
        else if (s.do === 'pickup' || s.do === 'drop') { if (st.going) { st.going -= dt; if (st.going <= 0) advance(X, out); } else if (has && near(st, 6) && v < STILL) { st.going = 1.5; out.push({ kind: s.do === 'pickup' ? 'aboard' : 'out', who: s.who }); } }
        else if (s.do === 'line') { drive(dt, X, 0, true); if (has && near(st, 4.6) && v < STILL) advance(X, out); }
        else if (s.do === 'race') { if (st.wait > 0) { const was = Math.ceil(st.wait); st.wait -= dt; drive(dt, X, 0, true); if (st.wait <= 0) out.push({ kind: 'go' }); else if (Math.ceil(st.wait) !== was || st.t <= dt) out.push({ kind: 'count', n: Math.ceil(st.wait) }); }
          else { const d = rival.d, a = X.world.along({ x: me.x, y: me.y }).s, b = d ? X.world.along({ x: d.x, y: d.y }).s : 0; st.gap = a - b; /* it lifts a little when it is well ahead, and pushes when it is behind */ if (d) drive(dt, X, s.pace || m.stages[i - 1].rival.v * (1 + clamp((a - b) / 130, -0.24, 0.24)), false);
            if (a >= s.to[0] && has) { rival.idle = true; advance(X, out); } else if (b >= s.to[0]) fail('beaten', out); } }
        else if (s.do === 'chase') { const d = rival.d; if (!d) advance(X, out); else { const gap = hyp(d.x - me.x, d.y - me.y); st.gap = gap; if (rival.hp >= s.n) { drive(dt, X, 0, true); if (d.v < 0.6 || (st.halt = (st.halt || 0) + dt) > 5) { out.push({ kind: 'stopped', x: d.x, y: d.y }); advance(X, out); } }
          else { /* quick enough to be a chase, slower the further it has got, and slower for every knock */ drive(dt, X, s.rival.v * (1 - 0.13 * rival.hp) * clamp(1.24 - gap / 130, 0.62, 1.2), false); st.away = gap > 190 ? st.away + dt : 0; if (st.away > 9) fail('lost', out); } } }
        else if ((s.do === 'air' || s.do === 'combo') && st.flown) advance(X, out);
        else if (s.do === 'win' && st.won) advance(X, out);
        if (rival.d && phase === 'on' && !['chase', 'line', 'race'].includes(st.s.do) && st.s === s) drive(dt, X, 0, true); // stopped, and left where it is until the mission is over
        if (phase === 'on' && st.s === s && s.secs && !st.going) { st.left = s.secs - st.t; if (st.left <= 0) fail('late', out); }
        return out;
      },
      // what to show just now: { name, task, need: 'car' | 'board' | '', at: the place to go, items, left, share, count, whole }
      view(X) {
        if (!m || !st || phase !== 'on') return null; const s = st.s, car = X.driven, need = s.by === 'car' && !car ? 'car' : s.by === 'board' && X.away ? 'board' : '';
        if (s.do === 'rounds') { const at = { x: st.x, y: st.y }; return { id: m.id, name: m.name, stage: st.leg, of: 0, do: st.got ? 'go' : 'collect', who: null, task: st.got ? 'Deliver the box' : st.n ? 'Pick up the next one' : 'Pick up a box', need: '', at, items: st.got ? null : [at], left: Math.max(0, st.left), secs: st.full, slow: Boolean(car && st.got), stop: false, count: null, tally: st.n ? `${st.n} delivered` : '', share: null, whole: st.got ? whole : null, gap: null, wait: 0 }; }
        const items = st.items ? st.items.filter(q => !q.got) : null, d = rival.d; let at = null; if (items && items.length) at = items.reduce((a, q) => (hyp(q.x - X.me.x, q.y - X.me.y) < hyp(a.x - X.me.x, a.y - X.me.y) ? q : a)); else if (s.do === 'chase' && d) at = { x: d.x, y: d.y, moving: true }; else if (st.x != null) at = { x: st.x, y: st.y };
        return { id: m.id, name: m.name, stage: i, of: m.stages.length, do: s.do, who: s.who || null, task: need === 'car' && s.do !== 'car' ? 'Get back in a car' : need === 'board' ? 'Get back on your board' : s.task, need, at: need ? null : at, items, left: s.secs ? Math.max(0, st.left ?? s.secs) : null, secs: s.secs || 0, stop: Boolean(s.stop || s.do === 'pickup' || s.do === 'drop' || s.do === 'line'),
          count: st.items && st.items.length > 1 ? [st.items.filter(q => q.got).length, st.items.length] : s.do === 'chase' ? [Math.min(s.n, Math.floor(rival.hp + 1e-6)), s.n] : null, share: s.do === 'chase' ? clamp(rival.hp / s.n, 0, 1) : s.do === 'combo' ? clamp((st.best || 0) / s.n, 0, 1) : null, whole: s.fragile ? whole : null, gap: s.do === 'race' && !(st.wait > 0) ? st.gap : null, wait: s.do === 'race' && st.wait > 0 ? Math.ceil(st.wait) : 0 };
      },
    };
    return api;
  }

  // Where on the street something is, or somebody waits: as near to so many metres along it, and to its left, as there is room for a car
  function placer(world, course, at) { return (s, off, way = 1) => { const D = window.FBDrive; let last = null; for (const ds of [0, 4, -4, 8, -8, 13, -13, 19, -19]) for (const o of [off, off * 0.75, off * 1.15, off * 0.5]) { const p = at(course, clamp(s + ds, 4, course.length - 4)), x = p.x - p.ty * o, y = p.y + p.tx * o, q = { x, y, h: Math.atan2(p.ty * way, p.tx * way) }; last ||= q; let ok = true; for (const u of [-2.6, -1.2, 0, 1.2, 2.6]) for (const v of [-1.1, 0, 1.1]) if (ok && D.blocked(world, x + p.tx * u - p.ty * v, y + p.ty * u + p.tx * v, null, 0.4)) ok = false; if (ok) return q; } return last; }; }

  // Somewhere on the city's streets so far off by the way there (net: streets.js): in a lane, clear of the corners, with room for a car, and with a way to it.
  // Where the streets are not known it is somewhere along the run instead. → (me, least, most) → { x, y, d }
  function roamer(world, net, place, course, rnd = Math.random) {
    const legs = net ? net.nodes.flatMap(a => a.to.filter(([b, d, w]) => a.i < b.i && d > 26 && w >= 7).map(([b, d, w]) => ({ a, b, d, w }))) : [];
    return (me, least, most) => { let next = null; for (let k = 0; k < 160 && legs.length; k++) { const s = legs[Math.floor(rnd() * legs.length)], t = clamp(0.25 + rnd() * 0.5, 13 / s.d, 1 - 13 / s.d), cx = s.a.x + (s.b.x - s.a.x) * t, cy = s.a.y + (s.b.y - s.a.y) * t, air = hyp(cx - me.x, cy - me.y); if (air > most || air < least * 0.45) continue;
        const tx = (s.b.x - s.a.x) / s.d, ty = (s.b.y - s.a.y) / s.d, sd = rnd() < 0.5 ? 1 : -1, o = Math.min(3.2, s.w / 4) * sd, x = cx - ty * o, y = cy + tx * o; let ok = true; for (const u of [-3, -1, 1, 3]) for (const v of [-1.2, 0, 1.2]) if (ok && window.FBRoam.solid(world, x + tx * u - ty * v, y + ty * u + tx * v, 0.3, 0.2)) ok = false; if (!ok) continue;
        const w = net.way(me, { x, y }); if (w.pts.length < 3 && air > 60) continue; /* no way there by the streets */ const got = { x, y, d: w.d }; if (w.d >= least && w.d <= most) return got; if (!next || Math.abs(w.d - (least + most) / 2) < Math.abs(next.d - (least + most) / 2)) next = got; if (k > 60 && next) break; }
      if (next) return next; const s = world.along({ x: me.x, y: me.y }).s, far = least + rnd() * (most - least), p = place(s + far < course.length - 20 ? s + far : Math.max(20, s - far), rnd() < 0.5 ? 3.2 : -3.2); return { x: p.x, y: p.y, d: hyp(p.x - me.x, p.y - me.y) }; };
  }

  window.FBMissions = { LIST, RUNS, ALL, roamer, of: city => LIST.filter(q => q.city === city), create, placer, STILL };
})();
