/* City Circuit: the ways to come off a board (docs/race.md, "Falling").
 *
 * What was hit, how high it is and how fast decide which: over the bonnet of a car and down the other side, flat against a wall, legs either side
 * of a rail, a roll that comes up on its feet. Each is written here as a few poses and when they are reached; the skater is eased from one to the
 * next (skate.js). No browser in it, so the tests can fall over too.
 *
 *   FBFalls.pick({ why, v, z, low, over, r }) → its name     why: what roam.js says was hit; low: its height; over: there is ground beyond it to land on; r: 0 to 1
 *   FBFalls.KINDS[name] → { name, secs, up }                 up: from when a button gets her back on her feet at once
 *   FBFalls.at(name, t, low) → { hip, neck, hL, hR, fL, fR, pitch, roll, spin, h, yaw, board }
 *     joints are [forward, left, up] in metres, facing the way she was going; pitch: tipped forward, roll: to the right, in radians, about her hips;
 *     h: how far the lowest of her is off the ground; board: how fast it goes on without her, as a part of her speed
 */
(function () {
  'use strict';
  const TAU = Math.PI * 2, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), JOINTS = ['hip', 'neck', 'hL', 'hR', 'fL', 'fR'];
  const POSE = {
    stand: [[0, 0, 0.94], [0.03, 0, 1.41], [0.12, 0.30, 0.98], [0.12, -0.30, 0.98], [0.02, 0.13, 0.075], [-0.04, -0.13, 0.075]],
    dive:  [[0, 0, 0.90], [0.14, 0, 1.35], [0.52, 0.24, 1.62], [0.48, -0.26, 1.58], [-0.20, 0.13, 0.12], [-0.34, -0.12, 0.26]],
    ball:  [[0, 0, 0.52], [0.24, 0, 0.90], [0.44, 0.17, 0.48], [0.44, -0.17, 0.48], [0.26, 0.10, 0.14], [0.22, -0.10, 0.12]],
    flat:  [[0, 0, 0.94], [0.00, 0, 1.41], [0.10, 0.62, 1.22], [0.06, -0.60, 1.05], [0.04, 0.26, 0.09], [0.14, -0.22, 0.16]],
    sit:   [[0, 0, 0.13], [-0.12, 0, 0.59], [-0.34, 0.27, 0.09], [-0.32, -0.29, 0.09], [0.70, 0.17, 0.09], [0.52, -0.15, 0.09]],
    legsup: [[0, 0, 0.62], [-0.30, 0, 0.98], [-0.30, 0.44, 0.92], [-0.34, -0.42, 0.88], [0.62, 0.16, 0.92], [0.70, -0.12, 0.74]],
    knee:  [[0, 0, 0.55], [0.12, 0, 1.00], [0.30, 0.20, 0.52], [0.10, -0.30, 0.40], [0.26, 0.12, 0.075], [-0.38, -0.12, 0.09]],
    splat: [[0, 0, 0.92], [0.06, 0, 1.38], [0.24, 0.42, 1.62], [0.24, -0.44, 1.50], [0.02, 0.22, 0.09], [-0.06, -0.24, 0.16]],
    slump: [[-0.08, 0, 0.46], [0.10, 0, 0.90], [0.26, 0.34, 1.12], [0.26, -0.32, 0.92], [-0.10, 0.20, 0.09], [-0.34, -0.20, 0.09]],
    split: [[0, 0, 0.66], [0.16, 0, 1.08], [0.24, 0.07, 0.62], [0.24, -0.07, 0.60], [0.02, 0.46, 0.12], [0.00, -0.46, 0.12]],
    curl:  [[0, 0, 0.66], [0.34, 0, 0.98], [0.16, 0.09, 0.62], [0.16, -0.09, 0.62], [0.14, 0.11, 0.09], [0.10, -0.09, 0.09]],
    hug:   [[0, 0, 0.90], [0.07, 0, 1.36], [0.40, 0.20, 1.30], [0.42, -0.14, 1.12], [0.05, 0.20, 0.09], [-0.24, -0.16, 0.24]],
    runA:  [[0, 0, 0.88], [0.16, 0, 1.34], [-0.24, 0.40, 1.24], [0.46, -0.36, 1.36], [0.42, 0.10, 0.16], [-0.42, -0.10, 0.30]],
    runB:  [[0, 0, 0.88], [0.16, 0, 1.34], [0.46, 0.36, 1.36], [-0.24, -0.40, 1.24], [-0.42, 0.10, 0.30], [0.42, -0.10, 0.16]],
  };
  // when, the pose, tipped forward, rolled, spun, how high
  const KINDS = {
    over:   { name: 'Over the top', secs: 2.25, up: 1.0, board: -0.18, air: 0.66, f: [[0, 'stand'], [0.14, 'dive', 0.6, 0, 0, 1.05], [0.36, 'ball', 2.7, 0, 0, 1.45], [0.55, 'ball', 4.2, 0, 0, 0.75], [0.70, 'flat', 4.72], [1.25, 'flat', 4.72], [1.60, 'sit', 6.10], [1.95, 'knee', TAU], [2.25, 'stand', TAU]] },
    wall:   { name: 'Splat', secs: 1.95, up: 0.9, board: -0.30, f: [[0, 'stand'], [0.07, 'splat', 0.10, 0, 0, 0.16], [0.42, 'splat', 0.06, 0, 0, 0.05], [0.80, 'slump', 0.02], [1.10, 'sit', -0.30], [1.50, 'sit', 0], [1.95, 'stand', 0]] },
    pole:   { name: 'Wrapped a pole', secs: 1.95, up: 1.0, board: 0.35, f: [[0, 'stand'], [0.08, 'hug', 0.06], [0.75, 'hug', 0.02, 0.08, 4.4, 0.02], [0.98, 'sit', -0.25, 0, TAU], [1.45, 'sit', 0, 0, TAU], [1.95, 'stand', 0, 0, TAU]] },
    slip:   { name: 'Slipped out', secs: 1.55, up: 0.6, board: 1.5, f: [[0, 'stand'], [0.14, 'legsup', -0.55, 0, 0, 0.30], [0.32, 'sit', -0.12], [0.40, 'sit', -0.30, 0, 0, 0.05], [0.52, 'sit', 0], [1.05, 'sit', 0], [1.55, 'stand', 0]] },
    roll:   { name: 'Rolled it out', secs: 1.10, up: 0.6, board: 0.8, slide: 4, f: [[0, 'stand'], [0.10, 'dive', 0.8, 0.10, 0, 0.12], [0.30, 'ball', 3.2, 0.35, 0, 0.03], [0.52, 'ball', 5.7, 0.10], [0.72, 'knee', TAU], [0.90, 'runA', TAU], [1.10, 'stand', TAU]] },
    tumble: { name: 'Ragdoll', secs: 2.45, up: 1.2, board: 0.7, slide: 8, f: [[0, 'stand'], [0.10, 'dive', 1.3, 0, 0, 0.30], [0.28, 'ball', 3.6, 0.5, 0, 0.12], [0.48, 'flat', 6.6, 1.2, 0, 0.16], [0.68, 'ball', 9.2, 0.8, 0, 0.04], [0.88, 'flat', 4.72 + TAU, 0.2], [1.50, 'flat', 4.72 + TAU, 0], [1.85, 'sit', TAU * 2 - 0.2], [2.15, 'knee', TAU * 2], [2.45, 'stand', TAU * 2]] },
    rail:   { name: 'Rail check', secs: 2.10, up: 1.2, board: 0.9, slide: 26, f: [[0, 'stand'], [0.12, 'split', 0.05, 0, 0, 0.10], [0.62, 'split', 0.16, 0, 0, 0.10], [0.92, 'curl', 0.10, 1.35, 0, 0.0], [1.55, 'curl', 0.05, 1.45], [1.82, 'knee', 0, 0.2], [2.10, 'stand', 0, 0]] },
    splash: { name: 'Splash', secs: 1.85, up: 0.9, board: 0.4, slide: 16, f: [[0, 'dive', 0.6, 0, 0, 0.3], [0.20, 'dive', 1.50], [0.80, 'flat', 1.57], [1.15, 'sit', 0.1], [1.45, 'sit', 0], [1.85, 'stand', 0]] },
    run:    { name: 'Ran it out', secs: 0.80, up: 0.4, board: 0.5, slide: 5, f: [[0, 'stand'], [0.12, 'runA', 0.12, 0, 0, 0.04], [0.28, 'runB', 0.10], [0.44, 'runA', 0.05, 0, 0, 0.04], [0.60, 'runB', 0], [0.80, 'stand', 0]] },
  };
  const TALL = { pole: 1, tree: 1, lamp: 1, lantern: 1 };
  function pick({ why, v = 6, low = 9, over = false, r = 0.5 }) {
    if (why === 'person') return r < 0.4 ? 'roll' : r < 0.75 ? 'slip' : 'tumble'; if (why === 'water') return 'splash'; if (why === 'struck') return r < 0.6 ? 'tumble' : 'roll'; if (why === 'manual') return v < 5 ? 'run' : 'slip'; if (why === 'grind') return r < 0.4 ? 'rail' : r < 0.75 ? 'slip' : 'roll';
    if (why === 'landing') return v < 4.6 ? 'run' : v > 11 ? (r < 0.75 ? 'tumble' : 'roll') : r < 0.45 ? 'roll' : r < 0.8 ? 'slip' : 'tumble';
    if (TALL[why]) return 'pole'; if (over && low < 1.5) return 'over'; return 'wall';
  }
  const ease = k => k * k * (3 - 2 * k), out = {}; for (const j of JOINTS) out[j] = [0, 0, 0];
  function at(name, t, low = 1.3) {
    const K = KINDS[name] || KINDS.roll, f = K.f; let i = 0; while (i < f.length - 2 && t >= f[i + 1][0]) i++; const a = f[i], b = f[i + 1], k = clamp((t - a[0]) / (b[0] - a[0]), 0, 1), e = ease(k), A = POSE[a[1]], B = POSE[b[1]], mix = (n, q) => (a[n] || 0) + ((b[n] || 0) - (a[n] || 0)) * q;
    JOINTS.forEach((j, n) => { for (let c = 0; c < 3; c++) out[j][c] = A[n][c] + (B[n][c] - A[n][c]) * e; }); out.pitch = mix(2, Math.abs((b[2] || 0) - (a[2] || 0)) > 1.2 ? k : e); out.roll = mix(3, e); out.spin = mix(4, Math.abs((b[4] || 0) - (a[4] || 0)) > 2 ? k : e); out.h = mix(5, e) * (name === 'over' ? clamp(0.35 + low * 0.5, 0.5, 1.1) : 1); /* as high as what is in the way asks for */ out.board = K.board; return out;
  }
  window.FBFalls = { KINDS, POSE, pick, at };
})();
