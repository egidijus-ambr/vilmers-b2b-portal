# Orders of an acting session: every customer, not the selected one

Status: IMPLEMENTED 2026-12-07 (backend and portal branch `feat/agent-all-orders`).
Siblings: `acting-customer.md`, `account-data-loading.md`.

## The owner correction (2026-12-06)

> When a sales rep or agent visits the orders page (or the profile orders
> table) he must see ALL orders. Currently he is able to see only the selected
> customer's orders.

This reverses decision **D4** ("acting narrows `/me/orders`").

## Why it was narrowed

The narrowing came from one place. Every `/me/*` route built its caller with
`actorFromV2Principal(principal, actingCustomerId)`. When a customer is
selected, that actor *becomes* the target customer (role `customer`, no managed
set), so `v1OrdersScope` served the target's orders only. The portal sent
`X-Acting-Customer-Id` on the list, the detail and the invoice PDF. When nobody
was selected, the same scope already gave an agent its own company plus its
managed customers (owner decision 2026-11-11). So the list changed with the
top-bar selection, and nothing else did.

## The rule now

**One rule decides the set.** `src/auth/acting.ts` `actingTargetSet(caller)`
returns one of three values:

- `none`: the session gate refuses. This covers a role that may not act, a
  sub-account login, or an impersonation the staff role may not take.
- `allB2B`: a portal admin, which may act for any live B2B customer.
- `managed(ids)`: a manager or agent, which may act for its live B2B managed
  customers.

`canActAsCustomer` (the `X-Acting-Customer-Id` check) and the order scope both
read this set, so they cannot drift. The duplicate managed-customer filter that
`orders.service.ts` used to keep is gone.

**Order reads run as the session.** `meOrdersCaller` serves `GET /me/orders`,
`GET /me/orders/:id` and `GET /me/orders/:id/invoice.pdf`:

- The header is still validated. An unknown or unmanaged customer gets 404,
  and a sub-account or impersonated end-customer gets 403, as on every `/me`
  route.
- The header never narrows these three routes.

| Session | Orders (list = detail = invoice) |
|---|---|
| customer main login (dealer) | its company's (unchanged) |
| sub-account login | that sub-account's (unchanged) |
| impersonated end-customer | its company's (unchanged) |
| manager / agent, with or without a selected customer | its own company's + its live B2B managed customers' |
| agent / manager impersonated by staff ADMIN | the same as the agent itself |
| agent impersonated by a staff role that may not impersonate agents | its own company's only (the acting gate refuses; previously own + managed) |
| portal admin ("Account Manager"), with or without a selected customer | every order |

**Filter.** `?customerId=` narrows the list:

- For a session that may act, the backend validates it with
  `mayPortalCallerUseCustomer`, the same rule as the header. The session's
  own customer or a customer it may act for is accepted; anything else gets
  404.
- For dealers it stays a plain filter, so an id outside their scope returns an
  empty page.

**Customer reference.** Each list row's `purchasedBy` is `{ id, name,
companyName, accountCode }`. `companyName` is additive. It is read through the
same nested select, so it costs no extra query.

**Cost per page** is a fixed number of queries:

- the managed-set liveness check (one query; none for a portal admin);
- the count;
- the page;
- with a filter, one more customer check;
- the invoice shared-code lookup;
- the Stage 3 `erpChanged` markers.

A unit test pins that a page of 50 rows costs the same queries as a page of
one.

**Unchanged:**

- Prices-hidden follows the session login (`features.prices`).
- The dealer shared-invoice-code rule still withholds a code that appears on
  another customer's order, also in these lists and downloads.
- The GraphQL `getCustomerOrders` (legacy-only sessions) is untouched.

## Two choices that are behaviour, not bug fixes

1. **The portal admin keeps "every order"**: any purchaser, including guests,
   non-B2B and soft-deleted customers. This is owner decision 2026-10-28. It is
   a superset of its acting set ("any live B2B customer"), and that is
   deliberate. Deriving the admin's orders strictly from the acting set would
   have hidden orders admins see today.
2. **An agent impersonated by a staff role that may not impersonate agents**
   now sees only its own company's orders. This session can only exist when a
   customer is promoted to agent during an ACCOUNT_MANAGER's impersonation. It
   follows from using the one acting rule, which refuses that session; before,
   the order scope ignored the gate.

## Portal

- `lib/data/me-v1.ts`: `v1ListOrders` / `v1GetOrder` take no acting id. The
  list forwards `customerId`.
- `lib/data/orders.ts`: no acting cookie and no `withActingRetry`, so a stale
  or refused acting cookie cannot touch the orders.
- The invoice BFF uses `v1SelfBinary` (`lib/data/v1-bff.ts`), which never sends
  the header.
- `/api/account/orders` accepts `customerId`, parsed by
  `lib/util/orders-customers.ts` `parseOrdersCustomerId`. A bad value means no
  filter.
- The orders table (`modules/account/components/orders-table`) is shared by the
  orders page and the profile overview. For `canActForCustomers(session)`, it
  shows:
  - a Customer column with company name (else name) and the account code;
  - a customer filter (`customer-filter.tsx`). The default is "All customers".
    Options come from `searchCustomersForSelector`, the picker's own search.
    Picking one only filters the table: it never changes the acting customer.
- Dealers keep the Location column and get no filter.
- `getAccountScopeKey` is now the logged-in customer only. A top-bar switch no
  longer remounts the table, so search, page and filter survive it.
- i18n: `orders-customer-filter*` in en / de / fr / lt / da. These are drafts;
  only en is reviewed.

## Tests

- Backend unit:
  - `actingTargetSet` per session, and agreement with `canActAsCustomer`;
  - the order scope per session, including both impersonation cases;
  - `customerId` validation per role;
  - fixed queries per page.
- Backend integration:
  - `me.integration`: an acting manager sees its whole set; the portal admin
    acting sees everything; the acting header is still validated; `purchasedBy`
    content; the filter per role; another managed customer's detail and invoice
    while acting; a shared code stays withheld.
  - `matrix.integration`: bravo's order and the non-B2B invoice are now 200
    while acting.
- Portal: `pnpm verify:agent-orders` covers the adapter, labels, filter parsing
  and visibility. It also checks that no order read sends
  `X-Acting-Customer-Id`.
- E2E: `e2e/tests/09-agent-all-orders.spec.ts`:
  - An agent or manager acting for A sees A's and B's orders (not H's) on the
    orders page and the profile, filters to B, and opens B's order.
  - A dealer gets no Customer column or filter.
