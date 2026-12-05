type WithRole =
  | { role?: string | null; can_act_for_customers?: boolean | null }
  | null
  | undefined

/**
 * The customer roles that may act for another customer. Only the FALLBACK
 * of canActForCustomers (a legacy GraphQL session or an older backend that
 * does not send `capabilities`); mirrors the backend's ACTING_ROLES
 * (furnisystems-backend src/auth/acting.ts). Compared case-insensitively and
 * trimmed: some DB rows carry "Manager".
 */
export const ACTING_ROLES = ["agent", "manager", "admin"] as const

const normalizeRole = (c: WithRole): string =>
  typeof c?.role === "string" ? c.role.trim().toLowerCase() : ""

/**
 * May this session act for (be shown the picker for) other customers?
 *
 * The backend decides: v1 GET /me `capabilities.actForCustomers`
 * (`can_act_for_customers` on the session customer), the same predicate that
 * authorises X-Acting-Customer-Id and the managed-customers list. The role
 * list is used only when the backend did not say.
 */
export const canActForCustomers = (c: WithRole): boolean => {
  if (typeof c?.can_act_for_customers === "boolean") return c.can_act_for_customers
  return (ACTING_ROLES as readonly string[]).includes(normalizeRole(c))
}
