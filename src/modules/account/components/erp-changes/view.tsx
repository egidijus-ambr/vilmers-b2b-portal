import React from "react"
import type {
  OrderErpChange,
  OrderErpChangeField,
} from "../../../../lib/util/order-phase"

export interface ErpChangesLabels {
  title: string
  /** "was not set" placeholder for an empty previous / new value. */
  notSet: string
  fields: Record<OrderErpChangeField, string>
}

export interface ErpChangeRow {
  key: string
  field: string
  previous: string
  next: string
  at: string
}

export interface ErpChangesFormat {
  labels: ErpChangesLabels
  formatDate: (iso: string) => string
  formatPrice: (amount: number) => string
  /** Display text of a raw OrderStatus string. */
  formatStatus: (status: string) => string
  canSeePrices: boolean
}

/**
 * The rows to show: price entries are dropped when prices are hidden (the
 * backend already nulls them; this is the second line of defence) or when
 * both sides are empty. Order is kept (oldest first, as served).
 */
export function buildErpChangeRows(
  changes: readonly OrderErpChange[] | undefined,
  f: ErpChangesFormat
): ErpChangeRow[] {
  if (!changes?.length) return []
  const rows: ErpChangeRow[] = []
  changes.forEach((c, i) => {
    if (c.field === "totalPriceConfirmed" && !f.canSeePrices) return
    if (c.previous == null && c.new == null) return
    const show = (v: string | number | null): string => {
      if (v == null) return f.labels.notSet
      if (c.field === "totalPriceConfirmed")
        return typeof v === "number" ? f.formatPrice(v) : String(v)
      if (c.field === "confirmedDeliveryDate") return f.formatDate(String(v))
      return f.formatStatus(String(v))
    }
    rows.push({
      key: `${i}-${c.at}-${c.field}`,
      field: f.labels.fields[c.field],
      previous: show(c.previous),
      next: show(c.new),
      at: f.formatDate(c.at),
    })
  })
  return rows
}

/** null (section hidden) when there is nothing to list. */
export const ErpChangesView = ({
  changes,
  format,
}: {
  changes: readonly OrderErpChange[] | undefined
  format: ErpChangesFormat
}) => {
  const rows = buildErpChangeRows(changes, format)
  if (rows.length === 0) return null
  return (
    <div className="card" data-testid="order-erp-changes">
      <h3 className="section-title">{format.labels.title}</h3>
      <ul className="space-y-3 text-sm">
        {rows.map((r) => (
          <li
            key={r.key}
            className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-1"
          >
            <span>
              <span className="text-dark-blue-70">{r.field}: </span>
              <span>{r.previous}</span>
              <span aria-hidden="true"> → </span>
              <span className="font-medium">{r.next}</span>
            </span>
            <span className="text-xs text-gray-500">{r.at}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}
