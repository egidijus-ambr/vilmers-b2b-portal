import { requireAccountCustomer, sessionCanSeePrices } from "@lib/data/account-page"
import { stripOfferPrices } from "@lib/util/strip-prices"
import { getCartOffer } from "@lib/data/offer-pdf"
import OfferClient from "./offer-client"

/**
 * Offer preview. The offer data is read on the server; the client component
 * keeps everything interactive (price overrides, PDF rasterisation, e-mail).
 */
export default async function CartOfferPage({
  params,
}: {
  params: Promise<{ languageCode: string; id: string }>
}) {
  const { languageCode, id } = await params
  await requireAccountCustomer(languageCode)

  const cartId = Number(id)
  const rawData = Number.isInteger(cartId)
    ? await getCartOffer(cartId, languageCode)
    : null
  const data =
    rawData && !(await sessionCanSeePrices()) ? stripOfferPrices(rawData) : rawData

  return <OfferClient initialData={data} />
}
