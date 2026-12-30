/* City Circuit: what is felt (docs/race.md, "What you feel"). Vibration, on whatever the player is holding.
 *
 * Three ways, whichever the device has:
 *   - an Android phone: the browser can run its motor for as long as it is told to (navigator.vibrate), so a knock is long or short by how hard it
 *     was, a kerb is a run of small ones, and a gear change is a tick;
 *   - a game controller: its two motors, a heavy one and a light one;
 *   - an iPhone: Safari has no such call. The one thing that ticks there is Apple's own on/off switch, so a switch nobody sees is flipped. On
 *     iPhones up to iOS 26.4 that gives one light tap at a time; on later ones a page cannot do it by itself and nothing is felt.
 * It never gets in the way: where there is nothing to feel with, every call does nothing. The setting turns all of it off.
 *
 *   FBFeel.create({ on }) → { buzz(ms or pattern), hit(k), rough(dt, k), tick(), still(), has }     k: 0 to 1
 */
(function () {
  'use strict';
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  // the pattern for a knock: how hard decides how long, and a hard one has the shudder of the car after it
  const pattern = k => (k < 0.12 ? [Math.round(10 + k * 60)] : k < 0.45 ? [Math.round(18 + k * 70)] : [Math.round(40 + k * 75), 34, Math.round(k * 55), 30, Math.round(k * 28)]);

  function create(o = {}) {
    const on = o.on || (() => true), nav = o.nav || (typeof navigator === 'undefined' ? {} : navigator), doc = o.doc || (typeof document === 'undefined' ? null : document), clock = o.now || (() => performance.now());
    const motor = typeof nav.vibrate === 'function', apple = !motor && nav.maxTouchPoints > 0 && /iP(hone|ad|od)|Macintosh/.test(nav.userAgent || '');
    let busy = 0, last = 0, due = 0, flip = null;
    const pad = () => { for (const p of nav.getGamepads ? nav.getGamepads() : []) if (p && p.connected && p.vibrationActuator && p.vibrationActuator.playEffect) return p.vibrationActuator; return null; };
    const rumble = (ms, strong, weak) => { const p = pad(); if (p) { try { const r = p.playEffect('dual-rumble', { duration: ms, strongMagnitude: clamp(strong, 0, 1), weakMagnitude: clamp(weak, 0, 1) }); if (r && r.catch) r.catch(() => {}); } catch { /* this one cannot */ } } };
    const tap = () => { if (!apple || !doc || !doc.body || clock() - last < 70) return; last = clock();
      if (!flip) { flip = doc.createElement('label'); flip.setAttribute('aria-hidden', 'true'); flip.style.display = 'none'; const i = doc.createElement('input'); i.type = 'checkbox'; i.setAttribute('switch', ''); i.tabIndex = -1; flip.append(i); flip.addEventListener('click', e => e.stopPropagation()); doc.body.append(flip); }
      flip.click(); };
    const run = p => { try { nav.vibrate(p); } catch { /* not just now: a page has to be touched before it may */ } };
    const api = {
      has: { get phone() { return motor ? 'full' : apple ? 'tap' : ''; }, get pad() { return Boolean(pad()); } },
      buzz(p) { if (!on()) return; const list = [].concat(p), ms = list.reduce((a, b) => a + b, 0); if (motor) { run(p); busy = clock() + ms; } else tap(); rumble(Math.max(40, ms), 0.25, 0.5); },
      hit(k0) { if (!on()) return; const k = clamp(k0, 0, 1), p = pattern(k), ms = p.reduce((a, b) => a + b, 0); if (motor) { run(p); busy = clock() + ms; } else tap(); rumble(90 + k * 420, 0.2 + k * 0.8, 0.35 + k * 0.65); },
      // something that goes on: a kerb, dust, a slide, a scrape. Called every frame with how rough it is; it comes out as pulses, closer together the rougher
      rough(dt, k0) { const k = clamp(k0, 0, 1); if (!on() || k < 0.04) { due = 0; return; } due -= dt; if (due > 0) return; due = 0.15 - k * 0.08; if (clock() < busy) return; if (motor) run(Math.round(7 + k * 15)); rumble(130, k * 0.35, 0.12 + k * 0.5); },
      tick() { if (!on() || clock() < busy) return; if (motor) run(9); else tap(); rumble(45, 0, 0.45); },
      still() { if (motor) run(0); due = 0; busy = 0; } };
    return api;
  }
  window.FBFeel = { create, pattern };
})();
