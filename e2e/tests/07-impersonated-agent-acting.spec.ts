import type { Page } from "@playwright/test"
import { test, expect } from "../support/test"
import { actingCookie, impersonate, pickCustomer } from "../support/browser"
import { clientNavigate } from "../support/recorders"
import { configuratorUrl } from "../support/configurator"
import { fixture } from "../support/fixture"

/**
 * Scenario 10 (test-server report 2026-12-05, "not a full select"): a STAFF
 * user impersonates an AGENT from saas-admin-ui, then picks one of the
 * agent's managed customers in the header selector.
 *
 * On test the backend refused every acting call of that session with 403
 * ACTING_NOT_ALLOWED (D8: no acting while impersonated) while the picker
 * listed the customer and showed it as selected: the configurator stayed in
 * the agent's own scope ("no palette") and a reload dropped the selection.
 *
 * The invariant checked here holds whatever the owner decides about D8:
 *   the selector NEVER shows a customer as selected unless the server serves
 *   that customer's scope (immediately after the pick and after a reload).
 * D8 kept   -> no picker for this session (no acting cookie written).
 * D8 lifted -> the pick takes effect: A's palettes, immediately and after reload.
 */

async function serverActingId(page: Page): Promise<number | null> {
  const res = await page.request.get("/api/acting-customer")
  if (!res.ok()) return null
  const body = (await res.json()) as { customer?: { id?: number | string } | null }
  return body.customer?.id != null ? Number(body.customer.id) : null
}

async function expectPaletteOfA(page: Page): Promise<void> {
  const f = fixture()
  const panel = page.getByTestId("configurator-debug")
  await expect(panel).toBeVisible({ timeout: 30_000 })
  await panel.locator("summary").click()
  await expect(panel).toContainText(`Palette IDs: ${f.palettes.p1}, ${f.palettes.p2}`, { timeout: 20_000 })
  await expect(page.getByTestId("no-fabric-palette-warning")).toHaveCount(0)
}

test("scenario 10: impersonated agent: the selector never shows a customer the server does not serve", async ({ page }) => {
  const f = fixture()
  await impersonate(page, f.customers.agent)

  // the sub-header (callout + selector) is not rendered on the home page
  await page.goto("/en/account/profile")
  await page.waitForLoadState("networkidle")
  // anchor: the header has rendered (so a missing selector is a real absence)
  await expect(page.locator("header nav").first()).toBeVisible({ timeout: 30_000 })

  const selector = page.getByTestId("customer-selector")
  if ((await selector.count()) === 0) {
    // The session may not act (D8 kept in the UI): no selection anywhere.
    expect(await actingCookie(page.context())).toBeNull()
    expect(await serverActingId(page)).toBeNull()
    return
  }

  await pickCustomer(page, f.customers.a)
  await page.waitForLoadState("networkidle")

  // The pick is what the server serves, not only what the client shows.
  expect(await serverActingId(page), "server-side acting customer right after the pick").toBe(f.customers.a)

  // Immediately (client navigation, no reload): A's palettes in the configurator.
  await clientNavigate(page, `${configuratorUrl()}?debug=true`)
  await expectPaletteOfA(page)

  // After a full reload: still selected, still A's scope.
  await page.reload()
  await expectPaletteOfA(page)
  await expect(page.getByTestId("customer-selector")).not.toHaveText(/select customer/i)
  expect(await serverActingId(page), "server-side acting customer after reload").toBe(f.customers.a)
})
