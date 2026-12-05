"use client"

import NewBadge from "@modules/common/components/new-badge"
import React, { useMemo, useState, Fragment } from "react"
import { Dialog, Transition } from "@headlessui/react"
import { useConfigurator } from "@configurator/context/configurator-context"
import FabricDrawerCard from "./fabric-drawer-card"
import type { Fabric, FabricGroupWithPrice, FabricCombinationOption } from "@configurator/lib/types"
import { useFabricCategoryAvailability } from "@configurator/hooks/use-fabric-category-availability"
import type { FabricCategoryAvailability } from "@configurator/lib/price-utils"
import { useTranslations } from "@lib/i18n"
import { useFabricCategoryLabel } from "@lib/context/fabric-category-labels-context"
import { useCustomerPaletteIds, getGroupName } from "@configurator/lib/palette-utils"
import {
  compareFabricsForDisplay,
  getFabricGroupNumber,
  getGroupDisplayCategory,
} from "../../../../lib/fabric-palettes/fabric-category"

type FabricDrawerProps = {
  isOpen: boolean
  close: () => void
  fabricGroups: FabricGroupWithPrice[]
  /** If set, selecting a fabric updates this combination option */
  option: FabricCombinationOption | null
  title: string
  languageCode: string
}

/**
 * Slide-in drawer for fabric selection.
 * Shows search input + fabric groups as sections with larger cards.
 * Matches storefront FabricsDrawer pattern.
 */
const FabricDrawer = ({
  isOpen,
  close,
  fabricGroups,
  option,
  title,
  languageCode,
}: FabricDrawerProps) => {
  const { state, dispatch } = useConfigurator()
  const { selectedFabric } = state
  const [searchValue, setSearchValue] = useState("")

  const customerPaletteIds = useCustomerPaletteIds()
  const { t } = useTranslations("account")
  const fabricCategoryLabel = useFabricCategoryLabel()
  const getCategoryAvailability = useFabricCategoryAvailability(option?.id ?? null)
  const unavailableReason = t(
    state.sofaForms.length > 0
      ? "fabric-category-unavailable"
      : "fabric-category-unavailable-options"
  )

  // Current selected fabric id for highlighting
  const selectedFabricId = option
    ? selectedFabric.combinationFabrics?.[option.id]?.fabricObject?.id ?? null
    : selectedFabric.fabricObject?.id ?? null

  // Effective (per-colour) category: palette override, else the group default.
  const fabricNumber = (fabric: Fabric, group: FabricGroupWithPrice) =>
    getFabricGroupNumber(fabric, group.form_price_fabric_category?.group_number)

  // Availability once per distinct effective category (it is expensive and
  // identical for every colour sharing a category).
  const availabilityByNumber = useMemo(() => {
    const map = new Map<number, FabricCategoryAvailability>()
    for (const g of fabricGroups) {
      for (const f of g.fabrics) {
        const n = getFabricGroupNumber(f, g.form_price_fabric_category?.group_number)
        if (n != null && !map.has(n)) map.set(n, getCategoryAvailability(n))
      }
    }
    return map
  }, [fabricGroups, getCategoryAvailability])
  const availabilityOf = (n: number | null): FabricCategoryAvailability =>
    n == null ? "available" : availabilityByNumber.get(n) ?? "available"

  // Drop colours whose price category is hidden (unpriced for every module),
  // then groups left empty. Done before search so hidden fabrics are never
  // shown or matched. The header category is taken from these colours, and the
  // groups are ordered by that header category.
  const { visibleGroups, headerCategories } = useMemo(() => {
    const map = new Map<number, number | null>()
    const groups = fabricGroups
      .map((g) => ({
        ...g,
        fabrics: g.fabrics.filter((f) => {
          const n = getFabricGroupNumber(f, g.form_price_fabric_category?.group_number)
          return (n == null ? "available" : availabilityByNumber.get(n)) !== "hidden"
        }),
      }))
      .filter((g) => g.fabrics.length > 0)
    groups.forEach((g) =>
      map.set(
        g.id,
        getGroupDisplayCategory(g.fabrics, g.form_price_fabric_category?.group_number)
      )
    )
    groups.sort((a, b) => (map.get(a.id) ?? 0) - (map.get(b.id) ?? 0))
    return { visibleGroups: groups, headerCategories: map }
  }, [fabricGroups, availabilityByNumber])

  // Filter fabric groups by search
  const filteredGroups = useMemo(() => {
    if (!searchValue || searchValue.length < 2) {
      return visibleGroups
    }
    const query = searchValue.toLowerCase()

    return visibleGroups
      .map((group) => {
        const groupName = getGroupName(group, languageCode, customerPaletteIds)
        const originalName = getGroupName(group, languageCode)

        // If group name (override or original) matches, return all fabrics
        if (
          groupName.toLowerCase().includes(query) ||
          originalName.toLowerCase().includes(query)
        ) {
          return group
        }

        // Otherwise filter fabrics by code or color_name
        const matchingFabrics = group.fabrics.filter(
          (f) =>
            f.code?.toLowerCase().includes(query) ||
            f.color_name?.toLowerCase().includes(query) ||
            f.color_search_names?.some((n) => n.toLowerCase().includes(query))
        )

        if (matchingFabrics.length === 0) return null

        return { ...group, fabrics: matchingFabrics }
      })
      .filter(Boolean) as FabricGroupWithPrice[]
  }, [visibleGroups, searchValue, languageCode, customerPaletteIds])

  const handleFabricSelect = (fabric: any, fabricGroup: FabricGroupWithPrice) => {
    if (availabilityOf(fabricNumber(fabric, fabricGroup)) !== "available") return
    if (option) {
      // Combination mode
      dispatch({
        type: "SET_FABRIC",
        payload: {
          ...selectedFabric,
          fabricGroupObject: fabricGroup,
          fabricObject: fabric,
          combinationFabrics: {
            ...selectedFabric.combinationFabrics,
            [option.id]: {
              fabricGroupObject: fabricGroup,
              fabricObject: fabric,
              option,
            },
          },
        },
      })
    } else {
      // Single mode
      dispatch({
        type: "SET_FABRIC",
        payload: {
          fabricGroupObject: fabricGroup,
          fabricObject: fabric,
          combinationFabrics: null,
        },
      })
    }

    setSearchValue("")
    close()
  }

  return (
    <Transition appear show={isOpen} as={Fragment}>
      <Dialog as="div" className="relative z-[80]" onClose={close}>
        {/* Backdrop */}
        <Transition.Child
          as={Fragment}
          enter="ease-out duration-300"
          enterFrom="opacity-0"
          enterTo="opacity-100"
          leave="ease-in duration-200"
          leaveFrom="opacity-100"
          leaveTo="opacity-0"
        >
          <div className="fixed inset-0 bg-black/30" />
        </Transition.Child>

        {/* Drawer panel - slides from right */}
        <div className="fixed inset-0 overflow-hidden">
          <div className="absolute inset-0 overflow-hidden">
            <div className="fixed inset-y-0 right-0 flex max-w-full">
              <Transition.Child
                as={Fragment}
                enter="transform transition ease-in-out duration-300"
                enterFrom="translate-x-full"
                enterTo="translate-x-0"
                leave="transform transition ease-in-out duration-200"
                leaveFrom="translate-x-0"
                leaveTo="translate-x-full"
              >
                <Dialog.Panel
                  data-testid="fabric-drawer"
                  className="w-screen max-w-[700px] bg-configurator-surface shadow-xl flex flex-col"
                >
                  {/* Header */}
                  <div className="flex items-center justify-between px-6 py-4 border-b">
                    <Dialog.Title className="text-lg font-semibold">
                      {title}
                    </Dialog.Title>
                    <button
                      onClick={close}
                      className="p-1 hover:bg-gray-100 transition-colors"
                    >
                      <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                      </svg>
                    </button>
                  </div>

                  {/* Search */}
                  <div className="px-6 py-3">
                    <input
                      type="search"
                      placeholder={t("fabric-palettes.search-placeholder")}
                      value={searchValue}
                      onChange={(e) => setSearchValue(e.target.value)}
                      className="w-full border border-gray-300 rounded-input px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-configurator-accent focus:border-configurator-accent"
                    />
                  </div>

                  {/* Scrollable fabric list */}
                  <div className="flex-1 overflow-y-auto px-6 pb-6">
                    {filteredGroups.map((fabricGroup) => {
                      const groupName = getGroupName(fabricGroup, languageCode, customerPaletteIds)
                      const catNumber = headerCategories.get(fabricGroup.id)
                      const isDisabled = (f: Fabric) =>
                        availabilityOf(fabricNumber(f, fabricGroup)) === "disabled"
                      // Group-level notice only when no colour is selectable.
                      const unavailable = fabricGroup.fabrics.every(isDisabled)

                      // Sort fabrics by color_name
                      const sortedFabrics = [...fabricGroup.fabrics].sort(compareFabricsForDisplay)

                      return (
                        <div key={fabricGroup.id} className="mb-4">
                          {/* Group header */}
                          <div
                            className="flex items-center justify-between py-2 border-b border-gray-100 mb-2"
                            title={unavailable ? unavailableReason : undefined}
                          >
                            <span
                              className={
                                unavailable
                                  ? "text-sm font-medium text-gray-400"
                                  : "text-sm font-medium text-gray-800"
                              }
                            >
                              {groupName}
                              <NewBadge
                                createdAt={fabricGroup.createdAt}
                                variant="pill"
                                className="ml-2 align-middle"
                              />
                              {unavailable && (
                                <span className="ml-2 text-xs font-normal text-red-700">
                                  {unavailableReason}
                                </span>
                              )}
                            </span>
                            {catNumber != null && (
                              <span className="text-xs text-gray-500">
                                {fabricCategoryLabel(catNumber)}
                              </span>
                            )}
                          </div>

                          {/* Fabric cards grid */}
                          <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-2">
                            {sortedFabrics.map((fabric) => (
                              <FabricDrawerCard
                                key={fabric.id}
                                fabric={fabric}
                                isSelected={selectedFabricId === fabric.id}
                                disabled={isDisabled(fabric)}
                                disabledReason={unavailableReason}
                                onClick={() => handleFabricSelect(fabric, fabricGroup)}
                              />
                            ))}
                          </div>
                        </div>
                      )
                    })}

                    {filteredGroups.length === 0 && (
                      <p className="text-sm text-gray-400 text-center py-8">
                        {t("fabric-palettes.no-results")}
                      </p>
                    )}
                  </div>
                </Dialog.Panel>
              </Transition.Child>
            </div>
          </div>
        </div>
      </Dialog>
    </Transition>
  )
}

export default FabricDrawer
