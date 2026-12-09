"use client"

import React, { useState } from "react"
import { useTranslations, type SupportedLanguage } from "@lib/i18n"
import { CartBusyError, useCart } from "@lib/context/cart-context"
import { useCustomer } from "@lib/context/customer-context"
import { useActingCustomer } from "@lib/context/acting-customer-context"
import { PaletteActionError } from "@lib/fabric-palettes/palette-error"
import { paletteErrorMessage } from "@lib/fabric-palettes/palette-error-message"
import SelectCustomerHint from "@modules/common/components/select-customer-hint"
import { formatPrice } from "@lib/util/money"
import Button from "@modules/common/components/button"
import StandardVariantPickers from "@modules/products/components/standard-variant-pickers"
import type { StandardFamily } from "@lib/util/standard-family"
import Toast from "@modules/common/components/toast"

export type StandardProductPageData = {
  /** unit price after the container discount; null when prices are hidden */
  price: number | null
  /** the list price before the discount, shown struck through when it differs */
  listPrice: number | null
  minimumOrderQuantity: number
  outOfStock: boolean
  /** the variant family for the pickers; null for a standalone product */
  family?: StandardFamily | null
}

type Props = {
  productContainerId: number
  languageCode: string
  standard: StandardProductPageData
}

/**
 * The simple-product page actions (STANDARD products): the unit price,
 * a quantity and "add to cart". No configurator. The line is sent as a
 * plain ADVANCED_PRODUCT; the server derives ADVANCED_PRODUCT + STANDARD
 * from the container (a client-sent STANDARD is refused) and prices a
 * missing price itself.
 */
const StandardProductActions = ({
  productContainerId,
  languageCode,
  standard,
}: Props) => {
  const { t } = useTranslations("account")
  const { t: tc } = useTranslations("common")
  const { addItem, items } = useCart()
  const { customer } = useCustomer()
  // The ONE server-resolved ordering rule (lib/util/ordering.ts): an agent /
  // manager / admin with no customer selected cannot add to a cart.
  const { ordering } = useActingCustomer()
  const needsCustomer = ordering.blockedBy === "select_customer"
  const min = Math.max(1, standard.minimumOrderQuantity)
  const [quantity, setQuantity] = useState(min)
  const [busy, setBusy] = useState(false)
  const [toast, setToast] = useState<{
    message: string
    type: "success" | "error"
  } | null>(null)

  const language = languageCode as SupportedLanguage
  const canAdd =
    !!customer && ordering.canOrder && !standard.outOfStock && quantity >= min

  const handleAdd = async () => {
    if (!canAdd || busy) return
    setBusy(true)
    try {
      await addItem({
        productContainerId,
        // No advanced_product_type: the backend refuses a client-sent
        // STANDARD and derives the line type from the container itself.
        product_type: "ADVANCED_PRODUCT",
        quantity,
        price: standard.price ?? undefined,
      })
      setToast({ message: t("item-added-to-cart"), type: "success" })
    } catch (error) {
      if (error instanceof CartBusyError) return
      // Translated, user-facing reasons (no customer selected, palette, cart
      // changed in another tab); anything else is the generic failure.
      const known =
        error instanceof PaletteActionError
          ? paletteErrorMessage(tc, error.code, error.items)
          : null
      // 422 UNPROCESSABLE: the cart owner's price list has no price for this
      // product (the server never substitutes the default list's price).
      const notPriced =
        error instanceof PaletteActionError && error.code === "UNPROCESSABLE"
      setToast({
        message: known ?? (notPriced ? t("standard-not-priced") : t("add-to-cart-failed")),
        type: "error",
      })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-4 mb-6" data-testid="standard-actions">
      {standard.family && standard.family.options.length > 0 && (
        <StandardVariantPickers
          family={standard.family}
          currentContainerId={productContainerId}
          languageCode={languageCode}
        />
      )}
      {standard.price != null && (
        <p className="text-xl font-medium text-dark-blue">
          <span data-testid="standard-price">
            {formatPrice({ amount: standard.price, language })}
          </span>
          {standard.listPrice != null && standard.listPrice !== standard.price && (
            <span className="ml-2 text-sm font-normal text-gray-500 line-through">
              {formatPrice({ amount: standard.listPrice, language })}
            </span>
          )}
        </p>
      )}
      {standard.outOfStock && (
        <p className="text-sm text-red-600" data-testid="standard-out-of-stock">
          {t("out-of-stock")}
        </p>
      )}
      {customer && (
        <div className="flex items-end gap-4">
          <label className="flex flex-col gap-1 text-sm text-dark-blue">
            {t("quantity")}
            <input
              type="number"
              min={min}
              step={1}
              value={quantity}
              disabled={standard.outOfStock}
              onChange={(e) => {
                const next = Math.floor(Number(e.target.value))
                setQuantity(Number.isFinite(next) && next > 0 ? next : min)
              }}
              className="w-24 rounded-button border border-gray-300 px-3 py-2"
              data-testid="standard-quantity"
            />
          </label>
          <Button
            onClick={handleAdd}
            disabled={!canAdd || busy}
            title={needsCustomer ? tc("select-customer-to-order") : undefined}
            data-testid="standard-add-to-cart"
          >
            {t("add-to-cart")}
          </Button>
        </div>
      )}
      {customer && needsCustomer && <SelectCustomerHint />}
      {customer && min > 1 && (
        <p className="text-xs text-gray-500">
          {t("minimum-order-quantity", { count: min })}
        </p>
      )}
      {toast && (
        <Toast
          message={toast.message}
          type={toast.type}
          cartItemCount={toast.type === "success" ? items.length : undefined}
          cartHref={toast.type === "success" ? `/${languageCode}/cart` : undefined}
          onClose={() => setToast(null)}
        />
      )}
    </div>
  )
}

export default StandardProductActions
