import { getSessionCustomer } from "@lib/data/session-customer"
import { getAccountScopeKey } from "@lib/data/account-page"
import { listOrdersWithPagination } from "@lib/data/orders"
import { getPricelistExportEnabled } from "@lib/data/pricelist-export-enabled"
import LoginTemplate from "@modules/account/templates/login-template"
import Overview from "@modules/account/components/overview"
import { toOrdersPageState } from "@modules/account/components/orders-table/page-state"

const ORDERS_PAGE_SIZE = 10

export default async function AccountPage() {
  const customer = await getSessionCustomer()

  if (!customer) {
    return <LoginTemplate />
  }

  const [orders, pricelistExportEnabled, ordersScopeKey] = await Promise.all([
    listOrdersWithPagination(ORDERS_PAGE_SIZE, 0),
    getPricelistExportEnabled(),
    getAccountScopeKey(customer),
  ])

  return (
    <Overview
      initialOrders={toOrdersPageState(orders, 1, ORDERS_PAGE_SIZE)}
      ordersScopeKey={ordersScopeKey}
      pricelistExportEnabled={pricelistExportEnabled}
    />
  )
}
