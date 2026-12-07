/**
 * Cart line validation (REST v1 GET /me/carts/:id/validation, operationId
 * getMeCartValidation; POST /me/orders 422 CART_LINE_INVALID).
 *
 * Contract: furnisystems-backend (feat/order-fabric-guards)
 * docs/api/openapi.v1.json  CartValidation / CartLineIssue. Hand-written from
 * the contract like the other v1-adapter modules (the portal has no OpenAPI
 * code generator).
 *
 * Pure, no side-effect imports: safe in client components, server code and
 * scripts/verify-carts-v1.ts.
 *
 * Rules (owner decisions):
 *  - `severity: "block"` always means the order will be refused; the UI
 *    never decides this from the code (a backend in log mode answers the
 *    non-fabric block codes as `warn`).
 *  - the user fixes a block by removing the line (no configurator flow).
 *  - warnings never block.
 */

export type CartIssueSeverity = "block" | "warn"

/** Codes the portal has a translation for; anything else shows `message`. */
export const KNOWN_CART_ISSUE_CODES = [
  "FABRIC_GROUP_DISABLED",
  "FABRIC_COLOUR_MISSING",
  "PRODUCT_HIDDEN",
  "SOFA_MODULE_REMOVED",
  "SOFA_MODULE_DISABLED",
  "COMPONENT_REMOVED",
  "PRODUCT_NOT_IN_CATALOGUE",
  "PRICE_MISSING",
] as const
export type KnownCartIssueCode = (typeof KNOWN_CART_ISSUE_CODES)[number]

/** One issue of one cart line (CartLineIssue). */
export interface CartLineIssue {
  cartItemId: number
  severity: CartIssueSeverity
  /** A KnownCartIssueCode, or a code a newer backend added. */
  code: string
  /** English sentence from the backend: the fallback for an unknown code. */
  message: string
  index: number
  combinationIndex: number | null
  cartItemFabricId: number | null
  fabricGroupId: number | null
  fabricId: number | null
  fabricCode: string | null
  ids: number[] | null
}

export interface CartValidation {
  cartId: number
  /** false when any issue is `block`. */
  orderable: boolean
  issues: CartLineIssue[]
}

const int = (v: unknown): number | null =>
  typeof v === "number" && Number.isInteger(v) ? v : null

/**
 * GET /me/carts/:id/validation -> CartValidation. Defensive: malformed
 * issues are dropped, and `orderable` is recomputed from the surviving
 * issues so it can never contradict the list the UI shows.
 * Returns null when the body is not a validation at all.
 */
export function mapV1CartValidation(body: unknown): CartValidation | null {
  const b = body as { cartId?: unknown; orderable?: unknown; issues?: unknown } | null
  const cartId = int(b?.cartId)
  if (!b || cartId === null || !Array.isArray(b.issues)) return null
  const issues: CartLineIssue[] = []
  for (const raw of b.issues as unknown[]) {
    const i = raw as Record<string, unknown> | null
    const cartItemId = int(i?.cartItemId)
    if (!i || cartItemId === null) continue
    const severity: CartIssueSeverity = i.severity === "block" ? "block" : "warn"
    issues.push({
      cartItemId,
      severity,
      code: typeof i.code === "string" ? i.code : "",
      message: typeof i.message === "string" ? i.message : "",
      index: int(i.index) ?? 0,
      combinationIndex: int(i.combinationIndex),
      cartItemFabricId: int(i.cartItemFabricId),
      fabricGroupId: int(i.fabricGroupId),
      fabricId: int(i.fabricId),
      fabricCode: typeof i.fabricCode === "string" ? i.fabricCode : null,
      ids: Array.isArray(i.ids) ? (i.ids as unknown[]).filter((n): n is number => int(n) !== null) : null,
    })
  }
  return { cartId, orderable: !issues.some((i) => i.severity === "block"), issues }
}

/** The `locale` query: only a two-letter portal locale is sent. */
export function v1CartValidationQuery(locale: string | null | undefined): { locale?: string } {
  const l = (locale ?? "").trim().toLowerCase()
  return /^[a-z]{2}$/.test(l) ? { locale: l } : {}
}

/** One refused line of a 422 CART_LINE_INVALID answer (items[]). */
export interface CartLineInvalidItem {
  index: number
  combinationIndex?: number | null
  cartItemId?: number | null
  cartItemFabricId?: number | null
  fabricId?: number | null
  fabricCode?: string | null
  fabricGroupId?: number | null
  reason: string
}

/**
 * The validation a refused order implies: every item becomes a `block`
 * issue (the backend refused it), mapped to its line by `cartItemId`.
 * Items without a line id cannot be placed and are dropped; if that leaves
 * nothing, null (the caller falls back to a plain re-validation).
 */
export function validationFromOrderRefusal(
  cartId: number,
  items: readonly CartLineInvalidItem[] | null | undefined
): CartValidation | null {
  const issues: CartLineIssue[] = []
  for (const it of items ?? []) {
    const cartItemId = int(it?.cartItemId)
    if (cartItemId === null) continue
    issues.push({
      cartItemId,
      severity: "block",
      code: it.reason || "",
      message: "",
      index: int(it.index) ?? 0,
      combinationIndex: int(it.combinationIndex),
      cartItemFabricId: int(it.cartItemFabricId),
      fabricGroupId: int(it.fabricGroupId),
      fabricId: int(it.fabricId),
      fabricCode: it.fabricCode ?? null,
      ids: null,
    })
  }
  return issues.length ? { cartId, orderable: false, issues } : null
}

/** Issues grouped by cart line id (lines are located by id, never by `index`). */
export function issuesByLine(
  validation: CartValidation | null | undefined
): Map<number, CartLineIssue[]> {
  const map = new Map<number, CartLineIssue[]>()
  for (const issue of validation?.issues ?? []) {
    const list = map.get(issue.cartItemId)
    if (list) list.push(issue)
    else map.set(issue.cartItemId, [issue])
  }
  return map
}

export const isKnownCartIssueCode = (code: string): code is KnownCartIssueCode =>
  (KNOWN_CART_ISSUE_CODES as readonly string[]).includes(code)

/** Translation key (common namespace) of an issue code. */
export const cartIssueKey = (code: KnownCartIssueCode): string =>
  `cart-issue-${code.toLowerCase().replace(/_/g, "-")}`

/** `t` bound to the "common" namespace. */
type T = (key: string, options?: Record<string, any>) => string

/**
 * Translated reason of one issue; an unknown code falls back to the
 * backend's English `message` (then to a generic line).
 */
export function cartIssueText(t: T, issue: CartLineIssue): string {
  if (isKnownCartIssueCode(issue.code)) {
    return t(cartIssueKey(issue.code))
  }
  return issue.message || t("cart-issue-generic")
}
