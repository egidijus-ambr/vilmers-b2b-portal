import "server-only"

/**
 * REST v1 taxonomy, CMS pages, content-block config, shop settings and the
 * default price list (portal REST migration slices 4 and 5), behind the
 * existing data functions in ./{categories,collection,pages,shop-settings,
 * new-badge-days,pricelist-settings,fabric-callout-settings,
 * default-pricelist,email-signup}.ts.
 *
 * Two kinds of read:
 *   shared   (v1SharedGet) no bearer, no acting header, no BFF headers:
 *            the answer is the same for every caller (S routes: menu,
 *            categories by id, default price list) or is the GUEST answer
 *            of a D route (public pages / settings: private pages are not
 *            in it). Only these may sit inside unstable_cache (the callers
 *            do that, and throw on failure so a failure is never cached).
 *   session  (runCmsCall) the request's transport (./v1-transport-rule.ts):
 *            v1 with the session's bearer (a portal session sees private
 *            pages and private link targets), GraphQL for legacy-only
 *            sessions and after a v1 401. Never cached across requests.
 *            No acting header: the CMS routes do not depend on it.
 */
import { v1DataGet, v1DataPost, type V1Query } from "@lib/furnisystems-sdk/client/v1-data"
import { getV1RequestContext, type V1RequestContext } from "./v1-transport"
import { GUEST_CONTEXT, dispatchCmsCall, type CmsCalls } from "./v1-dispatch"

const restApiUrl = () => process.env.NEXT_PUBLIC_BACKEND_REST_API || ""

/** Cache tag the backend's B2B flush fires (revalidate.ts B2B_PORTAL_REVALIDATE_TAG). */
export const CMS_FLUSH_TAG = "cms-pages"

/** The v1 Language enum is lowercase (`en`, `fr`, `de`, ...). */
export const v1Lang = (l: string | null | undefined) => (l || "en").toLowerCase()
export const seg = (s: string) => encodeURIComponent(s)

/**
 * Caller-independent v1 GET: no Authorization, no acting header, no BFF
 * headers (so nothing per-user reaches the request or a cache key).
 */
export function v1SharedGet<T>(path: string, query?: V1Query): Promise<T> {
  return v1DataGet<T>(
    { restApiUrl: restApiUrl(), bffHeaders: async () => ({}) },
    { path, query }
  )
}

/** Session v1 GET (bearer when the session has one; BFF headers). */
export function v1SessionGet<T>(
  bearer: string | null,
  path: string,
  query?: V1Query
): Promise<T> {
  return v1DataGet<T>({ restApiUrl: restApiUrl() }, { path, query, bearer })
}

/** Session v1 POST with a JSON body (public forms). */
export function v1SessionPost<T>(
  bearer: string | null,
  path: string,
  body: Record<string, unknown>
): Promise<T> {
  return v1DataPost<T>({ restApiUrl: restApiUrl() }, { path, body, bearer })
}

/**
 * The request context, or a true guest's when there is no request scope to
 * read (e.g. a background job): a guest sees less, never more.
 */
export async function cmsRequestContext(): Promise<V1RequestContext> {
  try {
    return await getV1RequestContext()
  } catch {
    return GUEST_CONTEXT
  }
}

/**
 * Runs a session-dependent CMS read on this request's transport:
 *   graphql transport -> graphql() ONLY with a `_furni_jwt`; without one (a
 *                        v1 session that needs a refresh this request could
 *                        not make) -> the guest v1 read, v1(null, guest ctx)
 *   v1                -> v1(bearer | null); a v1 401 (not PRIVATE_PAGE) ->
 *                        graphql() for this call with a `_furni_jwt`, else
 *                        the guest v1 read (onError when the call already
 *                        was the guest read); any other failure (also of the
 *                        guest read) -> logged, onError(e) (fail closed:
 *                        what a GraphQL error gave, i.e. no page / empty
 *                        list / null settings).
 * The guest answer only lacks private pages / private link targets, so it
 * never shows a customer more than their own answer would.
 * The dispatch itself is ./v1-dispatch.ts dispatchCmsCall (unit-tested).
 */
export async function runCmsCall<T>(label: string, calls: CmsCalls<T>): Promise<T> {
  return dispatchCmsCall(await cmsRequestContext(), label, calls)
}
