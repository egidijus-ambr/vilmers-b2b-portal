"use client"

import { useTranslations } from "@lib/i18n"
import {
  cartIssueText,
  type CartLineIssue,
  type CartValidation,
} from "@lib/furnisystems-sdk/modules/cart/validation"

/**
 * Banner(s) at the top of the cart: red (danger) when a line blocks the
 * order, amber (warning) for informational issues. Colours are the per-brand
 * theme tokens (danger / warning), never hardcoded.
 */
export function CartValidationBanner({
  validation,
}: {
  validation: CartValidation | null
}) {
  const { t: tc } = useTranslations("common")
  if (!validation) return null
  const blocks = new Set(
    validation.issues.filter((i) => i.severity === "block").map((i) => i.cartItemId)
  )
  const warns = new Set(
    validation.issues
      .filter((i) => i.severity === "warn" && !blocks.has(i.cartItemId))
      .map((i) => i.cartItemId)
  )
  if (blocks.size === 0 && warns.size === 0) return null

  return (
    <div className="flex flex-col gap-y-3" data-testid="cart-validation-banner">
      {blocks.size > 0 && (
        <div
          role="alert"
          className="border border-danger bg-danger-soft p-4 text-sm text-danger"
          data-testid="cart-validation-blocked"
        >
          <p className="font-medium">
            {tc("cart-validation-blocked-title")}
          </p>
          <p className="mt-1">{tc("cart-validation-blocked-hint")}</p>
        </div>
      )}
      {warns.size > 0 && (
        <div
          role="status"
          className="border border-warning bg-warning-soft p-4 text-sm text-warning"
          data-testid="cart-validation-warnings"
        >
          <p className="font-medium">
            {tc("cart-validation-warning-title")}
          </p>
          <p className="mt-1">{tc("cart-validation-warning-hint")}</p>
        </div>
      )}
    </div>
  )
}

/** Per-line badges: one row per issue (a line can have several). */
export function CartLineIssueBadges({ issues }: { issues: CartLineIssue[] }) {
  const { t: tc } = useTranslations("common")
  if (issues.length === 0) return null
  // Blocks first.
  const sorted = [...issues].sort(
    (a, b) => Number(b.severity === "block") - Number(a.severity === "block")
  )
  const hasBlock = sorted.some((i) => i.severity === "block")
  return (
    <div
      className="flex flex-col gap-y-2 px-4 pt-4 small:px-6"
      data-testid="cart-line-issues"
    >
      {sorted.map((issue, n) => {
        const block = issue.severity === "block"
        return (
          <div
            key={`${issue.code}-${issue.cartItemFabricId ?? ""}-${issue.combinationIndex ?? ""}-${n}`}
            role={block ? "alert" : "status"}
            data-severity={issue.severity}
            className={
              block
                ? "border border-danger bg-danger-soft px-3 py-2 text-sm text-danger"
                : "border border-warning bg-warning-soft px-3 py-2 text-sm text-warning"
            }
          >
            <span className="font-medium">
              {block ? tc("cart-issue-label-block") : tc("cart-issue-label-warn")}
              {": "}
            </span>
            {cartIssueText(tc, issue)}
          </div>
        )
      })}
      {hasBlock && (
        <p className="text-xs text-danger">{tc("cart-issue-remove-hint")}</p>
      )}
    </div>
  )
}
