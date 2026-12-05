"use client"

import { useTranslations } from "@lib/i18n"
import { useCustomer } from "@lib/context/customer-context"
import ProfilePhone from "@modules/account/components/profile-phone"
import ProfileBillingAddress from "@modules/account/components/profile-billing-address"
import ProfileEmail from "@modules/account/components/profile-email"
import ProfileName from "@modules/account/components/profile-name"

export default function ProfileView({ regions }: { regions: any[] }) {
  const { customer } = useCustomer()
  const { t } = useTranslations("account")

  // The account layout renders the login view for a guest and the page gates
  // on the session on the server, so this is only a type guard.
  if (!customer) return null

  return (
    <div className="w-full" data-testid="profile-page-wrapper">
      <div className="mb-8 flex flex-col gap-y-4">
        <h1>{t("profile")}</h1>
        <p className="text-base-regular">
          {t("profile-description")}
        </p>
      </div>
      <div className="flex flex-col gap-y-8 w-full">
        <ProfileName customer={customer} />
        <Divider />
        <ProfileEmail customer={customer} />
        <Divider />
        <ProfilePhone customer={customer} />
        <Divider />
        <ProfileBillingAddress customer={customer} regions={regions} />
      </div>
    </div>
  )
}

const Divider = () => {
  return <div className="w-full h-px bg-gray-200" />
}
