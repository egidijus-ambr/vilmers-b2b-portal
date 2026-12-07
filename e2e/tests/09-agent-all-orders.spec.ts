import type { Page } from "@playwright/test"
import { test, expect } from "../support/test"
import { loginAs, pageText, pickCustomer } from "../support/browser"
import { fixture } from "../support/fixture"
import { eur } from "../support/money"

/**
 * Scenario 12 (owner decision 2026-12-06, docs/architecture/agent-all-orders.md):
 * an acting role's orders page and profile orders table show EVERY customer it
 * may act for, whoever is selected in the top bar, with a Customer column and a
 * customer filter (default: all). The agent and the manager manage A, B and D;
 * the seeded orders are a (A), b (B) and h (H, not managed); spec 07 may have
 * placed one for D by now.
 */
const customerIdsOnPage = async (page: Page): Promise<number[]> => {
  const cells = page.locator('[data-testid="order-customer"]:visible')
  const ids = await cells.evaluateAll((els) => els.map((e) => Number(e.getAttribute("data-customer-id"))))
  return [...new Set(ids)].sort((x, y) => x - y)
}

for (const role of ["agent", "manager"] as const) {
  test(`scenario 12: ${role} acting for A sees A's and B's orders, never H's; the filter narrows`, async ({ page }) => {
    const f = fixture()
    await loginAs(page, role)
    await pickCustomer(page, f.customers.a)

    for (const path of ["/en/account/orders", "/en/account"]) {
      await page.goto(path)
      await expect(page.locator('[data-testid="order-customer"]:visible').first()).toBeVisible()
      const ids = await customerIdsOnPage(page)
      expect(ids, path).toEqual(expect.arrayContaining([f.customers.a, f.customers.b]))
      expect(ids.every((id) => [f.customers.a, f.customers.b, f.customers.d].includes(id)), `${path}: ${ids}`).toBe(true)
      const text = await pageText(page)
      expect(text).toContain(eur(f.orders.a.total))
      expect(text).toContain(eur(f.orders.b.total))
      expect(text).not.toContain(eur(f.orders.h.total))
    }

    // filter: B only (the top-bar selection stays A)
    await page.goto("/en/account/orders")
    await page.locator('[data-testid="orders-customer-filter"]:visible').click()
    await page.locator(`[data-testid="orders-customer-filter-option"][data-customer-id="${f.customers.b}"]`).click()
    await expect
      .poll(() => customerIdsOnPage(page), { timeout: 20_000 })
      .toEqual([f.customers.b])
    expect(await pageText(page)).not.toContain(eur(f.orders.a.total))
    // back to all customers
    await page.locator('[data-testid="orders-customer-filter-clear"]:visible').click()
    await expect
      .poll(() => customerIdsOnPage(page), { timeout: 20_000 })
      .toEqual(expect.arrayContaining([f.customers.a, f.customers.b]))

    // B's order opens while acting for A (detail = the list's scope); H's never
    await page.goto(`/en/account/orders/details/${f.orders.b.id}`)
    await expect(page.locator('[data-testid="order-total"]:visible')).toBeVisible()
    expect(await pageText(page)).toContain(eur(f.orders.b.total))
    await page.goto(`/en/account/orders/details/${f.orders.h.id}`)
    await expect(page.getByTestId("order-total")).toHaveCount(0)
    expect(await pageText(page)).not.toContain(eur(f.orders.h.total))
  })
}

test("scenario 12b: a dealer (customer A) keeps its own orders, no Customer column or filter", async ({ page }) => {
  const f = fixture()
  await loginAs(page, "a")
  await page.goto("/en/account/orders")
  const text = await pageText(page)
  expect(text).toContain(eur(f.orders.a.total))
  expect(text).not.toContain(eur(f.orders.b.total))
  await expect(page.locator('[data-testid="orders-customer-filter"]')).toHaveCount(0)
  await expect(page.locator('[data-testid="order-customer"]')).toHaveCount(0)
})
