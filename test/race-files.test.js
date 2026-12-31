// The game's files as the hub sends them: every one under the build's own address and kept for good, so a phone and the CDN hold them,
// and one visit never mixes two versions (src/race-routes.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { gunzipSync } from 'node:zlib';
import Fastify from 'fastify';
import { registerRaceRoutes } from '../src/race-routes.js';
import { IMMUTABLE_CC } from '../src/page-cache.js';
import { robotsTxt } from '../src/guard.js';

const app = Fastify(); registerRaceRoutes(app, { pool: { query: async () => ({ rows: [] }) }, env: {}, throttle: () => true, log: { warn() {}, info() {}, error() {} } });
const get = (url, headers = {}) => app.inject({ url, headers });

test('the game is told its build, and everything it asks for under it is kept for good', async () => {
  const js = await get('/race/game.js'), build = /const BUILD = '([0-9a-f]{12})';/.exec(js.body)?.[1]; assert.ok(build, 'game.js carries the build'); assert.equal(js.headers['cache-control'], 'public, max-age=300', 'and is itself asked for again');
  assert.equal((js.body.match(/const BUILD = /g) || []).length, 1); assert.ok(js.body.includes("+ (BUILD && '/b/' + BUILD)"));
  for (const f of ['look.js', 'traffic.js', 'circuits.json', 'real/skater.glb', 'real/philadelphia.json', 'voices/voices.json', 'film/philadelphia-up.mp4', 'vendor/three/build/three.module.js', 'vendor/three/examples/jsm/lights/SunLight.js', 'vendor/three/examples/jsm/lights/SunLightShadow.js', 'vendor/three/examples/jsm/postprocessing/Pass.js', 'vendor/three/examples/jsm/libs/basis/basis_transcoder.wasm']) { const a = await get(`/race/b/${build}/${f}`), b = await get(`/race/${f}`), old = await get(`/race/b/000000000000/${f}`);
    assert.equal(a.statusCode, 200, f); assert.equal(a.headers['cache-control'], IMMUTABLE_CC, f); assert.equal(a.headers['access-control-allow-origin'], '*', f); assert.equal(b.statusCode, 200, f);
    assert.equal(old.statusCode, 200, `${f}: a page still open on the last build is not left without it`); if (!f.startsWith('vendor/')) { assert.doesNotMatch(old.headers['cache-control'], /immutable/, f); assert.ok(a.rawPayload.equals(b.rawPayload), f); } }
  assert.equal((await get(`/race/b/${build}/nothing.js`)).statusCode, 404); assert.equal((await get(`/race/b/${build}/vendor/three/../../../package.json`)).statusCode, 404);
});

test('one copy of three.js to a visit: the add-ons name the one the game loaded', async () => {
  const build = /const BUILD = '([0-9a-f]{12})';/.exec((await get('/race/game.js')).body)[1], f = 'vendor/three/examples/jsm/loaders/GLTFLoader.js', kept = (await get(`/race/b/${build}/${f}`)).body, plain = (await get(`/race/${f}`)).body, old = (await get(`/race/b/000000000000/${f}`)).body;
  assert.ok(kept.includes(`from '/race/b/${build}/vendor/three/build/three.module.js'`) && !kept.includes("from '/race/vendor/")); assert.ok(plain.includes("from '/race/vendor/three/build/three.module.js'")); assert.ok(old.includes("from '/race/b/000000000000/vendor/three/build/three.module.js'"), 'a page on the last build keeps to its own copy');
});

test('a film is still handed over in pieces under the build\'s address, and what has not changed is not sent again', async () => {
  const build = /const BUILD = '([0-9a-f]{12})';/.exec((await get('/race/game.js')).body)[1], u = `/race/b/${build}/film/philadelphia-up.mp4`, part = await get(u, { range: 'bytes=0-99' }); assert.equal(part.statusCode, 206); assert.equal(part.rawPayload.length, 100); assert.match(part.headers['content-range'], /^bytes 0-99\//);
  const tag = (await get(`/race/b/${build}/look.js`)).headers.etag; assert.equal((await get(`/race/b/${build}/look.js`, { 'if-none-match': tag })).statusCode, 304);
});

test('a person is sent packed to a browser that can unpack it, and arrives the same', async () => {
  const u = '/race/real/crew-lou.glb', whole = await get(u), small = await get(u, { 'accept-encoding': 'gzip, br' }); assert.equal(whole.statusCode, 200); assert.equal(whole.headers['content-encoding'], undefined); assert.match(whole.headers.vary, /accept-encoding/i);
  assert.equal(small.headers['content-encoding'], 'gzip'); assert.ok(small.rawPayload.length < whole.rawPayload.length * 0.6, `${small.rawPayload.length} of ${whole.rawPayload.length}`); assert.ok(gunzipSync(small.rawPayload).equals(whole.rawPayload));
});

test("the game's link shows a picture and a title where it is posted", async () => {
  const page = (await get('/race')).body, tag = p => new RegExp(`<meta (?:property|name)="${p}" content="([^"]+)"`).exec(page)?.[1];
  assert.equal(tag('og:title'), 'City Circuit'); assert.match(tag('og:image'), /^https:\/\/.+\.jpg/); assert.equal(tag('twitter:card'), 'summary_large_image'); assert.ok(tag('og:description').length > 20);
  // LinkedIn asks robots.txt first; with no line for the page it says "link preview unavailable"
  const everyone = robotsTxt().split('User-agent: *')[1]; assert.match(everyone, /^Allow: \/race\$$/m); assert.match(everyone, /^Allow: \/race\?$/m); assert.match(everyone, /^Disallow: \/$/m);
});
