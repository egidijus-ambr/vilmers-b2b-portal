"use client"

import { useMemo } from "react"
import { useCustomer } from "./customer-context"
import { useActingCustomer } from "./acting-customer-context"
import {
  resolveEffectiveCustomer,
  type EffectiveCustomerResolution,
} from "@lib/util/effective-customer"
import type { ExtendedStoreCustomer } from "@lib/types/customer"
import type { SearchCustomerResult } from "@lib/furnisystems-sdk/modules/customer/types"

/**
 * THE client accessor for customer-scoped data (fabric palettes, price
 * lists, additional components / market, tags, dealer discount, delivery
 * terms): the acting customer while an agent / admin acts for one, else the
 * session customer. See lib/util/effective-customer.ts for the rule and for
 * what deliberately stays login-scoped (use `useCustomer()` for those).
 */
export function useEffectiveCustomer(): EffectiveCustomerResolution<
  ExtendedStoreCustomer,
  SearchCustomerResult
> & { sessionCustomer: ExtendedStoreCustomer | null } {
  const { customer } = useCustomer()
  const { actingCustomer } = useActingCustomer()
  return useMemo(
    () => ({
      ...resolveEffectiveCustomer({
        sessionCustomer: customer,
        actingCustomer: actingCustomer as SearchCustomerResult | null,
      }),
      sessionCustomer: customer,
    }),
    [customer, actingCustomer]
  )
}
