type WithRole = { role?: string | null } | null | undefined

/**
 * The customer roles that may act for another customer (send
 * X-Acting-Customer-Id, use the customer picker). ONE list, mirroring the
 * backend's ACTING_ROLES (furnisystems-backend src/auth/scopes.ts); keep both
 * in step. The backend still decides per target (managed customers only, 404
 * otherwise; portal admins any live B2B customer).
 *
 * Compared case-insensitively and trimmed: some DB rows carry "Manager".
 */
export const ACTING_ROLES = ["agent", "manager", "admin"] as const

const normalizeRole = (c: WithRole): string =>
  typeof c?.role === "string" ? c.role.trim().toLowerCase() : ""

/** May this customer act for (be shown the picker for) other customers? */
export const canActForCustomers = (c: WithRole): boolean =>
  (ACTING_ROLES as readonly string[]).includes(normalizeRole(c))
