/**
 * The acting-customer cookie ("who is this agent / manager / admin acting
 * for"). Written ONLY on the server, by the validate-on-write server action
 * (lib/data/acting-customer-actions.ts selectActingCustomer) after the
 * backend accepted the id; httpOnly, so no client code reads or writes it
 * (docs/architecture/acting-customer.md).
 *
 * Cleared on signout, on every login (magic link / password) and on the
 * impersonation hand-off, so it never carries over to another login.
 */
export const ACTING_CUSTOMER_COOKIE = "actingCustomerId"

/** 30 days: a working selection, not a permanent one. */
const MAX_AGE_SECONDS = 60 * 60 * 24 * 30

export function actingCookieOptions() {
  return {
    path: "/",
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    maxAge: MAX_AGE_SECONDS,
  }
}

/** Options that delete the cookie (same path / flags as the write). */
export function clearedActingCookieOptions() {
  return { ...actingCookieOptions(), maxAge: 0 }
}

/** The numeric id held by a cookie value, or null (missing / malformed). */
export function parseActingCookie(value: string | undefined | null): number | null {
  if (value == null || !/^[1-9][0-9]{0,9}$/.test(value)) return null
  const n = Number(value)
  return n <= 2147483647 ? n : null
}
