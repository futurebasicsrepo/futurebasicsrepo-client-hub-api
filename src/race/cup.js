/* City Circuit: the Seven City Cup (docs/race.md, "The championship").
 *
 * All seven cities in order, one race each, against the same five drivers, with points after every race and a table at the end. A round counts when the
 * player crosses the line, wherever they finish; leaving a race part way leaves the round to be raced. It is kept on the device (prog.cup in game.js).
 * It gives no discount of its own: a podium in it is a podium like any other, and the codes stay as they were.
 *
 * The rules have no browser in them, so the tests can run whole seasons. `open` is the table, as it is shown.
 *
 *   FBCup.fresh(season) → a season about to begin      FBCup.load(anything) → the season kept, put right, or null
 *   FBCup.table(cup, upTo) → [{ id, points, results, … }, …], the leader first      FBCup.record(cup, [id, …]) after a race, the winner first
 *   FBCup.field(cup) → { slot, pace, paint }: who starts where, and how quick each is that day (makeGrid in game.js)
 */
(function () {
  'use strict';
  const ROUNDS = ['philadelphia', 'san-francisco', 'las-vegas', 'paris', 'tokyo', 'hong-kong', 'london'], POINTS = [25, 18, 15, 12, 10, 8], ME = 'me';
  // The five, in the cars their teams paint (LIVERIES in cars.js, in the same order). All made up. pace: how much of the line's speed they hold. home: the
  // city each of them is best in. ahead and behind: what they say when they have beaten the player, and when they have been beaten.
  const RIVALS = [
    { id: 'ines', name: 'Ines Marlo', team: 'Tessaro', no: 14, base: 0x0d5c63, two: 0xf2a541, pace: 1.0, home: 'paris', ahead: 'You were close. Closer next time, maybe.', behind: 'Clean pass. I did not enjoy it.' },
    { id: 'kofi', name: 'Kofi Brandt', team: 'Ondavar', no: 27, base: 0xe8e6df, two: 0x1c3fae, pace: 0.988, home: 'london', ahead: 'I could hear you the whole way round.', behind: 'All right. That one was yours.' },
    { id: 'yuki', name: 'Yuki Sand', team: 'Quillon', no: 8, base: 0x15171c, two: 0xb8f03a, pace: 0.977, home: 'tokyo', ahead: 'You brake too early. Do keep doing it.', behind: 'You found some speed. Where was it hiding?' },
    { id: 'dario', name: 'Dario Finch', team: 'Moorhen', no: 33, base: 0xf08a1d, two: 0x20242e, pace: 0.963, home: 'las-vegas', ahead: 'Ha! Drinks are on you.', behind: 'I had the better line. You had the better car.' },
    { id: 'petra', name: 'Petra Vale', team: 'Halcyn', no: 62, base: 0x2b4fd8, two: 0xf6f6f2, pace: 0.948, home: 'hong-kong', ahead: 'Nobody expects me. That helps.', behind: 'Good race. See you at the next one.' },
  ], IDS = [ME, ...RIVALS.map(r => r.id)], who = id => RIVALS.find(r => r.id === id) || { id: ME, name: 'You', team: 'Future Basics', no: 1, base: 0xc1121f, two: 0xf4efe4 };

  // ---------- the rules ----------
  const fresh = (season = 1) => ({ season, results: [] }), done = cup => Boolean(cup) && cup.results.length >= ROUNDS.length, round = cup => Math.min(cup.results.length, ROUNDS.length - 1);
  // what was kept, if it makes sense: each race has all six in it, once
  function load(x) { if (!x || typeof x !== 'object' || !Array.isArray(x.results)) return null; const ok = []; for (const r of x.results.slice(0, ROUNDS.length)) { if (!Array.isArray(r) || r.length !== IDS.length || IDS.some(id => !r.includes(id))) break; ok.push(r.slice()); } return { season: Math.max(1, Math.floor(Number(x.season)) || 1), results: ok }; }
  function record(cup, order) { if (done(cup)) return cup; if (order.length !== IDS.length || IDS.some(id => !order.includes(id))) throw new Error('a result has all six in it'); cup.results.push(order.slice()); return cup; }
  // Level on points, whoever has more wins is ahead, then more second places, and so on; then whoever finished higher last time out
  function table(cup, upTo = cup.results.length) { const R = cup.results.slice(0, upTo), rows = IDS.map(id => { const results = R.map(r => r.indexOf(id) + 1); return { ...who(id), id, me: id === ME, results, points: results.reduce((a, p) => a + POINTS[p - 1], 0), gained: results.length ? POINTS[results.at(-1) - 1] : 0 }; }), many = (row, p) => row.results.filter(x => x === p).length;
    return rows.sort((a, b) => { if (b.points !== a.points) return b.points - a.points; for (let p = 1; p <= IDS.length; p++) { const d = many(b, p) - many(a, p); if (d) return d; } return (a.results.at(-1) || 9) - (b.results.at(-1) || 9) || (R.length ? 0 : IDS.indexOf(a.id) - IDS.indexOf(b.id)); }).map((row, i) => ({ ...row, pos: i + 1 })); }
  const noise = (a, b) => { const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return x - Math.floor(x); };
  // Who starts where: the player last in the first race, then the table turned over, the leader at the back. Everybody has better days and worse ones, and is
  // at their best at home; and each season is a little quicker than the one before, up to the fourth.
  function field(cup) { const n = round(cup), t = table(cup, n), order = n ? t.map(r => r.id).reverse() : [...RIVALS.map(r => r.id), ME], slot = {}, pace = {}, paint = {}; order.forEach((id, i) => { slot[id] = i; });
    RIVALS.forEach((r, i) => { pace[r.id] = r.pace + (r.home === ROUNDS[n] ? 0.014 : 0) + (noise(n + 1, i + cup.season * 7) - 0.5) * 0.022 + Math.min(3, cup.season - 1) * 0.006; paint[r.id] = r.base; }); return { slot, pace, paint }; }
  const nth = n => n + (['th', 'st', 'nd', 'rd'][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] || 'th');
  // where the player stands, in a sentence
  function said(cup) { const t = table(cup), me = t.find(r => r.me), left = ROUNDS.length - cup.results.length; if (!cup.results.length) return ''; if (!left) return me.pos === 1 ? 'You are the champion.' : `You finish ${nth(me.pos)}. ${t[0].name} takes the cup.`;
    if (me.pos === 1) { const d = me.points - t[1].points; return d ? `You lead ${t[1].name} by ${d} point${d === 1 ? '' : 's'}.` : `You lead, level on points with ${t[1].name}.`; } const up = t[me.pos - 2], d = up.points - me.points; return d ? `You are ${nth(me.pos)}, ${d} point${d === 1 ? '' : 's'} behind ${up.name}.` : `You are ${nth(me.pos)}, level on points with ${up.name}.`; }
  // what the driver next to the player in the result has to say
  function word(order) { const at = order.indexOf(ME), id = at > 0 ? order[at - 1] : order[1], r = who(id); return { ...r, line: at > 0 ? r.ahead : r.behind }; }

  // ---------- as it is shown ----------
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])), css = c => '#' + (c >>> 0).toString(16).padStart(6, '0').slice(-6);
  const helmet = r => `<svg class="fbr-lid" viewBox="0 0 64 64" aria-hidden="true"><path d="M8 35C8 18 20 8 35 8c14 0 22 10 22 23 0 4-.6 7-1.600 9.500L40 42l-3 13H19C12 55 8 46 8 35z" fill="${css(r.base)}"/><path d="M12 23C17 13 25 8 35 8c5 0 9 1.300 12.500 3.500C33 12 21 17 12 23z" fill="${css(r.two)}"/><path d="M9 40c6 3 14 4.500 29 3.600L37 55H19c-5.500 0-9-6.500-10-15z" fill="rgba(0,0,0,.28)"/><path d="M33 24c8-1.500 16-1.400 23.200.2 1 4.800.9 9.600-.5 14L36 39.500c-4-3-5-11-3-15.500z" fill="#0c0d10"/><path d="M36 27c6-1.100 12-1 17.500 0 .3 1.600.4 3 .3 4.600C48 30.500 42 30.700 36.500 32z" fill="rgba(255,255,255,.34)"/></svg>`;
  const calm = () => { try { return matchMedia('(prefers-reduced-motion:reduce)').matches; } catch { return true; } };
  // o.fresh: a race has just been run, so the points go up and the rows change places as they are watched. o.go: the button's press, o.back: out of here
  function open(X, cup, o) {
    const { $, show, buzz } = X, n = cup.results.length, over = done(cup), now = table(cup), was = n ? table(cup, n - 1) : now, moving = Boolean(o.fresh && n && !calm()), name = id => { const c = X.circuits().find(x => x.id === id); return c ? c.name : id; }, me = now.find(r => r.me), won = over && me.pos === 1;
    const order = moving ? was : now, before = id => was.find(r => r.id === id);
    const el = show($(`<section class="fbr-screen fbr-garage fbr-cup${over ? ' over' : ''}"><header class="fbr-bar"><button class="fbr-back" data-back aria-label="Back"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14.500 5.500-6.500 6.500 6.500 6.500"/></svg></button><h2>${over ? 'Final table' : n ? 'Standings' : 'The grid'}</h2><p>${over ? 'Season ' + cup.season : n ? `After ${n} of ${ROUNDS.length}` : 'Season ' + cup.season}</p></header><div class="fbr-cupin">
      ${over ? `<div class="fbr-steps" aria-hidden="true">${[1, 0, 2].map(i => `<div class="p${i + 1}" style="--c:${css(now[i].base)}">${helmet(now[i])}<b>${esc(now[i].me ? 'You' : now[i].name.split(' ')[0])}</b><i>${i + 1}</i></div>`).join('')}</div><h1 class="fbr-crown">${won ? 'Champion' : nth(me.pos) + ' in the cup'}</h1>` : ''}
      <p class="fbr-lead">${n ? esc(said(cup)) + (won ? ' The champion’s gold paint is in the garage.' : '') : 'Seven cities in a row, the same five drivers every time. Points go to all six: 25, 18, 15, 12, 10 and 8. From the second race the leader starts last.'}</p>
      <ol class="fbr-table">${order.map((r, i) => `<li data-id="${r.id}" class="${r.me ? 'me' : ''}" style="--c:${css(r.base)};--i:${i}"><span class="n">${n ? i + 1 : ''}</span>${helmet(r)}<span class="w"><b>${esc(r.name)}</b><small>${esc(r.team)}${!r.me && !n ? ' · best in ' + esc(name(r.home)) : ''}</small></span><span class="g">${moving ? '+' + now.find(x => x.id === r.id).gained : ''}</span><span class="t">${n ? (moving ? before(r.id).points : r.points) : ''}</span></li>`).join('')}</ol>
      <h3>Rounds</h3><ol class="fbr-rounds">${ROUNDS.map((id, i) => { const p = me.results[i]; return `<li class="${p ? 'ran' : i === n ? 'next' : ''}${p && p <= 3 ? ' pod' : ''}"><b>${p ? 'P' + p : i + 1}</b><span>${esc(name(id))}</span></li>`; }).join('')}</ol></div>
      <footer class="fbr-cupgo"><button class="fbr-play" data-go><span>${over ? 'Start season ' + (cup.season + 1) : n ? 'Race ' + esc(name(ROUNDS[n])) : 'Start in ' + esc(name(ROUNDS[0]))}</span></button></footer></section>`));
    el.querySelector('[data-back]').onclick = () => o.back(); el.querySelector('[data-go]').onclick = e => { e.currentTarget.disabled = true; buzz([12, 40, 24]); o.go(); };
    if (moving) { const list = el.querySelector('.fbr-table'), rows = [...list.children], T0 = performance.now() + 900, LONG = 900; const count = t => { if (!el.isConnected) return; const k = Math.max(0, Math.min(1, (t - T0) / LONG)); for (const li of rows) { const a = before(li.dataset.id).points, b = now.find(r => r.id === li.dataset.id).points; li.querySelector('.t').textContent = Math.round(a + (b - a) * k); } if (k < 1) requestAnimationFrame(count); else change(); };
      // the rows slide from the places they had to the places they have now
      const change = () => { const tops = new Map(rows.map(li => [li, li.getBoundingClientRect().top])); now.forEach((r, i) => { const li = rows.find(x => x.dataset.id === r.id), from = was.findIndex(x => x.id === r.id); li.querySelector('.n').textContent = i + 1; li.classList.toggle('up', i < from && n > 1); li.classList.toggle('down', i > from && n > 1); list.append(li); }); for (const li of rows) { const d = tops.get(li) - li.getBoundingClientRect().top; if (!d) continue; li.style.transition = 'none'; li.style.transform = `translateY(${d}px)`; void li.offsetHeight; li.style.transition = ''; li.style.transform = ''; } buzz(18); };
      requestAnimationFrame(count); }
    return el;
  }

  // ---------- a name over the car ahead ----------
  // The nearest rival in front of the player carries their name, while it is close enough to matter. tag.tick(cars, player, showing)
  function tag(T, scene) { const made = new Map(), mat = new T.SpriteMaterial({ transparent: true, depthWrite: false, fog: false, toneMapped: false, opacity: 0 }), s = new T.Sprite(mat); s.renderOrder = 40; s.visible = false; scene.add(s); let on = null, show = 0;
    const face = r => { if (made.has(r.id)) return made.get(r.id); const c = document.createElement('canvas'); c.width = 400; c.height = 96; const g = c.getContext('2d'); g.font = '600 48px "Space Grotesk",Arial,sans-serif'; const w = Math.min(398, g.measureText(r.name).width + 74), x = (400 - w) / 2; g.fillStyle = 'rgba(14,15,18,.78)'; g.beginPath(); if (g.roundRect) g.roundRect(x, 8, w, 80, 22); else g.rect(x, 8, w, 80); g.fill(); g.fillStyle = css(r.base); g.fillRect(x + 20, 28, 12, 40); g.fillStyle = css(r.two); g.fillRect(x + 32, 28, 5, 40); g.fillStyle = '#fff'; g.textBaseline = 'middle'; g.fillText(r.name, x + 52, 50, 330); const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; made.set(r.id, t); return t; };
    return { tick(dt, cars, me, showing) { let best = null, far = 75; if (showing) for (const k of cars) { if (k.me || !k.who || k.done || k.prog < me.prog) continue; const d = Math.hypot(k.x - me.x, k.y - me.y), f = (k.x - me.x) * Math.cos(me.h) + (k.y - me.y) * Math.sin(me.h); if (f > 5 && d < far) { far = d; best = k; } }
      if (best !== on && (show <= 0.02 || !on)) { on = best; if (on) { mat.map = face(on.who); mat.needsUpdate = true; } } show = Math.max(0, Math.min(1, show + (on && on === best ? dt * 5 : -dt * 7))); if (on && show > 0.01) { const d = Math.hypot(on.x - me.x, on.y - me.y), k = 2.7 + d * 0.33; /* much the same size on the screen near and far */ s.scale.set(k, k * 0.24, 1); s.position.set(on.x, on.y, 1.6 + k * 0.17); } mat.opacity = show; s.visible = show > 0.01; }, get on() { return show > 0.5 && on ? on.who.id : null; } }; }

  window.FBCup = { ROUNDS, POINTS, RIVALS, ME, who, fresh, load, done, round, record, table, field, said, word, nth, helmet, open, tag };
})();
