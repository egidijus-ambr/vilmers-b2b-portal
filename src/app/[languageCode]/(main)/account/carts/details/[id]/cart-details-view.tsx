"use client"

import { useRouter, useParams } from "next/navigation"
import { useState } from "react"
import { FurnisystemsCart } from "@lib/furnisystems-sdk/modules/cart/types"
import { useCart } from "@lib/context/cart-context"
import CartTemplate from "@modules/cart/templates"
import PageContent from "@modules/common/components/page-content"
import PageHeader from "@modules/common/components/page-header"
import Button from "@modules/common/components/button"
import { useTranslations } from "@lib/i18n"

export default function CartDetailsView({
  detailCart,
}: {
  detailCart: FurnisystemsCart
}) {
  const router = useRouter()
  const params = useParams()
  const { t } = useTranslations("account")
  const { cart: activeCart, switchActiveCart } = useCart()

  const [switching, setSwitching] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const languageCode = params?.languageCode as string

  const isActiveCart = detailCart.isActive || detailCart.id === activeCart?.id

  const handleUseCart = async () => {
    if (isActiveCart) {
      router.push(`/${languageCode}/cart`)
      return
    }
    setSwitching(true)
    const res = await switchActiveCart(detailCart.id)
    setSwitching(false)
    if (res.ok) {
      router.push(`/${languageCode}/cart`)
    } else {
      setError(res.error ?? null)
    }
  }

  const title = detailCart.name || t("untitled-cart")

  const breadcrumbItems = [
    { label: t("breadcrumb-home"), href: "/" },
    { label: t("breadcrumb-my-profile"), href: "/account" },
    { label: t("breadcrumb-carts"), href: "/account/carts" },
    { label: title, href: null },
  ]

  return (
    <>
      <PageHeader title={title} breadcrumbItems={breadcrumbItems} level="h2" />
      <PageContent>
        {error && (
          <p data-testid="cart-details-error" className="mb-4 text-sm text-red-600">
            {error}
          </p>
        )}
        <CartTemplate items={detailCart.items} readOnly summaryTitle={t("cart-summary")}>
          <div className="flex flex-col gap-3">
            <Button
              className="w-full"
              onClick={handleUseCart}
              disabled={switching}
              data-testid="cart-detail-use-button"
            >
              {t("use-this-cart")}
            </Button>
            <Button
              variant="outline"
              className="w-full"
              onClick={() =>
                router.push(
                  `/${languageCode}/account/carts/details/${detailCart.id}/offer`
                )
              }
              data-testid="cart-detail-offer-button"
            >
              {t("preview-offer-pdf")}
            </Button>
          </div>
        </CartTemplate>
      </PageContent>
    </>
  )
}
