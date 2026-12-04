import { Metadata } from "next"
import { notFound } from "next/navigation"
import { getServerT, type SupportedLanguage } from "@lib/i18n"
import { getProductByPermalink } from "@lib/data/furnisystems-products"
import { listMenuCategories, enrichContentBlocksWithTileCategories } from "@lib/data/categories"
import { getShowAllProductsActive } from "@lib/data/show-all-products"
import { getProductCatalogues } from "@lib/data/product-catalogues"
import { enrichContentBlocksWithProducts } from "@lib/data/products"
import { enrichContentBlocksWithPages } from "@lib/data/pages"
import { FurnisystemsProductDetail } from "@lib/furnisystems-sdk/modules/products/types"
import type { LinkedProductType, ProductContainer } from "@lib/furnisystems-sdk/modules/products/types"
import type { CatalogueFile } from "@lib/furnisystems-sdk/modules/product-catalogues/types"
import type { CategoryData, ContentBlock } from "@lib/furnisystems-sdk"
import ProductTemplate, { ProductPageData } from "@modules/products/templates"
import { BreadcrumbItem } from "@modules/common/components/breadcrumb"
import type { ProductPageFeature } from "@modules/products/components/product-feature-section"
import type { ComfortItemData, ComfortGroupData, ComfortSectionData } from "@modules/products/components/comfort-section"
import type { ContentBlockData } from "@modules/home/components/content-block/types"
import { activeThemeName } from "themes"
import { isStandardType } from "@lib/util/standard-product"

const brand = activeThemeName.charAt(0).toUpperCase() + activeThemeName.slice(1)

export type LinkedProductGroup = {
  type: LinkedProductType
  products: ProductContainer[]
}

type Props = {
  params: Promise<{ handle: string; languageCode: string }>
}

function mapFurnisystemsProduct(
  container: FurnisystemsProductDetail,
  languageCode: string,
  rootCategory: CategoryData | undefined,
  showAllProducts: boolean = false,
  handle: string = "",
  catalogues: CatalogueFile[] = [],
  // Hydrated content blocks (config + products/categories/grid_pages already
  // resolved by enrichContentBlocksWith* in ProductPage below), already
  // self-excluded. Falls back to the raw, un-hydrated blocks so callers that
  // don't hydrate (if any) don't crash — but product_grid/page_grid/
  // category_tiles blocks won't render their items in that case.
  contentBlocks: ContentBlockData[] | undefined,
  labels: { home: string; product: string }
): ProductPageData {
  const isAdvanced = container.type === "ADVANCED_PRODUCT" || !!container.advanced_product
  // A STANDARD (simple) product is stored as an advanced product but is
  // presented as a plain product: price, quantity, add to cart, no
  // configurator.
  const standardFacts = isStandardType(
    container.advanced_product?.advanced_product_type
  )
    ? container.advanced_product?.standard ?? null
    : null

  const profiles = isAdvanced
    ? container.advanced_product?.advanced_product_profiles ?? []
    : container.single_product?.product_profiles ?? []

  const profile = profiles[0]

  // Category codes that scope the S3 photo lookup (strict, no fallback):
  // unique non-empty codes of the m2m categories plus the primary category.
  const photoCategoryCodes = Array.from(
    new Set(
      [
        ...(container.categories ?? []).map((c) => c.code),
        container.primary_category?.code,
      ]
        .map((code) => code?.trim())
        .filter((code): code is string => !!code)
    )
  )

  const child = container.advanced_product ?? container.single_product
  const galleryImages = child?.gallery_photos?.length
    ? child.gallery_photos
    : child?.category_photo
      ? [child.category_photo]
      : []

  // Build breadcrumbs (hrefs without language prefix — LocalizedClientLink adds it)
  const breadcrumbs: BreadcrumbItem[] = [{ label: labels.home, href: "/" }]

  if (container.primary_category) {
    // Walk up the parent chain, collect ancestors
    const chain: typeof container.primary_category[] = []
    let current: typeof container.primary_category | null = container.primary_category
    while (current) {
      chain.push(current)
      current = current.parent_category ?? null
    }
    // Reverse so it goes root → ... → primary_category
    chain.reverse()

    // Check if root is already in the chain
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

  breadcrumbs.push({ label: profile?.name ?? labels.product, href: null })

  // Map product features (select correct language profile)
  const features: ProductPageFeature[] = (container.product_features ?? [])
    .map(f => {
      const featureProfile = f.product_feature.product_feature_profiles.find(
        p => p.language.toLowerCase() === languageCode.toLowerCase()
      ) ?? f.product_feature.product_feature_profiles[0]

      if (!featureProfile) return null

      return {
        name: featureProfile.name,
        description: featureProfile.description ?? null,
        imageUrl: f.product_feature.photo?.src_xs ?? f.product_feature.photo?.src ?? null,
      }
    })
    .filter((f): f is ProductPageFeature => f !== null)

  // Group linked products by type
  const linkedProductGroups: LinkedProductGroup[] = []
  if (container.linked_products_as_source) {
    const groupMap = new Map<LinkedProductType, ProductContainer[]>()
    for (const lp of container.linked_products_as_source) {
      const type = lp.link_type as LinkedProductType
      if (!groupMap.has(type)) groupMap.set(type, [])
      groupMap.get(type)!.push(lp.target_product)
    }
    Array.from(groupMap.entries()).forEach(([type, products]) => {
      linkedProductGroups.push({ type, products })
    })
  }

  const DESIGN_COMFORT = 'design-comfort'

  let comfortData: ComfortSectionData | null = null

  const componentAssociations = container.advanced_product?.additional_component_to_advanced_product ?? []

  // Find wrapper component in the design-comfort group
  const comfortWrappers = componentAssociations
    .map(a => a.additional_component)
    .filter(c => c.additional_component_group?.code === DESIGN_COMFORT && c.is_wrapper)

  if (comfortWrappers.length > 0) {
    // Section title from the group (same for all wrappers in design-comfort)
    const groupName = comfortWrappers[0].additional_component_group
      ?.additional_component_group_profiles?.[0]?.name ?? 'Comfort'
    const sectionTitle = groupName.includes(' / ') ? groupName.split(' / ').pop()! : groupName

    const groups: ComfortGroupData[] = comfortWrappers.map(wrapper => {
      const wrapperProfile = wrapper.additional_component_profiles?.[0]

      const includedLinks = (wrapper.linked_components_source ?? [])
        .filter(link => link.link_type === 'INCLUDES')
        .sort((a, b) => a.display_order - b.display_order)

      // Wrapper components only group the items below them - their own code
      // (e.g. "BICHON:1L.1Z") is internal, so hide it. A non-wrapper component
      // keeps its name visible.
      const isWrapper = !!wrapper.is_wrapper && includedLinks.length > 0
      const groupTitle = isWrapper ? '' : (wrapperProfile?.name ?? '')

      const items: ComfortItemData[] = includedLinks.map(link => {
        const target = link.target_component
        const profile = target.additional_component_profiles?.[0]
        return {
          name: profile?.name ?? target.code ?? '',
          description: profile?.description ?? null,
          imageUrl: target.image?.src_md ?? target.image?.src ?? null,
        }
      })

      return { title: groupTitle, items }
    }).filter(g => g.items.length > 0)

    if (groups.length > 0) {
      comfortData = { title: sectionTitle, groups }
    }
  }

  return {
    id: String(container.id),
    title: profile?.name ?? labels.product,
    description: profile?.description ?? null,
    images: galleryImages,
    productName: profile?.name ?? null,
    photoCategoryCodes,
    breadcrumbs,
    features,
    catalogues,
    linkedProductGroups,
    comfortData,
    contentBlocks: contentBlocks ?? ((container.content_blocks ?? []) as unknown as ContentBlockData[]),
    languageCode,
    isAdvancedProduct: isAdvanced && !isStandardType(container.advanced_product?.advanced_product_type),
    standard: standardFacts
      ? {
          price: standardFacts.unit_price,
          listPrice: standardFacts.price,
          minimumOrderQuantity: standardFacts.minimum_order_quantity ?? 1,
          outOfStock: standardFacts.out_of_stock,
          family: standardFacts.family ?? null,
        }
      : null,
    productContainerId: container.id,
    showAllProducts,
    handle,
  }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { handle, languageCode } = await params
  const t = await getServerT("account", languageCode as SupportedLanguage)
  const tc = await getServerT("common", languageCode as SupportedLanguage)
  const product = await getProductByPermalink(handle, languageCode)

  if (!product) {
    return { title: tc("product-not-found") }
  }

  const isAdvanced = product.type === "ADVANCED_PRODUCT" || !!product.advanced_product
  const profile = isAdvanced
    ? product.advanced_product?.advanced_product_profiles?.[0]
    : product.single_product?.product_profiles?.[0]

  const shortDesc = !isAdvanced
    ? (product.single_product?.product_profiles?.[0]?.short_description ?? null)
    : null

  const heroChild = product.advanced_product ?? product.single_product
  const heroImage = heroChild?.category_photo ?? heroChild?.gallery_photos?.[0] ?? null

  const productTitle = profile?.name ?? t("product")

  const ogImages = heroImage?.src
    ? [
        {
          url: heroImage.src,
          width: 1200,
          height: 630,
          alt: `${productTitle} - ${brand}`,
        },
      ]
    : undefined

  return {
    title: productTitle,
    description: shortDesc ?? profile?.description ?? "",
    ...(ogImages && {
      openGraph: {
        images: ogImages,
      },
      twitter: {
        card: "summary_large_image",
        images: [heroImage!.src],
      },
    }),
  }
}

export default async function ProductPage({ params }: Props) {
  const { handle, languageCode } = await params
  const tAccount = await getServerT("account", languageCode as SupportedLanguage)
  const showAllProducts = await getShowAllProductsActive()
  const [product, menuCategories] = await Promise.all([
    getProductByPermalink(handle, languageCode),
    listMenuCategories(languageCode),
  ])

  if (!product) {
    notFound()
  }

  const rootCategory = menuCategories.find((c) => c.is_root_category)

  // Hydrate raw content blocks the same way CMS pages do ([...slug]/page.tsx)
  // — config-driven per block type, and customer-scoped for product_grid
  // (server-side visibility on v1; getCustomerFilterData() on the GraphQL
  // path inside enrichContentBlocksWithProducts), so this must run per-request and never
  // be wrapped in unstable_cache.
  let contentBlocks: ContentBlock[] = product.content_blocks ?? []
  contentBlocks = await enrichContentBlocksWithTileCategories(
    contentBlocks,
    languageCode
  )
  contentBlocks = await enrichContentBlocksWithProducts(
    contentBlocks,
    languageCode
  )
  contentBlocks = await enrichContentBlocksWithPages(contentBlocks, languageCode)

  // Self-exclusion: an admin can pick a product into a manual product_grid
  // block that is ALSO attached to that same product's own PDP (via
  // `product_containers`, which is independent of the grid picks now that
  // grid contents live in `grid_product_containers`). When that happens the
  // grid's hydrated `products` legitimately includes the current product —
  // filter it out here so a PDP never shows itself in its own grid.
  // PDP-only. CMS pages have no "current product" concept and must not be
  // affected, so this stays out of enrichContentBlocksWithProducts itself.
  contentBlocks = contentBlocks.map((block) =>
    block.type === "product_grid" && block.products
      ? {
          ...block,
          products: block.products.filter((p) => p.id !== product.id),
        }
      : block
  )

  // Only the catalogue PDFs attached to THIS product container (its
  // ProductFile rows) - never looked up by name, which is not unique.
  const catalogues = await getProductCatalogues(product.id)

  const productData = mapFurnisystemsProduct(
    product,
    languageCode,
    rootCategory,
    showAllProducts,
    handle,
    catalogues,
    contentBlocks as unknown as ContentBlockData[],
    { home: tAccount("breadcrumb-home"), product: tAccount("product") }
  )

  return <ProductTemplate product={productData} />
}
