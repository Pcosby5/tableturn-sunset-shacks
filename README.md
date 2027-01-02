# TableTurn: tab, ordering and kitchen system

TableTurn is a web application for beach shack restaurants. Captains take orders on their phones, each item reaches the right station at once, and everything stays on the guest's tab until it is paid. It is Phase 1 (Release 1.0) of a LogicVeda web development internship project, built for the client Sunset Shacks LLP, Goa.

**Staging health check:** https://tableturn-api-staging.onrender.com/api/v1/health

## The problem

Orders are written on paper and copied to a running bill. Items go missing, happy-hour prices are argued over, guests who move get billed twice or not at all, and takings do not match at day close.

## What Release 1.0 will do

- Support several restaurant companies in one system, with no data mixing
- Manage outlets, tables, sunbeds, stations and staff roles
- Hold a menu with prices per outlet and happy-hour prices
- Keep one open tab per table or sunbed; move, join, split and part-pay tabs
- Show live tickets on bar, kitchen, tandoor and pizza screens
- Stop orders for sold-out items at once
- Recover safely when the network drops
- Load the client's menu file, with a row-by-row report
- Close each day per outlet, with a group view

Not included: hotel room charging, liquor stock and excise register, online table booking, sunbed QR ordering (deferred by the client) and the beach party entry (left out of this release).

## Business rules

- Prices exclude tax. Totals are calculated on the server only. Money is stored in paise.
- A drink gets its price when it is added to the tab. Happy hour runs from 4.00 to 6.59 pm India time.
- A bar item with no happy-hour price is charged 70% of normal, rounded to Rs 10.
- Tax: food 5%, bar 18%, beach rentals 18%.
- Payment is by card only. Part payment leaves the tab open with the balance.
- Voiding an item that reached a station needs a manager and a reason.
- Nothing is deleted, and a closed day does not change.

Decisions and assumptions are recorded in [docs/decision-log.md](docs/decision-log.md). Tax and payment rules follow the client's instructions for this project and are not tax advice.

## Technology

| Part | Tools |
|---|---|
| Web | React 18, TypeScript, Vite |
| API | Node.js 22, TypeScript, Express |
| Database | PostgreSQL, Prisma 6 |
| Planned: jobs and live updates | Redis, BullMQ, Socket.io |
| Delivery | Docker, GitHub Actions, Render |

## Project structure

    web/                 React application
    api/
      src/modules/       one folder per area (auth, outlets, ...)
      src/workers/       background jobs
      prisma/            schema, migrations, seed
      test/              automated tests
      Dockerfile
    docs/decision-log.md
    docker-compose.yml   local Postgres and Redis
    render.yaml          staging service

## Run it locally

You need Node 22, Docker and Git.

    git clone https://github.com/Pcosby5/tableturn-sunset-shacks.git
    cd tableturn-sunset-shacks
    docker compose up -d

API:

    cd api
    cp .env.example .env      # set JWT_SECRET and SEED_PIN
    npm ci
    npx prisma migrate dev
    npm run db:seed
    npm run dev               # http://localhost:3000

Web, in a second terminal:

    cd web
    npm ci
    npm run dev               # http://localhost:5173

| Variable | Purpose |
|---|---|
| PORT | API port |
| DATABASE_URL | Postgres connection (local port 5433) |
| REDIS_URL | Redis connection (for background jobs) |
| JWT_SECRET | Signs login tokens; use a long random value |
| SEED_PIN | PIN for the test staff accounts |

Never commit `.env`.

## Staging

- API: https://tableturn-api-staging.onrender.com
- Web: Render static site that rewrites `/api/*` to the API
- Database: Neon (the Render free database allowance was already used)
- Redis: Render Key Value instance; add its internal URL to the API service as `REDIS_URL`
- After a merge with new migrations, run `npx prisma migrate deploy` with the Neon `DATABASE_URL`
- Set a new `SEED_PIN` in the API service environment before you run the seed (do not use a PIN written in chat)

## API

The addresses in the programme brief are fixed and tested automatically; do not rename them.

| Method and path | Purpose | Status |
|---|---|---|
| GET /api/v1/health | Health check | Built |
| POST /api/v1/auth/login | Staff sign in | Built |
| GET /api/v1/outlets/{id} | One outlet with its stations | Built |
| GET /api/v1/floor | Places and drinks for the captain | Built |
| GET /api/v1/outlets/{id}/menu | Menu on sale now, with current price, happy-hour mark and station | Built |
| GET /api/v1/outlets | Outlets in the signed-in company, for the admin menu screen | Built |
| POST /api/v1/orders | Place an order with one or more items; each line goes to its station; saves the order source | Built: captain (CAPTAIN); cashier (COUNTER, ORDER_DESK) |
| GET /api/v1/orders/{id} | Order with lines and total | Built |
| GET /api/v1/tabs/open?placeId= | Open tab for a place, with lines and totals | Built |
| POST /api/v1/tabs/move | Move an open tab to a free place | Built |
| POST /api/v1/tabs/join | Join an open tab with the tab open at another place | Built |
| POST /api/v1/orders/{id}/status | Move an order on: PLACED → PREPARING → READY → SERVED only | Built |
| GET /api/v1/kitchen/tickets?station= | Open tickets for one station; station staff see only their own station | Built: bar, kitchen, tandoor, pizza and beach |
| POST /api/v1/kitchen/tickets/{id}/ready | Mark ready | Planned |
| POST /api/v1/imports/menu | Start the menu load; returns 202 with an import id | Built |
| GET /api/v1/imports/{id} | Import status and row report | Built |
| GET /api/v1/reports/day?outletId=&date= | Day summary | Planned |

Load the menu file as an Admin (send the client file as the request body; never commit it):

    curl -X POST localhost:3000/api/v1/imports/menu \
      -H "Authorization: Bearer <admin token>" \
      -H "content-type: application/octet-stream" \
      --data-binary @SUNSET_MENU_SEASON_26-27.xlsx

The reply is `202` with the import id. A worker inside the API process loads the file. Poll the job; status goes QUEUED, PROCESSING, then COMPLETED (or FAILED with an error):

    curl localhost:3000/api/v1/imports/<import id> \
      -H "Authorization: Bearer <admin token>"

When COMPLETED, the job holds the row report: each row is LOADED, CORRECTED or LEFT_OUT, with the reason. Loading the same file again updates by item code and adds nothing. If Redis is down, POST returns 503 and the job is marked FAILED.

Sign in with the seeded captain:

    curl -X POST localhost:3000/api/v1/auth/login \
      -H 'content-type: application/json' \
      -d '{"company":"sunset","code":"TEST-CAPTAIN","pin":"YOUR_SEED_PIN"}'

Seeded test accounts use the same PIN: `TEST-ADMIN`, `TEST-CAPTAIN`, `TEST-CASHIER`, `TEST-MANAGER`, and one station account each: `TEST-BAR`, `TEST-KITCHEN`, `TEST-TANDOOR`, `TEST-PIZZA` and `TEST-BEACH`. `TEST-STATION` also works at the bar. The test drinks `Test Beer` and `Test Mojito` are off sale, so they do not show on the order screen.

Send the token as `Authorization: Bearer <token>`. A record belonging to another company returns 404. All times are shown in Asia/Kolkata (IST).

## Roles

| Role | Can do |
|---|---|
| Admin | Manage outlets, menu and prices; read reports |
| Manager | Void items, close the day, read reports |
| Captain | Open tabs and order |
| Cashier | Take payments |
| Station | See their own station's open tickets; mark ready (later) |
| Viewer | Read reports |

## Tests

    cd api
    npm run typecheck
    npm test                  # needs the database and Redis running

## How we work

1. Branch from `main`, for example `task/menu-import`.
2. Make small commits from your own GitHub account.
3. Open a pull request. Checks must pass and a teammate reviews it.
4. Merge. Never commit passwords, keys or client files. This repository is public.
5. Add a test with each feature, and log every client decision or assumption.

## Roadmap to release

### Week 1: understand and set up (20 to 26 Dec 2026)

- [x] Read the requirements and send client questions
- [x] Get design approval for the first slice
- [x] Repository, Docker, CI and staging health check

### First slice (approved)

- [x] Company, outlet, station and staff models
- [x] Staff login, role permissions and company separation
- [x] Connect a database to staging and run migrations
- [x] Open a tab and add a drink
- [x] Show the drink on the bar screen
- [x] Client tested it and approved menu loading, then orders and tabs

### Week 2: ordering and menu (27 Dec to 2 Jan 2027)

- [x] Answer the change requests with impact, effort and risk
- [x] Load the menu file; loading twice creates no duplicates
- [x] Run the load as a BullMQ background job
- [ ] Load the staff list and report every row (required for acceptance; sign-in and role answers still open)
- [x] Prices per outlet and happy-hour pricing (in the import, to be verified); outlet menu endpoint and admin menu screen — [PR #6](https://github.com/Pcosby5/tableturn-sunset-shacks/pull/6)
- [x] Orders with totals calculated on the server for all stations
- [x] Send each item to its station; several items and quantities in one order; station screens and test accounts
- [x] Show all times in Asia/Kolkata (India time)
- [x] Tab view for a table or sunbed, with server totals (subtotal, GST and total)
- [ ] Tell the client the menu is loaded so she can check names and prices

### Week 3: kitchen and stock (3 to 9 Jan)

- [ ] Save an order source on every order (COUNTER, CAPTAIN, TABLE_QR, ORDER_DESK); cashiers place counter and order desk orders; change order status PLACED → PREPARING → READY → SERVED — [PR #8](https://github.com/Pcosby5/tableturn-sunset-shacks/pull/8) (stays open until the mentor answers on table QR)
- [ ] Station screens updating within 2 seconds
- [ ] Catch up after a dropped connection
- [ ] Mark tickets ready and change order status
- [ ] Sold-out and limits, safe for simultaneous orders
- [ ] Move, join, split, part payment and voids
- [ ] Flag tabs open more than six hours

### Week 4: summaries, testing and release (10 to 21 Jan)

- [ ] Day close and group view
- [ ] Phone layout, sign-out, stay signed in, limit failed logins
- [ ] Client acceptance test (14 Jan) and fixes
- [ ] Load test, security scan and one backup restore
- [ ] Client walkthrough

### Submission (21 Jan 2027)

- [ ] Tagged source and live address with a test login per role
- [ ] Test table QR, if the mentor says it is still required
- [ ] Menu load report, design document and release note
- [ ] One-page staff guide, test and security results
- [ ] Demo video (8 minutes at most), feedback video and report
- [ ] Live presentation: each member explains their own part

## Open points

- Whether a test table QR is still required now that guest QR ordering is deferred
- Whether the mentor agrees to support table QR as an order source in the API and tests only, with no guest screen (see decision log)
- Permissions for waiters and beach staff, discount limits and staff sign-in details
- How beach orders are shown, and when a business day ends
- Who approves voids and closes the day where no manager is listed

## Definition of done

A feature is done when its tests pass in CI, a teammate has reviewed it, it works on staging and its author can explain it.
