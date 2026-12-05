import { test, expect } from "../support/test"
import { clearPickedCustomer, loginAs, pageText, pickCustomer } from "../support/browser"
import { fixture } from "../support/fixture"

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
