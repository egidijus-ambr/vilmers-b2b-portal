"use client"

import React, { useState } from "react"
import { useTranslations } from "@lib/i18n"
import { useConfigurator } from "@configurator/context/configurator-context"
import FabricDrawer from "./fabric-drawer"
import type {
  FabricGroupWithPrice,
  FabricCombinationOption,
} from "@configurator/lib/types"
import {
  useCustomerPaletteIds,
  getGroupName,
} from "@configurator/lib/palette-utils"

type FabricSelectorProps = {
  fabricGroups: FabricGroupWithPrice[]
  /** If provided, this selector is for a specific combination option */
  option: FabricCombinationOption | null
  /** Label shown on the compact row (e.g. "Fabric" or "Fabric (Seat)") */
  title?: string | null
  languageCode: string
}

/**
 * Compact fabric selector row.
 * Shows the currently selected fabric (thumbnail + group name + color_name).
 * Clicking opens a full-width drawer with search, grouped cards, and larger images.
 */
const FabricSelector = ({
  fabricGroups,
  option,
  title,
  languageCode,
}: FabricSelectorProps) => {
  const { t } = useTranslations("account")
  const { t: tc } = useTranslations("common")
  const { state } = useConfigurator()
  const { selectedFabric } = state
  const [drawerOpen, setDrawerOpen] = useState(false)
  const customerPaletteIds = useCustomerPaletteIds()

  // Get current selection based on mode
  const currentSelection = option
    ? selectedFabric.combinationFabrics?.[option.id]
    : {
        fabricGroupObject: selectedFabric.fabricGroupObject,
        fabricObject: selectedFabric.fabricObject,
      }

  const selectedGroup = currentSelection?.fabricGroupObject
  const selectedFabricObj = currentSelection?.fabricObject

  const groupName = selectedGroup
    ? getGroupName(selectedGroup, languageCode, customerPaletteIds)
    : null

  const drawerTitle = title ?? t("fabric-drawer-title")

  return (
    <>
      {/* Compact clickable row */}
      <button
        data-testid="fabric-selector-open"
        onClick={() => setDrawerOpen(true)}
        className="w-full flex items-end gap-3 pr-4 border border-gray-200 hover:border-gray-400 transition-colors text-left"
      >
        {/* Thumbnail */}
        <div className="w-32 h-32 shrink-0 overflow-hidden bg-[#F2F0EF] border-r border-gray-200">
          {selectedFabricObj?.image?.src_xs ? (
            <img
              src={
                selectedFabricObj.image.src_xs ?? selectedFabricObj.image.src_md ?? undefined
              }
              alt={selectedFabricObj.color_name ?? selectedFabricObj.code}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center">
              <span className="text-[10px] text-gray-300">—</span>
            </div>
          )}
        </div>

        {/* Text */}
        <div className="flex-1 min-w-0 pb-2">
          {title && (
            <p className="text-lg font-semibold text-gray-400 uppercase tracking-wide mb-0.5">
              {title}
            </p>
          )}
          {selectedFabricObj ? (
            <>
              <p className="text-sm font-medium text-gray-900 truncate">
                {groupName || selectedFabricObj.color_name || selectedFabricObj.code}
              </p>
              <p className="text-xs text-gray-500 truncate">
                {[
                  groupName
                    ? (selectedFabricObj.color_name ?? null)
                    : null,
                  selectedFabricObj.code,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            </>
          ) : (
            <p className="text-sm text-gray-400">{tc("select-fabric")}</p>
          )}
        </div>

        {/* Chevron */}
        <svg
          className="w-4 h-8 text-gray-400 shrink-0 pb-2"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={2}
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
        </svg>
      </button>

      {/* Drawer */}
      <FabricDrawer
        isOpen={drawerOpen}
        close={() => setDrawerOpen(false)}
        fabricGroups={fabricGroups}
        option={option}
        title={drawerTitle}
        languageCode={languageCode}
      />
    </>
  )
}

export default FabricSelector
