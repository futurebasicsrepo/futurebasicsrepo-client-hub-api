// The Trading floor section of the work console (src/trading-routes.js, src/trading.html, docs/trading-floor.md). It is the owners' own:
// these checks are that nobody else is shown it or told where it lives, that the page may frame the floor and nothing by name, and
// that the menu, the page and the service agree on the parts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import Fastify from 'fastify';
import { registerTradingRoutes, tradingConfig, cleanBase, frameSources, pageRules, FLOOR_VIEWS } from '../src/trading-routes.js';
import { createStaffAccess, MODULE_IDS } from '../src/staff-access.js';

const read = f => readFileSync(new URL('../src/' + f, import.meta.url), 'utf8');
const OWN = '00000000-0000-4000-8000-000000000001', SAM = '00000000-0000-4000-8000-000000000002';
const PEOPLE = { [OWN]: { email: 'kyle@thefuturebasics.com', modules: null, blocked: null }, [SAM]: { email: 'sam@thefuturebasics.com', modules: MODULE_IDS, blocked: false } };

// a server with the real access rules and a stand-in sign-in: "Bearer <user id>" is staff, "Bearer client" is a client
async function server(env = {}) {
  const app = Fastify();
  const staffAccess = createStaffAccess({ pool: { query: async (_sql, [id]) => ({ rows: PEOPLE[id] ? [PEOPLE[id]] : [] }) }, getSetting: async () => null, setSetting: async () => {}, env: {} });
  const authenticate = async (req, reply) => {
    const t = String(req.headers.authorization || '').replace(/^Bearer /, '');
    if (!t) return reply.code(401).send({ error: 'Sign in' });
    req.auth = t === 'client' ? { sub: 'c1', role: 'client' } : { sub: t, role: 'admin' };
    if (req.auth.role === 'admin') { const no = await staffAccess.check(req); if (no) return reply.code(no.status).send(no.body); }
  };
  const adminOnly = async (req, reply) => { if (req.auth?.role !== 'admin') return reply.code(403).send({ error: 'Future Basics admin access required' }); };
  registerTradingRoutes(app, { authenticate, adminOnly, staffAccess, env });
  await app.ready();
  return app;
}
const get = (app, url, token) => app.inject({ method: 'GET', url, headers: token ? { authorization: 'Bearer ' + token } : {} });

test('an address from a setting is kept as an https origin, and anything else falls back', () => {
  assert.equal(cleanBase('https://floor.example.com/some/page?x=1#digest', 'https://d'), 'https://floor.example.com');
  for (const bad of ['', undefined, 'http://floor.example.com', 'javascript:alert(1)', 'https://user:pw@floor.example.com', 'not an address']) assert.equal(cleanBase(bad, 'https://d'), 'https://d', String(bad));
  const c = tradingConfig({}); assert.deepEqual(Object.keys(c), ['floor', 'wall', 'family']);
  for (const v of Object.values(c)) assert.match(v, /^https:\/\/[a-z0-9-]+\.up\.railway\.app$/);
  assert.equal(new Set(Object.values(c)).size, 3, 'three different services');
  assert.equal(tradingConfig({ TRADING_WALL_URL: 'https://wall.example.com/' }).wall, 'https://wall.example.com');
});

test('the page may frame the floor, by group on Railway and by name only when a setting points elsewhere', () => {
  assert.deepEqual(frameSources(tradingConfig({})), ['https://*.up.railway.app']);
  assert.deepEqual(frameSources(tradingConfig({ TRADING_FLOOR_URL: 'https://floor.example.com' })), ['https://floor.example.com', 'https://*.up.railway.app']);
  const rules = pageRules(tradingConfig({}));
  assert.match(rules, /frame-src https:\/\/\*\.up\.railway\.app;/); assert.match(rules, /frame-ancestors 'none'/); assert.match(rules, /default-src 'self'/); assert.match(rules, /form-action 'self'/);
  assert.doesNotMatch(rules, /floor-|family-/, 'the rule, which anyone can read, does not name the services');
});

test('the page is a shell that tells a stranger nothing', async () => {
  const app = await server(), r = await get(app, '/trading');
  assert.equal(r.statusCode, 200); assert.match(r.headers['content-type'], /text\/html/); assert.match(r.headers['x-robots-tag'], /noindex/);
  assert.match(r.headers['content-security-policy'], /frame-src https:\/\/\*\.up\.railway\.app;/);
  assert.match(r.body, /<script src="\/console-nav\.js[^"]*" defer><\/script>/, 'it has the console\'s menu');
  assert.match(r.body, /id="needSignin"/);
  for (const v of Object.values(tradingConfig({}))) { const host = new URL(v).hostname; assert.ok(!r.body.includes(host) && !JSON.stringify(r.headers).includes(host), 'no address of the floor in the page or its headers'); }
  assert.doesNotMatch(r.body, /railway/i);
  await app.close();
});

test('only an owner is told where the floor is', async () => {
  const app = await server();
  assert.equal((await get(app, '/v1/trading/config')).statusCode, 401, 'signed out');
  assert.equal((await get(app, '/v1/trading/config', 'client')).statusCode, 403, 'a client');
  const sam = await get(app, '/v1/trading/config', SAM); assert.equal(sam.statusCode, 403, 'staff with every module'); assert.equal(sam.json().code, 'OWNER_ONLY'); assert.doesNotMatch(sam.body, /railway/);
  const own = await get(app, '/v1/trading/config', OWN); assert.equal(own.statusCode, 200); assert.equal(own.headers['cache-control'], 'no-store');
  assert.deepEqual(own.json(), { ...tradingConfig({}), views: FLOOR_VIEWS });
  await app.close();
  const moved = await server({ TRADING_FAMILY_URL: 'https://family.example.com/join' });
  assert.equal((await get(moved, '/v1/trading/config', OWN)).json().family, 'https://family.example.com');
  assert.match((await get(moved, '/trading')).headers['content-security-policy'], /frame-src https:\/\/\*\.up\.railway\.app https:\/\/family\.example\.com;/);
  await moved.close();
});

test('the route refuses a person who is not an owner even if the sign-in check let them through', async () => {
  const app = Fastify(), through = async req => { req.auth = { sub: SAM, role: 'admin' }; };
  const staffAccess = { reachOf: async () => ({ owner: false }) };
  registerTradingRoutes(app, { authenticate: through, adminOnly: async () => {}, staffAccess, env: {} }); await app.ready();
  const r = await app.inject({ method: 'GET', url: '/v1/trading/config' }); assert.equal(r.statusCode, 403); assert.equal(r.json().code, 'OWNER_ONLY');
  await app.close();
});

test('the menu, the page and the service agree on the parts, and every part is for the owners', () => {
  const nav = read('console-nav.js'), page = read('trading.html');
  const section = /\{ id: 'trading', label: 'Trading floor'[\s\S]*?\}\] \},/.exec(nav)?.[0] || '';
  const items = [...section.matchAll(/\{ label: '[^']+', href: '\/trading#([a-z]+)'([^}]*)\}/g)];
  assert.deepEqual(items.map(m => m[1]), [...FLOOR_VIEWS, 'wall', 'family']);
  for (const m of items) assert.match(m[2], /owner: true/, `${m[1]} is owners only`);
  assert.match(nav, /'\/trading': 'floor'/, 'the page opens on the floor');
  assert.match(nav, /p === '\/trading' && !owner/, 'anyone else who opens the page gets a notice');
  const names = /const NAMES = \{([^}]+)\}/.exec(page)[1].split(',').map(s => s.split(':')[0].trim());
  assert.deepEqual(names, [...FLOOR_VIEWS, 'wall', 'family']);
  // the frame cannot move the console to another address, and the page listens to the floor's own address only
  const sandbox = /<iframe[^>]*sandbox="([^"]+)"/.exec(page)[1].split(' ');
  assert.ok(!sandbox.some(s => s.startsWith('allow-top-navigation')) && sandbox.includes('allow-scripts') && sandbox.includes('allow-same-origin'));
  assert.match(page, /e\.origin !== C\.floor/);
});
