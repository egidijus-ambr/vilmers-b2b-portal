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
      /** v1: the cart had already placed this order (200 replay). */
      replayed: boolean
    }
  | { success: false; failure: CheckoutFailure }
