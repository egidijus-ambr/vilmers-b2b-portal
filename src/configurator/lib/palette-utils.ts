import { useMemo } from "react"
import { useEffectiveCustomer } from "@lib/context/effective-customer"
import { orderPaletteIds } from "@lib/fabric-palettes/palette-order"
import type { FabricGroupWithPrice } from "./types"

/**
 * Resolve customer palette IDs from customer + customer group, deduplicated.
 */
export function useCustomerPaletteIds(): number[] {
  // The customer in scope (the acting customer for an agent / admin that
  // selected one, else the login): never the agent's own palettes while
  // acting. Empty while the picked row is still being hydrated; callers that
  // report "no palette" must also check isHydrating.
  const { customer: source } = useEffectiveCustomer() as unknown as {
    customer: {
      fabric_palettes?: { id: string | number }[]
      customer_group?: { fabric_palettes?: { id: string | number }[] }
    } | null
  }
  return useMemo(() => {
    // Priority order (direct id ASC, then group id ASC) must match the backend.
    return orderPaletteIds(
      source?.fabric_palettes,
      source?.customer_group?.fabric_palettes
    )
  }, [source?.fabric_palettes, source?.customer_group?.fabric_palettes])
}

/**
 * Get display name for a fabric group, with palette name override support.
 * Priority: first matching palette with non-null name > language profile > code > fallback.
 */
export function getGroupName(
  group: FabricGroupWithPrice,
  languageCode: string,
  customerPaletteIds?: number[]
): string {
  if (customerPaletteIds?.length && group.fabric_palettes?.length) {
    for (const paletteId of customerPaletteIds) {
      const match = group.fabric_palettes.find(
        (fp) => fp.fabric_palette.id === paletteId && fp.name
      )
      if (match) return match.name!
    }
  }

  const profile =
    group.fabric_group_profiles?.find((p) => p.language === languageCode) ??
    group.fabric_group_profiles?.[0]
  return profile?.name ?? group.code ?? `Group ${group.id}`
}
