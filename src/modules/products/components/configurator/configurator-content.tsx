"use client"

import React, { useCallback, useMemo, useState } from "react"
import dynamic from "next/dynamic"
import { clx } from "@medusajs/ui"
import { useConfigurator } from "@configurator/context/configurator-context"
import { useConfiguratorData } from "@configurator/hooks/use-configurator-data"
import { useConfiguratorPrice } from "@configurator/hooks/use-configurator-price"
import { useDynamicGroups } from "@configurator/hooks/use-dynamic-groups"
import { buildIntegrationConfiguration } from "@configurator/lib/vilmers"
import { getArmrestOverides, measureGroupOfGroups } from "@configurator/SofaDrawingElements/utils"
import { isValidMeasurement } from "@configurator/lib/types"
import { collectFabricGroupCodes } from "@configurator/lib/component-conditions"
import {
  getStepsForProduct,
  getMissingRequiredGroupCodes,
  getGroupName,
  getValidComponents,
  getStepDisplayLabel,
} from "@configurator/lib/component-utils"
import {
  getCustomerPriceListIds,
  getPrimaryPriceListId,
} from "@configurator/lib/pricelist"
import { useActingCustomer } from "@lib/context/acting-customer-context"
import { useEffectiveCustomer } from "@lib/context/effective-customer"
import { CartBusyError, useCart } from "@lib/context/cart-context"
import { useCustomerPaletteIds } from "@configurator/lib/palette-utils"
import { hasUnjoinedConnectableModules } from "@configurator/lib/sofa-connectivity"
import { activeTheme } from "themes"
import { useDebugMode } from "@lib/hooks/use-debug-mode"
import { useTranslations } from "@lib/i18n"
import { useFabricCategoryLabel } from "@lib/context/fabric-category-labels-context"
import { PaletteActionError } from "@lib/fabric-palettes/palette-error"
import { paletteErrorMessage } from "@lib/fabric-palettes/palette-error-message"
import ReferenceStep from "./reference-step"
import { MissingReferenceModal } from "./missing-reference-modal"
import { DisconnectedModulesModal } from "./disconnected-modules-modal"
import { NoPriceModal } from "./no-price-modal"
import FabricSection from "./fabric-section"
import ComponentSection from "./component-section"
import ConfiguratorStepper from "./configurator-stepper"
import PriceFooter from "./price-footer"
import ConfigurationSummary from "./configuration-summary"
import ProductPreviewSection from "./product-preview-section"
import Toast from "@modules/common/components/toast"
import { getFabricGroupNumber } from "../../../../lib/fabric-palettes/fabric-category"

// Konva requires browser DOM — must be loaded client-only
const SofaShapeSection = dynamic(() => import("./sofa-shape-section"), {
  ssr: false,
  loading: () => (
    <div className="bg-gray-50 p-8 flex items-center justify-center min-h-[400px]">
      <div className="h-6 w-6 animate-spin rounded-full border-2 border-gray-300 border-t-gray-900" />
    </div>
  ),
})

type ConfiguratorContentProps = {
  productContainerId: number
  languageCode: string
  isOpen: boolean
  showAllProducts?: boolean
  embedded?: boolean
}

const ConfiguratorContent = ({
  productContainerId,
  languageCode,
  isOpen,
  showAllProducts = false,
  embedded = false,
}: ConfiguratorContentProps) => {
  const isDebug = useDebugMode()
  const { actingCustomer, isImpersonatedByManager } = useActingCustomer()
  // The customer in scope (acting customer for an agent / admin, else the
  // login): its price list, palettes, components and tags drive the page.
  const { customer: effectiveCustomer, isHydrating: customerHydrating } = useEffectiveCustomer()
  const customer = effectiveCustomer as any
  const { addItem, items } = useCart()
  const paletteIds = useCustomerPaletteIds()
  const [toast, setToast] = useState<{ message: string; type: "success" | "error" } | null>(null)
  const [showReferenceModal, setShowReferenceModal] = useState(false)
  const [showDisconnectWarning, setShowDisconnectWarning] = useState(false)
  const [showNoPriceWarning, setShowNoPriceWarning] = useState(false)
  const { t } = useTranslations("account")
  const { t: tc } = useTranslations("common")
  const fabricCategoryLabel = useFabricCategoryLabel()

  // The single pricelist the data is fetched and charged for is resolved
  // SERVER-side (acting customer's direct list, else group, else the shop
  // default) and returned by the data load; the client never chooses it.
  // The key refetches when the acting customer (or their list) changes.
  const actingCustomerKey = `${customer?.id ?? ""}:${getPrimaryPriceListId(customer) ?? ""}`

  // Load data on-demand when modal opens.
  // Pass customer.additional_components so mandatory picks are pre-seeded into
  // state before useDynamicGroups runs its default-selection logic.
  const priceListId = useConfiguratorData(productContainerId, actingCustomerKey, languageCode, isOpen && !customerHydrating, customer?.additional_components)

  // "Is this component priced for the customer" matches any of the
  // customer's lists (direct + group). With no assigned list the server fell
  // back to the default list, so match that one — an empty set would hide
  // every fabric-priced component in hide_components_without_price groups.
  const customerPriceListIds = useMemo(() => {
    const ids = getCustomerPriceListIds(customer)
    if (ids.length > 0) return ids
    return priceListId != null ? [priceListId] : []
  }, [customer, priceListId])

  // Recalculate price when selections change
  useConfiguratorPrice(priceListId)

  const { state, dispatch } = useConfigurator()
  const { productData, isLoading, error } = state

  const isSofa = productData?.advanced_product?.advanced_product_type === "SOFA"
  const hasFabricSelection =
    productData?.advanced_product?.advanced_product_type === "SOFA" ||
    productData?.advanced_product?.advanced_product_type === "OTHER_WITH_FABRICS"

  const {
    singleEntryGroupCodes,
    multiEntryCustomerComponentCodesByGroup,
    allCustomerComponentCodesByGroup,
  } = useMemo(() => {
    const countByGroup = new Map<string, string[]>()
    customer?.additional_components?.forEach((ac: any) => {
      const groupCode = ac.additionalComponent?.additional_component_group?.code
      const componentCode = ac.additionalComponent?.code
      if (!groupCode || !componentCode) return
      if (!countByGroup.has(groupCode)) countByGroup.set(groupCode, [])
      countByGroup.get(groupCode)!.push(componentCode)
    })
    const single = new Set<string>()
    const multi = new Map<string, Set<string>>()
    // ALL customer-locked codes, single- AND multi-entry, by group. Used only
    // by the reconcile's getOptionsForGroup so it never strips a customer's
    // mandatory pick: the drawer skips customer-locked groups entirely (see
    // getStepsForProduct customerComponentGroupCodes), but the reconcile walks
    // every stored selection, so it needs the customerComponentCodesForGroup
    // guard for single-entry groups too — otherwise a priceless mandatory pick
    // hits the price filter in getValidComponents and gets replaced.
    const allCustomerCodes = new Map<string, Set<string>>()
    countByGroup.forEach((codes, groupCode) => {
      allCustomerCodes.set(groupCode, new Set(codes))
      if (codes.length === 1) {
        single.add(groupCode)
      } else {
        multi.set(groupCode, new Set(codes))
      }
    })
    return {
      singleEntryGroupCodes: single,
      multiEntryCustomerComponentCodesByGroup: multi,
      allCustomerComponentCodesByGroup: allCustomerCodes,
    }
  }, [customer?.additional_components])

  // Drawer-identical options per group, fed to useDynamicGroups so its
  // selection-reconcile validates against exactly what ComponentSection renders
  // (see component-section.tsx `getOptions`). Uses the combined customer-code
  // map (single + multi entry) so customer-locked groups the drawer never
  // renders still get the price-filter guard and keep their mandatory pick.
  // Memoized so the reconcile effect's dependency stays stable.
  const getOptionsForGroup = useCallback(
    (groupCode: string) => ({
      priceListIds: customerPriceListIds,
      showAllProducts,
      customerComponentCodesForGroup:
        allCustomerComponentCodesByGroup.get(groupCode),
    }),
    [customerPriceListIds, showAllProducts, allCustomerComponentCodesByGroup]
  )

  // Activate dynamic group computation (armrests, legs, threads) + selection
  // reconcile. Placed here so getOptionsForGroup has access to the same
  // pricelist / manager-mode / customer-code inputs the drawer uses.
  useDynamicGroups(state.originalComponentGroups, undefined, getOptionsForGroup)

  // Normalised fabric group codes of every selected material, fed to the
  // fabricGroup condition rules wherever getValidComponents runs.
  const fabricGroupCodes = useMemo(
    () => collectFabricGroupCodes(state.selectedFabric),
    [state.selectedFabric]
  )

  // Required-group validation: enforce a selection in `model` / `model-other`
  // when those groups have at least one user-selectable component. We MUST
  // run the same `getValidComponents` filter the renderer uses, otherwise a
  // group whose components are all hidden by `hide_components_without_price`
  // (e.g. customer has no price for any of them) would still appear required
  // and lock add-to-cart with nothing to click.
  const missingRequiredGroupNames = useMemo(() => {
    const visibleGroups = state.additionalComponentGroups.map((g) => ({
      ...g,
      additional_components: getValidComponents(
        g,
        state.selectedAdditionalComponents,
        state.sofaCombinations,
        { priceListIds: customerPriceListIds, showAllProducts, fabricGroupCodes }
      ),
    }))
    const missingCodes = getMissingRequiredGroupCodes(
      visibleGroups,
      state.selectedAdditionalComponents
    )
    if (missingCodes.length === 0) return []
    return missingCodes.map((code) => {
      const group = state.additionalComponentGroups.find((g) => g.code === code)
      return group ? getGroupName(group, languageCode) : code
    })
  }, [
    state.additionalComponentGroups,
    state.selectedAdditionalComponents,
    state.sofaCombinations,
    customerPriceListIds,
    showAllProducts,
    fabricGroupCodes,
    languageCode,
  ])

  const steps = useMemo(
    () => [
      ...getStepsForProduct(
        state.additionalComponentGroups,
        state.selectedAdditionalComponents,
        state.sofaCombinations,
        isSofa,
        hasFabricSelection,
        singleEntryGroupCodes,
        { priceListIds: customerPriceListIds, showAllProducts, fabricGroupCodes },
        multiEntryCustomerComponentCodesByGroup
      ),
      { id: "reference" as any, label: t("customer-reference"), groups: [] },
    ],
    [state.additionalComponentGroups, state.selectedAdditionalComponents, state.sofaCombinations, isSofa, hasFabricSelection, singleEntryGroupCodes, customerPriceListIds, showAllProducts, fabricGroupCodes, multiEntryCustomerComponentCodesByGroup, t]
  )

  const currentStep = Math.min(state.currentStep, Math.max(steps.length - 1, 0))
  const currentStepDef = steps[currentStep]

  // Sofa modules validation: at least one module must be on canvas
  const hasSofaModules = (state.sofaCombinations?.length ?? 0) > 0 &&
    state.sofaCombinations!.some((group) => group.length > 0)

  // A sofa needs at least one module. Counted from the same nodes the price
  // is computed from (state.moduleCount), not the debounced combination list.
  const emptySofa =
    (productData?.advanced_product?.sofa_forms?.length ?? 0) > 0 &&
    state.moduleCount === 0

  // "All products" price override: a missing/zero price may be added after a
  // confirmation, but never when the fabric is not chosen yet. (Modules without
  // a fabric already report fabricMissing; this also covers fabric products.)
  const fabricNotChosen =
    state.fabricMissing ||
    (hasFabricSelection &&
      !state.selectedFabric.fabricGroupObject &&
      Object.keys(state.selectedFabric.combinationFabrics ?? {}).length === 0)
  const priceOverrideBlocked = fabricNotChosen
  const hasPriceProblem =
    state.totalPrice == null ||
    state.totalPrice === 0 ||
    state.unpricedModuleIds.length > 0 ||
    state.mainComponentMissing

  // Build configuration strings for display below canvas
  const configStrings = useMemo(() => {
    if (!activeTheme.showErpConfigString) return []
    if (priceListId == null) return []
    const configs = buildIntegrationConfiguration(state, priceListId)
    const result: { setId: number; itemId: number; module: string; configString: string }[] = []
    configs?.forEach((set: any, setIndex: number) => {
      set?.forEach((item: any, itemIndex: number) => {
        result.push({
          setId: setIndex + 1,
          itemId: itemIndex + 1,
          module: item.moduleCode,
          configString: item.configuration,
        })
      })
    })
    return result
  }, [
    state.sofaCombinations,
    state.selectedFabric,
    state.selectedAdditionalComponents,
    state.selectedFabricCombination,
    state.pricesPerModule,
    state.productData,
    priceListId,
  ])

  // Calculate total volume from sofa modules + additional components
  const totalVolume = useMemo(() => {
    // Sum sofa module volumes from Konva node attrs
    const sofaVolume = state.sofaCombinations.reduce(
      (acc, combination) =>
        acc +
        combination.reduce((innerAcc, item) => {
          const pkgDims = item.attrs?.originalSofaForm?.package_dimensions
          if (!pkgDims) return innerAcc
          return (
            innerAcc +
            pkgDims.reduce(
              (sum: number, pkg: { volume: number }) => sum + pkg.volume,
              0
            )
          )
        }, 0),
      0
    )

    // Sum additional component volumes (double for LR armrests)
    const componentsVolume = state.selectedAdditionalComponents.reduce(
      (acc, component) => {
        const pkgDims = component.package_dimensions
        if (!pkgDims) return acc
        let count = 1
        if (
          component.groupCode?.startsWith("armrest") &&
          component.groupNameOverride?.endsWith(" LR")
        ) {
          count = 2
        }
        return (
          acc +
          pkgDims.reduce(
            (sum: number, pkg: { volume: number }) => sum + pkg.volume,
            0
          ) *
            count
        )
      },
      0
    )

    return sofaVolume + componentsVolume
  }, [state.sofaCombinations, state.selectedAdditionalComponents])

  const handleAddToCart = useCallback(async (reference: string) => {
    if (!productData?.id) return
    try {
      // Bake armrest-width overrides into each module's attrs before
      // serializing so the shared drawing component (SofaDrawingPreview +
      // per-module shapes) renders the same widened armrest in the
      // cart/offer preview as it does live on the canvas. Without this,
      // modules are positioned using the override width but drawn at the
      // base width, leaving a visible gap. Mirrors the proven approach in
      // furnibay-frontend-shop's StickyPricePreview.tsx. Clone (not mutate)
      // the live Konva nodes — state.sofaCombinations still backs the canvas.
      const armrestWidthOverrideArr = getArmrestOverides(
        state.selectedAdditionalComponents ?? []
      )
      const sofaCombinationsWithArmrestWidth = state.sofaCombinations.map(
        (combination, setIdx) => {
          // Rotation-aware width/depth measured from the rendered drawing
          // (see measureGroupOfGroups) — persisted into every module's
          // attrs of this set so the backend can read attrs.measured
          // instead of re-deriving dimensions from raw module widths.
          // isValidMeasurement guards width AND depth jointly so every
          // consumer (this, SofaSetCard, cart/order detail) agrees on
          // whether a measurement is trustworthy.
          //
          // Measure the LIVE nodes here rather than trusting
          // state.sofaMeasurements: a bare rotate (rotate then add to
          // cart without any further drag/delete) mutates the Konva
          // nodes but does not by itself re-dispatch
          // SET_SOFA_MEASUREMENTS, so context state can be one step
          // stale relative to what's actually on the canvas — and thus
          // relative to what's about to be cloned and serialized below.
          // The nodes are still parented to the layer at this point, so
          // getClientRect/measureGroupOfGroups still resolves finite
          // rects. Fall back to context state only if the live
          // measurement isn't available (e.g. combination is empty).
          const liveMeasurement = measureGroupOfGroups(combination)
          const setMeasurement = isValidMeasurement(liveMeasurement)
            ? liveMeasurement
            : state.sofaMeasurements?.[setIdx]
          const measured = isValidMeasurement(setMeasurement)
            ? { width: setMeasurement.width, depth: setMeasurement.depth }
            : undefined

          return combination.map((item) => {
            const clone = item.clone()
            const armrestWidthOverride = armrestWidthOverrideArr.find(
              (m: any) => m.moduleId === clone.attrs.id
            )
            clone.attrs.new_armrest_width = armrestWidthOverride?.armrestWidth
            if (measured) {
              clone.attrs.measured = measured
            }
            return clone
          })
        }
      )

      await addItem({
        productContainerId: productData.id,
        product_type: productData.product_type || "SIMPLE_PRODUCT",
        advanced_product_type: productData.advanced_product?.advanced_product_type,
        quantity: state.quantity,
        // "All products" override: an unpriced configuration is added at the
        // sum of what IS priced (the SDK/backend turn a 0 into "no price").
        price:
          state.totalPrice ?? (showAllProducts ? state.partialTotal : undefined),
        volume: totalVolume ?? undefined,
        fabricId: state.selectedFabric.fabricObject?.id,
        fabric_groupId: state.selectedFabric.fabricGroupObject?.id,
        fabricCombinationId: state.selectedFabricCombination?.fabricCombination?.id,
        fabric_code: state.selectedFabric.fabricObject?.code,
        selected_sofa_combinations: sofaCombinationsWithArmrestWidth.length > 0
          ? JSON.stringify(sofaCombinationsWithArmrestWidth)
          : undefined,
        additionalComponentIds: state.selectedAdditionalComponents
          .filter((c) => c.id != null)
          .map((c) => c.id),
        componentsByModule: state.selectedAdditionalComponents
          .filter((c) => c.id != null && c.groupCode && c.groupCode.includes('-'))
          .map((c) => ({
            additionalComponentId: c.id as number,
            groupCode: c.groupCode,
          })),
        cartItemFabrics: state.selectedFabric.combinationFabrics
          ? Object.values(state.selectedFabric.combinationFabrics)
              .filter((f: any) => f?.fabricObject?.id)
              .map((f: any) => ({
                fabricId: f.fabricObject?.id,
                fabric_groupId: f.fabricGroupObject?.id,
                combination_optionId: f.option?.id,
              }))
          : undefined,
        customerReference: reference,
      })
      setToast({ message: t("item-added-to-cart"), type: "success" })
    } catch (error) {
      // A second click while the first add is still in flight is rejected
      // by the cart's busy lock (no double add); not a failure to report.
      if (error instanceof CartBusyError) return
      const paletteMessage =
        error instanceof PaletteActionError
          ? paletteErrorMessage(tc, error.code, error.items)
          : null
      setToast({
        message: paletteMessage ?? t("add-to-cart-failed"),
        type: "error",
      })
    }
  }, [productData, state, totalVolume, addItem, t, tc, showAllProducts])

  const proceedToReferenceGate = async () => {
    if (!state.referenceText.trim()) {
      setShowReferenceModal(true)
      return
    }
    await handleAddToCart(state.referenceText.trim())
  }

  // Disconnected-modules soft gate, then the reference gate.
  const continueAfterPriceCheck = async () => {
    if (hasUnjoinedConnectableModules(state.sofaCombinations.flat())) {
      setShowDisconnectWarning(true)
      return
    }
    await proceedToReferenceGate()
  }

  const requestAddToCart = async () => {
    // Defence in depth: the footer disables the button, but a sofa with no
    // modules is never addable (managers included).
    if (emptySofa) return

    if (showAllProducts && hasPriceProblem) {
      // Never past a non-relaxable reason (e.g. no fabric chosen).
      if (priceOverrideBlocked) return
      setShowNoPriceWarning(true)
      return
    }
    // Regular customers: never submit an unpriced configuration (a missing
    // price must not become a 0 line item).
    if (
      state.totalPrice == null ||
      state.unpricedModuleIds.length > 0 ||
      state.mainComponentMissing
    ) {
      return
    }
    await continueAfterPriceCheck()
  }

  const canNavigateToStep = useCallback(
    (index: number) => {
      // If sofa-modules step exists and is incomplete, lock all subsequent steps
      if (steps[0]?.id === "sofa-modules" && !hasSofaModules && index > 0) return false
      return true
    },
    [steps, hasSofaModules]
  )

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-96">
        <div className="flex flex-col items-center gap-3">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-gray-300 border-t-gray-900" />
          <p className="text-sm text-gray-500">{t("configurator-loading")}</p>
        </div>
      </div>
    )
  }

  if (error) {
    return (
      <div className="flex items-center justify-center h-96">
        <div className="text-center">
          <p className="text-sm text-red-600 mb-2">
            {t("configurator-load-error")}
          </p>
          <p className="text-xs text-gray-500">{error}</p>
        </div>
      </div>
    )
  }

  if (!productData) {
    return null
  }

  return (
    <div className={clx("flex flex-col", !embedded && "h-full overflow-y-auto md:overflow-hidden")}>
      {/* Embedded (full-width page): content is constrained + guttered here so
          the sticky price footer below can span edge to edge. */}
      <div className={clx(embedded && "content-container page-gutter")}>
      {/* Main content area — 2 panel layout */}
      <div className={clx("flex flex-col md:flex-row md:flex-1 gap-6", !embedded && "md:overflow-hidden px-4 md:px-6")}>
        {/* Left panel: Shape selection + canvas */}
        <div className={clx("w-full md:w-2/3 md:pr-2 pt-6 pb-2 md:pb-6", !embedded && "md:overflow-y-auto")}>
          {isSofa ? (
            <SofaShapeSection languageCode={languageCode} showAllProducts={showAllProducts} />
          ) : (
            <ProductPreviewSection languageCode={languageCode} />
          )}
          {(isDebug || actingCustomer || isImpersonatedByManager) && configStrings.length > 0 && (
            <div className="flex flex-col gap-0.5 px-1 py-2">
              {configStrings.map((config, i) => (
                <p key={i} className="text-xs font-mono text-gray-500">
                  <span className="font-semibold text-gray-700">{config.setId}.{config.itemId}</span>{" "}
                  <span className="font-semibold text-gray-700">{config.module}</span>{" "}
                  {config.configString}
                </p>
              ))}
            </div>
          )}
          {/* Desktop only — mobile copy is rendered at the bottom of the outer container */}
          <div className="hidden md:block">
            <ConfigurationSummary languageCode={languageCode} />
          </div>
        </div>

        {/* Right panel: Stepper + Step Content */}
        <div className={clx("w-full md:w-1/3 md:pl-2 space-y-6 pt-2 md:pt-6", !embedded && "md:overflow-y-auto", embedded && "pb-20")}>
          {/* Stepper navigation */}
          {steps.length > 1 && (
            <ConfiguratorStepper
              steps={steps}
              currentStep={currentStep}
              onStepChange={(i) =>
                dispatch({ type: "SET_CURRENT_STEP", payload: i })
              }
              canNavigateToStep={canNavigateToStep}
            />
          )}

          {/* Debug info */}
          {isDebug && <details data-testid="configurator-debug" className="text-[11px] border border-dashed border-gray-300 bg-gray-50/50">
            <summary className="px-3 py-1.5 cursor-pointer text-gray-400 hover:text-gray-600 select-none font-mono">
              Debug Info
            </summary>
            <div className="px-3 pb-2 space-y-1.5 font-mono text-gray-500">
              <div>
                <span className="text-gray-400">Palette IDs:</span>{" "}
                {paletteIds.length > 0 ? paletteIds.join(", ") : <span className="text-red-400">none</span>}
              </div>
              <div>
                <span className="text-gray-400">Customer palettes:</span>{" "}
                {customer?.fabric_palettes?.map((p: any) => p.id).join(", ") || <span className="text-red-400">none</span>}
              </div>
              <div>
                <span className="text-gray-400">Group palettes:</span>{" "}
                {customer?.customer_group?.fabric_palettes?.map((p: any) => p.id).join(", ") || <span className="text-red-400">none</span>}
              </div>
              <div>
                <span className="text-gray-400">Price List ID:</span>{" "}
                {priceListId}
              </div>
              <div>
                <span className="text-gray-400">Customer price list:</span>{" "}
                {customer?.price_listId ?? <span className="text-red-400">none</span>}
              </div>
              <div>
                <span className="text-gray-400">Group price list:</span>{" "}
                {customer?.group_price_listId ?? <span className="text-red-400">none</span>}
              </div>
              <div>
                <span className="text-gray-400">Selected fabric:</span>{" "}
                {state.selectedFabric.fabricGroupObject
                  ? fabricCategoryLabel(getFabricGroupNumber(
                      state.selectedFabric.fabricObject,
                      state.selectedFabric.fabricGroupObject.form_price_fabric_category?.group_number
                    ))
                  : <span className="text-red-400">none</span>}
                {state.selectedFabric.fabricObject && (
                  <span className="text-gray-400"> ({state.selectedFabric.fabricObject.code})</span>
                )}
              </div>
              <div>
                <span className="text-gray-400">Components:</span>{" "}
                {state.selectedAdditionalComponents.length > 0
                  ? state.selectedAdditionalComponents.map(c => c.code || c.id).join(", ")
                  : <span className="text-red-400">none</span>}
              </div>
              <div>
                <span className="text-gray-400">Modules:</span>{" "}
                {state.sofaForms.length} total,{" "}
                {state.sofaForms.filter(f => f.form_price_fabric_category?.length > 0).length} with prices for PL {priceListId},{" "}
                {state.sofaForms.filter(f => f.form_price_fabric_category?.length === 0).length} without
              </div>
              <div>
                <span className="text-gray-400">Sofa modules on canvas:</span>{" "}
                {state.sofaCombinations.reduce((sum, group) => sum + group.length, 0)}
              </div>
              <div>
                <span className="text-gray-400">Total price:</span>{" "}
                {state.totalPrice != null ? state.totalPrice : <span className="text-red-400">null</span>}
              </div>
              <div>
                <span className="text-gray-400">Customer components:</span>{" "}
                {customer?.additional_components?.length > 0
                  ? customer.additional_components.map((ac: any) =>
                      `${ac.additionalComponent?.additional_component_group?.code}: ${ac.additionalComponent?.code}`
                    ).join(", ")
                  : <span className="text-red-400">none</span>}
              </div>
              <div>
                <span className="text-gray-400">Customer tags:</span>{" "}
                {customer?.tags?.length > 0
                  ? customer.tags.map((tag: any) => {
                      const profile =
                        tag.tag_profiles?.find((p: any) => p.language === languageCode) ??
                        tag.tag_profiles?.[0]
                      return `${profile?.name ?? "?"} (${tag.id})`
                    }).join(", ")
                  : <span className="text-red-400">none</span>}
              </div>
            </div>
          </details>}

          {/* Step content */}
          {currentStepDef?.id === "reference" ? (
            <ReferenceStep />
          ) : currentStepDef?.id === "sofa-modules" ? (
            <div className="space-y-4">
              <h3 className="text-lg font-semibold">{t("sofa-modules")}</h3>
              <p className="text-sm text-gray-500">
                {t("sofa-modules-intro")}
              </p>
              {paletteIds.length === 0 && !customerHydrating && (
                <div
                  className="bg-amber-50 border border-amber-200 rounded-md p-3"
                  data-testid="no-fabric-palette-warning"
                >
                  <p className="text-sm text-amber-700">
                    {t("no-fabric-palette-warning")}
                  </p>
                </div>
              )}
              {paletteIds.length > 0 && !hasSofaModules && (
                <div className="bg-amber-50 border border-amber-200 rounded-md p-3">
                  <p className="text-sm text-amber-700">
                    {t("sofa-add-module-continue")}
                  </p>
                </div>
              )}
            </div>
          ) : currentStepDef?.id === "fabric" ? (
            <FabricSection languageCode={languageCode} />
          ) : currentStepDef ? (
            <ComponentSection
              groups={currentStepDef.groups}
              languageCode={languageCode}
              priceListIds={customerPriceListIds}
              showAllProducts={showAllProducts}
              multiEntryCustomerComponentCodesByGroup={multiEntryCustomerComponentCodesByGroup}
            />
          ) : hasFabricSelection ? (
            <FabricSection languageCode={languageCode} />
          ) : null}

          {/* Step navigation buttons */}
          {steps.length > 1 && (
            <div className="flex justify-between pt-2">
              {currentStep > 0 ? (
                <button
                  onClick={() =>
                    dispatch({
                      type: "SET_CURRENT_STEP",
                      payload: currentStep - 1,
                    })
                  }
                  className="text-sm text-gray-600 hover:text-gray-900 px-8 py-3 rounded-button border border-gray-300 font-medium transition-colors"
                >
                  ← {steps[currentStep - 1] && getStepDisplayLabel(steps[currentStep - 1], t, tc)}
                </button>
              ) : (
                <div />
              )}
              {currentStep < steps.length - 1 && (
                <button
                  onClick={() =>
                    canNavigateToStep(currentStep + 1) &&
                    dispatch({
                      type: "SET_CURRENT_STEP",
                      payload: currentStep + 1,
                    })
                  }
                  disabled={!canNavigateToStep(currentStep + 1)}
                  className={clx(
                    "text-sm px-8 py-3 rounded-button font-medium transition-colors",
                    canNavigateToStep(currentStep + 1)
                      ? "text-configurator-accent-foreground bg-configurator-accent hover:bg-configurator-accent-hover"
                      : "text-gray-400 bg-configurator-surface cursor-not-allowed"
                  )}
                >
                  {steps[currentStep + 1] && getStepDisplayLabel(steps[currentStep + 1], t, tc)} →
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Mobile only — Selected Options summary at the bottom, below stepper/content */}
      <div className="md:hidden px-4">
        <ConfigurationSummary languageCode={languageCode} />
      </div>
      </div>

      {toast && (
        <Toast
          message={toast.message}
          type={toast.type}
          cartItemCount={toast.type === "success" ? items.length : undefined}
          cartHref={toast.type === "success" ? `/${languageCode}/cart` : undefined}
          onClose={() => setToast(null)}
        />
      )}

      {/* Sticky price footer */}
      <div className={clx(embedded && "sticky bottom-0 z-20")}>
        <PriceFooter
          currency={productData.manufacturer?.currency ?? "EUR"}
          volume={totalVolume}
          missingRequiredGroupNames={missingRequiredGroupNames}
          showAllProducts={showAllProducts}
          emptySofa={emptySofa}
          priceOverrideBlocked={priceOverrideBlocked}
          onAddToCart={requestAddToCart}
        />
      </div>

      <MissingReferenceModal
        isOpen={showReferenceModal}
        onConfirm={async (reference) => {
          setShowReferenceModal(false)
          dispatch({ type: "SET_REFERENCE_TEXT", payload: reference })
          await handleAddToCart(reference)
        }}
        onCancel={() => setShowReferenceModal(false)}
      />

      <NoPriceModal
        isOpen={showNoPriceWarning}
        wholeProductUnpriced={state.partialTotal <= 0}
        mainComponentMissing={state.mainComponentMissing}
        unpricedModules={state.unpricedModules}
        onGoBack={() => setShowNoPriceWarning(false)}
        onContinue={async () => {
          setShowNoPriceWarning(false)
          await continueAfterPriceCheck()
        }}
      />

      <DisconnectedModulesModal
        isOpen={showDisconnectWarning}
        onGoBack={() => setShowDisconnectWarning(false)}
        onContinue={async () => {
          setShowDisconnectWarning(false)
          await proceedToReferenceGate()
        }}
      />
    </div>
  )
}

export default ConfiguratorContent
