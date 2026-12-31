// The films behind City Circuit's home screen and the garage's pictures of the cars (src/race/film): a few seconds of each city, and of
// the skate run, shot in the game itself.
// The game is opened in a browser and its clock is stepped one frame at a time, so every frame is drawn at the top level of detail however
// long that takes; the camera is placed by hand round the car. Each film is made upright and sideways, with its first frame as a still.
//   needs:  a running hub (or any server of src/race at /race), Playwright, ffmpeg
//   run:    node scripts/race/film.mjs --base http://127.0.0.1:3000 [--only tokyo-up | --only car- | --only crew-] [--quick]     (--quick: small and rough, to look at the shots)
// Shoot a city again when its buildings, its light or the cars change enough to show. About two minutes a film.
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, readdirSync, copyFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || 'playwright');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; }, base = arg('base', 'http://127.0.0.1:3000'), only = arg('only', ''), quick = process.argv.includes('--quick');
const OUT = new URL('../../src/race/film/', import.meta.url); mkdirSync(OUT, { recursive: true });

// a camera round the car (or the skater): [ahead, left, up, looking at ahead, left, up, angle], in metres, moving from `cam` to `cam2`
const UP = [{ cam: [-9.2, 2.0, .85, 18, -.2, .1, 70], cam2: [-7.0, 1.1, 1.15, 18, -.2, .3, 68] }, { cam: [11, -3.0, .6, -3, 1.5, 0, 56], cam2: [8.4, -2.2, .85, -3, 1.4, .1, 58] }];
const SIDE = [{ cam: [-8.0, 3.4, .75, 18, 2.2, 1.9, 46], cam2: [-6.2, 2.7, .95, 18, 1.5, 2.1, 46] }, { cam: [9.4, -3.0, .55, -4, -2.0, 1.2, 40], cam2: [7.4, -2.4, .7, -4, -1.6, 1.2, 42] }];
// each city: its weather, and where on the course (circuits.json points) the two shots begin: behind the car with a landmark ahead, then in front
// (a front shot needs about 14 points of straight road). In Las Vegas the second shot is from beside the car: at dusk the headlights bleach the
// road in front of it.
const BESIDE = { up: { cam: [2.4, -6.2, .7, 1.9, .4, .2, 62], cam2: [.6, -5.6, .8, 1.0, .4, .2, 62] }, side: { cam: [2.6, -6.4, .7, 4.2, .4, .75, 40], cam2: [.6, -5.8, .8, 3.0, .4, .75, 40] } };
const CITIES = { philadelphia: ['golden', 197, 150], 'san-francisco': ['clear', 72, 3], 'las-vegas': ['dusk', 576, 618, BESIDE], paris: ['clear', 522, 60], tokyo: ['dusk', 40, 170], 'hong-kong': ['dusk', 318, 286], london: ['clear', 404, 156] };
// the skate runs: each shot puts the skater somewhere (metres along the street, metres left of its middle, turned by, speed), lets so many frames
// go by, and says what is pressed: hands(me, u) with u the metres gone since. `up` and `side` are the same moments from different places.
const KEEP = 'x: -(me.bal * 2.4 + me.balV * 0.9)', RAIL = `(me, u) => me.mode === 'grind' ? { ${KEEP} } : { y: 1, grind: u > 6 }`, FLIP = n => `(me, u) => ({ y: ${n}, x: ${n < 0 ? 1 : 0}, flip: u > 9 && u < 9.6 })`;
const DOWN = `(me, u) => ({ y: 1, flip: u > 17.4 && u < 17.9 })`; // off the top of the steps
const shot = (put, pre, n, hands, up, side) => ({ up: { put, pre, n, hands, cam: up[0], cam2: up[1] }, side: { put, pre, n, hands, cam: side[0], cam2: side[1] } });
const PHL = [shot([236.5, -21, 0, 11], 24, 46, RAIL, [[-3.9, -1.5, 1.0, 4, .2, .7, 62], [-3.4, -1.3, 1.0, 4, .2, .7, 60]], [[-4.2, 1.8, 1.0, 5, 1.5, 1.1, 46], [-3.6, 1.6, 1.0, 5, 1.4, 1.1, 46]]),
  shot([700, 2, 0, 9.5], 18, 40, FLIP(0), [[4.5, 1.8, .42, -2, -.4, .5, 58], [3.7, 1.5, .5, -2, -.4, .55, 56]], [[4.8, -1.6, .45, -2, -1.7, .9, 44], [4.0, -1.4, .5, -2, -1.5, .9, 44]]),
  shot([964, -21, 0, 12], 24, 44, DOWN, [[-4.3, 1.7, .7, 5, .1, .9, 64], [-3.8, 1.5, .8, 5, .1, .9, 62]], [[-4.6, 2.0, .7, 6, 1.6, 1.2, 48], [-4.0, 1.8, .8, 6, 1.5, 1.2, 48]])];
const SF = [shot([338, -3.4, 0, 12], 12, 46, '(me) => ({ y: 1 })', [[-4.4, -1.5, 1.5, 7, .6, .8, 66], [-3.8, -1.3, 1.5, 7, .7, .9, 64]], [[-4.8, -2.0, 1.4, 8, 1.8, 1.2, 48], [-4.0, -1.8, 1.4, 8, 1.9, 1.2, 48]]),
  shot([1320.5, -21, 0, 11], 20, 44, RAIL, [[4.6, 1.9, .9, -2, -.3, .8, 58], [4.0, 1.7, .9, -2, -.3, .8, 56]], [[4.8, -1.8, .9, -2, -1.6, 1.1, 46], [4.2, -1.6, .9, -2, -1.5, 1.1, 46]]),
  shot([470, -3.4, 0, 13], 8, 40, '(me, u) => ({ y: 1, x: 0, flip: u > 7 && u < 7.8, pick: [1, 1] })', [[-4.2, -1.6, .8, 6, .2, .9, 66], [-3.8, -1.5, .8, 6, .2, 1.0, 66]], [[-4.6, -2.0, .8, 7, 1.6, 1.2, 50], [-4.0, -1.8, .8, 7, 1.6, 1.3, 50]])];

// the garage: each car in its own city, on a straight, three quarters from the front
const GARAGE = { formula: ['philadelphia', 'golden', 430], philadelphia: ['philadelphia', 'clear', 150], 'san-francisco': ['san-francisco', 'golden', 475], 'las-vegas': ['las-vegas', 'dusk', 612], paris: ['paris', 'golden', 205], tokyo: ['tokyo', 'storm', 172], 'hong-kong': ['hong-kong', 'storm', 288], london: ['london', 'overcast', 158],
  kessel: ['paris', 'clear', 205], ironbridge: ['philadelphia', 'golden', 430], blacktop: ['san-francisco', 'golden', 475], boulevard: ['las-vegas', 'dusk', 612], volata: ['paris', 'golden', 205], hairpin: ['tokyo', 'dusk', 172], spigolo: ['hong-kong', 'dusk', 288], highfield: ['london', 'clear', 158] };
const CAR = [7.4, -4.1, 1.1, -.6, .75, .3, 45], NEAR = [6.1, -2.7, 1.05, 2.0, .05, .66, 40], FAR = [8.4, -5.0, 1.55, -.6, .8, .65, 45], ROUND = { blacktop: NEAR, hairpin: NEAR, philadelphia: CAR, boulevard: FAR, highfield: FAR }, // a motorcycle is come up close to, a big car stood back from
  AHEAD = [[1.6, -2.6], [2.8, 2.6], [4.4, -1.6], [6, 2.4], [8, -2]], BEHIND = [[-3, -3], [-5, 3], [-8, -2], [-11, 2], [-14, 0]];

async function shoot(name, city, sky, cut, shots, car = '') {
  const dir = mkdtempSync(`${tmpdir()}/film-`), [w, h] = (cut === 'up' ? [720, 1280] : cut === 'car' ? [1024, 640] : [1280, 720]).map(v => quick ? v / 4 : v), b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  try {
    const p = await (await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 })).newPage(); p.on('pageerror', e => console.log(name, 'page error', e.message));
    await p.addInitScript(([sky, cities, quality, car]) => { const S = (k, v) => localStorage.setItem('fbrace.' + k, JSON.stringify(v)); S('quality', quality); S('steer', 'assist'); S('sound', false); S('sky', sky); S('progress', { wins: Object.fromEntries(cities.map(c => [c, { bestMs: 99999, pos: 1 }])), rewards: [], receipts: [], car });
      // the page's clock: held, then stepped by hand
      const real = window.requestAnimationFrame.bind(window); let waiting = []; window.__held = false; window.__t = 0; window.requestAnimationFrame = f => window.__held ? waiting.push(f) : real(t => { if (window.__held) waiting.push(f); else f(window.__t = t); }); window.__tick = ms => { window.__t += ms; const l = waiting; waiting = []; for (const f of l) f(window.__t); }; }, [sky, Object.keys(CITIES), quick ? 1 : 3, car || 'formula']);
    await p.goto(base + '/race'); await p.waitForSelector('.fbr-home.in'); const skate = city.startsWith('skate');
    if (skate) await p.click(`[data-to="${await p.evaluate(id => [...document.querySelectorAll('.fbr-page')].findIndex(x => x.dataset.page === id), city)}"]`); else await p.click(`[data-to="${Object.keys(CITIES).indexOf(city)}"]`); await p.waitForSelector(`.fbr-page.on[data-page="${city}"]`); await p.click('[data-play]');
    await p.waitForSelector('.fbr-hud', { timeout: 180000 }); await p.addStyleTag({ content: '.fbr-hud,.fbr-reel,.fbr-wipe{display:none!important}' }); await p.waitForFunction(s => window.fbr.run && (s ? window.fbr.run.go : window.fbr.run.tape), skate, { timeout: 120000 }); await p.waitForTimeout(900);
    await p.evaluate(skate => { window.__held = true; if (skate) { const M = window.FBRoam, step = M.step; M.step = (r, dt) => step(r, dt, r.hands ? r.hands(r.me, r.me.gone - r.gone0) : {}); } }, skate); await p.waitForTimeout(400);
    // the picture without what is only there to help a player: the racing line, the landmarks' names, a skate run's pins and the arrows painted before
    // each thing to ride; and without the odd puff of dust, which is a smudge when it is seen for a frame or two
    await p.evaluate(skate => window.fbr.run.scene.traverse(o => { const m = o.material; if (!m) return; if (o.isSprite && (skate || o.userData.hill === 'own' || m.map?.image && m.map.image.width / m.map.image.height > 1.8) || skate && m.type === 'MeshBasicMaterial' && o.renderOrder === 6 && [0x35b6ff, 0xffc83d, 0x4be37a].includes(m.color.getHex())) Object.defineProperty(o, 'visible', { get: () => false, set() {} }); else if (m.type === 'MeshBasicMaterial' && m.vertexColors && m.transparent && m.depthWrite === false && !o.isInstancedMesh && !o.isPoints && Math.abs(m.opacity - 0.5) < 0.17) o.visible = false; }), skate);
    for (const [k, s] of shots.entries()) {
      await p.evaluate(([s, skate, pack]) => { const r = window.fbr.run; r.look2 = null; if (skate) { const [at, off, turn, v] = s.put, q = window.FBSkate.at(r.course, at); Object.assign(r.me, { x: q.x - q.ty * off, y: q.y + q.tx * off, dir: Math.atan2(q.ty, q.tx) + turn, v, z: 0, vz: 0, mode: 'ride', spin: 0, flip: null, grab: null, grind: null, man: null, wall: null, air: null, hunt: 0, aim: null, bal: 0, balV: 0, charge: 0, landT: 0, rise: 0, was: {} }); r.gone0 = r.me.gone; r.hands = new Function('return ' + s.hands)(); r.secs = 1e6; r.over = false; return; }
        const n = r.track.n, me = r.cars[r.cars.length - 1]; r.go = true; r.over = false; r.t0 = -1e9; r.shot = null; r.aid = { steer: true, brake: true };
        const put = (q, j, lane, v) => { const f = ((j % n) + n) % n, a = Math.floor(f), z = r.track.P[a], u = f - a; q.x = z.x + z.tx * z.d * u - z.ty * lane; q.y = z.y + z.ty * z.d * u + z.tx * lane; q.h = q.ph = Math.atan2(z.ty, z.tx); q.idx = q.prog = a; q.s = z.s + z.d * u; q.lane = q.at = q.off = lane; q.v = q.pv = v; q.done = 0; };
        put(me, s.i, 0.4, 62); r.off = r.line = 0.4; r.cam = r.wasH = me.h; r.slip = 0; r.cars.filter(q => !q.me).forEach((q, i) => i === 3 ? put(q, s.i - 90, 0, 0.01) : put(q, s.i + pack[i][0], pack[i][1], 62)); /* the orange car is kept out of the pictures */ }, [s, skate, car ? BEHIND : AHEAD]);
      for (let f = skate ? -s.pre : -3; f < s.n; f++) { const jpg = await p.evaluate(([f, s, skate]) => { const r = window.fbr.run, u0 = Math.max(0, f) / Math.max(1, s.n - 1), u = skate ? u0 : u0 * u0 * (3 - 2 * u0); let x, y, h, z = 0;
          if (skate) { const me = r.me; ({ x, y, z } = me); h = me.dir; } else { const me = r.cars[r.cars.length - 1]; ({ x, y, h } = me); }
          const hill = skate ? a => window.FBSkate.at(r.course, r.me.s + a).z || 0 : () => 0, c = r.look2 ||= { h, z }; let d = h - c.h; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; c.h += d * 0.13; c.z += (z - c.z) * 0.4;
          const v = s.cam.map((a, i) => a + (s.cam2[i] - a) * u), cs = Math.cos(c.h), sn = Math.sin(c.h), at = (a, b, up) => [x + cs * a - sn * b, y + sn * a + cs * b, up + hill(a)]; r.eye = [...at(v[0], v[1], v[2] + c.z * (skate ? 0.95 : 0.45)), ...at(v[3], v[4], v[5] + c.z * 1.05), v[6]];
          window.__tick(1000 / 30); return f < 0 ? null : document.querySelector('.fbr-gl').toDataURL('image/jpeg', 0.97).split(',')[1]; }, [f, s, skate]);
        if (jpg) writeFileSync(`${dir}/${k}-${String(f).padStart(4, '0')}.jpg`, Buffer.from(jpg, 'base64')); }
    }
  } finally { await b.close(); }
  if (car) { execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', `${dir}/0-0000.jpg`, '-vf', 'scale=900:-2', '-q:v', '5', new URL(`${name}.jpg`, OUT).pathname]); execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', `${dir}/0-0000.jpg`, '-vf', 'scale=256:-2', '-q:v', '5', new URL(`thumb-${car}.jpg`, OUT).pathname]); rmSync(dir, { recursive: true, force: true }); return console.log(name); }
  const mp4 = new URL(`${name}.mp4`, OUT).pathname, still = new URL(`${name}.jpg`, OUT).pathname, first = readdirSync(dir).sort()[0], to = quick ? `${tmpdir()}/${name}.mp4` : mp4;
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-framerate', '30', '-pattern_type', 'glob', '-i', `${dir}/*.jpg`, '-vf', 'hqdn3d=1.5:1.5:3:3,format=yuv420p', '-c:v', 'libx264', '-preset', 'slower', '-profile:v', 'high', '-crf', '29', '-maxrate', '1900k', '-bufsize', '2600k', '-movflags', '+faststart', '-an', to]);
  if (!quick) execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', `${dir}/${first}`, '-q:v', '6', still]); else copyFileSync(`${dir}/${first}`, `${tmpdir()}/${name}.jpg`);
  rmSync(dir, { recursive: true, force: true }); console.log(name, (statSync(to).size / 1e6).toFixed(2) + ' MB', quick ? to : '');
}
const jobs = []; for (const cut of ['up', 'side']) { for (const [city, [sky, a, z, other]] of Object.entries(CITIES)) { const S = cut === 'up' ? UP : SIDE; jobs.push([`${city}-${cut}`, city, sky, cut, [{ i: a, n: 78, ...S[0] }, { i: z, n: 48, ...(other ? other[cut] : S[1]) }]]); } jobs.push([`skate-${cut}`, 'skate', 'golden', cut, PHL.map(s => s[cut])], [`skate-san-francisco-${cut}`, 'skate-san-francisco', 'golden', cut, SF.map(s => s[cut])]); }
// the crew (story.js), each photographed on the street they are met on: metres along the run, which side, and the camera round them
const CREW = { nia: ['skate', 110, -1], sal: ['skate', 232, 1], tasha: ['skate', 330, -1], dre: ['skate', 760, 1], mari: ['skate-san-francisco', 60, 1], june: ['skate-san-francisco', 202, -1], wes: ['skate-san-francisco', 302, 1], theo: ['skate-san-francisco', 925, 1] };
async function portraits(list) {
  for (const page of [...new Set(list.map(id => CREW[id][0]))]) { const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
    try { const p = await (await b.newContext({ viewport: { width: 640, height: 896 }, deviceScaleFactor: 1 })).newPage(); p.on('pageerror', e => console.log('crew', 'page error', e.message)); await p.addInitScript(() => { const S = (k, v) => localStorage.setItem('fbrace.' + k, JSON.stringify(v)); S('quality', 3); S('sound', false); S('progress', { wins: {}, rewards: [], receipts: [], car: 'formula', story: Object.fromEntries(['nia', 'sal', 'tasha', 'dre', 'mari', 'june', 'wes', 'theo'].map(k => [k, { step: 3, on: false }])) }); }); // everybody has joined, so no pin is up
      await p.goto(base + '/race'); await p.waitForSelector('.fbr-home.in'); await p.click(`[data-to="${await p.evaluate(id => [...document.querySelectorAll('.fbr-page')].findIndex(x => x.dataset.page === id), page)}"]`); await p.waitForSelector(`.fbr-page.on[data-page="${page}"]`); await p.click('[data-play]'); await p.waitForSelector('.fbr-hud', { timeout: 180000 }); await p.addStyleTag({ content: '.fbr-hud,.fbr-reel,.fbr-wipe{display:none!important}' }); await p.waitForFunction(() => window.fbr.run && window.fbr.run.scene && window.fbr.run.people(), null, { timeout: 120000 });
      await p.evaluate(() => { window.FBRoam.step = r => { r.over = false; }; window.fbr.run.scene.traverse(o => { if (o.isSprite) o.visible = false; }); });
      for (const id of list.filter(id => CREW[id][0] === page)) { const jpg = await p.evaluate(async ([id, at, side, page, base]) => { const r = window.fbr.run, S = window.FBSkate, { T, SK, gltf, spots } = r.people(), who = window.FBStory.CAST.find(x => x.id === id), q = S.at(r.course, at), P = window.FBPitch.place(r.course, S.at, { at, side, off: who.off || (page.includes('san') ? 11.6 : 9.9) }, null, [1.2, 1.2]), up = () => q.z || 0; { const z = S.at(r.course, at - 12); r.me.x = z.x + z.ty * side * 4; r.me.y = z.y - z.tx * side * 4; }
          const v = window.FBFolk.build(T, r.scene, P, { person: { ...who, holds: who.holds === 'bag' ? 'bag' : who.holds }, ground: up }); v.people(gltf, SK, { gltf: await window.FBPlayer.person(T, base, id, gltf) }); v.hush(); for (const p of spots) if (p.view.npc) { p.view.group.visible = false; p.view.idle = () => {}; } const c = Math.cos(P.h), s = Math.sin(P.h), w = (a, b) => [P.x + a * c - b * s, P.y + a * s + b * c], out = -side, e = w(-0.95, out * 1.55), t = w(0.02, 0), z = up(); /* they look into the camera, and are pleased to see it */ for (let k = 0; k < 40; k++) { v.idle(0.033, 20, 0, true, false); v.npc.update(0.033, { x: 0, y: 0, z: 0, h: side * -Math.PI / 2, v: 0, act: 'run', t: 1, look: side * -0.42, ball: who.holds ? [0.30, 0, who.holds === 'camera' ? 1.24 : 0.96] : null, hold: true, mood: 'warm', eyes: [e[0], e[1], z + 1.52] }); } r.eye = [e[0], e[1], z + 1.52, t[0], t[1], z + 1.40 * who.look.size, 34]; v.idle = () => {};
          for (let k = 0; k < 14; k++) await new Promise(ok => requestAnimationFrame(ok)); const url = await new Promise(ok => requestAnimationFrame(() => ok(document.querySelector('.fbr-gl').toDataURL('image/jpeg', 0.95)))); v.group.visible = false; return url.split(',')[1]; }, [id, CREW[id][1], CREW[id][2], page, base + '/race']);
        const raw = `${tmpdir()}/crew-${id}.jpg`; writeFileSync(raw, Buffer.from(jpg, 'base64')); execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', raw, '-vf', 'scale=480:-2', '-q:v', '4', new URL(`crew-${id}.jpg`, OUT).pathname]); console.log('crew-' + id); }
    } finally { await b.close(); } }
}
{ const list = Object.keys(CREW).filter(id => !only || `crew-${id}`.startsWith(only)); if (list.length) await portraits(list); }
for (const [car, [city, sky, i]] of Object.entries(GARAGE)) jobs.push([`car-${car}`, city, sky, 'car', [{ i, n: 1, cam: ROUND[car] || CAR, cam2: ROUND[car] || CAR }], car]);
for (const j of jobs) if (!only || (only.startsWith('=') ? j[0] === only.slice(1) : j[0].includes(only))) await shoot(...j);
