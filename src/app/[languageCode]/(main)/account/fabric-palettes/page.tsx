import { requireAccountCustomer } from "@lib/data/account-page"
import { getFabricPalettes } from "@lib/data/fabric-palettes"
import { getFabricCalloutSettings } from "@lib/data/fabric-callout-settings"
import FabricPalettesView from "./fabric-palettes-view"

/**
 * Fabric palettes of the customer in scope (the acting customer for an
 * agent). Read on the server; an acting-customer switch calls router.refresh,
 * which re-runs this component with the new cookie (the old client effect's
 * actingCustomerId dependency).
 */
export default async function FabricPalettesPage({
  params,
}: {
  params: Promise<{ languageCode: string }>
}) {
  const { languageCode } = await params
  await requireAccountCustomer(languageCode)

  const [palettes, calloutSettings] = await Promise.all([
    getFabricPalettes(),
    getFabricCalloutSettings(),
  ])

  return (
    <FabricPalettesView palettes={palettes} calloutSettings={calloutSettings} />
  )
}
