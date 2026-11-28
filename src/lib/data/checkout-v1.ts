import "server-only"

/**
 * Checkout on REST v1 (backend 6f75c06) behind the server actions of
 * ./checkout.ts: GET /me/addresses and POST /me/orders.
 *
 * NOT a "use server" module: every function takes a bearer, so nothing here
 * may be callable from the browser.
 *
 * Scope: like the carts (./carts-v1.ts), BOTH calls send the acting header
 * of ./v1-acting.ts actingCustomerIdForV1 (agent / admin with a selected
 * customer) and NEITHER is wrapped in withActingRetry: a retry without the
 * header would list the agent's own addresses, or order from the agent's
 * own cart. A refused (403) or stale (404) acting header surfaces as an
 * error.
 *
 * POST /me/orders has no client-side timeout and is never retried here: a
 * request that got no answer may have placed the order (the caller reports
 * it as "unconfirmed"; a manual retry of the same cart is answered with that
 * order, 200 `replayed: true`).
 */
import { isV1ProblemError, v1DataGet, v1DataPost } from "@lib/furnisystems-sdk/client/v1-data"
import {
  checkoutTransportOnV1Unauthorized,
  selectCheckoutTransport,
} from "./v1-transport-rule"
import type { V1RequestContext } from "./v1-transport"
import {
  mapV1Addresses,
  type CheckoutAddress,
  type V1MeAddresses,
  type V1PlaceOrderBody,
  type V1PlacedOrder,
} from "@lib/furnisystems-sdk/modules/checkout/v1-adapter"
import type { V1CartCaller } from "./carts-v1"

const deps = () => ({ restApiUrl: process.env.NEXT_PUBLIC_BACKEND_REST_API || "" })

/**
 * Runs one checkout call on this request's checkout transport
 * (./v1-transport-rule.ts selectCheckoutTransport):
 *   v1          -> v1(bearer); a v1 401 -> checkoutTransportOnV1Unauthorized
 *                  (graphql() only with a `_furni_jwt`, else noSession());
 *                  every other failure is THROWN (fail closed, no retry)
 *   graphql     -> graphql()
 *   no-session  -> noSession() (nothing sent)
 * `ctx` is injectable so scripts/verify-checkout-v1.ts can drive it.
 */
export async function runCheckoutCall<T>(
  ctx: Pick<V1RequestContext, "identity" | "bearer" | "hasLegacyJwt">,
  calls: {
    v1: (bearer: string) => Promise<T>
    graphql: () => Promise<T>
    noSession: () => T | Promise<T>
  }
): Promise<T> {
  const transport = selectCheckoutTransport(ctx.identity, !!ctx.bearer, ctx.hasLegacyJwt)
  if (transport === "no-session") return calls.noSession()
  if (transport === "graphql") return calls.graphql()
  try {
    return await calls.v1(ctx.bearer as string)
  } catch (error) {
    if (isV1ProblemError(error) && error.status === 401) {
      const next = checkoutTransportOnV1Unauthorized(ctx.hasLegacyJwt)
      console.warn(`[checkout-v1] 401, ${next === "graphql" ? "using the GraphQL path" : "no session"}`)
      return next === "graphql" ? calls.graphql() : calls.noSession()
    }
    throw error
  }
}

export async function v1GetCheckoutAddresses(c: V1CartCaller): Promise<CheckoutAddress[]> {
  const body = await v1DataGet<V1MeAddresses>(deps(), {
    path: "/me/addresses",
    bearer: c.bearer,
    actingCustomerId: c.actingCustomerId,
  })
  return mapV1Addresses(body)
}

export async function v1PlaceOrder(
  c: V1CartCaller,
  body: V1PlaceOrderBody
): Promise<V1PlacedOrder> {
  return v1DataPost<V1PlacedOrder>(deps(), {
    path: "/me/orders",
    body: body as unknown as Record<string, unknown>,
    bearer: c.bearer,
    actingCustomerId: c.actingCustomerId,
  })
}
