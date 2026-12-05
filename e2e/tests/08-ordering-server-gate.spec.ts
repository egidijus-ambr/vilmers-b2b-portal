import { test, expect } from "../support/test"
import { ACTING_COOKIE, loginAs, pickCustomer } from "../support/browser"
import { fixture } from "../support/fixture"
import { queryE2eDb } from "../support/api"

/**
 * Scenario 11: the ordering rule is enforced by the SERVER, not only by the
 * UI (lib/util/ordering.ts; placeCheckoutOrderAction re-checks it).
 *
 * The tab opens checkout while customer A is selected; then the selection
 * goes away underneath it (the acting cookie is dropped, as when another tab
 * clears it). The tab still shows A and lets the user press "Place Order": the server action sees nobody selected and refuses
 * with ACTING_CUSTOMER_REQUIRED (translated "Select a customer to order.").
 * No order is written.
 */
test("scenario 11: checkout with no customer selected is refused by the server (stale page)", async ({ page, context }) => {
  const f = fixture()
  await loginAs(page, "agent")
  await pickCustomer(page, f.customers.a)

  // the acting cookie is a SESSION cookie (no Expires / Max-Age), httpOnly
  const cookie = (await context.cookies()).find((c) => c.name === ACTING_COOKIE)
  expect(cookie, "acting cookie").toBeTruthy()
  expect(cookie!.expires).toBe(-1)
  expect(cookie!.httpOnly).toBe(true)

  // tab 1: A's checkout
  await page.goto("/en/cart")
  await page.getByTestId("proceed-to-checkout").click()
  await page.waitForURL(/\/en\/checkout/)
  await page.getByRole("button", { name: "Select an address" }).click()
  await page.getByText("E2E Street a", { exact: false }).first().click()
  await page.getByText("Customer", { exact: true }).first().click()

  // Nobody is selected any more (the session cookie is gone: another tab
  // cleared it, or the browser session ended). Dropped through the browser
  // context so this tab gets no focus / navigation event that would let its
  // client guard react first: only the server can refuse what follows.
  await context.clearCookies({ name: ACTING_COOKIE })
  expect((await context.cookies()).some((c) => c.name === ACTING_COOKIE)).toBe(false)

  const before = await queryE2eDb<{ n: string }>(
    `SELECT count(*)::text AS n FROM "Order" WHERE id NOT LIKE 'e2e-order-%'`
  )
  // every server-action answer of this page from here on, read in the
  // route (a navigation after the answer must not lose its body)
  const actionBodies: string[] = []
  await page.route("**/*", async (route) => {
    const request = route.request()
    if (request.method() !== "POST" || !request.headers()["next-action"]) {
      return route.fallback()
    }
    const response = await route.fetch()
    const body = await response.text()
    actionBodies.push(body)
    await route.fulfill({ response, body })
  })
  await page.getByRole("button", { name: "Place Order" }).click()
  // the SERVER refused it (placeCheckoutOrderAction), not only the UI
  await expect
    .poll(() => actionBodies.some((b) => b.includes("ACTING_CUSTOMER_REQUIRED")), { timeout: 20_000 })
    .toBe(true)
  // the tab then shows the translated refusal, or (when that answer also
  // refreshed the layout: nobody is selected now) leaves checkout; never an
  // order page
  await expect(async () => {
    const onCheckout = /\/en\/checkout/.test(page.url())
    if (onCheckout) {
      await expect(page.getByText("Select a customer to order.", { exact: true })).toBeVisible({ timeout: 500 })
    }
    expect(page.url()).not.toMatch(/\/account\/orders\/details\//)
  }).toPass({ timeout: 20_000 })
  const after = await queryE2eDb<{ n: string }>(
    `SELECT count(*)::text AS n FROM "Order" WHERE id NOT LIKE 'e2e-order-%'`
  )
  expect(after[0].n).toBe(before[0].n)
})
