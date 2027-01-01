/* City Circuit: the home screen (docs/race.md, "The home screen").
 * One full-screen page per city, and one for the skate run. Swipe between them; each plays a short film of its own shot in the game
 * (src/race/film, made by scripts/race/film.mjs), and the same film stays up while that city is built.
 *   FBHome.create(ctx) → { open(id), loading(c, words) → { step(share, words) }, clear(), wipe(then) }
 * The film is a video with a still under it: a phone saving data or power, or a person who asked for less motion, sees the still.
 */
(function () {
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const calm = () => matchMedia('(prefers-reduced-motion:reduce)').matches, saving = () => Boolean(navigator.connection && navigator.connection.saveData);
  const ICON = {
    go: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h13M12.5 5.5 19 12l-6.5 6.5"/></svg>',
    lock: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5.5" y="10.5" width="13" height="9" rx="2.2"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/></svg>',
    car: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 14.5h2.2m5.6 0h2.4m5.6 0H21v-2.2c0-.9-.6-1.6-1.5-1.8L15 9.6l-2.6-2.2a3 3 0 0 0-1.9-.7H7.6a3 3 0 0 0-2.7 1.7L3 12.4z"/><circle cx="8" cy="15" r="2.4"/><circle cx="16" cy="15" r="2.4"/></svg>',
    loud: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 9.5v5h3.2l4.3 3.6V5.9L7.7 9.5z"/><path d="M15.5 9.2a4 4 0 0 1 0 5.6M18 6.8a7.4 7.4 0 0 1 0 10.4"/></svg>',
    mute: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 9.5v5h3.2l4.3 3.6V5.9L7.7 9.5z"/><path d="m16 9.8 4.4 4.4m0-4.4L16 14.2"/></svg>',
    set: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h9m5 0h2M4 16h2m5 0h9"/><circle cx="15.5" cy="8" r="2.3"/><circle cx="8.500" cy="16" r="2.3"/></svg>',
    crew: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8.500" r="3.200"/><path d="M3 19c.5-3.400 2.900-5.200 6-5.200s5.500 1.800 6 5.200"/><path d="M15.500 5.600a3.200 3.200 0 0 1 0 5.800M17.500 14.200c2 .8 3.200 2.400 3.500 4.800"/></svg>',
    back: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14.500 5.500-6.500 6.500 6.500 6.500"/></svg>', next: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9.500 5.500 6.500 6.500-6.500 6.500"/></svg>'
  };

  function create(X) {
    const { $, root, ui, show, assets, store, buzz } = X;
    // ---------- the films, behind every screen of the menu ----------
    const reel = $('<div class="fbr-reel" aria-hidden="true"><i class="fbr-shade"></i></div>'); root.insertBefore(reel, ui);
    const shots = new Map(); let at = -1, pages = [], gone = 0;
    // the film is back on the page (it is taken off it during a run: see clear)
    const back = deep => { clearTimeout(gone); if (reel.classList.contains('gone')) { reel.classList.remove('gone'); void reel.offsetWidth; } reel.classList.remove('off'); reel.classList.toggle('deep', Boolean(deep)); };
    const keyOf = p => p && (p.reel || p.film); // one film can be up for two pages
    const cut = () => root.clientWidth < root.clientHeight ? 'up' : 'side';
    function shot(i) {
      const p = pages[i]; if (!p) return null; let s = shots.get(keyOf(p));
      if (!s) { s = { el: $(`<div class="fbr-shot ${p.kind}"><div class="fbr-lens"><img alt="" decoding="async" draggable="false"></div></div>`), video: null, cut: '' }; reel.insertBefore(s.el, reel.lastElementChild); shots.set(keyOf(p), s); }
      if (s.film !== p.film) { s.film = p.film; s.cut = ''; }
      const c = cut(); if (s.cut !== c) { s.cut = c; s.el.querySelector('img').src = `${assets}/film/${p.film}-${c}.jpg`; if (s.video) { s.video.remove(); s.video = null; } }
      return s;
    }
    const roll = i => { // the film of the page being looked at runs; the others hold still
      for (const [k, s] of shots) if (keyOf(pages[i]) !== k && s.video) s.video.pause();
      const s = shot(i); if (!s || calm() || saving()) return;
      if (!s.video) { const v = s.video = document.createElement('video'); v.muted = v.loop = v.playsInline = true; v.setAttribute('muted', ''); v.setAttribute('playsinline', ''); v.preload = 'auto'; v.src = `${assets}/film/${pages[i].film}-${s.cut}.mp4`; v.addEventListener('playing', () => v.classList.add('on'), { once: true }); s.el.firstElementChild.append(v); }
      const go = s.video.play(); if (go) go.catch(() => { /* saving power: the still stays up */ });
    };
    const lay = p => { pages.forEach((q, i) => { const d = i - p, s = Math.abs(d) < 1 ? shot(i) : shots.get(keyOf(q)); if (!s) return; const on = Math.abs(d) < 0.999; s.el.style.visibility = on ? 'visible' : 'hidden'; if (!on) return; s.el.style.transform = `translate3d(${d * 100}%,0,0)`; s.el.firstElementChild.style.transform = `translate3d(${-d * 72}%,0,0)`; }); };

    // five bars across the screen: out of the menu and into the race
    function wipe(then) {
      if (calm()) return then(); const w = $('<div class="fbr-wipe" aria-hidden="true"><i></i><i></i><i></i><i></i></div>'); root.append(w); let done = false; const mid = () => { if (!done) { done = true; then(); } };
      setTimeout(mid, 360); setTimeout(() => w.remove(), 1100);
    }

    // ---------- the pages ----------
    function build() {
      const cities = X.circuits(), n = X.ORDER.length;
      pages = X.ORDER.map((id, i) => { const c = cities.find(x => x.id === id), car = X.CARS[id]; return { id, c, car, i, film: id, kind: 'race' }; });
      // the skate runs: on a stretch of a race's own course, or on a street of their own (circuits.json, runs)
      for (const c of [...cities, ...(X.runs ? X.runs() : [])].filter(c => c.skate)) { const id = c.city ? 'skate-' + c.city : 'skate'; pages.push({ id, c, film: id, kind: 'skate', i: pages.length }); }
      // and the championship, over the film of the city it goes to next (cup.js)
      if (window.FBCup) { const F = window.FBCup, k = X.cup, id = F.ROUNDS[k && !F.done(k) ? F.round(k) : k ? F.ROUNDS.length - 1 : 0]; pages.push({ id: 'cup', c: cities.find(x => x.id === id), film: id, reel: 'cup', kind: 'cup', i: pages.length }); }
    }
    // where a city is skated: the page of its own skate run (a race page or a skate page, by the city), or -1
    const cityOf = p => (p.kind !== 'race' ? p.c.city || p.c.id : p.id), skateIn = city => pages.findIndex(p => p.kind === 'skate' && cityOf(p) === city);
    // the cities there are to skate, side by side on every skate page, so none of them is a swipe nobody knows about
    const towns = p => { const all = pages.filter(q => q.kind === 'skate'); return all.length < 2 ? '' : `<div class="fbr-towns" role="group" aria-label="Where to skate">${all.map(q => `<button data-town="${q.i}" aria-pressed="${q === p}">${esc(q.c.name)}</button>`).join('')}</div>`; };
    const path = pts => 'M' + pts.split(' ').join('L') + 'Z';
    const rise = words => words.split(' ').map((w, i) => `<span class="fbr-w"><span style="--i:${i}">${esc(w)}</span></span>`).join(' ');
    function panel(p) {
      if (p.kind === 'cup') { const F = window.FBCup, k = X.cup, n = k ? k.results.length : 0, over = F.done(k), me = k && F.table(k).find(r => r.me); return `<section class="fbr-page" data-page="cup" aria-label="The Seven City Cup"><div class="fbr-words"><p class="fbr-kick">Championship${k ? ` · Season ${k.season}` : ''}</p><h1 class="fbr-name">${rise('The Seven City Cup')}</h1>
        <p class="fbr-facts">${over ? `<span>You finished <b>${F.nth(me.pos)}</b></span><span><b>${me.points}</b> points</span>` : n ? `<span>Round <b>${n + 1} of ${F.ROUNDS.length}</b></span><span>You’re <b>${F.nth(me.pos)}</b> on <b>${me.points}</b></span>` : `<span><b>${F.ROUNDS.length}</b> rounds</span><span><b>${F.RIVALS.length}</b> rivals</span><span>Points every race</span>`}</p><button class="fbr-freely" data-standings>${over ? 'Final table' : n ? 'Standings' : 'Meet the rivals'}</button></div></section>`; }
      const w = X.wins()[p.id];
      if (p.kind === 'skate') { const best = X.skateBest(p.c.city || p.c.id); return `<section class="fbr-page" data-page="${p.id}" aria-label="Skate run, ${esc(p.c.name)}"><div class="fbr-words">${towns(p)}<p class="fbr-kick">Skate run · ${esc(p.c.name)}</p><h1 class="fbr-name">${rise('Skate ' + p.c.skate.name)}</h1>
        <p class="fbr-facts"><span>${best ? `Best <b>${best.best.toLocaleString('en-US')}</b>` : 'Flips, grinds and combos'}</span>${X.story ? (([n, all]) => `<span>${n ? `Crew <b>${n} of ${all}</b>` : `<b>${all}</b> people to meet`}</span>`)([X.story.of(p.c.city || p.c.id).filter(q => X.story.joined(q.id)).length, X.story.of(p.c.city || p.c.id).length]) : ''}<span><b>${p.c.skate.target.toLocaleString('en-US')}</b> points wins 10% off</span></p><button class="fbr-freely" data-free="${p.id}">Free skate, no clock</button></div></section>`; }
      const laps = Math.max(1, Math.round(3000 / p.c.lengthM)), line = path(X.shape(p.c));
      return `<section class="fbr-page" data-page="${p.id}" aria-label="${esc(p.c.name)}"><div class="fbr-words"><svg class="fbr-line" viewBox="0 0 100 100" aria-hidden="true"><path class="u" d="${line}"/><path class="d" pathLength="1" d="${line}"/><circle r="4.200"><animateMotion dur="7s" repeatCount="indefinite" path="${line}"/></circle></svg>
        <p class="fbr-kick">Round ${p.i + 1} of ${X.ORDER.length} · ${esc(p.c.country)}</p><h1 class="fbr-name">${rise(p.c.name)}</h1>
        <p class="fbr-facts"><span>${(p.c.lengthM / 1000).toFixed(1)} km${laps > 1 ? ` · ${laps} laps` : ''}</span>${w ? `<span>Best <b>${X.fmt(w.bestMs)}</b> · P${w.pos}</span>` : `<span style="--tint:#${p.car.color.toString(16).padStart(6, '0')}"><i></i>Podium unlocks <b>${esc(p.car.name)}</b></span>`}</p>${skateIn(p.id) >= 0 ? `<button class="fbr-freely" data-town="${skateIn(p.id)}">Skate ${esc(p.c.name)}</button>` : ''}</div></section>`;
    }
    // what a win is worth, in one line, for where this player is
    function worth() {
      const n = X.ORDER.filter(X.won).length, best = X.reward();
      if (best) return `<button class="fbr-code1" data-reward><b>${best.percent}% off</b><span>${esc(best.code)}</span></button>`;
      if (n && !X.signedIn()) return `<a class="fbr-claim" data-signin href="${esc(X.signInUrl || '#')}">Sign in to claim your <b>${n === X.ORDER.length ? 20 : 10}% off</b></a>`;
      return `<p class="fbr-worth">First podium wins <b>10% off</b>. All seven, <b>20%</b>.${X.signedIn() ? '' : ` <a data-signin href="${esc(X.signInUrl || '#')}">Sign in</a>`}</p>`;
    }

    function open(id, said) { // said: something the player should know, shown for a while at the top
      X.stop(); build(); const next = pages.findIndex(p => p.kind === 'race' && X.open(p.id) && !X.won(p.id)); let start = pages.findIndex(p => p.id === id); if (start < 0) start = Math.max(0, next);
      back(false);
      const el = show($(`<section class="fbr-screen fbr-home"><div class="fbr-pages">${pages.map(panel).join('')}</div>
        <header class="fbr-head">${X.shop ? `<a class="fbr-brand" href="${X.shop}/" aria-label="City Circuit. Back to the Future Basics shop"><span><i>‹</i> Future Basics</span>City Circuit</a>` : '<p class="fbr-brand"><span>Future Basics</span>City Circuit</p>'}${pages.length > X.ORDER.length ? '<div class="fbr-modes" role="tablist"><button role="tab" data-mode="race">Race</button><button role="tab" data-mode="skate">Skate</button>' + (window.FBCup ? '<button role="tab" data-mode="cup">Cup</button>' : '') + '<i></i></div>' : ''}<div class="fbr-tools"><button data-sound></button><button data-settings aria-label="Settings">${ICON.set}</button></div></header>
        <button class="fbr-nudge l" data-prev aria-label="Previous city">${ICON.back}</button><button class="fbr-nudge r" data-forward aria-label="Next city">${ICON.next}</button>
        <footer class="fbr-dock"><div class="fbr-acts"><button class="fbr-play" data-play><span data-words></span>${ICON.go}</button><button class="fbr-shed" data-garage aria-label="Garage, ${X.fleet.filter(X.owned).length} of ${X.fleet.length} vehicles">${ICON.car}<span>${X.fleet.filter(X.owned).length}/${X.fleet.length}</span></button></div>
          <nav class="fbr-ticks" aria-label="Cities">${pages.map((p, i) => `<button data-to="${i}" class="${p.kind === 'race' && X.won(p.id) ? 'won' : ''} ${p.kind}" aria-label="${esc(p.kind === 'cup' ? 'The Seven City Cup' : p.kind === 'skate' ? 'Skate run, ' + p.c.name : p.c.name + (X.won(p.id) ? ', won' : X.open(p.id) ? '' : ', locked'))}"><i></i></button>`).join('')}</nav>
          <div class="fbr-line1">${worth()}</div><p class="fbr-credit">Map data © OpenStreetMap contributors, USGS, IGN${X.google ? ', Google' : ''}</p></footer></section>`));
      const q = s => el.querySelector(s), all = s => [...el.querySelectorAll(s)], rail = q('.fbr-pages'), dock = q('.fbr-dock'), play = q('[data-play]'), words = q('[data-words]');
      const width = () => rail.clientWidth || 1, to = (i, jump) => rail.scrollTo({ left: clamp(i, 0, pages.length - 1) * width(), behavior: jump || calm() ? 'instant' : 'smooth' });
      let last = 'race' === pages[start].kind ? start : Math.max(0, next);
      // the Skate tab opens the city the player is looking at if it has a run, or else the one they skated last: never simply the first
      let lastSkate = pages.findIndex(p => p.kind === 'skate' && p.id === store.get('fbrace.skated', '')); if (lastSkate < 0) lastSkate = pages.findIndex(p => p.kind === 'skate');
      const land = i => { // a page has come to rest
        if (i === at && el.dataset.up) return; at = i; el.dataset.up = '1'; const p = pages[i], can = p.kind !== 'race' || X.open(p.id); if (p.kind === 'race') { last = i; const s = skateIn(p.id); if (s >= 0) lastSkate = s; } else if (p.kind === 'skate') { lastSkate = i; store.set('fbrace.skated', p.id); }
        all('.fbr-page').forEach((x, k) => x.classList.toggle('on', k === i)); all('[data-to]').forEach((x, k) => { x.classList.toggle('on', k === i); if (k === i) x.setAttribute('aria-current', 'true'); else x.removeAttribute('aria-current'); });
        const m = q('.fbr-modes'); if (m) { m.classList.toggle('two', p.kind === 'skate'); m.classList.toggle('three', p.kind === 'cup'); m.querySelectorAll('button').forEach(b => b.setAttribute('aria-selected', String(b.dataset.mode === p.kind))); }
        play.classList.toggle('shut', !can); play.classList.remove('in'); void play.offsetWidth; play.classList.add('in'); play.lastElementChild.outerHTML = can ? ICON.go : ICON.lock;
        words.textContent = p.kind === 'cup' ? (window.FBCup.done(X.cup) ? 'New season' : X.cup && X.cup.results.length ? 'Race ' + p.c.name : 'Start the cup') : p.kind === 'skate' ? 'Skate' : can ? (X.won(p.id) ? 'Race again' : 'Race') : `Win ${pages[i - 1].c.name} first`;
        q('[data-prev]').disabled = i === 0; q('[data-forward]').disabled = i === pages.length - 1; roll(i); shot(i + 1); shot(i - 1); lay(i);
        const shed = q('.fbr-shed'), t = p.kind === 'skate' && X.story; if (shed) { const n = t ? t.crew().length : X.fleet.filter(X.owned).length, all8 = t ? t.CAST.length : X.fleet.length; shed.innerHTML = `${t ? ICON.crew : ICON.car}<span>${n}/${all8}</span>`; shed.setAttribute('aria-label', t ? `Crew, ${n} of ${all8} people` : `Garage, ${n} of ${all8} vehicles`); shed.dataset.go = t ? 'crew' : 'garage'; }
      };
      let rest = 0; rail.addEventListener('scroll', () => { const p = rail.scrollLeft / width(); lay(p); clearTimeout(rest); const near = Math.round(p); if (Math.abs(p - near) < 0.02) { if (near !== at) { buzz(8); land(near); } } else rest = setTimeout(() => { const k = Math.round(rail.scrollLeft / width()); if (k !== at) land(k); }, 140); }, { passive: true });
      const fit = () => { if (!el.isConnected) return removeEventListener('resize', fit); el.style.setProperty('--dock', dock.offsetHeight + 'px'); for (const s of shots.values()) s.fresh = false; rail.scrollTo({ left: at * width(), behavior: 'instant' }); shot(at); roll(at); lay(at); };
      at = -1; el.style.setProperty('--dock', dock.offsetHeight + 'px'); rail.scrollTo({ left: start * width(), behavior: 'instant' }); land(start); addEventListener('resize', fit);
      if (said) { const p = $('<p class="fbr-said" role="status"></p>'); p.textContent = said; el.append(p); setTimeout(() => p.classList.add('off'), 9000); setTimeout(() => p.remove(), 9600); }
      // the presses
      play.onclick = () => { const k = clamp(Math.round(rail.scrollLeft / width()), 0, pages.length - 1); if (k !== at) land(k); /* pressed before the swipe had settled: the page under the thumb, not the one before it */ const p = pages[at]; if (p.kind === 'race' && !X.open(p.id)) { buzz(20); return to(Math.max(0, next)); } buzz([12, 40, 24]); play.disabled = true; wipe(() => p.kind === 'cup' ? X.cupRace() : p.kind === 'skate' ? X.skate(p.c) : X.race(p.c)); };
      { const b = q('[data-standings]'); if (b) b.onclick = () => { buzz(8); standings(); }; }
      all('[data-free]').forEach(b => { b.onclick = () => { const p = pages.find(x => x.id === b.dataset.free); buzz([12, 40, 24]); b.disabled = true; wipe(() => X.skate(p.c, { free: true })); }; });
      all('[data-town]').forEach(b => { b.onclick = () => { buzz(8); to(+b.dataset.town, true); }; });
      q('[data-garage]').onclick = () => (q('.fbr-shed').dataset.go === 'crew' ? crew() : garage()); all('[data-to]').forEach(b => { b.onclick = () => to(+b.dataset.to, Math.abs(+b.dataset.to - at) > 1); });
      q('[data-prev]').onclick = () => to(at - 1); q('[data-forward]').onclick = () => to(at + 1); all('[data-mode]').forEach(b => { b.onclick = () => to(b.dataset.mode === 'cup' ? pages.findIndex(p => p.kind === 'cup') : b.dataset.mode === 'skate' ? lastSkate : last, true); });
      const rw = q('[data-reward]'); if (rw) rw.onclick = () => X.openReward();
      const sb = q('[data-sound]'), paint = () => { sb.innerHTML = X.sound() ? ICON.loud : ICON.mute; sb.setAttribute('aria-label', X.sound() ? 'Sound on' : 'Sound off'); sb.setAttribute('aria-pressed', String(X.sound())); }; sb.onclick = () => { X.setSound(!X.sound()); buzz(8); paint(); }; paint();
      q('[data-settings]').onclick = () => settings(el);
      const key = e => { if (!el.isConnected) return removeEventListener('keydown', key); if (el.querySelector('.fbr-sheet')) return; if (e.key === 'ArrowRight') to(at + 1); else if (e.key === 'ArrowLeft') to(at - 1); else if (e.key === 'Enter' && !(e.target.closest && e.target.closest('button,a'))) play.click(); }; addEventListener('keydown', key);
    }

    // ---------- the championship's table (cup.js). fresh: straight from a race, so the points go up as they are watched ----------
    function standings(fresh) { const F = window.FBCup; build(); at = pages.findIndex(p => p.kind === 'cup'); roll(at); lay(at); behind(); F.open(X, X.cup || F.fresh(), { fresh, back: () => open('cup'), go: () => wipe(() => X.cupRace()) }); }
    // ---------- the garage is a room of its own (garage.js) ----------
    function garage() { behind(); const was = pages[at] && pages[at].id; if (!window.FBGarage) return open(was); window.FBGarage.open(X, { back: to => open(to || was) }); }

    // ---------- the crew: everybody there is to meet, how far along things are with them, and what they have given to wear ----------
    function crew() {
      const t = X.story; if (!t) return; behind(); const names = { philadelphia: 'Philadelphia', 'san-francisco': 'San Francisco' }, was = pages[at] && pages[at].id, el = show($(`<section class="fbr-screen fbr-garage fbr-crew"><header class="fbr-bar"><button class="fbr-back" data-back aria-label="Back">${ICON.back}</button><h2>Crew</h2><p>${t.crew().length} of ${t.CAST.length}</p></header><div class="fbr-people"></div></section>`)), list = el.querySelector('.fbr-people');
      const paint = () => { list.innerHTML = ''; const on = X.gear(); if (!t.crew().length) list.append($(`<p class="fbr-lead">Future Basics is putting a crew together. Skate a city, find the yellow pins, and do what people ask. Three jobs each and they’re in.</p>`));
        for (const city of [...new Set(t.CAST.map(p => p.city))]) { const box = $(`<section><h3>${esc(names[city] || city)}</h3><div class="fbr-cards"></div></section>`), into = box.lastElementChild; list.append(box);
          // what the crew rang up about there (missions.js), and what the last of them gave
          { const kept = X.missions ? X.missions() : {}, all = window.FBMissions ? window.FBMissions.of(city) : []; if (all.length) { const rows = $(`<div class="fbr-tasks"><h4>Missions <span>${all.filter(m => kept[m.id]).length} of ${all.length}</span></h4></div>`); box.append(rows); let open = true; for (const m of all) { const did = Boolean(kept[m.id]), wearing = m.gear && on[m.gear.kind] === 'm:' + m.id, r = $(`<p class="${did ? 'did' : ''}"><i></i><b>${esc(m.name)}</b><span>${did ? esc(t.person(m.from).name) : open ? 'Next. ' + esc(t.person(m.from).name) + ' rings in a free skate' : 'Later'}</span></p>`); if (!did) open = false; rows.append(r); if (did && m.gear) { const w = $(`<button class="fbr-wear" aria-pressed="${wearing}" style="--c:#${m.gear.color.toString(16).padStart(6, '0')}"><i></i><span>${wearing ? 'Wearing' : 'Wear'} ${esc(m.gear.name)}</span></button>`); w.onclick = () => { buzz(10); X.setGear(m.gear.kind, wearing ? null : 'm:' + m.id); const y = el.scrollTop; paint(); el.scrollTop = y; }; rows.append(w); } } } }
          t.of(city).forEach((p, i) => { const s = t.state(p.id), inn = t.joined(p.id), step = t.step(p.id), met = s.step > 0 || s.on, wearing = on[p.gear.kind] === p.id, hex = '#' + p.gear.color.toString(16).padStart(6, '0');
            const card = $(`<article class="fbr-mate ${inn ? 'in' : met ? 'met' : ''}" style="--i:${i}"><img src="${assets}/film/crew-${p.id}.jpg" alt="" loading="lazy" decoding="async"><div><p class="dots" role="img" aria-label="${s.step} of 3 jobs done">${[0, 1, 2].map(k => `<i class="${k < s.step ? 'on' : ''}"></i>`).join('')}</p><h4>${esc(p.name)}</h4><p class="r">${esc(p.role)}</p>
              ${inn ? `<button class="fbr-wear" aria-pressed="${wearing}" style="--c:${hex}"><i></i><span>${wearing ? 'Wearing' : 'Wear'} ${esc(p.gear.name)}</span></button>` : `<p class="t">${s.on ? `<b>${esc(step.task)}</b>` : met ? 'Has something new for you' : esc(p.where)}</p>`}</div></article>`); into.append(card);
            const w = card.querySelector('.fbr-wear'); if (w) w.onclick = () => { buzz(10); X.setGear(p.gear.kind, wearing ? null : p.id); const y = el.scrollTop; paint(); el.scrollTop = y; const again = [...list.querySelectorAll('.fbr-mate')].find(c => c.querySelector('h4').textContent === p.name); if (again) again.querySelector('.fbr-wear').focus({ preventScroll: true }); }; }); } };
      paint(); el.querySelector('[data-back]').onclick = () => open(was);
    }

    // ---------- the settings, in a sheet ----------
    function settings(el) {
      const seg = (name, value, list) => `<div class="fbr-seg" data-seg="${name}">${list.map(([v, t]) => `<button data-v="${v}" aria-pressed="${String(v) === String(value)}">${t}</button>`).join('')}</div>`;
      const s = $(`<div class="fbr-sheet" role="dialog" aria-modal="true" aria-label="Settings"><button class="fbr-scrim" data-close aria-label="Close"></button><div class="fbr-card"><i class="fbr-grab"></i><h2>Settings</h2>
        <div class="fbr-set" data-steer><div><b>Steering</b><span>Assisted follows the road for you</span></div>${seg('steer', store.get('fbrace.steer', 'manual'), [['manual', 'Manual'], ['assist', 'Assisted']])}</div>
        <div class="fbr-set" data-brake><div><b>Braking aid</b><span>Slows the car for corners</span></div>${seg('brake', store.get('fbrace.brake', true) !== false, [[true, 'On'], [false, 'Off']])}</div>
        <div class="fbr-set wide" data-damage><div><b>Damage</b><span>Full also slows a bent car a little</span></div>${seg('damage', store.get('fbrace.damage', 'full'), [['full', 'Full'], ['looks', 'Looks only'], ['off', 'Off']])}</div>
        <div class="fbr-set" data-feel><div><b>Vibration</b><span>${X.feel && X.feel().has.phone === 'full' ? 'Knocks, kerbs and gear changes' : X.feel && X.feel().has.phone === 'tap' ? 'Light taps, where your iPhone allows it' : 'On a phone or a game controller'}</span></div>${seg('feel', store.get('fbrace.feel', true) !== false, [[true, 'On'], [false, 'Off']])}</div>
        <div class="fbr-set wide" data-sky><div><b>Weather</b><span>Random changes it every race</span></div>${seg('sky', store.get('fbrace.sky', 'random'), Object.entries(X.SKIES))}</div>
        ${window.FBRadio ? `<div class="fbr-set wide" data-radio><div><b>Radio</b><span>Public domain music, 1907 to now</span></div>${seg('radio', store.get('fbrace.radio', window.FBRadio.STATIONS[0].id), [...window.FBRadio.STATIONS.map(x => [x.id, x.name]), ['off', 'Off']])}</div>` : ''}
        <button class="fbr-done" data-close>Done</button></div></div>`);
      el.append(s); requestAnimationFrame(() => requestAnimationFrame(() => s.classList.add('in'))); const was = document.activeElement;
      const shut = () => { s.classList.remove('in'); removeEventListener('keydown', esc1); setTimeout(() => s.remove(), 360); if (was && was.focus) was.focus({ preventScroll: true }); }, esc1 = e => { if (e.key === 'Escape') shut(); }; addEventListener('keydown', esc1);
      s.querySelectorAll('[data-close]').forEach(b => { b.onclick = shut; }); s.querySelector('.fbr-done').focus({ preventScroll: true });
      s.querySelectorAll('[data-seg]').forEach(g => g.addEventListener('click', e => { const b = e.target.closest('[data-v]'); if (!b) return; const k = g.dataset.seg, v = b.dataset.v; store.set('fbrace.' + k, k === 'brake' || k === 'feel' ? v === 'true' : v); buzz(k === 'feel' ? [20, 40, 30] : 8); g.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', String(x === b))); }));
    }

    // ---------- while a city is built ----------
    function loading(c, kind) {
      const i = pages.findIndex(p => kind === 'skate' ? p.kind === 'skate' && p.c.id === c.id : p.kind === 'race' && p.id === c.id); back(true); if (i >= 0) { at = i; roll(i); lay(i); }
      const el = show($(`<section class="fbr-screen fbr-load over" role="status"><p class="fbr-kick">${kind === 'skate' ? 'Skate run' : 'Building the city'}</p><h2 class="fbr-name">${rise(kind === 'skate' ? 'Skate ' + c.skate.name : c.name)}</h2><p class="fbr-bar1"><i></i></p><p class="fbr-step"></p></section>`));
      const bar = el.querySelector('.fbr-bar1 i'), say = el.querySelector('.fbr-step'); el.classList.add('on'); const api = { step(v, t) { bar.style.transform = `scaleX(${clamp(v, 0, 1)})`; if (t) say.textContent = t; return new Promise(ok => requestAnimationFrame(() => setTimeout(ok, 0))); } }; api.step(0.06, 'Starting the engine'); return api;
    }
    /* The race has begun: the film fades off it, and is then taken off the page. Left there unseen, its still and its film lay under the
     * controls, where a long press on Gas found the still and opened the browser's "Save image" menu; and a phone kept the film ready to play. */
    function clear() { reel.classList.add('off'); for (const s of shots.values()) if (s.video) s.video.pause(); clearTimeout(gone);
      gone = setTimeout(() => { if (!reel.classList.contains('off')) return; reel.classList.add('gone'); for (const s of shots.values()) if (s.video) { const v = s.video; s.video = null; try { v.removeAttribute('src'); v.load(); } catch { /* it is going anyway */ } v.remove(); } }, 700); }
    // the film, darker, behind a screen of the menu
    const behind = () => back(true);
    return { open, garage, crew, standings, loading, clear, wipe, get at() { return pages[at] ? pages[at].id : null; } };
  }
  window.FBHome = { create };
})();
