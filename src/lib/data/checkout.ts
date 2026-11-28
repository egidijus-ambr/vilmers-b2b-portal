"use server"

/**
 * Checkout server actions. Transport per request
 * (./v1-transport-rule.ts selectCheckoutTransport, via ./checkout-v1.ts
 * runCheckoutCall):
 *   v1        GET /me/addresses and POST /me/orders (./checkout-v1.ts). The
 *             server builds the order from the cart and empties it in the
 *             same transaction; the body carries no items / prices / totals
 *             / payment method.
 *   graphql   legacy-token-only sessions (and a v1 401 with a `_furni_jwt`):
 *             the unchanged GraphQL checkout (./checkout-graphql.ts). For
 *             the order, placeCheckoutOrderAction answers `useGraphql` and
 *             the form then builds the legacy variables and calls
 *             placeOrderGraphqlAction.
 *   no-session nothing is sent (GraphQL createNewOrder is public: it is
 *             never called without a `_furni_jwt`).
 */
import { unstable_noStore } from "next/cache"
import { isV1ProblemError } from "@lib/furnisystems-sdk/client/v1-data"
import {
  buildV1PlaceOrderBody,
  mapPlaceOrderProblem,
  type CheckoutOrderInput,
} from "@lib/furnisystems-sdk/modules/checkout/v1-adapter"
import { getActingCustomer } from "./acting-customer"
import { actingCustomerIdForV1 } from "./v1-acting"
import { getV1RequestContext } from "./v1-transport"
import { CartScopeMismatchError, resolveV1CartCaller, type V1CartCaller } from "./carts-v1"
import { runCheckoutCall, v1GetCheckoutAddresses, v1PlaceOrder } from "./checkout-v1"
import { fetchAddressesGraphql, placeOrderGraphql } from "./checkout-graphql"
import { describeV1Error } from "./me-v1"
import type { AddressesResult, PlaceOrderResult } from "./checkout-types"

async function resolveActingCustomerId(): Promise<number | null> {
  const acting = await getActingCustomer()
  return acting?.id != null ? Number(acting.id) : null
}

function v1Caller(bearer: string, knownOwner?: number | null): Promise<V1CartCaller> {
  return resolveV1CartCaller(
    bearer,
    { actingHeader: actingCustomerIdForV1, owner: resolveActingCustomerId },
    knownOwner
  )
}

/**
 * Delivery addresses of the customer the checkout is for. v1: the acting
 * scope decides (the client's `customerId` is only cross-checked against
 * it); a refused / stale acting header is an error, never the caller's own
 * addresses. GraphQL (legacy): getAddresses(customerId), as before.
 */
export async function fetchCustomerAddresses(customerId: number): Promise<AddressesResult> {
  unstable_noStore()
  try {
    const ctx = await getV1RequestContext()
    return await runCheckoutCall<AddressesResult>(ctx, {
      v1: async (bearer) => ({
        ok: true,
        addresses: await v1GetCheckoutAddresses(
          await v1Caller(bearer, Number.isInteger(customerId) ? customerId : undefined)
        ),
      }),
      graphql: async () => ({ ok: true, addresses: await fetchAddressesGraphql(customerId) }),
      noSession: () => ({ ok: false }),
    })
  } catch (error) {
    console.error(
      "[checkout] addresses failed:",
      isV1ProblemError(error) ? describeV1Error(error) : (error as Error)?.name ?? error
    )
    return { ok: false }
  }
}

/** Places the order on v1, or tells the form to use the legacy GraphQL path. */
export async function placeCheckoutOrderAction(
  input: CheckoutOrderInput
): Promise<PlaceOrderResult> {
  unstable_noStore()
  try {
    const ctx = await getV1RequestContext()
    return await runCheckoutCall<PlaceOrderResult>(ctx, {
      v1: async (bearer) => {
        // Built only on the v1 arm: a legacy session's checkout never
        // depends on the v1 body rules.
        const built = buildV1PlaceOrderBody(input)
        if (!built.ok) {
          return { success: false, failure: { kind: "invalid", reloadCart: false } }
        }
        const order = await v1PlaceOrder(await v1Caller(bearer), built.body)
        return {
          success: true,
          orderId: order.id,
          transport: "v1",
          replayed: order.replayed === true,
        }
      },
      graphql: async () => ({ success: false, useGraphql: true }),
      noSession: () => ({
        success: false,
        failure: { kind: "session", reloadCart: false },
      }),
    })
  } catch (error) {
    if (error instanceof CartScopeMismatchError) {
      // Nothing was sent: the selected customer changed in another tab.
      return {
        success: false,
        failure: { kind: "cart-changed", message: error.message, reloadCart: true },
      }
    }
    if (isV1ProblemError(error)) {
      console.error("[checkout] v1 order failed:", describeV1Error(error))
      return { success: false, failure: mapPlaceOrderProblem(error) }
    }
    // Not a v1 answer (e.g. an unexpected throw before / while sending): the
    // outcome is unknown, so treat it like a lost answer (no retry).
    console.error("[checkout] order failed:", (error as Error)?.name ?? error)
    return { success: false, failure: { kind: "unconfirmed", reloadCart: true } }
  }
}

/**
 * LEGACY: the unchanged GraphQL createNewOrder (client-built variables).
 * Only with a `_furni_jwt` (createNewOrder is public on the backend; without
 * a token it is never sent). DELETE with ./checkout-graphql.ts.
 */
export async function placeOrderGraphqlAction(
  variables: Record<string, any>
): Promise<PlaceOrderResult> {
  unstable_noStore()
  const ctx = await getV1RequestContext()
  if (!ctx.hasLegacyJwt) {
    return { success: false, failure: { kind: "session", reloadCart: false } }
  }
  return placeOrderGraphql(variables)
}
