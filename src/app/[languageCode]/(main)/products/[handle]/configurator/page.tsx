import { redirect, notFound } from "next/navigation"
import { getProductByPermalink } from "@lib/data/furnisystems-products"
import { listMenuCategories } from "@lib/data/categories"
import { getShowAllProductsActive } from "@lib/data/show-all-products"
import { BreadcrumbBar, BreadcrumbItem } from "@modules/common/components/breadcrumb"
import ConfiguratorPageClient from "./configurator-page-client"
import { features } from "@lib/features"
import { isStandardType } from "@lib/util/standard-product"
import { getServerT, type SupportedLanguage } from "@lib/i18n"

type Props = {
  params: Promise<{ handle: string; languageCode: string }>
}

export default async function ConfiguratorPage({ params }: Props) {
  const { handle, languageCode } = await params
  const t = await getServerT("account", languageCode as SupportedLanguage)
  const tc = await getServerT("common", languageCode as SupportedLanguage)

  if (!features.configurator) {
    redirect(`/${languageCode}/products/${handle}`)
  }

  const [showAllProducts, menuCategories] = await Promise.all([
    getShowAllProductsActive(),
    listMenuCategories(languageCode),
  ])

  const product = await getProductByPermalink(handle, languageCode)

  if (!product) {
    notFound()
  }

  // A STANDARD (simple) product is an advanced product with nothing to
  // configure: its page is the plain product page.
  const isAdvancedProduct =
    (product.type === "ADVANCED_PRODUCT" || !!product.advanced_product) &&
    !isStandardType(product.advanced_product?.advanced_product_type)

  if (!isAdvancedProduct) {
    redirect(`/${languageCode}/products/${handle}`)
  }

  // Build breadcrumbs: Home → category chain → Product (clickable) → Configurator (unclickable)
  const isAdvanced = isAdvancedProduct
  const profiles = isAdvanced
    ? product.advanced_product?.advanced_product_profiles ?? []
    : product.single_product?.product_profiles ?? []
  const profile = profiles[0]
  const productTitle = profile?.name ?? t("product")

  const rootCategory = menuCategories.find((c) => c.is_root_category)

  const breadcrumbs: BreadcrumbItem[] = [{ label: t("breadcrumb-home"), href: "/" }]

  if (product.primary_category) {
    const chain: typeof product.primary_category[] = []
    let current: typeof product.primary_category | null = product.primary_category
    while (current) {
      chain.push(current)
      current = current.parent_category ?? null
    }
    chain.reverse()

    const hasRoot =
      rootCategory && chain.some((c) => c.id === rootCategory.id)

    if (!hasRoot && rootCategory) {
      const rootProfile = rootCategory.category_profiles?.[0]
      if (rootProfile) {
        const permalink = rootProfile.meta_information?.permalink
        breadcrumbs.push({
          label: rootProfile.name,
          href: permalink ? `/categories/${permalink}` : null,
        })
      }
    }

    for (const cat of chain) {
      const catProfile = cat.category_profiles?.[0]
      if (catProfile) {
        const permalink = catProfile.meta_information?.permalink
        breadcrumbs.push({
          label: catProfile.name,
          href: permalink ? `/categories/${permalink}` : null,
        })
      }
    }
  }

  // Product crumb is clickable (links back to PDP); Configurator is the unclickable current page
  breadcrumbs.push({ label: productTitle, href: `/products/${handle}` })
  breadcrumbs.push({ label: tc("configurator"), href: null })

  return (
    <>
      <BreadcrumbBar items={breadcrumbs} />
      <div className="w-full">
        <ConfiguratorPageClient
          productContainerId={product.id}
          languageCode={languageCode}
          showAllProducts={showAllProducts}
          handle={handle}
        />
      </div>
    </>
  )
}
