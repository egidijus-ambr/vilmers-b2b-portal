import { test, expect } from "../support/test"
import { clearPickedCustomer, loginAs, pageText, pickCustomer } from "../support/browser"
import { fixture } from "../support/fixture"
import { queryE2eDb } from "../support/api"
import { eur } from "../support/money"

const configurator = () => `/en/products/${fixture().product.permalink}/configurator`

test.describe("scenario 1: an agent with no scope of her own", () => {
  test("sees her own (empty) scope and cannot check out until a customer is picked", async ({ page }) => {
    const f = fixture()
    await loginAs(page, "agent")

    // configurator: the agent's own scope has no palette
    await page.goto(configurator())
    await expect(page.getByTestId("no-fabric-palette-warning")).toBeVisible()
    await expect(page.getByTestId("customer-selector")).toContainText(/select customer/i)

    // add-to-cart is blocked in the configurator until a customer is picked
    await expect(page.getByTestId("configurator-add-to-cart")).toBeDisabled()

    // the cart is the ACTING customer's: with nobody picked it is empty, and
    // the checkout bounces back to the store
    await page.goto("/en/cart")
    await expect(page.getByText(/you don't have anything in your cart/i)).toBeVisible()
    await expect(page.getByTestId("cart-summary")).toHaveCount(0)
    await page.goto("/en/checkout")
    await expect(page).toHaveURL(/\/en(\/store)?$/)
    expect(await pageText(page)).not.toContain(f.fabricGroups.p1.name)
  })
})

test.describe("scenario 1b: a STANDARD product follows the same ordering rule", () => {
  test("no price and add to cart disabled with a hint until a customer is picked, then shows THAT customer's list price and adds to THAT customer's cart", async ({ page }) => {
    const f = fixture()
    await loginAs(page, "agent")

    // nobody selected: the agent has no own / group list and the default list
    // never prices a logged-in session (owner rule 2026-12-06), so NO price is
    // shown (not the default list's), and an agent may not add an unpriced line
    await page.goto(`/en/products/${f.standard.permalink}`)
    await expect(page.getByTestId("standard-actions")).toBeVisible()
    await expect(page.getByTestId("standard-price")).toHaveCount(0)
    expect(await pageText(page)).not.toContain(eur(f.standard.prices.default))
    await expect(page.getByTestId("standard-add-to-cart")).toBeDisabled()
    await expect(page.getByTestId("select-customer-hint")).toBeVisible()
    await expect(page.getByTestId("select-customer-hint")).toContainText(/select a customer to order/i)
    // the hint opens the header picker
    await page.getByTestId("select-customer-hint-open").click()
    await expect(page.locator('[data-testid="customer-option"]').first()).toBeVisible()
    await page.keyboard.press("Escape")

    // pick D: its list price, enabled, and the line lands in D's cart
    await pickCustomer(page, f.customers.d)
    await page.goto(`/en/products/${f.standard.permalink}`)
    await expect(page.getByTestId("standard-price")).toHaveText(eur(f.standard.prices.l2))
    await expect(page.getByTestId("select-customer-hint")).toHaveCount(0)
    const add = page.getByTestId("standard-add-to-cart")
    await expect(add).toBeEnabled()
    await add.click()
    await expect(page.getByText(/added to (your )?cart/i).first()).toBeVisible({ timeout: 20_000 })

    const rows = await queryE2eDb<{ customerId: number; n: string }>(
      `SELECT c."customerId", count(*)::text AS n FROM "CartItem" ci JOIN "Cart" c ON c.id = ci."cartId"
       WHERE ci."productContainerId" = $1 GROUP BY c."customerId"`,
      [f.standard.id]
    )
    expect(rows).toEqual([{ customerId: f.customers.d, n: "1" }])
  })
})

test.describe("scenario 4: clearing the selection", () => {
  test("goes back to the agent's own scope", async ({ page }) => {
    const f = fixture()
    await loginAs(page, "agent")
    await pickCustomer(page, f.customers.a)
    await page.goto(configurator())
    await expect(page.getByTestId("no-fabric-palette-warning")).toHaveCount(0)
    await expect(page.getByTestId("configurator-modules-open")).toBeVisible()

    await clearPickedCustomer(page)
    await page.goto(configurator())
    await expect(page.getByTestId("no-fabric-palette-warning")).toBeVisible()
    await page.reload()
    await expect(page.getByTestId("no-fabric-palette-warning")).toBeVisible()
    await expect(page.getByTestId("customer-selector")).toContainText(/select customer/i)
  })
})
