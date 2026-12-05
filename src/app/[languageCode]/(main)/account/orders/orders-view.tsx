"use client"

import OrdersTable from "@modules/account/components/orders-table"
import type { OrdersPageState } from "@modules/account/components/orders-table/page-state"
import PageContent from "@modules/common/components/page-content"
import PageHeader from "@modules/common/components/page-header"
import { useTranslations } from "@lib/i18n"

export default function OrdersView({
  initialData,
  pageSize,
  scopeKey,
}: {
  initialData: OrdersPageState
  pageSize: number
  scopeKey: string
}) {
  const { t } = useTranslations("account")

  const breadcrumbItems = [
    { label: t("breadcrumb-home"), href: "/" },
    { label: t("breadcrumb-my-profile"), href: "/account" },
    { label: t("breadcrumb-orders-history"), href: null },
  ]

  return (
    <>
      <PageHeader
        title={t("orders")}
        description={t("orders-description")}
        breadcrumbItems={breadcrumbItems}
        level="h2"
      />
      <PageContent noPaddingX>
        <OrdersTable
          key={scopeKey}
          initialData={initialData}
          pageSize={pageSize}
          hideTitle
        />
      </PageContent>
    </>
  )
}
