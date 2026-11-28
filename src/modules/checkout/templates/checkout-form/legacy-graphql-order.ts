/**
 * LEGACY GraphQL checkout, client half: only for legacy-token-only sessions
 * (placeCheckoutOrderAction answered `useGraphql`). Exactly the pre-v1
 * behaviour: createNewOrder variables built from the cart lines and the
 * browser's totals, then the cart lines deleted one by one.
 * The payment method is now looked up inside placeOrderGraphqlAction.
 *
 * DELETE with src/lib/data/checkout-graphql.ts (see its header).
 */
import { placeOrderGraphqlAction } from "@lib/data/checkout"
import { removeCartItemAction } from "@lib/data/carts"
import type { PlaceOrderResult } from "@lib/data/checkout-types"
import type { FurnisystemsCartItem } from "@lib/furnisystems-sdk/modules/cart/types"
import type { AddressFormData } from "@modules/checkout/components/delivery-address-form"

function buildAdvancedProductData(item: FurnisystemsCartItem) {
  if (!item.product_container?.advanced_product) return undefined

  const fabricCombinationFabrics = item.cartItemFabrics
    ?.filter(
      (f) => f.fabric?.id != null && f.fabric_group?.id != null && f.combination_option?.id != null
    )
    .map((f) => ({
      fabricId: f.fabric!.id,
      fabric_groupId: f.fabric_group!.id,
      optionId: f.combination_option!.id,
    }))

  const fabricCombination =
    item.fabricCombination?.id != null
      ? {
          id: item.fabricCombination.id,
          fabrics: fabricCombinationFabrics ?? [],
        }
      : undefined

  const additional_components = item.additional_components?.length
    ? item.additional_components.map((c) => ({ id: c.id }))
    : undefined

  const componentsByModule =
    Array.isArray(item.components_by_module) && item.components_by_module.length > 0
      ? item.components_by_module.map((m) => ({
          additionalComponentId: m.additionalComponentId,
          groupCode: m.groupCode,
        }))
      : undefined

  const data = {
    advanced_product_type: item.advanced_product_type ?? undefined,
    selected_sofa_combinations: item.selected_sofa_combinations ?? undefined,
    fabric_code: item.fabric_code ?? undefined,
    fabric_group: item.fabric_group?.id != null ? { id: item.fabric_group.id } : undefined,
    fabric: item.fabric?.id != null ? { id: item.fabric.id } : undefined,
    fabricCombination,
    additional_components,
    componentsByModule,
  }

  const hasAny = Object.values(data).some((v) => v !== undefined)
  return hasAny ? data : undefined
}

export async function placeLegacyGraphqlOrder(args: {
  cartId: number | null
  items: FurnisystemsCartItem[]
  customer: any
  addressData: AddressFormData
  orderType: string
  deliveryDate: Date | null
  languageCode: string
}): Promise<PlaceOrderResult> {
  const { items, customer, addressData, orderType, deliveryDate, languageCode } = args

  const totalPrice = items.reduce(
    (sum, item) => sum + (item.price ?? 0) * (item.quantity ?? 1),
    0
  )

  const orderItems = items.map((item) => ({
    product_container: { id: item.productContainerId },
    quantity: item.quantity ?? 1,
    price: item.price ?? 0,
    sku: item.fabric_code || "",
    product_type: item.product_container?.advanced_product ? "advanced" : "single",
    shipping_price: 0,
    expected_delivery_date: deliveryDate?.toISOString() || new Date().toISOString(),
    shipping_method: { id: 6 },
    status: "PENDING",
    reference: item.reference,
    advanced_product_data: buildAdvancedProductData(item),
    metadata: null,
  }))

  const address = {
    phone_number: customer?.phone || "",
    country: addressData.country,
    city: addressData.city,
    postal_code: addressData.postal_code,
    state_region: addressData.state_region || "",
    address_1: addressData.address_1,
    address_2: addressData.address_2 || "",
  }

  const result = await placeOrderGraphqlAction({
    shipping_address: address,
    billing_address: { ...address },
    purchased_by: {
      name: customer?.name || "",
      surname: customer?.surname || "",
      email: customer?.email || "",
      account_code: customer?.account_code || undefined,
      buying_as_company: true,
      customer_accountId: customer?.customer_account?.id,
      default_phone_number: customer?.phone || "",
    },
    discount_applied: 0,
    sub_total_price: totalPrice,
    total_shipping_price: 0,
    total_price_without_VAT: totalPrice,
    total_price: totalPrice,
    order_items: orderItems,
    company_name: customer?.b2b_company_name || "",
    order_locale: languageCode.toLowerCase(),
    hostname: window.location.hostname,
    metadata: { address_name: addressData.address_name },
    price_multiplier: 1,
    order_type: orderType,
    preferred_delivery_date: deliveryDate?.toISOString() || undefined,
    shopId: { id: 1 },
  })

  if (result.success) {
    try {
      // GraphQL createNewOrder leaves the cart as it is: the lines are
      // removed from the cart they were read from.
      if (args.cartId == null) throw new Error("No active cart")
      const cartId = args.cartId
      const results = await Promise.all(
        items.map((item) => removeCartItemAction(cartId, item.id))
      )
      const failed = results.find((r) => !r.ok)
      if (failed && !failed.ok) throw new Error(failed.error.message)
    } catch (clearErr) {
      console.error("[CheckoutForm] Cart clear failed:", clearErr)
    }
  }
  return result
}
