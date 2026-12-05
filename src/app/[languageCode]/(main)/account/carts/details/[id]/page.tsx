import { notFound } from "next/navigation"
import { requireAccountCustomer } from "@lib/data/account-page"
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
  const cart = Number.isInteger(cartId) ? await getCartDetail(cartId) : null
  if (!cart) notFound()

  return <CartDetailsView detailCart={cart} />
}
