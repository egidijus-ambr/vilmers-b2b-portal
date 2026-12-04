/**
 * STANDARD (simple) products: an advanced product with
 * advanced_product_type = "STANDARD" (retire-SingleProduct). No components,
 * no configurator; one unit price, resolved by the backend from the viewer's
 * own lists (customer list, then group list; no default-list fallback except
 * for the no-list case). Shown only where the viewer's list has a price.
 */

export const STANDARD_PRODUCT_TYPE = "STANDARD"

export function isStandardType(type: string | null | undefined): boolean {
  return type === STANDARD_PRODUCT_TYPE
}

type DiscountLike = {
  discount: number
  active: boolean
  startDate: string | null
  expiryDate: string | null
}

/**
 * The unit price after the container's active percentage discount, rounded
 * to cents like the server's standardUnitPriceOf. The same rule the
 * listing card has always applied to simple products. Null stays null.
 */
export function discountedUnitPrice(
  price: number | null | undefined,
  discount: DiscountLike | null | undefined,
  now: Date = new Date()
): number | null {
  if (price == null) return null
  let unit = price
  if (
    discount?.active &&
    typeof discount.discount === "number" &&
    (!discount.startDate || now >= new Date(discount.startDate)) &&
    (!discount.expiryDate || now <= new Date(discount.expiryDate))
  ) {
    unit = (price * (100 - discount.discount)) / 100
  }
  return Math.round(unit * 100) / 100
}
