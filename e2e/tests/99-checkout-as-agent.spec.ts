import { test, expect } from "../support/test"
import { Client } from "pg"
import { loginAs, pickCustomer } from "../support/browser"
import { DATABASE_URL } from "../support/config"
import { fixture } from "../support/fixture"
import { eur } from "../support/money"

/**
 * Scenario 9: an agent acting for A places the order from A's active cart
 * (stubbed ERP / mail / PDF effects). The order belongs to A with the 10%
 * dealer discount in its pricing_terms, and the order page loads without a
 * refresh and shows Sum / Discount / Total. Runs last: it consumes A's cart.
 */
test("scenario 9: checkout as agent acting for A", async ({ page }) => {
  const f = fixture()
  await loginAs(page, "agent")
  await pickCustomer(page, f.customers.a)

  await page.goto("/en/cart")
  await expect(page.getByTestId("cart-summary-total").getByTestId("price-discounted")).toHaveText(
    eur(f.amounts.discountedL1)
  )
  await page.getByTestId("proceed-to-checkout").click()
  await page.waitForURL(/\/en\/checkout/)

  // delivery address of A, order type, place
  await page.getByRole("button", { name: "Select an address" }).click()
  await page.getByText("E2E Street a", { exact: false }).first().click()
  await page.getByText("Customer", { exact: true }).first().click()
  await page.getByRole("button", { name: "Place Order" }).click()

  // the order page opens by itself (no manual refresh) with the summary
  await page.waitForURL(/\/en\/account\/orders\/details\/.+/, { timeout: 60_000 })
  const summary = page.locator('[data-testid="order-summary"]:visible')
  await expect(summary).toBeVisible({ timeout: 30_000 })
  await expect(page.locator('[data-testid="order-sum"]:visible')).toContainText(eur(f.amounts.l1))
  await expect(page.locator('[data-testid="order-dealer-discount"]:visible')).toContainText("10%")
  await expect(page.locator('[data-testid="order-dealer-discount"]:visible')).toContainText(eur(f.amounts.l1 - f.amounts.discountedL1))
  await expect(page.locator('[data-testid="order-total"]:visible')).toContainText(eur(f.amounts.discountedL1))

  // the order is A's, with the 10 % discount recorded by the server
  const url = new URL(DATABASE_URL)
  url.search = ""
  const db = new Client({ connectionString: url.toString() })
  await db.connect()
  try {
    const { rows } = await db.query(
      `SELECT "customerId", metadata FROM "Order" WHERE "customerId" = $1 AND id NOT LIKE 'e2e-order-%'`,
      [f.customers.a]
    )
    expect(rows).toHaveLength(1)
    expect(rows[0].customerId).toBe(f.customers.a)
    expect(rows[0].metadata?.pricing_terms?.b2b_customer_discount).toBe(10)
  } finally {
    await db.end()
  }
})
