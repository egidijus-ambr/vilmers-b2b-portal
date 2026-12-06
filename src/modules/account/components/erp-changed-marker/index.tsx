"use client"

import React from "react"
import { useTranslations } from "@lib/i18n"
import { features } from "@lib/features"
import { resolveBrandName } from "@lib/util/brand-name"
import { useShopSettings } from "@lib/context/shop-settings-context"
import type { ErpChangedField } from "@lib/util/order-phase"
import { activeThemeName } from "themes"
import { CHANGED_FIELD_KEYS, ErpChangedMarkerView } from "./view"

/**
 * Small "Changed by {brand}" marker on order list rows (Stage 3). Renders
 * nothing unless NEXT_PUBLIC_ORDER_PHASE_UI=on and the backend flagged at
 * least one field.
 */
const ErpChangedMarker = ({ fields }: { fields?: ErpChangedField[] }) => {
  const { t } = useTranslations("account")
  const { shopSettings } = useShopSettings()
  if (!features.orderPhaseUi || !fields?.length) return null
  const brand = resolveBrandName(
    shopSettings?.default_manufacturer?.company_name,
    activeThemeName
  )
  const names = fields.map((f) => t(CHANGED_FIELD_KEYS[f])).join(", ")
  return (
    <ErpChangedMarkerView
      fields={fields}
      label={t("erp-changed-marker", { brand })}
      tooltip={t("erp-changed-tooltip", { brand, fields: names })}
    />
  )
}

export default ErpChangedMarker
