"use client"

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react"
import { usePathname, useRouter } from "next/navigation"
import { useCustomer } from "./customer-context"
import { isAgentOrAdmin as roleIsAgentOrAdmin } from "@lib/util/roles"
import {
  setActingCustomerCookie,
  clearActingCustomerCookie,
  readActingCustomerCookie,
} from "@lib/util/acting-customer-cookie"
import type { SearchCustomerResult } from "@lib/furnisystems-sdk/modules/customer/types"
import { getActingCustomerForSelector } from "@lib/data/customer-search"

type ActingCustomer =
  | SearchCustomerResult
  | { id: number | string; role?: string | null; price_listId?: number | null }
  | null

type ActingCustomerContextValue = {
  actingCustomer: ActingCustomer
  setActingCustomer: (
    c: SearchCustomerResult | null,
    options?: { redirect?: boolean }
  ) => void
  clearActingCustomer: () => void
  /**
   * Re-read the acting customer from the server (cookie) without writing the
   * cookie or navigating, e.g. after it changed in another tab. Resolves to
   * the resynced customer id (null = none), or undefined if it could not be
   * read / does not apply (end-customers).
   */
  resyncActingCustomer: () => Promise<number | null | undefined>
  isAgentOrAdmin: boolean
  isImpersonatedByManager: boolean
}

const ActingCustomerContext =
  createContext<ActingCustomerContextValue | null>(null)

type ProviderProps = {
  initialActingCustomer: ActingCustomer
  /**
   * The acting-cookie id the server found stale (the customer no longer
   * exists / is no longer managed), else null. The server cannot delete the
   * cookie in a render, so it is cleared here, in the browser.
   */
  staleActingId?: number | null
  isImpersonatedByManager?: boolean
  /** Language-prefixed URL to land on after a customer is picked. */
  landingHref?: string | null
  children: ReactNode
}

export function ActingCustomerProvider({
  initialActingCustomer,
  staleActingId = null,
  isImpersonatedByManager = false,
  landingHref = null,
  children,
}: ProviderProps) {
  const { customer } = useCustomer()
  const router = useRouter()
  const pathname = usePathname()
  const isAgentOrAdmin = roleIsAgentOrAdmin(customer)

  // For non-agent/admin, the acting customer is always the logged-in customer.
  // For agent/admin, we maintain selectable state seeded from the server-side initial value.
  const [acting, setActing] = useState<ActingCustomer>(
    isAgentOrAdmin ? initialActingCustomer : (customer as ActingCustomer)
  )

  // Stale acting cookie (server-signalled). The render already served the
  // agent's own scope, so never present the old customer as selected, not
  // even for one frame; then drop the cookie so later renders stop retrying.
  const actingIsStale =
    staleActingId != null &&
    acting != null &&
    Number((acting as { id: number | string }).id) === staleActingId

  useEffect(() => {
    if (staleActingId == null) return
    // Only the cookie the server judged: a customer picked since (another
    // tab, or after this render) must survive.
    if (readActingCustomerCookie() === staleActingId) {
      clearActingCustomerCookie()
    }
    setActing((prev) =>
      prev != null && Number((prev as { id: number | string }).id) === staleActingId
        ? null
        : prev
    )
  }, [staleActingId])

  // Picked customer whose slim selector row still has to be hydrated, and the
  // path we must land on first (null = no navigation pending).
  const [pendingHydration, setPendingHydration] = useState<{
    id: string
    awaitPath: string | null
  } | null>(null)

  useEffect(() => {
    if (!pendingHydration) return
    const { id: pickedId, awaitPath } = pendingHydration
    let timer: ReturnType<typeof setTimeout> | undefined
    const run = () => {
      setPendingHydration(null)
      // On REST v1 the selector row is slim (no files, palettes, tags, price
      // lists), so read the full acting customer back from the server (same
      // resolver as the layout). Only applied while the same customer is
      // still selected.
      getActingCustomerForSelector()
        .then((res) => {
          if (!res.ok || !res.customer || String(res.customer.id) !== pickedId) return
          setActing((prev) =>
            prev && String(prev.id) === pickedId ? (res.customer as ActingCustomer) : prev
          )
        })
        .catch(() => undefined)
    }
    if (awaitPath && pathname !== awaitPath) {
      // Wait for the navigation to commit; fall back so a redirected or
      // never-landing push cannot leave the row slim forever.
      timer = setTimeout(run, 4000)
    } else {
      run()
    }
    return () => {
      if (timer) clearTimeout(timer)
    }
  }, [pendingHydration, pathname])

  const setActingCustomer = useCallback(
    (c: SearchCustomerResult | null, options?: { redirect?: boolean }) => {
      if (!isAgentOrAdmin) return // no-op for end-customers
      if (c) {
        setActingCustomerCookie(typeof c.id === "string" ? Number(c.id) : c.id)
      } else {
        clearActingCustomerCookie()
      }
      setActing(c as ActingCustomer)
      // Picking (not clearing) a customer lands on the first Store category,
      // unless the caller opts out (checkout must stay put).
      const shouldRedirect = c && landingHref && options?.redirect !== false
      const willNavigate = Boolean(shouldRedirect && pathname !== landingHref)
      // Hydrate the picked row AFTER navigation settles. A server action in
      // flight when router.push is dispatched is discarded by Next's action
      // queue, and every action queued behind it (router.refresh, the cart
      // fetch) is chained onto the discarded node and never settles.
      setPendingHydration(
        c
          ? {
              id: String(c.id),
              awaitPath: willNavigate ? (landingHref as string).split(/[?#]/)[0] : null,
            }
          : null
      )
      if (willNavigate) {
        router.push(landingHref as string)
      }
      // Always refresh: the new cookie must be reflected by the server
      // render (filtered listings), not by a cached RSC payload.
      router.refresh()
    },
    [isAgentOrAdmin, router, pathname, landingHref]
  )

  const clearActingCustomer = useCallback(() => {
    setActingCustomer(null)
  }, [setActingCustomer])

  const resyncActingCustomer = useCallback(async () => {
    if (!isAgentOrAdmin) return undefined
    const res = await getActingCustomerForSelector()
    if (!res.ok) return undefined
    setActing((prev) => {
      // Keep the current object when the id is unchanged (no needless re-renders).
      if (prev && res.customer && String(prev.id) === String(res.customer.id)) return prev
      return res.customer as ActingCustomer
    })
    return res.customer ? Number(res.customer.id) : null
  }, [isAgentOrAdmin])

  const value: ActingCustomerContextValue = {
    actingCustomer: isAgentOrAdmin
      ? actingIsStale
        ? null
        : acting
      : (customer as ActingCustomer),
    setActingCustomer,
    clearActingCustomer,
    resyncActingCustomer,
    isAgentOrAdmin,
    isImpersonatedByManager,
  }

  return (
    <ActingCustomerContext.Provider value={value}>
      {children}
    </ActingCustomerContext.Provider>
  )
}

export function useActingCustomer(): ActingCustomerContextValue {
  const ctx = useContext(ActingCustomerContext)
  if (!ctx)
    throw new Error(
      "useActingCustomer must be used inside ActingCustomerProvider"
    )
  return ctx
}
