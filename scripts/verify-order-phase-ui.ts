// Verification for the Stage 3 dealer order phase UI (flag NEXT_PUBLIC_ORDER_PHASE_UI).
// No test runner in this repo; run with: pnpm verify:order-phase-ui
// (runs once with the flag unset and once with it "on"). Exits 0 when all pass.
import React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { getOn, parseOn } from "../src/lib/env"
import {
  erpChangeFields,
  parseErpChanges,
  parseOrderPhase,
  phaseFields,
} from "../src/lib/util/order-phase"
import {
  PHASE_LABEL_KEYS,
  PhaseBadgeView,
} from "../src/modules/account/components/phase-badge/view"
import {
  buildErpChangeRows,
  ErpChangesView,
  type ErpChangesFormat,
} from "../src/modules/account/components/erp-changes/view"
import { resolveBrandName } from "../src/lib/util/brand-name"
import { readFileSync } from "fs"
import { join } from "path"
import { stripOrderDetailPrices } from "../src/lib/util/strip-prices"
import {
  mapV1OrderDetail,
  mapV1OrderListItem,
} from "../src/lib/furnisystems-sdk/modules/customer/v1-adapter"

let failures = 0
function assert(name: string, cond: boolean) {
  if (cond) console.log(`  PASS: ${name}`)
  else {
    failures++
    console.log(`  FAIL: ${name}`)
  }
}

const ENV_ON = getOn("NEXT_PUBLIC_ORDER_PHASE_UI")
console.log(`flag in this run: ${ENV_ON ? "on" : "off"}`)

console.log("flag parsing: only the exact value `on` enables")
assert("on", parseOn("on") === true)
for (const v of [undefined, "", "true", "1", "ON", "off", "yes"])
  assert(`${JSON.stringify(v)} is off`, parseOn(v) === false)

console.log("parsers tolerate missing / garbage")
assert("known phase", parseOrderPhase("confirmed") === "confirmed")
assert("unknown phase", parseOrderPhase("shipped") === undefined)
assert("null phase", parseOrderPhase(null) === undefined)
assert("number phase", parseOrderPhase(3) === undefined)
assert("changes undefined", parseErpChanges(undefined).length === 0)
assert("changes object", parseErpChanges({}).length === 0)
const good = {
  field: "confirmedDeliveryDate",
  previous: "2026-12-01T00:00:00.000Z",
  new: "2026-12-10T00:00:00.000Z",
  at: "2026-12-02T10:00:00.000Z",
}
assert(
  "bad entries dropped, good kept",
  parseErpChanges([null, 1, { field: "x", at: good.at }, { ...good, at: "nope" }, good])
    .length === 1
)

console.log("field mappers: flag off adds nothing")
const phased = { phase: "received", erpChanges: [good] }
assert("off: no phase", Object.keys(phaseFields(phased, false)).length === 0)
assert("off: no changes", Object.keys(erpChangeFields(phased, false)).length === 0)
assert("on: phase", phaseFields(phased, true).phase === "received")
assert("on: changes", erpChangeFields(phased, true).erp_changes?.length === 1)
assert("on: absent phase -> no key", !("phase" in phaseFields({}, true)))
assert("on: empty changes -> no key", !("erp_changes" in erpChangeFields({ erpChanges: [] }, true)))

console.log("adapter (env flag of this run)")
const list: any = {
  id: "o1", createdAt: "2026-12-01T00:00:00.000Z", status: "MANUFACTURING",
  type: null, code: "C1", externalCode: null, number: 1, confirmedDeliveryDate: null,
  totalPrice: 10, totalPriceConfirmed: null, invoiceCode: null, hasInvoice: false,
  invoiceUrl: null, purchasedBy: null, subAccount: null,
}
const legacyList = mapV1OrderListItem(list) // older backend: neither field
assert("older backend: no phase key", !("phase" in legacyList))
const withPhase = mapV1OrderListItem({ ...list, phase: "confirmed" })
if (ENV_ON) assert("on: list phase mapped", withPhase.phase === "confirmed")
else
  assert(
    "off: list order identical to one without phase",
    JSON.stringify(withPhase) === JSON.stringify(legacyList)
  )
const detail: any = { ...list, items: [], erpChanges: [good] }
const mappedDetail = mapV1OrderDetail(detail)
const legacyDetail = mapV1OrderDetail({ ...detail, erpChanges: undefined })
assert("older backend detail: no erp_changes key", !("erp_changes" in legacyDetail))
if (ENV_ON) assert("on: detail erp_changes mapped", mappedDetail.erp_changes?.length === 1)
else
  assert(
    "off: detail identical to one without erpChanges",
    JSON.stringify(mappedDetail) === JSON.stringify(legacyDetail)
  )

console.log("phase badge view")
for (const p of ["sent", "received", "confirmed", "dispatched", "cancelled"] as const) {
  const html = renderToStaticMarkup(
    React.createElement(PhaseBadgeView, { phase: p, label: PHASE_LABEL_KEYS[p] })
  )
  assert(`${p} renders its label`, html.includes(`data-phase="${p}"`) && html.includes(PHASE_LABEL_KEYS[p]))
}

console.log("brand-neutral phase / erp copy")
assert("company name wins", resolveBrandName(" Dominari Ltd ", "vilmers") === "Dominari Ltd")
assert("falls back to theme", resolveBrandName(null, "dominari") === "Dominari")
assert("blank falls back", resolveBrandName("  ", "vilmers") === "Vilmers")
for (const lang of ["en", "de", "fr", "da", "lt"]) {
  const json = JSON.parse(
    readFileSync(join(__dirname, `../src/lib/i18n/locales/${lang}/account.json`), "utf8")
  )
  assert(`${lang}: phase-confirmed interpolates brand`, json["phase-confirmed"].includes("{{brand}}"))
  const keys = Object.keys(json).filter((k) => /^(phase|erp)-/.test(k))
  assert(
    `${lang}: no hardcoded brand in phase-*/erp-*`,
    keys.length > 0 && keys.every((k) => !/vilmers|dominari/i.test(json[k]))
  )
}

console.log("changes list view")
const format: ErpChangesFormat = {
  labels: {
    title: "Changes from the factory",
    notSet: "not set",
    fields: { status: "Status", totalPriceConfirmed: "Price", confirmedDeliveryDate: "Delivery" },
  },
  formatDate: (iso) => iso.slice(0, 10),
  formatPrice: (n) => `EUR ${n}`,
  formatStatus: (s) => `st:${s}`,
  canSeePrices: true,
}
const price = { field: "totalPriceConfirmed", previous: 100, new: 120, at: "2026-12-03T10:00:00.000Z" } as const
const status = { field: "status", previous: "AWAITING_CONFIRMATION", new: "MANUFACTURING", at: "2026-12-04T10:00:00.000Z" } as const
const firstDate = { ...good, previous: null } as any
const html = renderToStaticMarkup(
  React.createElement(ErpChangesView, { changes: [firstDate, price, status], format })
)
assert("title shown", html.includes("Changes from the factory"))
assert("price old -> new", html.includes("EUR 100") && html.includes("EUR 120") && html.includes("→"))
assert("status translated", html.includes("st:AWAITING_CONFIRMATION") && html.includes("st:MANUFACTURING"))
assert("date old -> new, null previous = not set", html.includes("not set") && html.includes("2026-12-10"))
assert("when shown", html.includes("2026-12-03") && html.includes("2026-12-04"))
assert("order kept (oldest first)", html.indexOf("2026-12-02") < html.indexOf("2026-12-03"))
assert("empty -> nothing", renderToStaticMarkup(React.createElement(ErpChangesView, { changes: [], format })) === "")
assert("undefined -> nothing", renderToStaticMarkup(React.createElement(ErpChangesView, { changes: undefined, format })) === "")
const hidden = renderToStaticMarkup(
  React.createElement(ErpChangesView, { changes: [price], format: { ...format, canSeePrices: false } })
)
assert("prices hidden: price-only history hides the section", hidden === "")
assert(
  "prices hidden: other rows stay, no amounts",
  (() => {
    const h = renderToStaticMarkup(
      React.createElement(ErpChangesView, { changes: [price, status], format: { ...format, canSeePrices: false } })
    )
    return h.includes("st:MANUFACTURING") && !h.includes("EUR")
  })()
)
assert("masked (null/null) price entry skipped", buildErpChangeRows([{ ...price, previous: null, new: null }], format).length === 0)

console.log("strip-prices")
const od: any = { ...legacyDetail, erp_changes: [parseErpChanges([price])[0], parseErpChanges([status])[0]] }
const stripped = stripOrderDetailPrices(od)
assert("price entries removed server-side", stripped.erp_changes?.length === 1 && stripped.erp_changes[0].field === "status")
assert("no erp_changes key added when absent", !("erp_changes" in stripOrderDetailPrices(legacyDetail)))

if (failures) {
  console.log(`\n${failures} FAILED`)
  process.exit(1)
}
console.log("\nall passed")
