"use client"

import CartsTable from "@modules/account/components/carts-table"
import PageContent from "@modules/common/components/page-content"
import PageHeader from "@modules/common/components/page-header"
import { useTranslations } from "@lib/i18n"
import type { CartSummary } from "@lib/furnisystems-sdk/modules/cart/types"

export default function CartsView({ carts }: { carts: CartSummary[] }) {
  const { t } = useTranslations("account")

  const breadcrumbItems = [
    { label: t("breadcrumb-home"), href: "/" },
    { label: t("breadcrumb-my-profile"), href: "/account" },
    { label: t("breadcrumb-carts"), href: null },
  ]

  return (
    <>
      <PageHeader
        title={t("carts")}
        description={t("carts-description")}
        breadcrumbItems={breadcrumbItems}
        level="h2"
      />
      <PageContent noPaddingX>
        <CartsTable carts={carts} hideTitle />
      </PageContent>
    </>
  )
}
