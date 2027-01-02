// City Circuit on the hub: the game's files, and the calls it makes (rules in src/race.js, the game in src/race/game.js, docs/race.md).
//
// The shop's page (thefuturebasics.com/pages/race) loads /race/game.js and /race/game.css from here and talks to /v1/public/race/*.
// The hub's own /race page is the same game, for trying a build before the shop shows it.
//
//   POST /v1/public/race/session { customer?, receipts? }      who is playing and what they have won; hands in wins made while signed out
//   POST /v1/public/race/start   { city, car }                 a signed ticket for one race
//   POST /v1/public/race/finish  { run, city, timeMs, position, customer? }
//        signed in:  the win is kept, the city's car unlocks, and a reward that is now earned is issued → { progress, reward }
//        signed out: the win comes back as a signed receipt for the browser to keep                    → { receipt }
//   POST /v1/public/race/drop    { customer? }                 the drops (what is sold in the game and not, or not yet, on the website), and the player's own checkouts for them
//   POST /v1/public/race/drop/checkout { customer, product, variant }   one of a drop for this player: the shop's own checkout, held for them → { url }
//
// A reward is a Shopify discount code only that customer can use, once, for CODE_DAYS days. The customer also gets tags and metafields
// (city-circuit, city-circuit-10 / -20; city_circuit.code, .percent, .expires) so a Shopify email or text automation can pick them up,
// and the hub emails the code to the address on their Shopify account.
import { readFileSync, readdirSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { gzip } from 'node:zlib';
import { promisify } from 'node:util';
import { IMMUTABLE_CC } from './page-cache.js';
import { reportError } from './telemetry.js';
import { byteRange, CITIES, CARS, TIERS, CODE_DAYS, SKATE, DROP_TAGS, DROP_HOLD_MIN, DROPS_MOST, dropQuery, dropsOf, dropOrder, dropHeld, seal, unseal, customerOf, checkFinish, checkSkate, receiptFresh, HEALTH, deviceOf, owed, newCode, progressOf, raceMetres, rewardEmail, withoutEval } from './race.js';

const file = name => readFileSync(new URL(name, import.meta.url));
const DISCOUNT_CREATE = `mutation RaceDiscountCreate($d: DiscountCodeBasicInput!) { discountCodeBasicCreate(basicCodeDiscount: $d) { codeDiscountNode { id } userErrors { field message code } } }`;
const CUSTOMER = `query RaceCustomer($id: ID!) { customer(id: $id) { id displayName defaultEmailAddress { emailAddress } } }`;
const TAGS_ADD = `mutation RaceTags($id: ID!, $tags: [String!]!) { tagsAdd(id: $id, tags: $tags) { userErrors { message } } }`;
const DROP_QUERY = `query RaceDrop($q: String!, $n: Int!) { products(first: $n, query: $q, sortKey: UPDATED_AT, reverse: true) { nodes { id title status tags productType description featuredMedia { preview { image { url } } } variants(first: 30) { nodes { id title price inventoryQuantity inventoryPolicy inventoryItem { tracked } } } } } }`;
const DROP_DRAFT = `mutation RaceDropCheckout($input: DraftOrderInput!) { draftOrderCreate(input: $input) { draftOrder { id invoiceUrl } userErrors { field message } } }`;
const DROP_STATUS = `query RaceDropStatus($id: ID!) { draftOrder(id: $id) { id status order { id } } }`;
const DROP_UNDO = `mutation RaceDropUndo($input: DraftOrderDeleteInput!) { draftOrderDelete(input: $input) { deletedId userErrors { message } } }`;
const METAFIELDS_SET = `mutation RaceMetafields($m: [MetafieldsSetInput!]!) { metafieldsSet(metafields: $m) { userErrors { message } } }`;

const gzipped = promisify(gzip);

export function registerRaceRoutes(app, d) {
  const { pool, shopifyGraphql = null, shopifyReady = () => false, sendHubEmail = null, hubEmailShell = (t, b) => b, emailEscape = v => String(v), throttle = () => true, env = process.env, log = console, secret = 'dev' } = d;
  const shopUrl = String(env.RACE_SHOP_URL || 'https://thefuturebasics.com').replace(/\/$/, ''), customerSecret = () => env.RACE_CUSTOMER_SECRET || '';
  const bad = (reply, error, code = 422) => reply.code(code).send({ error });
  const limited = (req, reply, what, limit) => throttle(`race-${what}:${req.ip}`, { limit, windowMs: 3600_000 }) || (bad(reply, 'Too many tries from here. Please wait a few minutes.', 429), false);

  // ---- the game's files: read once, sent with a fingerprint so a browser asks again only for what changed ----
  const assets = { '/race/game.js': ['./race/game.js', 'text/javascript; charset=utf-8'], '/race/game.css': ['./race/game.css', 'text/css; charset=utf-8'], '/race/cup.js': ['./race/cup.js', 'text/javascript; charset=utf-8'], '/race/stream.js': ['./race/stream.js', 'text/javascript; charset=utf-8'], '/race/trackside.js': ['./race/trackside.js', 'text/javascript; charset=utf-8'], '/race/traffic.js': ['./race/traffic.js', 'text/javascript; charset=utf-8'], '/race/flow.js': ['./race/flow.js', 'text/javascript; charset=utf-8'], '/race/streets.js': ['./race/streets.js', 'text/javascript; charset=utf-8'], '/race/city.js': ['./race/city.js', 'text/javascript; charset=utf-8'], '/race/pictures.js': ['./race/pictures.js', 'text/javascript; charset=utf-8'], '/race/face.js': ['./race/face.js', 'text/javascript; charset=utf-8'], '/race/hills.js': ['./race/hills.js', 'text/javascript; charset=utf-8'], '/race/stable.js': ['./race/stable.js', 'text/javascript; charset=utf-8'], '/race/bikes.js': ['./race/bikes.js', 'text/javascript; charset=utf-8'], '/race/cabin.js': ['./race/cabin.js', 'text/javascript; charset=utf-8'], '/race/hands.js': ['./race/hands.js', 'text/javascript; charset=utf-8'], '/race/garage.js': ['./race/garage.js', 'text/javascript; charset=utf-8'], '/race/crash.js': ['./race/crash.js', 'text/javascript; charset=utf-8'], '/race/gear.js': ['./race/gear.js', 'text/javascript; charset=utf-8'], '/race/feel.js': ['./race/feel.js', 'text/javascript; charset=utf-8'], '/race/parked.js': ['./race/parked.js', 'text/javascript; charset=utf-8'], '/race/twos.js': ['./race/twos.js', 'text/javascript; charset=utf-8'], '/race/drive.js': ['./race/drive.js', 'text/javascript; charset=utf-8'], '/race/ride.js': ['./race/ride.js', 'text/javascript; charset=utf-8'], '/race/foot.js': ['./race/foot.js', 'text/javascript; charset=utf-8'], '/race/missions.js': ['./race/missions.js', 'text/javascript; charset=utf-8'], '/race/errand.js': ['./race/errand.js', 'text/javascript; charset=utf-8'], '/race/heat.js': ['./race/heat.js', 'text/javascript; charset=utf-8'], '/race/patrol.js': ['./race/patrol.js', 'text/javascript; charset=utf-8'], '/race/cable.js': ['./race/cable.js', 'text/javascript; charset=utf-8'], '/race/street.js': ['./race/street.js', 'text/javascript; charset=utf-8'], '/race/sound.js': ['./race/sound.js', 'text/javascript; charset=utf-8'], '/race/radio.js': ['./race/radio.js', 'text/javascript; charset=utf-8'], '/race/park.js': ['./race/park.js', 'text/javascript; charset=utf-8'], '/race/wordmark.js': ['./race/wordmark.js', 'text/javascript; charset=utf-8'], '/race/roadcars.js': ['./race/roadcars.js', 'text/javascript; charset=utf-8'], '/race/look.js': ['./race/look.js', 'text/javascript; charset=utf-8'], '/race/cars.js': ['./race/cars.js', 'text/javascript; charset=utf-8'], '/race/storm.js': ['./race/storm.js', 'text/javascript; charset=utf-8'], '/race/tv.js': ['./race/tv.js', 'text/javascript; charset=utf-8'], '/race/fronts.js': ['./race/fronts.js', 'text/javascript; charset=utf-8'], '/race/home.js': ['./race/home.js', 'text/javascript; charset=utf-8'], '/race/skate.js': ['./race/skate.js', 'text/javascript; charset=utf-8'], '/race/roam.js': ['./race/roam.js', 'text/javascript; charset=utf-8'], '/race/pads.js': ['./race/pads.js', 'text/javascript; charset=utf-8'], '/race/bar.js': ['./race/bar.js', 'text/javascript; charset=utf-8'], '/race/store.js': ['./race/store.js', 'text/javascript; charset=utf-8'], '/race/pay.js': ['./race/pay.js', 'text/javascript; charset=utf-8'], '/race/ads.js': ['./race/ads.js', 'text/javascript; charset=utf-8'], '/race/falls.js': ['./race/falls.js', 'text/javascript; charset=utf-8'], '/race/chart.js': ['./race/chart.js', 'text/javascript; charset=utf-8'], '/race/green.js': ['./race/green.js', 'text/javascript; charset=utf-8'], '/race/places.js': ['./race/places.js', 'text/javascript; charset=utf-8'], '/race/bits.js': ['./race/bits.js', 'text/javascript; charset=utf-8'], '/race/europe.js': ['./race/europe.js', 'text/javascript; charset=utf-8'], '/race/nights.js': ['./race/nights.js', 'text/javascript; charset=utf-8'], '/race/voice.js': ['./race/voice.js', 'text/javascript; charset=utf-8'], '/race/crowd.js': ['./race/crowd.js', 'text/javascript; charset=utf-8'], '/race/soccer.js': ['./race/soccer.js', 'text/javascript; charset=utf-8'], '/race/hoops.js': ['./race/hoops.js', 'text/javascript; charset=utf-8'], '/race/court.js': ['./race/court.js', 'text/javascript; charset=utf-8'], '/race/story.js': ['./race/story.js', 'text/javascript; charset=utf-8'], '/race/folk.js': ['./race/folk.js', 'text/javascript; charset=utf-8'], '/race/player.js': ['./race/player.js', 'text/javascript; charset=utf-8'], '/race/pitch.js': ['./race/pitch.js', 'text/javascript; charset=utf-8'], '/race/circuits.json': ['./race/circuits.json', 'application/json; charset=utf-8'] };
  // a city's real buildings and its ground photographed from the air (src/race/real, made by scripts/race/build-real.mjs)
  try { for (const name of readdirSync(new URL('./race/real/', import.meta.url))) { if (/^[a-z-]+\.json$/.test(name)) assets['/race/real/' + name] = ['./race/real/' + name, 'application/json; charset=utf-8']; else if (/^[a-z-]+\.jpg$/.test(name)) assets['/race/real/' + name] = ['./race/real/' + name, 'image/jpeg']; else if (/^[a-z-]+\.ktx2$/.test(name)) assets['/race/real/' + name] = ['./race/real/' + name, 'image/ktx2']; else if (/^[a-z-]+\.webp$/.test(name)) assets['/race/real/' + name] = ['./race/real/' + name, 'image/webp']; else if (/^[a-z-]+\.glb$/.test(name)) assets['/race/real/' + name] = ['./race/real/' + name, 'model/gltf-binary']; } } catch { /* no city has them yet */ }
  // what the people on the street say (scripts/race/voices)
  try { for (const name of readdirSync(new URL('./race/voices/', import.meta.url))) if (/^[a-z-]+\.(mp3|json)$/.test(name)) assets['/race/voices/' + name] = ['./race/voices/' + name, name.endsWith('.mp3') ? 'audio/mpeg' : 'application/json; charset=utf-8']; } catch { /* nobody speaks: their words are shown */ }
  // the home screen's films, one per city and one for the skate run, upright and sideways, each with its first frame as a still (scripts/race/film.mjs)
  try { for (const name of readdirSync(new URL('./race/radio/', import.meta.url))) if (/^[a-z-]+\.m4a$/.test(name)) assets['/race/radio/' + name] = ['./race/radio/' + name, 'audio/mp4']; } catch { /* the race is run without a radio */ }
  try { for (const name of readdirSync(new URL('./race/film/', import.meta.url))) if (/^[a-z-]+\.(mp4|jpg)$/.test(name)) assets['/race/film/' + name] = ['./race/film/' + name, name.endsWith('.mp4') ? 'video/mp4' : 'image/jpeg']; } catch { /* the menu stands on its dark ground without them */ }
  const { circuits, runs = [] } = JSON.parse(file('./race/circuits.json').toString('utf8')), lengthOf = Object.fromEntries(circuits.map(c => [c.id, raceMetres(c.lengthM)]));
  // a city's skate run: how long its stretch of the course is, and the score that wins it (from circuits.json, as the game reads them)
  // (a street with a course of its own is kept under the city it is in)
  const skateOf = Object.fromEntries([...circuits, ...runs].filter(c => c.skate && SKATE.includes(c.city || c.id)).map(c => { const k = Math.cos(c.center[0] * Math.PI / 180); let m = 0; for (let i = c.skate.from; i < c.skate.to; i++) { const a = c.points[i % c.points.length], b = c.points[(i + 1) % c.points.length]; m += Math.hypot((b[1] - a[1]) * 111320 * k, (b[0] - a[0]) * 110540); } return [c.city || c.id, { metres: m, target: c.skate.target }]; }));
  // The game asks for all of them under a fingerprint of the whole build, /race/b/<build>/…: a changed file is a new address, so a browser and
  // the CDN keep them for good, and one visit never mixes two versions. game.js is told the build as it is sent; it and the stylesheet are
  // the two the shop's page names, so they are asked for again every five minutes. An older build's address answers with today's file, kept briefly.
  const bodies = Object.fromEntries(Object.entries(assets).map(([path, [name]]) => [path, file(name)])), build = Object.keys(bodies).sort().reduce((h, p) => h.update(p).update(bodies[p]), createHash('sha1')).digest('hex').slice(0, 12), kept = v => (v === build ? IMMUTABLE_CC : '');
  bodies['/race/game.js'] = Buffer.from(bodies['/race/game.js'].toString('utf8').replace("const BUILD = '';", `const BUILD = '${build}';`));
  const packed = new Map();
  for (const [path, [, type]] of Object.entries(assets)) {
    const body = bodies[path], etag = `"${createHash('sha1').update(body).digest('hex').slice(0, 16)}"`;
    for (const at of [path, path.replace('/race/', '/race/b/:build/')]) app.get(at, async (req, reply) => { const film = type === 'video/mp4' || type === 'audio/mp4'; reply.header('ETag', etag).header('Cache-Control', kept(req.params.build) || (film ? 'public, max-age=86400' : 'public, max-age=300')).header('Access-Control-Allow-Origin', '*');
      if (type === 'model/gltf-binary') reply.header('Vary', 'Accept-Encoding'); if (req.headers['if-none-match'] === etag) return reply.code(304).send();
      // a person's shape and faces are mostly small numbers, which pack to less than half; packed once, the first time one is asked for
      if (type === 'model/gltf-binary' && /\bgzip\b/.test(req.headers['accept-encoding'] || '')) return reply.header('Content-Encoding', 'gzip').type(type).send(await (packed.get(path) || packed.set(path, gzipped(body, { level: 6 })).get(path)));
      if (!film) return reply.type(type).send(body);
      // a film is asked for in pieces: an iPhone will not play one from a server that cannot answer that
      reply.header('Accept-Ranges', 'bytes'); const want = byteRange(req.headers.range, body.length); if (!want) return reply.type(type).send(body);
      if (want.bad) return reply.code(416).header('Content-Range', `bytes */${body.length}`).send();
      return reply.code(206).header('Content-Range', `bytes ${want.from}-${want.to}/${body.length}`).type(type).send(body.subarray(want.from, want.to + 1)); });
  }
  // three.js, the same copy the Lab uses (from node_modules), for the shop's page to load from here. Its add-ons import "three" by name,
  // which only works on a page that maps the name; here the name is written out as this address instead.
  const THREE_DIR = new URL('../node_modules/three/', import.meta.url), vendor = new Map();
  for (const base of ['/race', '/race/b/:build']) app.get(`${base}/vendor/three/*`, async (req, reply) => {
    const rel = String(req.params['*'] || ''), home = /^[0-9a-f]{12}$/.test(req.params.build || '') ? `/race/b/${req.params.build}` : '/race' /* one copy of three.js to a visit: every add-on names the one the game loaded */;
    if (!/^(build\/three\.(module|core)\.js|examples\/jsm\/(postprocessing|shaders|objects|lights|environments|utils|math)\/[A-Za-z0-9]+\.js|examples\/jsm\/loaders\/(GLTF|KTX2)Loader\.js|examples\/jsm\/libs\/(ktx-parse|zstddec)\.module\.js|examples\/jsm\/libs\/basis\/basis_transcoder\.(js|wasm))$/.test(rel)) return reply.code(404).send({ error: 'Not found' });
    const wasm = rel.endsWith('.wasm'); // the piece that turns one packed picture into whatever this device's graphics chip reads (pictures.js)
    if (vendor.size > 200) vendor.clear(); // (addresses of builds gone by)
    if (!vendor.has(home + rel)) { try { vendor.set(home + rel, wasm ? readFileSync(new URL(rel, THREE_DIR)) : rel.endsWith('basis_transcoder.js') ? withoutEval(readFileSync(new URL(rel, THREE_DIR), 'utf8')) : readFileSync(new URL(rel, THREE_DIR), 'utf8').replace(/from\s*(['"])three\1/g, `from '${home}/vendor/three/build/three.module.js'`)); } catch { return reply.code(404).send({ error: 'Not found' }); } }
    return reply.header('Cache-Control', kept(req.params.build) || 'public, max-age=2592000, immutable').header('Access-Control-Allow-Origin', '*').type(wasm ? 'application/wasm' : 'application/javascript; charset=utf-8').send(vendor.get(home + rel));
  });
  const page = file('./race.html');
  // the hub's own page of the game uses the shop's two typefaces from Google Fonts, which the hub's usual page rules do not let in
  const PAGE_RULES = "upgrade-insecure-requests; default-src 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; worker-src blob:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob: https:; connect-src 'self' blob: https://thefuturebasics.com; frame-ancestors 'none'; base-uri 'self'; form-action 'self'";
  // with a Maps key the page also lets in Google's map (its script, its pieces of the city and its workers), as Google lists them
  const MAP_RULES = PAGE_RULES.replace("script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'", "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' blob: https://*.googleapis.com https://*.gstatic.com https://*.google.com https://*.ggpht.com https://*.googleusercontent.com")
    .replace("connect-src 'self' blob:", "connect-src 'self' blob: data: https://*.googleapis.com https://*.google.com https://*.gstatic.com").replace("; frame-ancestors", "; frame-src https://*.google.com; frame-ancestors");
  app.get('/race', async (req, reply) => reply.type('text/html; charset=utf-8').header('X-Robots-Tag', 'noindex').header('content-security-policy', env.GOOGLE_MAPS_BROWSER_KEY ? MAP_RULES : PAGE_RULES).send(page));
  // the browser's Maps key is public by nature (Google restricts it to our sites); it is here only so the hub's own page can draw the map
  app.get('/v1/public/race/config', async () => ({ mapsKey: env.GOOGLE_MAPS_BROWSER_KEY || '', mapId: env.GOOGLE_MAPS_MAP_ID || '', mapRace: env.RACE_ON_GOOGLE_MAP === '1', shopUrl, collection: String(env.RACE_COLLECTION || 'games'), cities: CITIES, cars: CARS, tiers: TIERS.map(t => ({ percent: t.percent, needs: t.needs })) }));

  // ---- players ----
  const playerFor = async customerId => (await pool.query(`insert into race_players(shopify_customer_id) values($1) on conflict(shopify_customer_id) do update set seen_at=now() returning *`, [customerId])).rows[0];
  const stateOf = async playerId => progressOf((await pool.query('select city, best_ms, position from race_wins where player_id=$1', [playerId])).rows, (await pool.query('select tier, percent, code, expires_at, sent_to from race_rewards where player_id=$1', [playerId])).rows);
  const keepWin = (playerId, w) => pool.query(`insert into race_wins(player_id, city, best_ms, position) values($1,$2,$3,$4)
    on conflict(player_id, city) do update set best_ms=least(race_wins.best_ms, excluded.best_ms), position=least(race_wins.position, excluded.position), wins=race_wins.wins+1, updated_at=now()`, [playerId, w.city, w.timeMs, w.position]);

  // ---- rewards: every tier the player has earned and not been given. One at a time per player, so two finishes cannot make two codes. ----
  async function giveRewards(player) {
    const made = [], db = await pool.connect();
    try {
      await db.query('select pg_advisory_lock(7741, $1)', [Number(BigInt(player.shopify_customer_id) % 2147483647n)]);
      const won = (await db.query('select city from race_wins where player_id=$1', [player.id])).rows.map(r => r.city), given = (await db.query('select tier from race_rewards where player_id=$1 and code is not null', [player.id])).rows.map(r => r.tier);
      for (const t of owed(won, given)) {
        if (!shopifyGraphql || !shopifyReady()) throw new Error('The shop is not connected, so the code cannot be made yet');
        const gid = `gid://shopify/Customer/${player.shopify_customer_id}`, code = newCode(t.percent), ends = new Date(Date.now() + CODE_DAYS * 86400_000);
        const out = (await shopifyGraphql(DISCOUNT_CREATE, { d: { title: `City Circuit ${t.percent}% · ${code}`, code, startsAt: new Date().toISOString(), endsAt: ends.toISOString(), customerSelection: { customers: { add: [gid] } },
          customerGets: { value: { percentage: t.percent / 100 }, items: { all: true } }, appliesOncePerCustomer: true, usageLimit: 1 } })).discountCodeBasicCreate;
        if (out?.userErrors?.length) throw new Error(out.userErrors.map(e => e.message).join('; '));
        const row = (await db.query(`insert into race_rewards(player_id, tier, percent, code, discount_id, expires_at) values($1,$2,$3,$4,$5,$6)
          on conflict(player_id, tier) do update set percent=excluded.percent, code=excluded.code, discount_id=excluded.discount_id, expires_at=excluded.expires_at returning *`, [player.id, t.tier, t.percent, code, out?.codeDiscountNode?.id || null, ends])).rows[0];
        made.push(row); tell(player, row, gid).catch(e => log.warn?.({ err: e.message, player: player.id }, 'race reward not announced'));
      }
    } finally { await db.query('select pg_advisory_unlock_all()').catch(() => {}); db.release(); }
    return made;
  }
  // The customer's account carries the reward (for Shopify's own email and text automations), and the hub emails the code to its address.
  // None of this can fail the reward: the code already exists and is on the player's screen.
  async function tell(player, r, gid) {
    await shopifyGraphql(TAGS_ADD, { id: gid, tags: ['city-circuit', `city-circuit-${r.percent}`] }).catch(e => log.warn?.({ err: e.message }, 'race tags not added'));
    await shopifyGraphql(METAFIELDS_SET, { m: [['code', 'single_line_text_field', r.code], ['percent', 'number_integer', String(r.percent)], ['expires', 'date', new Date(r.expires_at).toISOString().slice(0, 10)]].map(([key, type, value]) => ({ ownerId: gid, namespace: 'city_circuit', key, type, value })) }).catch(e => log.warn?.({ err: e.message }, 'race metafields not set'));
    if (!sendHubEmail || env.RACE_EMAIL === 'off') return;
    const c = (await shopifyGraphql(CUSTOMER, { id: gid }).catch(() => null))?.customer, to = c?.defaultEmailAddress?.emailAddress; if (!to) return;
    // marked as emailed only when the email service took it
    const m = rewardEmail(r, { shopUrl, name: c.displayName || '', esc: emailEscape });
    if (await sendHubEmail({ to, subject: m.subject, html: hubEmailShell(m.title, m.body) })) await pool.query('update race_rewards set sent_to=$2, sent_at=now() where id=$1', [r.id, to]);
  }

  // ---- the drops: what is sold in the game and not, or not yet, on the website ----
  // Asked of the shop at most once a minute; a checkout always asks afresh, so nobody is sold a size that has just gone.
  const dropTags = () => ({ only: String(env.RACE_DROP_TAG || DROP_TAGS.only), early: String(env.RACE_EARLY_TAG || DROP_TAGS.early) }); let dropAt = 0, dropNow = [];
  async function theDrops(fresh = false) {
    if (!shopifyGraphql || !shopifyReady() || env.RACE_DROP === 'off') return [];
    if (!fresh && Date.now() - dropAt < 60_000) return dropNow;
    try { dropNow = dropsOf((await shopifyGraphql(DROP_QUERY, { q: dropQuery(dropTags()), n: DROPS_MOST }))?.products?.nodes, dropTags()); dropAt = Date.now(); } catch (e) { log.warn?.({ err: String(e.message || e).slice(0, 200) }, 'race drops not read'); }
    return dropNow;
  }
  // the player's own checkout for it: whether it has been paid is asked of the shop until it has
  async function claimOf(player, drop) {
    const c = (await pool.query('select * from race_drop_claims where player_id=$1 and product_id=$2', [player.id, drop.id])).rows[0]; if (!c || c.bought_at || !c.draft_id) return c || null;
    const d = (await shopifyGraphql(DROP_STATUS, { id: c.draft_id }).catch(() => null))?.draftOrder;
    if (d && (d.status === 'COMPLETED' || d.order)) { c.bought_at = new Date(); await pool.query('update race_drop_claims set bought_at=now() where player_id=$1 and product_id=$2', [player.id, drop.id]); }
    return c;
  }
  const mineOf = c => (c ? { size: c.size || '', bought: Boolean(c.bought_at), url: dropHeld(c) ? c.url : '' } : null);
  // drops: all of them, the newest first; drop: the newest, which is the one in the case; mine: the player's own checkouts, by product
  app.post('/v1/public/race/drop', async (req, reply) => {
    if (!limited(req, reply, 'drop', 600)) return; const drops = await theDrops(), cid = customerOf((req.body || {}).customer, customerSecret()), drop = drops[0] || null;
    if (!drops.length || !cid) return { drops, drop, signedIn: Boolean(cid), mine: {} };
    const player = await playerFor(cid), mine = {}; for (const d of drops) { const m = mineOf(await claimOf(player, d)); if (m) mine[d.id] = m; }
    return { drops, drop, signedIn: true, mine };
  });
  app.post('/v1/public/race/drop/checkout', async (req, reply) => {
    if (!limited(req, reply, 'drop-checkout', 60)) return; const b = req.body || {}, cid = customerOf(b.customer, customerSecret());
    if (!cid) return bad(reply, 'Sign in to the shop to get it.', 401);
    const drops = await theDrops(true), drop = b.product ? drops.find(d => d.id === String(b.product)) : drops[0]; if (!drop) return bad(reply, drops.length ? 'That is not sold in the game any more.' : 'Nothing is in the case yet.', 404);
    const size = drop.sizes.find(s => s.id === String(b.variant || '')); if (!size) return bad(reply, 'Pick a size first.');
    const player = await playerFor(cid), db = await pool.connect();
    // one at a time per player, so two taps cannot make two checkouts
    try {
      await db.query('select pg_advisory_lock(7742, $1)', [Number(BigInt(cid) % 2147483647n)]);
      const was = await claimOf(player, drop);
      if (was?.bought_at) return bad(reply, 'You already have yours. It is one each.', 409);
      if (was && dropHeld(was) && was.variant_id === size.id) return { url: was.url, size: size.name, holdMinutes: DROP_HOLD_MIN };
      if (!size.left) return bad(reply, drop.sizes.some(s => s.left) ? 'That size has gone. Try another.' : 'They have all gone.', 409);
      // a checkout she made before (another size, or one that no longer holds anything) is taken back, so it cannot be paid as a second one
      if (was?.draft_id) await shopifyGraphql(DROP_UNDO, { input: { id: was.draft_id } }).catch(e => log.warn?.({ err: String(e.message || e).slice(0, 200) }, 'race drop checkout not taken back'));
      const out = (await shopifyGraphql(DROP_DRAFT, { input: dropOrder({ variant: size.id, customer: cid }) }).catch(e => ({ draftOrderCreate: { userErrors: [{ message: String(e.message || e) }] } })))?.draftOrderCreate;
      if (out?.userErrors?.length || !out?.draftOrder?.invoiceUrl) { log.warn?.({ err: (out?.userErrors || []).map(e => e.message).join('; ').slice(0, 200), player: player.id }, 'race drop checkout not made'); return bad(reply, 'The shop could not make your checkout. Please try again.', 502); }
      await db.query(`insert into race_drop_claims(player_id, product_id, variant_id, size, draft_id, url) values($1,$2,$3,$4,$5,$6)
        on conflict(player_id, product_id) do update set variant_id=excluded.variant_id, size=excluded.size, draft_id=excluded.draft_id, url=excluded.url, updated_at=now()`, [player.id, drop.id, size.id, size.name, out.draftOrder.id, out.draftOrder.invoiceUrl]);
      dropAt = 0; /* one fewer: the next look at the case asks the shop again */
      return { url: out.draftOrder.invoiceUrl, size: size.name, holdMinutes: DROP_HOLD_MIN };
    } finally { await db.query('select pg_advisory_unlock_all()').catch(() => {}); db.release(); }
  });

  // ---- the calls ----
  app.post('/v1/public/race/session', async (req, reply) => {
    if (!limited(req, reply, 'session', 240)) return; const b = req.body || {}, cid = customerOf(b.customer, customerSecret());
    if (!cid) return { signedIn: false, progress: null };
    const player = await playerFor(cid);
    // wins made while signed out, handed in now: each receipt was signed here, and counts once however often it is sent
    for (const token of (Array.isArray(b.receipts) ? b.receipts : []).slice(0, 12)) { const r = unseal(secret, 'receipt', token); if (!receiptFresh(r)) continue; if ((await pool.query('insert into race_runs(id, player_id, city, time_ms, position) values($1,$2,$3,$4,$5) on conflict(id) do nothing', [r.id, player.id, r.city, r.timeMs, r.position])).rowCount) await keepWin(player.id, r); }
    let error = ''; try { await giveRewards(player); } catch (e) { error = String(e.message || e).slice(0, 200); log.warn?.({ err: error, player: player.id }, 'race reward not made'); }
    return { signedIn: true, progress: await stateOf(player.id), ...(error ? { rewardError: error } : {}) };
  });
  app.post('/v1/public/race/start', async (req, reply) => {
    if (!limited(req, reply, 'start', 240)) return; const b = req.body || {};
    if (!CITIES.includes(b.city)) return bad(reply, 'That city is not on the calendar');
    if (b.mode === 'skate') { if (!skateOf[b.city]) return bad(reply, 'That city has no skate run'); return { run: seal(secret, 'run', { id: randomUUID(), city: b.city, mode: 'skate', at: Date.now() }) }; }
    return { run: seal(secret, 'run', { id: randomUUID(), city: b.city, car: CARS.includes(b.car) ? b.car : 'formula', at: Date.now() }) };
  });
  // how a run went on the device (`tally` in game.js): one more on the day's count. What kind of device it is comes from the browser's own name for itself, which is not kept
  app.post('/v1/public/race/health', async (req, reply) => {
    if (!limited(req, reply, 'health', 300)) return; const b = req.body || {};
    if (!CITIES.includes(b.city) || !['race', 'skate'].includes(b.kind) || !HEALTH.includes(b.event)) return bad(reply, 'That is not something the game counts');
    await pool.query(`insert into race_health(kind, city, device, event, n) values($1,$2,$3,$4,1) on conflict(day, kind, city, device, event) do update set n=race_health.n+1`, [b.kind, b.city, deviceOf(req.headers['user-agent']), b.event]);
    // what it was doing each time the picture went, for the failure log on Sites & health: the game's own words, and the kind of graphics chip
    if (b.note && ['back', 'refused'].includes(b.event)) reportError('arcade', `The Arcade's picture ${b.event === 'back' ? 'stopped and came back' : 'could not be brought back'}: ${b.city}, ${b.kind}, ${deviceOf(req.headers['user-agent'])}`, { note: String(b.note).slice(0, 700), agent: String(req.headers['user-agent'] || '').slice(0, 160) });
    return { ok: true };
  });
  app.post('/v1/public/race/finish', async (req, reply) => {
    if (!limited(req, reply, 'finish', 240)) return; const b = req.body || {}, ticket = unseal(secret, 'run', b.run);
    // a skate run is checked by its own rules (its ticket says which it was), and is then kept and rewarded as a win is
    const res = ticket && ticket.mode === 'skate' ? checkSkate({ ticket, city: b.city, score: b.score, timeMs: b.timeMs, ...(skateOf[b.city] || {}) }) : checkFinish({ ticket, city: b.city, timeMs: b.timeMs, position: b.position, lengthM: lengthOf[b.city] }); if (res.error) return bad(reply, res.error);
    const w = res.ok, cid = customerOf(b.customer, customerSecret());
    if (!w.win) return { win: false };
    if (!cid) return { win: true, receipt: seal(secret, 'receipt', { id: ticket.id, city: w.city, timeMs: w.timeMs, position: w.position, at: Date.now() }) };
    const player = await playerFor(cid);
    if (!(await pool.query('insert into race_runs(id, player_id, city, time_ms, position) values($1,$2,$3,$4,$5) on conflict(id) do nothing', [ticket.id, player.id, w.city, w.timeMs, w.position])).rowCount) return bad(reply, 'That race was already handed in', 409);
    await keepWin(player.id, w);
    let made = [], error = ''; try { made = await giveRewards(player); } catch (e) { error = String(e.message || e).slice(0, 200); log.warn?.({ err: error, player: player.id }, 'race reward not made'); }
    const progress = await stateOf(player.id), top = made.sort((x, y) => y.percent - x.percent)[0];
    return { win: true, progress, reward: top ? progress.rewards.find(r => r.code === top.code) : null, ...(error ? { rewardError: error } : {}) };
  });
}
