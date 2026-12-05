import { expect, Page, BrowserContext } from "@playwright/test"
import { mintMagicLinkToken, impersonationHandoffCode } from "./api"
import { PORTAL_URL } from "./config"
import { AccountKey, fixture } from "./fixture"
import { clientIp } from "./test"

export const ACTING_COOKIE = "actingCustomerId"

/**
 * A fresh login through the REAL flow: a magic-link token (minted straight in
 * the e2e database, see api.ts), redeemed by the portal's /auth/magic-link
 * page. Every test calls this on its own page of its own context.
 */
export async function loginAs(page: Page, account: AccountKey): Promise<void> {
  const token = await mintMagicLinkToken(fixture().accounts[account])
  await page.goto(`/en/auth/magic-link?token=${token}`)
  await page.waitForURL(/\/en\/account/, { timeout: 60_000 })
  // the session cookie is what the rest of the test relies on
  await expect.poll(async () => (await page.context().cookies()).length, { timeout: 20_000 }).toBeGreaterThan(0)
}

/** Admin impersonation: staff login -> hand-off code -> /auth/impersonation#code=... */
export async function impersonate(page: Page, customerId: number): Promise<void> {
  const code = await impersonationHandoffCode(fixture(), customerId, clientIp.current)
  await page.goto(`/en/auth/impersonation#code=${code}`)
  await page.waitForURL((url) => !url.pathname.includes("/auth/impersonation"), { timeout: 60_000 })
}

/** Picks a customer in the header selector (the UI path an agent uses). */
export async function pickCustomer(page: Page, customerId: number): Promise<void> {
  await page.getByTestId("customer-selector").click()
  const option = page.locator(`[data-testid="customer-option"][data-customer-id="${customerId}"]`)
  await option.click()
  // picking navigates home and refreshes; wait for the cookie
  await expect
    .poll(async () => actingCookie(page.context()), { timeout: 20_000 })
    .toBe(String(customerId))
}

export async function clearPickedCustomer(page: Page): Promise<void> {
  await page.getByTestId("customer-selector").click()
  await page.getByTestId("clear-acting-customer").click()
  await expect.poll(async () => actingCookie(page.context()), { timeout: 20_000 }).toBeNull()
}

export async function actingCookie(context: BrowserContext): Promise<string | null> {
  // no URL filter: Secure cookies are not returned for an http URL
  const cookies = await context.cookies()
  return cookies.find((c) => c.name === ACTING_COOKIE)?.value ?? null
}

/** Forge the acting cookie like a user editing it in devtools. */
export async function forgeActingCookie(context: BrowserContext, value: string | number): Promise<void> {
  await context.addCookies([{ name: ACTING_COOKIE, value: String(value), url: PORTAL_URL }])
}

/** Visible text of the whole page (header + content). */
export async function pageText(page: Page): Promise<string> {
  return page.locator("body").innerText()
}
