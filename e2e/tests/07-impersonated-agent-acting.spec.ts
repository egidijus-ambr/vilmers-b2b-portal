import type { Page } from "@playwright/test"
import { test, expect } from "../support/test"
import { actingCookie, forgeActingCookie, impersonate, pageText, pickCustomer } from "../support/browser"
import { clientNavigate } from "../support/recorders"
import { configuratorUrl, openConfigurator } from "../support/configurator"
import { fixture } from "../support/fixture"
import { queryE2eDb } from "../support/api"
import { eur } from "../support/money"

/**
 * Scenario 10 (test-server report 2026-12-05, "not a full select"): a STAFF
 * user impersonates an AGENT from saas-admin-ui and picks one of the agent's
 * managed customers in the header selector.
 *
 * Before: the picker listed the customer, the backend refused every acting
 * call of an impersonated session (403, D8), the portal kept showing the
 * pick: "no palette", and the selection was gone after a reload.
 * D8 was lifted (owner, 2026-12-05): the impersonated agent acts with
 * exactly the agent's rights, and the pick is validated and served by the
 * server (docs/architecture/acting-customer.md).
 */

async function serverPaletteIdsOf(page: Page): Promise<string> {
  const panel = page.getByTestId("configurator-debug")
  await expect(panel).toBeVisible({ timeout: 30_000 })
  await panel.locator("summary").click()
  await expect(panel).toContainText(/Palette IDs:/)
  return panel.innerText()
}

test.describe("scenario 10: staff impersonating an agent", () => {
  test("picks a managed customer: its palettes immediately, a second pick, and after a reload", async ({ page }) => {
    const f = fixture()
    await impersonate(page, f.customers.agent)
    await page.goto("/en/account/profile")
    await expect(page.getByTestId("customer-selector")).toBeVisible({ timeout: 30_000 })

    await pickCustomer(page, f.customers.a)

    // Immediately (client navigation, no reload): A's palettes, no warning.
    await clientNavigate(page, `${configuratorUrl()}?debug=true`)
    expect(await serverPaletteIdsOf(page)).toContain(`Palette IDs: ${f.palettes.p1}, ${f.palettes.p2}`)
    await expect(page.getByTestId("no-fabric-palette-warning")).toHaveCount(0)
    await expect(page.getByTestId("customer-selector")).toContainText("E2E-CUSTOMER-A")

    // A second pick in the SAME client session (no reload since the first,
    // which redirected inside its server action): the picker is usable
    // again and B is served.
    await page.getByTestId("customer-selector").click()
    await expect(page.locator(`[data-testid="customer-option"][data-customer-id="${f.customers.b}"]`)).toBeEnabled()
    await page.keyboard.press("Escape")
    await pickCustomer(page, f.customers.b)
    await clientNavigate(page, `${configuratorUrl()}?debug=true`)
    expect(await serverPaletteIdsOf(page)).toContain(`Palette IDs: ${f.palettes.p3}`)
    await expect(page.getByTestId("customer-selector")).toContainText("E2E-CUSTOMER-B")

    // After a full reload: still selected, still B's scope.
    await page.reload()
    expect(await serverPaletteIdsOf(page)).toContain(`Palette IDs: ${f.palettes.p3}`)
    await expect(page.getByTestId("no-fabric-palette-warning")).toHaveCount(0)
    await expect(page.getByTestId("customer-selector")).toContainText("E2E-CUSTOMER-B")
  })

  test("cannot act for a customer outside the agent's managed set (forged cookie)", async ({ page, context }) => {
    const f = fixture()
    await impersonate(page, f.customers.agent)
    await forgeActingCookie(context, f.customers.c)

    await openConfigurator(page)
    // the agent's own (empty) scope: nothing of C's
    await expect(page.getByTestId("no-fabric-palette-warning")).toBeVisible()
    await expect(page.getByTestId("customer-selector")).not.toContainText("E2E-CUSTOMER-C")
    for (const url of ["/en/cart", "/en/account/fabric-palettes"]) {
      await page.goto(url)
      const text = await pageText(page)
      expect(text, url).not.toContain(f.fabricGroups.p3.name)
      expect(text, url).not.toContain("E2E customer-c")
    }
  })

  test("an order placed for a managed customer records staff + agent + customer", async ({ page }) => {
    const f = fixture()
    await impersonate(page, f.customers.agent)
    await page.goto("/en/account/profile")
    await pickCustomer(page, f.customers.d)
    expect(await actingCookie(page.context())).toBe(String(f.customers.d))

    // a STANDARD line into D's cart, then check out
    await page.goto(`/en/products/${f.standard.permalink}`)
    await expect(page.getByTestId("standard-price")).toHaveText(eur(f.standard.prices.l2))
    await page.getByTestId("standard-add-to-cart").click()
    await expect(page.getByText(/added to (your )?cart/i).first()).toBeVisible({ timeout: 20_000 })

    await page.goto("/en/cart")
    await page.getByTestId("proceed-to-checkout").click()
    await page.waitForURL(/\/en\/checkout/)
    await page.getByRole("button", { name: "Select an address" }).click()
    await page.getByText("E2E Street d", { exact: false }).first().click()
    await page.getByText("Customer", { exact: true }).first().click()
    await page.getByRole("button", { name: "Place Order" }).click()
    await page.waitForURL(/\/en\/account\/orders\/details\/.+/, { timeout: 60_000 })

    const rows = await queryE2eDb<{ customerId: number; metadata: any }>(
      `SELECT "customerId", metadata FROM "Order" WHERE "customerId" = $1 AND id NOT LIKE 'e2e-order-%'`,
      [f.customers.d]
    )
    expect(rows).toHaveLength(1)
    expect(rows[0].metadata?.placedBy).toEqual({
      staffId: f.staff.id,
      actingCustomerId: f.customers.agent,
      customerId: f.customers.d,
    })
    const audit = await queryE2eDb<{ actorRealm: string; actorId: number; onBehalfOf: number; meta: any }>(
      `SELECT "actorRealm", "actorId", "onBehalfOf", meta FROM "AuditLog" WHERE action = 'order.create' AND "onBehalfOf" = $1`,
      [f.customers.d]
    )
    expect(audit).toHaveLength(1)
    expect(audit[0]).toMatchObject({ actorRealm: "staff", actorId: f.staff.id, onBehalfOf: f.customers.d })
    expect(audit[0].meta?.actingChain).toEqual({
      staffId: f.staff.id,
      actingCustomerId: f.customers.agent,
      customerId: f.customers.d,
    })
  })
})
