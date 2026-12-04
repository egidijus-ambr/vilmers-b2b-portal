"use client"

import React from "react"
import Link from "next/link"
import { useTranslations } from "@lib/i18n"
import {
  sortedOptions,
  valueState,
  type FamilyOption,
  type FamilyValue,
  type StandardFamily,
} from "@lib/util/standard-family"

type Props = {
  family: StandardFamily
  currentContainerId: number
  languageCode: string
}

const isSwatchKind = (kind: string) => {
  const k = kind.toUpperCase()
  return k === "COLOR" || k === "COLOUR" || k === "FRAME_COLOR"
}

const swatchStyle = (v: FamilyValue): React.CSSProperties => {
  const bg = v.background?.trim()
  if (bg) {
    // an image url, a gradient or a plain colour
    return /^(https?:|\/|data:)/.test(bg)
      ? {
          backgroundImage: `url("${bg}")`,
          backgroundSize: "cover",
          backgroundPosition: "center",
        }
      : { background: bg }
  }
  return { backgroundColor: v.hex ?? "#e5e7eb" }
}

/**
 * One picker per family option (by position) for a STANDARD product page.
 * Colour kinds render swatches, the rest chips. Every choice is a real link
 * to the variant resolveVariant picks; a value no visible variant holds is
 * shown disabled.
 */
const StandardVariantPickers = ({
  family,
  currentContainerId,
  languageCode,
}: Props) => {
  const { t } = useTranslations("account")
  const options = sortedOptions(family).filter((o) => o.values.length > 0)
  if (options.length === 0) return null
  const current = family.variants.find(
    (v) => v.containerId === currentContainerId
  )

  return (
    <div className="flex flex-col gap-4" data-testid="standard-variant-pickers">
      {options.map((option) => (
        <OptionPicker
          key={option.id}
          option={option}
          family={family}
          currentContainerId={currentContainerId}
          currentValueIds={current?.valueIds ?? []}
          languageCode={languageCode}
          t={t}
        />
      ))}
    </div>
  )
}

const OptionPicker = ({
  option,
  family,
  currentContainerId,
  currentValueIds,
  languageCode,
  t,
}: {
  option: FamilyOption
  family: StandardFamily
  currentContainerId: number
  currentValueIds: number[]
  languageCode: string
  t: (key: string, opts?: Record<string, unknown>) => string
}) => {
  const swatches = isSwatchKind(option.kind)
  const selected = option.values.find((v) => currentValueIds.includes(v.id))
  const labelId = `standard-option-${option.id}`

  return (
    <div data-testid={`standard-option-${option.code}`}>
      <p id={labelId} className="mb-2 text-sm text-dark-blue">
        <span className="font-medium">{option.name}</span>
        {selected && (
          <>
            <span aria-hidden="true">: </span>
            <span data-testid="standard-option-selected">{selected.label}</span>
          </>
        )}
      </p>
      <ul
        role="group"
        aria-labelledby={labelId}
        className="flex flex-wrap gap-2"
      >
        {option.values.map((value) => {
          const { state, target } = valueState(
            family,
            currentContainerId,
            option,
            value
          )
          const href =
            target?.permalink && state !== "absent"
              ? `/${languageCode}/products/${target.permalink}`
              : null
          const isCurrent = state === "current"
          const unavailable = state === "absent" || !href
          const hint =
            state === "closest"
              ? t("variant-available-with-other-options")
              : unavailable
                ? t("variant-unavailable")
                : undefined
          const dim = state === "closest" || unavailable
          const base = swatches
            ? "block h-9 w-9 rounded-full border"
            : "block rounded-button border px-3 py-1.5 text-sm"
          const ring = isCurrent
            ? swatches
              ? "border-dark-blue ring-2 ring-dark-blue ring-offset-2"
              : "border-dark-blue bg-dark-blue text-white"
            : "border-gray-300 text-dark-blue"
          const cls = `${base} ${ring} ${dim ? "opacity-50" : ""} ${
            unavailable ? "cursor-not-allowed line-through" : "hover:border-dark-blue"
          } focus:outline-none focus-visible:ring-2 focus-visible:ring-dark-blue focus-visible:ring-offset-2`
          const content = swatches ? (
            <span
              className="block h-full w-full rounded-full"
              style={swatchStyle(value)}
            >
              <span className="sr-only">{value.label}</span>
            </span>
          ) : (
            value.label
          )
          return (
            <li key={value.id}>
              {href && !unavailable ? (
                <Link
                  href={href}
                  scroll={false}
                  className={cls}
                  title={hint ?? value.label}
                  aria-label={
                    hint ? `${value.label} (${hint})` : value.label
                  }
                  aria-current={isCurrent ? "true" : undefined}
                  data-testid={`standard-value-${value.id}`}
                  data-state={state}
                >
                  {content}
                </Link>
              ) : (
                <span
                  className={cls}
                  title={hint}
                  role="link"
                  aria-disabled="true"
                  aria-label={`${value.label} (${hint})`}
                  data-testid={`standard-value-${value.id}`}
                  data-state="absent"
                >
                  {content}
                </span>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}

export default StandardVariantPickers
