/**
 * Stage 3 (sales-documents refactor): the dealer-facing order phase and the
 * AX change history served by the v1 order DTOs (`phase`, `erpChanges`).
 *
 * Pure and dependency-free (relative imports only) so scripts/verify-order-
 * phase-ui.ts can run it under sucrase. Everything is optional: older
 * backends send neither field, and with the flag off nothing is mapped.
 */

export const ORDER_PHASES = [
  "sent",
  "received",
  "confirmed",
  "dispatched",
  "cancelled",
] as const

export type OrderPhase = (typeof ORDER_PHASES)[number]

export type OrderErpChangeField =
  | "status"
  | "totalPriceConfirmed"
  | "confirmedDeliveryDate"

export interface OrderErpChange {
  field: OrderErpChangeField
  previous: string | number | null
  new: string | number | null
  /** ISO date-time the backend recorded the change. */
  at: string
}

const FIELDS: readonly string[] = [
  "status",
  "totalPriceConfirmed",
  "confirmedDeliveryDate",
]

/** A known phase, else undefined (unknown / missing / null: render nothing). */
export function parseOrderPhase(raw: unknown): OrderPhase | undefined {
  return typeof raw === "string" &&
    (ORDER_PHASES as readonly string[]).includes(raw)
    ? (raw as OrderPhase)
    : undefined
}

const scalar = (v: unknown): string | number | null =>
  typeof v === "string" || (typeof v === "number" && Number.isFinite(v))
    ? v
    : null

/** Valid entries only, in the order served (oldest first). [] when absent. */
export function parseErpChanges(raw: unknown): OrderErpChange[] {
  if (!Array.isArray(raw)) return []
  const out: OrderErpChange[] = []
  for (const r of raw) {
    if (!r || typeof r !== "object") continue
    const { field, previous, new: next, at } = r as Record<string, unknown>
    if (typeof field !== "string" || !FIELDS.includes(field)) continue
    if (typeof at !== "string" || Number.isNaN(Date.parse(at))) continue
    out.push({
      field: field as OrderErpChangeField,
      previous: scalar(previous),
      new: scalar(next),
      at,
    })
  }
  return out
}

/**
 * The extra Order fields for a list/detail row. With the flag off this is
 * always `{}`, so the mapped order is exactly what it was before.
 */
export function phaseFields(
  o: { phase?: unknown },
  enabled: boolean
): { phase?: OrderPhase } {
  if (!enabled) return {}
  const phase = parseOrderPhase(o.phase)
  return phase ? { phase } : {}
}

export function erpChangeFields(
  o: { erpChanges?: unknown },
  enabled: boolean
): { erp_changes?: OrderErpChange[] } {
  if (!enabled) return {}
  const changes = parseErpChanges(o.erpChanges)
  return changes.length ? { erp_changes: changes } : {}
}

/** Fields the list/detail DTOs can flag as "AX replaced a value it had set". */
export type ErpChangedField = "totalPriceConfirmed" | "confirmedDeliveryDate"

const CHANGED_FIELDS: readonly string[] = [
  "totalPriceConfirmed",
  "confirmedDeliveryDate",
]

/**
 * The "changed by the factory" marker input. `erpChanged` / `erpChangedFields`
 * are optional (prod backends before the Stage 3 marker send neither). Only
 * `erpChanged === true` with at least one known field yields a marker.
 * `confirmedDiffers` / `confirmedDelta` are deliberately never read.
 */
export function erpChangedMarkerFields(
  o: { erpChanged?: unknown; erpChangedFields?: unknown },
  enabled: boolean
): { erp_changed_fields?: ErpChangedField[] } {
  if (!enabled || o.erpChanged !== true) return {}
  if (!Array.isArray(o.erpChangedFields)) return {}
  const fields = CHANGED_FIELDS.filter((f) =>
    (o.erpChangedFields as unknown[]).includes(f)
  ) as ErpChangedField[]
  return fields.length ? { erp_changed_fields: fields } : {}
}
