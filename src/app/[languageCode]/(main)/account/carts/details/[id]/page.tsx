import { notFound } from "next/navigation"
import { requireAccountCustomer, sessionCanSeePrices } from "@lib/data/account-page"
import { stripCartPrices } from "@lib/util/strip-prices"
import { getCartDetail } from "@lib/data/carts"
import CartDetailsView from "./cart-details-view"

export default async function CartDetailsPage({
  params,
}: {
  params: Promise<{ languageCode: string; id: string }>
}) {
  const { languageCode, id } = await params
  await requireAccountCustomer(languageCode)

  const cartId = Number(id)
  const rawCart = Number.isInteger(cartId) ? await getCartDetail(cartId) : null
  if (!rawCart) notFound()
  const cart = (await sessionCanSeePrices()) ? rawCart : stripCartPrices(rawCart)

  return <CartDetailsView detailCart={cart} />
}
