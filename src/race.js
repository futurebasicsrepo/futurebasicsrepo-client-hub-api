// City Circuit, the racing game on the shop: the rules the hub holds (src/race-routes.js serves them; the game is src/race/game.js).
//
// The game runs in the shopper's browser, so the hub trusts little of what it is told. What it holds on to:
//   - who is playing: the shop's page signs the signed-in customer's id with a secret the theme and the hub share (customerToken). The hub
//     never takes a customer id on its word.
//   - that a race was run: starting one gets a signed run ticket with its start time; finishing hands it back. A finish sooner than the
//     circuit can be driven, or on a ticket for another city, or a second finish on one ticket, is refused.
//   - what a win is worth: the first win is 10% off, all seven cities 20% off, each once per customer, as a code only that customer can use.
// A player who is not signed in still races. Their win comes back as a signed receipt that their browser keeps and hands in after signing in.
import { createHmac, timingSafeEqual, randomBytes } from 'node:crypto';

export const CITIES = ['philadelphia', 'san-francisco', 'las-vegas', 'paris', 'tokyo', 'hong-kong', 'london'];
export const CARS = ['formula', ...CITIES, 'kessel', 'ironbridge', 'blacktop', 'boulevard', 'volata', 'hairpin', 'spigolo', 'highfield'];
// 'formula' and 'kessel' are there from the start; a podium in a city gives the car with the city's name, and first place there gives one more (src/race/game.js)
export const TIERS = [{ tier: 'first', percent: 10, needs: 1 }, { tier: 'all', percent: 20, needs: CITIES.length }];
export const CODE_DAYS = 30;       // how long a code lasts
const RUN_HOURS = 2, RECEIPT_DAYS = 14, CUSTOMER_HOURS = 48;
const TOP_SPEED = 100;             // m/s: faster than any car in the game, so no honest lap is refused

const b64 = s => Buffer.from(s).toString('base64url'), unb64 = s => Buffer.from(String(s), 'base64url').toString('utf8');
const mac = (secret, text) => createHmac('sha256', String(secret)).update(text).digest('hex');
const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && timingSafeEqual(x, y); };

// a signed note: kind.payload.signature. Reading one back gives the payload, or null when it was not signed here or is another kind
export function seal(secret, kind, payload) { const body = b64(JSON.stringify(payload)); return `${kind}.${body}.${mac(secret, `${kind}.${body}`)}`; }
export function unseal(secret, kind, token) {
  const [k, body, sig] = String(token || '').split('.'); if (k !== kind || !body || !sig || !same(sig, mac(secret, `${k}.${body}`))) return null;
  try { return JSON.parse(unb64(body)); } catch { return null; }
}

// The shop's page: {{ customer.id }}.{{ now }}.{{ id.now | hmac_sha256: secret }} → the customer's id, or null. The secret is the theme's
// setting and the hub's RACE_CUSTOMER_SECRET. Good for two days, so a page left open still works and an old token does not last.
export function customerOf(token, secret, now = Date.now()) {
  const m = /^(\d{1,20})\.(\d{9,11})\.([0-9a-f]{64})$/.exec(String(token || '')); if (!m || !secret) return null;
  const [, id, ts, sig] = m; if (!same(sig, mac(secret, `${id}.${ts}`))) return null;
  const age = now / 1000 - Number(ts); return age > CUSTOMER_HOURS * 3600 || age < -600 ? null : id;
}
export const customerToken = (id, secret, now = Date.now()) => { const ts = Math.floor(now / 1000); return `${id}.${ts}.${mac(secret, `${id}.${ts}`)}`; };

// The unpacker of the game's pictures (Basis Universal, as three.js ships it) writes some of its own functions out as text and has the browser compile
// them, which the hub's page does not allow and should not. The two places are given the same functions written out here. Throws when three.js has
// changed them, so a test says so before a player does.
export function withoutEval(js) {
  const swap = (from, to, body) => { const i = js.indexOf(from), j = js.indexOf(to, i); if (i < 0 || j < 0) throw new Error(`the unpacker has changed: ${from}`); js = js.slice(0, i) + body + js.slice(j + to.length); };
  swap('let[args,invokerFnBody]=createJsInvoker(', 'return createNamedFunction(humanName,invokerFn)', `var invokerFn=function(...given){if(given.length!==argCount-2)throwBindingError('function '+humanName+' called with '+given.length+' arguments, expected '+(argCount-2));var destructors=needsDestructorStack?[]:null,self,wired=[],all=[cppTargetFunc];if(isClassMethodFunc){self=argTypes[1]['toWireType'](destructors,this);all.push(self)}for(var i=0;i<argCount-2;++i){wired[i]=argTypes[i+2]['toWireType'](destructors,given[i]);all.push(wired[i])}var rv=cppInvokerFunc(...all);if(needsDestructorStack)runDestructors(destructors);else for(var i=isClassMethodFunc?1:2;i<argTypes.length;++i)if(argTypes[i].destructorFunction!==null)argTypes[i].destructorFunction(i===1?self:wired[i-2]);if(returns)return argTypes[0]['fromWireType'](rv)};return createNamedFunction(humanName,invokerFn)`);
  swap('var functionBody=`return function (obj, func, destructorsRef, args) {', 'var invokerFunction=newFunc(Function,params)(...args);', `var invokerFunction=(obj,func,destructorsRef,args)=>{var at=0,given=[];for(var i=0;i<argCount;++i){given.push(types[i].readValueFromPointer(args+at));at+=types[i]['argPackAdvance']}var rv=kind===1?reflectConstruct(func,given):kind===0?func.call(obj,...given):func.call(...given);if(!retType.isVoid)return emval_returnValue(retType,destructorsRef,rv)};`);
  if (/newFunc\(Function/.test(js)) throw new Error('the unpacker has changed: it compiles text somewhere else too');
  return js;
}


// a race is at least 3 km: one lap of most circuits, two of the shortest (the game's buildTrack counts laps the same way)
// "bytes=0-1", "bytes=500-", "bytes=-200" against a file of `size` bytes: { from, to }, { bad: true } when it asks past the end, or null when
// there is no range (or one this does not read), which is answered with the whole file
export function byteRange(header, size) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(header || '').trim()); if (!m || (!m[1] && !m[2])) return null;
  const from = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2])), to = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  if (from >= size || (!m[1] && !Number(m[2]))) return { bad: true }; return to < from ? null : { from, to };
}
export const raceMetres = lengthM => Number(lengthM) * Math.max(1, Math.ceil(3000 / Number(lengthM)));
// the least time a race of this length can be driven in
export const leastMs = metres => Math.round(Number(metres) / TOP_SPEED * 1000);

// A finish, checked against its ticket. → { ok: { city, timeMs, position, win } } | { error }
export function checkFinish({ ticket, city, timeMs, position, lengthM, now = Date.now() }) {
  if (!ticket) return { error: 'That race was not started here' };
  if (!CITIES.includes(city) || ticket.city !== city) return { error: 'That race was for another city' };
  const t = Math.round(Number(timeMs)), p = Math.round(Number(position));
  if (!Number.isFinite(t) || !Number.isFinite(p) || p < 1 || p > 6) return { error: 'That result cannot be read' };
  if (now - ticket.at > RUN_HOURS * 3600_000) return { error: 'That race was started too long ago. Race again.' };
  // the lap cannot be quicker than the circuit allows, and cannot have taken longer than the time since it started (with a little slack for clocks)
  if (t < leastMs(lengthM) || t > now - ticket.at + 5000) return { error: 'That time is not possible on this circuit' };
  return { ok: { city, timeMs: t, position: p, win: p <= 3 } };
}
// ---- the skate run: a second way to play a city, for points (src/race/skate.js). A run that reaches its target is a win. ----
export const SKATE = ['philadelphia', 'san-francisco'];                     // the cities with a skate run
export const skateKey = city => `skate-${city}`;             // how a skate win is kept beside the race wins
export const isSkateKey = key => SKATE.some(c => skateKey(c) === key);
const SKATE_TOP = 24, SKATE_RATE = 6000;                     // m/s no skater in the game reaches, and points a second no run can average
// A skate run, checked against its ticket. → { ok: { city (the key it is kept under), timeMs, position: 1, score, win } } | { error }
export function checkSkate({ ticket, city, score, timeMs, metres, target, now = Date.now() }) {
  if (!ticket || ticket.mode !== 'skate') return { error: 'That run was not started here' };
  if (!SKATE.includes(city) || ticket.city !== city) return { error: 'That run was for another city' };
  const t = Math.round(Number(timeMs)), pts = Math.round(Number(score));
  if (!Number.isFinite(t) || !Number.isFinite(pts) || pts < 0) return { error: 'That result cannot be read' };
  if (now - ticket.at > RUN_HOURS * 3600_000) return { error: 'That run was started too long ago. Skate again.' };
  // the run cannot be quicker than the street is long, cannot have taken longer than the time since it started, and cannot have scored faster than any run can
  if (t < Number(metres) / SKATE_TOP * 1000 || t > now - ticket.at + 5000) return { error: 'That time is not possible on this run' };
  if (pts > t / 1000 * SKATE_RATE) return { error: 'That score is not possible on this run' };
  return { ok: { city: skateKey(city), timeMs: t, position: 1, score: pts, win: pts >= Number(target) } };
}

export const receiptFresh = (r, now = Date.now()) => Boolean(r && (CITIES.includes(r.city) || isSkateKey(r.city)) && now - r.at < RECEIPT_DAYS * 86400_000);

// which rewards a player has earned and not been given: wins is the list of cities won, given the tiers already issued
// (a skate run won counts as a first win; winning every city means every city's race)
export function owed(wonCities, given = []) { const n = new Set(wonCities.filter(c => CITIES.includes(c))).size, skated = wonCities.some(isSkateKey); return TIERS.filter(t => (t.tier === 'first' ? n >= 1 || skated : n >= t.needs) && !given.includes(t.tier)); }
// a code that reads well aloud and is hard to guess: RACE10-7KQ2MX
export function newCode(percent, rand = randomBytes) { const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; return `RACE${percent}-${[...rand(6)].map(b => A[b % A.length]).join('')}`; }

// what the game is told about a player
// ---- how runs go on people's devices: counted by the day, nothing about who ----
// began: a run was chosen. ready: it reached the lights. stopped: the browser took the picture away (once a run). back: it came back by itself.
// refused: the player had to be told to open a new tab. closed: the browser closed the whole page, and it opened again on that run
export const HEALTH = ['began', 'ready', 'stopped', 'back', 'refused', 'closed'];
export const deviceOf = ua => (/iPhone|iPod/.test(ua || '') ? 'iPhone' : /iPad/.test(ua || '') ? 'iPad' : /Android/.test(ua || '') ? 'Android' : 'Computer');
// rows of { kind, city, device, event, n } → the whole, and the same by city and by device, the ones that stop most often first. rate: of the runs begun, how many lost
// the picture or the page
export function healthOf(rows = []) {
  const blank = () => Object.fromEntries(HEALTH.map(e => [e, 0])), all = blank(), by = { city: new Map(), device: new Map() };
  for (const r of rows) { if (!HEALTH.includes(r.event)) continue; const n = Number(r.n) || 0; all[r.event] += n; for (const [k, key] of [['city', `${r.city}|${r.kind}`], ['device', r.device]]) { if (!by[k].has(key)) by[k].set(key, blank()); by[k].get(key)[r.event] += n; } }
  const sum = c => ({ ...c, lost: c.stopped + c.closed, rate: c.began ? Math.min(1, (c.stopped + c.closed) / c.began) : null }), list = (m, name) => [...m].map(([k, c]) => ({ ...name(k), ...sum(c) })).sort((a, b) => (b.rate ?? 0) - (a.rate ?? 0) || b.began - a.began);
  return { ...sum(all), cities: list(by.city, k => ({ city: k.split('|')[0], kind: k.split('|')[1] })), devices: list(by.device, k => ({ device: k })) };
}

// ---- the drops: what is sold in the game and not (or not yet) on the website (docs/race.md, "The drops") ----
// Each is an ordinary product in the shop that is active and carries one of these tags: `game-only` for a thing that is only ever sold in
// the game, `game-early` for one that is sold in the game before the website has it. Neither is published to the online store while it is
// a drop. One each: a player's checkout is their own, and what is in it is held for them for a while. The newest is the one in the case.
export const DROP_TAGS = { only: 'game-only', early: 'game-early' }, DROP_TAG = DROP_TAGS.only, DROP_HOLD_MIN = 30, DROPS_MOST = 6;
export const dropQuery = (tags = DROP_TAGS) => `(${Object.values(tags).map(t => `tag:'${t}'`).join(' OR ')}) AND status:active`;
// the shop's records → the drops, the newest first; `tags` may rename the two tags
export const dropsOf = (nodes, tags = DROP_TAGS) => (Array.isArray(nodes) ? nodes : []).map(p => dropOf(p, tags)).filter(Boolean).slice(0, DROPS_MOST);
const gidTail = id => String(id || '').split('/').pop();
// The shop's record of the product → what the game is told of it, or nothing if it is not on sale.
// left: how many there are in all (null when the shop does not count them). A size's `left` is whether it can be bought.
export function dropOf(p, tags = DROP_TAGS) {
  if (!p || p.status !== 'ACTIVE' || !p.id) return null; const has = t => (p.tags || []).some(x => String(x).toLowerCase() === String(t).toLowerCase()), kind = has(tags.only) ? 'only' : has(tags.early) ? 'early' : null; if (!kind) return null;
  const sizes = (p.variants?.nodes || []).filter(v => v && v.id).map(v => { const counted = v.inventoryItem?.tracked !== false && v.inventoryPolicy !== 'CONTINUE', n = Number(v.inventoryQuantity);
    return { id: gidTail(v.id), name: /default title/i.test(v.title || '') ? 'One size' : String(v.title || ''), price: Number(v.price) || 0, count: counted ? Math.max(0, Number.isFinite(n) ? n : 0) : null }; });
  if (!sizes.length) return null;
  const text = String(p.description || '').replace(/\s+/g, ' ').trim(), m = text.match(/^.{12,}?[.!?](?=\s|$)/), one = m ? m[0] : text, note = one.length <= 90 ? one : one.slice(0, 88).replace(/\s+\S*$/, '') + '…';
  return { id: gidTail(p.id), kind, title: String(p.title || ''), type: String(p.productType || ''), note, image: p.featuredMedia?.preview?.image?.url || '', price: Math.min(...sizes.map(s => s.price)),
    sizes: sizes.map(s => ({ id: s.id, name: s.name, price: s.price, left: s.count == null || s.count > 0 })), left: sizes.every(s => s.count != null) ? sizes.reduce((a, s) => a + s.count, 0) : null };
}
// One of it, for one customer, held for them: what the shop is asked to make a checkout from
export const dropOrder = ({ variant, customer, now = Date.now() }) => ({ lineItems: [{ variantId: `gid://shopify/ProductVariant/${variant}`, quantity: 1 }], purchasingEntity: { customerId: `gid://shopify/Customer/${customer}` },
  reserveInventoryUntil: new Date(now + DROP_HOLD_MIN * 60_000).toISOString(), tags: ['city-circuit', 'city-circuit-drop'], note: 'Bought in City Circuit: the product that is only sold in the game.', customAttributes: [{ key: 'From', value: 'City Circuit' }] });
// A checkout made a while ago no longer holds anything: it is made again
export const dropHeld = (claim, now = Date.now()) => Boolean(claim && claim.url && !claim.bought_at && now - new Date(claim.updated_at).getTime() < DROP_HOLD_MIN * 60_000);

export function progressOf(wins = [], rewards = []) {
  return { wins: Object.fromEntries(wins.map(w => [w.city, { bestMs: Number(w.best_ms), pos: Number(w.position) }])),
    rewards: rewards.filter(r => r.code).map(r => ({ tier: r.tier, percent: Number(r.percent), code: r.code, expires: r.expires_at, sent: r.sent_to || '' })).sort((a, b) => b.percent - a.percent) };
}

// the email that carries a code: → { subject, title, body } (the body goes inside the hub's email shell)
export function rewardEmail(r, { shopUrl, name = '', esc = v => String(v) }) {
  const link = `${shopUrl}/discount/${encodeURIComponent(r.code)}?redirect=${encodeURIComponent('/collections/all')}`, until = new Date(r.expires_at).toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' });
  return { subject: `Your City Circuit code: ${r.percent}% off`, title: `${r.percent}% off, won on the circuit`, body: `<p>${r.tier === 'all' ? 'All seven cities. That is the lot.' : 'First win on the board.'} Here is your code:</p>
      <p style="font:600 28px/1.2 ui-monospace,Menlo,monospace;letter-spacing:.06em;margin:18px 0">${esc(r.code)}</p>
      <p>${r.percent}% off one order, on your account${name ? ` (${esc(name)})` : ''}, until ${until}.</p>
      <p><a href="${link}" style="display:inline-block;background:#141416;color:#fff;text-decoration:none;padding:14px 22px;border-radius:999px;font-weight:600">Shop with ${r.percent}% off</a></p>
      <p style="color:#75757b;font-size:13px">You are getting this because you won a race at ${esc(shopUrl.replace(/^https?:\/\//, ''))}/pages/race.</p>` };
}
