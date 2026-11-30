import "server-only"

/**
 * REST v1 identity reads (portal REST migration slice 7: 2c-7 orders, 2c-8
 * palettes, 2c-9 managed customers, 2c-10 identity) behind the existing data
 * functions in ./{orders,fabric-palettes,customer-search,acting-customer,
 * show-all-products}.ts and src/lib/util/session-validation.ts.
 *
 * NOT a "use server" module: nothing here may be callable from the browser
 * (every function takes a bearer). Every call is `cache: "no-store"`
 * (src/lib/furnisystems-sdk/client/v1-data.ts); the only memo is React
 * `cache` (one render / request), never unstable_cache or any shared cache.
 */
import { cache } from "react"
import {
  v1DataGet,
  type V1Query,
} from "@lib/furnisystems-sdk/client/v1-data"
import type {
  V1AuthSession,
  V1ManagedCustomer,
  V1Me,
  V1OrderDetail,
  V1OrderListItem,
  V1PageMeta,
  V1Palette,
} from "@lib/furnisystems-sdk/modules/customer/v1-adapter"
import { getV1RequestContext } from "./v1-transport"
import { describeV1Error, dispatchIdentityCall, type IdentityCalls } from "./v1-dispatch"

const restApiUrl = () => process.env.NEXT_PUBLIC_BACKEND_REST_API || ""

function meGet<T>(
  bearer: string,
  path: string,
  options: { query?: V1Query; actingCustomerId?: number | null } = {}
): Promise<T> {
  return v1DataGet<T>(
    { restApiUrl: restApiUrl() },
    {
      path,
      query: options.query,
      bearer,
      actingCustomerId: options.actingCustomerId ?? null,
    }
  )
}

export { describeV1Error }

/**
 * Runs an identity read on the transport of this request
 * (./v1-transport-rule.ts selectIdentityTransport):
 *   guest   -> `guest()` (no backend call)
 *   graphql -> `graphql()` (the unchanged legacy path) ONLY with a
 *              `_furni_jwt`; without one (a v1 session that needs a refresh
 *              this request could not make) -> `onError` with a synthetic
 *              401 (./v1-dispatch.ts NO_USABLE_SESSION_CODE), nothing sent
 *   v1      -> `v1(bearer)`; a v1 401 re-routes this one call to `graphql()`
 *              (the token was not usable after all; the legacy `_furni_jwt`
 *              may still be; without a `_furni_jwt` - a v1-only session -
 *              the 401 goes to `onError`); any other failure is logged and `onError(e)`
 *              decides (fail closed: no data, never another identity).
 * The dispatch itself is ./v1-dispatch.ts dispatchIdentityCall (unit-tested).
 */
export async function runIdentityCall<T>(
  label: string,
  calls: IdentityCalls<T>
): Promise<T> {
  return dispatchIdentityCall(await getV1RequestContext(), label, calls)
}

/** GET /me WITHOUT the acting header: the caller itself (GraphQL getMe). */
export const v1GetMeSelf = cache(
  async (bearer: string): Promise<V1Me> => meGet<V1Me>(bearer, "/me")
)

/** GET /auth/session: principal (DB roles), permissions, session kind. */
export const v1GetAuthSession = cache(
  async (bearer: string): Promise<V1AuthSession> =>
    meGet<V1AuthSession>(bearer, "/auth/session")
)

/** GET /me WITH X-Acting-Customer-Id: the customer acted for. */
export const v1GetMeActing = cache(
  async (bearer: string, actingCustomerId: number): Promise<V1Me> =>
    meGet<V1Me>(bearer, "/me", { actingCustomerId })
)

/** v1 page-size bound of /me/orders and /me/managed-customers. */
export const V1_MAX_PAGE_SIZE = 50

export function v1ListOrders(
  bearer: string,
  actingCustomerId: number | null,
  p: { page: number; pageSize: number; search?: string }
): Promise<{ data: V1OrderListItem[]; meta: V1PageMeta }> {
  return meGet(bearer, "/me/orders", {
    query: { page: p.page, pageSize: p.pageSize, search: p.search },
    actingCustomerId,
  })
}

export function v1GetOrder(
  bearer: string,
  actingCustomerId: number | null,
  orderId: string
): Promise<V1OrderDetail> {
  return meGet(bearer, `/me/orders/${encodeURIComponent(orderId)}`, {
    actingCustomerId,
  })
}

export function v1ListPalettes(
  bearer: string,
  actingCustomerId: number | null
): Promise<{ data: V1Palette[] }> {
  return meGet(bearer, "/me/palettes", { actingCustomerId })
}

export function v1ListManagedCustomers(
  bearer: string,
  p: { search?: string; pageSize: number }
): Promise<{ data: V1ManagedCustomer[]; meta: V1PageMeta }> {
  return meGet(bearer, "/me/managed-customers", {
    query: { page: 1, pageSize: p.pageSize, search: p.search },
  })
}

/** Backend MANAGED_DETAIL_MAX_IDS: `expand=detail` takes 1-20 ids. */
export const V1_MANAGED_DETAIL_MAX_IDS = 20

/**
 * GET /me/managed-customers?ids=...&expand=detail: the given customers the
 * caller may act for, each with `detail` (what GET /me + X-Acting-Customer-Id
 * serves), in ONE call. Ids outside the caller's scope are silently absent.
 * `ids` must hold 1-20 valid ids (the caller filters / caps them).
 */
export function v1ManagedCustomersByIds(
  bearer: string,
  ids: number[]
): Promise<{ data: V1ManagedCustomer[]; meta: V1PageMeta }> {
  return meGet(bearer, "/me/managed-customers", {
    query: { ids, expand: "detail", page: 1, pageSize: ids.length },
  })
}

/**
 * GET /me/claims-link?language=: a one-time claims-portal login URL for the
 * caller's OWN login. Deliberately NOT React-`cache`d (every URL is single
 * use) and WITHOUT X-Acting-Customer-Id: the backend validates the header
 * but never uses it, so sending it could only turn a stale acting cookie
 * into a 404. Errors: 403 impersonated session, 404 admin-issued session
 * (no own login), 503 claims portal not configured / refused.
 */
export function v1GetClaimsLink(
  bearer: string,
  language: string
): Promise<{ url: string }> {
  return meGet(bearer, "/me/claims-link", { query: { language } })
}
