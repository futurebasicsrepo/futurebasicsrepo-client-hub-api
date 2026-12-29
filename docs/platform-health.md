# Platform health and connections

`/platform` (menu: Settings → Platform health) shows live checks of everything the platform depends on, grouped:

| Group | Checks |
| --- | --- |
| Infrastructure | Database, file storage, the server |
| Connections to other services | Shopify (and the payment sync), the assistant (Claude), sign-in email, Google sign-in, the render model, 3D models, the automatic studio, photo cutout |
| Listening and AI readers | ChatGPT and Grok (a free "list models" call tells whether the key is good), Reddit (signs in with the key), Hacker News and news, Brave web search, X, Discord, and the listening pipeline as a whole (watches on or failing, posts waiting, today's reading limit, spend, the automatic job) |
| Sales, email and chat | Sales email (key, a verified sending domain, the webhook secret that brings replies and bounces back, the postal address in the footer, and bounces in the last 7 days), website chat (visitors left waiting for a person), sales automations (paused, stuck steps) |
| Builds, stores and delivery | The showcase's GitHub sync (token and requests left), client stores (Shopify, Square, Wix connections and pushes in the last 7 days) |
| Design Lab and engineering | The Design Lab on client rooms (paid, free, checkouts not paid, AI generations in the last 7 days, AI usage unpaid; warns when an invoice sits unpaid past 14 days), its monthly plans (switched on or not, whether the Stripe key may sell them, and the Free rooms' credits today) and the engineering (who reviews, the daily limits, the last benchmark and its score, the factory quotes calibrating costs; warns when the last benchmark did not finish or scored under 70). Each card has a button to its page; the Engineering benchmark is also a tab under Sites & health |

**Platform map** (`/platform/map`, Sites & health → Platform map) is an interactive map of how the platform fits together, for the team and for technical partners they walk through it. It shows people, front doors, the checks on every request, the services, the data and outside services, and has five flows to step through. Click a box for what it does, its files, its tables and what it talks to. The parts and flows live in `src/platform-map.js` (keep them in step when a part is added or moved). They come from `GET /v1/admin/platform/map` (staff with Platform health only), with live counts of API routes, pages, tables and jobs. J279 checks it.

Below the cards: payments, the web server, background jobs, **settings that can quietly go wrong** (now including the listening keys, the AI readers, sales email setup, the GitHub token and the sealing key for client store tokens), and recent failures.

Rules:
- A check never spends paid quota. Brave and X are judged by the last real listening run of their watches, not by a test search; ChatGPT, Grok, Reddit and Discord use free key checks.
- A service that cannot be reached shows a warning that names it, with the rest of the card's facts still shown.
- No key or secret is returned, only whether it is set.
- The code is `src/platform-coverage.js`; the rules are plain functions covered by `test/platform-coverage.test.js`, and journey J136 checks the whole answer.

## Client sites
Every build with a live address (and not archived) is checked every 5 minutes (job **Site checks**), wherever it is hosted. A check reads the page, times the answer, and looks at the certificate and, once a day, the domain registration.
- **Up / slow / down.** One failed check is a blip and changes nothing; two in a row is **down**; three answers in a row slower than 5 seconds is **slow**. A site behind a sign-in (401 or 403) counts as up; an error page (404, 5xx) or no answer does not.
- **Alerts (today).** Each is said once and again if it comes back after a fix: *down*, *slow*, *back up*, *certificate runs out in N days* (warning at 21, urgent at 7), *domain name runs out in N days* (warning at 30, urgent at 7). Every one is a console notice; down, back up and the urgent expiries are also emailed to staff. One alert policy for all of Health (who hears what, escalation, quiet hours) is the next step.
- **Where it shows.** Platform health has a **Client sites** card (names the site that is down, lists each site's answer time and expiry days), and a project on Home shows **Site up / slow / down** next to its name. `GET /v1/admin/sites` lists every watched site with its 30-day uptime; `POST /v1/admin/sites/check` runs a sweep now.
- **Notes.** The domain lookup uses the public registry service (RDAP) and is best effort: if it cannot tell, nothing is said. Addresses must be public websites. `SITE_SLOW_MS` changes the slow limit. Data: `site_monitors` (current state) and `site_checks` (35 days of history for uptime). Rules in `src/site-monitor.js`, tests in `test/site-monitor.test.js`, journey J159.

## Pack picture clean-up

Every big picture in a tech pack (sketches, flats, renderings, callout photos, artwork) is stored once in `pack_blobs`, and the pack holds a short reference to it (`src/pack-blobs.js`). When a design changes, the pack's draft gets new pictures and the old ones are left behind with nothing referring to them. Since the pack follows the design by itself (see `docs/design-to-factory.md`), that happens on every change. The job **Pack picture clean-up** (`src/pack-blob-sweep.js`) clears them out once a day, and twenty minutes after each start.

What it takes, and when:

| Step | When | What happens |
|---|---|---|
| Unused | No draft, published pack, version or any other row refers to the picture | Nothing yet |
| Taken | It has also not been used by any write for **7 days** | Moved to `pack_blobs_trash` |
| Gone | It has been in the trash for **30 days** | Deleted for good |

Published versions keep their pictures for good: a picture any version refers to is never unused.

What keeps it from taking a picture that is needed:

- **It reads every reference first.** Every json and text column of every table is read on one snapshot of the database, not only the pack tables. If one column cannot be read, the run stops and takes nothing. Each run also says which tables it found references in, and how many pictures each refers to (`referencedFrom` in the answer of `GET /v1/admin/platform/pictures`, under `now`).
- **A write marks what it uses.** Any save that includes a picture marks it as seen (`pack_blobs.seen_at`) before the row is written. "Not used for 7 days" is asked again at the moment a picture is taken, so one a save has just used stays.
- **The trash puts things back.** A pack that refers to a taken picture gets it back the moment it is read, and every run puts back any picture in the trash that something refers to again. Both write a line to the server log, because neither should happen.
- **One at a time.** Two servers never run it together.

**The page: Sites & health → Pack pictures** (`/platform/pictures`, for anyone with Platform health turned on). It shows:

- **Five figures:** pictures stored (and their size), in use by a pack, unused and still inside their 7 days, ready to take, and in the trash.
- **The clean-up:** when it last ran, what it took and emptied, when it runs next, and a **Run the clean-up now** button. A failed daily run, or a run that had to put a picture back, is called out here.
- **In the trash:** the 60 pictures taken most recently, each with a small preview, its size, when it was taken and when it goes for good, and a **Put back** button. A picture put back is stored again and has a fresh 7 days.
- **Recent runs:** the last thirty, with how much was stored, taken, put back, emptied and freed.

Opening the page reads every pack to work out what a run would take; it takes nothing. Behind it: `GET /v1/admin/platform/pictures`, `POST /v1/admin/platform/pictures/sweep`, `GET /v1/admin/platform/pictures/:hash/thumb` and `POST /v1/admin/platform/pictures/:hash/restore` (`src/platform-pictures-routes.js`). The days can be changed with `PACK_PICTURE_GRACE_DAYS` (never below 2) and `PACK_PICTURE_TRASH_DAYS`. A picture already stored when this shipped starts its 7 days on that day, so the first pictures are taken a week later and the first room is freed a month after that.

**Where a reference can be.** The picture layer works on every query, so any json column can hold one (the schema has 119 today): a write only has to pass something with a big picture in it as an object, or as JSON cast to `jsonb`. In a database filled by every journey (366 packs, 380 pictures) the references are in five columns: `tech_packs.data` (the draft), `tech_packs.published_data` (what a factory reads), `tech_pack_versions.data` (every published version, kept for good), and two that have nothing to do with packs, `lab_art.doc` (a graphic kept with its layers) and `builds.media` (a showcase build's pictures). The clean-up does not work from a list of columns. Each run reads every json, jsonb, text and varchar column there is (and arrays of them), so a client's copy of a pack, a loop's history, a sample review, a setting, or a table added later is covered without a change here. The other column types in the schema are numbers, dates, booleans and uuids, which cannot hold a reference, and `bytea` (stored files), which the clean-up does not read: a file is written from a pack read back with its pictures in it, not from references. `referencedFrom` says where the references are on the live database.

**The log.** Every real run writes one line: `pack picture clean-up: 12 taken into the trash (3.4 MB), 5 deleted for good (1.3 MB freed), 0 put back; 240 stored (88.0 MB), 200 in use, 19 in the trash (6.0 MB)`. Room is freed when the trash is emptied, not when a picture is taken. Opening the page is a dry run and writes nothing.

**Tests.** `test/pack-blob-sweep.test.js` runs the real clean-up and the real picture layer on a Postgres database with the whole schema. A picture is kept when the draft shows it, when only `published_data` shows it, when only a `tech_pack_versions` row shows it, and when any other json or text column refers to it. One nothing refers to is taken after the 7 days and deleted a month later; inside the 7 days it stays. A dry run takes nothing. A save that uses an old picture while a run is under way keeps it, inside a transaction or not. These tests need Postgres: CI gives them one (`TEST_DATABASE_URL`), and on a machine with none they are skipped and say so. Journey J341 checks the same rules through the API and the page.

## The failure log

The newest 500 failures are kept in the database (`platform_events`), so they survive a deploy:

- **The server's own** (`web`): any answer of 500 or above, with its route.
- **Work the server started and did not wait for** (`server`): a promise nobody caught. It is kept here and the service carries on; before, it ended the process and dropped every request in flight.
- **Each outside service's** (`anthropic`, `shopify`, `github` and the rest): each failed call.
- **A page's own, in someone's browser** (`browser`): a fault in a page's code, sent by `src/feedback.js` to `POST /v1/public/client-errors`. What is sent, and what is left out, is in [checks.md](checks.md).

An async route handler that answers with `reply.send(...)` and then returns nothing is wrapped in `src/server.js` so it answers once. Before that, every signed-out request to such a route left "Cannot write headers after they are sent to the client" in this log.
