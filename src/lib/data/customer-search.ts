"use server"

import { sdk } from "@lib/config"
import { canActForCustomers } from "@lib/util/roles"
import { retrieveCustomer } from "./customer"
import type { SearchCustomerResult } from "@lib/furnisystems-sdk/modules/customer/types"
import { mapV1ManagedCustomer } from "@lib/furnisystems-sdk/modules/customer/v1-adapter"
import {
  V1_MAX_PAGE_SIZE,
  runIdentityCall,
  v1ListManagedCustomers,
} from "./me-v1"

/**
 * The agent's customer selector.
 *
 * Who may use it: src/lib/util/roles.ts canActForCustomers (agent, manager,
 * admin: the backend's acting roles, D9).
 *
 *   v1 (2c-9): GET /me/managed-customers?search=&pageSize= (agents: their
 *     managed customers, portal admins: every live B2B customer; ordered by
 *     order count, then name). Rows are display-only (identity + group
 *     badge); a pick is resolved in full on the server (selectActingCustomer,
 *     then the layout's GET /me + X-Acting-Customer-Id).
 *   v1 errors: thrown, so the selector shows its "could not load" + retry
 *     state, as on a GraphQL error. A v1 401 takes the GraphQL path.
 */
export async function searchCustomersForSelector(args: {
  query?: string
  limit?: number
}): Promise<SearchCustomerResult[]> {
  const me = await retrieveCustomer()
  if (!me || !canActForCustomers(me)) return []

  return runIdentityCall<SearchCustomerResult[]>("searchCustomersForSelector", {
    v1: async (bearer) => {
      const search = (args.query ?? "").trim().slice(0, 200)
      const pageSize = Math.min(
        V1_MAX_PAGE_SIZE,
        Math.max(1, Math.floor(args.limit ?? 10))
      )
      const body = await v1ListManagedCustomers(bearer, {
        search: search || undefined,
        pageSize,
      })
      return (body.data ?? []).map(mapV1ManagedCustomer)
    },
    graphql: () => sdk.customer.searchCustomers(args),
    guest: () => [],
    onError: (error) => {
      throw error instanceof Error ? error : new Error("customer search failed")
    },
  })
}
