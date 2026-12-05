import "server-only"

import { resolveOrdering, type OrderingState } from "@lib/util/ordering"
import { getActingCustomer } from "./acting-customer"
import { getSessionCustomer } from "./session-customer"

/**
 * The ordering rule (lib/util/ordering.ts) for THIS request, from the same
 * two inputs the `(main)` layout uses: the session customer and the
 * server-resolved acting customer. Every server action that writes an order
 * line, places an order or sends an offer re-checks it (defence in depth:
 * the UI already disables those controls), refusing with
 * ACTING_CUSTOMER_REQUIRED.
 */
export async function getOrderingState(): Promise<OrderingState> {
  const [sessionCustomer, actingCustomer] = await Promise.all([
    getSessionCustomer(),
    getActingCustomer(),
  ])
  return resolveOrdering({ sessionCustomer, actingCustomer })
}
