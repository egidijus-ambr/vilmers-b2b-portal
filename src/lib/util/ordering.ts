/**
 * May this request ORDER (add to cart, check out), and if not, why?
 *
 * ONE rule, derived from the effective-customer design
 * (docs/architecture/acting-customer.md): an acting role (the backend's
 * `capabilities.actForCustomers`) orders FOR a customer, so with nobody
 * selected there is no cart to add to. The `(main)` layout resolves it on
 * the server from the same two inputs it already has (session customer,
 * server-resolved acting customer) and hands it down; every add-to-cart /
 * checkout entry point reads it (useActingCustomer().ordering), and the
 * add-to-cart server action re-checks it (ACTING_CUSTOMER_REQUIRED).
 *
 * Pure (no React, no server-only imports): scripts/verify-acting-scope.ts.
 */
import { canActForCustomers } from "./roles"

export type OrderingBlock = "guest" | "select_customer"

export type OrderingState = {
  canOrder: boolean
  /** why not (null when canOrder) */
  blockedBy: OrderingBlock | null
}

type Who = {
  id?: number | string | null
  role?: string | null
  can_act_for_customers?: boolean | null
}

export function resolveOrdering(input: {
  sessionCustomer: Who | null | undefined
  /** the acting customer the SERVER resolved for this request */
  actingCustomer: { id?: number | string | null } | null | undefined
}): OrderingState {
  const { sessionCustomer, actingCustomer } = input
  if (!sessionCustomer) return { canOrder: false, blockedBy: "guest" }
  if (canActForCustomers(sessionCustomer)) {
    const acting = actingCustomer?.id
    if (acting == null || String(acting) === String(sessionCustomer.id)) {
      return { canOrder: false, blockedBy: "select_customer" }
    }
  }
  return { canOrder: true, blockedBy: null }
}
