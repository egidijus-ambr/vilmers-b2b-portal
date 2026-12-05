"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { X } from "lucide-react"
import { useActingCustomer } from "@lib/context/acting-customer-context"
import { searchCustomersForSelector } from "@lib/data/customer-search"
import SearchInput from "@modules/common/components/search-input"
import Button from "@modules/common/components/button"
import { useTranslations } from "@lib/i18n"
import type { SearchCustomerResult } from "@lib/furnisystems-sdk/modules/customer/types"

const DEBOUNCE_MS = 250

type Props = { onPick: () => void; redirectOnPick?: boolean }

export default function CustomerList({
  onPick,
  redirectOnPick = true,
}: Props) {
  const { t } = useTranslations("common")
  const {
    actingCustomer,
    setActingCustomer,
    clearActingCustomer,
    actingPending,
    actingError,
  } = useActingCustomer()
  const acting = actingCustomer as SearchCustomerResult | null
  const actingId = acting?.id ?? null
  const [query, setQuery] = useState("")
  const [results, setResults] = useState<SearchCustomerResult[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [retryTick, setRetryTick] = useState(0)
  const seqRef = useRef(0)

  // A pick that redirects re-renders the layout with the new acting customer
  // (the action's own response); close the list when it arrives.
  const openedForRef = useRef(actingId)
  useEffect(() => {
    if (actingId !== openedForRef.current) onPick()
  }, [actingId, onPick])

  useEffect(() => {
    const seq = ++seqRef.current
    const handle = setTimeout(
      async () => {
        setLoading(true)
        setError(null)
        try {
          const data = await searchCustomersForSelector(
            query ? { query, limit: 20 } : { query: "", limit: 10 }
          )
          if (seq !== seqRef.current) return
          setResults(data)
        } catch (e) {
          if (seq !== seqRef.current) return
          setError(t("customers-load-error"))
        } finally {
          if (seq === seqRef.current) setLoading(false)
        }
      },
      query ? DEBOUNCE_MS : 0
    )
    return () => clearTimeout(handle)
  }, [query, retryTick])

  const displayResults = useMemo<SearchCustomerResult[]>(() => {
    // Pin the acting customer to the top of the Recent list (no query mode).
    if (!query && acting && actingId != null) {
      return [acting, ...results.filter((r) => r.id !== actingId)]
    }
    return results
  }, [query, acting, actingId, results])

  return (
    <div className="w-full">
      <div className="border-b border-gray-200 p-2">
        <SearchInput
          value={query}
          onChange={setQuery}
          placeholder={t("search-customers")}
          autoFocus
        />
      </div>
      {actingError && (
        <p
          role="alert"
          data-testid="acting-select-error"
          data-error={actingError}
          className="px-3 pt-2 text-sm text-red-600"
        >
          {t(`acting-select-${actingError.replace("_", "-")}`)}
        </p>
      )}
      <p className="px-3 pt-2 text-xs uppercase text-gray-500">
        {query ? t("results") : t("recent")}
      </p>
      {loading && (
        <p className="px-3 py-4 text-sm text-gray-500">{t("loading")}</p>
      )}
      {error && (
        <div className="flex flex-col gap-2 px-3 py-4 text-sm text-red-600">
          <span>{error}</span>
          <Button
            variant="outline"
            className="self-start px-4 py-1.5 text-xs"
            onClick={() => setRetryTick((t) => t + 1)}
          >
            {t("retry")}
          </Button>
        </div>
      )}
      {!loading && !error && displayResults.length === 0 && (
        <p className="px-3 py-4 text-sm text-gray-500">{t("no-customers-found")}</p>
      )}
      {!loading && !error && displayResults.length > 0 && (
        <ul className="max-h-72 overflow-y-auto">
          {displayResults.map((c) => {
            const isActing = actingId != null && c.id === actingId
            return (
              <li
                key={c.id}
                className={
                  isActing ? "border-l-2 border-gold bg-gold/10" : undefined
                }
              >
                <div className="flex items-stretch">
                  <button
                    type="button"
                    data-testid="customer-option"
                    data-customer-id={c.id}
                    disabled={actingPending}
                    aria-busy={actingPending}
                    className={`flex-1 px-3 py-2 text-left ${
                      isActing ? "hover:bg-gold/20" : "hover:bg-gray-50"
                    }`}
                    onClick={async () => {
                      // The server validates the pick; the popover closes
                      // only when it was accepted (a refusal is shown here).
                      const res = await setActingCustomer(c, { redirect: redirectOnPick })
                      if (res.ok) onPick()
                    }}
                  >
                    <span className="block font-mono text-xs text-gray-500">
                      {c.account_code}
                    </span>
                    <span className="flex items-center gap-2">
                      <span className="font-medium text-dark-blue">
                        {c.b2b_company_name ?? c.name}
                      </span>
                      {c.customer_group?.name && (
                        <span className="inline-flex items-center rounded bg-gray-100 px-1.5 py-0.5 text-[10px] font-medium text-gray-700">
                          {c.customer_group.name}
                        </span>
                      )}
                    </span>
                    {c.email && (
                      <span className="block text-xs text-gray-500">
                        {c.email}
                      </span>
                    )}
                  </button>
                  {isActing && (
                    <button
                      type="button"
                      onClick={async (e) => {
                        e.stopPropagation()
                        const res = await clearActingCustomer()
                        if (res.ok) onPick()
                      }}
                      aria-label={t("clear-acting-customer")}
                      data-testid="clear-acting-customer"
                      className="flex items-center px-3 text-dark-blue hover:bg-gold/20"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
