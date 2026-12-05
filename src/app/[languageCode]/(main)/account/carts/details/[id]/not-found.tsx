"use client"

import Link from "next/link"
import { useParams } from "next/navigation"
import PageContent from "@modules/common/components/page-content"
import { useTranslations } from "@lib/i18n"

/** Missing / not-yours / unreadable cart (getCartDetail answers null for all). */
export default function CartNotFound() {
  const { t } = useTranslations("account")
  const params = useParams()
  const languageCode = params?.languageCode as string

  return (
    <PageContent>
      <div data-testid="cart-details-error" className="mb-8 flex flex-col gap-y-4">
        <h1 className="font-medium text-dark-blue">{t("cart-details")}</h1>
        <p className="text-sm text-red-600">{t("cart-not-found")}</p>
        <Link
          href={`/${languageCode}/account/carts`}
          className="w-fit px-4 py-2 bg-dark-blue text-white hover:opacity-90 transition-opacity"
        >
          {t("back-to-carts")}
        </Link>
      </div>
    </PageContent>
  )
}
