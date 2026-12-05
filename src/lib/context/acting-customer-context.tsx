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
import { canActForCustomers as roleCanAct } from "@lib/util/roles"
import {
  setActingCustomerCookie,
  clearActingCustomerCookie,
  readActingCustomerCookie,
} from "@lib/util/acting-customer-cookie"
import type { SearchCustomerResult } from "@lib/furnisystems-sdk/modules/customer/types"
import {
  isSlimActingRow,
  shouldAdoptServerActing,
} from "@lib/util/effective-customer"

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
  canActForCustomers: boolean
  isImpersonatedByManager: boolean
  /**
   * true while the picked customer is still the slim selector row (its
   * palettes, price lists, components and discount are not loaded yet).
   * Consumers must show a loading state, never "no palette".
   */
  actingHydrating: boolean
}

type ActingFetchResult =
  | { ok: true; customer: ActingCustomer }
  | { ok: false }

/**
 * The hydrated acting customer from GET /api/acting-customer. A plain fetch,
 * NOT a server action: actions share Next's router action queue, where the
 * router.push / router.refresh of a pick discards them (the row then stayed
 * slim and the configurator claimed the customer had no palette).
 */
async function fetchActingCustomer(): Promise<ActingFetchResult> {
  try {
    const res = await fetch("/api/acting-customer", {
      cache: "no-store",
      credentials: "same-origin",
    })
    if (!res.ok) return { ok: false }
    const body = (await res.json()) as { customer?: ActingCustomer }
    return { ok: true, customer: body.customer ?? null }
  } catch {
    return { ok: false }
  }
}

const HYDRATION_RETRY_MS = [0, 1500, 4000, 10000]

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
  const canActForCustomers = roleCanAct(customer)

  // For non-agent/admin, the acting customer is always the logged-in customer.
  // For agent/admin, we maintain selectable state seeded from the server-side initial value.
  const [acting, setActing] = useState<ActingCustomer>(
    canActForCustomers ? initialActingCustomer : (customer as ActingCustomer)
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

  // The layout re-resolves the acting customer on the server after every
  // router.refresh (setActingCustomer always triggers one). When it is the
  // customer we are showing as a slim row, take the hydrated one: this path
  // needs no extra request and cannot be lost. A prop for another customer
  // never wins (a newer pick must not be overwritten by a stale prop).
  useEffect(() => {
    if (!canActForCustomers) return
    setActing((prev) =>
      shouldAdoptServerActing(
        prev as { id: number | string; slim?: boolean } | null,
        initialActingCustomer as { id: number | string; slim?: boolean } | null
      )
        ? initialActingCustomer
        : prev
    )
  }, [initialActingCustomer, canActForCustomers])

  // Picked customer whose slim selector row still has to be hydrated, and the
  // path we must land on first (null = no navigation pending).
  const [pendingHydration, setPendingHydration] = useState<{
    id: string
    awaitPath: string | null
  } | null>(null)

  useEffect(() => {
    if (!pendingHydration) return
    const { id: pickedId, awaitPath } = pendingHydration
    let cancelled = false
    const timers: ReturnType<typeof setTimeout>[] = []
    const attempt = (i: number) => {
      if (cancelled) return
      // On REST v1 the selector row is slim (no files, palettes, tags, price
      // lists, discount), so read the full acting customer back from the
      // server (same resolver as the layout). Only applied while the same
      // customer is still selected; retried on failure, because a customer
      // left slim looks like "no palette / no price list".
      void fetchActingCustomer().then((res) => {
        if (cancelled) return
        if (res.ok && res.customer && String(res.customer.id) === pickedId) {
          setActing((prev) =>
            prev && String(prev.id) === pickedId && isSlimActingRow(prev as { slim?: boolean })
              ? res.customer
              : prev
          )
          setPendingHydration((p) => (p && p.id === pickedId ? null : p))
          return
        }
        // Another customer is selected now, or none: nothing to hydrate.
        if (res.ok) {
          setPendingHydration((p) => (p && p.id === pickedId ? null : p))
          return
        }
        if (i + 1 < HYDRATION_RETRY_MS.length) {
          timers.push(setTimeout(() => attempt(i + 1), HYDRATION_RETRY_MS[i + 1]))
        }
      })
    }
    // Wait for a pending navigation to commit (the layout's refreshed prop
    // usually lands first and makes this a no-op); fall back so a redirected
    // or never-landing push cannot leave the row slim forever.
    if (awaitPath && pathname !== awaitPath) {
      timers.push(setTimeout(() => attempt(0), 1500))
    } else {
      attempt(0)
    }
    return () => {
      cancelled = true
      timers.forEach(clearTimeout)
    }
    // pathname is deliberately not a dependency of the retry loop: only the
    // pick (pendingHydration) and the landing commit restart it.
  }, [pendingHydration, pathname])

  const setActingCustomer = useCallback(
    (c: SearchCustomerResult | null, options?: { redirect?: boolean }) => {
      if (!canActForCustomers) return // no-op for end-customers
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
    [canActForCustomers, router, pathname, landingHref]
  )

  const clearActingCustomer = useCallback(() => {
    setActingCustomer(null)
  }, [setActingCustomer])

  const resyncActingCustomer = useCallback(async () => {
    if (!canActForCustomers) return undefined
    const res = await fetchActingCustomer()
    if (!res.ok) return undefined
    setActing((prev) => {
      // Keep the current object when the id is unchanged (no needless re-renders).
      // A slim selector row is replaced by the hydrated one, though.
      if (
        prev &&
        res.customer &&
        String(prev.id) === String(res.customer.id) &&
        !isSlimActingRow(prev as { slim?: boolean })
      )
        return prev
      return res.customer as ActingCustomer
    })
    return res.customer ? Number(res.customer.id) : null
  }, [canActForCustomers])

  const exposedActing: ActingCustomer = canActForCustomers
    ? actingIsStale
      ? null
      : acting
    : (customer as ActingCustomer)

  const value: ActingCustomerContextValue = {
    actingCustomer: exposedActing,
    actingHydrating:
      canActForCustomers &&
      exposedActing != null &&
      isSlimActingRow(exposedActing as { slim?: boolean }),
    setActingCustomer,
    clearActingCustomer,
    resyncActingCustomer,
    canActForCustomers,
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
