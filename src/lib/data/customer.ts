"use server"

import { sdk } from "@lib/config"
import medusaError from "@lib/util/medusa-error"
import { HttpTypes } from "@medusajs/types"
import { revalidateTag, unstable_cache, unstable_noStore } from "next/cache"
import { redirect } from "next/navigation"
import { cookies } from "next/headers"
import {
  ACTING_CUSTOMER_COOKIE,
  clearedActingCookieOptions,
} from "@lib/util/acting-customer-cookie"
import {
  getAuthHeaders,
  getCacheOptions,
  getCacheTag,
  getCartId,
  removeAuthToken,
  removeCartId,
  removeCacheId,
  setAuthToken,
  setCacheId,
  setReturnToCookie,
  consumeReturnToCookie,
} from "./cookies"
import { validateSession } from "@lib/util/session-validation"
import { ExtendedStoreCustomer } from "@lib/types/customer"
import { getDefaultPriceListId } from "./default-pricelist"
import { getAnonymousProductTagIds } from "./anonymous-product-tags"
import { getActingCustomer } from "./acting-customer"
import { getShowAllProductsActive } from "./show-all-products"
import { getSessionCustomer } from "./session-customer"
import { normalizeLanguage } from "@lib/i18n/config"
import { v1SessionClient } from "@lib/v1-session/instance"
import {
  logoutV1SessionInAction,
  storeV1TokensInAction,
  v1RequestContextInAction,
} from "@lib/v1-session/server"
import {
  classifyMagicLinkToken,
  magicLinkIncludesLegacyToken,
  magicLinkLegacyCookieAction,
  requestV1MagicLink,
  verifyV1MagicLink,
} from "@lib/v1-session/magic-link"
import { isV1ProblemError } from "@lib/furnisystems-sdk/client/v1-data"
import { describeV1Error, runIdentityCall, v1GetClaimsLink } from "./me-v1"

export const retrieveCustomer =
  async (): Promise<ExtendedStoreCustomer | null> => {
    // Prevent caching for authentication-related data
    unstable_noStore()

    try {
      // Use the new session validation system
      const validation = await validateSession()

      if (!validation.isValid) {
        return null
      }

      const customer = validation.customer

      if (!customer) {
        return null
      }

      return customer
    } catch (error) {
      console.log(
        "[retrieveCustomer] Error during customer retrieval:",
        error instanceof Error ? error.message : error
      )
      return null
    }
  }

export const updateCustomer = async (body: HttpTypes.StoreUpdateCustomer) => {
  // const headers = {
  //   ...(await getAuthHeaders()),
  // }
  // const updateRes = await sdk.store.customer
  //   .update(body, {}, headers)
  //   .then(({ customer }) => customer)
  //   .catch(medusaError)
  // const cacheTag = await getCacheTag("customers")
  // revalidateTag(cacheTag)
  // return updateRes
}

export async function signout(languageCode: string) {
  try {
    // Get cache tags before removing cache ID
    const customerCacheTag = await getCacheTag("customers")
    const cartCacheTag = await getCacheTag("carts")

    // End the v1 session of this browser (stage 2c-3, D5: this session only,
    // POST /auth/logout, never logout-all). Always clears both v1 cookies.
    try {
      await logoutV1SessionInAction()
    } catch (error) {
      console.warn(
        "[signout] v1 logout failed:",
        error instanceof Error ? error.name : "Unknown error"
      )
    }

    // Logout from the SDK
    await sdk.customer.logout()

    // Clear auth headers from the SDK client
    sdk.clearAuthHeaders()

    // Clear Apollo cache to remove any cached data
    sdk.clearCache()

    // Remove auth token from cookies
    await removeAuthToken()

    // Remove cart ID from cookies
    await removeCartId()

    // The acting customer belongs to this login only.
    await clearActingCustomerCookie()

    // Generate a new cache ID instead of removing it to avoid middleware redirect loop
    const newCacheId = `${Date.now()}-${Math.random()
      .toString(36)
      .substr(2, 9)}`
    await setCacheId(newCacheId)

    // Revalidate customer cache
    if (customerCacheTag) {
      revalidateTag(customerCacheTag)
    }

    // Revalidate cart cache
    if (cartCacheTag) {
      revalidateTag(cartCacheTag)
    }

    // Also revalidate generic tags to ensure complete cache invalidation
    revalidateTag("customers")
    revalidateTag("carts")

    console.log("User logged out successfully")
  } catch (error) {
    console.error("Error during logout:", error)
  }

  // Redirect to home page after logout
  redirect(`/${languageCode}`)
}

export async function transferCart() {
  // const cartId = await getCartId()
  // if (!cartId) {
  //   return
  // }
  // const headers = await getAuthHeaders()
  // await sdk.store.cart.transferCart(cartId, {}, headers)
  // const cartCacheTag = await getCacheTag("carts")
  // revalidateTag(cartCacheTag)
}

export const addCustomerAddress = async (
  currentState: Record<string, unknown>,
  formData: FormData
): Promise<any> => {
  const isDefaultBilling = (currentState.isDefaultBilling as boolean) || false
  const isDefaultShipping = (currentState.isDefaultShipping as boolean) || false

  const address = {
    full_name: formData.get("full_name") as string,
    company: formData.get("company") as string,
    address_1: formData.get("address_1") as string,
    address_2: formData.get("address_2") as string,
    city: formData.get("city") as string,
    postal_code: formData.get("postal_code") as string,
    province: formData.get("province") as string,
    country_code: formData.get("country_code") as string,
    phone: formData.get("phone") as string,
    is_default_billing: isDefaultBilling,
    is_default_shipping: isDefaultShipping,
  }

  const headers = {
    ...(await getAuthHeaders()),
  }

  // return sdk.store.customer
  //   .createAddress(address, {}, headers)
  //   .then(async ({ customer }) => {
  //     const customerCacheTag = await getCacheTag("customers")
  //     revalidateTag(customerCacheTag)
  //     return { success: true, error: null }
  //   })
  //   .catch((err) => {
  //     return { success: false, error: err.toString() }
  //   })
}

export const updateCustomerAddress = async (
  currentState: Record<string, unknown>,
  formData: FormData
): Promise<any> => {
  throw new Error("updateCustomerAddress is not implemented yet")
  // return sdk.store.customer
  //   .updateAddress(address, {}, headers)
  //   .then(async ({ customer }) => {
  //     const customerCacheTag = await getCacheTag("customers")
  //     revalidateTag(customerCacheTag)
  //     return { success: true, error: null }
  //   })
  //   .catch((err) => {
  //     return { success: false, error: err.toString() }
  //   })
}

/**
 * The claims-portal login link (account overview "Claims" card). Transport
 * per ./v1-transport-rule.ts (runIdentityCall):
 *   v1      GET /me/claims-link?language= (the caller's own login, never the
 *           acting customer); a v1 401 takes the GraphQL path for this call;
 *           403 (impersonated session), 404 (admin-issued session), 503
 *           (claims portal down / not configured) and anything else THROW;
 *   graphql the unchanged getClaimsLink query (legacy-only sessions);
 *   guest   throws (no login, no link), as the unauthenticated GraphQL
 *           call did.
 * The card catches and logs every failure (no navigation), as before.
 */
export const getClaimsLink = async (language: string): Promise<string> => {
  unstable_noStore()
  const lang = (language || "en").trim().slice(0, 10) || "en"
  try {
    return await runIdentityCall<string>("getClaimsLink", {
      v1: async (bearer) => {
        const { url } = await v1GetClaimsLink(bearer, lang)
        if (!url) throw new Error("No claims URL received")
        return url
      },
      // SDK automatically handles authentication from cookies
      graphql: () => sdk.customer.getClaimsLink(lang),
      guest: () => {
        throw new Error("Not signed in: no claims link")
      },
      onError: (error) => {
        throw error instanceof Error
          ? error
          : new Error(`claims link failed: ${describeV1Error(error)}`)
      },
    })
  } catch (error) {
    console.error(
      "Error getting claims link:",
      isV1ProblemError(error) ? describeV1Error(error) : error
    )
    throw error
  }
}

/**
 * Login form action: requests a magic link on v1
 * (POST /api/v1/auth/magic-link/request through the BFF: x-bff-secret,
 * x-client-ip, user-agent). Returns `{ success: true }` or an i18n key.
 * The backend answers 202 for every address, so this never reveals whether
 * the email belongs to an account. Never logs the email.
 */
export async function requestMagicLink(
  _currentState: unknown,
  formData: FormData
): Promise<{ success: true } | string> {
  try {
    const email = String(formData.get("email") ?? "").trim()
    if (!email) {
      return "magic-link-request-email-required"
    }

    // Stash the page to return to after a successful login (e.g. a private
    // CMS page). No-op if missing/unsafe. Set before the send attempt so a
    // failed send + retry doesn't lose it.
    await setReturnToCookie(formData.get("returnTo") as string | null)

    const outcome = await requestV1MagicLink(
      v1SessionClient(),
      { email, language: formData.get("language") },
      await v1RequestContextInAction()
    )
    switch (outcome) {
      case "sent":
        return { success: true }
      case "rate-limited":
        return "magic-link-request-rate-limited"
      case "error":
        return "magic-link-request-error"
      default:
        return "magic-link-request-unavailable"
    }
  } catch (error) {
    console.error(
      "[magic-link] request action failed:",
      error instanceof Error ? error.name : "Unknown error"
    )
    return "magic-link-request-unavailable"
  }
}

export type MagicLinkVerifyState = {
  status: "expired" | "unavailable" | "error"
} | null

/**
 * Magic-link landing action, submitted automatically when the landing page
 * mounts. Links are reusable within their TTL, so a second open (mail
 * scanner, double click, already logged in) is harmless. Every well-shaped
 * token goes to POST /api/v1/auth/magic-link/verify (no GraphQL call); the
 * token's shape (src/lib/v1-session/magic-link.ts) only decides whether the
 * legacy GraphQL token is requested:
 *   v1      -> NORMAL_LINK_INCLUDES_LEGACY_TOKEN (today: yes, `_furni_jwt`
 *              is stored next to the v1 pair).
 *   legacy  -> never (`includeLegacyToken: false`): links mailed before
 *              2c-3 log in on v1 only.
 *   other   -> "expired", no backend call.
 * Success replaces the current session: the old v1 session (if any) is
 * logged out, the previous `_furni_jwt` is replaced by the new legacy token
 * or, without one, deleted (magicLinkLegacyCookieAction), then the new v1
 * pair is stored. A failed verify touches no session cookie: the current
 * session, if any, stays. If that session is valid the user is simply sent
 * on to the destination (an already-logged-in user never sees "expired" for
 * reopening a link); otherwise the state is returned for the page.
 */
export async function verifyMagicLinkAction(
  _currentState: unknown,
  formData: FormData
): Promise<MagicLinkVerifyState> {
  const token = String(formData.get("token") ?? "")
  const languageCode = normalizeLanguage(
    formData.get("languageCode") as string | null
  )

  const kind = classifyMagicLinkToken(token)
  if (kind === "invalid") {
    return failedVerifyState({ status: "expired" }, languageCode)
  }

  const outcome = await verifyV1MagicLink(
    v1SessionClient(),
    token,
    await v1RequestContextInAction(),
    magicLinkIncludesLegacyToken(kind)
  )
  if (outcome.kind !== "ok") {
    return failedVerifyState({ status: outcome.kind }, languageCode)
  }

  // Order: the logout reads the OLD refresh cookie, so it runs first.
  await endV1SessionBeforeLogin()
  const { legacyToken, ...v1Tokens } = outcome.tokens
  if (magicLinkLegacyCookieAction(outcome.tokens) === "set" && legacyToken) {
    await setAuthToken(legacyToken)
  } else {
    // v1-only login: a previous login's `_furni_jwt` must not survive it.
    await removeAuthToken()
  }
  await storeV1TokensInAction(v1Tokens)
  await refreshSessionCaches()

  // redirect() throws: keep it outside any try/catch.
  redirect((await consumeReturnToCookie()) ?? `/${languageCode}/account`)
}

/**
 * A failed verify with a still-valid session (the link was reopened, or the
 * user is already logged in): go to the destination instead of an error
 * page. Without a valid session the state is returned for the page.
 * redirect() throws: it stays outside the try/catch.
 */
async function failedVerifyState(
  state: NonNullable<MagicLinkVerifyState>,
  languageCode: string
): Promise<MagicLinkVerifyState> {
  let loggedIn = false
  try {
    loggedIn = (await validateSession()).isValid
  } catch {
    loggedIn = false
  }
  if (!loggedIn) return state
  redirect((await consumeReturnToCookie()) ?? `/${languageCode}/account`)
}

/** Best-effort logout of the v1 session this browser had (D5: that one only). */
async function endV1SessionBeforeLogin(): Promise<void> {
  try {
    await logoutV1SessionInAction()
  } catch (error) {
    console.warn(
      "[magic-link] logout of the previous v1 session failed:",
      error instanceof Error ? error.name : "Unknown error"
    )
  }
  // A new login never inherits the previous login's acting customer.
  await clearActingCustomerCookie()
}

/** Deletes the acting-customer cookie (signout / login). */
async function clearActingCustomerCookie(): Promise<void> {
  const store = await cookies()
  store.set(ACTING_CUSTOMER_COOKIE, "", clearedActingCookieOptions())
}

/** A new login: new cache id, customer caches and the Apollo cache dropped. */
async function refreshSessionCaches(): Promise<void> {
  const newCacheId = `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`
  await setCacheId(newCacheId)
  revalidateTag("customers")
  const customerCacheTag = await getCacheTag("customers")
  if (customerCacheTag) {
    revalidateTag(customerCacheTag)
  }
  sdk.clearCache()
}

/**
 * Get the customer's product filter data (tags and price list IDs).
 * Used by product queries to filter results server-side.
 *
 * Decision table (top branch wins):
 *  1. getShowAllProductsActive() (admin-impersonator or Account Manager with
 *     the "All products" toggle on) → unrestricted: {undefined, []}.
 *  2. getActingCustomer() returns a customer:
 *       - end-customer session → this *is* the logged-in customer
 *         (getActingCustomer() passes them through as-is).
 *       - agent/admin session with a selected acting customer → this is the
 *         customer they're impersonating.
 *     Either way, filter strictly by that record's own tags/price lists.
 *     No fallback here — this reproduces the pre-existing behaviour for real
 *     customers exactly (e.g. a customer with no price list assigned keeps
 *     an intentionally empty priceListIds, not the shop default).
 *  3. No acting customer, but retrieveCustomer() still finds a logged-in
 *     session → this can only be an agent/admin who hasn't picked (or has a
 *     stale) acting-customer cookie, since real end-customers are already
 *     handled by branch 2. Use the agent/admin's own record (their own
 *     Price List / Tags configured in admin), falling back per-field to the
 *     anonymous defaults when their own record doesn't have one set.
 *  4. Nobody logged in at all (true guest) → anonymous product tags + the
 *     shop's default price list, same as today.
 */
export async function getCustomerFilterData(): Promise<{
  customerTagIds: number[] | undefined
  priceListIds: number[]
}> {
  // Privileged override: when an admin-impersonator or Account Manager has
  // ticked the "All products" checkbox, return an empty filter so the catalog
  // is unrestricted. The gate is enforced server-side inside
  // getShowAllProductsActive(), so a forged cookie on a non-privileged user
  // is inert.
  if (await getShowAllProductsActive()) {
    return { customerTagIds: undefined, priceListIds: [] }
  }

  let customer = null
  try {
    customer = await getActingCustomer()
  } catch {
    // Not authenticated — no filtering
  }

  if (customer) {
    // Branch 2: end-customer passthrough, or agent/admin with a selected
    // acting customer.
    const customerTagIds = customer?.tags?.map((t) => t.id) ?? []
    const groupPriceListId = customer?.group_price_listId ?? null
    const priceListIds = [
      ...(customer.price_listId ? [parseInt(customer.price_listId)] : []),
      ...(groupPriceListId ? [parseInt(groupPriceListId)] : []),
    ]
    return { customerTagIds, priceListIds }
  }

  // getActingCustomer() returned null. That covers true guests, but also a
  // logged-in agent/admin who hasn't picked an acting customer yet (or whose
  // acting-customer cookie is stale) — real end-customers never reach this
  // point (branch 2 already returned their own record). Re-check the raw
  // session to tell the two apart. retrieveCustomer() is cheap for guests —
  // validateSession() short-circuits on a missing JWT cookie with no network
  // call — so this only costs an extra request on the agent/admin path.
  let loggedInUser = null
  try {
    loggedInUser = await getSessionCustomer()
  } catch {
    // Not authenticated — no filtering
  }

  if (loggedInUser) {
    // Branch 3: agent/admin, logged in, no acting customer selected. Use
    // their own Price List / Tags from admin, falling back independently
    // per field to the same anonymous defaults a guest would get, since an
    // agent/admin's own record commonly has neither configured.
    const ownTagIds = loggedInUser.tags?.map((t) => t.id) ?? []
    const groupPriceListId = loggedInUser.group_price_listId ?? null
    const ownPriceListIds = [
      ...(loggedInUser.price_listId ? [parseInt(loggedInUser.price_listId)] : []),
      ...(groupPriceListId ? [parseInt(groupPriceListId)] : []),
    ]

    const customerTagIds =
      ownTagIds.length > 0 ? ownTagIds : await getAnonymousProductTagIds()
    const priceListIds =
      ownPriceListIds.length > 0
        ? ownPriceListIds
        : [await getDefaultPriceListId()]

    return { customerTagIds, priceListIds }
  }

  // Branch 4: true guest — not authenticated at all. Limited to the
  // anonymous product tags (opt-in — empty when unset, which reproduces
  // today's unfiltered behaviour exactly) and the shop's default price list.
  const [anonymousTagIds, defaultId] = await Promise.all([
    getAnonymousProductTagIds(),
    getDefaultPriceListId(),
  ])

  return { customerTagIds: anonymousTagIds, priceListIds: [defaultId] }
}

