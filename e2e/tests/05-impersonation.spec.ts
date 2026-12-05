import { test, expect } from "../support/test"
import { impersonate, pageText } from "../support/browser"
import { addModule, debugInfo, fabricDrawerText, openConfigurator, openModuleDrawer, closeDrawer } from "../support/configurator"
import { fixture } from "../support/fixture"
import { eur } from "../support/money"

/**
 * Scenario 7: a staff admin impersonates customer A. The portal serves A's
 * scope (palettes, list, discount) and A's orders / cart; not B's.
 */
test("scenario 7: admin impersonation of customer A serves A's scope, cart and orders", async ({ page }) => {
  const f = fixture()
  await impersonate(page, f.customers.a)

  // configurator: A's palettes, L1 + 10%
  await openConfigurator(page)
  await expect(page.getByTestId("no-fabric-palette-warning")).toHaveCount(0)
  const drawer = await openModuleDrawer(page)
  const card = drawer.locator('[data-testid="module-card"][data-form-code="E2E-FORM-A"]')
  await expect(card.getByTestId("price-original")).toHaveText(eur(f.amounts.l1))
  await expect(card.getByTestId("price-discounted")).toHaveText(eur(f.amounts.discountedL1))
  await closeDrawer(page)
  await addModule(page)
  const fabrics = await fabricDrawerText(page)
  expect(fabrics).toContain(f.fabricGroups.p1.name)
  expect(fabrics).toContain(f.fabricGroups.p2.name)
  expect(fabrics).not.toContain(f.fabricGroups.p3.name)

  const debug = await debugInfo(page)
  expect(debug).toContain(`Price List ID: ${f.priceLists.l1}`)
  expect(debug).toContain(`Palette IDs: ${f.palettes.p1}, ${f.palettes.p2}`)
  expect(debug.toLowerCase()).toContain(`market: ${f.markets.m1.toLowerCase()}`)

  // cart: A's cart with the discount
  await page.goto("/en/cart")
  await expect(page.getByTestId("cart-summary-total").getByTestId("price-discounted")).toHaveText(
    eur(f.amounts.discountedL1)
  )

  // orders: A's order listed and openable, B's is not
  await page.goto("/en/account/orders")
  const orders = await pageText(page)
  expect(orders).not.toContain(eur(f.orders.b.total))

  await page.goto(`/en/account/orders/details/${f.orders.a.id}`)
  await expect(page.locator('[data-testid="order-total"]:visible')).toBeVisible()
  expect(await pageText(page)).toContain(eur(f.orders.a.total))

  await page.goto(`/en/account/orders/details/${f.orders.b.id}`)
  await expect(page.getByTestId("order-total")).toHaveCount(0)
  expect(await pageText(page)).not.toContain(eur(f.orders.b.total))

  // palettes page
  await page.goto("/en/account/fabric-palettes")
  await expect(page.locator("body")).toContainText(f.fabricGroups.p1.name)
  expect(await pageText(page)).not.toContain(f.fabricGroups.p3.name)
})
