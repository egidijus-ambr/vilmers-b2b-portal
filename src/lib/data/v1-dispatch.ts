import "server-only"

/**
 * The v1-vs-GraphQL dispatch of the three shared runners, with the request
 * context passed in (as ./checkout-v1.ts runCheckoutCall does), so
 * scripts/verify-identity-v1.ts, scripts/verify-catalog-v1.ts and
 * scripts/verify-cms-v1.ts can drive them without a Next.js request:
 *   ./me-v1.ts      runIdentityCall   -> dispatchIdentityCall
 *   ./catalog-v1.ts runCatalogListing -> dispatchCatalogListing
 *   ./cms-v1.ts     runCmsCall        -> dispatchCmsCall
 * The public runners only resolve the context and delegate here.
 *
 * GraphQL is entered ONLY with a `_furni_jwt` to send
 * (./v1-transport-rule.ts legacyGraphqlFallback): on the "graphql"
 * transport (legacy-only sessions, and a v1 session that `needs-refresh`)
 * and after a v1 401. Without one there is nothing to fall back to (GraphQL
 * would go out token-less, i.e. as a guest):
 *   identity  -> onError (fail closed; the shape the 401 arm of
 *                runIdentityCall already had for v1-only sessions)
 *   catalogue -> empty() (fail closed: the guest catalogue would show a
 *                logged-in customer another audience's products / prices)
 *   CMS       -> the GUEST v1 read (no bearer). Its answer differs from a
 *                session's only by private pages / private link targets
 *                (./cms-v1.ts header), so it never shows more than the
 *                customer may see, and the layout keeps its navigation /
 *                footer instead of rendering none. Any failure of that read
 *                goes to onError; it is never retried on GraphQL.
 *
 * Pure apart from console: no next/* or React imports.
 */
import { V1ProblemError, isV1ProblemError } from "@lib/furnisystems-sdk/client/v1-data"
import type { V1RequestContext } from "./v1-transport"
import { legacyGraphqlFallback } from "./v1-transport-rule"

export type DispatchContext = Pick<
  V1RequestContext,
  "transport" | "identity" | "bearer" | "hasLegacyJwt"
>

/** A true guest's context (no bearer, no legacy token). */
export const GUEST_CONTEXT: V1RequestContext = {
  transport: "v1",
  identity: "guest",
  bearer: null,
  hasLegacyJwt: false,
}

/**
 * Problem `code` of the synthetic 401 handed to onError when the request is
 * not on v1 (a `needs-refresh` session) and has no `_furni_jwt`: nothing was
 * sent. A 401 so that callers classifying errors treat it as "not signed in
 * on this request".
 */
export const NO_USABLE_SESSION_CODE = "NO_USABLE_SESSION"

export function noUsableSessionError(): V1ProblemError {
  return new V1ProblemError({
    status: 401,
    code: NO_USABLE_SESSION_CODE,
    message: "No usable v1 session and no legacy token on this request",
  })
}

/** Short, token-free description of a v1 failure for the logs. */
export function describeV1Error(error: unknown): string {
  if (isV1ProblemError(error)) {
    return `${error.status} ${error.code ?? ""} ${error.requestId ?? ""}`.trim()
  }
  return error instanceof Error ? error.name : "unknown error"
}

const isUnauthorized = (error: unknown) => isV1ProblemError(error) && error.status === 401

export interface IdentityCalls<T> {
  v1: (bearer: string) => Promise<T>
  graphql: () => Promise<T>
  guest: () => T | Promise<T>
  onError: (error: unknown) => T | Promise<T>
}

/** ./me-v1.ts runIdentityCall with the context passed in. */
export async function dispatchIdentityCall<T>(
  ctx: DispatchContext,
  label: string,
  calls: IdentityCalls<T>
): Promise<T> {
  if (ctx.identity === "guest") return calls.guest()
  if (ctx.identity === "graphql" || !ctx.bearer) {
    if (legacyGraphqlFallback(ctx.hasLegacyJwt) === "graphql") return calls.graphql()
    // A v1 session that needs a refresh this request could not make, and no
    // `_furni_jwt`: GraphQL would be a guest call. Fail closed.
    console.warn(`[me-v1] ${label}: no usable v1 token and no legacy token, no fallback`)
    return calls.onError(noUsableSessionError())
  }
  try {
    return await calls.v1(ctx.bearer)
  } catch (error) {
    if (isUnauthorized(error)) {
      // A v1-only session (no `_furni_jwt`) has nothing to fall back to:
      // GraphQL without a token would be a guest call. Fail closed.
      if (legacyGraphqlFallback(ctx.hasLegacyJwt) === "none") {
        console.warn(`[me-v1] ${label}: 401 on a v1-only session, no fallback`)
        return calls.onError(error)
      }
      console.warn(`[me-v1] ${label}: 401, using the GraphQL path`)
      return calls.graphql()
    }
    console.error(`[me-v1] ${label} failed:`, describeV1Error(error))
    return calls.onError(error)
  }
}

/** ./catalog-v1.ts runCatalogListing with the context passed in. */
export async function dispatchCatalogListing<T>(
  ctx: DispatchContext,
  label: string,
  v1: (bearer: string | null) => Promise<T>,
  graphql: () => Promise<T>,
  empty: () => T
): Promise<T> {
  if (ctx.transport === "graphql") {
    if (legacyGraphqlFallback(ctx.hasLegacyJwt) === "graphql") return graphql()
    console.warn(`[catalog-v1] ${label}: no usable v1 token and no legacy token, empty`)
    return empty()
  }
  try {
    return await v1(ctx.bearer)
  } catch (error) {
    if (isUnauthorized(error)) {
      if (legacyGraphqlFallback(ctx.hasLegacyJwt) === "graphql") {
        console.warn(`[catalog-v1] ${label}: 401, using the GraphQL path`)
        return graphql()
      }
      console.warn(`[catalog-v1] ${label}: 401 without a legacy token, no fallback`)
      return empty()
    }
    console.error(
      `[catalog-v1] ${label} failed:`,
      isV1ProblemError(error)
        ? describeV1Error(error)
        : error instanceof Error
        ? error.message
        : "unknown error"
    )
    return empty()
  }
}

export interface CmsCalls<T> {
  v1: (bearer: string | null, ctx: V1RequestContext) => Promise<T>
  graphql: () => Promise<T>
  onError: (error: unknown) => T
}

function cmsFailure<T>(label: string, error: unknown, calls: CmsCalls<T>): T {
  if (!(isV1ProblemError(error) && error.status === 404)) {
    console.error(`[cms-v1] ${label} failed:`, describeV1Error(error))
  }
  return calls.onError(error)
}

async function cmsGuestRead<T>(label: string, calls: CmsCalls<T>): Promise<T> {
  try {
    return await calls.v1(null, GUEST_CONTEXT)
  } catch (error) {
    return cmsFailure(label, error, calls)
  }
}

/** ./cms-v1.ts runCmsCall with the context passed in. */
export async function dispatchCmsCall<T>(
  ctx: V1RequestContext,
  label: string,
  calls: CmsCalls<T>
): Promise<T> {
  if (ctx.transport === "graphql") {
    if (legacyGraphqlFallback(ctx.hasLegacyJwt) === "graphql") return calls.graphql()
    console.warn(`[cms-v1] ${label}: no usable v1 token and no legacy token, guest read`)
    return cmsGuestRead(label, calls)
  }
  try {
    return await calls.v1(ctx.bearer, ctx)
  } catch (error) {
    if (isUnauthorized(error) && (error as V1ProblemError).code !== "PRIVATE_PAGE") {
      if (legacyGraphqlFallback(ctx.hasLegacyJwt) === "graphql") {
        console.warn(`[cms-v1] ${label}: 401, using the GraphQL path`)
        return calls.graphql()
      }
      // Already the guest read (no bearer): nothing else to try.
      if (!ctx.bearer) return cmsFailure(label, error, calls)
      console.warn(`[cms-v1] ${label}: 401 without a legacy token, guest read`)
      return cmsGuestRead(label, calls)
    }
    return cmsFailure(label, error, calls)
  }
}
