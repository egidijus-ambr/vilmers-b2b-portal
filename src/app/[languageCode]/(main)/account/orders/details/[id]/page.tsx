import { notFound, redirect } from "next/navigation"
import { requireAccountCustomer, sessionCanSeePrices } from "@lib/data/account-page"
import { stripOrderDetailPrices } from "@lib/util/strip-prices"
import { retrieveOrder } from "@lib/data/orders"
import { features } from "@lib/features"
import OrderDetailsView from "./order-details-view"

type Props = {
  params: Promise<{ languageCode: string; id: string }>
  searchParams: Promise<{ placed?: string | string[] }>
}

/**
 * Order details: a Server Component. The order is read here, on the server,
 * through the same data function as before, so the page arrives rendered (the
 * route's loading.tsx is the spinner) and there is no client effect, no
 * server action in flight and nothing a router navigation could discard.
 *
 * `?placed=1` (the post-checkout landing) is read here and handed to the view
 * as `initialPlaced`; the param is intentionally left in the URL (see
 * docs/architecture/account-data-loading.md).
 */
export default async function OrderDetailsPage({ params, searchParams }: Props) {
  const { languageCode, id } = await params
  const { placed } = await searchParams

  if (!features.orderDetails) redirect(`/${languageCode}/account/orders`)
  await requireAccountCustomer(languageCode)

  const rawOrder = await retrieveOrder(id)
  if (!rawOrder) notFound()
  const order = (await sessionCanSeePrices())
    ? rawOrder
    : stripOrderDetailPrices(rawOrder)

  return (
    <OrderDetailsView
      order={order}
      initialPlaced={(Array.isArray(placed) ? placed[0] : placed) === "1"}
    />
  )
}
