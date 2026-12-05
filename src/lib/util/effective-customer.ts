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
 * The acting customer is always the full, server-resolved row (the layout's
 * getActingCustomerState): there is no client-side "slim" or "hydrating"
 * state any more (docs/architecture/acting-customer.md).
 *
 * Pure (no React, no server-only imports) so the rule is unit-verifiable
 * (scripts/verify-acting-scope.ts).
 */
import { canActForCustomers } from "./roles"

type HasId = { id?: number | string | null }

export type EffectiveCustomerInput<S extends HasId, A extends HasId> = {
  sessionCustomer: (S & { role?: string | null; can_act_for_customers?: boolean | null }) | null | undefined
  /** The acting customer the SERVER resolved for this request (layout prop). */
  actingCustomer: A | null | undefined
}

export type EffectiveCustomerResolution<S, A> = {
  /** The customer whose scoped data applies (null = guest). */
  customer: S | A | null
  /** true when `customer` is a selected customer other than the login. */
  isActing: boolean
}

export function resolveEffectiveCustomer<
  S extends HasId & { role?: string | null; can_act_for_customers?: boolean | null },
  A extends HasId,
>(
  input: EffectiveCustomerInput<S, A>
): EffectiveCustomerResolution<S, A> {
  const { sessionCustomer, actingCustomer } = input
  if (!sessionCustomer) {
    return { customer: null, isActing: false }
  }
  if (!canActForCustomers(sessionCustomer) || !actingCustomer) {
    return { customer: sessionCustomer, isActing: false }
  }
  const isSelf = String(actingCustomer.id) === String(sessionCustomer.id)
  return { customer: actingCustomer, isActing: !isSelf }
}
