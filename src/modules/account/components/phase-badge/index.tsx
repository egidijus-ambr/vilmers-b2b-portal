"use client"

import React from "react"
import { useTranslations } from "@lib/i18n"
import { features } from "@lib/features"
import { parseOrderPhase } from "@lib/util/order-phase"
import { resolveBrandName } from "@lib/util/brand-name"
import { useShopSettings } from "@lib/context/shop-settings-context"
import { activeThemeName } from "themes"
import { PHASE_LABEL_KEYS, PhaseBadgeView } from "./view"

/**
 * Dealer-facing order phase (Stage 3). Renders nothing unless
 * NEXT_PUBLIC_ORDER_PHASE_UI=on and the backend sent a known phase.
 */
const PhaseBadge = ({ phase }: { phase?: string | null }) => {
  const { t } = useTranslations("account")
  const { shopSettings } = useShopSettings()
  const parsed = parseOrderPhase(phase)
  if (!features.orderPhaseUi || !parsed) return null
  const brand = resolveBrandName(
    shopSettings?.default_manufacturer?.company_name,
    activeThemeName
  )
  return (
    <PhaseBadgeView
      phase={parsed}
      label={t(PHASE_LABEL_KEYS[parsed], { brand })}
    />
  )
}

export default PhaseBadge
