// Verification script for the prices-hidden strippers (src/lib/util/strip-prices.ts).
// No test runner in this repo; run with: pnpm verify:strip-prices
// Exits 0 when all cases pass, 1 otherwise.
import {
  customerCanSeePrices,
  maskDrawingAmounts,
  stripCartPrices,
  stripOfferPrices,
  stripOrderDetailPrices,
  stripOrdersPagePrices,
} from "../src/lib/util/strip-prices"

let failures = 0
function assert(name: string, cond: boolean) {
  if (cond) console.log(`  PASS: ${name}`)
  else {
    failures++
    console.log(`  FAIL: ${name}`)
  }
}

console.log("predicate: only an explicit false hides")
assert("false hides", customerCanSeePrices({ customer_account: { is_prices_enabled: false } }) === false)
assert("true shows", customerCanSeePrices({ customer_account: { is_prices_enabled: true } }) === true)
assert("no account shows", customerCanSeePrices({ customer_account: null }) === true)
assert("no customer shows", customerCanSeePrices(null) === true)

console.log("drawing")
const node = (price: number) => ({
  attrs: { originalSofaForm: { form_price_fabric_category: [{ price }], metadata: { x: { y: [{ price, price_from: 1 }] } } } },
})
const drawing = JSON.stringify([[JSON.stringify(node(100)), node(200)]])
const masked = maskDrawingAmounts(drawing) as string
assert("no amount survives", !/\b(100|200)\b/.test(masked) && !masked.includes('\\"price_from\\":1'))
assert("string node stays a string", typeof JSON.parse(masked)[0][0] === "string")
assert("object node stays an object", typeof JSON.parse(masked)[0][1] === "object")
assert("keys kept, values null", JSON.parse(JSON.parse(masked)[0][0]).attrs.originalSofaForm.form_price_fabric_category[0].price === null)
const clean = JSON.stringify([[{ attrs: { x: 1 } }]])
assert("amount-free drawing unchanged byte for byte", maskDrawingAmounts(clean) === clean)
assert("unreadable drawing fails closed", maskDrawingAmounts("{oops") === null)
assert("non-array drawing fails closed", maskDrawingAmounts('{"a":1}') === null)
assert("null stays null", maskDrawingAmounts(null) === null)

console.log("orders")
const order: any = { id: "1", order_status: "x", total: 9, total_price: 120, total_price_confirmed: 130, metadata: { pricing_terms: { p: 1 } } }
const page = stripOrdersPagePrices({ orders: [order], totalCount: 1 })
assert("list: totals gone, metadata dropped, paging kept",
  page.orders[0].total_price === 0 && page.orders[0].total_price_confirmed === undefined &&
  page.orders[0].total === undefined && Object.keys(page.orders[0].metadata ?? {}).length === 0 && page.totalCount === 1)
assert("input not mutated", order.total_price === 120)
const detail: any = {
  ...order,
  dealer_discount: { net: 1 },
  order_items_detail: [{
    id: "i", price: 50, shipping_price: 5, quantity: 1,
    metadata: { configurations: [[{ moduleName: "a", price: 10 }]] },
    cart_item: { selected_sofa_combinations: drawing },
  }],
}
const d = stripOrderDetailPrices(detail)
const di = d.order_items_detail![0]
assert("detail: item prices 0, dealer discount gone",
  di.price === 0 && di.shipping_price === 0 && d.dealer_discount === undefined && d.total_price === 0)
assert("detail: configuration price null", (di.metadata as any).configurations[0][0].price === null)
assert("detail: drawing masked", !/\b(100|200)\b/.test(di.cart_item!.selected_sofa_combinations!))

console.log("cart / offer")
const cart: any = { id: 1, items: [{ id: 1, price: 99, selected_sofa_combinations: drawing }, { id: 2, price: 5, selected_sofa_combinations: null }] }
const c = stripCartPrices(cart)
assert("cart: prices null, drawing masked", c.items[0].price === null && c.items[1].price === null &&
  !/\b(100|200)\b/.test(c.items[0].selected_sofa_combinations!) && c.items[1].selected_sofa_combinations === null)
const o = stripOfferPrices({ context: {} as any, items: [{ totalNet: 700, rawSofaCombinations: drawing } as any] })
assert("offer: totalNet 0, drawing masked", o.items[0].totalNet === 0 && !/\b(100|200)\b/.test(o.items[0].rawSofaCombinations!))

if (failures) {
  console.log(`\n${failures} failure(s)`)
  process.exit(1)
}
console.log("\nAll cases passed")
