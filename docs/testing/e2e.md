# Browser e2e: customer-scoped data (acting customer, impersonation, hidden prices)

Playwright tests that drive the real portal (production build) against a real
backend on a throwaway local database. They lock in the "effective customer"
rule (`src/lib/util/effective-customer.ts`, `docs/architecture/account-data-loading.md`):
an agent / manager / admin who picks an acting customer is served THAT
customer's palettes, price list, dealer discount, market and cart, never
their own (orders are the exception: an acting session lists every customer it
may act for, `docs/architecture/agent-all-orders.md`); an admin impersonation session is served the impersonated
customer's scope; a login with prices disabled sees no amount anywhere.

## Run it

```bash
pnpm install                 # once; installs @playwright/test
pnpm exec playwright install chromium   # once, if the browser is missing
E2E_BACKEND_DIR=../furnisystems-backend pnpm test:e2e
```

One command does everything: it resets and seeds the e2e database, starts the
backend, builds and starts the portal, runs the specs, stops both and drops the
database. A cold run takes about two minutes (the `next build` dominates).
`pnpm test:e2e:report` opens the HTML report (traces / screenshots of failures
are kept under `test-results/`).

Prerequisites:

* Postgres and Redis on loopback (the backend's `docker-compose up -d`:
  `furni_db` on 127.0.0.1:5432, Redis on 127.0.0.1:6379).
* A `furnisystems-backend` checkout that contains `test/e2e/` (seed + preload;
  branch `test/e2e-acting-scope`) with `pnpm install` and `pnpm generate` done.
  Point `E2E_BACKEND_DIR` at it (default: `../furnisystems-backend`).
* Free ports 4100 (backend) and 8190 (portal); override with
  `E2E_BACKEND_PORT` / `E2E_PORTAL_PORT`. Your normal dev servers (4000 / 8090)
  can keep running.

Dev-loop switches: `E2E_SKIP_BUILD=1` reuses the last `.next-e2e` build (only
valid if no portal source changed), `E2E_KEEP_DB=1` keeps the database after
the run, `pnpm exec playwright test e2e/tests/03-switch-customer.spec.ts` runs
one spec (the stack still starts and stops around it).

## Safety (what this can and cannot touch)

* The database is `furnidb_e2e_test` by default (`E2E_DATABASE_URL` to change).
  The seed, the backend preload and this suite all refuse unless the host is
  loopback and the name contains `e2e` and ends in `_test`
  (`furnisystems-backend/test/e2e/guard.ts`, `e2e/support/stack.ts`). The
  backend's own `.env` is never read (`DOTENV_CONFIG_PATH` points nowhere) and
  children get a hand-built environment, not the caller's.
* Redis uses DB index 14 (`REDIS_DB_INDEX`, 1-15 enforced), flushed at the start.
  A dev backend on the same Redis server (DB 0) shares no queue, session or
  rate-limit key with it.
* The portal is built into `.next-e2e` (never overwriting `.next`) with every
  backend URL pointing at `127.0.0.1:4100`.

### What is stubbed

| Effect | How it is off |
|---|---|
| E-mail (SendGrid): magic links, order confirmation, offers, invitations | Not used: tests mint magic-link tokens straight in the e2e database and redeem them through the real `/auth/magic-link` page; every other mail dep is an in-memory recorder (`test/e2e/preload.ts` -> `testV1Deps`). No `SEND_GRID_API_KEY` is set. |
| ERP / AX order push, status sync | `QUEUE_WORKERS_ENABLED=false` (no BullMQ worker at all) + the order-queue dep is a recorder; `AX_HOSTNAME` / `VILMERS_API_URL` point at a closed local port. |
| S3 / GCS (photos, customer files, proforma PDF, image variants) | Fake in-memory storage dep; no AWS / GCS credentials in the child environment (the guard refuses if any are set). |
| Webhooks, claims portal, revalidation | Recorders / `WEBHOOKS_ENABLED` unset. |
| Product images | `img.e2e.test` URLs do not resolve; images simply fail to load. |
| Service worker | Blocked in Playwright (`serviceWorkers: "block"`). |

## Seed (`furnisystems-backend/test/e2e/seed.ts`)

Everything is `e2e-` / `E2E` prefixed throwaway data. Amounts encode their
source: default list 3330, L1 1110 (customer A), L2 2220 (customer B).

| Who | Role | Scope |
|---|---|---|
| `agent`, `manager` | agent / manager | nothing of their own; manage A and B |
| `agent2` | agent | manages only C |
| customer A | b2b_customer | palettes P1 + P2, list L1, 10 % discount, market `e2em1` |
| customer B | b2b_customer | palette P3, list L2, 0 % discount, market `e2em2` |
| customer C | b2b_customer | palette P3, L2, 25 %; managed by nobody except `agent2` |
| customer H | b2b_customer | login with `is_prices_enabled = false`, order 8484.84, cart line 6161.61 |

One sofa (`e2e-sofa`, modules `E2E-FORM-A/B`) priced on all three lists. The
staff user used for impersonation and its throwaway password are in the seed
and in the generated `e2e/.generated/fixture.json` (git-ignored). Customers log
in by magic link only; there are no customer passwords.

## Specs (`e2e/tests`)

| Spec | Scenario |
|---|---|
| `01-agent-own-scope` | 1 agent with no scope: own scope, checkout blocked until a customer is picked; 4 clearing the selection |
| `02-acting-customer-scope` | 2 agent picks A, 5 manager picks A (+ a visible skip for "Manager"): configurator, palette picker, L1 prices, 10 % discount (module cards, price footer, cart summary, offer), palettes page |
| `03-switch-customer` | 3 A -> B: everything switches, reload keeps B, no flash of A / agent data (DOM observer + response scan) |
| `04-forged-acting-cookie` | 6 agent forges the cookie to an unmanaged customer: none of C's data (+ a control: a forged cookie for a managed customer IS honoured) |
| `05-impersonation` | 7 admin impersonation of A: A's scope, cart and orders |
| `06-prices-hidden` | 8 prices-hidden login: no amount in text or in HTML / RSC / fetch payloads (+ a control proving the detector finds the amounts of a prices-on login in text and payloads) |
| `09-agent-all-orders` | 12 agent / manager acting for A: the orders page and the profile table list A's and B's orders (never H's) with a Customer column; the customer filter narrows to B; B's order opens while A is selected; 12b a dealer keeps its own orders, no column or filter |
| `99-checkout-as-agent` | 9 checkout as agent acting for A (runs last, consumes A's cart) |

Tests run serially (`workers: 1`) on one stack; each test logs in on its own
fresh browser context and sends its own `X-Real-IP` (as nginx does in production),
so the backend's per-IP limits apply per test instead of to the portal server.

Known limits of the suite, on purpose:

* **Market** (scenario 2): the catalogue builder is not driven. The market of the
  effective customer is read from the configurator's `?debug=true` panel
  (`Customer components: market: ...`), which shows the same
  `useEffectiveCustomer()` components that `getCustomerMarket` reads. Price list
  id and palette ids are asserted there as well.
* **"Manager" (capitalised)** (scenario 5): `Customer.role` is a Postgres enum
  without that label, so the login cannot be seeded; the spec carries a visible
  `test.skip`. The case-insensitive comparison itself is pinned by
  `pnpm verify:acting-scope`.
* **Switch transition** (scenario 3): responses served while the switch settles
  are reported as an `observed-during-switch` annotation, not failed. Today the
  cart server action can answer with the previous customer's cart because it
  was sent with the old `actingCustomerId` cookie; the client drops it
  (`CartProvider` drift guard) and never renders it. Everything after the switch
  (client navigation, reload) must be clean, on screen and in every response.
* The `verify:*` scripts need `sucrase`, which is not a declared dependency
  (it arrives transitively with an npm install); the e2e suite does not.

## Adding a scenario

Arrange state with `e2e/support/api.ts` (direct REST calls, e.g. `seedActiveCart`)
or in the backend seed; assert through the browser. Use `data-testid`s (the
components already carry the ones listed in the specs) rather than text where
a label may change. `e2e/support/recorders.ts` has the "no flash" recorder
(DOM + network) and `clientNavigate` for navigations without a full load.
