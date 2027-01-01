// The made-up things in the adverts (src/race/ads.js): a deck, a helmet, a bicycle and a scooter, photographed from the game's own models in a small
// studio and cut out from the background. None is clothing or a shoe (those on a poster are the shop's own products, read live), none is a product the
// shop sells, and none is anybody else's.
//   node scripts/race/ads/shots.mjs      needs playwright and a Chromium; writes src/race/real/ad-<what>.webp
// Each is at most 560 px on its longer side (760 with somebody in it), trimmed to what is in it.
import http from 'node:http'; import { readFileSync } from 'node:fs'; import { createRequire } from 'node:module'; import { fileURLToPath } from 'node:url'; import sharp from 'sharp';
const ROOT = fileURLToPath(new URL('../../../', import.meta.url)), need = createRequire(import.meta.url); let pw; try { pw = need('playwright'); } catch { pw = need('/opt/node22/lib/node_modules/playwright'); }
const S = 1120, LONG = 560, TALL = 760;
// what: [the kind of thing, how it is turned or painted, where the camera looks, where it is, how wide it sees]
// The first four are the thing alone. The others are somebody with it: one of the game's own people (src/race/story.js), in the game's own clothes.
const SHOTS = {
  deck: ['board', [-1.0, 0.0, 0.62], [0, 0, 0.42], [0, -1.55, 0.62], 25],
  lid: ['lid', null, [0, 0, 0.32], [0, -0.92, 0.42], 25],
  bicycle: ['two', ['bicycle', 0xc1121f], [0.02, 0, 0.56], [1.9, -3.4, 1.2], 25],
  scooter: ['two', ['scooter', 0xe9e6dc], [0.02, 0, 0.58], [2.0, -3.1, 1.2], 25],
  'deck-on': ['carry', ['dre', 1.5], [0, 0, 0.92], [2.6, -2.5, 1.0], 26],
  'lid-on': ['holds', ['tasha'], [0, 0, 0.9], [3.5, -2.3, 1.1], 27],
  'bicycle-on': ['rides', ['wes', 'bicycle', 0xc1121f, 0.9], [0.25, 0, 0.88], [2.2, -4.0, 1.15], 24],
  'scooter-on': ['rides', ['june', 'scooter', 0xe9e6dc, 0], [0.2, 0, 0.74], [2.6, -4.4, 1.3], 24],
};
const PAGE = `<!doctype html><meta charset=utf-8><script type="importmap">{"imports":{"three":"/three/build/three.module.js"}}</script><script src="/race/wordmark.js"></script><script src="/race/gear.js"></script><script src="/race/twos.js"></script><script src="/race/player.js"></script><script src="/race/story.js"></script><script type="module">
import * as T from 'three'; import * as SK from '/three/examples/jsm/utils/SkeletonUtils.js'; import { GLTFLoader } from '/three/examples/jsm/loaders/GLTFLoader.js'; import { KTX2Loader } from '/three/examples/jsm/loaders/KTX2Loader.js';
const r = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, alpha: true }); r.setSize(${S}, ${S}); r.setClearColor(0x000000, 0); r.toneMapping = T.ACESFilmicToneMapping; r.outputColorSpace = T.SRGBColorSpace; document.body.append(r.domElement);
// a studio: a big soft light above and in front, a cool one to fill the other side, and one behind to lift the edges
const studio = () => { const s = new T.Scene(); s.add(new T.HemisphereLight(0xffffff, 0x8a8680, 2.0)); for (const [c, i, x, y, z] of [[0xfff4e6, 3.0, 2, -3, 4], [0xdde8ff, 1.1, -3, -1, 2], [0xffffff, 1.6, -1, 3, 3]]) { const l = new T.DirectionalLight(c, i); l.position.set(x, y, z); s.add(l); } return s; };
// one of the game's people, as the game dresses them
const k2 = new KTX2Loader().setTranscoderPath('/three/examples/jsm/libs/basis/').detectSupport(r); window.FBPictures = { model: (l, url) => { l.setKTX2Loader(k2); return l.loadAsync(url); } }; const P = window.FBPlayer, skater = await new GLTFLoader().loadAsync('/race/real/skater.glb');
const someone = async who => { const c = window.FBStory.CAST.find(p => p.id === who), g = await P.person(T, '/race', who, skater), l = c.look; return P.make(T, SK, g, { ...P.kit(T, skater, { shirt: l.shirt, shorts: l.shorts }), skin: l.skin, hair: l.hair, cap: l.cap }, l.size); };
window.shoot = async ([kind, what, at, from, fov]) => { const s = studio();
  if (kind === 'two') { const m = window.FBTwos.build(T, what[0], what[1], {}); m.userData.update(0, { v: 0, steer: 0.5, lat: 0 }); s.add(m); }
  else if (kind === 'board') { const b = window.FBGear.board(T); b.rotation.set(...what); b.position.z = at[2]; s.add(b); }
  else if (kind === 'lid') { const l = window.FBGear.lid(T, { base: 0xf4efe4, flash: 0xc1121f, trim: 0x141416 }); l.position.z = 0.3; l.rotation.z = 2.5; s.add(l); }
  else if (kind === 'carry') { const m = await someone(what[0]), b = window.FBGear.board(T); s.add(m.root, b); for (let k = 0; k < 66; k++) m.update(1 / 60, { x: 0, y: 0, z: 0, h: 0, v: what[1], act: 'carry', t: k / 60 }); m.tuck(b.position, b.quaternion); }
  else if (kind === 'holds') { const m = await someone(what[0]), l = window.FBGear.lid(T, { base: 0xf4efe4, flash: 0xc1121f, trim: 0x141416 }); s.add(m.root, l); const pose = { hip: [0, 0, 0.95], neck: [0.0, 0.02, 1.45], hL: [0.06, 0.30, 0.86], hR: [0.12, -0.27, 0.98], fL: [0.02, 0.13, 0], fR: [-0.03, -0.12, 0] };
    for (let k = 0; k < 50; k++) m.update(1 / 60, { x: 0, y: 0, z: 0, h: 0, v: 0, act: 'posed', t: 1, pose, nod: 0, deck: 0 }); const h = m.hand('r', new T.Vector3()); l.position.set(h.x + 0.02, h.y - 0.09, h.z - 0.05); l.rotation.z = 0.5; }
  else if (kind === 'rides') { const [who, two, coat, turn] = what, b = window.FBTwos.build(T, two, coat, {}), m = await someone(who), R = window.FBTwos.riding(two, turn), rel = p => [p[0] - R.at[0], p[1], p[2]]; b.userData.update(0, { v: 0, steer: 0.5, lat: 0 }); if (b.userData.rider) b.userData.rider(false); s.add(b, m.root);
    for (let k = 0; k < 50; k++) m.update(1 / 60, { x: R.at[0], y: 0, z: 0, h: 0, v: 0, act: 'posed', t: 1, pose: { hip: rel(R.hip), neck: rel(R.neck), hL: rel(R.hL), hR: rel(R.hR), fL: rel(R.fL), fR: rel(R.fR), tL: 0, tR: 0 }, nod: 0, deck: 0 }); }
  const cam = new T.PerspectiveCamera(fov, 1, 0.05, 50); cam.up.set(0, 0, 1); cam.position.set(...from); cam.lookAt(...at); r.render(s, cam); return r.domElement.toDataURL('image/png'); };
document.title = 'ready';</script>`;
const kind = { js: 'text/javascript', wasm: 'application/wasm', glb: 'model/gltf-binary' }, server = http.createServer((q, s) => { const u = q.url.split('?')[0]; if (u === '/') { s.writeHead(200, { 'content-type': 'text/html' }); return s.end(PAGE); } try { const b = readFileSync(ROOT + (u.startsWith('/three/') ? 'node_modules' + u : u.startsWith('/race/vendor/three/') ? 'node_modules' + u.slice(12) : 'src' + u)); s.writeHead(200, { 'content-type': kind[u.split('.').pop()] || 'application/octet-stream' }); s.end(b); } catch { s.writeHead(404); s.end(); } }); await new Promise(r => server.listen(0, '127.0.0.1', r));
const b = await pw.chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }), p = await b.newPage({ viewport: { width: S, height: S } }); p.on('pageerror', e => console.log('page:', e.message)); await p.goto(`http://127.0.0.1:${server.address().port}/`); await p.waitForFunction(() => document.title === 'ready', null, { timeout: 120000 });
const only = process.argv.slice(2), out = {};
for (const [id, shot] of Object.entries(SHOTS)) { if (only.length && !only.includes(id)) continue; const png = Buffer.from((await p.evaluate(a => window.shoot(a), shot)).split(',')[1], 'base64');
  const cut = await sharp(png).trim({ threshold: 2 }).toBuffer({ resolveWithObject: true }), k = (id.endsWith('-on') ? TALL : LONG) / Math.max(cut.info.width, cut.info.height), w = Math.round(cut.info.width * k), h = Math.round(cut.info.height * k);
  await sharp(cut.data).resize(w, h).webp({ quality: 84, alphaQuality: 90 }).toFile(`${ROOT}src/race/real/ad-${id}.webp`); out[id] = [w, h]; console.log(id, w, h); }
await b.close(); server.close(); console.log(JSON.stringify(out));
