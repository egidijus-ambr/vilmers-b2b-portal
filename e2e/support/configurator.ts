import { expect, Page } from "@playwright/test"
import { fixture } from "./fixture"

export const configuratorUrl = () => `/en/products/${fixture().product.permalink}/configurator`

export async function openConfigurator(page: Page): Promise<void> {
  await page.goto(configuratorUrl())
  await expect(page.getByTestId("configurator-modules-open")).toBeVisible({ timeout: 30_000 })
}

/** Opens the modules drawer and waits for the cards to be priced (or shown). */
export async function openModuleDrawer(page: Page) {
  await page.getByTestId("configurator-modules-open").click()
  const drawer = page.getByTestId("sofa-modules-drawer")
  await expect(drawer).toBeVisible()
  await expect(drawer.getByTestId("module-card").first()).toBeVisible()
  return drawer
}

export async function closeDrawer(page: Page): Promise<void> {
  await page.keyboard.press("Escape")
  await expect(page.locator('[role="dialog"]')).toHaveCount(0)
}

export async function addModule(page: Page, code = "E2E-FORM-A"): Promise<void> {
  const drawer = await openModuleDrawer(page)
  await drawer.locator(`[data-testid="module-card"][data-form-code="${code}"]`).getByTestId("module-add").click()
  await closeDrawer(page)
}

/** Opens the fabric drawer of the Fabrics step and returns its text. */
export async function fabricDrawerText(page: Page): Promise<string> {
  await page.getByTestId("configurator-step-1").click()
  await page.getByTestId("fabric-selector-open").click()
  const drawer = page.getByTestId("fabric-drawer")
  await expect(drawer).toBeVisible()
  // the list renders with the drawer; give the fabric groups a moment to arrive
  await expect(drawer.getByText(/\(P\d\)/).first()).toBeVisible()
  const text = await drawer.innerText()
  await closeDrawer(page)
  return text
}

/**
 * The configurator's own debug panel (`?debug=true`): the effective customer's
 * price list, palettes and components exactly as the configurator reads them.
 * Returns its text; used for the price list id and the market component.
 */
export async function debugInfo(page: Page): Promise<string> {
  await page.goto(`${configuratorUrl()}?debug=true`)
  const panel = page.getByTestId("configurator-debug")
  await expect(panel).toBeVisible({ timeout: 30_000 })
  await panel.locator("summary").click()
  // wait for the effective customer's scope to be loaded into the panel
  await expect(panel).toContainText(/Price List ID:\s*\d+/)
  return panel.innerText()
}
