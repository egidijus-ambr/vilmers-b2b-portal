import React from "react"
import type { OrderPhase } from "../../../../lib/util/order-phase"

const PHASE_CLASSES: Record<OrderPhase, string> = {
  sent: "bg-status-pending text-dark-blue",
  received: "bg-status-pending text-dark-blue",
  confirmed: "bg-status-shipping text-dark-blue",
  dispatched: "bg-status-completed text-white",
  cancelled: "bg-status-canceled text-dark-blue",
}

/** i18n key (account namespace) of each phase label. */
export const PHASE_LABEL_KEYS: Record<OrderPhase, string> = {
  sent: "phase-sent",
  received: "phase-received",
  confirmed: "phase-confirmed",
  dispatched: "phase-dispatched",
  cancelled: "phase-cancelled",
}

export const PhaseBadgeView = ({
  phase,
  label,
}: {
  phase: OrderPhase
  label: string
}) => (
  <span
    data-testid="order-phase-badge"
    data-phase={phase}
    className={`inline-flex items-center px-3 py-1 rounded-full text-xs font-medium uppercase tracking-wide ${PHASE_CLASSES[phase]}`}
  >
    {label}
  </span>
)
