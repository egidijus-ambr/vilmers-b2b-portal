import { requireAccountCustomer } from "@lib/data/account-page"
import { listCarts } from "@lib/data/carts"
import CartsView from "./carts-view"

export default async function CartsPage({
  params,
}: {
  params: Promise<{ languageCode: string }>
}) {
  const { languageCode } = await params
  await requireAccountCustomer(languageCode)

  return <CartsView carts={await listCarts()} />
}
