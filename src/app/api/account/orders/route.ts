import { NextRequest, NextResponse } from "next/server"
import { getSessionCustomer } from "@lib/data/session-customer"
import { listOrdersWithPagination } from "@lib/data/orders"
import { sessionCanSeePrices } from "@lib/data/account-page"
import { stripOrdersPagePrices } from "@lib/util/strip-prices"
import { jsonError, PRIVATE_NO_STORE } from "@lib/data/v1-bff"

/**
 * Orders list page for the account tables' client-side paging / search.
 *
 * The first page of every table is rendered on the server (account page);
 * only the follow-up pages and the debounced search come here, as a plain GET
 * the browser can abort (AbortController) when the next keystroke / page
 * click supersedes it. This deliberately is NOT a server action: actions are
 * serialised in Next's router action queue and are discarded by any
 * navigation or router.refresh while pending, which left the UI spinning.
 *
 * Same data function as the server render (session, v1/GraphQL transport and
 * the acting-customer scope all resolve from the request cookies).
 */
export async function GET(request: NextRequest) {
  if (!(await getSessionCustomer())) return jsonError(401, "Unauthorized")

  const sp = request.nextUrl.searchParams
  const limit = Math.min(Math.max(parseInt(sp.get("limit") ?? "10", 10) || 10, 1), 50)
  const offset = Math.max(parseInt(sp.get("offset") ?? "0", 10) || 0, 0)
  const q = (sp.get("q") ?? "").slice(0, 200)

  const raw = await listOrdersWithPagination(limit, offset, q || undefined)
  // Amounts never leave the server for a prices-hidden login (GraphQL path).
  const result = (await sessionCanSeePrices()) ? raw : stripOrdersPagePrices(raw)
  return NextResponse.json(result, {
    headers: { "Cache-Control": PRIVATE_NO_STORE },
  })
}
