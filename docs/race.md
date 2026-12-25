# City Circuit: the racing game on the shop

A racing game for shoppers at `thefuturebasics.com/pages/race`. Win a race, get a discount code. The game is ours: its name, cars and
look are original, and the car names are made up (no car maker's model names, no racing series).

## What a shopper does

1. Opens the page and taps **Race**. The first city is Philadelphia; each city won opens the next:
   Philadelphia, San Francisco, Las Vegas, Paris, Tokyo, Hong Kong, London.
2. Races five rivals for one lap of a circuit laid on that city's real streets (Hong Kong is short, so it is two laps). The throttle is
   always open. A thumb on the left or right moves the car across the road; both thumbs, or the middle pad, brake. The car slows itself
   for a corner it would not make.
3. Starts last. A rival ahead moves over to cover the shopper's line while they close in, then holds: close up (the slipstream helps),
   pull out, pass. A car is solid, so sitting behind one goes at its speed. A driver who never steers finishes fourth to sixth.
4. Finishes on the podium (first to third): that is a win. The city's car unlocks (Philadelphia's is a quad, Tokyo's a twin-turbo
   coupe, and so on) and can be raced anywhere.
5. First win: a **10% code**. All seven cities: a **20% code**. Each once per customer, for one order, for 30 days, usable only by
   that customer.

A shopper who is not signed in can still race. Their win is kept in their browser as a signed receipt, the finish screen asks them to
sign in, and the receipt is handed in when they come back signed in.

## How the hub keeps it honest

The game runs in the browser, so the hub trusts little of what it is told (`src/race.js`, `src/race-routes.js`).

| What | How |
|---|---|
| Who is playing | The shop's page signs the customer's id and the time with the race phrase (`hmac_sha256`). The hub holds the same phrase and takes no id without the signature. Good for two days. |
| That a race was run | `POST /v1/public/race/start` returns a signed ticket with the start time. `finish` hands it back. |
| The result | Refused when the ticket is not the hub's, is for another city, is older than two hours, was already handed in, or the time is shorter than the race can be driven or longer than the time since the start. |
| The reward | Made by the hub in Shopify, never by the browser: `discountCodeBasicCreate` for that one customer, `usageLimit: 1`, 30 days. One per tier per customer, under a lock so two finishes cannot make two codes. |

A determined person can still script a plausible finish. What they get is one 10% and one 20% code on their own account, the same as
playing. Calls are limited to 240 an hour per kind from one address.

## Telling the winner

- The code is on the finish screen and in the game's home screen from then on.
- The hub emails it to the address on the customer's Shopify account, with a link that applies it (`/discount/CODE`).
- The customer gets the tags `city-circuit` and `city-circuit-10` or `city-circuit-20`, and the metafields `city_circuit.code`,
  `.percent` and `.expires`. A Shopify Flow, Shopify Email or text (SMS) automation can send on those: the hub does not send texts
  itself, and a text needs the customer's SMS consent in Shopify.
- If Shopify refuses to make the code (the app lacks `write_discounts`, say), the win is still kept, the reason is returned, and the
  code is made the next time the shopper opens the game.

## Where things are

| Part | File |
|---|---|
| The game (one file, no build step) | `src/race/game.js`, `src/race/game.css` |
| Circuits (generated) | `src/race/circuits.json`, built by `node scripts/race/build-circuits.mjs` from OpenStreetMap streets |
| The hub's own page of the game, for trying a build | `src/race.html` at `/race` (not listed by search engines) |
| Rules | `src/race.js` |
| Routes | `src/race-routes.js` |
| Tables | `race_players`, `race_wins`, `race_runs`, `race_rewards` |
| The shop's section and page template | `docs/race/theme/fb-race.liquid`, `docs/race/theme/page.race.json` (copies of what goes in the theme) |
| Checks | `test/race.test.js`, journey J348 |

The shop's page loads `game.js`, `game.css` and `circuits.json` from the hub, so a new build of the game needs no theme change.

## The map

With a Google Maps browser key the race is drawn on Google's tilted 3D map (Maps JavaScript API, vector map, `WebGLOverlayView`), with
the cars and the road drawn on top. Without one it is drawn on a plain scene of the same circuit. The circuits are built ahead of time
and shipped as a file, so a race makes no routing calls: the only Google cost is one map load per race.

The "Street lines © OpenStreetMap contributors" credit on the home screen is required by OpenStreetMap's licence. Keep it.

## Settings

| Where | Name | What |
|---|---|---|
| Hub (Railway) | `RACE_CUSTOMER_SECRET` | The race phrase. Long and random. Without it nobody counts as signed in and no codes are made. |
| Hub | `RACE_SHOP_URL` | The shop's address for links in the email. Default `https://thefuturebasics.com`. |
| Hub | `RACE_EMAIL=off` | Stops the hub's email (when a Shopify automation sends it instead). |
| Hub | `GOOGLE_MAPS_BROWSER_KEY`, `GOOGLE_MAPS_MAP_ID` | Only for the hub's own `/race` page. |
| Theme section "City Circuit" | Hub address, Google Maps browser key, map ID, race phrase | The shop's page. The Maps key is a browser key: restrict it to the shop's address in Google Cloud. |

The hub's Shopify app needs `write_discounts`, `read_customers` and `write_customers`.

## Changing things

- **A reward**: `TIERS` and `CODE_DAYS` in `src/race.js`.
- **A circuit**: the corners in `scripts/race/build-circuits.mjs`, then run it. Avoid very acute corners: the road is 16 m wide and
  folds over itself in the picture when two legs of a corner are closer than that.
- **How it drives**: `step` in `src/race/game.js`. `test/race.test.js` drives every city with no browser: a hands-off driver must get
  round on the road and miss the podium, and a driver who closes up and pulls out must reach it.
