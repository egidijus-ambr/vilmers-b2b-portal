import { test, expect } from "../support/test"
import { loginAs, pageText, pickCustomer } from "../support/browser"
import {
  addModule,
  debugInfo,
  fabricDrawerText,
  openConfigurator,
  openModuleDrawer,
  closeDrawer,
} from "../support/configurator"
import { fixture } from "../support/fixture"
import { eur } from "../support/money"

/**
 * Scenarios 2 and 5: an acting role (agent, manager) that picks customer A is
 * served A's palettes, price list, dealer discount, market and cart; never
 * its own (empty) scope.
 */
for (const role of ["agent", "manager"] as const) {
  test.describe(`scenario ${role === "agent" ? 2 : 5}: ${role} acting for customer A`, () => {
    test("A's palettes, price list, discount, cart and palettes page", async ({ page }) => {
      const f = fixture()
      await loginAs(page, role)
      await pickCustomer(page, f.customers.a)

      // --- configurator ---
      await openConfigurator(page)
      await expect(page.getByTestId("no-fabric-palette-warning")).toHaveCount(0)

      // prices come from L1 (1110) with the 10% discount (999), never the default list (3330)
      const drawer = await openModuleDrawer(page)
      const card = drawer.locator('[data-testid="module-card"][data-form-code="E2E-FORM-A"]')
      await expect(card.getByTestId("price-original")).toHaveText(eur(f.amounts.l1))
      await expect(card.getByTestId("price-discounted")).toHaveText(eur(f.amounts.discountedL1))
      expect(await card.innerText()).not.toContain(eur(f.amounts.default))
      await closeDrawer(page)

      // price footer after placing a module
      await addModule(page)
      const footer = page.getByTestId("price-footer")
      await expect(footer.getByTestId("price-original")).toHaveText(eur(f.amounts.l1))
      await expect(footer.getByTestId("price-discounted")).toHaveText(eur(f.amounts.discountedL1))

      // palette picker: exactly A's palettes P1 and P2
      const fabrics = await fabricDrawerText(page)
      expect(fabrics).toContain(f.fabricGroups.p1.name)
      expect(fabrics).toContain(f.fabricGroups.p2.name)
      expect(fabrics).not.toContain(f.fabricGroups.p3.name)

      // the effective customer as the configurator reads it: L1, palettes P1 + P2, market M1
      const debug = await debugInfo(page)
      expect(debug).toContain(`Price List ID: ${f.priceLists.l1}`)
      expect(debug).toContain(`Palette IDs: ${f.palettes.p1}, ${f.palettes.p2}`)
      expect(debug.toLowerCase()).toContain(`market: ${f.markets.m1.toLowerCase()}`)
      expect(debug.toLowerCase()).not.toContain(f.markets.m2.toLowerCase())

      // --- cart summary: A's active cart, discount applied ---
      await page.goto("/en/cart")
      const summary = page.getByTestId("cart-summary")
      await expect(summary.getByTestId("cart-summary-total").getByTestId("price-original")).toHaveText(eur(f.amounts.l1))
      await expect(summary.getByTestId("cart-summary-total").getByTestId("price-discounted")).toHaveText(
        eur(f.amounts.discountedL1)
      )
      await expect(page.getByTestId("proceed-to-checkout")).toBeEnabled()

      // --- offer page of A's cart ---
      await page.goto(`/en/account/carts/details/${f.carts.a.id}/offer`)
      await expect(page.locator("body")).toContainText(eur(f.amounts.discountedL1))
      expect(await pageText(page)).not.toContain(eur(f.amounts.default))

      // --- account fabric palettes page: A's palettes ---
      await page.goto("/en/account/fabric-palettes")
      const body = page.locator("body")
      await expect(body).toContainText(f.fabricGroups.p1.name)
      await expect(body).toContainText(f.fabricGroups.p2.name)
      await expect(body).not.toContainText(f.fabricGroups.p3.name)
    })
  })
}

/**
 * Scenario 5, second half: a role written "Manager" (capital M). The portal
 * compares roles case-insensitively (src/lib/util/roles.ts, pinned by
 * verify:acting-scope), but `Customer.role` is a Postgres enum
 * (customer | manager | b2b_customer | agent | admin: prisma migrations
 * 20240408072910, 20250717101513, 20251008091458), so a login with the
 * capitalised value cannot exist in a migrated database and cannot be seeded.
 * Skipped on purpose, visibly, in every run.
 */
test.skip('scenario 5: a role stored as "Manager" (capitalised) acts like "manager"', async () => {
  // not seedable: CustomerRole has no "Manager" label
})
