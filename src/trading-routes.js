// The trading floor in the work console (Trading floor in the menu, src/trading.html at /trading, docs/trading-floor.md): the owners'
// family practice trading desks. They run as three small services of their own, outside this one; the console only shows their pages
// in a frame, under its own menu.
//
//   GET /trading              the page: an empty shell with the console's menu, like every console page
//   GET /v1/trading/config    owners only: { floor, wall, family, views }, the addresses the page frames and the floor's sections
//
// Nothing about trading is kept or decided here: no keys, no orders, no money, no table. The floor has its own sign-in for anything that
// changes it (the family code, which this service never sees).
//
// Owners only, twice: the menu shows the section to owners (console-nav.js), and the addresses are served to owners (the 'owner' rule
// for /v1/trading in staff-access.js, checked again here). The page holds no address, and its frame rule names a host only when one of
// the three settings points away from Railway, so the shell tells someone who is not signed in as an owner nothing.
import { readFileSync } from 'node:fs';
import { versionAssets, guardPage } from './page-cache.js';

// where the three services are unless a setting says otherwise: TRADING_FLOOR_URL, TRADING_WALL_URL, TRADING_FAMILY_URL
const DEFAULTS = { floor: 'https://floor-production-48831402.up.railway.app', wall: 'https://floor-wall-production.up.railway.app', family: 'https://family-production-eadec1f5.up.railway.app' };
// the floor's own sections, in its order. The console's tabs are these, then the chart wall and the family page (console-nav.js).
export const FLOOR_VIEWS = ['floor', 'digest', 'desks', 'record', 'signals', 'accounts'];
const RAILWAY = /\.up\.railway\.app$/;

// One address from a setting, as the origin alone: https, no sign-in written into it, and any path, query or #part dropped. Anything else is the fallback.
export function cleanBase(value, fallback) {
  try { const u = new URL(String(value ?? '').trim()); return u.protocol === 'https:' && !u.username && !u.password ? u.origin : fallback; } catch { return fallback; }
}
export function tradingConfig(env = process.env) {
  return { floor: cleanBase(env.TRADING_FLOOR_URL, DEFAULTS.floor), wall: cleanBase(env.TRADING_WALL_URL, DEFAULTS.wall), family: cleanBase(env.TRADING_FAMILY_URL, DEFAULTS.family) };
}
// What the page may frame. Services on Railway are let in as a group, so the rule, which anyone can read, does not give their addresses away.
export function frameSources(cfg) {
  return [...new Set(Object.values(cfg).map(o => (RAILWAY.test(new URL(o).hostname) ? 'https://*.up.railway.app' : o)))];
}
// The console's usual page rules, plus the frames. Every other console page may frame nothing.
export function pageRules(cfg) {
  return `upgrade-insecure-requests; default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob: https:; connect-src 'self' https://thefuturebasics.com; frame-src ${frameSources(cfg).join(' ')}; frame-ancestors 'none'; base-uri 'self'; form-action 'self'`;
}

export function registerTradingRoutes(app, { authenticate, adminOnly, staffAccess = null, env = process.env }) {
  const cfg = tradingConfig(env), rules = pageRules(cfg);
  const page = guardPage(versionAssets(readFileSync(new URL('./trading.html', import.meta.url), 'utf8')));
  app.get('/trading', async (req, reply) => reply.type('text/html; charset=utf-8').header('X-Robots-Tag', 'noindex, nofollow, noarchive').header('content-security-policy', rules).send(page));
  app.get('/v1/trading/config', { preHandler: [authenticate, adminOnly] }, async (req, reply) => {
    const who = req.staff || (staffAccess ? await staffAccess.reachOf(req.auth) : null);
    if (!who?.owner) return reply.code(403).send({ error: 'Only Danielle and Kyle can open the trading floor.', code: 'OWNER_ONLY' });
    reply.header('cache-control', 'no-store');
    return { ...cfg, views: FLOOR_VIEWS };
  });
}
