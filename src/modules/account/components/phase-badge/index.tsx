"use client"

import React from "react"
import { useTranslations } from "@lib/i18n"
import { features } from "@lib/features"
import { parseOrderPhase } from "@lib/util/order-phase"
import { PHASE_LABEL_KEYS, PhaseBadgeView } from "./view"

/**
 * Dealer-facing order phase (Stage 3). Renders nothing unless
 * NEXT_PUBLIC_ORDER_PHASE_UI=on and the backend sent a known phase.
 */
const PhaseBadge = ({ phase }: { phase?: string | null }) => {
  const { t } = useTranslations("account")
  const parsed = parseOrderPhase(phase)
  if (!features.orderPhaseUi || !parsed) return null
  return <PhaseBadgeView phase={parsed} label={t(PHASE_LABEL_KEYS[parsed])} />
}

export default PhaseBadge
