import "server-only"

import { redirect } from "next/navigation"
import { getSessionCustomer } from "./session-customer"
import { ExtendedStoreCustomer } from "@lib/types/customer"
import { customerCanSeePrices } from "@lib/util/strip-prices"

/**
 * Auth gate for the account sub-pages (server components).
 *
 * The session customer comes from the request-memoised getSessionCustomer()
 * (the same getMe round trip the (main) and account layouts already made), so
 * calling this costs nothing extra. A guest is sent to /account, which renders
 * the login template: the same destination the old client pages pushed to from
 * an effect, but decided before any HTML is produced (no flash, no render-time
 * router.push).
 *
 * redirect() throws NEXT_REDIRECT: never call this inside a try/catch.
 */
export async function requireAccountCustomer(
  languageCode: string
): Promise<ExtendedStoreCustomer> {
  const customer = await getSessionCustomer()
  if (!customer) redirect(`/${languageCode}/account`)
  return customer
}

/**
 * Identity of the data scope the orders tables were read for: the logged-in
 * customer. NOT the acting customer: order reads are the session's whoever is
 * selected (owner decision 2026-12-06, docs/architecture/agent-all-orders.md),
 * so a top-bar switch keeps the table's search, page and customer filter.
 *
 * Client components that keep local state seeded from server props (the
 * orders table's search / page / filter) take this as their React `key`, so
 * the state resets when the scope changes (another login) and survives every
 * unrelated `router.refresh()`.
 */
export async function getAccountScopeKey(
  customer: ExtendedStoreCustomer
): Promise<string> {
  return String(customer.id)
}

/**
 * Whether the logged-in login may see amounts (only an explicit
 * `is_prices_enabled === false` hides them; the same predicate as the
 * client's useCanSeePrices). Account pages call this to strip amounts
 * (`@lib/util/strip-prices`) BEFORE passing props to client components,
 * because server-rendered props are part of the HTML / RSC payload.
 */
export async function sessionCanSeePrices(): Promise<boolean> {
  return customerCanSeePrices(await getSessionCustomer())
}
