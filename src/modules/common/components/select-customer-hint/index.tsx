"use client"

import { useTranslations } from "@lib/i18n"

/**
 * "Select a customer to order", shown next to a disabled add-to-cart while an
 * agent / manager / admin has nobody selected (lib/util/ordering.ts). The
 * link opens the header customer picker.
 */
export default function SelectCustomerHint() {
  const { t } = useTranslations("common")
  const openPicker = () => {
    const picker = document.querySelector<HTMLElement>(
      '[data-testid="customer-selector"]'
    )
    if (!picker) return
    picker.scrollIntoView({ block: "center", behavior: "smooth" })
    picker.click()
  }
  return (
    <p className="text-sm text-dark-blue" role="status" data-testid="select-customer-hint">
      {t("select-customer-to-order")}{" "}
      <button
        type="button"
        onClick={openPicker}
        className="underline underline-offset-2 hover:text-gold"
        data-testid="select-customer-hint-open"
      >
        {t("select-customer-open-picker")}
      </button>
    </p>
  )
}
