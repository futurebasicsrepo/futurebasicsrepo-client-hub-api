/* City Circuit: the skate run's controls (docs/race.md, "The controls").
 *
 * A stick under the left thumb and, under the right, a button for each kind of trick: Ollie at the bottom, Flip on the left, Grab on the right,
 * Grind at the top, and Manual beside them. A press does the usual one; sliding the thumb off the button as it is pressed picks another (eight
 * flips, five grabs, five grinds), and so does the stick. Each button says what it would do just now. A game controller does the same things with
 * its own four buttons, and so does a keyboard.
 *
 *   FBPads.create(hud, { hold, hands, buzz, names }) → { read() → { x, y, ollie, flip, grab, grind, manual, spin, pick, jump, trick, extra, car }, letGo(), mode(two), show(names), off() }
 */
(function () {
  'use strict';
  const FACE = ['ollie', 'flip', 'grab', 'grind', 'manual'], KEYS = { ArrowLeft: 'l', a: 'l', ArrowRight: 'r', d: 'r', ArrowUp: 'u', w: 'u', ArrowDown: 'd', s: 'd', ' ': 'ollie', k: 'ollie', j: 'flip', x: 'flip', l: 'grab', i: 'grind', m: 'manual', Shift: 'manual', z: 'spinl', c: 'spinr', q: 'hi', Enter: 'ollie' };
  const clamp1 = v => Math.max(0.25, Math.min(1, v));
  const HTML = `<div class="fbr-stick" data-stick><i></i></div>
    <div class="fbr-face"><i data-b="grind"><b>Grind</b><small></small></i><i data-b="flip"><b>Flip</b><small></small></i><i data-b="grab"><b>Grab</b><small></small></i><i data-b="ollie"><b>Ollie</b><small></small></i></div><i class="fbr-man" data-b="manual"><b>Manual</b></i>
    <div class="fbr-btns"><i class="fbr-brake" data-t>Pass</i><i class="fbr-gas" data-j>Shoot</i><i class="fbr-extra" data-e><u></u><span>Sprint</span></i></div>`;

  // `tapped` is what has been pressed since the last frame. Letting go never clears it: a quick tap is pressed and let go between two frames, and
  // the phone says 'no fingers left' at the same moment as 'this one lifted'
  function create(hud, X) {
    const q = s => hud.querySelector(s), stickEl = q('[data-stick]'), knob = stickEl.firstElementChild, btn = { j: q('[data-j]'), t: q('[data-t]'), e: q('[data-e]') }; for (const k of FACE) btn[k] = q(`[data-b="${k}"]`);
    const stick = { id: null, ox: 0, oy: 0, hx: 0, hy: 0, x: 0, y: 0 }, presses = new Map(), tapped = {}, keys = {}, say = {}; let two = false, pad = null, padSeen = 0;
    const live = () => (two ? ['j', 't', 'e'] : FACE), dead = v => (Math.abs(v) < 0.12 ? 0 : (v - Math.sign(v) * 0.12) / 0.88), reach = () => Math.max(38, stickEl.offsetWidth * 0.38);
    const moveStick = e => { const R = reach(); let dx = e.clientX - stick.ox, dy = e.clientY - stick.oy; const len = Math.hypot(dx, dy); if (len > R) { stick.ox += dx * (1 - R / len); stick.oy += dy * (1 - R / len); dx *= R / len; dy *= R / len; } stick.x = dead(dx / R); stick.y = dead(-dy / R); knob.style.transform = `translate(${dx.toFixed(1)}px,${dy.toFixed(1)}px)`; };
    const under = e => { let best = null, bd = Infinity; for (const k of live()) { const r = btn[k].getBoundingClientRect(), d = Math.hypot(e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2)) - r.width / 2; if (d < bd) { bd = d; best = k; } } return bd < 26 ? best : null; };
    const paint = () => { const on = {}; presses.forEach(p => { on[p.k] = true; }); for (const k of Object.keys(btn)) btn[k].classList.toggle('on', Boolean(on[k] || keys[k] || (pad && pad[k]))); };
    // Flip waits a moment to see whether the thumb is sliding (which flip?); the others act at once and can still be slid
    const FLICK = 15, WAIT = 85, picked = p => { const dx = p.x - p.x0, dy = p.y0 - p.y, L = Math.hypot(dx, dy); return L > FLICK ? [dx / L, dy / L] : null; };
    const down = e => { X.hold(hud, e); const box = hud.getBoundingClientRect(), left = e.clientX < box.left + box.width / 2, k = under(e);
      if (!k && stick.id == null && left) { stick.id = e.pointerId; stick.ox = e.clientX; stick.oy = e.clientY; if (!stickEl.classList.contains('on')) { const r = stickEl.getBoundingClientRect(); stick.hx = r.left + r.width / 2; stick.hy = r.top + r.height / 2; } stickEl.style.transform = `translate(${(e.clientX - stick.hx).toFixed(1)}px,${(e.clientY - stick.hy).toFixed(1)}px)`; stickEl.classList.add('on'); moveStick(e); }
      else if (k || !left) { const b = k || (two ? 'j' : 'ollie'); presses.set(e.pointerId, { k: b, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, at: performance.now(), sent: b !== 'flip' }); if (b !== 'flip') tapped[b] = true; X.buzz(8); paint(); } };
    const move = e => { if (e.pointerId === stick.id) return moveStick(e); const p = presses.get(e.pointerId); if (!p) return; p.x = e.clientX; p.y = e.clientY; if (two) { const k = under(e); if (k && k !== p.k) { p.k = k; p.y0 = e.clientY; tapped[k] = true; paint(); } p.y0 = Math.min(p.y0, e.clientY + 8); return; } const d = picked(p); if (d) { p.pick = d; last = { pick: d, k: p.k, at: performance.now() }; if (!p.sent) { p.sent = true; tapped.flip = true; } } };
    let last = null; const up = e => { if (e.pointerId === stick.id) { stick.id = null; stick.x = stick.y = 0; knob.style.transform = ''; stickEl.style.transform = ''; stickEl.classList.remove('on'); } const p = presses.get(e.pointerId); if (p) { if (!p.sent) tapped.flip = true; presses.delete(e.pointerId); paint(); } };
    const letGo = () => { stick.id = null; stick.x = stick.y = 0; knob.style.transform = ''; stickEl.style.transform = ''; stickEl.classList.remove('on'); presses.forEach(p => { if (!p.sent) tapped.flip = true; }); presses.clear(); for (const k in keys) keys[k] = false; paint(); }, off = X.hands(hud, up, letGo, () => [...presses.keys(), ...(stick.id != null ? [stick.id] : [])]);
    for (const [k, f] of [['pointermove', move], ['pointerup', up], ['pointercancel', up], ['pointerleave', up]]) hud.addEventListener(k, f);
    const key = e => { const k = KEYS[e.key] || KEYS[e.key.toLowerCase()]; if (!k) return false; const on = e.type === 'keydown'; if (on && !e.repeat && !keys[k]) tapped[k] = true; keys[k] = on; e.preventDefault(); hud.classList.add('keys'); paint(); return true; };
    // a controller: the four buttons by where they are, the triggers for a manual, the shoulders to turn in the air
    const readPad = () => { const list = navigator.getGamepads ? navigator.getGamepads() : []; let g = null; for (const p of list) if (p && p.connected && p.buttons.length >= 10) { g = p; break; } if (!g) return null; const b = i => Boolean(g.buttons[i] && (g.buttons[i].pressed || g.buttons[i].value > 0.4)), dz = v => (Math.abs(v || 0) < 0.18 ? 0 : v), now = { x: dz(g.axes[0]) || (b(15) ? 1 : 0) - (b(14) ? 1 : 0), y: -dz(g.axes[1]) || -(b(13) ? 1 : 0), ollie: b(0), grab: b(1), flip: b(2), grind: b(3), spinl: b(4), spinr: b(5), manual: b(6) || b(7), pick: Math.hypot(g.axes[2] || 0, g.axes[3] || 0) > 0.5 ? [g.axes[2], -g.axes[3]] : null, go: b(12), map: b(8), pause: b(9), view: b(10) || b(11), rt: g.buttons[7] ? g.buttons[7].value : 0, lt: g.buttons[6] ? g.buttons[6].value : 0, raw: g }; if (Object.keys(now).some(k => now[k] === true) || Math.abs(now.x) + Math.abs(now.y) > 0.3) { if (!padSeen) hud.classList.add('pad'); padSeen = performance.now(); } return now; };
    const api = {
      read() { const was = pad; pad = readPad(); if (pad) { if (pad.go && !(was && was.go)) X.go && X.go(); if (pad.pause && !(was && was.pause)) X.pause && X.pause(); if (pad.map && !(was && was.map)) X.map && X.map(); if (pad.view && !(was && was.view)) X.view && X.view(); for (const k of FACE) if (pad[k] !== Boolean(was && was[k])) { paint(); break; } }
        const t = performance.now(), on = {}; let pick = null; presses.forEach(p => { if (!p.sent && t - p.at > WAIT) { p.sent = true; tapped.flip = true; } if (p.sent) on[p.k] = true; if (p.pick) pick = p.pick; if (t - p.at > 5000) p.k === 'ollie' && presses.clear(); }); if (!pick && last && t - last.at < 260) pick = last.pick; if (!pick && pad && pad.pick) pick = pad.pick; if (!pick && keys.hi) pick = [(keys.r ? 1 : 0) - (keys.l ? 1 : 0), 1];
        const is = k => Boolean(on[k] || tapped[k] || keys[k] || (pad && pad[k])), x = stick.id != null ? stick.x : pad && pad.x ? pad.x : (keys.r ? 1 : 0) - (keys.l ? 1 : 0), y = stick.id != null ? stick.y : pad && pad.y ? pad.y : (keys.u ? 1 : 0) - (keys.d ? 1 : 0), out = { x, y, pick, spin: (is('spinl') ? 1 : 0) - (is('spinr') ? 1 : 0) }; for (const k of FACE) out[k] = is(k);
        out.jump = is('j') || (two && (keys.ollie || (pad && pad.ollie))); out.trick = is('t') || (two && (keys.flip || keys.grab || (pad && (pad.flip || pad.grab)))); out.extra = Boolean(is('e') || (two && (keys.manual || keys.grind || (pad && (pad.manual || pad.grind))))); // at the wheel (ride.js): a pedal is down as far as the thumb has not slid off it; up and down on the keys, the triggers on a controller
        { let g = 0, b = 0, hand = false; presses.forEach(p => { const k = clamp1(1 - (p.y - p.y0 - 14) / 44); if (p.k === 'j') g = Math.max(g, k); else if (p.k === 't') b = Math.max(b, k); else if (p.k === 'e') hand = true; }); if (two && tapped.j) g = Math.max(g, 0.6); if (two && tapped.t) b = Math.max(b, 0.6); out.car = { x: stick.id != null ? stick.x : pad && pad.x ? pad.x : (keys.r ? 1 : 0) - (keys.l ? 1 : 0), g: Math.max(g, keys.u ? 1 : 0, pad ? pad.rt : 0), b: Math.max(b, keys.d ? 1 : 0, pad ? pad.lt : 0), hand: hand || Boolean(keys.ollie || (pad && pad.ollie)) }; }
        out.jump = Boolean(out.jump); out.trick = Boolean(out.trick); for (const k in tapped) delete tapped[k]; return out; },
      down, key, letGo, mode(v) { two = v; letGo(); for (const k in tapped) delete tapped[k]; last = null; }, label(k, text) { const at = k === 'e' ? btn.e.lastElementChild : btn[k]; if (at.textContent !== text) at.textContent = text; }, nudge(on) { btn.t.classList.toggle('lit', on); }, wind(v) { btn.e.style.setProperty('--w', v); btn.e.classList.toggle('out', +v < 0.22); }, fill(v) { btn.j.style.setProperty('--p', v); }, pop(v, now) { btn.ollie.style.setProperty('--c', v); btn.ollie.classList.toggle('now', now); }, // how far down she is before a pop, and the moment to let go
      // what each button would do now; `lit`: there is something to grind in reach
      show(names, lit) { for (const k of ['flip', 'grab', 'grind', 'ollie']) { const n = names[k] || ''; if (say[k] !== n) { say[k] = n; btn[k].lastElementChild.textContent = n; } } if (say.lit !== lit) { say.lit = lit; btn.grind.classList.toggle('lit', lit); } },
      rumble(ms, k = 0.5) { const g = pad && pad.raw; if (g && g.vibrationActuator && g.vibrationActuator.playEffect) g.vibrationActuator.playEffect('dual-rumble', { duration: ms, strongMagnitude: k, weakMagnitude: k }).catch(() => {}); },
      off() { off(); } };
    return api;
  }
  window.FBPads = { create, HTML, FACE, KEYS };
})();
