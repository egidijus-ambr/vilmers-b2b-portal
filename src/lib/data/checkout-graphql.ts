import "server-only"

/**
 * LEGACY checkout on GraphQL, for legacy-token-only sessions (and a v1 401
 * with a `_furni_jwt`); see ./v1-transport-rule.ts selectCheckoutTransport.
 * Exactly the pre-v1 calls (getAddresses, findManyPaymentMethod,
 * createNewOrder with client-built variables), moved here unchanged apart
 * from `roles` no longer being requested. The client-side half (order
 * variables + the cart-line delete loop) is
 * src/modules/checkout/templates/checkout-form/legacy-graphql-order.ts.
 *
 * DELETE this file (and that one, and the GraphQL documents in
 * src/modules/checkout/queries/checkout-queries.ts) once every session has
 * a usable v1 token (./v1-transport-rule.ts header, step 9).
 */
import { sdk } from "@lib/config"
import { toActionError } from "@lib/fabric-palettes/palette-error"
import type { CheckoutAddress } from "@lib/furnisystems-sdk/modules/checkout/v1-adapter"
import {
  CREATE_ORDER,
  GET_ADDITIONAL_ADDRESS,
  GET_PAYMENT_METHOD,
} from "@modules/checkout/queries/checkout-queries"
import type { PlaceOrderResult } from "./checkout-types"

export async function fetchAddressesGraphql(customerId: number): Promise<CheckoutAddress[]> {
  const result = await sdk.getApolloClient().query({
    query: GET_ADDITIONAL_ADDRESS,
    variables: { customerId },
    fetchPolicy: "network-only",
  })
  return result.data?.getAddresses?.addresses ?? []
}

async function fetchDefaultPaymentMethodGraphql(): Promise<number | null> {
  try {
    const result = await sdk.getApolloClient().query({
      query: GET_PAYMENT_METHOD,
      fetchPolicy: "network-only",
    })
    return result.data?.findManyPaymentMethod?.[0]?.id ?? null
  } catch (err: any) {
    console.error("Failed to fetch payment method:", err)
    return null
  }
}

/** Client variables + the payment method the client used to fetch itself. */
export async function placeOrderGraphql(
  variables: Record<string, any>
): Promise<PlaceOrderResult> {
  const paymentMethodId = await fetchDefaultPaymentMethodGraphql()
  if (!paymentMethodId) {
    return {
      success: false,
      failure: { kind: "failed", code: "NO_PAYMENT_METHOD", reloadCart: false },
    }
  }
  try {
    const result = await sdk.getApolloClient().mutate({
      mutation: CREATE_ORDER,
      variables: { ...variables, payment_method: { id: paymentMethodId } },
    })
    const orderId = result.data?.createNewOrder?.id
    if (!orderId) {
      return {
        success: false,
        failure: { kind: "failed", message: "No order ID returned", reloadCart: false },
      }
    }
    return { success: true, orderId, transport: "graphql", replayed: false }
  } catch (err: any) {
    console.error("Failed to place order:", err)
    const e = toActionError(err, "Failed to place order")
    return {
      success: false,
      failure: {
        kind: e.code === "FABRIC_NOT_IN_PALETTE" ? "palette" : "failed",
        message: e.message,
        code: e.code,
        items: e.items as any,
        reloadCart: false,
      },
    }
  }
}
