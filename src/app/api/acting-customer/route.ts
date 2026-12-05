import { NextResponse } from "next/server"
import { getActingCustomerForSelector } from "@lib/data/customer-search"
import { jsonError, PRIVATE_NO_STORE } from "@lib/data/v1-bff"

/**
 * The hydrated acting customer (GET /me + X-Acting-Customer-Id) for the
 * ActingCustomerProvider, as a plain GET.
 *
 * A freshly picked selector row is slim (no palettes / price lists /
 * components / discount); the client needs the full row to show and price
 * with the picked customer. This used to be a server action, but actions are
 * serialised in Next's router action queue and are discarded by the
 * router.push / router.refresh a pick triggers, which left the row slim (the
 * configurator then reported "no fabric palette" for a customer that has
 * some). A route handler is not part of that queue.
 *
 * 200 { customer }  the acting customer, or null when none is selected;
 * 403               not available: the caller is not an agent / admin, or the
 *                   lookup failed (the client keeps its state and retries).
 */
export async function GET() {
  const res = await getActingCustomerForSelector()
  if (!res.ok) return jsonError(403, "Not available")
  return NextResponse.json(
    { customer: res.customer },
    { headers: { "Cache-Control": PRIVATE_NO_STORE } }
  )
}
