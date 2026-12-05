"use client"

import Link from "next/link"
import { useParams } from "next/navigation"
import PageContent from "@modules/common/components/page-content"
import { useTranslations } from "@lib/i18n"

/** Missing / not-yours / unreadable order (retrieveOrder answers null for all). */
export default function OrderNotFound() {
  const { t } = useTranslations("account")
  const params = useParams()
  const languageCode = params?.languageCode as string

  return (
    <PageContent>
      <div data-testid="order-details-error" className="mb-8 flex flex-col gap-y-4">
        <h1 className="font-medium text-dark-blue">{t("order-details")}</h1>
        <p className="text-sm text-red-600">{t("order-not-found")}</p>
        <Link
          href={`/${languageCode}/account/orders`}
          className="w-fit px-4 py-2 bg-dark-blue text-white hover:opacity-90 transition-opacity"
        >
          {t("back-to-orders")}
        </Link>
      </div>
    </PageContent>
  )
}
