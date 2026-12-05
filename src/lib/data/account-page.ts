import "server-only"

import { redirect } from "next/navigation"
import { getSessionCustomer } from "./session-customer"
import { ExtendedStoreCustomer } from "@lib/types/customer"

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
