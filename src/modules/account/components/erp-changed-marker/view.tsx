import React from "react"
import type { ErpChangedField } from "../../../../lib/util/order-phase"

/** i18n key (account namespace) naming each changed field in the tooltip. */
export const CHANGED_FIELD_KEYS: Record<ErpChangedField, string> = {
  totalPriceConfirmed: "erp-change-price",
  confirmedDeliveryDate: "erp-change-delivery-date",
}

export const ErpChangedMarkerView = ({
  label,
  tooltip,
  fields,
}: {
  label: string
  tooltip: string
  fields: ErpChangedField[]
}) => (
  <span
    data-testid="erp-changed-marker"
    data-fields={fields.join(",")}
    title={tooltip}
    aria-label={tooltip}
    className="inline-flex items-center text-[10px] leading-tight text-gray-500 italic whitespace-nowrap cursor-help"
  >
    {label}
  </span>
)
