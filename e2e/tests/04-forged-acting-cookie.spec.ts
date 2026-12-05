import { test, expect } from "../support/test"
import { forgeActingCookie, loginAs, pageText } from "../support/browser"
import { openConfigurator, openModuleDrawer } from "../support/configurator"
import { fixture } from "../support/fixture"
import { eur } from "../support/money"
import { installRecorder } from "../support/recorders"

/**
 * Scenario 6: an agent forges the acting cookie to a customer she does NOT
 * manage (C). The backend answers 404; the portal must not show C's data.
 */
test("scenario 6: a forged acting customer the agent does not manage shows none of C's data", async ({ page, context }) => {
  const f = fixture()
  await loginAs(page, "agent")
  const recorder = await installRecorder(page, [
    f.fabricGroups.p3.name, // C's palette
    { amount: f.amounts.l2, label: "C list price 2220" },
    { amount: f.amounts.l2 * 0.75, label: "C discounted price 1665" },
    "E2E customer-c",
    "E2E-CUSTOMER-C",
  ])
  await forgeActingCookie(context, f.customers.c)

  await openConfigurator(page)
  // the agent's own (empty) scope: the no-palette warning, nothing of C's
  await expect(page.getByTestId("no-fabric-palette-warning")).toBeVisible()
  await page.getByTestId("configurator-modules-open").click()
  const text = await pageText(page)
  expect(text).not.toContain(eur(f.amounts.l2))
  expect(text).not.toContain(eur(f.amounts.l2 * 0.75))
  expect(text).not.toContain("E2E-CUSTOMER-C")

  for (const url of ["/en/cart", "/en/account/fabric-palettes", "/en/account"]) {
    await page.goto(url)
    const t = await pageText(page)
    expect(t, url).not.toContain(f.fabricGroups.p3.name)
    expect(t, url).not.toContain("E2E customer-c")
  }

  expect(await recorder.domHits()).toEqual([])
  expect(recorder.networkHits()).toEqual([])
})

/**
 * Control for scenario 6: the same forged cookie, aimed at a customer the
 * agent DOES manage (B), is honoured. Without this the test above would also
 * pass if the portal simply ignored a hand-edited cookie.
 */
test("scenario 6 control: a forged cookie for a MANAGED customer is served that customer's data", async ({ page, context }) => {
  const f = fixture()
  await loginAs(page, "agent")
  await forgeActingCookie(context, f.customers.b)
  await openConfigurator(page)
  await expect(page.getByTestId("no-fabric-palette-warning")).toHaveCount(0)
  const drawer = await openModuleDrawer(page)
  await expect(drawer.getByTestId("module-card").first().getByTestId("price-regular")).toHaveText(eur(f.amounts.l2))
})
