"use server"

/**
 * Checkout server actions: REST v1 only (./v1-transport-rule.ts
 * selectCheckoutTransport, via ./checkout-v1.ts runCheckoutCall):
 *   v1         GET /me/addresses and POST /me/orders (./checkout-v1.ts). The
 *              server builds the order from the cart and empties it in the
 *              same transaction; the body carries no items / prices / totals
 *              / payment method.
 *   no-session no usable v1 token (a guest, a legacy-only login, a v1 401):
 *              nothing is sent and the caller gets the "session" failure.
 *              There is NO GraphQL fallback (createNewOrder is never called
 *              by the portal).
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
import { describeV1Error } from "./me-v1"
import type { AddressesResult, PlaceOrderResult } from "./checkout-types"
import { getOrderingState } from "./ordering"
import { ACTING_CUSTOMER_REQUIRED } from "@lib/fabric-palettes/palette-error"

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
 * addresses.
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

/** Places the order on v1. */
export async function placeCheckoutOrderAction(
  input: CheckoutOrderInput
): Promise<PlaceOrderResult> {
  unstable_noStore()
  // The ONE ordering rule (lib/util/ordering.ts), re-checked on the server:
  // an agent / manager / admin with nobody selected places no order (the
  // checkout page already blocks it). Nothing is sent.
  try {
    const ordering = await getOrderingState()
    if (ordering.blockedBy === "select_customer") {
      return {
        success: false,
        failure: {
          kind: "unprocessable",
          code: ACTING_CUSTOMER_REQUIRED,
          message: "Select a customer to order.",
          reloadCart: false,
        },
      }
    }
  } catch {
    return { success: false, failure: { kind: "failed", reloadCart: false } }
  }
  try {
    const ctx = await getV1RequestContext()
    return await runCheckoutCall<PlaceOrderResult>(ctx, {
      v1: async (bearer) => {
        const built = buildV1PlaceOrderBody(input)
        if (!built.ok) {
          return { success: false, failure: { kind: "invalid", reloadCart: false } }
        }
        const order = await v1PlaceOrder(await v1Caller(bearer), built.body)
        return {
          success: true,
          orderId: order.id,
          replayed: order.replayed === true,
        }
      },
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
