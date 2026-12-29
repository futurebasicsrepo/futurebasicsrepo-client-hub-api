# Trading floor

The owners' family trading floor, shown inside the work console as its own section of the menu. It is **Trading floor** in the sidebar (`/trading`), and only Danielle and Kyle see it.

The floor is not part of the hub. It is the family's practice trading desks: AI analysts and rule-based desks trading practice money, a record of what each did and why, a twice-daily digest, a wall of charts, and a sign-up page for the family. It runs as three small services of its own, with its own data. The console gives it a place in the menu and nothing more.

## What the section shows

| Tab | What it is | In the frame |
| --- | --- | --- |
| Floor | The desks around the floor, live prices, standings | the floor, `#floor` |
| Digest | The morning brief and the closing summary | the floor, `#digest` |
| Desks | Each desk's holdings, why it holds them, its sell plan and what it is waiting to buy | the floor, `#desks` |
| Record | Every trade and decision, with filters and a download | the floor, `#record` |
| Signals | The news wire, analyst calls, Congress and fund disclosures | the floor, `#signals` |
| Accounts | The practice account, the floor's rules, the link to the family page | the floor, `#accounts` |
| Chart wall | One, four or eight charts | the chart wall |
| Family | Invite links and each person's practice account | the family sign-up page |

The address keeps the tab (`/trading#record`), so a tab can be bookmarked or sent to the other owner. **Open the floor on its own**, in the header, opens the same page in a tab of its own.

## How it fits together

- **The page** (`src/trading.html`) is an empty shell with the console's menu, like every console page. Signed in as an owner, it asks `GET /v1/trading/config` where the three pages are and shows the one the tab row asks for in a frame that fills the window under the tab row. The console itself does not scroll on this page; the floor scrolls inside the frame.
- **Moving between the floor's six sections** only changes the `#part` of the page already in the frame, so nothing reloads and the live picture keeps running.
- **The floor knows it is in a frame.** There it leaves its own tab row and its "Open the wall" button out (the console's row does that job), and it tells the page three things, which is all the page listens for, and only from the floor's own address:
  - `{ fbFloor: 'record' }`: which section it is on, so a link inside the floor that leads to another section moves the console's tab too;
  - `{ fbGo: 'wall' | 'family' }`: a link on the floor to the wall or the family page was pressed, so the console opens that tab;
  - `{ fbDigest: 1 | 0 }`: whether there is a digest that has not been opened, which puts a count on the Digest tab.
- **The frame is fenced.** It may run scripts, keep its own storage, send forms, open links in a new tab and download the record; it may not move the console to another address.

## Who can see it

Owners only, in three places:

1. The menu shows the section only to owners (`owner: true` on each part in `src/console-nav.js`), and anyone else who opens `/trading` gets a notice instead of the page.
2. The service gives the addresses only to owners: `/v1/trading` is an `owner` rule in `src/staff-access.js`, checked again in the route.
3. The page that anyone can load holds no address, and its frame rule lets Railway's services in as a group rather than by name. So the shell tells someone who is not signed in as an owner nothing.

It is not a module on the Team access page and cannot be ticked for anyone.

What the console does not protect: the floor's own pages are reachable by anyone who has their addresses, as they were before. They show practice trading and no account details; anything that changes the floor, and the account details, need the family code, which the console never sees. Treat the three addresses as private.

## What the hub does not do

It keeps nothing about trading (no table), holds no trading keys, places no orders and never calls the floor's services. If the floor is down, the page says it is taking longer than usual and offers the same page in a tab of its own; the rest of the console is unaffected.

## Settings

| | |
| --- | --- |
| `TRADING_FLOOR_URL` | where the floor is (default: its Railway address) |
| `TRADING_WALL_URL` | where the chart wall is (default: its Railway address) |
| `TRADING_FAMILY_URL` | where the family sign-up page is (default: its Railway address) |

Each must be an `https` address; only its origin is used. An address that is not on Railway is named in the page's frame rule, so it can be read from the page's headers.

## Where it lives

| | |
| --- | --- |
| The page | `src/trading.html` at `/trading` |
| The route and the frame rule | `src/trading-routes.js` |
| The menu section and the notice for everyone else | `src/console-nav.js` |
| The owners-only rule | `src/staff-access.js` |
| Tests | `test/trading.test.js`, the route's rule in `test/staff-access.test.js`, and journeys J190 (who is told where the floor is), J191 (the menu and the page, for an owner and for a teammate) and J118 (its place in the menu) |
| The floor, the wall and the family page | their own services (Railway project `family-trading-desk`), not in this repository |
