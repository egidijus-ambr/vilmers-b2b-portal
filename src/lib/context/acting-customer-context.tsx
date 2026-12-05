"use client"

import {
  createContext,
  useCallback,
  useContext,
  useState,
  useTransition,
  type ReactNode,
} from "react"
import { usePathname, useRouter } from "next/navigation"
import { useCustomer } from "./customer-context"
import { canActForCustomers as sessionCanAct } from "@lib/util/roles"
import { resolveOrdering, type OrderingState } from "@lib/util/ordering"
import type { SearchCustomerResult } from "@lib/furnisystems-sdk/modules/customer/types"
import {
  selectActingCustomer,
  type SelectActingCustomerResult,
} from "@lib/data/acting-customer-actions"

/**
 * "Who am I acting for", client side: a READ-ONLY view of what the server
 * resolved for this request (the `(main)` layout: getActingCustomerState, the
 * full customer from GET /me + X-Acting-Customer-Id). The only way to change
 * it is selectActingCustomer, a server action that validates the id with the
 * backend, writes the httpOnly cookie and re-renders / redirects in its own
 * response. No client state, no hydration, no retries, no client cookie
 * access (docs/architecture/acting-customer.md).
 */

type ActingCustomer =
  | SearchCustomerResult
  | { id: number | string; role?: string | null; price_listId?: number | null }
  | null

export type ActingSelectError = Exclude<SelectActingCustomerResult, { ok: true }>["error"]

type ActingCustomerContextValue = {
  /** The server-resolved acting customer (end-customers: themselves). */
  actingCustomer: ActingCustomer
  /** Pick a customer (validated by the server; lands on the store unless redirect is false). */
  setActingCustomer: (
    c: SearchCustomerResult | null,
    options?: { redirect?: boolean }
  ) => Promise<SelectActingCustomerResult>
  clearActingCustomer: () => Promise<SelectActingCustomerResult>
  /**
   * Re-render from the server (e.g. the cart found a different customer's
   * cart: another tab switched). Resolves undefined: the new acting
   * customer arrives as props.
   */
  resyncActingCustomer: () => Promise<number | null | undefined>
  /** A pick / clear is in flight. */
  actingPending: boolean
  /** The last refused pick (cleared by the next one). */
  actingError: ActingSelectError | null
  canActForCustomers: boolean
  isImpersonatedByManager: boolean
  /**
   * May this request order (add to cart / check out)? Server-resolved by the
   * layout (lib/util/ordering.ts); every add-to-cart and checkout entry
   * point reads THIS, never its own check.
   */
  ordering: OrderingState
}

const ActingCustomerContext =
  createContext<ActingCustomerContextValue | null>(null)

type ProviderProps = {
  /** The acting customer the server resolved for this request (null = none). */
  actingCustomer: ActingCustomer
  /** The layout's server-resolved ordering state (resolveOrdering). */
  ordering?: OrderingState
  isImpersonatedByManager?: boolean
  /** Language-prefixed URL to land on after a customer is picked. */
  landingHref?: string | null
  children: ReactNode
}

export function ActingCustomerProvider({
  actingCustomer,
  ordering: serverOrdering,
  isImpersonatedByManager = false,
  landingHref = null,
  children,
}: ProviderProps) {
  const { customer } = useCustomer()
  const router = useRouter()
  const pathname = usePathname()
  const canActForCustomers = sessionCanAct(customer)
  const [actingPending, startTransition] = useTransition()
  const [actingError, setActingError] = useState<ActingSelectError | null>(null)

  const setActingCustomer = useCallback(
    (c: SearchCustomerResult | null, options?: { redirect?: boolean }) =>
      new Promise<SelectActingCustomerResult>((resolve) => {
        if (!canActForCustomers) {
          resolve({ ok: false, error: "not_allowed" })
          return
        }
        setActingError(null)
        const id = c ? Number(c.id) : null
        // Picking (not clearing) lands on the first Store category unless the
        // caller opts out (checkout must stay put) or is already there.
        const landing = landingHref ? landingHref.split(/[?#]/)[0] : null
        const redirectTo =
          c && landingHref && options?.redirect !== false && pathname !== landing
            ? landingHref
            : null
        startTransition(async () => {
          try {
            const res = await selectActingCustomer(id, { redirectTo })
            if (!res.ok) setActingError(res.error)
            resolve(res)
          } catch (error) {
            // redirect() inside the action is handled by Next's router (the
            // navigation is part of the action response); only a transport
            // failure lands here.
            if (isRedirectSignal(error)) {
              resolve({ ok: true })
              return
            }
            setActingError("failed")
            resolve({ ok: false, error: "failed" })
          }
        })
      }),
    [canActForCustomers, landingHref, pathname]
  )

  const clearActingCustomer = useCallback(
    () => setActingCustomer(null),
    [setActingCustomer]
  )

  const resyncActingCustomer = useCallback(async () => {
    router.refresh()
    return undefined
  }, [router])

  const value: ActingCustomerContextValue = {
    actingCustomer: canActForCustomers
      ? actingCustomer
      : (customer as ActingCustomer),
    setActingCustomer,
    clearActingCustomer,
    resyncActingCustomer,
    actingPending,
    actingError,
    canActForCustomers,
    isImpersonatedByManager,
    // The server's answer; recomputed from the same inputs only where a
    // provider is mounted without it (tests / storybook).
    ordering:
      serverOrdering ??
      resolveOrdering({ sessionCustomer: customer, actingCustomer }),
  }

  return (
    <ActingCustomerContext.Provider value={value}>
      {children}
    </ActingCustomerContext.Provider>
  )
}

function isRedirectSignal(error: unknown): boolean {
  const digest = (error as { digest?: unknown } | null)?.digest
  return typeof digest === "string" && digest.startsWith("NEXT_REDIRECT")
}

export function useActingCustomer(): ActingCustomerContextValue {
  const ctx = useContext(ActingCustomerContext)
  if (!ctx)
    throw new Error(
      "useActingCustomer must be used inside ActingCustomerProvider"
    )
  return ctx
}
