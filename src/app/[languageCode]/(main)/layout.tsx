import { Metadata } from "next"
import { headers } from "next/headers"

import { getSessionCustomer } from "@lib/data/session-customer"
import { getShopSettings } from "@lib/data/shop-settings"
import { getPageByPath, getPageByPathAuthed } from "@lib/data/pages"
import { isPrivatePageResult } from "@lib/furnisystems-sdk"
import { hasLoggedInSessionForRequest } from "@lib/data/v1-transport"
import { getBaseURL } from "@lib/util/env"
import Footer from "@modules/layout/templates/footer"
import Nav from "@modules/layout/templates/nav"
import { supportedLanguages, SupportedLanguage } from "@lib/i18n"
import { CustomerProvider } from "@lib/context/customer-context"
import { ActingCustomerProvider } from "@lib/context/acting-customer-context"
import { ShopSettingsProvider } from "@lib/context/shop-settings-context"
import { CartProvider } from "@lib/context/cart-context"
import TawkToChat from "@modules/common/components/tawk-to-chat"
import { listMenuCategories } from "@lib/data/categories"
import { getFirstCategoryUrl } from "@lib/util/first-category-href"
import { canActForCustomers } from "@lib/util/roles"
import { resolveOrdering } from "@lib/util/ordering"
import { getActingCustomerState, isImpersonatedByManager } from "@lib/data/acting-customer"
import {
  canShowAllProductsToggle,
  getShowAllProductsCookie,
} from "@lib/data/show-all-products"
import { getGoToConfiguratorActive } from "@lib/data/go-to-configurator"
import { GoToConfiguratorProvider } from "@lib/context/go-to-configurator-context"
import { features } from "@lib/features"
import { getNewBadgeDays } from "@lib/data/new-badge-days"
import { NewBadgeProvider } from "@lib/context/new-badge-context"
import { FabricCategoryLabelsProvider } from "@lib/context/fabric-category-labels-context"
import { getFabricCategoryLabels } from "@lib/fabric-category-labels"
import { thirdPartyScriptsAllowed } from "@lib/util/token-url-paths"
import { getOverridesPayload } from "@lib/i18n/overrides"
import { I18nOverridesProvider } from "@lib/i18n/overrides-provider"

export const metadata: Metadata = {
  metadataBase: new URL(getBaseURL()),
}

interface PageLayoutProps {
  children: React.ReactNode
  params: Promise<{ languageCode: string }>
}

export default async function PageLayout({
  children,
  params,
}: PageLayoutProps) {
  console.log("[PageLayout] Starting main page layout...")

  // Request-scoped memo: shared with getActingCustomer and the
  // show-all-products gate, so this render makes one getMe call.
  const customer = await getSessionCustomer()
  console.log(
    "[PageLayout] Customer retrieval result:",
    customer ? "customer found" : "no customer"
  )

  // The ONE resolution of "who am I acting for" for this request: the full
  // customer (palettes, price lists, components, discount) from GET /me +
  // X-Acting-Customer-Id. Client components only read it as props
  // (docs/architecture/acting-customer.md).
  const [{ customer: acting }, impersonated] =
    await Promise.all([
      getActingCustomerState(),
      isImpersonatedByManager(),
    ])

  // May this request order (add to cart / check out)? One server-resolved
  // answer for every entry point (lib/util/ordering.ts).
  const ordering = resolveOrdering({ sessionCustomer: customer, actingCustomer: acting })

  const shopSettings = await getShopSettings()
  console.log(
    "[PageLayout] Shop settings retrieval result:",
    shopSettings ? "shop settings found" : "no shop settings"
  )

  // Extract language from URL parameter
  const resolvedParams = await params
  const language = resolvedParams.languageCode as SupportedLanguage
  const validLanguage = supportedLanguages.includes(language) ? language : "en"

  const headerList = await headers()
  const rawPathname = headerList.get("x-pathname") ?? ""
  // params.slug arrives percent-decoded; x-pathname does not — decode so both
  // derive the same getPageByPath cache key for non-ASCII slugs.
  let pathname = rawPathname
  try {
    pathname = decodeURIComponent(rawPathname)
  } catch {
    // malformed encoding: keep the raw value; worst case chrome renders
  }
  // "/en/catalog-2026" -> "catalog-2026"; "" for the home route.
  const cmsPath = pathname
    .replace(new RegExp(`^/${validLanguage}(?=/|$)`), "")
    .replace(/^\//, "")
  let chromeless = false
  if (cmsPath) {
    const cmsPage = await getPageByPath(cmsPath, validLanguage)
    if (isPrivatePageResult(cmsPage) || cmsPage?.private) {
      // Anonymous lookup only sees the sentinel for a private page. This
      // layout already reads headers() above (line 64), so the whole route
      // subtree is per-request dynamic already - a cookie read here adds no
      // caching regression (unlike a read that would poison the shared
      // unstable_cache Data Cache, which this never touches: getPageByPathAuthed
      // is deliberately uncached). If there's no valid session, keep the
      // current chromeless=false fallback - the page component still enforces
      // the actual auth gate and will redirect to login, so the chrome flash
      // here is irrelevant.
      // Logged in = a usable v1 token (incl. v1-only impersonation) or an
      // unexpired legacy `_furni_jwt` (hasLoggedInSessionForRequest).
      const authedPage = (await hasLoggedInSessionForRequest())
        ? await getPageByPathAuthed(cmsPath, validLanguage)
        : null
      chromeless =
        authedPage && !isPrivatePageResult(authedPage)
          ? Boolean(authedPage.chromeless)
          : false
    } else {
      chromeless = Boolean(cmsPage?.chromeless)
    }
  }

  // Fetch menu categories for navigation
  const categories = chromeless ? [] : await listMenuCategories(validLanguage)

  const [
    canShowAllProducts,
    showAllProductsActive,
    goToConfiguratorActive,
    newBadgeDays,
    fabricCategoryLabels,
    overridesPayload,
  ] = await Promise.all([
      canShowAllProductsToggle(),
      getShowAllProductsCookie(),
      getGoToConfiguratorActive(),
      getNewBadgeDays(),
      getFabricCategoryLabels(validLanguage),
      getOverridesPayload(validLanguage),
    ])

  // Where the customer picker lands after a selection (agents/admins only).
  // Chromeless pages skip the category fetch above, so fetch it here.
  const landingHref = canActForCustomers(customer)
    ? getFirstCategoryUrl(
        shopSettings?.navigation_items,
        chromeless ? await listMenuCategories(validLanguage) : categories,
        validLanguage
      )
    : null

  const canShowGoToConfigurator = canShowAllProducts && features.configurator

  return (
    <I18nOverridesProvider payload={overridesPayload}>
    <CustomerProvider customer={customer}>
      <ActingCustomerProvider key={customer?.id ?? "guest"} actingCustomer={acting} ordering={ordering} isImpersonatedByManager={impersonated} landingHref={landingHref}>
        <ShopSettingsProvider initialShopSettings={shopSettings}>
          <CartProvider>
            <NewBadgeProvider days={newBadgeDays}>
            <FabricCategoryLabelsProvider labels={fabricCategoryLabels}>
            <GoToConfiguratorProvider initialActive={goToConfiguratorActive}>
              {chromeless ? (
                <main className="min-h-screen">{children}</main>
              ) : (
                <div className="flex flex-col min-h-screen">
                  <Nav
                    customer={customer}
                    categories={categories}
                    canShowAllProducts={canShowAllProducts}
                    showAllProductsActive={showAllProductsActive}
                    canShowGoToConfigurator={canShowGoToConfigurator}
                    isImpersonatedByManager={impersonated}
                  />
                  <main className="flex-1">{children}</main>
                  <Footer language={validLanguage} shopSettings={shopSettings} />
                </div>
              )}
            </GoToConfiguratorProvider>
            </FabricCategoryLabelsProvider>
            </NewBadgeProvider>
            {/* Not on token landings (see src/lib/util/token-url-paths.ts). */}
            {!chromeless && features.tawk && thirdPartyScriptsAllowed(rawPathname) && <TawkToChat />}
          </CartProvider>
        </ShopSettingsProvider>
      </ActingCustomerProvider>
    </CustomerProvider>
    </I18nOverridesProvider>
  )
}
