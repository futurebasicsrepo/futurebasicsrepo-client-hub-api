#!/bin/bash
# Customer-journey suite: scripted customers who make mistakes on purpose. Runs four throwaway servers
# (assistant fixture · Shopify unreachable · model API failing) against a Postgres database, then drives
# 51 journeys through the API and, when Playwright is available, a phone-sized browser.
#   needs: Postgres reachable at DATABASE_URL, psql on PATH. Optional: Playwright (PLAYWRIGHT_PATH or on the module path).
#   run:   npm run journeys            (payment gate on, the production setup)
#          JOURNEY_GATE=off npm run journeys   (gate switched off for everyone; the journeys that start from a locked pack are skipped)
#          JOURNEY_SUITE=core|lab npm run journeys   (everything but the Design Lab, or the Design Lab alone)
#          JOURNEY_ONLY=J57,J48 npm run journeys     (just those)
set -u
cd "$(dirname "$0")/../.."
# By default every run gets its own empty database (created here, dropped at the end), so runs stay fast and independent:
# a database that keeps every room earlier runs made gets slower each time (the console draws a card per client).
# Set DATABASE_URL yourself to run against a database you manage.
THROWAWAY=""
# Fail loudly, once, if the database is not there: otherwise every journey reports its own confusing connection error.
if ! psql "${DATABASE_URL:-postgres://postgres:postgres@localhost:5432/postgres}" -qAtc "select 1" >/dev/null 2>&1; then
  echo "journeys: cannot reach Postgres at ${DATABASE_URL:-postgres://postgres:postgres@localhost:5432} - start it (or set DATABASE_URL) and run again" >&2; exit 2
fi
if [ -z "${DATABASE_URL:-}" ]; then
  THROWAWAY="fbhub_journeys_$$"; ADMIN_URL="postgres://postgres:postgres@localhost:5432/postgres"
  psql "$ADMIN_URL" -qAtc "create database $THROWAWAY" >/dev/null 2>&1 && export DATABASE_URL="postgres://postgres:postgres@localhost:5432/$THROWAWAY" || { THROWAWAY=""; export DATABASE_URL="postgres://postgres:postgres@localhost:5432/fbhub_tp"; }
fi
export JOURNEY_TMP="$(mktemp -d)"; T="$JOURNEY_TMP"; mkdir -p "$T/uploads"
[ -z "${PLAYWRIGHT_PATH:-}" ] && [ -d /opt/node22/lib/node_modules/playwright ] && export PLAYWRIGHT_PATH=/opt/node22/lib/node_modules/playwright
psql "$DATABASE_URL" -qAtc "delete from app_settings where key='techPackBilling'" >/dev/null 2>&1 # start every run with the payment gate on automatic
for port in 3123 3124 3125 3126 3127 3128 3129 3130 3131 3132 3133 3135 3136 3137; do for p in $(ss -ltnp 2>/dev/null | grep ":$port " | grep -o 'pid=[0-9]*' | cut -d= -f2); do kill -9 "$p"; done; done
# LAB_DAILY_ART: the platform-wide daily artwork limit (40) is a spend guard for real image models; a full run makes more than 40 stand-in artworks in one day, so the journeys raise it (the limit itself is covered by test/lab-art-cap.test.js)
# SITES_AUTO=off: no server sweeps client sites by itself. They share this database, and a sweep from a server that cannot reach the
# journeys' stand-in sites marked the site-watch journey's builds as down while it ran (J159, about a minute after the servers start).
# SALES_AUTO=off: no server processes sales automations by itself, for the same reason. Only one server has the email key; another one
# processing a run on its own timer held the email back six hours just before the journey asked for it (J119).
# AI_AUTO_RETRY=off: no server re-runs failed tech packs by itself. J52 fails three packs and then asks for the retry; a server whose own
# timer fired in between took the packs first, and the journey's call found nothing to start ({status:'idle',started:0}).
# FLAT_TRIP_FIXTURE: stand-ins for the vision model that reads a picture into flats and checks a picture drawn from them, only for concepts
# whose name has one of its keys (J313), so no other journey sees them
COMMON=(DATABASE_URL="$DATABASE_URL" PACK_SYNC_IDLE_MS=300 PACK_SYNC_MAX_MS=2500 FLAT_TRIP_FIXTURE=scripts/journeys/fixtures/flat-trip.json SITE_PEEK=off SITES_AUTO=off SALES_AUTO=off AI_AUTO_RETRY=off LAB_DAILY_ART=5000 FACTORY_ACTIONS=on JWT_SECRET=smoke-secret STAFF_ACCESS_DEFAULT=all LAB_AUTO=off UPLOAD_DIR="$T/uploads" FOLLOWUPS_DISABLED=true VENDOR_DATA_KEY=00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff VENDOR_REVEAL_EMAILS=@chaos.test)
FIX=scripts/journeys/fixtures/ai-runner.json
# Servers with the payment gate off do not run the locked-pack sweep (PAYMENT_SWEEP=off): they share this database, and would start the
# packs that the gated servers' journeys expect to stay locked.
# A: production-like (no dev bypass), fixture assistant, billing on, no Shopify, /start limit lifted so the mistakes are not throttled.
#    Its connection pool is deliberately tiny (4): any request that holds a database connection while asking for a second one hangs here.
env "${COMMON[@]}" PG_POOL_MAX=4 HERO_AUTO=off CW_AUTO=off MESH_POLL_MS=300 MESH_FIXTURE_MS=1500 MESH_AUTO=off BUILD_LOOP_THRESHOLD=78 MESH_MIN_SCORE=78 PORT=3123 PROTOTYPE_TEST_ORIGIN=http://127.0.0.1:3134 SITE_SLOW_MS=250 PROTOTYPE_TEST_EDIT=1 PROTOTYPE_TEST_EDIT_MS=900 PROTOTYPE_SCHEDULE_TICK_MS=1500 PROTOTYPE_EDITS_PER_DAY=30 GITHUB_API_ORIGIN=http://127.0.0.1:3132 SALES_RESEND_API_KEY=test-key RESEND_API_ORIGIN=http://127.0.0.1:3133 SQUARE_API_ORIGIN=http://127.0.0.1:3133 WIX_API_ORIGIN=http://127.0.0.1:3133 SHOPIFY_THEME_ORIGIN=http://127.0.0.1:3133 SHOPIFY_TOKEN_KEY=journey-token-key QUICKBOOKS_CLIENT_ID=qbid QUICKBOOKS_CLIENT_SECRET=qbsec QUICKBOOKS_ENV=sandbox QUICKBOOKS_AUTH_ORIGIN=http://127.0.0.1:3133 QUICKBOOKS_OAUTH_ORIGIN=http://127.0.0.1:3133 QUICKBOOKS_API_ORIGIN=http://127.0.0.1:3133 QUICKBOOKS_REVOKE_ORIGIN=http://127.0.0.1:3133 QUICKBOOKS_APP_ORIGIN=http://127.0.0.1:3133 INTEL_AUTO=off IMAGE_PROVIDER=fixture OPENAI_API_KEY=oa-key XAI_API_KEY=xai-key REDDIT_CLIENT_ID=rid REDDIT_CLIENT_SECRET=rsec BRAVE_API_KEY=bk X_BEARER_TOKEN=xt DISCORD_BOT_TOKEN=dbot OPENAI_API_ORIGIN=http://127.0.0.1:3133 XAI_API_ORIGIN=http://127.0.0.1:3133 REDDIT_API_ORIGIN=http://127.0.0.1:3133 REDDIT_AUTH_ORIGIN=http://127.0.0.1:3133 HN_API_ORIGIN=http://127.0.0.1:3133 NEWS_RSS_ORIGIN=http://127.0.0.1:3133 BRAVE_API_ORIGIN=http://127.0.0.1:3133 X_API_ORIGIN=http://127.0.0.1:3133 DISCORD_API_ORIGIN=http://127.0.0.1:3133 RESEND_WEBHOOK_SECRET=whsec_dGVzdC1zZWNyZXQ= SALES_POSTAL_ADDRESS="1 Test Street, Philadelphia, PA 19103" CLIENT_HUB_URL=http://127.0.0.1:3123 SHOE_REVIEW_FIXTURE=scripts/journeys/fixtures/shoe-review.json ENGINEERING_REVIEW_FIXTURE=scripts/journeys/fixtures/engineering-review.json ASSEMBLY_COMPOSE_FIXTURE=scripts/journeys/fixtures/assembly-compose.json PLUSH_REVIEW_FIXTURE=scripts/journeys/fixtures/plush-review.json PLUSH_READ_FIXTURE=scripts/journeys/fixtures/plush-read.json AI_FIXTURE="$FIX" AI_FIXTURE_DELAY_MS=300 TECH_PACK_BILLING=$([ "${JOURNEY_GATE:-on}" = off ] && echo off || echo on) START_RATE_LIMIT=1000 node src/server.js > "$T/server-j-a.log" 2>&1 & PA=$!
# the first server creates the tables; the other two start once it is up, so they never race to migrate an empty database
for i in $(seq 1 120); do curl -sf "http://127.0.0.1:3123/health" >/dev/null && break; sleep 0.5; done
# B: Shopify configured but unreachable, default limits
env "${COMMON[@]}" PORT=3124 CLIENT_HUB_URL=http://127.0.0.1:3124 AI_FIXTURE="$FIX" AI_FIXTURE_DELAY_MS=300 TECH_PACK_BILLING=on SHOPIFY_STORE_DOMAIN=unreachable-test.invalid SHOPIFY_CLIENT_ID=x SHOPIFY_CLIENT_SECRET=y MEMBERSHIP_CHECKOUT_URL=https://example.com/membership node src/server.js > "$T/server-j-b.log" 2>&1 & PB=$!
# C: a real (invalid) model key and no fixture, so every assistant call fails the way an API outage or an empty balance does
env "${COMMON[@]}" PORT=3125 CLIENT_HUB_URL=http://127.0.0.1:3125 ANTHROPIC_API_KEY=sk-ant-journeys TECH_PACK_BILLING=off PAYMENT_SWEEP=off START_RATE_LIMIT=1000 node src/server.js > "$T/server-j-c.log" 2>&1 & PC=$!
# D: a stand-in Shopify store (orders you put in it, an outage you switch on) and a server that reads it, so the payment sync can be tested end to end
node scripts/journeys/shopify-mock.mjs 3126 > "$T/shopify-mock.log" 2>&1 & PM=$!
env "${COMMON[@]}" HERO_AUTO=off CW_AUTO=off PORT=3127 CLIENT_HUB_URL=http://127.0.0.1:3127 RACE_CUSTOMER_SECRET=journey-race-secret AI_FIXTURE="$FIX" AI_FIXTURE_DELAY_MS=300 TECH_PACK_BILLING=on SHOPIFY_STORE_DOMAIN=mock.myshopify.com SHOPIFY_CLIENT_ID=x SHOPIFY_CLIENT_SECRET=y SHOPIFY_API_ORIGIN=http://127.0.0.1:3126 SHOPIFY_APP_CLIENT_ID=journey-app SHOPIFY_APP_CLIENT_SECRET=journey-app-secret SHOPIFY_MERCHANT_ORIGIN=http://127.0.0.1:3126 SHOPIFY_WEBHOOK_URL=http://127.0.0.1:3127/shopify/webhooks START_RATE_LIMIT=1000 node src/server.js > "$T/server-j-d.log" 2>&1 & PD=$!
# E: the fixture draft carries a flaw the fixture reviewer finds, and the exchange runs slowly enough for a browser to watch the pop-up
env "${COMMON[@]}" HERO_AUTO=off CW_AUTO=off MESH_POLL_MS=300 MESH_FIXTURE_MS=1200 CHECK_FIXTURE_SCORE=92 PORT=3128 CLIENT_HUB_URL=http://127.0.0.1:3128 AI_FIXTURE=scripts/journeys/fixtures/ai-runner-needsfix.json AI_FIXTURE_DELAY_MS=300 LOOP_STEP_DELAY_MS=450 TECH_PACK_BILLING=off PAYMENT_SWEEP=off START_RATE_LIMIT=1000 node src/server.js > "$T/server-j-e.log" 2>&1 & PE=$!
# F: like E, but the studio runs by itself: the hero image is made from the photo inside the exchange, and waits for a person's approval
env "${COMMON[@]}" CUTOUT_FIXTURE=1 HERO_AUTO_APPROVE=off MESH_POLL_MS=300 MESH_FIXTURE_MS=1200 CHECK_FIXTURE_SCORE=92 PORT=3129 CLIENT_HUB_URL=http://127.0.0.1:3129 AI_FIXTURE=scripts/journeys/fixtures/ai-runner-needsfix.json AI_FIXTURE_DELAY_MS=300 LOOP_STEP_DELAY_MS=150 TECH_PACK_BILLING=off PAYMENT_SWEEP=off START_RATE_LIMIT=1000 node src/server.js > "$T/server-j-f.log" 2>&1 & PF=$!
# G: the studio as a customer gets it: the hero is approved by itself when it is good enough, then the colourways and the 3D model follow
env "${COMMON[@]}" SHOPIFY_TOKEN_KEY=journey-token-key QUICKBOOKS_CLIENT_ID=qbid QUICKBOOKS_CLIENT_SECRET=qbsec QUICKBOOKS_ENV=sandbox QUICKBOOKS_AUTH_ORIGIN=http://127.0.0.1:3133 QUICKBOOKS_OAUTH_ORIGIN=http://127.0.0.1:3133 QUICKBOOKS_REVOKE_ORIGIN=http://127.0.0.1:3133 QUICKBOOKS_API_ORIGIN=http://127.0.0.1:3133 QUICKBOOKS_APP_ORIGIN=http://127.0.0.1:3133 QUICKBOOKS_PAYMENTS=on QUICKBOOKS_PAYMENTS_ORIGIN=http://127.0.0.1:3133 STRIPE_SECRET_KEY=sk_test_journey STRIPE_PUBLISHABLE_KEY=pk_test_journey STRIPE_WEBHOOK_SECRET=whsec_journey STRIPE_API_BASE=http://127.0.0.1:3135 AUTOPAY_TEST_CLOCK=1 AUTOPAY_EVERY_MS=2000000000 AUTOPAY_DELAY_MS=0 CUTOUT_FIXTURE=1 EMAIL_CAPTURE=1 STUDIO_DAILY_PACKS=1000 MESH_PER_DAY=1000 MESH_POLL_MS=300 MESH_FIXTURE_MS=1200 CHECK_FIXTURE_SCORE=92 PORT=3130 CLIENT_HUB_URL=http://127.0.0.1:3130 AI_FIXTURE=scripts/journeys/fixtures/ai-runner-needsfix.json AI_FIXTURE_DELAY_MS=300 LOOP_STEP_DELAY_MS=150 TECH_PACK_BILLING=off PAYMENT_SWEEP=off START_RATE_LIMIT=1000 node src/server.js > "$T/server-j-g.log" 2>&1 & PG=$!
# H: the daily studio limit is one pack: the first gets the whole studio, the next ones wait and staff are told once
env "${COMMON[@]}" CUTOUT_FIXTURE=1 STUDIO_DAILY_PACKS=1 MESH_POLL_MS=300 MESH_FIXTURE_MS=1200 CHECK_FIXTURE_SCORE=92 PORT=3131 CLIENT_HUB_URL=http://127.0.0.1:3131 AI_FIXTURE=scripts/journeys/fixtures/ai-runner-needsfix.json AI_FIXTURE_DELAY_MS=300 LOOP_STEP_DELAY_MS=150 TECH_PACK_BILLING=off PAYMENT_SWEEP=off START_RATE_LIMIT=1000 node src/server.js > "$T/server-j-h.log" 2>&1 & PH=$!
for port in 3124 3125 3127 3128 3129 3130 3131; do for i in $(seq 1 120); do curl -sf "http://127.0.0.1:$port/health" >/dev/null && break; sleep 0.5; done; done
RC=0
# JOURNEY_SUITE picks a part of the run, so two machines can share it (the CI workflow does): core is everything but the Design Lab, lab is
# the Design Lab alone; unset runs it all.
SUITE="${JOURNEY_SUITE:-all}"
if [ "$SUITE" != lab ]; then
  node scripts/journeys/api.mjs          || RC=1
  if node -e "require(process.env.PLAYWRIGHT_PATH||'playwright')" 2>/dev/null; then node scripts/journeys/browser.mjs || RC=1; else echo "skipping the browser journeys (Playwright not found)"; fi
  node scripts/journeys/shopify-down.mjs || RC=1
  node scripts/journeys/model-down.mjs   || RC=1
  node scripts/journeys/payments.mjs     || RC=1
  node scripts/journeys/loop.mjs         || RC=1
  node scripts/journeys/studio.mjs       || RC=1
  node scripts/journeys/customer.mjs     || RC=1
  node scripts/journeys/cap.mjs          || RC=1
  node scripts/journeys/booth.mjs        || RC=1
  node scripts/journeys/contracts.mjs    || RC=1
  node scripts/journeys/autopay.mjs      || RC=1
  node scripts/journeys/team.mjs         || RC=1
  node scripts/journeys/workspace.mjs    || RC=1
  node scripts/journeys/plans.mjs        || RC=1 # starts a hub of its own on 3136, with the Design Lab's plans on, and a stand-in Stripe on 3137
fi
if [ "$SUITE" != core ]; then node scripts/journeys/lab.mjs || RC=1; fi
kill -9 $PA $PB $PC $PD $PE $PF $PG $PH $PM 2>/dev/null; wait $PA $PB $PC $PD $PE $PF $PG $PH $PM 2>/dev/null
# when a run finds problems, the servers' logs say why: kept where the caller asks (JOURNEY_LOG_DIR; the CI workflow uploads them)
if [ $RC != 0 ] && [ -n "${JOURNEY_LOG_DIR:-}" ]; then mkdir -p "$JOURNEY_LOG_DIR" && cp "$T"/*.log "$JOURNEY_LOG_DIR"/ 2>/dev/null; fi
[ -n "$THROWAWAY" ] && psql "postgres://postgres:postgres@localhost:5432/postgres" -qAtc "drop database if exists $THROWAWAY with (force)" >/dev/null 2>&1
echo "journeys: $([ $RC = 0 ] && echo 'all clear' || echo 'PROBLEMS FOUND')"; exit $RC
