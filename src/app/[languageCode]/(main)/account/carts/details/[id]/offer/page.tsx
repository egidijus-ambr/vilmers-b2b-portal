import { requireAccountCustomer } from "@lib/data/account-page"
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
  const data = Number.isInteger(cartId) ? await getCartOffer(cartId, languageCode) : null

  return <OfferClient initialData={data} />
}
