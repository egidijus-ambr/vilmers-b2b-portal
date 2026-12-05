/**
 * The acting-customer cookie ("who is this agent / manager / admin acting
 * for"). Written ONLY on the server, by the validate-on-write server action
 * (lib/data/acting-customer-actions.ts selectActingCustomer) after the
 * backend accepted the id; httpOnly, so no client code reads or writes it
 * (docs/architecture/acting-customer.md).
 *
 * A SESSION cookie (no Max-Age / Expires): it ends with the browser
 * session. Also cleared on signout, /api/clear-session, an invalid-session
 * cleanup, every magic-link login and the impersonation hand-off
 * (clearActingCookie), so it never carries over to another login.
 */
export const ACTING_CUSTOMER_COOKIE = "actingCustomerId"

export function actingCookieOptions() {
  return {
    path: "/",
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
  }
}

/** Options that delete the cookie (same path / flags as the write). */
export function clearedActingCookieOptions() {
  return { ...actingCookieOptions(), maxAge: 0 }
}

/** Deletes the acting cookie in a writable cookie store (action / route handler). */
export function clearActingCookie(store: {
  set: (name: string, value: string, options: ReturnType<typeof clearedActingCookieOptions>) => unknown
}): void {
  store.set(ACTING_CUSTOMER_COOKIE, "", clearedActingCookieOptions())
}

/** The numeric id held by a cookie value, or null (missing / malformed). */
export function parseActingCookie(value: string | undefined | null): number | null {
  if (value == null || !/^[1-9][0-9]{0,9}$/.test(value)) return null
  const n = Number(value)
  return n <= 2147483647 ? n : null
}
