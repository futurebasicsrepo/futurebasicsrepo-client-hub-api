/* City Circuit: what is heard (docs/race.md, "The sound"). Nothing here is a recording: it is all worked out in the browser.
 *
 * An engine is its cylinders. For each kind of car a dozen turns of the engine are drawn as pressure: one push for every cylinder that fires, no
 * two quite alike, spaced and weighted as that engine's are (a big V8's come unevenly, which is its burble; a V12's run together into a wail).
 * That loop is played as fast as the engine turns, then driven into the exhaust: pushed until it growls when the gas is on, coloured by pipes that
 * ring at their own pitch whatever the revs, opened up by the throttle. Round it: the rush of air going in, the whine of the gears, a turbo that
 * takes a moment to wind up, the cut and crack of a gear change, pops when the gas is let go. The nearest rival has an engine of its own, on the side it is on, that rises
 * as it closes and falls as it goes.
 *
 *   FBSound.create(A, { kind, on }) → { engine, rival, weather, beep, roll, grind, hit, quiet, out }    A: an AudioContext (or an OfflineAudioContext, for listening to it in a test)
 */
(function () {
  'use strict';
  // cyl: cylinders; idle, red: turns a minute; beat: how hard each one pushes, in firing order; swing: how unevenly they are spaced; pipes: [pitch, gain in dB, narrowness];
  // deep: the lowpass with the throttle shut and open; grit: how far it is pushed into a growl; whine, turbo, pops: how much of each
  const ENGINES = {
    formula: { cyl: 6, idle: 4300, red: 12400, beat: [1, 0.93, 1.04, 0.95, 1.02, 0.92], swing: 0.05, pipes: [[210, 5, 1.2], [760, 7, 1.6], [2300, 6, 1.8]], deep: [900, 7200], grit: 2.6, whine: 0.050, turbo: 0.5, pops: 0.7, level: 0.88 },
    quad: { cyl: 1, idle: 1500, red: 8600, beat: [1], swing: 0.03, pipes: [[120, 7, 1.4], [420, 6, 1.6], [1300, 3, 1.4]], deep: [700, 3600], grit: 2.2, whine: 0.010, turbo: 0, pops: 0.5, level: 1 },
    coupe: { cyl: 8, idle: 780, red: 6700, beat: [1, 0.62, 1.08, 0.7, 0.92, 0.58, 1.05, 0.74], swing: 0.22, pipes: [[92, 8, 1.3], [260, 6, 1.4], [980, 4, 1.4]], deep: [620, 3900], grit: 2.9, whine: 0.006, turbo: 0, pops: 0.8, level: 1 },
    super: { cyl: 12, idle: 1050, red: 8700, beat: [1, 0.95, 1.03, 0.97, 1, 0.94, 1.02, 0.96, 1.01, 0.95, 1.03, 0.97], swing: 0.04, pipes: [[150, 5, 1.2], [680, 7, 1.5], [1900, 6, 1.6]], deep: [900, 6600], grit: 2.4, whine: 0.016, turbo: 0, pops: 0.6, level: 0.92 },
    hatch: { cyl: 4, idle: 1150, red: 7300, beat: [1, 0.84, 1.06, 0.88], swing: 0.12, pipes: [[130, 7, 1.4], [480, 7, 1.7], [1500, 5, 1.5]], deep: [700, 4600], grit: 3.2, whine: 0.022, turbo: 1, pops: 1, level: 1 },
    gt: { cyl: 6, idle: 900, red: 7900, beat: [1, 0.9, 1.04, 0.93, 1.02, 0.9], swing: 0.06, pipes: [[125, 7, 1.3], [540, 7, 1.6], [1700, 5, 1.6]], deep: [720, 5200], grit: 2.7, whine: 0.010, turbo: 0.9, pops: 0.8, level: 0.95 },
    sedan: { cyl: 4, idle: 950, red: 8000, beat: [1, 0.9, 1.05, 0.92], swing: 0.08, pipes: [[140, 6, 1.4], [590, 7, 1.6], [1850, 5, 1.6]], deep: [760, 5000], grit: 2.6, whine: 0.008, turbo: 0, pops: 0.6, level: 0.98 },
    mini: { cyl: 4, idle: 1000, red: 6900, beat: [1, 0.8, 1.02, 0.86], swing: 0.14, pipes: [[165, 6, 1.4], [700, 6, 1.7], [2100, 4, 1.6]], deep: [820, 4200], grit: 2.4, whine: 0.030, turbo: 0, pops: 0.5, level: 0.95 },
    kessel: { cyl: 6, idle: 850, red: 8600, beat: [1, 0.86, 1.05, 0.88, 1.03, 0.85], swing: 0.10, pipes: [[118, 7, 1.3], [620, 8, 1.7], [2050, 6, 1.7]], deep: [820, 6000], grit: 2.5, whine: 0.012, turbo: 0, pops: 0.7, level: 0.96 },
    volata: { cyl: 8, idle: 1000, red: 8900, beat: [1, 0.96, 1.03, 0.97, 1.01, 0.95, 1.04, 0.96], swing: 0.03, pipes: [[170, 5, 1.2], [820, 8, 1.6], [2500, 7, 1.7]], deep: [950, 7000], grit: 2.7, whine: 0.012, turbo: 0, pops: 0.9, level: 0.92 },
    spigolo: { cyl: 12, idle: 950, red: 8900, beat: [1, 0.9, 1.05, 0.93, 1.02, 0.9, 1.06, 0.92, 1, 0.91, 1.04, 0.94], swing: 0.06, pipes: [[128, 6, 1.2], [560, 7, 1.5], [1650, 7, 1.6]], deep: [880, 6400], grit: 3.0, whine: 0.010, turbo: 0, pops: 1, level: 0.94 },
    ironbridge: { cyl: 6, idle: 900, red: 7300, beat: [1, 0.78, 1.06, 0.82, 1.02, 0.8], swing: 0.14, pipes: [[104, 8, 1.3], [430, 6, 1.5], [1400, 5, 1.5]], deep: [680, 4700], grit: 3.1, whine: 0.018, turbo: 1, pops: 1, level: 0.98 },
    boulevard: { cyl: 8, idle: 620, red: 6100, beat: [1, 0.7, 1.05, 0.76, 0.96, 0.68, 1.03, 0.78], swing: 0.18, pipes: [[74, 8, 1.3], [205, 6, 1.4], [760, 3, 1.4]], deep: [480, 2700], grit: 2.2, whine: 0.004, turbo: 0, pops: 0.2, level: 1 },
    highfield: { cyl: 8, idle: 650, red: 6500, beat: [1, 0.8, 1.04, 0.84, 0.98, 0.8, 1.02, 0.85], swing: 0.12, pipes: [[88, 7, 1.3], [270, 5, 1.4], [900, 3, 1.4]], deep: [520, 3000], grit: 2.1, whine: 0.026, turbo: 0, pops: 0.4, level: 0.96 },
    hairpin: { cyl: 4, idle: 1300, red: 14200, beat: [1, 0.94, 1.03, 0.95], swing: 0.05, pipes: [[260, 5, 1.2], [1050, 8, 1.7], [3000, 6, 1.8]], deep: [1000, 7600], grit: 2.8, whine: 0.022, turbo: 0, pops: 0.8, level: 0.9 },
    blacktop: { cyl: 2, idle: 820, red: 5600, beat: [1, 0.86], swing: 0.44, pipes: [[66, 9, 1.4], [190, 7, 1.5], [720, 4, 1.4]], deep: [560, 3000], grit: 2.9, whine: 0.003, turbo: 0, pops: 0.7, level: 1 }
  };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), TURNS = 12;
  // the pressure at the exhaust over a dozen cycles, as a loop that plays at `base` turns a minute
  function loop(A, E, seed) { const base = E.red * 0.42, len = Math.round(A.sampleRate * 120 / base), n = len * TURNS, buf = A.createBuffer(1, n, A.sampleRate), d = buf.getChannelData(0); let s = seed; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
    const fire = len / E.cyl, up = Math.max(3, fire * 0.045), down = fire * (E.cyl < 3 ? 0.10 : 0.30);
    for (let t = 0; t < TURNS; t++) for (let c = 0; c < E.cyl; c++) { const at = (t * E.cyl + c + ((c % 2) - 0.5) * E.swing) * fire + (r() - 0.5) * fire * 0.05, a = E.beat[c] * (0.93 + r() * 0.14), reach = Math.ceil(down * 7); for (let i = 0; i < reach; i++) { const k = (((Math.round(at) + i) % n) + n) % n; d[k] += a * (Math.exp(-i / down) - Math.exp(-i / up)) * (1 + (r() - 0.5) * 0.22 * Math.exp(-i / (down * 0.7))); } }
    let m = 0; for (const v of d) m += v / n; let top = 0; for (let i = 0; i < n; i++) { d[i] -= m; top = Math.max(top, Math.abs(d[i])); } for (let i = 0; i < n; i++) d[i] /= top; return { buf, base }; }
  const push = k => { const c = new Float32Array(1025); for (let i = 0; i < 1025; i++) { const x = i / 512 - 1; c[i] = Math.tanh(x * k + 0.18 * x * x * k) / Math.tanh(k * 1.18); } return c; };

  function create(A, o = {}) {
    const on = o.on || (() => true), out = A.createGain(), squeeze = A.createDynamicsCompressor(); out.gain.value = 0.9; squeeze.threshold.value = -16; squeeze.ratio.value = 3.2; squeeze.attack.value = 0.004; squeeze.release.value = 0.14; out.connect(squeeze); squeeze.connect(A.destination);
    const gain = (v, to = out) => { const g = A.createGain(); g.gain.value = v; g.connect(to); return g; }, filter = (type, hz, q, db) => { const f = A.createBiquadFilter(); f.type = type; f.frequency.value = hz; f.Q.value = q ?? 0.7; if (db != null) f.gain.value = db; return f; }, chain = (...n) => { for (let i = 0; i < n.length - 1; i++) n[i].connect(n[i + 1]); return n[n.length - 1]; };
    // one loop of noise, heard as many things
    const hiss = A.createBuffer(1, A.sampleRate * 2, A.sampleRate); { const d = hiss.getChannelData(0); let s = 4711; for (let i = 0; i < d.length; i++) { s = (s * 16807) % 2147483647; d[i] = s / 1073741823.5 - 1; } }
    const noise = (type, hz, q, to = out) => { const n = A.createBufferSource(); n.buffer = hiss; n.loop = true; const f = filter(type, hz, q), g = gain(0, to); chain(n, f, g); n.start(); return { g: g.gain, hz: f.frequency }; };
    const puff = (type, hz, q, v, s, to = out, fall = 0) => { const t = A.currentTime, n = A.createBufferSource(); n.buffer = hiss; const f = filter(type, hz, q), g = gain(0, to); chain(n, f, g); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0004, t + s); if (fall) f.frequency.exponentialRampToValueAtTime(Math.max(60, hz * fall), t + s); n.start(t, Math.random() * 1.8); n.stop(t + s + 0.02); };

    // one engine: rich for the player's own, plain for the rival heard going by
    const motor = (kind, rich, to) => { const E = ENGINES[kind] || ENGINES.formula, { buf, base } = loop(A, E, rich ? 1301 : 7703), src = A.createBufferSource(); src.buffer = buf; src.loop = true; const pre = A.createGain(), bend = A.createWaveShaper(), low = filter('lowpass', E.deep[0], 0.9), g = gain(0, to); bend.curve = push(E.grit); if (rich) bend.oversample = '2x';
      chain(src, pre, bend, filter('highpass', 38, 0.7), ...E.pipes.map(([hz, db, q]) => filter('peaking', hz, q, db)), low, g); src.start(); const air = rich ? noise('bandpass', 900, 0.8, to) : null; let spool = 0, gear = 0, gas = 0, cut = 0, last = 0, wasOn = false;
      const whine = rich && E.whine ? (() => { const w = A.createOscillator(), w2 = A.createOscillator(), wg = gain(0, to), h = gain(0.35, wg); w.type = 'sine'; w2.type = 'sine'; w.connect(wg); w2.connect(h); w.start(); w2.start(); return { g: wg.gain, a: w.frequency, b: w2.frequency }; })() : null;
      const turbo = rich && E.turbo ? noise('bandpass', 3000, 9, to) : null;
      return { E, set({ rev, throttle = 1, gr = 1, v = 0, run = true, bend: shift = 1, loud = 1 }) { const t = A.currentTime, dt = clamp(t - last, 0, 0.1); last = t; const rpm = Math.max(E.idle, E.red * clamp(rev, 0, 1.03)) * shift, live = run && on(), k = rpm / E.red;
          if (rich && live && wasOn) { // a change up: the power is cut for a moment, and the unburnt charge cracks in the pipe
            if (gr > gear && gear > 0) { cut = 0.075; if (E.pops > 0.4) puff('lowpass', 1500, 1.2, 0.16 * E.pops, 0.07, to); } else if (gr < gear) puff('lowpass', 900, 1, 0.10 * E.pops, 0.09, to);
            if (throttle < 0.2 && gas > 0.6) { if (E.turbo > 0.6 && spool > 0.5) puff('bandpass', 4200, 1.1, 0.09 * E.turbo, 0.34, to, 0.35); } if (throttle < 0.2 && k > 0.55 && Math.random() < dt * 9 * E.pops) puff('lowpass', 700 + Math.random() * 900, 1.4, 0.10 + Math.random() * 0.14, 0.05 + Math.random() * 0.05, to); }
          gear = gr; gas = throttle; wasOn = live; cut = Math.max(0, cut - dt); const open = cut > 0 ? 0.05 : 0.18 + 0.82 * throttle;
          src.playbackRate.setTargetAtTime(rpm / base, t, cut > 0 ? 0.02 : 0.035); pre.gain.setTargetAtTime(0.32 + 0.68 * open, t, 0.03); low.frequency.setTargetAtTime((E.deep[0] + (E.deep[1] - E.deep[0]) * open * (0.35 + 0.65 * k)), t, 0.04);
          g.gain.setTargetAtTime(live ? E.level * loud * (0.10 + 0.10 * open + 0.05 * k) * (cut > 0 ? 0.45 : 1) : 0, t, live ? 0.03 : 0.12);
          if (air) { air.g.setTargetAtTime(live ? 0.018 * open * (0.3 + k) : 0, t, 0.05); air.hz.setTargetAtTime(500 + 1700 * k, t, 0.05); }
          if (whine) { const hz = 240 + v * 34; whine.a.setTargetAtTime(hz, t, 0.03); whine.b.setTargetAtTime(hz * 2.01, t, 0.03); whine.g.setTargetAtTime(live ? E.whine * clamp(v / 25, 0, 1) * (0.55 + 0.45 * throttle) * 0.5 : 0, t, 0.06); }
          if (turbo) { spool += ((live ? throttle * (0.25 + 0.75 * k) : 0) - spool) * Math.min(1, dt * (throttle > spool ? 2.4 : 5)); turbo.g.setTargetAtTime(0.045 * E.turbo * spool * spool, t, 0.05); turbo.hz.setTargetAtTime(1900 + 4300 * spool, t, 0.05); } },
        stop() { try { src.stop(); } catch { /* not started */ } } }; };

    const mine = o.kind ? motor(o.kind, true, out) : null;
    let theirs = null; const side = A.createStereoPanner ? A.createStereoPanner() : null, there = side || out; if (side) side.connect(out);
    const rain = noise('highpass', 3200, 0.4), rush = noise('bandpass', 700, 0.5), slide = noise('bandpass', 1050, 6), squeal = noise('bandpass', 2150, 14), wheels = noise('bandpass', 820, 0.6), rumble = noise('lowpass', 170, 0.8), scrape = noise('bandpass', 3100, 2.2), ring = noise('bandpass', 5200, 18);
    return { out, context: A, kind: o.kind || '',
      engine(s) { if (mine) mine.set(s); },
      // the nearest rival: how far (m), which side (-1 left … 1 right), how fast it is closing (m/s), its revs
      rival(r) { if (!r) { if (theirs) theirs.set({ rev: 0.4, run: false }); return; } if (!theirs || theirs.kind !== r.kind) { if (theirs) theirs.stop(); theirs = motor(r.kind, false, there); theirs.kind = r.kind; } if (side) side.pan.setTargetAtTime(clamp(r.side, -1, 1) * 0.85, A.currentTime, 0.05); theirs.set({ rev: r.rev, throttle: 0.9, bend: 343 / clamp(343 - r.closing * 1.6, 200, 500), loud: 0.95 / (1 + (r.far / 11) ** 2), run: r.far < 70 }); },
      weather(wet, v, slip) { const n = A.currentTime, k = on() ? 1 : 0; rain.g.setTargetAtTime(wet * 0.012 * k, n, 0.3); rush.g.setTargetAtTime(v * v * (wet ? 0.085 : 0.045) * k, n, 0.15); rush.hz.setTargetAtTime(380 + v * 950, n, 0.2); const s = Math.min(1, slip); slide.g.setTargetAtTime(s * (wet ? 0.04 : 0.085) * k, n, 0.05); squeal.g.setTargetAtTime(s * s * (wet ? 0 : 0.12) * k, n, 0.05); squeal.hz.setTargetAtTime(1750 + 500 * s + v * 260, n, 0.08); },
      // the board: wheels on the road (0 in the air), steel on steel, and the knocks
      roll(v, down) { const n = A.currentTime, k = on() && down ? 1 : 0; wheels.g.setTargetAtTime(k * (0.010 + v * 0.055), n, down ? 0.03 : 0.012); wheels.hz.setTargetAtTime(520 + v * 1100, n, 0.08); rumble.g.setTargetAtTime(k * v * 0.16, n, 0.03); },
      // the board thrown sideways: urethane on asphalt
      skid(k0, v) { const n = A.currentTime, k = on() ? Math.min(1, k0) : 0; slide.g.setTargetAtTime(k * (0.05 + v * 0.09), n, k ? 0.02 : 0.06); slide.hz.setTargetAtTime(760 + v * 520, n, 0.05); squeal.g.setTargetAtTime(k * k * v * 0.05, n, 0.05); squeal.hz.setTargetAtTime(1300 + v * 500, n, 0.08); },
      grind(is, stone) { const n = A.currentTime, k = on() && is ? 1 : 0; scrape.g.setTargetAtTime(k * 0.075, n, 0.015); scrape.hz.setTargetAtTime(stone ? 1700 : 3100, n, 0.02); ring.g.setTargetAtTime(k * (stone ? 0.02 : 0.10), n, 0.015); },
      // a crash: the thump of it, metal folding, and when it is hard, glass and pieces after. side: -1 left, 1 right
      crash(k0, where = 0) { if (!on()) return; const k = clamp(k0, 0, 1), t = A.currentTime, pan = A.createStereoPanner ? A.createStereoPanner() : null, to = pan || out; if (pan) { pan.pan.value = clamp(where, -1, 1) * 0.7; pan.connect(out); }
        const thump = A.createOscillator(), tg = gain(0, to); thump.type = 'sine'; thump.frequency.setValueAtTime(118 - k * 34, t); thump.frequency.exponentialRampToValueAtTime(34, t + 0.16 + k * 0.22); tg.gain.setValueAtTime(0.35 + k * 0.75, t); tg.gain.exponentialRampToValueAtTime(0.0004, t + 0.2 + k * 0.45); thump.connect(tg); thump.start(t); thump.stop(t + 0.75);
        puff('lowpass', 900 + k * 900, 0.7, 0.30 + k * 0.55, 0.10 + k * 0.30, to, 0.3); puff('bandpass', 2300, 1.3, 0.10 + k * 0.30, 0.07 + k * 0.16, to, 0.5);
        // sheet metal rings at pitches that do not agree with each other
        for (const [hz, v, s] of [[312, 0.12, 0.22], [547, 0.09, 0.30], [891, 0.07, 0.24], [1423, 0.05, 0.18]]) { const w = A.createOscillator(), g = gain(0, to); w.type = 'triangle'; w.frequency.setValueAtTime(hz * (0.94 + Math.random() * 0.12), t); w.frequency.exponentialRampToValueAtTime(hz * 0.82, t + s); g.gain.setValueAtTime(v * k, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0003, t + s * (0.6 + k)); w.connect(g); w.start(t); w.stop(t + s * 2); }
        if (k > 0.4) for (let i = 0; i < 9; i++) { const at = t + 0.05 + Math.random() * 0.6 * k, w = A.createOscillator(), g = gain(0, to), hz = 2600 + Math.random() * 4200; w.type = 'sine'; w.frequency.value = hz; g.gain.setValueAtTime(0, t); g.gain.setValueAtTime(0.045 * k * Math.random(), at); g.gain.exponentialRampToValueAtTime(0.0002, at + 0.09); w.connect(g); w.start(at); w.stop(at + 0.12); }
        if (pan) setTimeout(() => pan.disconnect(), 1600); },
      // along a wall: a short tearing hiss, one for each moment it goes on
      rub(k, where = 0) { if (!on()) return; puff('bandpass', 1900 + Math.random() * 1500, 2.4, 0.07 + 0.16 * clamp(k, 0, 1), 0.17); if (Math.random() < 0.4) puff('bandpass', 5200, 9, 0.10 * clamp(k, 0, 1), 0.12); },
      hit(what) { if (!on()) return; const t = A.currentTime, knock = (hz, v, s) => { const w = A.createOscillator(), g = gain(0); w.type = 'triangle'; w.frequency.setValueAtTime(hz, t); w.frequency.exponentialRampToValueAtTime(hz * 0.6, t + s); g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.0004, t + s); w.connect(g); w.start(t); w.stop(t + s + 0.02); };
        if (what === 'push') { puff('lowpass', 620, 0.8, 0.16, 0.13); knock(95, 0.10, 0.07); } else if (what === 'pump') puff('bandpass', 640, 0.9, 0.12, 0.16); else if (what === 'joint') { knock(230, 0.07, 0.03); puff('bandpass', 1500, 1.2, 0.07, 0.025); } else if (what === 'rough') { puff('bandpass', 980, 1.4, 0.34, 0.24); knock(150, 0.30, 0.10); } else if (what === 'crisp') { puff('bandpass', 3000, 0.9, 0.40, 0.05); knock(520, 0.26, 0.06); }
        else if (what === 'pop') { puff('bandpass', 2400, 0.9, 0.34, 0.045); knock(420, 0.20, 0.05); } else if (what === 'land') { puff('bandpass', 1300, 0.8, 0.32, 0.07); knock(190, 0.30, 0.09); knock(520, 0.10, 0.04); } else if (what === 'lock') { puff('bandpass', 4200, 3, 0.26, 0.06); knock(900, 0.12, 0.05); } else if (what === 'bail') { knock(110, 0.36, 0.16); puff('lowpass', 900, 0.7, 0.34, 0.28); } else if (what === 'wall') { knock(80, 0.4, 0.14); puff('bandpass', 1800, 0.8, 0.3, 0.2, out, 0.4); }
        // coming down on the road, on tin, against something that rings, and into water; a car that minds; a glass set down, and one poured
        else if (what === 'slap') { puff('bandpass', 1900, 0.7, 0.62, 0.05); puff('highpass', 3400, 0.7, 0.30, 0.03); knock(300, 0.16, 0.04); } else if (what === 'body') { knock(96, 0.34, 0.13); puff('lowpass', 760, 0.7, 0.34, 0.12); }
        else if (what === 'thud') { knock(88, 0.42, 0.18); puff('lowpass', 520, 0.7, 0.30, 0.16); } else if (what === 'tin') { knock(140, 0.36, 0.14); knock(312, 0.20, 0.26); knock(467, 0.12, 0.34); puff('bandpass', 900, 0.7, 0.30, 0.12); } else if (what === 'clang') { knock(690, 0.20, 0.7); knock(1130, 0.12, 0.9); knock(100, 0.3, 0.12); } else if (what === 'splash') { puff('bandpass', 1100, 0.5, 0.55, 0.5); puff('highpass', 2600, 0.5, 0.34, 0.9); knock(70, 0.3, 0.2); }
        else if (what === 'alarm') { for (let i = 0; i < 10; i++) { const w = A.createOscillator(), g = gain(0), at = t + 0.5 + i * 0.32; w.type = 'square'; w.frequency.value = i % 2 ? 620 : 830; g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(0.03 * (1 - i / 14), at + 0.02); g.gain.setTargetAtTime(0, at + 0.2, 0.03); w.connect(g); w.start(at); w.stop(at + 0.4); } }
        else if (what === 'glass') { knock(1900, 0.10, 0.12); knock(150, 0.12, 0.06); } else if (what === 'pour') { puff('bandpass', 1500, 1.4, 0.16, 1.5); puff('bandpass', 2600, 2.2, 0.07, 1.3); }
        // the soccer cage: a ball struck and passed, the boards, the post, the net, a slide, the whistle, and the people round it
        else if (what === 'kick') { knock(150, 0.42, 0.10); puff('lowpass', 1500, 0.8, 0.30, 0.05); } else if (what === 'pass') { knock(170, 0.20, 0.07); puff('lowpass', 1200, 0.8, 0.14, 0.04); } else if (what === 'board') { knock(120, 0.30, 0.16); puff('bandpass', 700, 0.8, 0.20, 0.10); } else if (what === 'post') { knock(1240, 0.16, 0.5); knock(820, 0.12, 0.4); } else if (what === 'net') puff('highpass', 3200, 0.6, 0.16, 0.28); else if (what === 'dribble') { knock(105, 0.24, 0.09); puff('lowpass', 700, 0.8, 0.10, 0.04); } else if (what === 'rim') { knock(610, 0.18, 0.22); knock(930, 0.10, 0.30); knock(140, 0.14, 0.08); } else if (what === 'swish') puff('highpass', 2700, 0.7, 0.24, 0.24); else if (what === 'slide') puff('bandpass', 2300, 0.7, 0.22, 0.30);
        else if (what === 'whistle') { for (const [at, s] of [[0, 0.12], [0.17, 0.34]]) { const w = A.createOscillator(), w2 = A.createOscillator(), g = gain(0); w.frequency.value = 2650; w2.frequency.value = 2710; g.gain.setValueAtTime(0, t + at); g.gain.linearRampToValueAtTime(0.055, t + at + 0.015); g.gain.setTargetAtTime(0, t + at + s, 0.02); for (const o of [w, w2]) { o.connect(g); o.start(t + at); o.stop(t + at + s + 0.15); } } }
        else if (what === 'cheer') { puff('bandpass', 760, 0.9, 0.30, 1.5); puff('bandpass', 1250, 1.4, 0.20, 1.2); puff('bandpass', 2100, 1.2, 0.08, 0.9); } else if (what === 'groan') { puff('bandpass', 420, 1.1, 0.26, 0.9); } },
      beep(hz, s) { if (!on()) return; const w = A.createOscillator(), g = gain(0.07); w.frequency.value = hz; g.gain.setTargetAtTime(0, A.currentTime + s * 0.6, 0.05); w.connect(g); w.start(); w.stop(A.currentTime + s); },
      quiet() { if (mine) mine.set({ rev: 0.2, run: false }); if (theirs) theirs.set({ rev: 0.2, run: false }); this.weather(0, 0, 0); this.skid(0, 0); this.roll(0, false); this.grind(false); },
      close() { if (mine) mine.stop(); if (theirs) theirs.stop(); out.disconnect(); squeeze.disconnect(); } }; }
  window.FBSound = { create, ENGINES };
})();
