/**
 * The orders table for sessions that read several customers' orders
 * (agents, managers, portal admins: canActForCustomers). Pure helpers, shared
 * by the table (client), the /api/account/orders route (server) and
 * scripts/verify-agent-orders.ts. Design: docs/architecture/agent-all-orders.md.
 *
 * The orders an acting session reads are NOT the top-bar selected customer's:
 * they are every customer it may act for (backend v1OrdersScope, owner
 * decision 2026-12-06). The table therefore shows a Customer column and a
 * customer filter (default: all customers); the filter is sent as
 * `customerId` and validated by the backend with the acting rule.
 */

/** A customer reference as the orders table shows it. */
export interface OrderCustomerRef {
  id?: number | null
  name?: string | null
  company_name?: string | null
  account_code?: string | null
}

/** Largest customer id the backend accepts (`intIdParam`: up to 10 digits). */
const MAX_ID = 2_147_483_647

/**
 * `customerId` of the orders query: a positive integer id, else undefined
 * (no filter). Anything else (empty, "abc", "1.5", "-3", overflow) is
 * dropped rather than forwarded, so a bad URL never turns into a 400.
 */
export function parseOrdersCustomerId(
  raw: string | null | undefined
): number | undefined {
  if (typeof raw !== "string") return undefined
  const v = raw.trim()
  if (!/^[1-9][0-9]{0,9}$/.test(v)) return undefined
  const n = Number(v)
  return n <= MAX_ID ? n : undefined
}

/** Display name of an ordering customer: company name, else the name. */
export function orderCustomerName(c: OrderCustomerRef | null | undefined): string {
  const company = c?.company_name?.trim()
  if (company) return company
  const name = c?.name?.trim()
  return name || "-"
}

/** The account code line under the name (empty when unknown). */
export function orderCustomerCode(c: OrderCustomerRef | null | undefined): string {
  return c?.account_code?.trim() ?? ""
}
