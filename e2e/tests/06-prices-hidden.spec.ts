import { test, expect } from "../support/test"
import { loginAs, pageText } from "../support/browser"
import { fixture } from "../support/fixture"
import { amountPatterns } from "../support/money"
import { collectBodies } from "../support/recorders"

/**
 * Scenario 8: a login with is_prices_enabled = false (customer H) sees no
 * amount at all: not in the visible text and not in the HTML / RSC / fetch
 * payloads of orders, order details, cart and offer. H's order and cart
 * carry amounts that appear nowhere else in the database, so any hit is H's.
 */
test("scenario 8: a prices-hidden login gets no amount in text or payload", async ({ page }) => {
  const f = fixture()
  const secrets: { label: string; amount: number }[] = [
    { label: "order total / line", amount: f.orders.h.total },
    { label: "cart line", amount: f.carts.h.price },
    { label: "cart line after 10% discount", amount: f.carts.h.price * 0.9 },
    { label: "cart line after 10% discount (rounded)", amount: Math.round(f.carts.h.price * 0.9 * 100) / 100 },
  ]

  const bodies = collectBodies(page)

  await loginAs(page, "h")

  const visit = async (url: string, ready: () => Promise<void>) => {
    await page.goto(url)
    await ready()
    // let late client fetches (orders table page, offer data) land
    await page.waitForLoadState("networkidle")
    const text = await pageText(page)
    for (const s of secrets) {
      for (const re of amountPatterns(s.amount)) {
        expect(text, `${s.label} (${re}) visible on ${url}`).not.toMatch(re)
      }
    }
  }

  await visit("/en/account/orders", () => expect(page.locator("body")).toContainText(/orders/i))
  await visit(`/en/account/orders/details/${f.orders.h.id}`, () => expect(page.getByText(`e2e-sku-h`).or(page.locator("body")).first()).toBeVisible())
  await visit("/en/cart", () => expect(page.getByTestId("cart-summary")).toBeVisible())
  await visit(`/en/account/carts/details/${f.carts.h.id}/offer`, () => expect(page.locator("body")).toContainText(/offer/i))

  // the collector itself works: documents and RSC / action replies were read
  expect(bodies.filter((b) => b.where.startsWith("GET /en/account/orders/details")).length).toBeGreaterThan(0)
  expect(bodies.some((b) => b.body.includes("self.__next_f.push"))).toBe(true)

  const leaks: string[] = []
  for (const { where, body } of bodies) {
    for (const s of secrets) {
      if (amountPatterns(s.amount).some((re) => re.test(body))) leaks.push(`${s.label} in ${where}`)
    }
  }
  expect(leaks, "amounts of a prices-hidden login found in served payloads").toEqual([])
})


/**
 * Control for scenario 8: the very same detector, run for a login that MAY see
 * prices (customer A), does find A's amounts in the text of the order page and
 * the cart. Without it a broken pattern would let the scenario above pass
 * vacuously.
 */
test("scenario 8 control: the detector finds the amounts of a login with prices on", async ({ page }) => {
  const f = fixture()
  const bodies = collectBodies(page)
  await loginAs(page, "a")
  await page.goto(`/en/account/orders/details/${f.orders.a.id}`)
  await expect(page.locator('[data-testid="order-total"]:visible')).toBeVisible()
  const orderText = await pageText(page)
  expect(amountPatterns(f.orders.a.total).some((re) => re.test(orderText))).toBe(true)

  await page.goto("/en/cart")
  await expect(page.getByTestId("cart-summary")).toBeVisible()
  const cartText = await pageText(page)
  expect(amountPatterns(f.amounts.discountedL1).some((re) => re.test(cartText))).toBe(true)

  // ... and the body collector sees them in the served payloads too (HTML / RSC)
  const leaking = bodies.filter(({ body }) => amountPatterns(f.orders.a.total).some((re) => re.test(body)))
  expect(leaking.length, "A's order total should be in at least one captured payload").toBeGreaterThan(0)
})
