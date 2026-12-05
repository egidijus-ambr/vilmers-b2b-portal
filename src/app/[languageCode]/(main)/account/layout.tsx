import AccountLayout from "@modules/account/templates/account-layout"
import { Toaster } from "@medusajs/ui"
import { getSessionCustomer } from "@lib/data/session-customer"
import { getPageByCode } from "@lib/data/pages"

/**
 * Account area shell, resolved on the server.
 *
 * The customer is the request-memoised session customer that the parent
 * (main) layout already fetched and put into CustomerProvider, so there is
 * no second provider and no client-side "load the customer" spinner. The
 * "login" CMS page (hero of the logged-out view) is only fetched when there
 * is no customer, as nothing else renders it.
 *
 * Replaces a client layout that ran retrieveCustomer + getLoginPage as server
 * actions in an effect: on every account page that was two extra queued
 * actions before any child could render, and they were what a router
 * navigation (e.g. the post-checkout URL clean-up) discarded mid-flight.
 */
export default async function AccountPageLayout({
  children,
  params,
}: {
  children: React.ReactNode
  params: Promise<{ languageCode: string }>
}) {
  const { languageCode } = await params
  const customer = await getSessionCustomer()
  const loginPage = customer ? null : await getPageByCode("login", languageCode)

  return (
    <AccountLayout customer={customer} loginPage={loginPage}>
      {children}
      <Toaster />
    </AccountLayout>
  )
}
