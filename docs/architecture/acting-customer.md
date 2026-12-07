# Acting customer ("who am I acting for")

Status: IMPLEMENTED 2026-12-05 (portal branch `fix/acting-impersonated-agent`,
backend branch `fix/acting-impersonated-agent`). The owner decided D8: **lifted**
(option B below). Sibling of `account-data-loading.md`.

Orders are NOT scoped by the acting customer (owner decision 2026-12-06): an
acting session lists every customer it may act for, with a customer filter.
See `agent-all-orders.md`.

## The design as built

**Backend (one rule, `src/auth/acting.ts`).**
`canActForCustomers(principal)` is the session gate: a portal session whose
customer role is manager / agent / admin and which is not a sub-account
login. Staff impersonation of such a customer passes, because the principal
IS the impersonated customer, but only when the impersonating staff role
may impersonate that customer directly (`mayImpersonate`: ADMIN). This is
re-checked on every request, so a customer promoted to agent during an
ACCOUNT_MANAGER's impersonation cannot start acting. `canActAsCustomer(principal, id)` adds the
target check: the managed set (`CustomerToManager`), or any live B2B customer
for a portal admin.

The same rule is used in three places:

- `resolveActingCustomer`, for `X-Acting-Customer-Id`;
- the `me.managed_customers.search` policy (`portalActing`), for the picker
  list;
- `GET /me` `capabilities.actForCustomers`, the capability the portal gates
  on.

Writes made while acting under impersonation record the whole chain:

- audit rows get `actorRealm=staff`, `actorId=<staff>`,
  `onBehalfOf=<customer>` and `meta.actingChain {staffId, agentId,
  customerId}`;
- orders get `metadata.placedBy` (the same three ids). `metadata.managerId`
  stays the staff id, as for every impersonated order.

**Portal.**

| Concern | Where |
|---|---|
| Write | `lib/data/acting-customer-actions.ts` `selectActingCustomer(id, {redirectTo})`, a server action. It calls `GET /me` with the header and writes the httpOnly cookie only on 200. 403 / 404 / failure come back as `{ok:false, error}`, which the picker shows. It then calls `redirect()` or `revalidatePath` in its own response, so no client `router.push` races it. |
| Read | The `(main)` layout resolves the full acting customer once per request (`getActingCustomerState`), plus `ordering` (below), and passes them as props. `ActingCustomerProvider` is a read-only view with no client state, hydration, retries or cookie access. |
| Picker gate | `canActForCustomers(customer)` (`lib/util/roles.ts`) reads the backend capability. The role list is only a fallback for legacy sessions. |
| Cookie lifetime | A session cookie (no Expires / Max-Age), httpOnly. Also cleared on signout, `/api/clear-session`, an invalid-session cleanup, every magic-link login and the impersonation hand-off (the portal has no other login path). |
| Ordering | `lib/util/ordering.ts` `resolveOrdering`: an acting role with nobody selected cannot order (`blockedBy: "select_customer"`). It is resolved by the layout and read by the configurator footer, the standard-product PDP (disabled button + "Select a customer to order" hint that opens the picker), the cart summary and checkout. `addCartItemAction`, `CartProvider.addItem`, `placeCheckoutOrderAction` and `sendCartOfferEmail` refuse it on the server (`lib/data/ordering.ts` `getOrderingState`) with `ACTING_CUSTOMER_REQUIRED`, translated in en/de/fr/da/lt. |
| Transport | A pick is validated on REST v1 only. The legacy GraphQL arm of `selectActingCustomer` is retired (fails closed): `_furni_jwt`-only logins no longer exist (middleware ends them, D2), so it could only run after an unexpected v1 401. |

Before this change, a standard product's "Add to Cart" was enabled for an
agent with nobody selected. `CartProvider.resolveCartId()` then threw
`Error("No active cart")` on the client, because there is no acting customer
and so no cart. No backend call was made, so this was not a 4xx and not
`CART_LINE_PRICING`. The PDP showed the generic "add to cart failed" toast.

The sections below are the assessment that led here, kept for the record.

## The incident (test, 2026-12-05)

Report: a staff user picks "NO987701633 - BOHUS ALESUND (190) AS" in the
header selector. The selector shows it, the configurator stays in the
"no palette" scope, and after a reload the selection is gone.

Evidence (test server, read-only):

- `Session` rows: the "agent" was a **staff impersonation of agent
  253340**, `kind = impersonation`, created
  12:23:04 and 14:02:26. No interactive agent session existed that day.
- Backend log, seconds after each of those sessions started:
  `v1 request rejected {"code":"ACTING_NOT_ALLOWED","path":"/api/v1/me","status":403}`,
  about 20 times a minute (12:23:13-12:23:59 and 14:02:36-14:03:31). The
  file holds 93 of them: 40 on `/me`, the rest on catalogue reads (category
  products and facets, product by permalink, configurator).
  There were **no** acting 404s. The log has no session id, so the link to
  the impersonation is timing, plus the fact that no other portal session
  for an acting role was active.
- Data is fine: 250346 is a live B2B customer, managed by 253340 and 254530
  (`CustomerToManager`). It has one fabric palette linked directly.
  Its customer group 49 has none.
- Reproduced locally: `e2e/tests/07-impersonated-agent-acting.spec.ts`
  (scenario 10) fails on 839b6c1c. After the pick, the cookie holds A, but
  `GET /api/acting-customer` serves `null`. The e2e backend logged
  `ACTING_NOT_ALLOWED` for the same calls, so it is the same mechanism.

### Root cause

The backend has two rules for "may this session act". The portal follows
neither.

| Gate | Impersonated agent |
|---|---|
| `GET /me/managed-customers`, policy `me.managed_customers.search` (`src/auth/policies.ts`): role + no sub-account | **allowed**: the picker lists the agent's customers |
| `resolveActingCustomer` (`src/auth/scopes.ts`): D8, `impersonatedBy !== null` | **403 ACTING_NOT_ALLOWED** on every call with `X-Acting-Customer-Id` |
| Portal `canActForCustomers` (`lib/util/roles.ts`): role only | picker shown. The nav even renders the sub-header *because* `isImpersonatedByManager` |

Both sides use the same customer set (`CustomerToManager.managerId = me`),
so the hypothesis that the list and the check disagree on which customers
an agent manages is wrong. They disagree on whether this session may act
at all.

The 403 then splits the portal's copies of the selection three ways:

1. **Cookie**: written by the client, kept, because a 403 is "not stale".
2. **Server**: `withActingRetry` drops the header and serves the agent's own
   scope. `getActingCustomerState()` returns `customer: null, staleId: null`.
3. **Client**: the provider keeps the slim picker row. `/api/acting-customer`
   answers `{customer: null}`, which the hydration loop reads as "nothing to
   hydrate". `shouldAdoptServerActing(slimRow, null)` is false. The row
   stays slim, so the configurator has no palette.

After a reload, the layout seeds the provider with `null`, so the selector
shows nothing. The cookie survives, and every v1 read keeps paying for a
403 plus a retry.

The local suite passed because it only logs agents in interactively.

## Assessment of the current design

### 1. Source of truth and copies

The intended source of truth is the `actingCustomerId` cookie. But it is
written by **browser JavaScript, unvalidated, for one year, and not bound to
the session**. Copies that can disagree:

| Copy | Written by | Can disagree because |
|---|---|---|
| `actingCustomerId` cookie | `document.cookie` on pick | never validated; one year; cleared only by the impersonation hand-off (`auth/impersonation/actions.ts`), not by signout or a magic-link login, so it carries over to the next login in that browser |
| `ActingCustomerProvider` state | the pick (slim row), the layout prop, hydration fetch, resync | slim row vs server null (this bug); stale prop vs newer pick |
| layout `initialActingCustomer` prop | per-request `getActingCustomerState()` | 403 -> null while the cookie is set |
| `CartProvider` acting id | `actingCustomer.id` + drift resync | follows the provider, so it inherits its errors |
| `X-Acting-Customer-Id` (per v1 call) | `actingCustomerIdForV1()`: cookie + role | sent even when the backend refuses it (403 + retry on every read) |
| `/api/acting-customer` hydration | route handler | a second read path to the same state, polled with retries |

There is no localStorage or sessionStorage copy.

Six copies of one fact, three of them reconciled by timing heuristics
(`shouldAdoptServerActing`, hydration retries at 0/1.5/4/10 s, client-side
stale clear). Each fix this week added a reconciliation rule for one
disagreement. None removed a copy.

### 2. Should selection be a server-side write plus a server re-render?

Yes. **Validate on write.** The pick calls a server action that:

- calls `GET /me` with `X-Acting-Customer-Id: <id>`;
- on 200 sets the cookie (httpOnly, Secure, SameSite=Lax), **bound to the
  session** (store `<sid>:<id>`, or clear it on login, logout and
  impersonation hand-off);
- on 403 or 404 returns a visible error to the picker and writes nothing;
- then calls `redirect()` (landing page) or `revalidatePath` itself.

The browser never writes the cookie, so a refused or unknown id can never
be "selected".

Note on aafe8fb9 (the Next 15 action queue): the hydration action was
discarded because the client dispatched `router.push` / `router.refresh`
while it was in flight. If the action performs the navigation itself
(`redirect()` inside the action, no client `router.push`), nothing races it.
The E2E suite has to prove this (scenario 3, and scenario 10 under the
chosen D8 outcome).

### 3. Should the full scope be resolved once on the server?

Yes. The `(main)` layout already resolves the acting customer once per
request (`getActingCustomerState`, React `cache`). Pass the **effective
customer** (palettes, price list, discount, market, components, tags,
delivery terms) down as a prop, and make the client context a read-only view
of it. `useEffectiveCustomer()` stays as the accessor. It just stops
computing anything. This removes the slim row as state, `actingHydrating`,
`isSlimActingRow`, `shouldAdoptServerActing`, the hydration loop and
`/api/acting-customer`.

### 4. Do the picker and the backend use the same definition?

- The customer set: yes, `CustomerToManager.managerId = caller` on both sides.
- Whether the session may act: **no**. The list policy permits impersonated
  sessions and the acting check refuses them (D8). The portal mirrors only
  the role (`ACTING_ROLES`), not the session conditions (impersonation,
  sub-account).

Fix: one backend predicate, `canActAsCustomer(principal)` (realm portal, no
sub-account, D8, role). Use it in `resolveActingCustomer` and in the
`me.managed_customers.search` policy. Expose it, for example as
`capabilities.actForCustomers` on `GET /auth/session` or `GET /me`, so the
portal gates the picker on the backend's answer instead of a mirrored list.

### 5. Which of this week's changes to revert

| Commit | Verdict |
|---|---|
| 2dc3ab60 slim v1 picker rows | **keep** for the list. A slim row must stop being acting *state* |
| aafe8fb9 hydration via route + retries | **replace** (validate on write + server props) |
| 756861f9..887cbc56 account Server Components | **keep** (unrelated, and the right direction) |
| e5c34391 scope key | **keep** (unrelated) |
| c194793c client-side stale clear | **replace**: the write path validates, and a server action or route can delete the httpOnly cookie |
| 147bb330 effective-customer rule / `shouldAdoptServerActing` / `actingHydrating` | **keep the rule** (`resolveEffectiveCustomer`, what is login-scoped); **remove** the slim/adopt/hydrating machinery |
| 0ac8b065 shared acting-role list | **superseded** by the backend capability. Keep it only as a fallback for legacy GraphQL sessions |
| backend `resolveActingCustomer` + header | **keep**. Extract `canActAsCustomer` and share it with the list policy |

## Decision (owner, 2026-12-05): D8 lifted (option B)

D8 ("no acting while impersonated", `MIGRATION_HANDOFF.md`) is enforced by
the backend acting check only. "D8 in the UI" (2c-9) was never done. The
staff user's goal was to work as the agent for the agent's customer.

- **A. Keep D8.** Hide the picker for impersonated sessions (backend
  capability false). The list policy also refuses them. Staff impersonate
  the customer directly. That works today: the same staff user impersonated
  250346 itself at 12:23:59.
- **B. Lift D8.** Allow acting under impersonation. Orders and carts would
  then carry three identities: staff `actorStaffId`, agent and customer.
  This needs an audit and attribution review (order `managerId`,
  `orders.price_override` is already `portalWhenImpersonated`) and a
  security sign-off.

The target design above is the same for A and B. Only the backend predicate
differs.

## Target design (summary)

1. Backend: `canActAsCustomer(principal)` shared by `resolveActingCustomer`
   and `me.managed_customers.search`. Expose it as a capability.
2. Portal write path: one server action `selectActingCustomer(id | null)`.
   It validates with `GET /me` + header, sets or clears an httpOnly cookie
   bound to the session, then `redirect()` / revalidate. Errors come back to
   the picker.
3. Portal read path: the `(main)` layout resolves the effective customer
   once per request. Client components read props. There is no client
   hydration, no retries and no client cookie writes.
4. `actingCustomerIdForV1()` sends the header only when the cookie belongs
   to this session and the capability is true. A refused id is therefore
   never sent on every read.
5. CartProvider keys on the server-provided effective customer id only.

Size: about 15 portal files (provider, cart context, selector + list, nav,
callout, layout, effective-customer util and context, acting-customer data,
customer-search, cookie util, `/api/acting-customer`, configurator
consumers), plus a small backend change (predicate, policy, capability
field, tests).

## Regression

`e2e/tests/07-impersonated-agent-acting.spec.ts` (scenario 10): a staff
user impersonates the seeded agent. Invariant, valid under A and B: the
selector never shows a customer the server does not serve. Under A there is
no picker and no acting cookie. Under B, picking A gives A's palettes at
once (client navigation) and after a reload. It is red on 839b6c1c.
