import fs from "fs"
import { bringUp, bringDown } from "./support/stack"
import { seedActiveCart } from "./support/api"
import { FIXTURE_PATH, KEEP_DB } from "./support/config"
import type { Fixture } from "./support/fixture"

/**
 * Reset + seed the e2e database, start the backend and the production portal,
 * seed one active cart per customer through the real REST API, and tear it all
 * down (and drop the database unless E2E_KEEP_DB=1) when the run ends.
 */
export default async function globalSetup() {
  try {
    await bringUp()
    const f = JSON.parse(fs.readFileSync(FIXTURE_PATH, "utf8")) as Fixture
    // line prices are the owner's list price (A: L1 1110, B: L2 2220, H: a unique amount)
    f.carts = {
      a: await seedActiveCart(f, "a", f.amounts.l1, "e2e-cart-a"),
      b: await seedActiveCart(f, "b", f.amounts.l2, "e2e-cart-b"),
      h: await seedActiveCart(f, "h", 6161.61, "e2e-cart-h"),
    }
    fs.writeFileSync(FIXTURE_PATH, JSON.stringify(f, null, 2))
  } catch (error) {
    await bringDown(false)
    throw error
  }
  return async () => {
    await bringDown(!KEEP_DB)
  }
}
