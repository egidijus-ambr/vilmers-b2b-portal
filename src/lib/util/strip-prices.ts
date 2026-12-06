/**
 * Prices-hidden logins (`customer_account.is_prices_enabled === false`).
 *
 * Account pages are server-rendered, so every amount in a prop lands in the
 * HTML / RSC payload no matter what the client hides (useCanSeePrices). REST
 * v1 already serves such a login null amounts; the legacy GraphQL path
 * (legacy-only sessions, a v1 session that needs a refresh in a render) does
 * not know the flag and returns every amount. These functions are the
 * transport-agnostic backstop: the server pages and the orders route call
 * them before anything reaches a client component. On data v1 already masked
 * they are a no-op.
 *
 * Output follows the portal's own v1 mapping of a masked response (required
 * numbers 0, optional ones absent, drawing amounts null), so the views
 * behave the same on either transport.
 *
 * Only an explicit `false` hides prices (fail open, as useCanSeePrices).
 */
import type {
  Order,
  OrderDetail,
  OrderDetailItem,
} from "@lib/furnisystems-sdk/modules/customer/types"
import type { FurnisystemsCart } from "@lib/furnisystems-sdk/modules/cart/types"
import type { CartOfferData } from "@lib/furnisystems-sdk/modules/offer-pdf/types"

export function customerCanSeePrices(
  customer:
    | { customer_account?: { is_prices_enabled?: boolean | null } | null }
    | null
    | undefined
): boolean {
  return customer?.customer_account?.is_prices_enabled ?? true
}

// Mirrors furnisystems-backend src/utilities/drawingAmounts.ts.
const AMOUNT_KEYS = new Set(["price", "price_from", "extra_price", "base_price"])

function nullAmounts(value: unknown): boolean {
  let changed = false
  if (Array.isArray(value)) {
    for (const v of value) changed = nullAmounts(v) || changed
  } else if (value && typeof value === "object") {
    const o = value as Record<string, unknown>
    for (const key of Object.keys(o)) {
      if (AMOUNT_KEYS.has(key) && o[key] !== null && o[key] !== undefined) {
        o[key] = null
        changed = true
      } else {
        changed = nullAmounts(o[key]) || changed
      }
    }
  }
  return changed
}

/**
 * The configurator drawing (JSON array of sets of Konva nodes, each a JSON
 * string or an object) with every amount key nulled. A drawing without
 * amounts is returned unchanged; an unreadable one fails closed (null).
 */
export function maskDrawingAmounts(drawing: string | null | undefined): string | null {
  if (drawing == null) return null
  try {
    const outer = JSON.parse(drawing)
    if (!Array.isArray(outer)) return null
    let changed = false
    const sets = outer.map((set: unknown) =>
      (Array.isArray(set) ? set : []).map((raw: unknown) => {
        const node = typeof raw === "string" ? JSON.parse(raw) : raw
        changed = nullAmounts(node) || changed
        return { raw, node }
      })
    )
    if (!changed) return drawing
    return JSON.stringify(
      sets.map((set) =>
        set.map((e) => (typeof e.raw === "string" ? JSON.stringify(e.node) : e.node))
      )
    )
  } catch {
    return null
  }
}

/** A list order (also the base of a detail): totals and raw metadata removed. */
export function stripOrderPrices<
  T extends {
    total?: number
    total_price: number
    total_price_confirmed?: number
    metadata?: Record<string, any>
    erp_changed_fields?: string[]
  }
>(order: T): T {
  // "Price changed" is itself price information.
  const changed = order.erp_changed_fields?.filter(
    (f) => f !== "totalPriceConfirmed"
  )
  return {
    ...order,
    erp_changed_fields: changed?.length ? changed : undefined,
    total: undefined,
    total_price: 0,
    total_price_confirmed: undefined,
    // v1 never serves Order.metadata (GraphQL does: pricing_terms ...).
    metadata: {},
  }
}

/** A page of list orders (`orders` + paging fields, whatever else it carries). */
export function stripOrdersPagePrices<T extends { orders: Order[] }>(
  page: T
): T {
  return { ...page, orders: page.orders.map(stripOrderPrices) }
}

function stripOrderItemPrices(item: OrderDetailItem): OrderDetailItem {
  const configurations = (item.metadata as { configurations?: unknown } | undefined)
    ?.configurations
  const cartItem = item.cart_item
  return {
    ...item,
    price: 0,
    shipping_price: 0,
    // v1 narrows the item metadata to `configurations`, price nulled.
    metadata: Array.isArray(configurations)
      ? {
          configurations: configurations.map((set: unknown) =>
            Array.isArray(set)
              ? set.map((p) =>
                  p && typeof p === "object" ? { ...p, price: null } : p
                )
              : set
          ),
        }
      : {},
    cart_item: cartItem
      ? {
          ...cartItem,
          ...(cartItem.selected_sofa_combinations != null
            ? {
                selected_sofa_combinations:
                  maskDrawingAmounts(cartItem.selected_sofa_combinations) ?? undefined,
              }
            : {}),
        }
      : cartItem,
  }
}

export function stripOrderDetailPrices(order: OrderDetail): OrderDetail {
  return {
    ...stripOrderPrices(order),
    dealer_discount: undefined,
    order_items_detail: order.order_items_detail?.map(stripOrderItemPrices),
    // Stage 3 AX change history: only present with the phase UI flag on.
    ...(order.erp_changes
      ? {
          erp_changes: order.erp_changes.filter(
            (c) => c.field !== "totalPriceConfirmed"
          ),
        }
      : {}),
  }
}

export function stripCartPrices(cart: FurnisystemsCart): FurnisystemsCart {
  return {
    ...cart,
    items: cart.items.map((item) => ({
      ...item,
      price: null,
      selected_sofa_combinations:
        item.selected_sofa_combinations == null
          ? null
          : maskDrawingAmounts(item.selected_sofa_combinations),
    })),
  }
}

export function stripOfferPrices(offer: CartOfferData): CartOfferData {
  return {
    ...offer,
    items: offer.items.map((item) => ({
      ...item,
      totalNet: 0,
      rawSofaCombinations: maskDrawingAmounts(item.rawSofaCombinations),
    })),
  }
}
