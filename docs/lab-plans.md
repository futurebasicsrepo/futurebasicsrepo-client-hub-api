# Design Lab plans and credits

Four monthly plans in place of the $499 / 90-day Design Lab, with credits for AI pictures. Everything drawn without AI (CADs, flats, patterns, the recipe menu) is free on every plan.

**On in production since 29 December 2026** (`LAB_PLANS=on` on the server). Without that setting the hub sells the Lab as it did before (`docs/design-lab.md`, "Self-serve") and `/pricing` is `src/pricing.html`; with it, `/pricing` is `src/plans.html`. The shop's footer links to it under Studio.

| Plan | A month | A year | Credits a month |
| --- | --- | --- | --- |
| Free | $0 | | 250 |
| Starter | $19 | $180 | 2,000 |
| Designer | $59 | $564 | 7,000 |
| Studio | $129 | $1,236 | 16,000, and tech packs included |

Extra credits: 600 for $10, 1,700 for $25, 3,800 for $50, 8,000 for $100, 22,000 for $250, 100,000 for $1,000. They never expire and are used after the month's own.

| What | Credits | What it costs us, about |
| --- | --- | --- |
| Concept picture | 50 | 28¢ |
| Graphic, motif | 40 | 22¢ |
| Studio change, redraw, sample, a view on a model, a flat drawn from a picture | 30 | 15 to 18¢ |
| 3D try-on, a footwear last | 100 | 60¢ |
| A concept or drawing engineered in 3D, every part | 200 | 90¢ to $1.15 |
| A change to an engineered product, asked for in words | 100 | 40¢ |
| Walk, on video | 500 | $3.20 |

`test/lab-plans.test.js` fails if a credit price falls under our cost at the cheapest credit we sell. When a picture model or its price changes, change `COST_CENTS` in `src/lab-plans.js` first.

The picture costs allow for the dearest model that can draw one. Google's Nano Banana 3, which draws first since 31 December 2026, is 3 to 5¢ a picture ([Google's prices](https://aistudio.google.com/docs/pricing)); when Google does not answer, OpenAI draws it at up to 21¢. The engineering costs were measured on the live hub on 31 December 2026 (a synthesiser 88¢, a microphone $1.14, a change 38¢); each run logs what it really cost (`assembly composed`, `cents`). 200 credits bring $1.29 on Studio by the year, the cheapest we sell, so look at the log after a week of clients' runs.

## The rules

- **Free** opens the Lab to every client room where someone has confirmed their email. No card. Until then the Lab asks them to confirm it.
- **Credits start again each month** and do not roll over. A yearly plan is paid once and still brings its credits month by month.
- **Engineering gives its credits back** when it fails, when the picture is not a product, and when the hub restarts in the middle of it. It has no number a day in a room on a plan; our own work shares `ENGINEERING_COMPOSE_DAILY` (30).
- **A picture that fails gives its credits back.** Two pictures asked for at once cannot both spend the last credits.
- **A bigger plan starts at once** and Stripe charges the difference. **A smaller plan, or cancelling,** starts when the paid time ends, and can be undone until then. A yearly plan is not turned into a monthly one part way.
- **A renewal the card refuses** puts the room on Free, with a link to pay; paid, the plan comes back. Bought credits stay. If Stripe does not answer, nobody is locked out.
- **A room that already paid for 90 days** keeps every term it bought until the last day, then moves to Free. It cannot be sold a plan or credits meanwhile. A room with charges turned off stays free.
- **The daily safety limits** (`LAB_DAILY_*`, `src/lab-limits.js`) are for our own work and the rooms on a paid 90 days. A room on a plan is outside the picture limits, because its credits are its limit, and nothing it makes (CADs included) uses up our day.
- **Free has a ceiling of its own:** all the Free rooms together can take `LAB_DAILY_FREE_CREDITS` of their month's credits in 24 hours (5,000 when unset, about $30 of pictures; -1 for no limit). Past it, Free pictures wait until the next day and the room is told so. Paid plans, bought credits and CADs are never held back by it.
- **Assistant work that takes no credits** has a number a day for each room on a plan: a drafted line plan, a graphic program and a market read, 1 each on Free (5, 5 and 4 on a paid plan); range previews, 5 on Free and 20 on a paid plan. The Free rooms also share one total (`FREE_ROOMS_DAY`).
- **A picture's price covers one picture.** On a plan, a concept's graphics are described to the image model and drawn on the piece, and a graphic program's artworks are not drawn unasked: the plan page offers each with its price.
- **Tech packs** are sold as before ($48 each, the first free, or the membership) and come with Studio.
- **The flats page does not redraw a flat from its picture by itself** in a room on a plan: it offers it, with the price.

## From the Make page into the Lab

The Make page's prompt bar asks `GET /v1/public/make/say?say=…` (`src/make-demo.js`): the words are matched as Create matches them (`src/lab-words.js`) and up to three CADs come back as pictures (`/v1/public/make/cad.webp`), with no sign-in and no AI. New pieces count against an hourly limit per address; a CAD already drawn does not. The sketches are never sent as vectors there.

"Open it" goes to `/join?for=lab&say=…`. With the plans on, that page says the Lab is free, sends the six-digit code as soon as the room is made (Free needs a confirmed email), and opens Create with the piece already drawn. Someone signed in already goes straight to Create.

**A plan pressed on `/pricing` by someone signed out** goes along: `/join?for=lab&plan=starter&every=month` (or `credits=600`), then the emailed code, then `/pricing?buy=starter`, which opens Stripe's page. Signing in at `/hub` instead leads to the same place. A room already on a paid plan is never changed by such a link: it is told to press the button, because a bigger plan charges at once.

## How it runs

- `src/lab-plans.js` holds the prices and every rule; `src/lab-access.js` asks it when a room has no paid period; `src/stripe-payments.js` makes the checkouts and subscriptions. The hub talks to Stripe with no webhook: a purchase is read when the client comes back from checkout, and an hourly job (**Design Lab plans**) finds the ones who did not, and books renewals on the ledger.
- Tables: `lab_subscriptions`, `lab_topups`, `lab_plan_checkouts`, and `credits` / `topup_credits` on `lab_ai_usage`.
- Routes: `GET /v1/client/lab` (the plan and credits), `POST /v1/client/lab/plan {plan, every}`, `/plan/cancel`, `/plan/keep`, `/plan/landed {session}`, `POST /v1/client/lab/topup {credits}`; staff give credits with `PATCH /v1/admin/clients/:id/lab {action:'credits', credits}` (**Give credits** on the client's room). Public prices: `labPlans` on `GET /v1/pricing`.

## Switching it on

1. Open **Platform health** and press Check now: the **Design Lab plans** card says whether the Stripe key is live and allowed to write **Products**, **Prices**, **Customers**, **Checkout Sessions** and **Subscriptions** and read **Invoices**. It asks Stripe with a field Stripe always turns down, so the check makes nothing there. A permission that is missing is named; turn it on for the key in Stripe.
2. Every plan, Free included, downloads PNG, SVG and DXF (decided 29 December 2026). The public pages only ever send pictures.
3. Set `LAB_PLANS=on`, buy Starter once with a real card, check it on `/pricing` and in the ledger, then cancel it.

Checked by `test/lab-plans.test.js` and journey J349 (`scripts/journeys/plans.mjs`), which starts a hub of its own with the plans on beside a stand-in for Stripe and buys on the page.
