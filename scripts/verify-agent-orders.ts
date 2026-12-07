// Unit checks for "an acting session sees ALL its customers' orders" (owner
// decision 2026-12-06; docs/architecture/agent-all-orders.md):
//   - the v1 order reads are sent as the SESSION: no X-Acting-Customer-Id on
//     GET /me/orders, /me/orders/:id and the invoice PDF, whatever the acting
//     cookie says; the customer filter goes out as `customerId`;
//   - the list item adapter keeps the ordering customer (id, company name,
//     account code) for the Customer column;
//   - the filter value parsing and the column labels.
// No backend, no network: fetch is a stub.
// Run with: pnpm verify:agent-orders
// Exits 0 when every case passes, 1 otherwise.
const Module = require("module")
const nodePath = require("path")
const srcLib = nodePath.join(__dirname, "..", "src", "lib")
const originalResolve = Module._resolveFilename
Module._resolveFilename = function (request: string, ...rest: unknown[]) {
  const mapped = request.startsWith("@lib/") ? nodePath.join(srcLib, request.slice(5)) : request
  return originalResolve.call(this, mapped, ...rest)
}

import {
  mapV1OrderListItem,
  mapV1OrderPage,
  type V1OrderListItem,
} from "../src/lib/furnisystems-sdk/modules/customer/v1-adapter"
import {
  orderCustomerCode,
  orderCustomerName,
  parseOrdersCustomerId,
} from "../src/lib/util/orders-customers"
import { canActForCustomers } from "../src/lib/util/roles"

let failures = 0
// a promise that never settles would let node exit 0 half-way: fail instead
let finished = false
process.on("exit", (code) => {
  if (!finished && code === 0) {
    console.log("verify-agent-orders did not finish")
    process.exitCode = 1
  }
})
function assert(name: string, cond: boolean) {
  if (cond) console.log(`  PASS: ${name}`)
  else {
    failures++
    console.log(`  FAIL: ${name}`)
  }
}
const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

async function main() {
  console.log("Adapter: the ordering customer of a list row")
  const li = (purchasedBy: V1OrderListItem["purchasedBy"]): V1OrderListItem => ({
    id: "ck1", createdAt: "2026-12-01T10:00:00.000Z", status: "MANUFACTURING", type: "ORDER", code: "O-1", externalCode: null, number: 1,
    confirmedDeliveryDate: null, totalPrice: 10, totalPriceConfirmed: null, invoiceCode: null, hasInvoice: false,
    invoiceUrl: null, purchasedBy, login: null, subAccount: null, items: [],
  })
  const a = mapV1OrderListItem(li({ id: 20, name: "Jonas", companyName: "ACME UAB", accountCode: "C-20" }))
  assert("id, name, company name, account code", eq(a.purchased_by, { id: 20, name: "Jonas", company_name: "ACME UAB", account_code: "C-20" }))
  const b = mapV1OrderListItem(li({ id: 21, name: "Petras", accountCode: "C-21" }))
  assert("older backend without companyName -> null", b.purchased_by?.company_name === null && b.purchased_by?.id === 21)
  assert("no purchaser -> undefined", mapV1OrderListItem(li(null)).purchased_by === undefined)
  const page = mapV1OrderPage(
    { data: [li({ id: 20, name: "J", companyName: "A", accountCode: "C-20" }), li({ id: 30, name: "K", companyName: null, accountCode: "C-30" })], meta: { page: 1, pageSize: 10, totalCount: 2, totalPages: 1 } },
    10
  )
  assert("a page spans several customers", eq(page.orders.map((o) => o.purchased_by?.id), [20, 30]))

  console.log("Customer column labels")
  assert("company name first", orderCustomerName({ name: "Jonas", company_name: "ACME UAB" }) === "ACME UAB")
  assert("blank company -> name", orderCustomerName({ name: "Jonas", company_name: "  " }) === "Jonas")
  assert("nothing -> dash", orderCustomerName(undefined) === "-" && orderCustomerName({ name: "", company_name: null }) === "-")
  assert("code trimmed / empty", orderCustomerCode({ account_code: " C-20 " }) === "C-20" && orderCustomerCode(null) === "")

  console.log("Filter value (customerId query)")
  assert("valid id", parseOrdersCustomerId("42") === 42 && parseOrdersCustomerId(" 7 ") === 7)
  for (const bad of [null, undefined, "", "0", "-3", "1.5", "abc", "01", "12345678901", "99999999999"]) {
    assert(`rejected: ${JSON.stringify(bad)}`, parseOrdersCustomerId(bad as any) === undefined)
  }
  assert("upper bound", parseOrdersCustomerId("2147483647") === 2147483647 && parseOrdersCustomerId("2147483648") === undefined)

  console.log("Visibility: the Customer column + filter follow the acting capability")
  assert("agent / manager / admin", ["agent", "manager", "admin"].every((role) => canActForCustomers({ role })))
  assert("dealer roles do not", ["customer", "b2b_customer", "", null].every((role) => !canActForCustomers({ role })))
  assert("backend capability wins", !canActForCustomers({ role: "agent", can_act_for_customers: false }) && canActForCustomers({ role: "customer", can_act_for_customers: true }))

  console.log("Transport: order reads never send X-Acting-Customer-Id")
  process.env.NEXT_PUBLIC_BACKEND_REST_API = "http://backend.test/api/"
  const seen: Array<{ url: string; headers: Record<string, string> }> = []
  const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } })
  ;(globalThis as any).fetch = async (url: string, init: RequestInit) => {
    seen.push({ url: String(url), headers: (init.headers ?? {}) as Record<string, string> })
    if (String(url).includes("invoice.pdf")) return new Response("PDF", { status: 200, headers: { "content-type": "application/pdf" } })
    if (String(url).includes("/me/orders/")) return json({ id: "ck1" })
    return json({ data: [], meta: { page: 1, pageSize: 10, totalCount: 0, totalPages: 0 } })
  }
  // The SDK client index (default BFF headers) pulls in Next's runtime; the
  // headers are not what is checked here.
  // callable and constructible; every member is a no-op
  const inert: any = function () {
    return new Proxy({}, { get: () => () => undefined })
  }
  const clientIndex = require.resolve("../src/lib/furnisystems-sdk/client/index")
  require.cache[clientIndex] = {
    id: clientIndex,
    filename: clientIndex,
    loaded: true,
    // every other export (the GraphQL client the SDK singleton builds at
    // import time) is an inert stand-in: no GraphQL call is made here
    exports: new Proxy(
      // `then` stays undefined: the namespace is awaited (dynamic import)
      { __esModule: true, then: undefined, getBffHeadersIfAvailable: async () => ({}) } as Record<string, unknown>,
      {
        get: (target, key) =>
          key in target ? target[key as string] : inert,
      }
    ),
  } as any
  const { v1ListOrders, v1GetOrder } = await import("../src/lib/data/me-v1")
  await v1ListOrders("TOKEN", { page: 2, pageSize: 10, search: "abc", customerId: 20 })
  await v1ListOrders("TOKEN", { page: 1, pageSize: 10 })
  await v1GetOrder("TOKEN", "ck1")
  assert("3 calls", seen.length === 3)
  assert("no acting header on any order read", seen.every((c) => !Object.keys(c.headers).some((k) => k.toLowerCase() === "x-acting-customer-id")))
  assert("bearer sent", seen.every((c) => c.headers.Authorization === "Bearer TOKEN"))
  const u0 = new URL(seen[0].url)
  assert("list: customerId + page + search", u0.pathname === "/api/v1/me/orders" && u0.searchParams.get("customerId") === "20" && u0.searchParams.get("page") === "2" && u0.searchParams.get("search") === "abc")
  assert("list without filter: no customerId", !new URL(seen[1].url).searchParams.has("customerId"))
  assert("detail path", new URL(seen[2].url).pathname === "/api/v1/me/orders/ck1")

  // The invoice BFF (src/app/api/orders/[id]/invoice/route.ts) imports the
  // request-bound session helpers, so it is pinned at the source level: it
  // must use the session-only binary GET, which never sends the header.
  const fs = require("fs")
  const read = (rel: string) => fs.readFileSync(nodePath.join(__dirname, "..", rel), "utf8") as string
  const invoiceRoute = read("src/app/api/orders/[id]/invoice/route.ts")
  assert("invoice BFF uses v1SelfBinary, not the acting-scoped binary", /v1SelfBinary\(/.test(invoiceRoute) && !/v1ScopedBinary/.test(invoiceRoute))
  const bff = read("src/lib/data/v1-bff.ts")
  const self = bff.slice(bff.indexOf("export function v1SelfBinary"), bff.indexOf("export function v1SelfPost"))
  assert("v1SelfBinary sends actingCustomerId: null", /actingCustomerId: null/.test(self) && !/actingCustomerIdForV1/.test(self))
  const orders = read("src/lib/data/orders.ts")
  assert("orders data functions read no acting cookie", !/actingCustomerIdForV1|withActingRetry/.test(orders))

  console.log(failures === 0 ? "\nAll cases passed" : `\n${failures} case(s) FAILED`)
  finished = true
  process.exit(failures === 0 ? 0 : 1)
}

main().catch((error) => {
  console.log("verify-agent-orders crashed:", error)
  process.exit(1)
})
