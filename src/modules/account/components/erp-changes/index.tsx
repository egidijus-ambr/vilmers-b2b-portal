"use client"

import React from "react"
import { useTranslations, useI18n } from "@lib/i18n"
import { features } from "@lib/features"
import { useCanSeePrices } from "@lib/context/customer-context"
import { formatDate } from "@lib/util/format-date"
import { formatPrice } from "@lib/util/money"
import type { OrderErpChange } from "@lib/util/order-phase"
import { orderStatusesTextKeys } from "../status-badge"
import { ErpChangesView } from "./view"

/**
 * "Changes from the factory" (Stage 3): what AX changed on the order. Hidden
 * with the flag off, when the backend sent no history, or when nothing is
 * displayable.
 */
const ErpChanges = ({
  changes,
  currencyCode,
}: {
  changes?: OrderErpChange[]
  currencyCode?: string
}) => {
  const { t } = useTranslations("account")
  const { language } = useI18n()
  const canSeePrices = useCanSeePrices()
  if (!features.orderPhaseUi || !changes?.length) return null
  return (
    <ErpChangesView
      changes={changes}
      format={{
        labels: {
          title: t("erp-changes-title"),
          notSet: t("erp-change-not-set"),
          fields: {
            status: t("erp-change-status"),
            totalPriceConfirmed: t("erp-change-price"),
            confirmedDeliveryDate: t("erp-change-delivery-date"),
          },
        },
        formatDate: (iso) => formatDate(iso, language),
        formatPrice: (amount) =>
          formatPrice({
            amount,
            currency_code: currencyCode || "EUR",
            language,
          }),
        formatStatus: (status) => {
          const key =
            orderStatusesTextKeys[status as keyof typeof orderStatusesTextKeys]
          return key ? t(key) : status.replace(/_/g, " ").toLowerCase()
        },
        canSeePrices,
      }}
    />
  )
}

export default ErpChanges
