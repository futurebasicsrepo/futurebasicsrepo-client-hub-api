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

## Checks

`test/page-cache.test.js`, `test/picture-send.test.js`, `test/progress.test.js`; journey **J345** (pages, shared files, secret links, a
cover at size, the wait card on desktop and phone) and **J302** (the Lab's lists, scripts and page).

## Not done here

- **A CDN in front** would serve the kept files from near the visitor (Europe, Asia). It needs a DNS change. The headers above are already
  right for one: pages and anything personal are `private`, shared files are `public` (the Lab's own scripts `private`).
- **Deploys** restart the one machine, and a request that lands in that moment gets a 502 (two in the week measured). Running two copies
  needs the uploaded files moved off the machine's own disk first.
