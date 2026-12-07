"use client"

import { useEffect, useRef, useState } from "react"
import { ChevronDown, X } from "lucide-react"
import { searchCustomersForSelector } from "@lib/data/customer-search"
import SearchInput from "@modules/common/components/search-input"
import { useTranslations } from "@lib/i18n"
import type { SearchCustomerResult } from "@lib/furnisystems-sdk/modules/customer/types"
import { orderCustomerName } from "@lib/util/orders-customers"

const DEBOUNCE_MS = 250

export interface OrdersCustomerFilterValue {
  id: number
  label: string
  code: string
}

/**
 * The orders table's customer filter for sessions that read several
 * customers' orders (canActForCustomers). Default: all customers. The options
 * are the session's customers (GET /me/managed-customers through
 * searchCustomersForSelector, the top-bar picker's search); picking one only
 * filters the table, it never changes the acting customer.
 */
export default function OrdersCustomerFilter({
  value,
  onChange,
}: {
  value: OrdersCustomerFilterValue | null
  onChange: (value: OrdersCustomerFilterValue | null) => void
}) {
  const { t } = useTranslations("account")
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState("")
  const [results, setResults] = useState<SearchCustomerResult[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(false)
  const seqRef = useRef(0)
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const seq = ++seqRef.current
    const handle = setTimeout(
      async () => {
        setLoading(true)
        setError(false)
        try {
          const data = await searchCustomersForSelector({
            query,
            limit: query ? 20 : 10,
          })
          if (seq === seqRef.current) setResults(data)
        } catch {
          if (seq === seqRef.current) setError(true)
        } finally {
          if (seq === seqRef.current) setLoading(false)
        }
      },
      query ? DEBOUNCE_MS : 0
    )
    return () => clearTimeout(handle)
  }, [open, query])

  // close on an outside click / Escape
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false)
    }
    document.addEventListener("mousedown", onDown)
    document.addEventListener("keydown", onKey)
    return () => {
      document.removeEventListener("mousedown", onDown)
      document.removeEventListener("keydown", onKey)
    }
  }, [open])

  const pick = (next: OrdersCustomerFilterValue | null) => {
    setOpen(false)
    setQuery("")
    onChange(next)
  }

  return (
    <div ref={rootRef} className="relative w-full md:w-[260px]">
      <div className="flex items-stretch border border-zinc-300 bg-white">
        <button
          type="button"
          data-testid="orders-customer-filter"
          data-customer-id={value?.id ?? ""}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-label={t("orders-customer-filter")}
          onClick={() => setOpen((o) => !o)}
          className="flex flex-1 items-center justify-between gap-2 px-3 py-2 text-left text-sm text-dark-blue min-w-0"
        >
          <span className="truncate">
            {value ? value.label : t("orders-customer-filter-all")}
          </span>
          <ChevronDown className="h-4 w-4 flex-shrink-0 text-gray-500" />
        </button>
        {value && (
          <button
            type="button"
            data-testid="orders-customer-filter-clear"
            aria-label={t("orders-customer-filter-clear")}
            title={t("orders-customer-filter-clear")}
            onClick={() => pick(null)}
            className="flex items-center px-2 text-gray-500 hover:text-dark-blue"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>
      {open && (
        <div className="absolute right-0 z-30 mt-1 w-full min-w-[280px] border border-zinc-300 bg-white shadow-lg">
          <div className="border-b border-gray-200 p-2">
            <SearchInput
              value={query}
              onChange={setQuery}
              placeholder={t("orders-customer-filter-search")}
              autoFocus
            />
          </div>
          <ul role="listbox" className="max-h-72 overflow-y-auto">
            <li>
              <button
                type="button"
                role="option"
                aria-selected={value === null}
                data-testid="orders-customer-filter-all"
                onClick={() => pick(null)}
                className="w-full px-3 py-2 text-left text-sm font-medium text-dark-blue hover:bg-gray-50"
              >
                {t("orders-customer-filter-all")}
              </button>
            </li>
            {loading && (
              <li className="px-3 py-3 text-sm text-gray-500">…</li>
            )}
            {!loading && error && (
              <li className="px-3 py-3 text-sm text-red-600">
                {t("orders-customer-filter-error")}
              </li>
            )}
            {!loading && !error && results.length === 0 && (
              <li className="px-3 py-3 text-sm text-gray-500">
                {t("orders-customer-filter-empty")}
              </li>
            )}
            {!loading &&
              !error &&
              results.map((c) => {
                const label = orderCustomerName({
                  name: c.name,
                  company_name: c.b2b_company_name,
                })
                return (
                  <li key={c.id}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={value?.id === c.id}
                      data-testid="orders-customer-filter-option"
                      data-customer-id={c.id}
                      onClick={() =>
                        pick({ id: c.id, label, code: c.account_code ?? "" })
                      }
                      className={`w-full px-3 py-2 text-left hover:bg-gray-50 ${
                        value?.id === c.id ? "bg-gold/10" : ""
                      }`}
                    >
                      <span className="block font-mono text-xs text-gray-500">
                        {c.account_code}
                      </span>
                      <span className="block text-sm font-medium text-dark-blue">
                        {label}
                      </span>
                    </button>
                  </li>
                )
              })}
          </ul>
        </div>
      )}
    </div>
  )
}
