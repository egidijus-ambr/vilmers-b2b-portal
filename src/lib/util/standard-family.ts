/**
 * STANDARD product families: the option/variant model behind the PDP pickers.
 * Pure functions, no React. The backend (catalog REST detail,
 * advancedProduct.standard.family) already removed the variants the viewer
 * may not see or whose price list does not price them.
 */

export type FamilyValue = {
  id: number
  label: string
  hex: string | null
  background: string | null
  position: number
}

export type FamilyOption = {
  id: number
  code: string
  /** e.g. "COLOR", "SIZE", "FRAME_COLOR", "TEXT" (server enum name) */
  kind: string
  name: string
  position: number
  values: FamilyValue[]
}

export type FamilyVariant = {
  containerId: number
  /** one value id per option the variant has a value on */
  valueIds: number[]
  permalink: string | null
  name: string | null
  thumbnail: string | null
  unitPrice: number | null
}

export type StandardFamily = {
  options: FamilyOption[]
  variants: FamilyVariant[]
}

export function sortedOptions(family: StandardFamily): FamilyOption[] {
  return [...family.options]
    .sort((a, b) => a.position - b.position || a.id - b.id)
    .map((o) => ({
      ...o,
      values: [...o.values].sort((a, b) => a.position - b.position || a.id - b.id),
    }))
}

/** The value id a variant holds on an option, or undefined. */
function valueOn(variant: FamilyVariant, option: FamilyOption): number | undefined {
  return option.values.find((v) => variant.valueIds.includes(v.id))?.id
}

/**
 * The variant to go to when `valueId` is picked on `optionId`, from the
 * current variant:
 *  1. candidates = variants holding `valueId` on that option;
 *  2. an exact match on every other current value wins;
 *  3. otherwise the candidate matching the most other current values; ties go
 *     to matches on earlier options (by position), then to the first variant
 *     in the list.
 * Returns null when no variant holds the value (the value is unavailable).
 */
export function resolveVariant(
  family: StandardFamily,
  currentId: number,
  optionId: number,
  valueId: number
): FamilyVariant | null {
  const options = sortedOptions(family)
  const target = options.find((o) => o.id === optionId)
  const current = family.variants.find((v) => v.containerId === currentId)
  if (!target) return null
  const candidates = family.variants.filter((v) => v.valueIds.includes(valueId))
  if (candidates.length === 0) return null
  if (!current) return candidates[0]

  const others = options.filter((o) => o.id !== optionId)
  const score = (v: FamilyVariant) => {
    // matches on earlier options weigh more only as a tie-break
    const flags = others.map((o) => {
      const cur = valueOn(current, o)
      return cur !== undefined && valueOn(v, o) === cur ? 1 : 0
    })
    return { count: flags.reduce<number>((a, b) => a + b, 0), flags }
  }
  let best: FamilyVariant | null = null
  let bestScore: { count: number; flags: number[] } | null = null
  for (const v of candidates) {
    const s = score(v)
    let better = bestScore === null || s.count > bestScore.count
    if (!better && bestScore && s.count === bestScore.count) {
      for (let i = 0; i < s.flags.length; i++) {
        if (s.flags[i] !== bestScore.flags[i]) {
          better = s.flags[i] > bestScore.flags[i]
          break
        }
      }
    }
    if (better) {
      best = v
      bestScore = s
    }
  }
  return best
}

export type ValueState = "current" | "exact" | "closest" | "absent"

/** The state of one value in the picker, from the current variant. */
export function valueState(
  family: StandardFamily,
  currentId: number,
  option: FamilyOption,
  value: FamilyValue
): { state: ValueState; target: FamilyVariant | null } {
  const current = family.variants.find((v) => v.containerId === currentId)
  if (current?.valueIds.includes(value.id)) {
    return { state: "current", target: current }
  }
  const target = resolveVariant(family, currentId, option.id, value.id)
  if (!target) return { state: "absent", target: null }
  const others = family.options.filter((o) => o.id !== option.id)
  const exact =
    !!current &&
    others.every((o) => {
      const cur = valueOn(current, o)
      return cur === undefined || valueOn(target, o) === cur
    })
  return { state: exact ? "exact" : "closest", target }
}
