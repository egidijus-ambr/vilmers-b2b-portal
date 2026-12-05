import "server-only"

/**
 * X-Acting-Customer-Id for every v1 call (catalogue, /me surfaces, BFF
 * proxies): the acting cookie, sent ONLY when the backend's current role of
 * the session customer (getSessionCustomer, i.e. GET /me without the header,
 * or GraphQL getMe on a legacy session) is agent, manager or admin.
 *
 * The role rule is src/lib/util/roles.ts canActForCustomers (agent, manager,
 * admin, case-insensitive). It mirrors the role part of the backend rule,
 * furnisystems-backend src/auth/acting.ts (ACTING_ROLES, actingRefusal,
 * canActAsCustomer), which also checks the session and the target and
 * answers 403 / 404 when the portal's guess is wrong.
 * getMe is only consulted when the cookie is set.
 */
import { cookies } from "next/headers"
import { clearActingCookie } from "@lib/util/acting-customer-cookie"
import { canActForCustomers } from "@lib/util/roles"
import { getActingCustomerId } from "./acting-customer"
import { getSessionCustomer } from "./session-customer"
import { dropActingIfConfirmedStale } from "@lib/furnisystems-sdk/client/v1-data"
import { v1GetMeActing } from "./me-v1"

export async function actingCustomerIdForV1(): Promise<number | null> {
  const id = await getActingCustomerId()
  if (id == null || id <= 0) return null
  try {
    const me = await getSessionCustomer()
    return canActForCustomers(me) ? id : null
  } catch {
    return null
  }
}

/**
 * Deletes a stale acting cookie. Throws inside a server-component render
 * (read-only cookies); callers (withActingRetry) ignore that.
 */
export async function dropActingCookie(): Promise<void> {
  clearActingCookie(await cookies())
}

/**
 * onStaleActing for acting-narrowed resources (order detail, invoice, file):
 * drops the cookie only when GET /me with the header confirms a 404.
 */
export function dropActingCookieIfStale(
  bearer: string,
  actingCustomerId: number | null
): () => Promise<void> {
  if (actingCustomerId === null) return async () => undefined
  return dropActingIfConfirmedStale(
    () => v1GetMeActing(bearer, actingCustomerId),
    dropActingCookie
  )
}

/**
 * `isActingStale` for withActingRetryIfStale (product page, configurator):
 * true only when GET /me with the header answers 404 (the acting customer
 * itself is gone or no longer managed); any other answer or error: false.
 */
export function isActingStaleFor(
  bearer: string,
  actingCustomerId: number
): () => Promise<boolean> {
  return async () => {
    try {
      await v1GetMeActing(bearer, actingCustomerId)
      return false
    } catch (error) {
      return (error as { status?: unknown } | null)?.status === 404
    }
  }
}
