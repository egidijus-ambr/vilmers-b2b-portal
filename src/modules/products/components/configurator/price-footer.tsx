"use client"

import React, { useState } from "react"
import { useConfigurator } from "@configurator/context/configurator-context"
import { applyDiscount } from "@configurator/lib/price-utils"
import { useCustomerDiscount } from "@lib/hooks/use-customer-discount"
import { useCustomer, useCanSeePrices } from "@lib/context/customer-context"
import { useActingCustomer } from "@lib/context/acting-customer-context"
import { canActForCustomers } from "@lib/util/roles"
import PriceDisplay from "@modules/common/components/price-display"
import Button from "@modules/common/components/button"
import { useTranslations } from "@lib/i18n"

type PriceFooterProps = {
  currency?: string
  volume?: number
  /**
   * Human-readable names of required component groups that have visible
   * components but no current selection. When non-empty, Add-to-Cart is
   * disabled and a helper line is rendered above the button.
   */
  missingRequiredGroupNames?: string[]
  /**
   * "All products" mode: a missing price no longer disables Add-to-Cart (the
   * caller asks for confirmation instead), unless `priceOverrideBlocked`.
   */
  showAllProducts?: boolean
  /** A sofa with no modules on the canvas: never addable, for everyone. */
  emptySofa?: boolean
  /** Price is missing for a reason the override must not relax (e.g. no fabric chosen). */
  priceOverrideBlocked?: boolean
  onAddToCart: () => Promise<void>
}

const PriceFooter = ({
  currency = "EUR",
  volume = 0,
  missingRequiredGroupNames = [],
  showAllProducts = false,
  emptySofa = false,
  priceOverrideBlocked = false,
  onAddToCart,
}: PriceFooterProps) => {
  const { state, dispatch } = useConfigurator()
  const { totalPrice, quantity, unpricedModuleIds, mainComponentMissing } = state
  const { t } = useTranslations("account")
  const { t: tc } = useTranslations("common")
  const [isAdding, setIsAdding] = useState(false)
  const canSeePrices = useCanSeePrices()
  const { customer } = useCustomer()
  const { actingCustomer } = useActingCustomer()
  const blockedNoActingCustomer = canActForCustomers(customer) && !actingCustomer

  const handleAddToCart = async () => {
    setIsAdding(true)
    try {
      await onAddToCart()
    } finally {
      setIsAdding(false)
    }
  }

  const { discountPct } = useCustomerDiscount()
  const displayPrice = totalPrice != null ? totalPrice * quantity : null
  const priced =
    displayPrice != null ? applyDiscount(displayPrice, discountPct) : null
  const displayVolume = volume * quantity

  // Unpriced modules / missing base price: never show a 0 total, block add-to-cart.
  const priceIssueMessage =
    unpricedModuleIds.length > 0
      ? t("price-missing-modules", { count: unpricedModuleIds.length })
      : mainComponentMissing
        ? t("price-missing-main-component")
        : null
  const hasPriceIssue = priceIssueMessage != null
  // "All products" users may add despite a missing price (after a confirmation
  // modal), but never past a non-relaxable reason such as a missing fabric.
  const priceOverride = showAllProducts && !priceOverrideBlocked
  const priceBlocks = (totalPrice == null || hasPriceIssue) && !priceOverride
  const emptyMessage = emptySofa ? t("sofa-add-module-hint") : null

  const hasMissingRequired = missingRequiredGroupNames.length > 0
  const missingMessage = hasMissingRequired
    ? t("please-select-groups", { groups: missingRequiredGroupNames.join(", ") })
    : null
  const blockReason =
    emptyMessage ?? missingMessage ?? (priceBlocks ? priceIssueMessage : null)

  return (
    // Outer element is full-width (edge-to-edge surface + border); the inner
    // container re-applies the page's max-width and gutter (px-6, none from
    // `large`) so the content lines up with the rest of the page.
    <div
      className="sticky bottom-0 mt-4 border-t bg-configurator-surface pt-0 pb-4"
      data-testid="price-footer"
    >
    <div className="content-container page-gutter flex flex-col gap-2">
      {emptyMessage && (
        <p
          className="text-xs text-red-700 text-right"
          role="alert"
          aria-live="polite"
        >
          {emptyMessage}
        </p>
      )}
      {priceIssueMessage && (
        <p
          className={
            priceOverride
              ? "text-xs text-amber-700 text-right"
              : "text-xs text-red-700 text-right"
          }
          role={priceOverride ? "status" : "alert"}
          aria-live="polite"
        >
          {priceIssueMessage}
        </p>
      )}
      {missingMessage && (
        <p
          className="text-xs text-red-700 text-right"
          role="alert"
          aria-live="polite"
        >
          {missingMessage}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      {/* Volume display — left side */}
      <div className="flex items-center">
        {displayVolume > 0 && (
          <div className="text-sm text-gray-600">
            <span className="text-gray-400">{t("volume")}</span>{" "}
            <span className="font-medium">{displayVolume.toFixed(2)} m³</span>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-2 ml-auto">
        {/* Quantity selector */}
        <div className="flex items-center border rounded border-gold">
          <button
            className="px-3 py-2 text-sm hover:bg-gray-50 disabled:opacity-40"
            onClick={() =>
              dispatch({
                type: "SET_QUANTITY",
                payload: Math.max(1, quantity - 1),
              })
            }
            disabled={quantity <= 1}
          >
            -
          </button>
          <span className="px-3 py-2 text-sm font-medium min-w-[2rem] text-center">
            {quantity}
          </span>
          <button
            className="px-3 py-2 text-sm hover:bg-gray-50"
            onClick={() =>
              dispatch({ type: "SET_QUANTITY", payload: quantity + 1 })
            }
          >
            +
          </button>
        </div>

        {/* Price display — the incomplete-selection hint shows regardless of
            price visibility (so a no-price account still learns why Add-to-Cart
            is disabled); the actual price renders only when the account may see it. */}
        <div className="text-right">
          {priced == null ? (
            <p className="text-sm text-gray-400">
              {hasPriceIssue
                ? t("price-unavailable")
                : canSeePrices ? t("select-options-to-see-price") : t("select-options-to-continue")}
            </p>
          ) : canSeePrices ? (
            <PriceDisplay
              regular={priced.regular}
              discounted={priced.hasDiscount ? priced.discounted : null}
              currencyCode={currency ?? "EUR"}
              size="lg"
              align="right"
            />
          ) : null}
        </div>

        {/* Add to cart */}
        <Button
          data-testid="configurator-add-to-cart"
          onClick={
            blockedNoActingCustomer || hasMissingRequired || emptySofa || priceBlocks
              ? undefined
              : handleAddToCart
          }
          disabled={
            isAdding ||
            blockedNoActingCustomer ||
            hasMissingRequired ||
            emptySofa ||
            priceBlocks
          }
          title={
            blockedNoActingCustomer
              ? tc("checkout-select-customer-title")
              : blockReason ?? undefined
          }
        >
          {isAdding ? (
            <span className="flex items-center gap-2">
              <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
              </svg>
              {t("adding")}
            </span>
          ) : (
            t("add-to-cart")
          )}
        </Button>
      </div>
      </div>
    </div>
    </div>
  )
}

export default PriceFooter
