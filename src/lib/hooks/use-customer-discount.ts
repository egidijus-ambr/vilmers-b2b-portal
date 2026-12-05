"use client"

import { useEffectiveCustomer } from "@lib/context/effective-customer"

/**
 * Returns the dealer discount percentage of the customer in scope (the acting
 * customer while an agent / admin acts for one, else the login) or null when
 * the customer is absent, non-B2B, or has no discount set. Never the agent's
 * own discount while acting.
 */
export function useCustomerDiscount(): { discountPct: number | null } {
  const { customer } = useEffectiveCustomer()
  const raw = (customer as { b2b_customer_discount?: number | null } | null)
    ?.b2b_customer_discount
  if (raw == null || raw === 0) {
    return { discountPct: null }
  }
  return { discountPct: raw }
}
