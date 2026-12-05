/**
 * The EFFECTIVE customer: whose commercial data (fabric palettes, price
 * lists, additional components / market, tags, dealer discount, delivery
 * terms, files) the portal shows and prices with.
 *
 *   - end-customer, or an agent / admin with nobody selected -> the session
 *     customer (the backend answers with the caller's own scope then);
 *   - agent / admin with a selected customer                -> that customer.
 *
 * This is the client mirror of the one server rule (X-Acting-Customer-Id is
 * sent only for an agent / admin with an acting cookie: lib/data/v1-acting.ts
 * actingCustomerIdForV1) and the backend's actor resolution
 * (furnisystems-backend src/services/actor.ts actorFromV2Principal: the
 * target replaces the caller for every /me, catalogue and cart read). Client
 * code that needs customer-scoped data reads it through
 * `useEffectiveCustomer()` (lib/context/effective-customer.ts), never from
 * `useCustomer()` directly. What stays login-scoped on purpose (always the
 * session customer): `customer_account.is_prices_enabled` (the login's prices
 * switch), `is_configurator_enabled`, `is_claims_enabled`, profile / e-mail,
 * the managers card, and the agent / admin role itself.
 *
 * Pure (no React, no server-only imports) so the rule is unit-verifiable
 * (scripts/verify-acting-scope.ts).
 */
import { canActForCustomers } from "./roles"

type HasId = { id?: number | string | null }

export type SlimCapable = HasId & { slim?: boolean | null }

/**
 * A REST v1 selector row: identity only (no palettes / price lists /
 * components / tags / discount). Its absence of data means "not loaded", never
 * "the customer has none".
 */
export function isSlimActingRow(c: SlimCapable | null | undefined): boolean {
  return Boolean(c && c.slim)
}

export type EffectiveCustomerInput<S extends HasId, A extends SlimCapable> = {
  sessionCustomer: (S & { role?: string | null }) | null | undefined
  actingCustomer: A | null | undefined
}

export type EffectiveCustomerResolution<S, A> = {
  /** The customer whose scoped data applies (null = guest). */
  customer: S | A | null
  /** true when `customer` is a selected customer other than the login. */
  isActing: boolean
  /**
   * true while the selected customer's row is still the slim selector row:
   * its scoped data is not loaded yet, so consumers must wait (loading
   * state) instead of reporting "no palette / no price list".
   */
  isHydrating: boolean
}

export function resolveEffectiveCustomer<
  S extends HasId & { role?: string | null },
  A extends SlimCapable,
>(
  input: EffectiveCustomerInput<S, A>
): EffectiveCustomerResolution<S, A> {
  const { sessionCustomer, actingCustomer } = input
  if (!sessionCustomer) {
    return { customer: null, isActing: false, isHydrating: false }
  }
  if (!canActForCustomers(sessionCustomer) || !actingCustomer) {
    return { customer: sessionCustomer, isActing: false, isHydrating: false }
  }
  const isSelf = String(actingCustomer.id) === String(sessionCustomer.id)
  return {
    customer: actingCustomer,
    isActing: !isSelf,
    isHydrating: !isSelf && isSlimActingRow(actingCustomer),
  }
}

/**
 * Whether a freshly server-resolved acting customer (the layout's, after
 * router.refresh) should replace the provider's current one: the same
 * customer, currently still the slim selector row, and the incoming row is
 * hydrated. A different id never wins (a newer pick must not be overwritten
 * by a stale prop), and an already hydrated row is kept (no needless
 * re-render).
 */
export function shouldAdoptServerActing(
  current: SlimCapable | null | undefined,
  incoming: SlimCapable | null | undefined
): boolean {
  if (!current || !incoming) return false
  if (isSlimActingRow(incoming)) return false
  if (String(current.id) !== String(incoming.id)) return false
  return isSlimActingRow(current)
}
