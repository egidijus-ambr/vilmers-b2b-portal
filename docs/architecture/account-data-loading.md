# Account area data loading

Status: implemented on `refactor/account-data-loading` (base `origin/main` ddcacfa3).

## Problem

Every `account/` page read its data through a **server action called from a
client `useEffect`**. Server actions are serialised in Next 15's router action
queue and are designed for mutations. Two consequences:

1. Any router navigation or `router.refresh()` issued while a read action is
   pending **discards it**, and the awaiting promise never settles, so the
   `loading` state never clears (spinner forever).
2. Effects with churning dependencies (`customer`, `t`, `router`, the acting
   customer) fire the read 2-3 times.

Observed: after checkout the full load of `/account/orders/details/<id>?placed=1`
ran the account layout's two actions, then the page's `retrieveOrder` (2-3x),
then a router `_rsc` GET; the action was discarded. Replacing `router.replace`
with `history.replaceState` did not help. The trace does not prove which caller
issued the `_rsc` fetch: candidates are Next syncing the router after the
patched `history.replaceState`, and the `router.refresh()` callers that can fire
at load under impersonation (`CartProvider` drift resync,
`ActingCustomerProvider` hydration), all while the global `CartProvider`'s
mount-time `getActiveCartAction` is also queued. The design does not depend on
the answer: no page read is a server action any more, so nothing a refresh or
navigation does can leave a page spinning.

## Findings (before)

| Where | What |
|---|---|
| `account/layout.tsx` (client) | `retrieveCustomer` + `getLoginPage` actions in an effect, full-page spinner, a **second** `CustomerProvider` (the `(main)` layout already provides the same customer from `getSessionCustomer()`). The error/retry branch was dead (`retrieveCustomer` swallows all errors). |
| `account/page.tsx`, `Overview` | customer from context; `getPricelistExportEnabled` action in an effect. |
| `orders/page.tsx` | `router.push` **during render** for a guest. `OrdersTable` read `listOrdersWithPagination` in effects (also inside Overview). |
| `orders/details/[id]/page.tsx` | `retrieveOrder` action in effect, deps `[customer, router, orderId, languageCode, t]`; URL strip via router/history. |
| `carts/page.tsx`, `CartsTable` | `listCarts` action in effect, re-read after every mutation. |
| `carts/details/[id]/page.tsx` | `getCartDetail` action in effect. |
| `carts/details/[id]/offer/page.tsx` | `getCartOffer` action in effect (847-line client page). |
| `fabric-palettes/page.tsx` | `getFabricPalettes` + `getFabricCalloutSettings` in effects; refetch keyed on `actingCustomerId`. |
| `profile/page.tsx` | `listRegions` action in effect. |
| `product-photos/*` | client Apollo SDK (`sdk.productPhotos`), **not** server actions. |

Identity flow (unchanged): the data functions (`lib/data/*`) resolve the v1
session / legacy `_furni_jwt` and the acting customer (`acting_customer`
cookie, sent as `X-Acting-Customer-Id` only for agent/admin, `v1-acting.ts`)
from request cookies. They work identically when called from a Server
Component or a Route Handler. Cookie *writes* they attempt (stale acting
cookie drop, session cleanup) are best-effort and already swallowed in a
render (`withActingRetry`, `dropActingIfConfirmedStale`), so the
retry-without-acting-header behaviour is preserved on the server.

`router.refresh()` callers: `acting-customer-context.tsx` (after the acting
cookie changes), `cart-context.tsx` (cart drift resync, after cart changes),
`show-all-products-toggle`. With server-rendered reads they now refresh the
account pages too, which replaces the old `actingCustomerId` effect dependency.

## Chosen pattern

* **Reads on the server.** `page.tsx` is an async Server Component: awaits
  `params`/`searchParams`, gates with `requireAccountCustomer()`
  (`lib/data/account-page.ts`; request-memoised `getSessionCustomer()`,
  `redirect('/<lang>/account')` for a guest, replacing render-time
  `router.push`), fetches through the existing `lib/data` functions (called as
  plain async functions), `notFound()` when missing.
* **Spinner = `loading.tsx` / Suspense**, not client state. Details routes get a
  `loading.tsx`; `account/loading.tsx` covers the rest.
* **Colocated `not-found.tsx`** (client, translated) keeps the old "order/cart
  not found" box with a back link instead of a generic 404.
* **Client components only for interaction**, receiving data as props
  (`*-view.tsx`). Translation stays in client views: the server `t` does not
  apply the per-brand i18n overrides (`I18nOverridesProvider`), so we did not
  introduce server i18n in this pass.
* **Mutations stay server actions**, followed by `router.refresh()` (carts
  table, offer e-mail, etc.); never a read action after a mutation.
* **Account layout** is a Server Component; the duplicate `CustomerProvider` is
  gone (the `(main)` one is used). `getPageByCode("login")` is only fetched
  for a guest.
* **Unavoidable client reads** (orders paging/search): plain `GET
  /api/account/orders` (Route Handler) with `AbortController`; the first page
  is server-rendered. Never a server action. The table's search / page state
  resets only when the DATA SCOPE changes: the server page computes
  `getAccountScopeKey()` (customer id + effective acting customer id, in the
  same render that read `initialData`) and the parent renders
  `<OrdersTable key={scopeKey}>`. A scope change remounts it (fresh state, the
  unmount cleanup aborts in-flight requests); an unrelated `router.refresh()`
  (cart drift resync) keeps search and page. Do not key on client acting state:
  it changes before the refreshed props arrive.

### Post-checkout banner (`?placed=1`)

`searchParams.placed` is read on the server and passed as `initialPlaced`; the
dismissal is local state. **The param is left in the URL.** Any URL rewrite
goes through Next's router bookkeeping (`history.replaceState` is patched and
re-syncs `useSearchParams`),
and with reads now server-side there is nothing to gain from stripping.
Trade-off: reloading the page shows the banner again. If that is unwanted, add a
`<StripPlacedParam/>` client effect that calls `history.replaceState` in
`requestIdleCallback` after the page has painted, never during load.

## Migration list

Migrated: account layout, account overview (+ `OrdersTable`), orders list,
order details, carts list (+ `CartsTable`), cart details, cart offer
(server fetch; interactive PDF/price-override UI stays a client component),
fabric palettes, profile.

Deliberately left:

* `product-photos/*`: reads via the client Apollo SDK against the backend, not
  server actions, so they are not subject to the action queue. Own provider
  with shared state across two routes; separate change.
* `CartProvider` (`getActiveCartAction` on mount, global): mutation-adjacent
  client state shared by header/cart/configurator; it is **no longer on the
  critical path of any account page** (pages do not wait on it), but a stuck
  action there still stalls later actions in the queue. Candidate follow-up:
  server-provide the initial cart and keep actions for mutations only.
* `getClaimsLink` (click-time action: a user-initiated one-shot, followed by a
  full navigation) stays an action. `ActingCustomerProvider` hydration is NOT an
  action any more (see "Effective customer").
* Dead code kept: `retrieveCustomer` in `lib/data/customer.ts` (still used by
  `getSessionCustomer`). `getLoginPage` was removed.

## SSR consequences (new with this change)

The old client layout rendered only a spinner on the server, so the account
client components were never server-rendered. They are now. Render bodies were
audited for browser globals (none: `window`/`document` uses are in handlers and
effects). Date formatting used the host locale/zone and would mismatch on
hydration, so tables and order details use `lib/util/format-date.ts` (UI-language
locale, fixed UTC zone): a deliberate display change from browser locale to UI
language. `offer-client.tsx` formats "today" in the viewer's local zone, but only after
mount (empty in the server render), so there is no hydration mismatch and
the printed date is the user's own date.

## Stale acting cookie

`actingCustomerId` is a plain client-written cookie; a server render cannot
delete it (read-only cookies), so `withActingRetry` could only retry without
the header, repeating the 404 + unscoped read on every render. Now
`getActingCustomerState()` (`lib/data/acting-customer.ts`) reports `staleId`
when the backend CONFIRMED the id unknown (v1 404 on GET /me with the header,
or an empty GraphQL search; a 403 keeps the cookie). The `(main)` layout passes
it to `ActingCustomerProvider`, which never presents that customer as selected
(not even for one frame) and clears the cookie in the browser, only if it still
holds that id. The render in flight already served the agent's own scope, so no
refresh is needed (and none can loop). Rejected: middleware (needs a backend
GET /me on every navigation) and a route handler / server action (a queue hop
to delete a cookie the client owns).

## Prices-hidden logins

Server-rendered props are part of the HTML / RSC payload, so hiding prices on
the client (`useCanSeePrices`) is not enough. REST v1 masks every amount for a
login with `features.prices === false` (orders list / detail incl.
`configurations[].price`, dealer discount and drawing amounts; cart lines and
drawings; offer `totalNet` and drawing). The legacy GraphQL path (legacy-only
sessions, a v1 session that needs a refresh in a render) knows nothing of the
flag. `lib/util/strip-prices.ts` is the transport-agnostic backstop, applied in
the account server pages and `/api/account/orders` before props reach a client
component (`sessionCanSeePrices()` from `lib/data/account-page.ts`, the same
predicate as `useCanSeePrices`). A no-op on already-masked v1 data. Not covered:
the configurator (a prices-hidden v1 login deliberately uses GraphQL there and
prices on the client) and the global CartProvider cart actions.

## Effective customer (acting scope)

Rule, one definition for server and client: customer-scoped data (fabric
palettes, price lists, additional components / market, tags, dealer discount,
delivery terms) belongs to the **effective customer**: the selected customer
for an agent / admin, else the session customer. Never the agent's own while
acting.

* Server: `actingCustomerIdForV1()` (`lib/data/v1-acting.ts`) is the id every
  v1 data function sends as `X-Acting-Customer-Id`; `getActingCustomerState()`
  (request-memoised) is the hydrated customer. The backend replaces the caller
  by the validated target for every `/me`, catalogue and cart read
  (`resolveActingCustomer` + `actorFromV2Principal`); an unmanaged target is a
  404, and the portal's `withActingRetry` falls back to the agent's own scope
  only for that 404 / `ACTING_NOT_ALLOWED`.
* Client: `useEffectiveCustomer()` (`lib/context/effective-customer.ts`, pure
  rule in `lib/util/effective-customer.ts`). Migrated: configurator palette ids
  and "no palette" warning, dealer discount (7 call sites), customer market (3
  catalogue surfaces). `useCustomer()` stays for what is login-scoped on
  purpose: `customer_account.is_prices_enabled`, `is_configurator_enabled`,
  `is_claims_enabled`, profile / e-mail, managers, the agent role.
* The selector row is **slim** (v1 `/me/managed-customers` carries identity
  only). It is marked `slim: true`; `actingHydrating` / `isHydrating` is true
  until the full row (GET /me + header) replaces it, and consumers show a
  loading state instead of "no palette". The full row arrives by two paths:
  the layout's refreshed `initialActingCustomer` (adopted when it is the same
  customer, `shouldAdoptServerActing`) and a retried `GET /api/acting-customer`
  route handler. Hydration used to be a server action, which Next's action
  queue discards when the pick's `router.push` / `router.refresh` runs.
* Verified by `pnpm verify:acting-scope` (portal) and
  `test/integration/api/v1/actingScope.integration.test.ts` (backend).
