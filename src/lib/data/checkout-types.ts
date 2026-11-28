/**
 * Answer types of the checkout server actions (./checkout.ts). Types only:
 * safe to import from client components.
 */
import type {
  CheckoutAddress,
  CheckoutFailure,
} from "@lib/furnisystems-sdk/modules/checkout/v1-adapter"

export type AddressesResult =
  | { ok: true; addresses: CheckoutAddress[] }
  /** Out-of-scope acting customer (403 / 404) or any other failure: NEVER the caller's own list. */
  | { ok: false }

export type PlaceOrderResult =
  | {
      success: true
      orderId: string | number
      transport: "v1" | "graphql"
      /** v1: the cart had already placed this order (200 replay). */
      replayed: boolean
    }
  /**
   * The request has no usable v1 token but a legacy `_furni_jwt`: run the
   * legacy GraphQL checkout (placeOrderGraphqlAction). Nothing was sent.
   */
  | { success: false; useGraphql: true }
  | { success: false; useGraphql?: false; failure: CheckoutFailure }
