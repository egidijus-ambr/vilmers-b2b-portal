import { requireAccountCustomer } from "@lib/data/account-page"
import { listRegions } from "@lib/data/regions"
import ProfileView from "./profile-view"

export default async function ProfilePage({
  params,
}: {
  params: Promise<{ languageCode: string }>
}) {
  const { languageCode } = await params
  await requireAccountCustomer(languageCode)

  const regions = (await listRegions().catch(() => null)) ?? []

  return <ProfileView regions={regions} />
}
