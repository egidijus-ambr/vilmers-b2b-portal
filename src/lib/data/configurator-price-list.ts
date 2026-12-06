/**
 * Pure price-list decisions for the configurator data path (owner rule
 * 2026-12-06: a logged-in subject is priced on their own / group list only;
 * there is NO default-list fallback). Kept out of configurator.ts because a
 * "use server" file may only export async functions.
 */
import { getPrimaryPriceListId } from "../../configurator/lib/pricelist"

/** The slice of the v1 configurator response the decision needs. */
export type V1ConfiguratorPriceFields = {
  priceListId?: number | null
  /** Optional: older backends do not send it. */
  priceListMissing?: boolean
}

/**
 * - "missing": the buyer has no own / group list. Render WITHOUT prices and
 *   do NOT fall back to GraphQL (that path would price on the default list).
 * - "graphql": v1 answered a null list WITHOUT the flag (login without
 *   prices / older backend): the unchanged GraphQL path may still price it.
 * - "priced": use the v1 list.
 */
export function classifyV1ConfiguratorPrice(
  body: V1ConfiguratorPriceFields
): "missing" | "graphql" | "priced" {
  if (body.priceListMissing === true) return "missing"
  if (body.priceListId == null) return "graphql"
  return "priced"
}

/** List id sent to GraphQL when the buyer has none: matches no price rows. */
export const NO_PRICE_LIST_ID = 0

/** GraphQL path: own list, else group list, else "missing" (never the default). */
export function resolveGraphqlPriceList(
  customer: Parameters<typeof getPrimaryPriceListId>[0]
): { queryPriceListId: number; priceListId: number | null; priceListMissing: boolean } {
  const id = getPrimaryPriceListId(customer)
  return id == null
    ? { queryPriceListId: NO_PRICE_LIST_ID, priceListId: null, priceListMissing: true }
    : { queryPriceListId: id, priceListId: id, priceListMissing: false }
}

/**
 * Add-to-cart gate of the configurator. Managers / staff (showAllProducts =
 * the "show all products" permission) may add an unpriced line after a
 * confirmation; everyone else never (backend: 422 PRICE_LIST_MISSING).
 */
export function addToCartGate(p: {
  showAllProducts: boolean
  hasPriceProblem: boolean
  priceOverrideBlocked: boolean
  /** The non-relaxable "cannot price" checks of a regular customer. */
  unpriceable: boolean
}): "confirm-unpriced" | "blocked" | "proceed" {
  if (p.showAllProducts && p.hasPriceProblem) {
    return p.priceOverrideBlocked ? "blocked" : "confirm-unpriced"
  }
  return p.unpriceable ? "blocked" : "proceed"
}
