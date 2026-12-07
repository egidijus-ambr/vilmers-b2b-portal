/**
 * REST v1 checkout (GET /me/addresses, POST /me/orders; backend 6f75c06) ->
 * the portal's checkout types, plus the pure pieces of the order request:
 * the body builder, the delivery-date rule and the problem -> UI mapping.
 *
 * Contract: furnisystems-backend docs/api/openapi.v1.json
 *   getMeAddresses (MeAddresses / Address), placeMeOrder (body:
 *   src/api/v1/modules/me/orderRoutes.ts PlaceOrderBodySchema; answer:
 *   MePlacedOrder). Hand-written from the contract like the other
 *   v1-adapter modules (the portal has no OpenAPI code generator).
 *
 * The server builds the order from the cart: no items, prices, totals,
 * shop, hostname, multiplier, discount, coupon or payment method are ever
 * part of the body.
 *
 * Pure, no imports with side effects, safe in client components (the
 * checkout form uses isSavedAddressUnchanged / toCalendarDay) and in
 * scripts/verify-checkout-v1.ts.
 */

// ---- addresses ---------------------------------------------------------------

/** GET /me/addresses `Address` (never `roles` / `remote_id`: staff only). */
export interface V1MeAddress {
  id: number
  phone: string
  additionalPhone: string | null
  country: string
  city: string
  postalCode: string
  stateRegion: string | null
  address1: string
  address2: string | null
  description: string | null
}

export interface V1MeAddresses {
  /** Not offered in the picker: an order's addressId must be a delivery address (else 422). */
  companyAddress: V1MeAddress | null
  addresses: V1MeAddress[]
}

/** What the address picker / delivery form use (the GraphQL field names). */
export interface CheckoutAddress {
  id: number
  address_1: string
  address_2: string | null
  city: string
  postal_code: string
  country: string
  state_region: string | null
  description: string | null
}

export function mapV1Addresses(body: V1MeAddresses | null | undefined): CheckoutAddress[] {
  const list = Array.isArray(body?.addresses) ? body!.addresses : []
  return list
    .filter((a) => a && Number.isInteger(a.id) && a.id > 0)
    .map((a) => ({
      id: a.id,
      address_1: a.address1 ?? "",
      address_2: a.address2 ?? null,
      city: a.city ?? "",
      postal_code: a.postalCode ?? "",
      country: a.country ?? "",
      state_region: a.stateRegion ?? null,
      description: a.description ?? null,
    }))
}

/** The delivery form's values (same keys as AddressFormData). */
export interface CheckoutAddressFields {
  address_name: string
  address_1: string
  address_2: string
  city: string
  postal_code: string
  country: string
  state_region: string
}

const norm = (v: string | null | undefined) => (v ?? "").trim()

/**
 * True when the form still holds exactly the picked saved address (the six
 * postal fields, null == "" and trimmed). The address NAME is not part of
 * it: a renamed but otherwise untouched address is still sent as
 * `addressId` (+ `addressName`), which the backend accepts.
 */
export function isSavedAddressUnchanged(
  saved: CheckoutAddress | null | undefined,
  form: Partial<CheckoutAddressFields> | null | undefined
): boolean {
  if (!saved || !form) return false
  return (
    norm(saved.address_1) === norm(form.address_1) &&
    norm(saved.address_2) === norm(form.address_2) &&
    norm(saved.city) === norm(form.city) &&
    norm(saved.postal_code) === norm(form.postal_code) &&
    norm(saved.country) === norm(form.country) &&
    norm(saved.state_region) === norm(form.state_region)
  )
}

// ---- delivery date -------------------------------------------------------------

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/

/** The picked day in the BROWSER's calendar ("YYYY-MM-DD"), from local components. */
export function toCalendarDay(date: Date | null | undefined): string | null {
  if (!date || Number.isNaN(date.getTime())) return null
  const p = (n: number) => String(n).padStart(2, "0")
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`
}

/**
 * The calendar day as the v1 `preferredDeliveryDate`: 12:00 UTC of that day.
 * The ERP hand-off takes the UTC date (furnisystems-backend
 * src/integration/utils.ts dateFormatter = toISOString().split("T")[0]), so
 * any time on the day in UTC gives the chosen day in AX; noon (not
 * midnight) also keeps the same calendar day wherever the order is later
 * shown in a local time zone between UTC-11 and UTC+11. The GraphQL path
 * still sends the browser's local midnight (unchanged; the old bug).
 * Returns null for anything that is not a real calendar day.
 */
export function v1DeliveryDate(day: string | null | undefined): string | null {
  if (!day) return null
  const m = DAY.exec(day)
  if (!m) return null
  const y = Number(m[1])
  const mo = Number(m[2])
  const d = Number(m[3])
  const t = new Date(Date.UTC(y, mo - 1, d, 12, 0, 0, 0))
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== mo - 1 || t.getUTCDate() !== d) {
    return null
  }
  return t.toISOString()
}

// ---- the order body ----------------------------------------------------------

export const CHECKOUT_ORDER_TYPES = ["expo", "customer", "stock"] as const
export type CheckoutOrderType = (typeof CHECKOUT_ORDER_TYPES)[number]

/** What the checkout form sends to the place-order server action (v1 path). */
export interface CheckoutOrderInput {
  cartId: number
  locale: string
  orderType: string
  /** "YYYY-MM-DD" in the browser's calendar (toCalendarDay), or null. */
  deliveryDay: string | null
  /** Set only when the picked saved address was NOT edited (isSavedAddressUnchanged). */
  savedAddressId: number | null
  address: CheckoutAddressFields
}

export interface V1NewOrderAddress {
  address1: string
  address2?: string
  city: string
  postalCode: string
  country: string
  stateRegion?: string
}

export interface V1PlaceOrderBody {
  cartId: number
  locale: string
  orderType: CheckoutOrderType
  preferredDeliveryDate?: string | null
  addressId?: number
  address?: V1NewOrderAddress
  addressName?: string
}

/** The backend body limits (PlaceOrderBodySchema / NewOrderAddressSchema). */
const MAX = { long: 255, short: 64 }

export type BuildOrderBodyResult =
  | { ok: true; body: V1PlaceOrderBody }
  /** Never sent: the input cannot make a valid body (400 would follow). */
  | { ok: false; reason: "cart" | "order-type" | "address" }

const isPositiveInt = (v: unknown): v is number =>
  typeof v === "number" && Number.isInteger(v) && v > 0 && v <= 2147483647

export function buildV1PlaceOrderBody(input: CheckoutOrderInput): BuildOrderBodyResult {
  if (!isPositiveInt(input?.cartId)) return { ok: false, reason: "cart" }
  if (!(CHECKOUT_ORDER_TYPES as readonly string[]).includes(input.orderType)) {
    return { ok: false, reason: "order-type" }
  }
  const body: V1PlaceOrderBody = {
    cartId: input.cartId,
    locale: (input.locale || "en").toLowerCase(),
    orderType: input.orderType as CheckoutOrderType,
  }
  const date = v1DeliveryDate(input.deliveryDay)
  if (date) body.preferredDeliveryDate = date

  const f = input.address ?? ({} as CheckoutAddressFields)
  const name = norm(f.address_name).slice(0, MAX.long)

  if (isPositiveInt(input.savedAddressId)) {
    body.addressId = input.savedAddressId
    // Optional with addressId (the backend defaults it to the description).
    if (name) body.addressName = name
    return { ok: true, body }
  }

  const address1 = norm(f.address_1)
  const city = norm(f.city)
  const postalCode = norm(f.postal_code)
  const country = norm(f.country)
  if (
    !address1 || !city || !postalCode || !country ||
    address1.length > MAX.long || city.length > MAX.long ||
    postalCode.length > MAX.short || country.length > MAX.short
  ) {
    return { ok: false, reason: "address" }
  }
  const address: V1NewOrderAddress = { address1, city, postalCode, country }
  const address2 = norm(f.address_2)
  if (address2) address.address2 = address2.slice(0, MAX.long)
  const stateRegion = norm(f.state_region)
  if (stateRegion) address.stateRegion = stateRegion.slice(0, MAX.long)
  body.address = address
  // Required with `address`: an edited saved address may have had no
  // description (empty name) -> the first line, as the picker shows it.
  body.addressName = name || address1.slice(0, MAX.long)
  return { ok: true, body }
}

// ---- the answer ----------------------------------------------------------------

/** MePlacedOrder (201 new, 200 `replayed: true`); totals null without prices. */
export interface V1PlacedOrder {
  id: string
  number: number
  code: string | null
  status: string
  type: string | null
  locale: string
  createdAt: string
  preferredDeliveryDate: string | null
  subTotalPrice: number | null
  discountApplied: number | null
  totalShippingPrice: number | null
  totalPriceWithoutVat: number | null
  totalPrice: number | null
  itemCount: number
  replayed: boolean
}

// ---- failures -> what the form does --------------------------------------------

export type CheckoutFailureKind =
  /** 409: cart changed / out of stock. Show `message` (detail), reload the cart. */
  | "cart-changed"
  /** 404: the cart is gone / not this customer's. Reload the cart. */
  | "cart-gone"
  /** 422 FABRIC_NOT_IN_PALETTE: paletteErrorMessage(code, items). */
  | "palette"
  /** 422 CART_LINE_INVALID: block issues per cart line (items[].cartItemId); back to the cart. */
  | "lines-invalid"
  /** Other 422 (empty cart, no account code, address not the customer's ...): show `message`. */
  | "unprocessable"
  /** 400: the body was refused (should not happen: the builder validates). */
  | "invalid"
  /** 401, or no usable v1 session at all: sign in again. */
  | "session"
  /** 403 / 429 / 503: generic "failed, try again". Nothing was written. */
  | "failed"
  /**
   * No answer (network / timeout) or a 5xx other than 503: the order MAY
   * exist. No automatic retry; the cart is reloaded (empty = it went
   * through) and a manual retry of the same cart is safe: the server
   * answers the order that cart already placed (200, replayed).
   */
  | "unconfirmed"

export interface CheckoutFailure {
  kind: CheckoutFailureKind
  /** Backend-written `detail` (409 / 422), when sent. Never the raw Error message. */
  message?: string
  code?: string
  items?: {
    index: number
    combinationIndex: number | null
    fabricId: number | null
    fabricCode: string | null
    fabricGroupId: number | null
    reason: string
    /** CART_LINE_INVALID only. */
    cartItemId?: number | null
    cartItemFabricId?: number | null
  }[]
  /** The form should reload the cart (refreshCart). */
  reloadCart: boolean
}

/** The V1ProblemError fields the mapper reads (structural: client-safe). */
export interface ProblemLike {
  status: number
  code?: string | null
  detail?: string | null
  items?: CheckoutFailure["items"] | null
}

export function mapPlaceOrderProblem(p: ProblemLike): CheckoutFailure {
  const detail = typeof p.detail === "string" && p.detail ? p.detail : undefined
  const code = typeof p.code === "string" && p.code ? p.code : undefined
  switch (true) {
    case p.status === 409:
      return { kind: "cart-changed", message: detail, code, reloadCart: true }
    case p.status === 404:
      return { kind: "cart-gone", code, reloadCart: true }
    case p.status === 422 && code === "FABRIC_NOT_IN_PALETTE":
      return { kind: "palette", code, items: p.items ?? [], reloadCart: false }
    case p.status === 422 && code === "CART_LINE_INVALID":
      return { kind: "lines-invalid", code, items: p.items ?? [], reloadCart: false }
    case p.status === 422:
      return { kind: "unprocessable", message: detail, code, reloadCart: false }
    case p.status === 400:
      return { kind: "invalid", code, reloadCart: false }
    case p.status === 401:
      return { kind: "session", code, reloadCart: false }
    case p.status === 403 || p.status === 429 || p.status === 503:
      return { kind: "failed", code, reloadCart: false }
    case p.status === 0 || p.status >= 500:
      return { kind: "unconfirmed", code, reloadCart: true }
    default:
      return { kind: "failed", code, reloadCart: false }
  }
}
