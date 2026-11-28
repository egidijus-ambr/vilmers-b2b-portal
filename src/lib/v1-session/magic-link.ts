import "server-only"

/**
 * Magic-link request and verify on v1 (stage 2c-3). Pure: takes the
 * V1SessionClient and a request context, touches no cookie and imports no
 * next/*; the server actions in src/lib/data/customer.ts wire it to cookies
 * (storeV1TokensInAction, setAuthToken / removeAuthToken,
 * logoutV1SessionInAction) following magicLinkLegacyCookieAction.
 *
 * Backend contract (furnisystems-backend src/api/v1/modules/auth/, f9e0dd5):
 *   POST /api/v1/auth/magic-link/request  { email, language? }
 *     202 for every address (unknown ones too), 429 rate limited,
 *     400 invalid body (strict: `language` must be a Language enum value)
 *   POST /api/v1/auth/magic-link/verify   { token, includeLegacyToken? }
 *     `token` is either link shape: a v1 token or a legacy link JWT (minted
 *     by GraphQL getMagicLinkForB2BCustomer before 2c-3); both end in a v1
 *     portal session. 200 { accessToken, expiresIn, session } + the refresh
 *     token in Set-Cookie, plus `legacyToken` unless `includeLegacyToken:
 *     false` was sent; 401 UNAUTHENTICATED is ONE answer for unknown,
 *     expired, used and blocked links (both shapes); 429 rate limited.
 *
 * Old vs new emailed links share one URL (`/auth/magic-link?token=`). Both go
 * to the same v1 verify call; the token's SHAPE only decides whether a legacy
 * GraphQL token is requested (magicLinkIncludesLegacyToken): never for a
 * legacy link, NORMAL_LINK_INCLUDES_LEGACY_TOKEN for a v1 link. The shapes
 * cannot overlap (only a JWT contains dots). Never decode a token.
 *
 * Logging: never the token, the email, a cookie or a body; one warn per
 * failure with the status, the problem code and the requestId.
 */
import {
  classifyFailure,
  isTransientFailure,
  parseTokenResponse,
  type V1RequestContext,
  type V1SessionClient,
  type V1Tokens,
} from "./refresh"

/** Exactly the backend's isOpaqueTokenShape (src/auth/sessions.ts). */
const V1_TOKEN_SHAPE = /^[A-Za-z0-9_-]{43}$/
/** A JWS: three base64url segments (legacy HS256 magic-link JWT). */
const LEGACY_TOKEN_SHAPE = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/
/** The backend's MagicLinkVerifyBodySchema max. */
const MAX_TOKEN_LENGTH = 512

export type MagicLinkTokenKind = "v1" | "legacy" | "invalid"

/** `token` is the already URL-decoded query value. */
export function classifyMagicLinkToken(token: unknown): MagicLinkTokenKind {
  if (typeof token !== "string" || token.length === 0 || token.length > MAX_TOKEN_LENGTH) {
    return "invalid"
  }
  if (V1_TOKEN_SHAPE.test(token)) return "v1"
  if (LEGACY_TOKEN_SHAPE.test(token)) return "legacy"
  return "invalid"
}

/**
 * THE SWITCH for normal (v1-format) links: whether their verify asks for the
 * legacy GraphQL token (`_furni_jwt`). true = today's transition behaviour
 * (the login has both tokens). Flip to false once the owner decides normal
 * links run v1-only too (as impersonation and legacy links already do); then
 * delete this constant, the `includeLegacyToken` parameter and the "set" arm
 * of magicLinkLegacyCookieAction.
 */
export const NORMAL_LINK_INCLUDES_LEGACY_TOKEN = true

/**
 * Whether the verify for a token of this shape requests a legacy token.
 * Legacy (JWT) links never do: they are the last GraphQL-era links and their
 * login runs on v1 only.
 */
export function magicLinkIncludesLegacyToken(kind: Exclude<MagicLinkTokenKind, "invalid">): boolean {
  return kind === "v1" ? NORMAL_LINK_INCLUDES_LEGACY_TOKEN : false
}

/**
 * What a successful verify does with `_furni_jwt`: "set" the new legacy
 * token when one was returned, otherwise "remove" the cookie so a previous
 * login's `_furni_jwt` can never sit next to the new v1 session (as in
 * src/app/[languageCode]/(main)/auth/impersonation/actions.ts).
 */
export function magicLinkLegacyCookieAction(tokens: V1Tokens): "set" | "remove" {
  return tokens.legacyToken ? "set" : "remove"
}

/**
 * The backend `Language` enum (prisma/schema.prisma). The v1 request schema
 * is strict: anything else is 400, so unknown values are omitted instead.
 */
const BACKEND_LANGUAGES = [
  "lt", "lv", "et", "en", "ru", "pl", "de", "fr", "es", "dk", "pt", "nl", "it",
  "sk", "sv", "uk", "fi", "no", "da", "zh", "ja", "ko", "ar", "hi", "tr", "ua",
  "cs", "hu", "ro", "bg", "hr", "sr", "sl",
]

/** The form's `language` (the URL locale) as a backend Language, or undefined. */
export function magicLinkRequestLanguage(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined
  const code = value.trim().toLowerCase()
  // The portal's Danish locale is `da`; the backend's primary Danish code is `dk`.
  const mapped = code === "da" ? "dk" : code
  return BACKEND_LANGUAGES.indexOf(mapped) === -1 ? undefined : mapped
}

export type MagicLinkRequestOutcome = "sent" | "rate-limited" | "error" | "unavailable"

export async function requestV1MagicLink(
  client: V1SessionClient,
  input: { email: string; language?: unknown },
  ctx: V1RequestContext
): Promise<MagicLinkRequestOutcome> {
  const language = magicLinkRequestLanguage(input.language)
  const response = await client.postAuth(
    "/auth/magic-link/request",
    { email: input.email, ...(language ? { language } : {}) },
    ctx
  )
  if (isTransientFailure(response)) {
    // postAuth already logged the network / timeout / config problem.
    return "unavailable"
  }
  if (response.ok) {
    discard(response)
    return "sent"
  }
  const failure = await classifyFailure(response)
  const status = failure.kind === "rejected" ? 401 : failure.status
  console.warn("[magic-link] request failed", {
    status: status ?? null,
    code: failure.kind === "error" ? failure.code ?? null : "UNAUTHENTICATED",
    requestId: failure.requestId ?? null,
  })
  if (status === 429) return "rate-limited"
  if (status !== undefined && status >= 400 && status < 500) return "error"
  return "unavailable"
}

export type MagicLinkVerifyOutcome =
  /**
   * A usable v1 pair; `legacyToken` only when it was requested AND the
   * backend sent it (its absence is not an error: the login is v1-only).
   */
  | { kind: "ok"; tokens: V1Tokens }
  /** 401: unknown, expired, already used or blocked (D6). */
  | { kind: "expired" }
  /** 429, 5xx, network, timeout, config: the link may still be good. */
  | { kind: "unavailable" }
  /** 2xx without a usable pair (the link is spent), or a 4xx contract error. */
  | { kind: "error" }

/**
 * `includeLegacyToken` comes from magicLinkIncludesLegacyToken. true sends
 * exactly `{ token }` (the backend default, the pre-change body); false adds
 * `includeLegacyToken: false`, and a legacyToken the backend sends anyway is
 * dropped (never stored).
 */
export async function verifyV1MagicLink(
  client: V1SessionClient,
  token: string,
  ctx: V1RequestContext,
  includeLegacyToken: boolean
): Promise<MagicLinkVerifyOutcome> {
  const response = await client.postAuth(
    "/auth/magic-link/verify",
    includeLegacyToken ? { token } : { token, includeLegacyToken: false },
    ctx
  )
  if (isTransientFailure(response)) return { kind: "unavailable" }
  if (response.ok) {
    const requestId = response.headers.get("x-request-id")
    const tokens = await parseTokenResponse(response)
    if (!tokens) {
      console.warn("[magic-link] verify answered 2xx without a usable token pair", {
        requestId: requestId ?? null,
      })
      return { kind: "error" }
    }
    if (!includeLegacyToken) {
      const { legacyToken: _ignored, ...v1Tokens } = tokens
      return { kind: "ok", tokens: v1Tokens }
    }
    return { kind: "ok", tokens }
  }
  const failure = await classifyFailure(response)
  if (failure.kind === "rejected") {
    console.warn("[magic-link] verify rejected", {
      status: 401,
      code: "UNAUTHENTICATED",
      requestId: failure.requestId ?? null,
    })
    return { kind: "expired" }
  }
  console.warn("[magic-link] verify failed", {
    status: failure.status ?? null,
    code: failure.code ?? null,
    requestId: failure.requestId ?? null,
  })
  return failure.retryable ? { kind: "unavailable" } : { kind: "error" }
}

function discard(response: Response) {
  try {
    if (response.body && !response.bodyUsed) response.body.cancel().catch(() => undefined)
  } catch {
    // Already consumed.
  }
}
