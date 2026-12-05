"use client"

import { useState } from "react"
import { OrderDetail } from "@lib/furnisystems-sdk/modules/customer/types"
import OrderDetailsTemplate from "@modules/account/components/order-details"
import PageContent from "@modules/common/components/page-content"
import PageHeader from "@modules/common/components/page-header"
import OrderPlacedBanner from "@modules/account/components/order-placed-banner"
import { useTranslations } from "@lib/i18n"

export default function OrderDetailsView({
  order,
  initialPlaced,
}: {
  order: OrderDetail
  initialPlaced: boolean
}) {
  const { t } = useTranslations("account")
  // Dismissal is local state only: nothing here touches the router.
  const [showPlacedBanner, setShowPlacedBanner] = useState(initialPlaced)

  const breadcrumbItems = [
    { label: t("breadcrumb-home"), href: "/" },
    { label: t("breadcrumb-my-profile"), href: "/account" },
    { label: t("breadcrumb-orders-history"), href: "/account/orders" },
    { label: `#${order.display_id}`, href: null },
  ]

  return (
    <>
      <PageHeader
        title={t("order-details")}
        breadcrumbItems={breadcrumbItems}
        level="h2"
      />
      <PageContent>
        {showPlacedBanner && (
          <OrderPlacedBanner onClose={() => setShowPlacedBanner(false)} />
        )}
        <OrderDetailsTemplate order={order} />
      </PageContent>
    </>
  )
}
