// Unit checks for the checkout on REST v1 (GET /me/addresses, POST /me/orders;
// backend 6f75c06) and the v1-only session rule:
//   - the order body builder (addressId vs an edited / new address, the
//     address name, what is never sent) and the delivery-date rule;
//   - the problem -> UI mapping (409 / 404 / 422 palette / 422 / 400 / 429 /
//     503 / lost answer) incl. a real problem+json through the v1 client and
//     paletteErrorMessage on it;
//   - the checkout transport choice (selectCheckoutTransport,
//     runCheckoutCall: v1 only, no GraphQL arm exists; a v1 401 / a
//     legacy-only login / a guest all fail closed) and the v1-only session
//     rule;
//   - the real request functions of src/lib/data/checkout-v1.ts (path,
//     method, body, X-Acting-Customer-Id, no retry).
// No backend, no network: fetch is a stub.
// Run with: pnpm verify:checkout-v1
//   (= node --conditions=react-server -r sucrase/register scripts/verify-checkout-v1.ts)
// Exits 0 when every case passes, 1 otherwise.

// `@lib/*` for src/lib/data/checkout-v1.ts (sucrase does not read tsconfig paths).
const Module = require("module")
const nodePath = require("path")
const srcLib = nodePath.join(__dirname, "..", "src", "lib")
const originalResolve = Module._resolveFilename
Module._resolveFilename = function (request: string, ...rest: unknown[]) {
  const mapped = request.startsWith("@lib/") ? nodePath.join(srcLib, request.slice(5)) : request
  return originalResolve.call(this, mapped, ...rest)
}

import {
  buildV1PlaceOrderBody,
  isSavedAddressUnchanged,
  mapPlaceOrderProblem,
  mapV1Addresses,
  toCalendarDay,
  v1DeliveryDate,
  type CheckoutAddress,
  type CheckoutAddressFields,
  type CheckoutOrderInput,
} from "../src/lib/furnisystems-sdk/modules/checkout/v1-adapter"
import { V1ProblemError, v1DataPost } from "../src/lib/furnisystems-sdk/client/v1-data"
import { toActionError } from "../src/lib/fabric-palettes/palette-error"
import { paletteErrorMessage } from "../src/lib/fabric-palettes/palette-error-message"
import {
  effectiveV1Status,
  hasLoggedInSession,
  selectCheckoutTransport,
  selectIdentityTransport,
} from "../src/lib/data/v1-transport-rule"

let failures = 0
function assert(name: string, cond: boolean) {
  if (cond) console.log(`  PASS: ${name}`)
  else {
    failures++
    console.log(`  FAIL: ${name}`)
  }
}
const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

type Seen = { url: string; method: string; headers: Record<string, string>; body: string | undefined }
function stubFetch(answer: (s: Seen) => Response, seen: Seen[]): typeof fetch {
  return (async (url: string, init: RequestInit) => {
    const s: Seen = {
      url: String(url),
      method: String(init.method),
      headers: { ...(init.headers as Record<string, string>) },
      body: init.body as string | undefined,
    }
    seen.push(s)
    return answer(s)
  }) as unknown as typeof fetch
}
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })

const saved: CheckoutAddress = {
  id: 77,
  address_1: "Gedimino pr. 1",
  address_2: null,
  city: "Vilnius",
  postal_code: "01103",
  country: "LT",
  state_region: null,
  description: "Showroom",
}
const formOf = (a: CheckoutAddress, extra: Partial<CheckoutAddressFields> = {}): CheckoutAddressFields => ({
  address_name: a.description ?? "",
  address_1: a.address_1,
  address_2: a.address_2 ?? "",
  city: a.city,
  postal_code: a.postal_code,
  country: a.country,
  state_region: a.state_region ?? "",
  ...extra,
})
const input = (extra: Partial<CheckoutOrderInput> = {}): CheckoutOrderInput => ({
  cartId: 12,
  locale: "en",
  orderType: "customer",
  deliveryDay: null,
  savedAddressId: null,
  address: formOf(saved),
  ...extra,
})
const FORBIDDEN_KEYS = [
  "order_items", "items", "price", "prices", "total_price", "totalPrice", "sub_total_price", "shopId", "hostname",
  "price_multiplier", "discount_applied", "b2b_customer_discount", "coupon", "payment_method", "paymentMethod",
]

async function main() {
  console.log("Addresses: GET /me/addresses -> picker shape")
  const mapped = mapV1Addresses({
    companyAddress: { id: 1, phone: "", additionalPhone: null, country: "LT", city: "Kaunas", postalCode: "1", stateRegion: null, address1: "HQ", address2: null, description: "HQ" },
    addresses: [
      { id: 77, phone: "+370", additionalPhone: null, country: "LT", city: "Vilnius", postalCode: "01103", stateRegion: null, address1: "Gedimino pr. 1", address2: null, description: "Showroom" },
      { id: 0, phone: "", additionalPhone: null, country: "LT", city: "x", postalCode: "x", stateRegion: null, address1: "bad id", address2: null, description: null },
    ],
  })
  assert("delivery addresses mapped to the GraphQL field names", eq(mapped, [saved]))
  assert("companyAddress is not offered (an addressId must be a delivery address)", !mapped.some((a) => a.id === 1))
  assert("no roles on the mapped address", !("roles" in mapped[0]))
  assert("null / missing body -> []", eq(mapV1Addresses(null), []) && eq(mapV1Addresses({ companyAddress: null, addresses: null as never }), []))

  console.log("Order body: addressId vs address")
  assert("untouched saved address -> unchanged", isSavedAddressUnchanged(saved, formOf(saved)))
  assert("null == '' and trimmed", isSavedAddressUnchanged(saved, formOf(saved, { address_2: "  ", city: " Vilnius " })))
  assert("renamed only -> still unchanged (name is not a postal field)", isSavedAddressUnchanged(saved, formOf(saved, { address_name: "New name" })))
  assert("edited city -> changed", !isSavedAddressUnchanged(saved, formOf(saved, { city: "Kaunas" })))
  assert("no saved address -> changed", !isSavedAddressUnchanged(null, formOf(saved)))

  const byId = buildV1PlaceOrderBody(input({ savedAddressId: 77 }))
  assert("saved address -> addressId + addressName, no address",
    byId.ok && eq(byId.body, { cartId: 12, locale: "en", orderType: "customer", addressId: 77, addressName: "Showroom" }))
  const byIdNoName = buildV1PlaceOrderBody(input({ savedAddressId: 77, address: formOf(saved, { address_name: "" }) }))
  assert("saved address without a name -> addressId only (backend defaults it)",
    byIdNoName.ok && byIdNoName.body.addressId === 77 && !("addressName" in byIdNoName.body))
  const edited = buildV1PlaceOrderBody(input({ savedAddressId: null, address: formOf(saved, { city: "Kaunas", state_region: "Kauno" }) }))
  assert("edited address -> address + addressName, no addressId",
    edited.ok && !("addressId" in edited.body) &&
      eq(edited.body.address, { address1: "Gedimino pr. 1", city: "Kaunas", postalCode: "01103", country: "LT", stateRegion: "Kauno" }) &&
      edited.body.addressName === "Showroom")
  const noDesc = buildV1PlaceOrderBody(input({ address: formOf({ ...saved, description: null }, { city: "Kaunas" }) }))
  assert("edited address with no name -> addressName falls back to address line 1 (never '')",
    noDesc.ok && noDesc.body.addressName === "Gedimino pr. 1")
  const fresh = buildV1PlaceOrderBody(input({
    address: { address_name: " Site B ", address_1: " Laisvės al. 2 ", address_2: "apt 3", city: "Kaunas", postal_code: "44001", country: "LT", state_region: "" },
  }))
  assert("new address: trimmed, optional fields only when set",
    fresh.ok && eq(fresh.body.address, { address1: "Laisvės al. 2", city: "Kaunas", postalCode: "44001", country: "LT", address2: "apt 3" }) &&
      fresh.body.addressName === "Site B")
  assert("exactly one of addressId / address in every ok body",
    [byId, byIdNoName, edited, noDesc, fresh].every((r) => r.ok && ("addressId" in r.body) !== ("address" in r.body)))
  assert("never items / prices / totals / shop / hostname / multiplier / discount / coupon / payment method",
    [byId, edited, fresh].every((r) => r.ok && FORBIDDEN_KEYS.every((k) => !(k in r.body))))
  assert("missing required address field -> not sent", eq(buildV1PlaceOrderBody(input({ address: formOf(saved, { postal_code: " " }) })), { ok: false, reason: "address" }))
  assert("bad cart id -> not sent", eq(buildV1PlaceOrderBody(input({ cartId: 0 })), { ok: false, reason: "cart" }) &&
    eq(buildV1PlaceOrderBody(input({ cartId: 1.5 })), { ok: false, reason: "cart" }))
  assert("unknown order type -> not sent", eq(buildV1PlaceOrderBody(input({ orderType: "" })), { ok: false, reason: "order-type" }))
  assert("order types expo / customer / stock pass", ["expo", "customer", "stock"].every((t) => buildV1PlaceOrderBody(input({ orderType: t })).ok))
  assert("locale lower-cased", (buildV1PlaceOrderBody(input({ locale: "DE" })) as any).body.locale === "de")

  console.log("Delivery date: the chosen calendar day survives")
  // 15 December picked in the browser = local midnight (e.g. 2026-12-14T22:00Z in Vilnius).
  const picked = new Date(2026, 11, 15)
  assert("toCalendarDay uses the browser's calendar", toCalendarDay(picked) === "2026-12-15")
  assert("v1 sends 12:00 UTC of that day", v1DeliveryDate("2026-12-15") === "2026-12-15T12:00:00.000Z")
  const ax = (iso: string) => new Date(iso).toISOString().split("T")[0] // backend src/integration/utils.ts dateFormatter
  assert("the ERP's UTC date is the chosen day", ax(v1DeliveryDate(toCalendarDay(picked))!) === "2026-12-15")
  const vilniusMidnight = "2026-12-14T22:00:00.000Z"
  assert("(the old GraphQL value gave the previous day in AX)", ax(vilniusMidnight) === "2026-12-14")
  assert("noon UTC is the same calendar day from UTC-11 to UTC+11", (() => {
    const t = Date.parse(v1DeliveryDate("2026-12-15")!)
    return [-11, -5, 0, 2, 11].every((h) => new Date(t + h * 3600_000).toISOString().startsWith("2026-12-15"))
  })())
  const body = buildV1PlaceOrderBody(input({ deliveryDay: "2026-12-15" }))
  assert("body carries preferredDeliveryDate", body.ok && body.body.preferredDeliveryDate === "2026-12-15T12:00:00.000Z")
  assert("no date -> field omitted (server: now)", (() => { const b = buildV1PlaceOrderBody(input()); return b.ok && !("preferredDeliveryDate" in b.body) })())
  assert("invalid days rejected", [null, "", "2026-02-30", "2026-13-01", "15.12.2026", "2026-12-15T00:00:00Z"].every((d) => v1DeliveryDate(d as any) === null))
  assert("leap day accepted", v1DeliveryDate("2028-02-29") === "2028-02-29T12:00:00.000Z")
  assert("ISO with Z satisfies the backend's datetime({offset:true})", /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v1DeliveryDate("2026-12-15")!))

  console.log("Errors: problem -> what the form does")
  const m = (status: number, code?: string, detail?: string, items?: any[]) => mapPlaceOrderProblem({ status, code, detail, items })
  assert("409 -> cart-changed, detail shown, cart reloaded", eq(m(409, "CONFLICT", "Out of stock: SOFA-1"), { kind: "cart-changed", message: "Out of stock: SOFA-1", code: "CONFLICT", reloadCart: true }))
  assert("404 -> cart-gone, cart reloaded", m(404, "NOT_FOUND").kind === "cart-gone" && m(404).reloadCart)
  assert("422 other -> unprocessable with detail, no reload", eq(m(422, "UNPROCESSABLE", "The cart is empty"), { kind: "unprocessable", message: "The cart is empty", code: "UNPROCESSABLE", reloadCart: false }))
  const inv = m(422, "CART_LINE_INVALID", "d", [{ index: 0, combinationIndex: null, cartItemId: 501, cartItemFabricId: 9, fabricId: null, fabricCode: "F-1", fabricGroupId: 3, reason: "FABRIC_COLOUR_MISSING" }])
  assert("422 CART_LINE_INVALID -> lines-invalid with the items (cartItemId kept), no reload",
    inv.kind === "lines-invalid" && inv.items?.[0].cartItemId === 501 && !inv.reloadCart)
  let linesProblem: V1ProblemError | null = null
  try {
    await v1DataPost({ restApiUrl: "http://b/api", fetch: stubFetch(() => json(422, {
      status: 422, code: "CART_LINE_INVALID", detail: "d",
      items: [{ index: 0, combinationIndex: null, cartItemId: 501, cartItemFabricId: 9, fabricId: 1, fabricCode: "F-1", fabricGroupId: 3, reason: "PRODUCT_HIDDEN" }],
    }), []), bffHeaders: async () => ({}) }, { path: "/me/orders", body: {}, bearer: "T" })
  } catch (e) { linesProblem = e as V1ProblemError }
  assert("real 422 CART_LINE_INVALID problem+json keeps cartItemId / cartItemFabricId through the v1 client",
    linesProblem?.items[0]?.cartItemId === 501 && linesProblem?.items[0]?.cartItemFabricId === 9 && mapPlaceOrderProblem(linesProblem!).kind === "lines-invalid")
  assert("400 -> invalid", m(400, "VALIDATION_FAILED").kind === "invalid")
  assert("429 / 503 / 403 -> generic failed, no reload", ["failed"].includes(m(429).kind) && m(503).kind === "failed" && m(403).kind === "failed" && !m(503).reloadCart)
  assert("no answer (0) / 500 / 502 / 504 -> unconfirmed + reload (no retry)", [0, 500, 502, 504].every((s) => m(s).kind === "unconfirmed" && m(s).reloadCart))

  const deps = (stub: typeof globalThis.fetch) => ({ restApiUrl: "http://b/api", fetch: stub, bffHeaders: async () => ({}) })
  let problem: V1ProblemError | null = null
  try {
    await v1DataPost(deps(stubFetch(() => json(422, {
      status: 422, code: "FABRIC_NOT_IN_PALETTE", detail: "Fabric not in palette",
      items: [{ index: 1, combinationIndex: 0, fabricId: 32, fabricCode: "F-2", fabricGroupId: 42, reason: "COLOR_NOT_IN_PALETTE" }],
    }), [])), { path: "/me/orders", body: {}, bearer: "T" })
  } catch (e) { problem = e as V1ProblemError }
  const pal = mapPlaceOrderProblem(problem!)
  assert("422 FABRIC_NOT_IN_PALETTE (real problem+json) -> palette with the same items", pal.kind === "palette" && pal.code === "FABRIC_NOT_IN_PALETTE" && pal.items?.[0].fabricCode === "F-2")
  const t = (key: string, o?: Record<string, any>) => `${key}${o?.codes ? `:${o.codes}` : ""}`
  assert("paletteErrorMessage keeps working on it", paletteErrorMessage(t, pal.code, pal.items as any) === "fabric-not-in-palette:F-2")
  const gql = toActionError({ graphQLErrors: [{ message: "x", extensions: { code: "FABRIC_NOT_IN_PALETTE", items: [{ index: 1, fabricCode: "F-2", reason: "R" }] } }] }, "F")
  assert("same message as the GraphQL error of the legacy path", paletteErrorMessage(t, gql.code, gql.items) === paletteErrorMessage(t, pal.code, pal.items as any))

  console.log("Transport: checkout")
  assert("v1 identity + bearer -> v1", selectCheckoutTransport("v1", true) === "v1")
  assert("legacy-only login -> no-session (no GraphQL fallback)", selectCheckoutTransport("graphql", false) === "no-session")
  assert("v1 identity without a usable token -> no-session", selectCheckoutTransport("v1", false) === "no-session")
  assert("guest -> no-session", selectCheckoutTransport("guest", false) === "no-session")

  process.env.NEXT_PUBLIC_BACKEND_REST_API = "http://b/api"
  const co = require("../src/lib/data/checkout-v1") as typeof import("../src/lib/data/checkout-v1")
  const trace: string[] = []
  const calls = (v1: () => Promise<string>) => ({
    v1: async (bearer: string) => { trace.push(`v1:${bearer}`); return v1() },
    noSession: () => { trace.push("none"); return "none" },
  })
  const ok = async () => "v1"
  const un = async (): Promise<string> => { throw new V1ProblemError({ status: 401, code: "UNAUTHENTICATED" }) }
  trace.length = 0
  assert("run: v1 session -> v1 only", (await co.runCheckoutCall({ identity: "v1", bearer: "B" }, calls(ok))) === "v1" && eq(trace, ["v1:B"]))
  trace.length = 0
  assert("run: v1 401 (expired / revoked token) -> no-session, fails closed, no retry", (await co.runCheckoutCall({ identity: "v1", bearer: "B" }, calls(un))) === "none" && eq(trace, ["v1:B", "none"]))
  trace.length = 0
  let thrown: unknown = null
  try {
    await co.runCheckoutCall({ identity: "v1", bearer: "B" }, calls(async () => { throw new V1ProblemError({ status: 409, code: "CONFLICT" }) }))
  } catch (e) { thrown = e }
  assert("run: other v1 failures are thrown (no retry)", (thrown as V1ProblemError)?.status === 409 && eq(trace, ["v1:B"]))
  trace.length = 0
  assert("run: legacy-only login -> nothing sent, no v1 call", (await co.runCheckoutCall({ identity: "graphql", bearer: null }, calls(ok))) === "none" && eq(trace, ["none"]))
  trace.length = 0
  assert("run: guest -> nothing sent", (await co.runCheckoutCall({ identity: "guest", bearer: null }, calls(ok))) === "none" && eq(trace, ["none"]))

  console.log("v1-only session rule (impersonation without a legacy token)")
  const status = effectiveV1Status("ok", false)
  assert("v1 cookies without _furni_jwt keep 'ok'", status === "ok")
  assert("identity v1 (not guest)", selectIdentityTransport(status, false) === "v1")
  assert("checkout v1", selectCheckoutTransport(selectIdentityTransport(status, false), true) === "v1")
  assert("logged in for the private-page gates", hasLoggedInSession(true, false))
  assert("true guest unchanged", selectIdentityTransport(effectiveV1Status("anonymous", false), false) === "guest" && !hasLoggedInSession(false, false))

  console.log("checkout-v1 request functions: scoped, never retried")
  const realFetch = globalThis.fetch
  const seen: Seen[] = []
  let answer: (s: Seen) => Response = () => json(200, {})
  globalThis.fetch = stubFetch((s) => answer(s), seen)
  try {
    answer = () => json(200, { companyAddress: null, addresses: [{ id: 77, phone: "", additionalPhone: null, country: "LT", city: "Vilnius", postalCode: "01103", stateRegion: null, address1: "Gedimino pr. 1", address2: null, description: "Showroom" }] })
    const list = await co.v1GetCheckoutAddresses({ bearer: "T", actingCustomerId: 42 })
    assert("addresses: GET /me/addresses with bearer + acting header", seen[0].method === "GET" && seen[0].url === "http://b/api/v1/me/addresses" &&
      seen[0].headers.Authorization === "Bearer T" && seen[0].headers["X-Acting-Customer-Id"] === "42" && eq(list, [saved]))
    seen.length = 0
    await co.v1GetCheckoutAddresses({ bearer: "T", actingCustomerId: null })
    assert("addresses: own customer -> no acting header", !("X-Acting-Customer-Id" in seen[0].headers))

    seen.length = 0
    answer = () => json(404, { status: 404, code: "NOT_FOUND", detail: "Customer not found" })
    let refused: V1ProblemError | null = null
    try { await co.v1GetCheckoutAddresses({ bearer: "T", actingCustomerId: 99 }) } catch (e) { refused = e as V1ProblemError }
    assert("addresses: out-of-scope acting 404 -> thrown, ONE call (never the caller's own list)", refused?.status === 404 && seen.length === 1)

    seen.length = 0
    const placed = {
      id: "ckorder1", number: 5, code: "W-5", status: "AWAITING_SINCHRONIZATION", type: "customer", locale: "en", createdAt: "2026-11-28T10:00:00.000Z",
      preferredDeliveryDate: "2026-12-15T12:00:00.000Z", subTotalPrice: null, discountApplied: null, totalShippingPrice: null, totalPriceWithoutVat: null, totalPrice: null,
      itemCount: 2, replayed: false,
    }
    answer = () => json(201, placed)
    const orderBody = (buildV1PlaceOrderBody(input({ savedAddressId: 77, deliveryDay: "2026-12-15" })) as any).body
    const order = await co.v1PlaceOrder({ bearer: "T", actingCustomerId: 42 }, orderBody)
    assert("order: POST /me/orders, JSON body as built, acting header", seen[0].method === "POST" && seen[0].url === "http://b/api/v1/me/orders" &&
      seen[0].headers["Content-Type"] === "application/json" && seen[0].headers["X-Acting-Customer-Id"] === "42" &&
      eq(JSON.parse(seen[0].body!), { cartId: 12, locale: "en", orderType: "customer", preferredDeliveryDate: "2026-12-15T12:00:00.000Z", addressId: 77, addressName: "Showroom" }))
    assert("order: 201 answer passed through (null totals for prices-disabled)", order.id === "ckorder1" && order.totalPrice === null && order.replayed === false)
    seen.length = 0
    answer = () => json(200, { ...placed, replayed: true })
    assert("order: 200 replay -> replayed true", (await co.v1PlaceOrder({ bearer: "T", actingCustomerId: null }, orderBody)).replayed === true)

    seen.length = 0
    answer = () => json(409, { status: 409, code: "CONFLICT", detail: "The cart changed" })
    let conflict: V1ProblemError | null = null
    try { await co.v1PlaceOrder({ bearer: "T", actingCustomerId: 42 }, orderBody) } catch (e) { conflict = e as V1ProblemError }
    assert("order: 409 thrown once, not retried", conflict?.status === 409 && seen.length === 1 && mapPlaceOrderProblem(conflict!).message === "The cart changed")
    seen.length = 0
    globalThis.fetch = (async () => { seen.push({} as Seen); throw new TypeError("fetch failed") }) as unknown as typeof fetch
    let lost: V1ProblemError | null = null
    try { await co.v1PlaceOrder({ bearer: "T", actingCustomerId: 42 }, orderBody) } catch (e) { lost = e as V1ProblemError }
    assert("order: network failure -> status 0, ONE attempt, unconfirmed", lost?.status === 0 && seen.length === 1 && mapPlaceOrderProblem(lost!).kind === "unconfirmed")
  } finally {
    globalThis.fetch = realFetch
  }

  console.log(failures === 0 ? "\nAll cases passed" : `\n${failures} case(s) FAILED`)
  process.exit(failures === 0 ? 0 : 1)
}

main().catch((error) => {
  console.log("verify-checkout-v1 crashed:", error)
  process.exit(1)
})
