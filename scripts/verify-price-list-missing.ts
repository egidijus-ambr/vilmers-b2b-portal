// Verification for the owner price-list rule (2026-12-06), portal side.
// No test runner in this repo; run with: pnpm verify:price-list-missing
// Exits 0 when all cases pass, 1 otherwise.
import {
  addToCartGate,
  classifyV1ConfiguratorPrice,
  NO_PRICE_LIST_ID,
  resolveGraphqlPriceList,
} from "../src/lib/data/configurator-price-list"
import { paletteErrorMessage } from "../src/lib/fabric-palettes/palette-error-message"
import { PRICE_LIST_MISSING, toActionError } from "../src/lib/fabric-palettes/palette-error"
import { canUseShowAllProducts } from "../src/lib/util/show-all-products-gate"
import { readFileSync } from "fs"
import { join } from "path"

let failures = 0
function assert(name: string, cond: boolean) {
  if (cond) console.log(`  PASS: ${name}`)
  else {
    failures++
    console.log(`  FAIL: ${name}`)
  }
}

console.log("v1 configurator: priceListMissing -> no GraphQL fallback, no prices")
assert("missing flag, null list -> missing", classifyV1ConfiguratorPrice({ priceListId: null, priceListMissing: true }) === "missing")
assert("missing flag wins even if an id is present", classifyV1ConfiguratorPrice({ priceListId: 5, priceListMissing: true }) === "missing")
assert("null list without the flag (genuine / older backend) -> graphql", classifyV1ConfiguratorPrice({ priceListId: null }) === "graphql")
assert("flag false, null list -> graphql", classifyV1ConfiguratorPrice({ priceListId: null, priceListMissing: false }) === "graphql")
assert("own list -> priced", classifyV1ConfiguratorPrice({ priceListId: 7 }) === "priced")
assert("own list, flag false -> priced", classifyV1ConfiguratorPrice({ priceListId: 7, priceListMissing: false }) === "priced")

console.log("GraphQL path never uses the default list")
const none = resolveGraphqlPriceList({ price_listId: null, group_price_listId: undefined })
assert("no own/group list -> missing, id null", none.priceListMissing && none.priceListId === null)
assert("no list queries a list that matches no rows", none.queryPriceListId === NO_PRICE_LIST_ID)
assert("null customer -> missing", resolveGraphqlPriceList(null).priceListMissing)
const own = resolveGraphqlPriceList({ price_listId: "12", group_price_listId: "3" })
assert("own list wins", own.priceListId === 12 && own.queryPriceListId === 12 && !own.priceListMissing)
assert("group list when no own", resolveGraphqlPriceList({ group_price_listId: "3" }).priceListId === 3)

console.log("Source guards (configurator.ts)")
const src = readFileSync(join(__dirname, "../src/lib/data/configurator.ts"), "utf8")
assert("configurator.ts no longer imports the default price list", !/getDefaultPriceListId|default-pricelist/.test(src))
const missingBranch = src.slice(src.indexOf('kind === "missing"'), src.indexOf("priceListId: body.priceListId as number"))
assert("missing branch does not call the GraphQL path", !/getConfiguratorDataGraphql/.test(missingBranch))

console.log("Manager keeps the unpriced confirmation flow; dealers cannot add")
const priceProblem = { hasPriceProblem: true, priceOverrideBlocked: false, unpriceable: true }
assert("manager + price problem -> confirm modal", addToCartGate({ showAllProducts: true, ...priceProblem }) === "confirm-unpriced")
assert("manager + no fabric chosen -> blocked", addToCartGate({ showAllProducts: true, ...priceProblem, priceOverrideBlocked: true }) === "blocked")
assert("manager + fully priced -> proceed", addToCartGate({ showAllProducts: true, hasPriceProblem: false, priceOverrideBlocked: false, unpriceable: false }) === "proceed")
assert("dealer + unpriced -> blocked", addToCartGate({ showAllProducts: false, ...priceProblem }) === "blocked")
assert("dealer + priced -> proceed", addToCartGate({ showAllProducts: false, hasPriceProblem: false, priceOverrideBlocked: false, unpriceable: false }) === "proceed")
assert("permission = show-all gate: admin yes", canUseShowAllProducts({ id: "1", role: "admin" }, null) === true)
assert("permission = show-all gate: customer no", canUseShowAllProducts({ id: "1", role: "customer" }, null) === false)

console.log("PRICE_LIST_MISSING message mapping")
const locales = ["en", "de", "fr", "lt", "da"]
for (const l of locales) {
  const json = JSON.parse(readFileSync(join(__dirname, `../src/lib/i18n/locales/${l}/common.json`), "utf8"))
  const t = (k: string) => json[k] ?? `MISSING:${k}`
  const msg = paletteErrorMessage(t, PRICE_LIST_MISSING)
  assert(`${l}: translated`, !!msg && !msg.startsWith("MISSING"))
}
const en = JSON.parse(readFileSync(join(__dirname, "../src/lib/i18n/locales/en/common.json"), "utf8"))
assert(
  "en text",
  paletteErrorMessage((k) => en[k], PRICE_LIST_MISSING) ===
    "No price list is assigned to your account. Please contact your account manager."
)
assert("other codes unaffected", paletteErrorMessage((k) => k, "SOMETHING_ELSE") === null)
const v1err = Object.assign(new Error("v1 request failed: 422"), {
  name: "V1ProblemError", status: 422, code: "PRICE_LIST_MISSING", detail: "raw backend text",
})
const ae = toActionError(v1err, "fallback")
assert("v1 422 keeps the code", ae.code === PRICE_LIST_MISSING)
assert("v1 422 -> translated, not the raw detail", paletteErrorMessage((k) => en[k], ae.code) !== ae.message)

if (failures > 0) {
  console.log(`\n${failures} failure(s)`)
  process.exit(1)
}
console.log("\nAll checks passed")
