"use client"

import React, { useEffect, useRef, useState, useCallback } from "react"
import { useRouter, useParams } from "next/navigation"
import { formatPrice } from "@lib/util/money"
import { capitalizeFirstLetter } from "@lib/util/string"
import StatusBadge from "../status-badge"
import PhaseBadge from "../phase-badge"
import ErpChangedMarker from "../erp-changed-marker"
import ReferencesTooltip from "../references-tooltip"
import { FileText } from "lucide-react"
import { Order } from "@lib/furnisystems-sdk/modules/customer/types"
import { useTranslations, useI18n } from "@lib/i18n"
import { useCustomer, useCanSeePrices } from "@lib/context/customer-context"
import { canActForCustomers } from "@lib/util/roles"
import {
  TableHeader,
  TableHeaderCell,
} from "@modules/common/components/table-header"
import SearchInput from "@modules/common/components/search-input"
import TablePagination from "@modules/common/components/table-pagination"
import { features } from "@lib/features"
import { formatDate } from "@lib/util/format-date"
import {
  OrdersPageState,
  toOrdersPageState,
} from "./page-state"
import OrdersCustomerFilter, {
  type OrdersCustomerFilterValue,
} from "./customer-filter"
import {
  orderCustomerCode,
  orderCustomerName,
} from "@lib/util/orders-customers"

/**
 * The ordering customer of a row (sessions that read several customers'
 * orders): company name (else name) and the account code.
 */
const OrderCustomerCell = ({
  order,
  compact = false,
}: {
  order: Order
  compact?: boolean
}) => {
  const code = orderCustomerCode(order.purchased_by)
  return (
    <span data-testid="order-customer" data-customer-id={order.purchased_by?.id ?? ""}>
      <span className={compact ? "" : "block text-xs leading-tight"}>
        {orderCustomerName(order.purchased_by)}
      </span>
      {code && (
        <span
          className={`block font-mono text-gray-500 ${
            compact ? "text-[10px]" : "text-[10px] mt-0.5"
          }`}
        >
          {code}
        </span>
      )}
    </span>
  )
}

/** Small icon link shown next to the status pill for orders that already have an invoice PDF attached. */
const InvoiceDownloadLink = ({ orderId }: { orderId: string }) => {
  const { t } = useTranslations("account")

  return (
    <a
      href={`/api/orders/${orderId}/invoice`}
      target="_blank"
      rel="noreferrer"
      title={t("download-invoice")}
      aria-label={t("download-invoice")}
      onClick={(e) => e.stopPropagation()}
      className="inline-flex flex-shrink-0 text-gray-400 hover:text-dark-blue transition-colors"
    >
      <FileText className="h-4 w-4" />
    </a>
  )
}

interface OrdersTableProps {
  /** First page (no search), read on the server by the page. */
  initialData: OrdersPageState
  /** Optional prop to show only limited number of orders (for overview page) */
  pageSize?: number
  /** When true, hides the internal "Orders" h2 and description paragraph. Search inputs are still rendered. Used on the orders page where PageHeader already shows the title. */
  hideTitle?: boolean
}

const emptyPage = (pageSize: number): OrdersPageState => ({
  orders: [],
  totalCount: 0,
  currentPage: 1,
  totalPages: 1,
  pageSize,
  hasNextPage: false,
  hasPreviousPage: false,
})

const OrdersTable = ({
  initialData,
  pageSize = 10,
  hideTitle = false,
}: OrdersTableProps) => {
  const { customer } = useCustomer()
  // Boolean, not the object: a refresh hands out a new customer object.
  const hasCustomer = Boolean(customer)
  const canSeePrices = useCanSeePrices()
  const { t } = useTranslations("account")
  const { language } = useI18n()
  const router = useRouter()
  const params = useParams()
  const languageCode = params?.languageCode as string

  const [ordersData, setOrdersData] = useState<OrdersPageState>(initialData)
  const [loading, setLoading] = useState(false)
  const [searchTerm, setSearchTerm] = useState("")
  // Acting roles: the customer filter (null = all customers, the default and
  // what the server-rendered first page shows). Never the acting customer:
  // the orders are the session's (docs/architecture/agent-all-orders.md).
  const [customerFilter, setCustomerFilter] =
    useState<OrdersCustomerFilterValue | null>(null)
  const customerFilterId = customerFilter?.id ?? null

  // Debounced search to avoid too many API calls
  const [debouncedSearchTerm, setDebouncedSearchTerm] = useState("")

  // Later pages / search / customer filter: a plain abortable GET (never a
  // server action, see app/api/account/orders/route.ts). `initialData` only
  // seeds the state: the parent keys this component by the data scope (the
  // logged-in customer, getAccountScopeKey; NOT the acting customer, which
  // does not narrow orders), so a login change remounts it (fresh state, the
  // unmount cleanup below aborts any in-flight request) while an unrelated
  // router.refresh() or a top-bar customer switch keeps search / page /
  // filter untouched.
  // `lastSearchRef` / `lastFilterRef` are what the displayed rows were
  // fetched for ("" / null = the server-rendered first page), so the effect
  // never re-fetches what is already on screen.
  const lastSearchRef = useRef("")
  const lastFilterRef = useRef<number | null>(null)
  const abortRef = useRef<AbortController | null>(null)

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearchTerm(searchTerm)
    }, 500)

    return () => clearTimeout(timer)
  }, [searchTerm])

  const fetchOrders = useCallback(
    async (
      page: number = 1,
      search: string = "",
      customerId: number | null = null
    ) => {
      lastSearchRef.current = search
      lastFilterRef.current = customerId
      abortRef.current?.abort()
      const controller = new AbortController()
      abortRef.current = controller
      try {
        setLoading(true)
        const qs = new URLSearchParams({
          limit: String(pageSize),
          offset: String((page - 1) * pageSize),
        })
        if (search) qs.set("q", search)
        if (customerId !== null) qs.set("customerId", String(customerId))
        const res = await fetch(`/api/account/orders?${qs}`, {
          signal: controller.signal,
          cache: "no-store",
          credentials: "same-origin",
        })
        if (!res.ok) throw new Error(`orders ${res.status}`)
        const result = (await res.json()) as {
          orders?: Order[]
          totalCount?: number
        }
        setOrdersData(toOrdersPageState(result, page, pageSize))
      } catch (error) {
        if (controller.signal.aborted) return
        console.error("Error loading orders:", error)
        setOrdersData(emptyPage(pageSize))
      } finally {
        if (abortRef.current === controller) {
          setLoading(false)
          abortRef.current = null
        }
      }
    },
    [pageSize]
  )

  useEffect(() => {
    if (!hasCustomer) {
      return
    }
    if (
      lastSearchRef.current === debouncedSearchTerm &&
      lastFilterRef.current === customerFilterId
    ) {
      return
    }

    fetchOrders(1, debouncedSearchTerm, customerFilterId)
  }, [hasCustomer, debouncedSearchTerm, customerFilterId, fetchOrders])

  useEffect(() => () => abortRef.current?.abort(), [])

  const handlePageChange = (page: number) => {
    fetchOrders(page, debouncedSearchTerm, customerFilterId)
  }

  const handleCustomerFilterChange = (
    next: OrdersCustomerFilterValue | null
  ) => {
    setCustomerFilter(next)
    setOrdersData((prev) => ({ ...prev, currentPage: 1 }))
  }

  const handleSearchChange = (term: string) => {
    setSearchTerm(term)
    // Reset to page 1 when searching
    if (term !== debouncedSearchTerm) {
      setOrdersData((prev) => ({ ...prev, currentPage: 1 }))
    }
  }

  // Early returns after all hooks have been called
  if (!customer) {
    return null
  }

  // Show empty state if no orders found
  // if (orders.length === 0 && !loading) {
  //   return (
  //     <div className="bg-white rounded-lg p-8 text-center">
  //       <p className="text-gray-500">No orders found</p>
  //     </div>
  //   )
  // }

  // A session that reads several customers' orders (agent, manager, portal
  // admin: the backend's acting capability): Customer column + filter
  const isAgent = canActForCustomers(customer)

  // Check if order details feature is enabled
  const isOrderDetailsEnabled = features.orderDetails

  // Use ordersData if available, otherwise fall back to empty state
  const orders = ordersData.orders
  const currentPage = ordersData.currentPage || 1
  const totalPages = ordersData.totalPages || 1
  const totalCount = ordersData.totalCount || 0
  return (
    <div className="bg-white pb-6">
      {/* Header */}
      <div className={hideTitle ? "px-4 md:px-6 py-4" : "p-4 md:p-6"}>
        <div className="flex flex-col md:flex-row md:items-end md:justify-between">
          {!hideTitle && (
            <div className="mb-4 md:mb-0">
              <h3 className="font-medium text-gray-900">
                {t("orders")}
              </h3>
              <p className="text-gray-600 mt-2 max-w-md text-sm md:text-base">
                {t("orders-description")}
              </p>
            </div>
          )}

          {/* Filter + search - Hidden on mobile, shown on desktop */}
          <div className="hidden md:flex items-center gap-2">
            {isAgent && (
              <OrdersCustomerFilter
                value={customerFilter}
                onChange={handleCustomerFilterChange}
              />
            )}
            <div className="w-[368px]">
              <SearchInput value={searchTerm} onChange={handleSearchChange} placeholder={t("search-placeholder")} />
            </div>
          </div>
        </div>

        {/* Filter + search - Shown on mobile below description */}
        <div className={`md:hidden flex flex-col gap-2 ${hideTitle ? "" : "mt-4"}`}>
          {isAgent && (
            <OrdersCustomerFilter
              value={customerFilter}
              onChange={handleCustomerFilterChange}
            />
          )}
          <SearchInput value={searchTerm} onChange={handleSearchChange} placeholder={t("search-placeholder")} />
        </div>
      </div>

      {/* Mobile card list — visible below xsmall (512px), hidden at xsmall+ */}
      <div className="xsmall:hidden mx-4 flex flex-col gap-3">
        {loading ? (
          <div className="flex justify-center py-8">
            <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-dark-blue" />
          </div>
        ) : orders.length === 0 ? (
          <p className="text-center py-8 text-gray-500 text-sm">
            {t("no-orders-found")}
          </p>
        ) : (
          orders.map((order) => (
            <div
              key={order.id}
              onClick={
                isOrderDetailsEnabled
                  ? () =>
                      router.push(
                        `/${languageCode}/account/orders/details/${order.id}`
                      )
                  : undefined
              }
              className={`border border-zinc-300 bg-white overflow-hidden ${
                isOrderDetailsEnabled
                  ? "cursor-pointer active:bg-gray-50"
                  : ""
              }`}
            >
              {/* Card header — Order ID + date */}
              <div className="px-4 py-3 border-b border-zinc-200 flex items-start justify-between bg-gold-20">
                <div>
                  <div className="font-semibold text-sm text-gray-900">
                    {order.display_id || order.id.slice(-8)}
                  </div>
                  <div className="text-xs text-gray-500 mt-0.5">
                    {formatDate(order.created_at, language)}
                  </div>
                </div>
                <div className="flex flex-col items-end gap-1">
                  <div className="flex items-center gap-1.5">
                    <StatusBadge
                      status={order.order_status || "AWAITING_CONFIRMATION"}
                    />
                    <PhaseBadge phase={order.phase} />
                    {order.invoice_pdf_url && (
                      <InvoiceDownloadLink orderId={order.id} />
                    )}
                  </div>
                  <ErpChangedMarker fields={order.erp_changed_fields} />
                </div>
              </div>

              {/* Card body — label / value rows */}
              <div className="divide-y divide-zinc-100">
                {/* Items */}
                <div className="flex items-center justify-between px-4 py-2.5">
                  <span className="text-sm text-gray-500">{t("items")}</span>
                  <span className="text-sm text-dark-blue font-medium">
                    {order.order_items_count ?? order.items?.length ?? 0}
                  </span>
                </div>

                {/* Confirmed shipping date */}
                <div className="flex items-center justify-between px-4 py-2.5">
                  <span className="text-sm text-gray-500">
                    {t("confirmed-delivery-date")}
                  </span>
                  <span className="text-sm text-dark-blue font-medium">
                    {order.confirmed_delivery_date
                      ? formatDate(order.confirmed_delivery_date, language)
                      : "-"}
                  </span>
                </div>

                {/* Customer (agent) or Location (regular user) */}
                <div className="flex items-center justify-between px-4 py-2.5">
                  <span className="text-sm text-gray-500">
                    {isAgent ? t("customer") : t("location")}
                  </span>
                  <span className="text-sm text-dark-blue font-medium text-right max-w-[55%] break-words leading-tight">
                    {isAgent ? (
                      <OrderCustomerCell order={order} compact />
                    ) : (
                      order.purchased_subAccount?.name || "-"
                    )}
                  </span>
                </div>

                {/* Order type */}
                <div className="flex items-center justify-between px-4 py-2.5">
                  <span className="text-sm text-gray-500">{t("type")}</span>
                  <span className="text-sm text-dark-blue font-medium">
                    {order.order_type
                      ? capitalizeFirstLetter(order.order_type)
                      : "-"}
                  </span>
                </div>

                {/* Total amount */}
                {canSeePrices && (
                <div className="flex items-center justify-between px-4 py-2.5">
                  <span className="text-sm text-gray-500">
                    {t("total-price")}
                  </span>
                  <div
                    className={`flex items-center gap-1 text-sm font-medium ${
                      order.total_price_confirmed
                        ? "text-green-700"
                        : "text-dark-blue"
                    }`}
                    title={
                      order.total_price_confirmed
                        ? t("confirmed-price")
                        : t("unconfirmed-price")
                    }
                  >
                    {order.total_price_confirmed && (
                      <svg
                        className="h-4 w-4 text-green-600 flex-shrink-0"
                        fill="currentColor"
                        viewBox="0 0 20 20"
                      >
                        <path
                          fillRule="evenodd"
                          d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z"
                          clipRule="evenodd"
                        />
                      </svg>
                    )}
                    {formatPrice({
                      amount:
                        order.total_price_confirmed || order.total_price,
                      currency_code: order.currency_code || "EUR",
                      language,
                    })}
                  </div>
                </div>
                )}
              </div>
            </div>
          ))
        )}
      </div>

      {/* Table — hidden below xsmall (512px), visible at xsmall+ */}
      <div className="hidden xsmall:block overflow-x-auto mx-4 md:mx-6 border border-zinc-300">
        <table className="min-w-full divide-y divide-gray-200">
          <TableHeader>
            <TableHeaderCell className="px-3 md:px-6">
              {t("order-id")}
            </TableHeaderCell>
            {isAgent && (
              <TableHeaderCell className="hidden md:table-cell w-[300px]">
                {t("customer")}
              </TableHeaderCell>
            )}
            {!isAgent && (
              <TableHeaderCell className="hidden md:table-cell w-[300px]">
                {t("location")}
              </TableHeaderCell>
            )}
            <TableHeaderCell className="hidden lg:table-cell">
              {t("confirmed-delivery-date")}
            </TableHeaderCell>
            <TableHeaderCell className="hidden sm:table-cell">
              {t("type")}
            </TableHeaderCell>
            <TableHeaderCell>{t("items")}</TableHeaderCell>
            <TableHeaderCell>{t("status")}</TableHeaderCell>
            {canSeePrices && (
              <TableHeaderCell align="right">
                {t("total-price")}
              </TableHeaderCell>
            )}
          </TableHeader>
          {orders.length === 0 && !loading && (
            <tbody>
              <tr>
                <td
                  colSpan={isAgent ? 8 : 7}
                  className="text-center py-8 text-gray-500"
                >
                  {t("no-orders-found")}
                </td>
              </tr>
            </tbody>
          )}
          <tbody>
            {loading ? (
              // Loading skeleton rows

              <tr>
                <td
                  colSpan={isAgent ? 8 : 7}
                  className="text-center py-8 text-gray-500"
                >
                  <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-dark-blue mx-auto"></div>{" "}
                </td>
              </tr>
            ) : (
              // Actual order rows
              orders.map((order, index) => (
                <tr
                  key={order.id}
                  onClick={
                    isOrderDetailsEnabled
                      ? () =>
                          router.push(
                            `/${languageCode}/account/orders/details/${order.id}`
                          )
                      : undefined
                  }
                  className={
                    isOrderDetailsEnabled
                      ? "cursor-pointer hover:bg-gray-50 transition-colors"
                      : "transition-colors"
                  }
                >
                  <td className="td-cell">
                    <div className="font-medium">
                      {order.display_id || order.id.slice(-8)}
                    </div>
                    <div className="text-gray-600 text-xs mt-1">
                      {formatDate(order.created_at, language)}
                    </div>
                  </td>

                  <td className="hidden md:table-cell px-2 md:px-4 py-3 md:py-4 text-gray-900 w-[100px] max-w-[100px]">
                    <div className="break-words">
                      {isAgent ? (
                        <OrderCustomerCell order={order} />
                      ) : (
                        <div className="text-xs text-gray-600 leading-tight mt-1 flex items-start gap-1">
                          {order.purchased_subAccount?.name && (
                            <>
                              <svg
                                className="h-4 w-4 text-gray-500 flex-shrink-0 mt-0"
                                fill="none"
                                viewBox="0 0 24 24"
                                stroke="currentColor"
                              >
                                <path
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  strokeWidth={2}
                                  d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4"
                                />
                              </svg>
                              <span className="flex-1">
                                {order.purchased_subAccount?.name}
                              </span>
                            </>
                          )}
                        </div>
                      )}
                      {isAgent && order.purchased_subAccount?.name && (
                        <div className="text-[10px] text-gray-600 leading-tight mt-1 flex items-start gap-1">
                          <svg
                            className="h-3 w-3 text-gray-500 flex-shrink-0 mt-0"
                            fill="none"
                            viewBox="0 0 24 24"
                            stroke="currentColor"
                          >
                            <path
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              strokeWidth={2}
                              d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4"
                            />
                          </svg>
                          <span className="flex-1">
                            {order.purchased_subAccount.name}
                          </span>
                        </div>
                      )}
                    </div>
                  </td>

                  <td className="hidden lg:table-cell px-2 md:px-4 py-3 md:py-4 whitespace-nowrap text-xs md:text-sm text-gray-900">
                    {order.confirmed_delivery_date
                      ? formatDate(order.confirmed_delivery_date, language)
                      : "-"}
                  </td>
                  <td className="hidden sm:table-cell px-2 md:px-4 py-3 md:py-4 whitespace-nowrap text-xs md:text-sm text-gray-900">
                    <div className="flex items-center gap-1">
                      <span>
                        {order.order_type
                          ? capitalizeFirstLetter(order.order_type)
                          : "-"}
                      </span>
                      {order.order_item_references &&
                        order.order_item_references.length > 0 && (
                          <ReferencesTooltip
                            references={order.order_item_references}
                          >
                            <svg
                              className="h-4 w-4 text-gray-400 hover:text-gray-600 transition-colors"
                              fill="currentColor"
                              viewBox="0 0 20 20"
                            >
                              <path
                                fillRule="evenodd"
                                d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7-4a1 1 0 11-2 0 1 1 0 012 0zM9 9a1 1 0 000 2v3a1 1 0 001 1h1a1 1 0 100-2v-3a1 1 0 00-1-1H9z"
                                clipRule="evenodd"
                              />
                            </svg>
                          </ReferencesTooltip>
                        )}
                    </div>
                  </td>
                  <td className="px-2 md:px-4 py-3 md:py-4 whitespace-nowrap text-xs md:text-sm text-gray-900">
                    {order.order_items_count ?? order.items?.length ?? 0}
                  </td>

                  <td className="px-2 md:px-4 py-3 md:py-4 whitespace-nowrap">
                    <div className="flex items-center gap-1.5">
                      <StatusBadge
                        status={order.order_status || "AWAITING_CONFIRMATION"}
                      />
                      <PhaseBadge phase={order.phase} />
                      {order.invoice_pdf_url && (
                        <InvoiceDownloadLink orderId={order.id} />
                      )}
                    </div>
                    <div className="mt-1">
                      <ErpChangedMarker fields={order.erp_changed_fields} />
                    </div>
                  </td>

                  {canSeePrices && (
                  <td className="px-2 md:px-4 py-3 md:py-4 whitespace-nowrap text-xs md:text-sm text-gray-900 text-right">
                    <div
                      className={`flex items-center justify-end gap-1 ${
                        order.total_price_confirmed
                          ? "font-medium text-green-700"
                          : ""
                      }`}
                      title={
                        order.total_price_confirmed
                          ? t("confirmed-price")
                          : t("unconfirmed-price")
                      }
                    >
                      {order.total_price_confirmed && (
                        <svg
                          className="h-4 w-4 text-green-600"
                          fill="currentColor"
                          viewBox="0 0 20 20"
                        >
                          <path
                            fillRule="evenodd"
                            d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z"
                            clipRule="evenodd"
                          />
                        </svg>
                      )}
                      {formatPrice({
                        amount:
                          order.total_price_confirmed || order.total_price,
                        currency_code: order.currency_code || "EUR",
                        language,
                      })}
                    </div>
                  </td>
                  )}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      <TablePagination
        currentPage={currentPage}
        totalPages={totalPages}
        totalCount={totalCount}
        pageSize={pageSize}
        onPageChange={handlePageChange}
        itemLabel="orders"
      />
    </div>
  )
}

export default OrdersTable
