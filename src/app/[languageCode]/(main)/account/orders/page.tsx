import { getAccountScopeKey, requireAccountCustomer } from "@lib/data/account-page"
import { listOrdersWithPagination } from "@lib/data/orders"
import { toOrdersPageState } from "@modules/account/components/orders-table/page-state"
import OrdersView from "./orders-view"

const PAGE_SIZE = 10

export default async function OrdersPage({
  params,
}: {
  params: Promise<{ languageCode: string }>
}) {
  const { languageCode } = await params
  const customer = await requireAccountCustomer(languageCode)

  const [orders, scopeKey] = await Promise.all([
    listOrdersWithPagination(PAGE_SIZE, 0),
    getAccountScopeKey(customer),
  ])

  return (
    <OrdersView
      initialData={toOrdersPageState(orders, 1, PAGE_SIZE)}
      pageSize={PAGE_SIZE}
      scopeKey={scopeKey}
    />
  )
}
