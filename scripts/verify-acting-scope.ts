// Verification of the effective-customer rule (src/lib/util/effective-customer.ts)
// and of the data the acting customer carries (src/lib/furnisystems-sdk/modules/customer/v1-adapter.ts).
// "An agent acting for customer X gets X's palettes / price list / components /
// discount, never the agent's own", client side. (Server side: the backend
// replaces the caller by the target for every /me and catalogue read; see
// furnisystems-backend test/integration/api/v1/actingScope.integration.test.ts.)
// No test runner in this repo; run with: pnpm verify:acting-scope
// Exits 0 when all cases pass, 1 otherwise.
import {
  isSlimActingRow,
  resolveEffectiveCustomer,
  shouldAdoptServerActing,
} from "../src/lib/util/effective-customer"
import {
  mapV1ManagedCustomer,
  mapV1MeToActingCustomer,
} from "../src/lib/furnisystems-sdk/modules/customer/v1-adapter"
import { ACTING_ROLES, canActForCustomers } from "../src/lib/util/roles"
import { orderPaletteIds } from "../src/lib/fabric-palettes/palette-order"

let failures = 0
function assert(name: string, cond: boolean) {
  if (cond) console.log(`  PASS: ${name}`)
  else {
    failures++
    console.log(`  FAIL: ${name}`)
  }
}

// An agent with NO palette, price list, components or discount of its own.
const agent = {
  id: 1,
  role: "agent",
  fabric_palettes: [] as { id: number }[],
  b2b_customer_discount: null as number | null,
}
const endCustomer = { id: 7, role: "customer", fabric_palettes: [{ id: 9 }] }

// The customer the agent picks, as GET /me + X-Acting-Customer-Id returns it.
const me = {
  id: 42,
  name: "Acme",
  surname: null,
  email: "a@acme.test",
  phone: null,
  role: "customer",
  companyName: "Acme Ltd",
  accountCode: "ACME",
  priceListId: 11,
  discount: 12.5,
  deliveryTerms: "EXW",
  tags: [],
  fabricPalettes: [{ id: 3 }, { id: 1 }],
  files: [],
  customerGroup: { name: "G", priceListId: 12, fabricPalettes: [{ id: 2 }] },
  features: null,
  account: null,
  companyAddress: null,
  managers: null,
  additionalComponents: [],
} as any
const full = mapV1MeToActingCustomer(me)
const slim = mapV1ManagedCustomer({
  id: 42,
  name: "Acme",
  surname: null,
  email: "a@acme.test",
  accountCode: "ACME",
  companyName: "Acme Ltd",
  customerGroupName: "G",
  role: "customer",
})

console.log("the acting customer carries the target's commercial data")
assert("palettes of the target", full.fabric_palettes?.length === 2)
assert("group palettes of the target", full.customer_group?.fabric_palettes?.length === 1)
{
  const eff = resolveEffectiveCustomer({ sessionCustomer: agent, actingCustomer: full }).customer as typeof full
  const ids = orderPaletteIds(eff.fabric_palettes, eff.customer_group?.fabric_palettes)
  assert("palette ids the configurator uses: the target's, direct id ASC then group", JSON.stringify(ids) === "[1,3,2]")
  const own = resolveEffectiveCustomer({ sessionCustomer: agent, actingCustomer: null }).customer as typeof agent
  assert("...while with nobody selected the agent's own (none)", orderPaletteIds(own.fabric_palettes, undefined).length === 0)
}
assert("price list of the target", full.price_listId === 11)
assert("discount of the target", full.b2b_customer_discount === 12.5)
assert("a hydrated row is not slim", !isSlimActingRow(full))
assert("a selector row is slim", isSlimActingRow(slim))
assert("a selector row carries no commercial data", slim.fabric_palettes === undefined && slim.b2b_customer_discount === undefined)

console.log("effective customer")
{
  const r = resolveEffectiveCustomer({ sessionCustomer: agent, actingCustomer: full })
  assert("agent acting: the acting customer", r.customer === full)
  assert("agent acting: isActing", r.isActing)
  assert("agent acting: not hydrating", !r.isHydrating)
  assert("agent acting: never the agent's own palettes", (r.customer as any).fabric_palettes.length === 2)
}
{
  const r = resolveEffectiveCustomer({ sessionCustomer: agent, actingCustomer: slim })
  assert("agent acting, row still slim: hydrating (never 'no palette')", r.isHydrating && r.isActing)
}
{
  const r = resolveEffectiveCustomer({ sessionCustomer: agent, actingCustomer: null })
  assert("agent, nobody selected: the agent's own scope", r.customer === agent && !r.isActing && !r.isHydrating)
}
{
  const r = resolveEffectiveCustomer({ sessionCustomer: endCustomer, actingCustomer: full })
  assert("end-customer: always itself (acting is ignored)", r.customer === endCustomer && !r.isActing)
}
{
  const r = resolveEffectiveCustomer({ sessionCustomer: { ...agent, role: "admin" }, actingCustomer: full })
  assert("admin acting: the acting customer", r.customer === full && r.isActing)
}
{
  const r = resolveEffectiveCustomer({ sessionCustomer: agent, actingCustomer: { ...full, id: 1 } })
  assert("acting as oneself: not acting", !r.isActing && !r.isHydrating)
}
{
  const r = resolveEffectiveCustomer({ sessionCustomer: null, actingCustomer: full })
  assert("guest: nobody", r.customer === null)
}

console.log("acting roles: the backend's ACTING_ROLES (agent, manager, admin), case-insensitive")
assert("the shared list", JSON.stringify([...ACTING_ROLES]) === '["agent","manager","admin"]')
for (const role of ["agent", "manager", "admin", "Manager", " MANAGER ", "Agent", "ADMIN"]) {
  assert(`role ${JSON.stringify(role)} may act`, canActForCustomers({ role }))
  const r = resolveEffectiveCustomer({ sessionCustomer: { ...agent, role }, actingCustomer: full })
  assert(`role ${JSON.stringify(role)}: effective customer is the acting one`, r.customer === full && r.isActing)
}
for (const role of ["customer", "b2b_customer", "", null, undefined]) {
  assert(`role ${JSON.stringify(role)} may not act`, !canActForCustomers({ role }))
}
assert("no customer may not act", !canActForCustomers(null))

console.log("adopting the server-resolved acting customer (after router.refresh)")
assert("slim -> hydrated, same customer: adopt", shouldAdoptServerActing(slim, full))
assert("hydrated -> hydrated: keep (no re-render)", !shouldAdoptServerActing(full, { ...full }))
assert("a different customer never overwrites a newer pick", !shouldAdoptServerActing({ ...slim, id: 43 }, full))
assert("an incoming slim row is never adopted", !shouldAdoptServerActing(slim, slim))
assert("nothing selected: nothing to adopt", !shouldAdoptServerActing(null, full) && !shouldAdoptServerActing(slim, null))

if (failures > 0) {
  console.log(`\n${failures} failure(s)`)
  process.exit(1)
}
console.log("\nall passed")
