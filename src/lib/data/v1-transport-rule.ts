/**
 * Which backend API serves a request: REST v1 or the legacy GraphQL path.
 * ONE rule for every migrated surface (portal REST migration slices 1, 2,
 * 4, 5, 6, 7): catalogue listings, the product page (+ linked products), the
 * configurator data, taxonomy (menu, category, collection, category tiles),
 * CMS pages (by path / code / slug, page grids), content-block config, the
 * shop settings, the public forms, the BFF proxies under /api (invoice,
 * customer files, Tawk hash), orders, palettes, the agent's customer
 * selector, the acting customer, the current user and the "show all
 * products" gate, the claims link, and (slices 8 / 9) the carts, cart
 * lines and cart offers (./carts.ts, ./offer-pdf.ts via ./carts-v1.ts), the
 * checkout (./checkout.ts: GET /me/addresses, POST /me/orders), and
 * (slice 11) the price-list export data (GET /me/pricelist-export,
 * src/lib/util/pricelist-export-source.ts; the portal still builds the
 * workbook).
 *
 * Caller-independent reads (category menu, categories by id, the default
 * price list, and the settings values that do not depend on the session:
 * new_badge_days, pricelist switches, low-stock threshold) always use v1
 * WITHOUT a bearer: there is nothing session-specific to keep on GraphQL.
 *
 * ONE extra condition, configurator data only (selectConfiguratorTransport):
 * a v1 session whose login has prices DISABLED (GET /auth/session
 * `features.prices === false`) keeps the GraphQL configurator call, because
 * v1 serves it null amounts and the configurator / add-to-cart still price
 * on the client. DELETE WHEN CARTS ARE PRICED ON THE SERVER.
 *
 * Rule (owner decision; no environment switch, no feature flag):
 *   - a usable v1 access token                         -> v1
 *   - a true guest: no v1 session AND no `_furni_jwt`  -> v1 for the
 *       catalogue (the guest catalogue); "guest" for identity surfaces (no
 *       backend call at all: no customer, no orders, no palettes)
 *   - anything else                                    -> graphql
 *       a `_furni_jwt` without a usable v1 token: legacy-only logins
 *       (cookies set by the former GraphQL verify of old JWT-shaped magic
 *       links, before that verify moved to v1; no new ones are created) and
 *       a v1 session that still `needs-refresh` after the
 *       refresh-on-demand attempt (src/lib/v1-session/on-demand.ts: renders
 *       cannot refresh; route handlers and server actions can). Also
 *       `needs-refresh` WITHOUT `_furni_jwt`: not a true guest (the refresh
 *       token belongs to a login). "graphql" there only names the
 *       non-v1 branch: NO GraphQL request is sent without a `_furni_jwt`
 *       (legacyGraphqlFallback; every dispatcher gates its GraphQL entry on
 *       it): catalogue / configurator / identity fail closed for that one
 *       request, CMS reads take the guest v1 read (./v1-dispatch.ts).
 *   A v1-only session (v1 cookies, no `_furni_jwt`: an impersonation
 *   exchanged with `includeLegacyToken: false`, src/lib/v1-session/
 *   impersonation.ts, or an old JWT-shaped magic link, which is verified on
 *   v1 with `includeLegacyToken: false`, src/lib/v1-session/magic-link.ts)
 *   is a full login: "ok" -> v1. Both clear a previous `_furni_jwt` on
 *   success. Normal (v1-format) magic links still store both tokens
 *   (magic-link.ts NORMAL_LINK_INCLUDES_LEGACY_TOKEN). There is no orphan rule
 *   any more (effectiveV1Status keeps the status): every path that ends the
 *   GraphQL login also ends the v1 session (signout, /api/clear-session,
 *   cleanupInvalidSession, D5), so v1 cookies without `_furni_jwt` no
 *   longer mean "the GraphQL side ended the login".
 *   Without `_furni_jwt` there is nothing to fall back to: a v1 401 on an
 *   identity call fails closed (./me-v1.ts runIdentityCall), and checkout
 *   never sends GraphQL createNewOrder (selectCheckoutTransport).
 *
 * A v1 401 on a call made under "v1" re-routes that one call to the GraphQL
 * path (the "usable token" premise was false) when a `_furni_jwt` is present
 * (legacyGraphqlFallback); without one it fails closed (CMS: guest v1
 * read). Every other v1 failure fails closed on the v1 path (no data), never
 * by switching identity.
 *
 * TEMPORARY. Delete the GraphQL path once every session has a usable v1
 * access token (impersonation on v1 = 2c-4 is live, then the 2c-5 soak and
 * the D2 forced re-login). The decision lives only here; to remove it:
 *   1. make selectV1Transport return "v1" and selectIdentityTransport return
 *      "v1" / "guest" (or delete both and the `transport` / `identity`
 *      fields of ./v1-transport.ts);
 *   2. drop every 401 arm that calls the GraphQL path:
 *      ./catalog-v1.ts runCatalogListing (the `graphql` parameter),
 *      ./me-v1.ts runIdentityCall (the `graphql` parameter),
 *      src/lib/util/session-validation.ts validateSession (the getMe branch),
 *      src/app/api/{orders/[id]/invoice,customer-files/[id],tawk-hash}/route.ts
 *      (the legacy-REST branch and its `_furni_jwt` read);
 *   3. delete the GraphQL helpers:
 *      ./{category-products,collection-products,search-products,
 *      category-filters,products}.ts `*Graphql` + the transport check in
 *      products.ts enrichContentBlocksWithProducts;
 *      ./orders.ts `*Graphql`, ./fabric-palettes.ts getFabricPalettesGraphql,
 *      ./customer-search.ts searchCustomersGraphql,
 *      ./acting-customer.ts actingCustomerGraphql,
 *      ./show-all-products.ts canShowAllProductsGraphql + the token decode in
 *      isImpersonatedByManager (acting-customer.ts);
 *      and the SDK methods they call (sdk.customer.getMe / getCustomerOrders /
 *      getCustomerOrderById / getFabricPalettes* / searchCustomers);
 *   4. src/lib/data/customer.ts getClaimsLink: drop its `graphql` arm
 *      (GET /me/claims-link is the v1 path) and the SDK getClaimsLink.
 *   5. slices 2, 4, 5 (product page, configurator, taxonomy, CMS, settings,
 *      forms): drop the GraphQL arms of
 *      ./furnisystems-products.ts getProductByPermalinkGraphql (and the
 *      getCustomerFilterData call in it),
 *      ./configurator.ts getConfiguratorDataGraphql,
 *      ./cms-v1.ts runCmsCall (the `graphql` parameter),
 *      ./{categories,collection,pages,shop-settings,email-signup,partner}.ts
 *      `*Graphql`, and the SDK modules they call (sdk.categories,
 *      sdk.collections, sdk.pages, sdk.shopSettings, products
 *      getProductByPermalink / getConfiguratorData,
 *      src/configurator/queries/configurator-queries.ts).
 *      ./anonymous-product-tags.ts and ./default-pricelist.ts are then only
 *      read by GraphQL arms (getCustomerFilterData): delete them with step 3.
 *   6. selectConfiguratorTransport's prices-disabled arm: delete when carts
 *      are priced on the server (then a login without prices needs no
 *      client-side amounts and takes v1 like everyone else).
 *   7. slices 8 / 9 (carts, offers): drop the `graphql` arms in
 *      ./carts.ts and ./offer-pdf.ts (runCartCall in ./carts-v1.ts then
 *      only needs the v1 arm) and the SDK modules sdk.cart and
 *      sdk.offerPdf.
 *   8. slice 11 (price-list export data, GET /me/pricelist-export):
 *      src/lib/util/pricelist-export-source.ts resolveExportSource: drop the
 *      `graphql` arm (graphqlSource); src/lib/util/pricelist-export-jobs.ts:
 *      make `prefetched` required and delete computeFingerprintResult, the
 *      fpMemo / fpInFlight state and the joined-fetch re-query;
 *      src/lib/util/pricelist-export-context.ts localPriceListId /
 *      localTagIds; src/lib/data/pricelist.ts getPriceListName; the SDK
 *      products getSofaPricelistExportProducts (+ its document, its
 *      buildComponentPricedBranch helper, and buildWhereFilter if nothing
 *      else uses it).
 *   9. checkout (POST /me/orders, GET /me/addresses): delete
 *      ./checkout-graphql.ts, src/modules/checkout/templates/checkout-form/
 *      legacy-graphql-order.ts, src/modules/checkout/queries/
 *      checkout-queries.ts, placeOrderGraphqlAction and the `useGraphql`
 *      answer in ./checkout.ts / ./checkout-types.ts, and the `graphql` arm
 *      of ./checkout-v1.ts runCheckoutCall.
 *  10. magic links: the login flow itself sends no GraphQL (both link
 *      shapes verify on v1; the GraphQL verifyMagicLinkForB2BCustomer path
 *      is gone). Set NORMAL_LINK_INCLUDES_LEGACY_TOKEN to false in
 *      src/lib/v1-session/magic-link.ts so normal links stop minting
 *      `_furni_jwt` too, then remove the switch.
 *
 * Pure, no imports: unit-tested by scripts/verify-catalog-v1.ts and
 * scripts/verify-identity-v1.ts.
 */
export type V1Transport = "v1" | "graphql"
/** Identity surfaces: a true guest makes no backend call at all. */
export type IdentityTransport = "v1" | "graphql" | "guest"

export type V1SessionStatus = "ok" | "needs-refresh" | "anonymous"

/**
 * The status the rule sees. Since impersonation runs without a legacy token
 * (v1-only sessions) the v1 status is used as it is, with or without
 * `_furni_jwt` (the former orphan rule turned v1 cookies without
 * `_furni_jwt` into "anonymous"). Kept as the one place to change that.
 */
export function effectiveV1Status(
  status: V1SessionStatus,
  _hasLegacyJwt: boolean
): V1SessionStatus {
  return status
}

/**
 * "Logged in" for the gates that used to read `_furni_jwt` (private CMS
 * pages): a usable v1 token, or an unexpired legacy token.
 */
export function hasLoggedInSession(hasBearer: boolean, legacyJwtUsable: boolean): boolean {
  return hasBearer || legacyJwtUsable
}

/** Catalogue listings (guests are served by v1 too). */
export function selectV1Transport(
  v1Status: V1SessionStatus,
  hasLegacyJwt: boolean
): V1Transport {
  if (v1Status === "ok") return "v1"
  if (v1Status === "anonymous" && !hasLegacyJwt) return "v1"
  return "graphql"
}

/** Who-am-I / orders / palettes / files / selector: no call for a guest. */
export function selectIdentityTransport(
  v1Status: V1SessionStatus,
  hasLegacyJwt: boolean
): IdentityTransport {
  if (v1Status === "ok") return "v1"
  if (v1Status === "anonymous" && !hasLegacyJwt) return "guest"
  return "graphql"
}

/**
 * Checkout (POST /me/orders, GET /me/addresses): the identity rule, with one
 * difference: GraphQL `createNewOrder` is public on the backend (shield
 * `allow`), so the GraphQL arm is ONLY taken with a `_furni_jwt` to send.
 * Anything else that is not v1 (a true guest, a v1-only session whose token
 * is not usable on this request) gets "no-session": nothing is sent.
 *   onV1Unauthorized: what a v1 401 turns into (the 401 is answered before
 *   any write, so a GraphQL retry cannot duplicate an order).
 */
export type CheckoutTransport = "v1" | "graphql" | "no-session"

export function selectCheckoutTransport(
  identity: IdentityTransport,
  hasBearer: boolean,
  hasLegacyJwt: boolean
): CheckoutTransport {
  if (identity === "v1" && hasBearer) return "v1"
  if (identity !== "guest" && hasLegacyJwt) return "graphql"
  return "no-session"
}

/**
 * Whether a call that would take the GraphQL path may actually send it:
 * ONLY with a `_furni_jwt` to send. Without one, GraphQL would go out
 * token-less (a guest call for a logged-in user, and an error once the
 * backend denies GraphQL to everything but legacy sessions). Used at every
 * GraphQL entry of the dispatchers (./v1-dispatch.ts, ./pages.ts,
 * ./configurator.ts, ./products.ts):
 *   - a v1 401 (the token was not usable after all), and
 *   - the "graphql" transport itself, which is also chosen for a v1 session
 *     that `needs-refresh` (a server-component render cannot refresh; a
 *     handler whose refresh came back "unavailable"), with or without
 *     `_furni_jwt`.
 * "none": the caller fails closed (or, for CMS reads, takes the guest v1
 * read); see the dispatcher.
 */
export type LegacyFallback = "graphql" | "none"

export function legacyGraphqlFallback(hasLegacyJwt: boolean): LegacyFallback {
  return hasLegacyJwt ? "graphql" : "none"
}

export function checkoutTransportOnV1Unauthorized(
  hasLegacyJwt: boolean
): Exclude<CheckoutTransport, "v1"> {
  return hasLegacyJwt ? "graphql" : "no-session"
}

/**
 * Configurator data: the request's transport, except that a login with
 * prices disabled (`features.prices === false` on GET /auth/session) keeps
 * the GraphQL call (null v1 amounts cannot be priced on the client).
 * `pricesFeature` undefined / null = unknown or a guest: not disabled.
 * TEMPORARY: delete when carts are priced on the server.
 */
export function selectConfiguratorTransport(
  transport: V1Transport,
  pricesFeature: boolean | null | undefined
): V1Transport {
  if (transport === "graphql") return "graphql"
  return pricesFeature === false ? "graphql" : "v1"
}
