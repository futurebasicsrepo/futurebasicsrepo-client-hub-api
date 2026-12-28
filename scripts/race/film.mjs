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
const CITIES = { philadelphia: ['golden', 505, 150], 'san-francisco': ['clear', 462, 490], 'las-vegas': ['dusk', 576, 618, BESIDE], paris: ['clear', 196, 60], tokyo: ['storm', 44, 170], 'hong-kong': ['storm', 204, 286], london: ['rain', 604, 156] };
// the skate run: seconds into a run by the game's own automatic player (which always skates the same run)
const SKATE = { up: [{ t: 21.2, n: 42, cam: [-3.7, -1.3, .42, 3, .35, .35, 64], cam2: [-3.0, -.9, .5, 3, .3, .4, 62] }, { t: 22.85, n: 48, cam: [4.3, 1.7, .38, -2, -.5, .2, 60], cam2: [3.6, 1.4, .5, -2, -.45, .25, 58] }, { t: 32.66, n: 36, cam: [4.4, 1.6, .35, -2, -.5, .25, 62], cam2: [3.8, 1.4, .45, -2, -.45, .25, 60] }],
  side: [{ t: 21.2, n: 42, cam: [-3.9, 1.4, .42, 4, 1.3, .75, 44], cam2: [-3.2, 1.2, .5, 4, 1.1, .75, 44] }, { t: 22.85, n: 48, cam: [4.4, -1.5, .4, -2, -1.6, .75, 44], cam2: [3.7, -1.3, .5, -2, -1.4, .75, 44] }, { t: 32.66, n: 36, cam: [4.5, -1.5, .35, -2, -1.6, .75, 46], cam2: [3.9, -1.3, .45, -2, -1.4, .75, 46] }] };

// San Francisco: a cable car climbing past, a rail on the way down the steep block, and a kickflip off a ramp with the hill falling away. Heights are above the street under the camera.
const HILL = { up: [{ t: 19.4, n: 46, cam: [-4.6, -1.5, 1.5, 7, .5, .9, 66], cam2: [-3.8, -1.3, 1.5, 7, .7, 1.0, 64] }, { t: 28.95, n: 44, cam: [-4.4, -1.6, 1.25, 7, 0, .5, 66], cam2: [-3.6, -1.9, 1.15, 7, .1, .5, 64] }, { t: 38.7, n: 36, cam: [-4.2, -1.8, .55, 5, .2, 1.1, 66], cam2: [-3.8, -1.6, .6, 5, .2, 1.2, 66] }],
  side: [{ t: 19.4, n: 46, cam: [-4.8, -2.0, 1.4, 8, 1.8, 1.2, 48], cam2: [-4.0, -1.8, 1.4, 8, 1.9, 1.2, 48] }, { t: 28.95, n: 44, cam: [-4.6, -2.6, 1.2, 7, 1.4, .8, 50], cam2: [-3.8, -2.8, 1.1, 7, 1.4, .8, 50] }, { t: 38.7, n: 36, cam: [-4.6, -2.0, .55, 6, 1.6, 1.3, 50], cam2: [-4.0, -1.8, .6, 6, 1.6, 1.4, 50] }] };

// the garage: each car in its own city, on a straight, three quarters from the front
const GARAGE = { formula: ['philadelphia', 'golden', 430], philadelphia: ['philadelphia', 'clear', 150], 'san-francisco': ['san-francisco', 'golden', 475], 'las-vegas': ['las-vegas', 'dusk', 612], paris: ['paris', 'golden', 205], tokyo: ['tokyo', 'storm', 172], 'hong-kong': ['hong-kong', 'storm', 288], london: ['london', 'overcast', 158] };
const CAR = [7.4, -4.1, 1.1, -.6, .75, .3, 45], AHEAD = [[1.6, -2.6], [2.8, 2.6], [4.4, -1.6], [6, 2.4], [8, -2]], BEHIND = [[-3, -3], [-5, 3], [-8, -2], [-11, 2], [-14, 0]];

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
    await p.evaluate(skate => { window.__held = true; if (skate) { const S = window.FBSkate, step = S.step; S.step = (r, dt) => step(r, dt, S.auto(r)); } }, skate); await p.waitForTimeout(400);
    // the picture without what is only there to help a driver: the racing line and the landmarks' names
    await p.evaluate(() => window.fbr.run.scene.traverse(o => { const m = o.material; if (!m) return; if (o.isSprite && m.map?.image && m.map.image.width / m.map.image.height > 1.8) Object.defineProperty(o, 'visible', { get: () => false, set() {} }); else if (m.type === 'MeshBasicMaterial' && m.vertexColors && m.transparent && m.depthWrite === false && !o.isInstancedMesh && !o.isPoints && Math.abs(m.opacity - 0.5) < 0.17) o.visible = false; }));
    for (const [k, s] of shots.entries()) {
      await p.evaluate(([s, skate, pack]) => { const r = window.fbr.run; r.look2 = null; if (skate) { r.stepped ||= 0; while (r.stepped < s.t * 30 - 12) { window.FBSkate.step(r, 1 / 30); r.events.length = 0; r.stepped++; } return; }
        const n = r.track.n, me = r.cars[r.cars.length - 1]; r.go = true; r.over = false; r.t0 = -1e9; r.shot = null; r.aid = { steer: true, brake: true };
        const put = (q, j, lane, v) => { const f = ((j % n) + n) % n, a = Math.floor(f), z = r.track.P[a], u = f - a; q.x = z.x + z.tx * z.d * u - z.ty * lane; q.y = z.y + z.ty * z.d * u + z.tx * lane; q.h = q.ph = Math.atan2(z.ty, z.tx); q.idx = q.prog = a; q.s = z.s + z.d * u; q.lane = q.at = q.off = lane; q.v = q.pv = v; q.done = 0; };
        put(me, s.i, 0.4, 62); r.off = r.line = 0.4; r.cam = r.wasH = me.h; r.slip = 0; r.cars.filter(q => !q.me).forEach((q, i) => put(q, s.i + pack[i][0], pack[i][1], 62)); }, [s, skate, car ? BEHIND : AHEAD]);
      for (let f = skate ? -12 : -3; f < s.n; f++) { const jpg = await p.evaluate(([f, s, skate]) => { const r = window.fbr.run, u0 = Math.max(0, f) / Math.max(1, s.n - 1), u = skate ? u0 : u0 * u0 * (3 - 2 * u0); let x, y, h, z = 0;
          if (skate) { r.stepped++; const me = r.me, q = window.FBSkate.at(r.course, me.s); h = Math.atan2(q.ty, q.tx); x = q.x - q.ty * me.off; y = q.y + q.tx * me.off; z = me.z; } else { const me = r.cars[r.cars.length - 1]; ({ x, y, h } = me); }
          const hill = skate ? a => window.FBSkate.at(r.course, r.me.s + a).z || 0 : () => 0, c = r.look2 ||= { h, z }; let d = h - c.h; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; c.h += d * 0.13; c.z += (z - c.z) * 0.4;
          const v = s.cam.map((a, i) => a + (s.cam2[i] - a) * u), cs = Math.cos(c.h), sn = Math.sin(c.h), at = (a, b, up) => [x + cs * a - sn * b, y + sn * a + cs * b, up + hill(a)]; r.eye = [...at(v[0], v[1], v[2] + c.z * 0.45), ...at(v[3], v[4], v[5] + c.z * 1.05), v[6]];
          window.__tick(1000 / 30); return f < 0 ? null : document.querySelector('.fbr-gl').toDataURL('image/jpeg', 0.97).split(',')[1]; }, [f, s, skate]);
        if (jpg) writeFileSync(`${dir}/${k}-${String(f).padStart(4, '0')}.jpg`, Buffer.from(jpg, 'base64')); }
    }
  } finally { await b.close(); }
  if (car) { execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', `${dir}/0-0000.jpg`, '-vf', 'scale=900:-2', '-q:v', '5', new URL(`${name}.jpg`, OUT).pathname]); rmSync(dir, { recursive: true, force: true }); return console.log(name); }
  const mp4 = new URL(`${name}.mp4`, OUT).pathname, still = new URL(`${name}.jpg`, OUT).pathname, first = readdirSync(dir).sort()[0], to = quick ? `${tmpdir()}/${name}.mp4` : mp4;
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-framerate', '30', '-pattern_type', 'glob', '-i', `${dir}/*.jpg`, '-vf', 'hqdn3d=1.5:1.5:3:3,format=yuv420p', '-c:v', 'libx264', '-preset', 'slower', '-profile:v', 'high', '-crf', '29', '-maxrate', '1900k', '-bufsize', '2600k', '-movflags', '+faststart', '-an', to]);
  if (!quick) execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', `${dir}/${first}`, '-q:v', '6', still]); else copyFileSync(`${dir}/${first}`, `${tmpdir()}/${name}.jpg`);
  rmSync(dir, { recursive: true, force: true }); console.log(name, (statSync(to).size / 1e6).toFixed(2) + ' MB', quick ? to : '');
}
const jobs = []; for (const cut of ['up', 'side']) { for (const [city, [sky, a, z, other]] of Object.entries(CITIES)) { const S = cut === 'up' ? UP : SIDE; jobs.push([`${city}-${cut}`, city, sky, cut, [{ i: a, n: 78, ...S[0] }, { i: z, n: 48, ...(other ? other[cut] : S[1]) }]]); } jobs.push([`skate-${cut}`, 'skate', 'golden', cut, SKATE[cut]], [`skate-san-francisco-${cut}`, 'skate-san-francisco', 'golden', cut, HILL[cut]]); }
// the crew (story.js), each photographed on the street they are met on: metres along the run, which side, and the camera round them
const CREW = { nia: ['skate', 110, -1], sal: ['skate', 232, 1], tasha: ['skate', 330, -1], dre: ['skate', 760, 1], mari: ['skate-san-francisco', 60, 1], june: ['skate-san-francisco', 202, -1], wes: ['skate-san-francisco', 302, 1], theo: ['skate-san-francisco', 925, 1] };
async function portraits(list) {
  for (const page of [...new Set(list.map(id => CREW[id][0]))]) { const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
    try { const p = await (await b.newContext({ viewport: { width: 640, height: 896 }, deviceScaleFactor: 1 })).newPage(); p.on('pageerror', e => console.log('crew', 'page error', e.message)); await p.addInitScript(() => { const S = (k, v) => localStorage.setItem('fbrace.' + k, JSON.stringify(v)); S('quality', 3); S('sound', false); S('progress', { wins: {}, rewards: [], receipts: [], car: 'formula', story: Object.fromEntries(['nia', 'sal', 'tasha', 'dre', 'mari', 'june', 'wes', 'theo'].map(k => [k, { step: 3, on: false }])) }); }); // everybody has joined, so no pin is up
      await p.goto(base + '/race'); await p.waitForSelector('.fbr-home.in'); await p.click(`[data-to="${await p.evaluate(id => [...document.querySelectorAll('.fbr-page')].findIndex(x => x.dataset.page === id), page)}"]`); await p.waitForSelector(`.fbr-page.on[data-page="${page}"]`); await p.click('[data-play]'); await p.waitForSelector('.fbr-hud', { timeout: 180000 }); await p.addStyleTag({ content: '.fbr-hud,.fbr-reel,.fbr-wipe{display:none!important}' }); await p.waitForFunction(() => window.fbr.run && window.fbr.run.scene && window.fbr.run.people(), null, { timeout: 120000 });
      await p.evaluate(() => { const step = window.FBSkate.step; window.FBSkate.step = (r, dt) => { r.over = false; return void step; }; window.fbr.run.scene.traverse(o => { if (o.isSprite) o.visible = false; }); });
      for (const id of list.filter(id => CREW[id][0] === page)) { const jpg = await p.evaluate(async ([id, at, side, page, base]) => { const r = window.fbr.run, S = window.FBSkate, { T, SK, gltf, spots } = r.people(), who = window.FBStory.CAST.find(x => x.id === id), q = S.at(r.course, at), P = window.FBPitch.place(r.course, S.at, { at, side, off: who.off || (page.includes('san') ? 11.6 : 9.9) }, null, [1.2, 1.2]), up = () => q.z || 0; r.me.s = at - 12; r.me.off = -side * 4;
          const v = window.FBFolk.build(T, r.scene, P, { person: { ...who, holds: who.holds === 'bag' ? 'bag' : who.holds }, ground: up }); v.people(gltf, SK, { gltf: await window.FBPlayer.person(T, base, id, gltf) }); v.hush(); for (const p of spots) if (p.view.npc) { p.view.group.visible = false; p.view.idle = () => {}; } for (let k = 0; k < 40; k++) { v.idle(0.033, 20, 0, true, false); v.npc.update(0.033, { x: 0, y: 0, z: 0, h: side * -Math.PI / 2, v: 0, act: 'run', t: 1, look: side * -0.42, ball: who.holds ? [0.30, 0, who.holds === 'camera' ? 1.24 : 0.96] : null, hold: true }); } const c = Math.cos(P.h), s = Math.sin(P.h), w = (a, b) => [P.x + a * c - b * s, P.y + a * s + b * c], out = -side, e = w(-0.95, out * 1.55), t = w(0.02, 0), z = up(); r.eye = [e[0], e[1], z + 1.52, t[0], t[1], z + 1.40 * who.look.size, 34]; v.idle = () => {};
          for (let k = 0; k < 14; k++) await new Promise(ok => requestAnimationFrame(ok)); const url = await new Promise(ok => requestAnimationFrame(() => ok(document.querySelector('.fbr-gl').toDataURL('image/jpeg', 0.95)))); v.group.visible = false; return url.split(',')[1]; }, [id, CREW[id][1], CREW[id][2], page, base + '/race']);
        const raw = `${tmpdir()}/crew-${id}.jpg`; writeFileSync(raw, Buffer.from(jpg, 'base64')); execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', raw, '-vf', 'scale=480:-2', '-q:v', '4', new URL(`crew-${id}.jpg`, OUT).pathname]); console.log('crew-' + id); }
    } finally { await b.close(); } }
}
{ const list = Object.keys(CREW).filter(id => !only || `crew-${id}`.startsWith(only)); if (list.length) await portraits(list); }
for (const [car, [city, sky, i]] of Object.entries(GARAGE)) jobs.push([`car-${car}`, city, sky, 'car', [{ i, n: 1, cam: CAR, cam2: CAR }], car]);
for (const j of jobs) if (!only || (only.startsWith('=') ? j[0] === only.slice(1) : j[0].includes(only))) await shoot(...j);
