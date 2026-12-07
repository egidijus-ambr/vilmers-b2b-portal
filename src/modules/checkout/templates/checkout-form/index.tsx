"use client"

import { useState, useCallback, useEffect, useImperativeHandle, useRef, forwardRef } from "react"
import { useRouter, useParams } from "next/navigation"
import { useCart } from "@lib/context/cart-context"
import CustomerSelector from "@modules/layout/components/customer-selector"
import { useActingCustomer } from "@lib/context/acting-customer-context"
import { fetchCustomerAddresses, placeCheckoutOrderAction } from "@lib/data/checkout"
import type { PlaceOrderResult } from "@lib/data/checkout-types"
import {
  isSavedAddressUnchanged,
  toCalendarDay,
  type CheckoutFailure,
} from "@lib/furnisystems-sdk/modules/checkout/v1-adapter"
import { validationFromOrderRefusal } from "@lib/furnisystems-sdk/modules/cart/validation"
import { useTranslations } from "@lib/i18n"
import { paletteErrorMessage } from "@lib/fabric-palettes/palette-error-message"
import DeliveryAddressForm, { AddressFormData } from "@modules/checkout/components/delivery-address-form"
import ShippingDetails from "@modules/checkout/components/shipping-details"
import { Address } from "@modules/checkout/components/address-select"

export interface CheckoutFormHandle {
  placeOrder: () => Promise<void>
}

export interface CheckoutFormState {
  isSubmitting: boolean
}

interface CheckoutFormProps {
  onStateChange?: (state: CheckoutFormState) => void
}

const CheckoutForm = forwardRef<CheckoutFormHandle, CheckoutFormProps>(function CheckoutForm({ onStateChange }, ref) {
  const router = useRouter()
  const params = useParams()
  const languageCode = params.languageCode as string
  const { cart, refreshCart, revalidateCart, applyCartValidation } = useCart()
  const { t: tc } = useTranslations("common")
  const { actingCustomer: customer, canActForCustomers } = useActingCustomer() as {
    actingCustomer: any
    canActForCustomers: boolean
  }
  // Agents/admins must act for a customer that has an account code.
  const needsActingCustomer = canActForCustomers && !customer?.account_code

  const [addresses, setAddresses] = useState<Address[]>([])
  const [addressData, setAddressData] = useState<AddressFormData | null>(null)
  const [isAddressValid, setIsAddressValid] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [orderType, setOrderType] = useState("")
  const [deliveryDate, setDeliveryDate] = useState<Date | null>(null)
  const [showErrors, setShowErrors] = useState(false)
  const [submitAttempt, setSubmitAttempt] = useState(0)
  const [selectedSavedAddress, setSelectedSavedAddress] = useState<Address | null>(null)
  const [addressesFailed, setAddressesFailed] = useState(false)
  // Set synchronously on the first click: a double click (or Enter + click)
  // never sends a second request while one is in flight.
  const submittingRef = useRef(false)

  useEffect(() => {
    onStateChange?.({ isSubmitting })
  }, [isSubmitting, onStateChange])

  useImperativeHandle(ref, () => ({
    placeOrder: handlePlaceOrder,
  }))

  useEffect(() => {
    if (!customer?.id) return
    let cancelled = false
    fetchCustomerAddresses(Number(customer.id))
      .then((result) => {
        if (cancelled) return
        setAddresses(result.ok ? result.addresses : [])
        setAddressesFailed(!result.ok)
      })
      .catch(() => {
        if (cancelled) return
        setAddresses([])
        setAddressesFailed(true)
      })
    return () => {
      cancelled = true
    }
  }, [customer?.id])

  const handleAddressReady = useCallback(
    (data: AddressFormData, isValid: boolean, selected: Address | null) => {
      setAddressData(data)
      setIsAddressValid(isValid)
      setSelectedSavedAddress(selected)
    },
    []
  )

  // After a blocked attempt, scroll to the first invalid field (or error message) once errors have rendered
  useEffect(() => {
    if (submitAttempt === 0) return
    const timer = setTimeout(() => {
      const target =
        document.querySelector('[aria-invalid="true"]') ??
        document.querySelector("[data-checkout-error]")
      target?.scrollIntoView({ behavior: "smooth", block: "center" })
    }, 50)
    return () => clearTimeout(timer)
  }, [submitAttempt])

  /** Translated text for a failed order (v1 problem kinds). */
  function failureMessage(failure: CheckoutFailure): string {
    const palette = paletteErrorMessage(tc, failure.code, failure.items)
    if (palette) return palette
    switch (failure.kind) {
      case "cart-changed":
        return failure.message || tc("checkout-cart-changed")
      case "lines-invalid":
        return tc("cart-validation-order-refused")
      case "cart-gone":
        return tc("checkout-cart-not-available")
      case "unprocessable":
        return failure.message || tc("checkout-place-order-failed")
      case "session":
        return tc("checkout-session-expired")
      case "unconfirmed":
        return tc("checkout-order-unconfirmed")
      default:
        return failure.message || tc("checkout-place-order-failed")
    }
  }

  async function handlePlaceOrder() {
    if (submittingRef.current) return

    if (needsActingCustomer) {
      setError(tc("checkout-select-customer-required"))
      return
    }

    if (!isAddressValid || !orderType || !addressData) {
      setShowErrors(true)
      setSubmitAttempt((n) => n + 1)
      return
    }

    submittingRef.current = true
    setIsSubmitting(true)
    setError(null)

    let navigating = false
    try {
      // Re-validate right before ordering. A not-orderable cart never reaches
      // the order call: back to the cart, which shows the banner and the
      // per-line reasons (the validation is already in the cart context). A
      // failed / timed out validation returns null (logged by the context)
      // and does NOT block: the backend order path enforces on its own.
      const pre = await revalidateCart()
      if (pre && !pre.orderable) {
        router.push(`/${languageCode}/cart`)
        return
      }

      let result: PlaceOrderResult
      try {
        result = await placeCheckoutOrderAction({
          cartId: cart?.id != null ? Number(cart.id) : 0,
          locale: languageCode,
          orderType,
          deliveryDay: toCalendarDay(deliveryDate),
          savedAddressId:
            selectedSavedAddress && isSavedAddressUnchanged(selectedSavedAddress, addressData)
              ? selectedSavedAddress.id
              : null,
          address: addressData,
        })
      } catch {
        // The server action itself got no answer: the order may exist.
        // No automatic retry; reload the cart (empty = it went through). A
        // manual retry of the same cart is safe on v1 (the server replays).
        result = {
          success: false,
          failure: { kind: "unconfirmed", reloadCart: true },
        }
      }

      if (result.success) {
        navigating = true
        // Full navigation: the cart context reloads (the server emptied the
        // cart in the order transaction).
        window.location.href = `/${languageCode}/account/orders/details/${encodeURIComponent(
          String(result.orderId)
        )}?placed=1`
        return
      }
      if (result.failure.kind === "lines-invalid") {
        // 422 CART_LINE_INVALID: the same outcome as a failed pre-check. Map
        // the refused items to their lines (cartItemId) and show them on the
        // cart page. Without usable items the cart page validates on load.
        const refused =
          cart?.id != null
            ? validationFromOrderRefusal(Number(cart.id), result.failure.items)
            : null
        if (refused) applyCartValidation(refused)
        router.push(`/${languageCode}/cart`)
        return
      }
      setError(failureMessage(result.failure))
      if (result.failure.reloadCart) {
        refreshCart().catch(() => undefined)
      }
    } finally {
      // Kept set through the success navigation (no second click meanwhile).
      if (!navigating) {
        submittingRef.current = false
        setIsSubmitting(false)
      }
    }
  }

  return (
    <div className="flex flex-col gap-y-6">
      {needsActingCustomer && (
        <div
          role="alert"
          className="flex flex-col gap-y-3 border border-gold bg-white p-4 md:p-6"
        >
          <p className="text-sm text-dark-blue">
            {tc("checkout-select-customer-required")}
          </p>
          <div>
            <CustomerSelector redirectOnPick={false} />
          </div>
        </div>
      )}

      {/* Customer information */}
      <div className="bg-white pb-6 p-4 md:p-6">
        <h3 className="font-medium text-gray-900 mb-6">
          {tc("checkout-customer-information")}
        </h3>
        <div className="flex flex-col gap-y-3">
          <div className="flex">
            <span className="w-32 text-sm text-gray-500 flex-shrink-0">{tc("name")}</span>
            <span className="text-sm text-dark-blue">{customer?.b2b_company_name || [customer?.name, customer?.surname].filter(Boolean).join(" ") || "—"}</span>
          </div>
          {customer?.phone && (
            <div className="flex">
              <span className="w-32 text-sm text-gray-500 flex-shrink-0">{tc("phone")}</span>
              <span className="text-sm text-dark-blue">{customer.phone}</span>
            </div>
          )}
          {customer?.email && (
            <div className="flex">
              <span className="w-32 text-sm text-gray-500 flex-shrink-0">{tc("email")}</span>
              <span className="text-sm text-dark-blue">{customer.email}</span>
            </div>
          )}
          {customer?.account_code && (
            <div className="flex">
              <span className="w-32 text-sm text-gray-500 flex-shrink-0">{tc("customer-code")}</span>
              <span className="text-sm text-dark-blue">{customer.account_code}</span>
            </div>
          )}
        </div>
      </div>

      <div className="bg-white pb-6 p-4 md:p-6">
        {addressesFailed && (
          <p className="text-sm text-red-500 mb-4">{tc("checkout-addresses-load-failed")}</p>
        )}
        <DeliveryAddressForm
          addresses={addresses}
          onAddressReady={handleAddressReady}
          showErrors={showErrors}
          submitAttempt={submitAttempt}
        />
      </div>

      <div className="bg-white pb-6 p-4 md:p-6">
        <ShippingDetails
          onShippingChange={(type, date) => {
            setOrderType(type)
            setDeliveryDate(date)
          }}
          language={languageCode}
        />
      </div>
      {showErrors && !orderType && (
        <p data-checkout-error className="text-sm text-red-500 -mt-4">{tc("checkout-select-order-type")}</p>
      )}

      {error && (
        <p className="text-sm text-red-500">{error}</p>
      )}
    </div>
  )
})

export default CheckoutForm
