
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

Not included: hotel room charging, liquor stock and excise register, online table booking.

## Business rules

- Prices exclude tax. Totals are calculated on the server only.
- A drink gets its price when it is added to the tab. Happy hour runs from 4.00 to 6.59 pm India time.
- A bar item with no happy-hour price is charged 70% of normal, rounded to Rs 10.
- Tax: food 5%, bar 18%, beach rentals 18%.
- Payment is by card only. Part payment leaves the tab open with the balance.
- Voiding an item that reached a station needs a manager and a reason.
- Nothing is deleted, and a closed day does not change.

Decisions and assumptions are recorded in [docs/decision-log.md](docs/decision-log.md). Tax and payment rules follow the client's instructions for this project and are not tax advice.

## Technology

| Part                           | Tools                           |
| ------------------------------ | ------------------------------- |
| Web                            | React 18, TypeScript, Vite      |
| API                            | Node.js 22, TypeScript, Express |
| Database                       | PostgreSQL, Prisma 6            |
| Planned: jobs and live updates | Redis, BullMQ, Socket.io        |
| Delivery                       | Docker, GitHub Actions, Render  |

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
    npm run dev

| Variable     | Purpose                                     |
| ------------ | ------------------------------------------- |
| PORT         | API port                                    |
| DATABASE_URL | Postgres connection (local port 5433)       |
| REDIS_URL    | Redis connection (for later features)       |
| JWT_SECRET   | Signs login tokens; use a long random value |
| SEED_PIN     | PIN for the test staff accounts             |

Never commit `.env`.

## API

| Method and path                         | Purpose                      | Status  |
| --------------------------------------- | ---------------------------- | ------- |
| GET /api/v1/health                      | Health check                 | Built   |
| POST /api/v1/auth/login                 | Staff sign in                | Built   |
| GET /api/v1/outlets/{id}                | One outlet with its stations | Built   |
| GET /api/v1/outlets/{id}/menu           | Menu on sale now             | Planned |
| POST /api/v1/orders                     | Place an order               | Planned |
| GET /api/v1/orders/{id}                 | Order with lines and total   | Planned |
| POST /api/v1/orders/{id}/status         | Move an order on             | Planned |
| GET /api/v1/kitchen/tickets?station=    | Open tickets                 | Planned |
| POST /api/v1/kitchen/tickets/{id}/ready | Mark ready                   | Planned |
| POST /api/v1/imports/menu               | Load the menu file           | Planned |
| GET /api/v1/reports/day?outletId=&date= | Day summary                  | Planned |

Sign in with the seeded captain:

    curl -X POST localhost:3000/api/v1/auth/login 
      -H 'content-type: application/json' 
      -d '{"company":"sunset","code":"TEST-CAPTAIN","pin":"YOUR_SEED_PIN"}'

Send the token as `Authorization: Bearer <token>`. A record belonging to another company returns 404.

## Roles

| Role    | Can do                                        |
| ------- | --------------------------------------------- |
| Admin   | Manage outlets, menu and prices; read reports |
| Manager | Void items, close the day, read reports       |
| Captain | Open tabs and order                           |
| Cashier | Take payments                                 |
| Station | Mark tickets ready                            |
| Viewer  | Read reports                                  |

## Tests

    cd api
    npm run typecheck
    npm test                  # needs the database running

## How we work

1. Branch from `main`, for example `task/menu-loading`.
2. Make small commits from your own GitHub account.
3. Open a pull request. Checks must pass and a teammate reviews it.
4. Merge. Never commit passwords, keys or client files.

## Roadmap to release

### Week 1: understand and set up (20 to 26 Dec 2026)

- [X] Read the requirements and send client questions
- [X] Get design approval for the first slice
- [X] Repository, Docker, CI and staging health check

### First slice (approved)

- [X] Company, outlet, station and staff models
- [X] Staff login, role permissions and company separation
- [ ] Connect a database to staging and run migrations
- [ ] Open a tab and add a drink
- [ ] Show the drink on the bar screen
- [ ] Client confirms the next step (nothing further is built before this)

### Week 2: ordering and menu (27 Dec to 2 Jan 2027)

- [ ] Submit the change request with impact, effort and risk
- [ ] Load the menu and staff list; loading twice creates no duplicates
- [ ] Prices per outlet and happy-hour pricing
- [ ] Orders with totals calculated on the server

### Week 3: kitchen and stock (3 to 9 Jan)

- [ ] Station screens updating within 2 seconds
- [ ] Catch up after a dropped connection
- [ ] Sold-out and limits, safe for simultaneous orders
- [ ] Move, join, split, part payment and voids

### Week 4: summaries, testing and release (10 to 21 Jan)

- [ ] Day close and group view
- [ ] Client acceptance test (14 Jan) and fixes
- [ ] Load test, security scan and one backup restore
- [ ] Client walkthrough

### Submission (21 Jan 2027)

- [ ] Tagged source and live address with a test login per role
- [ ] Test table QR, if guest QR ordering is confirmed
- [ ] Menu load report, design document and release note
- [ ] One-page staff guide, test and security results
- [ ] Demo video (8 minutes at most), feedback video and report
- [ ] Live presentation: each member explains their own part

## Open points

- Whether guests order by table QR
- Permissions for waiters and beach staff, discount limits and staff sign-in details
- How beach orders are shown, and when a business day ends
- Who approves voids and closes the day where no manager is listed

## Definition of done

A feature is done when its tests pass in CI, a teammate has reviewed it, it works on staging and its author can explain it.
