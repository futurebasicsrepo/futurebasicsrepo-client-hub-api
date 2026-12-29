/* City Circuit: the crew (docs/race.md, "The story").
 *
 * Future Basics is putting a crew together. In each city with a skate run there are four locals. Each has three things to ask of whoever turns
 * up on a board; do them and they join, and hand over something of theirs to wear. Two of the four are met on the street, two run the games
 * she can hop off for. Everything asked for is something the game already knows how to measure.
 *
 * No browser in here, so the tests can play it through. What is kept between runs is small, and lives with the rest of the player's progress on
 * their device: { nia: { step: 1, on: true } }: how many things are done, and whether the next has been agreed to.
 *
 *   FBStory.CAST, FBStory.create(kept, save) → { of(city), step(id), state(id), offer(id), take(id), begin(run), ride(run, dt, events), playing(kind), game(events), jobs(), crew() }
 *   ride and game return what to tell the player: [{ who, kind: 'done' | 'join' | 'late', text }]
 */
(function () {
  'use strict';
  const CAST = [
    { id: 'nia', city: 'philadelphia', name: 'Nia', role: 'Films everything', where: 'On the Parkway by 17th', at: 110, side: -1, holds: 'camera', look: { skin: [1.5, 1.4, 1.35], hair: 0x17120f, shirt: 0xd8cfbb, shorts: 0x33363b, size: 0.88 }, gear: { kind: 'cap', name: 'Nia’s rust beanie', color: 0xc8553a },
      steps: [
        { ask: ['Hold up. You skate like you mean it.', 'I’m cutting a film about this street and I need a line. String some tricks together for me?'], task: 'Bank a combo worth 3,000', job: { kind: 'combo', n: 3000 }, done: 'Got it. That one’s in the film.' },
        { ask: ['Watched it back last night. Good, but it’s all one trick.', 'Show me some range.'], task: 'Land 3 different flips', job: { kind: 'flips', n: 3 }, done: 'Three flips, three angles. Beautiful.' },
        { ask: ['Last shot. One take, no cuts.', 'If you fall, we go again.'], task: 'Land 10 tricks without a bail', job: { kind: 'streak', n: 10 }, done: 'One take. That’s the ending.' }],
      joins: 'Future Basics needs somebody behind the camera. I’m in. Take my beanie.' },
    { id: 'sal', city: 'philadelphia', name: 'Sal', role: 'Runs the pretzel cart', where: 'On the Parkway by 18th', at: 232, side: 1, holds: 'bag', look: { skin: [0.98, 0.90, 0.86], hair: 0x6f6a64, shirt: 0x7d2f24, shorts: 0x2a2d33, size: 0.94 }, gear: { kind: 'tee', name: 'Sal’s brick tee', color: 0x7d2f24 },
      steps: [
        { ask: ['Hey, you with the wheels!', 'My guy at 20th is starving and these don’t stay warm. Can you beat the bus?'], task: 'Get the bag to 20th Street', job: { kind: 'deliver', to: 622, secs: 50 }, done: 'Still warm. You’re quicker than the bus.' },
        { ask: ['You leave marks on every rail on this street, you know that?', 'Go on, then. Give them a real polish.'], task: 'Grind 60 metres in one run', job: { kind: 'grind', n: 60 }, done: 'Shiny. The city should pay you.' },
        { ask: ['Big order. The whole Art Museum crew.', 'All the way up, and no stopping for photos.'], task: 'Get the bag to the museum end', job: { kind: 'deliver', to: 1180, secs: 112 }, done: 'They tipped. I’m keeping it.' }],
      joins: 'A crew has to eat. I’m your guy. Here, wear the shirt.' },
    { id: 'tasha', city: 'philadelphia', name: 'Tasha', role: 'Runs the court', where: 'The court by Logan Circle', game: 'hoops', look: { skin: [1.35, 1.25, 1.2], hair: 0x120e0c, shirt: 0x202226, shorts: 0x8b8e90, size: 0.95 }, gear: { kind: 'tee', name: 'Tasha’s court tee', color: 0x2a656b },
      steps: [
        { ask: ['We play to five, and nobody carries you. Get two of them yourself.'], task: 'Score 2 points yourself', job: { kind: 'mine', n: 2, game: 'hoops' }, done: 'Okay. You can stay.' },
        { ask: ['Everybody shoots. Take it to the rim and finish it.'], task: 'Dunk one', job: { kind: 'dunk', n: 1, game: 'hoops' }, done: 'They heard that at City Hall.' },
        { ask: ['Enough playing around. Win it.'], task: 'Win a game of hoops', job: { kind: 'win', n: 1, game: 'hoops' }, done: 'Court’s yours. Until tomorrow.' }],
      joins: 'You need somebody who hates losing. That’s me. Wear our colours.' },
    { id: 'dre', city: 'philadelphia', name: 'Dre', role: 'Never leaves the cage', where: 'The cage by 21st', game: 'soccer', look: { skin: [1.5, 1.4, 1.35], hair: 0x120e0c, cap: 0xc9a24a, shirt: 0x202226, shorts: 0x8b8e90, size: 0.99 }, gear: { kind: 'cap', name: 'Dre’s navy beanie', color: 0x26364f },
      steps: [
        { ask: ['You skate? We need one more. Put one away and you can come back.'], task: 'Score a goal yourself', job: { kind: 'mine', n: 1, game: 'soccer' }, done: 'Told them you could finish.' },
        { ask: ['They’ve been talking all week. I want to win this one.'], task: 'Win a match in the cage', job: { kind: 'win', n: 1, game: 'soccer' }, done: 'Quiet over there now, isn’t it.' },
        { ask: ['Win it properly this time. Don’t let them near us.'], task: 'Win by 2 goals', job: { kind: 'by', n: 2, game: 'soccer' }, done: 'That’s how you do that.' }],
      joins: 'Whatever this crew is, it needs a left foot. Count me in.' },
    { id: 'mari', city: 'san-francisco', name: 'Mari', role: 'Captain at Huntington Park', where: 'The cage on Nob Hill', game: 'soccer', look: { skin: [0.86, 0.74, 0.66], hair: 0x2b1c12, shirt: 0x202226, shorts: 0x8b8e90, size: 0.89 }, gear: { kind: 'cap', name: 'Mari’s forest beanie', color: 0x2f4a3c },
      steps: [
        { ask: ['Leave the board by the gate. We are one short. Work for it: win the ball back twice.'], task: 'Win the ball back 2 times', job: { kind: 'tackles', n: 2, game: 'soccer' }, done: 'You run. I like that.' },
        { ask: ['Now with the ball. One goal, yours.'], task: 'Score a goal yourself', job: { kind: 'mine', n: 1, game: 'soccer' }, done: 'Clean. Again tomorrow?' },
        { ask: ['Last match before the fog comes in. We win this.'], task: 'Win a match in the cage', job: { kind: 'win', n: 1, game: 'soccer' }, done: 'Best team on the hill.' }],
      joins: 'Every crew wants a captain, even if they don’t say so. Take this, it gets cold down there.' },
    { id: 'june', city: 'san-francisco', name: 'June', role: 'Photographs the hill', where: 'California Street by Mason', at: 202, side: -1, off: 11.6, holds: 'camera', look: { skin: [0.95, 0.90, 0.86], hair: 0x14110f, shirt: 0xc9a24a, shorts: 0x3a4048, size: 0.85 }, gear: { kind: 'tee', name: 'June’s mustard tee', color: 0xc9a24a },
      steps: [
        { ask: ['Careful, it drops right there. Everybody finds out the hard way.', 'I shoot the hill every evening. Give me sparks on it?'], task: 'Grind 40 metres in one run', job: { kind: 'grind', n: 40 }, done: 'The sparks came out like stars.' },
        { ask: ['I have the light for ten more minutes.', 'One long line, all the way through it.'], task: 'Bank a combo worth 6,000', job: { kind: 'combo', n: 6000 }, done: 'That’s the cover.' },
        { ask: ['I want the whole hill in one sequence.', 'No falls. I’m on my last roll.'], task: 'Land 12 tricks without a bail', job: { kind: 'streak', n: 12 }, done: 'Thirty-six frames and I kept every one.' }],
      joins: 'My pictures, your crew. Deal? This tee is lucky, by the way.' },
    { id: 'wes', city: 'san-francisco', name: 'Wes', role: 'Coffee, uphill both ways', where: 'California Street by Powell', at: 302, side: 1, off: 11.6, holds: 'bag', look: { skin: [0.90, 0.80, 0.73], hair: 0x1a1512, shirt: 0x8b8e90, shorts: 0x2f3a2c, size: 1.02 }, gear: { kind: 'tee', name: 'Wes’s slate tee', color: 0x36506b },
      steps: [
        { ask: ['Cable car’s full and I’ve got a flat white dying in my hands.', 'Chinatown, before it’s cold. Can you?'], task: 'Get the coffee to Chinatown', job: { kind: 'deliver', to: 702, secs: 37 }, done: 'Not a drop spilled? Unreal.' },
        { ask: ['My regulars have a bet on you.', 'They say you only know the one flip.'], task: 'Land 4 different flips', job: { kind: 'flips', n: 4 }, done: 'I just won eleven dollars.' },
        { ask: ['The bank wants twelve coffees. The bank is at the bottom of the hill.', 'You see where I’m going with this.'], task: 'Get the coffees down to the banks', job: { kind: 'deliver', to: 1190, secs: 90 }, done: 'Twelve for twelve. You’re hired. Kidding. Mostly.' }],
      joins: 'You need coffee and I need to get off this hill. I’m in.' },
    { id: 'theo', city: 'san-francisco', name: 'Theo', role: 'Lunch-hour jump shot', where: 'The court among the banks', game: 'hoops', look: { skin: [1.6, 1.5, 1.45], hair: 0x120e0c, shirt: 0x202226, shorts: 0x8b8e90, size: 1.05 }, gear: { kind: 'cap', name: 'Theo’s plum beanie', color: 0x5a3350 },
      steps: [
        { ask: ['Lunch run, one short. Back me up: hit one from behind the arc.'], task: 'Score from behind the arc', job: { kind: 'twos', n: 1, game: 'hoops' }, done: 'Nothing but net. Nice.' },
        { ask: ['I’ve got a meeting at one. Carry us. Three points, you.'], task: 'Score 3 points yourself', job: { kind: 'mine', n: 3, game: 'hoops' }, done: 'I’m telling the whole office.' },
        { ask: ['I cancelled the meeting. Let’s win.'], task: 'Win a game of hoops', job: { kind: 'win', n: 1, game: 'hoops' }, done: 'Worth it.' }],
      joins: 'Honestly? This beats spreadsheets. Where do I sign?' },
  ];
  const FULL = 'That’s all eight. Two cities, one crew. More cities soon.';
  const fresh = () => ({ combo: 0, grind: 0, streak: 0, flips: new Set(), mine: 0, dunk: 0, twos: 0, tackles: 0, win: 0, by: 0, from: null });
  // how far along a job is: [now, wanted]
  const far = (job, c) => [job.kind === 'flips' ? c.flips.size : c[job.kind] || 0, job.n];

  function create(kept = {}, save = () => {}) {
    const person = id => CAST.find(p => p.id === id), state = id => kept[id] || { step: 0, on: false }, joined = id => state(id).step >= 3, count = {}; let run = null, now = '', shown = null;
    const step = id => person(id).steps[state(id).step] || null, live = id => Boolean(state(id).on && step(id));
    const put = (id, s) => { kept[id] = s; save(kept); };
    function finish(p, out) { const s = step(p.id); put(p.id, { step: state(p.id).step + 1, on: false }); out.push({ who: p.name, id: p.id, kind: 'done', text: s.done, voice: 'd' + (state(p.id).step - 1) }); if (joined(p.id)) { out.push({ who: p.name, id: p.id, kind: 'join', text: p.joins, gear: p.gear, voice: 'join' }); if (CAST.every(q => joined(q.id))) out.push({ who: 'Future Basics', kind: 'full', text: FULL }); } if (shown === p.id) shown = null; }
    const api = {
      CAST, person, state, joined, step, of: city => CAST.filter(p => p.city === city), crew: () => CAST.filter(p => joined(p.id)),
      // is there something to be asked? (what was agreed to is not asked twice)
      offer: id => (step(id) && !state(id).on ? step(id) : null),
      take(id) { if (!step(id)) return; put(id, { step: state(id).step, on: true }); count[id] = fresh(); shown = id; },
      // a run begins: what is counted in one run starts again, and a bag not delivered is waiting back at the cart
      begin(r) { run = r; now = ''; shown = null; for (const p of CAST) { count[p.id] = fresh(); if (live(p.id) && step(p.id).job.kind === 'deliver') put(p.id, { step: state(p.id).step, on: false }); } },
      ride(r, dt, events, city) { const out = []; for (const p of CAST) { if (p.city !== city || p.game || !live(p.id)) continue; const c = count[p.id] ||= fresh(), job = step(p.id).job, was = far(job, c)[0];
          for (const e of events) { if (e.kind === 'banked') c.combo = Math.max(c.combo, e.total); else if (e.kind === 'bail') { c.streak = 0; c.flipping = null; } else if (e.kind === 'trick') { c.streak++; } else if (e.kind === 'flip') c.flipping = e.name; if (e.kind === 'trick' && c.flipping) { c.flips.add(c.flipping); c.flipping = null; } }
          if (r.me.mode === 'grind') { if (c.last != null) c.grind += Math.max(0, r.me.gone - c.last); c.last = r.me.gone; } else c.last = null;
          if (job.kind === 'deliver') { if (c.from == null) c.from = r.clock; const left = job.secs - (r.clock - c.from) / 1000; c.left = left; if (r.me.s >= job.to) finish(p, out); else if (left <= 0) { put(p.id, { step: state(p.id).step, on: false }); if (shown === p.id) shown = null; out.push({ who: p.name, id: p.id, kind: 'late', text: 'Too late, it’s cold. Come by on your next run.' }); } }
          else { const [v, n] = far(job, c); if (v !== was) shown = p.id; if (v >= n) finish(p, out); } } return out; },
      // a game begins (or, with nothing, is over): what is counted in one game starts again
      playing(kind) { now = kind || ''; for (const p of CAST) if (p.game) count[p.id] = fresh(); },
      game(events, city) { const out = []; for (const p of CAST) { if (p.city !== city || p.game !== now || !live(p.id)) continue; const c = count[p.id] ||= fresh(), job = step(p.id).job;
          for (const e of events) { if (e.kind === 'goal' && e.by === 0 && e.team === 0) c.mine++; else if (e.kind === 'score' && e.by === 0) { c.mine += e.pts; if (e.dunk) c.dunk++; if (e.pts === 2) c.twos++; } else if (e.kind === 'tackle' && e.by === 0) c.tackles++; else if (e.kind === 'over') { c.win = e.won ? 1 : 0; c.by = e.won ? e.score[0] - e.score[1] : 0; } }
          const [v, n] = far(job, c); if (v >= n) finish(p, out); } return out; },
      // what the player is doing for people here, the latest first: { who, task, now, of, left }
      jobs(city) { return CAST.filter(p => p.city === city && live(p.id) && (now ? p.game === now : !p.game)).sort((a, b) => (b.id === shown) - (a.id === shown)).map(p => { const job = step(p.id).job, c = count[p.id] || fresh(), [v, n] = far(job, c); return { id: p.id, who: p.name, task: step(p.id).task, now: Math.min(v, n || v), of: n, left: job.kind === 'deliver' ? c.left ?? job.secs : null, to: job.to, share: job.kind === 'deliver' ? null : Math.min(1, v / n) }; }); },
    };
    return api;
  }
  window.FBStory = { CAST, create, FULL };
})();
