import "server-only"

import { cache } from "react"
import { cookies } from "next/headers"
import { sdk } from "@lib/config"
import {
  ACTING_CUSTOMER_COOKIE,
  clearActingCookie,
  parseActingCookie,
} from "@lib/util/acting-customer-cookie"
import { canActForCustomers } from "@lib/util/roles"
import { getManagerIdFromToken } from "@lib/util/jwt-utils"
import { getSessionCustomer } from "./session-customer"
import { isV1ProblemError } from "@lib/furnisystems-sdk/client/v1-data"
import {
  isV1ImpersonationSession,
  mapV1MeToActingCustomer,
} from "@lib/furnisystems-sdk/modules/customer/v1-adapter"
import { describeV1Error, runIdentityCall, v1GetAuthSession, v1GetMeActing } from "./me-v1"

/**
 * Returns true when the current session was initiated by a sales manager
 * impersonating from saas-admin-ui. Detected by the presence of a non-null
 * `managerId` field in the `_furni_jwt` cookie payload. Server-only.
 */
export async function isImpersonatedByManager(): Promise<boolean> {
  return runIdentityCall("isImpersonatedByManager", {
    // v1 sessions: the backend's own answer (GET /auth/session principal /
    // session kind), not a token decode. On any failure: the legacy decode
    // of the same browser's `_furni_jwt` (a UI flag only, never authz).
    v1: async (bearer) => isV1ImpersonationSession(await v1GetAuthSession(bearer)),
    graphql: impersonatedByManagerFromLegacyToken,
    guest: () => false,
    onError: impersonatedByManagerFromLegacyToken,
  })
}

async function impersonatedByManagerFromLegacyToken(): Promise<boolean> {
  const token = (await cookies()).get("_furni_jwt")?.value
  if (!token) return false
  return getManagerIdFromToken(token) != null
}

/**
 * Read the acting-customer cookie and return its parsed numeric id, or null
 * if the cookie is missing or malformed. Server-only.
 */
export async function getActingCustomerId(): Promise<number | null> {
  const cookieStore = await cookies()
  return parseActingCookie(cookieStore.get(ACTING_CUSTOMER_COOKIE)?.value)
}

/**
 * Resolve the customer in scope for the current request.
 *
 * Returns:
 *  - guest                                  → null
 *  - end-customer (logged in)               → the logged-in customer (passthrough)
 *  - agent/admin without cookie             → null
 *  - agent/admin with valid cookie          → hydrated customer from searchCustomers
 *  - agent/admin with stale (unknown) cookie → null (cookie cleared where allowed)
 *
 * The return type is intentionally loose: depending on the path it's either
 * an `ExtendedStoreCustomer` (from retrieveCustomer) or a slimmer
 * `SearchCustomerResult` (from sdk.customer.searchCustomers). Downstream
 * callers only consume a small intersection of fields (`id`, `price_listId`,
 * `tags`, `role`).
 */
export async function getActingCustomer(): Promise<any | null> {
  return (await getActingCustomerState()).customer
}

/**
 * getActingCustomer, memoised per request (React `cache`).
 *
 * A stale acting cookie (the backend CONFIRMED the id unknown: v1 404 /
 * empty GraphQL search) resolves to `customer: null`. The cookie is only
 * ever written after the backend accepted the id (selectActingCustomer), so
 * a stale id is rare. A server-component render cannot delete it (read-only
 * cookies): the render serves the caller's own scope and shows nobody as
 * selected; the cookie is dropped by the next server action / route handler
 * that reads it (tryClearActingCookie, withActingRetry) or replaced by the
 * next pick (docs/architecture/acting-customer.md).
 */
export const getActingCustomerState = cache(resolveActingCustomerState)

/**
 * SERVER half of the effective-customer rule (client half:
 * lib/util/effective-customer.ts / lib/context/effective-customer.ts). Every
 * server read that is customer-scoped resolves it from the same two inputs:
 * the session customer's backend role and the acting cookie
 *   - the id to SEND as X-Acting-Customer-Id: actingCustomerIdForV1()
 *     (lib/data/v1-acting.ts, used by every v1 data function);
 *   - the hydrated customer for rendering / GraphQL: this function, memoised
 *     per request so the layout and the data functions share one /me call.
 */
async function resolveActingCustomerState(): Promise<{
  customer: any | null
}> {
  const me = await getSessionCustomer()
  if (!me) return { customer: null }

  // End-customers and any other non-elevated role just see themselves.
  if (!canActForCustomers(me)) return { customer: me }

  const storedId = await getActingCustomerId()
  if (storedId == null) return { customer: null }

  const customer = await runIdentityCall<any | null>("getActingCustomer", {
    // GET /me + X-Acting-Customer-Id: the backend checks that this agent /
    // admin may act for the customer and returns its full profile (tags,
    // price lists, palettes, files, components), as searchCustomers({ids})
    // did. 404 = unknown / unmanaged / not live -> the cookie is stale.
    // 403 (acting refused for this session: a sub-account login, a role
    // that cannot act, or an impersonation by a staff role that may not
    // impersonate this customer directly; furnisystems-backend
    // src/auth/acting.ts actingRefusal) -> null, cookie kept. Anything else (429 / 5xx / network) is THROWN, exactly as
    // a GraphQL searchCustomers failure is: callers tell "backend down"
    // from "no acting customer" (pricelist export 502 vs 409, the
    // selector's resync keeps its state).
    v1: async (bearer) => {
      if (storedId <= 0) return null
      try {
        return mapV1MeToActingCustomer(await v1GetMeActing(bearer, storedId))
      } catch (error) {
        if (isV1ProblemError(error) && error.status === 404) {
          await tryClearActingCookie()
          return null
        }
        if (isV1ProblemError(error) && error.status === 403) return null
        throw error
      }
    },
    graphql: () => actingCustomerGraphql(storedId),
    guest: () => null,
    onError: (error) => {
      throw error instanceof Error
        ? error
        : new Error(`acting customer lookup failed: ${describeV1Error(error)}`)
    },
  })

  return { customer }
}

/**
 * Deletes a stale acting cookie where cookies are writable (server action /
 * route handler). `cookies()` is read-only inside Server Components in
 * Next.js 15 and throws when mutated: there the render degrades to a simple
 * `null` and the cookie stays until the next action that reads it or the
 * next pick overwrites it.
 */
async function tryClearActingCookie(): Promise<void> {
  try {
    clearActingCookie(await cookies())
  } catch {
    // Ignored: not in a mutating cookie context.
  }
}

/** GraphQL path (legacy-only sessions; see v1-transport-rule.ts). */
async function actingCustomerGraphql(storedId: number): Promise<any | null> {
  const results = await sdk.customer.searchCustomers({ ids: [storedId] })
  if (results.length === 0) {
    // Cookie points at a customer that no longer matches; try to clear it.
    await tryClearActingCookie()
    return null
  }

  return results[0]
}
