import type { Order } from "@lib/furnisystems-sdk/modules/customer/types"

/** One page of the orders table (no "use client": server pages build it too). */
export interface OrdersPageState {
  orders: Order[]
  totalCount: number
  currentPage: number
  totalPages: number
  pageSize: number
  hasNextPage: boolean
  hasPreviousPage: boolean
}

/** Page `page` (1-based) of an orders answer, derived the way the table does. */
export function toOrdersPageState(
  result: { orders?: Order[]; totalCount?: number },
  page: number,
  pageSize: number
): OrdersPageState {
  const totalCount = result.totalCount || 0
  const totalPages = Math.ceil(totalCount / pageSize)
  return {
    orders: result.orders || [],
    totalCount,
    currentPage: page,
    totalPages,
    pageSize,
    hasNextPage: page < totalPages,
    hasPreviousPage: page > 1,
  }
}
