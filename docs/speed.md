# Speed: what the browser keeps, picture sizes, and long waits

The server answers in a few milliseconds (median 3 ms, 95% under 54 ms, week of 16 December 2026). What people wait for is the distance to
San Francisco and what the browser downloads. Three things keep that small. None of them can show anyone a stale page or another person's data.

## 1. Pages and shared files (`src/page-cache.js`)

- **A page** (the console, the hub, the Lab …) is one file for everyone and holds nobody's data. It is sent `private, no-cache`: the browser
  keeps it but asks every time, and an unchanged page is answered **304** with no body (the ETag hook in `src/server.js`). A deploy is picked
  up on the next visit.
- **A shared script or stylesheet** (`/cue.css`, `/helper.js`, `/console-nav.js`, `/feedback.js`, `/wait.js`, the Lab's scripts) is named in
  the page with a fingerprint of its bytes, `/cue.css?v=1c2cdd4b4194`, and sent `max-age=31536000, immutable`. A changed file is a new
  address. Only a request under today's fingerprint gets that header.
- **Never kept:** a page behind a secret link (`/sign/:token`, `/pay/:token`, `/tp/:token`, `/lab/share/:token`, `/lab/poll/:token`,
  `/i/:code`, `/factory/:token`), the short join link with a sender's name on it, the Lab's door, and every file download. They stay `no-store`.
- **After a sign-out:** a kept page can come back from the browser's back/forward memory as it was left. A page that was opened signed in
  and is shown again signed out hides itself and reloads (the guard added to every kept page).
- A file is only named by fingerprint when its route sends it exactly as it is on disk. `test/page-cache.test.js` checks every one, and
  that no secret-link route uses the kept-page header.

Adding a page: send it with `PAGE_CC`. Adding a shared file: follow the naming (`/name.js` is `src/name.js`; `/lab/name.js` is
`src/lab-name.js`) and send the file unchanged; the page's reference is versioned for you.

## 2. Cover pictures (`src/picture-send.js`)

A site or build cover is stored as uploaded (up to 5 MB) and shown on a tile. The cover routes take `?w=` and send the picture no wider
than that, as WebP (widths snap up to 160, 320, 480, 640, 960, 1280, 1920; each size is made once and kept in a bounded memory cache). Every
answer carries a fingerprint of the stored picture, so a browser whose copy has aged out is answered 304. Without `?w=` the stored picture
is sent. The pages ask for 640 on tiles, 960 in the client hub and the builds list, 1280 for the large shot and the showcase.

## 3. Long waits (`src/progress.js`, `src/wait.js`)

Two requests wait on the assistant: the first open of an uploaded piece's flats (up to a minute) and a customs classification (6 to 11
seconds). Each notes the step it is on; the page asks once a second (`…/flats/progress`, `…/customs/progress`) and shows a small card with
the step, the time so far and one line on why. The card is a status, not a dialog: it blocks nothing and shows only after 0.7 s. The notes
live in memory on the one machine doing the work and are dropped when the request ends.

A market read (Line plans → Demand) is the third long wait, and runs in the background: its card shows each search and page as the assistant starts it, from the streamed request (`stepTeller` in `src/lab-market.js`).

Adding one: wrap the work in `progress.during(key, firstStep, step => …)`, add a `…/progress` route behind the same gate as the work, and
wrap the page's call in `FBWait.during(promise, { title, note, progress, steps })`.

## 4. A CDN in front: Railway's own

Railway can keep copies of what the hub sends at its edges round the world (the hub service → Settings → Edge → **Enable CDN Caching**; free,
no DNS change). It never keeps an answer to a request that carries a sign-in, one that sets a cookie, or one marked `private` or `no-store`.
But it keeps any picture, script or film that is **not marked at all**, so the hub makes the rule the other way round:

- **Only what a route marks `public` may be kept there** (`sharedRule` in `src/page-cache.js`, applied to every answer the hub sends). No
  marking, or one that does not say, goes out `private`; an error is never kept. Mark a route `public` only when what it sends is ours and
  the same for everyone: never an upload, a client's product, or anything read for one person.
- **The Lab's scripts and clients' pictures stay `private`** on purpose, so the CDN does little for the Studio.
- **City Circuit** is what it is for. Everything the game loads is asked for under a fingerprint of the whole build, `/race/b/<build>/…`
  (`src/race-routes.js`), and kept for a year by the browser and the CDN. A deploy that changes any of it changes the address, so nothing
  needs clearing and one visit never mixes two versions. `game.js` and `game.css` are named by the shop's page, and asked for again after
  five minutes.
- **To see it working:** ask for a file twice and look for `x-cache: HIT`. Anything personal must never say HIT.

## Checks

`test/page-cache.test.js`, `test/race-files.test.js`, `test/picture-send.test.js`, `test/progress.test.js`; journey **J345** (pages, shared files, secret links, a
cover at size, the wait card on desktop and phone) and **J302** (the Lab's lists, scripts and page).

## Not done here

- **Deploys** restart the one machine, and a request that lands in that moment gets a 502 (two in the week measured). Running two copies
  needs the uploaded files moved off the machine's own disk first.
