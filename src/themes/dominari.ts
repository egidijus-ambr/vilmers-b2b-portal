import type { Theme } from "./types"

/**
 * Second brand theme — verification vehicle for the theming + navbar/layout
 * mechanism. `colors`/`surfaces`/`radius` are currently a straight copy of
 * `vilmers.ts` (starting point; not yet brand-differentiated). `layout` is
 * given DISTINCT values from Vilmers so the layout mechanism (top bar
 * show/hide, language-switcher placement, logo position/size -> nav height)
 * is provably driven by the theme preset rather than hardcoded.
 *
 * Constraint: `colors` and `surfaces` values must be a `#RRGGBB` hex string
 * (or, for `surfaces`, a primitive key from `colors`) — NOT `rgba()`/`rgb()`.
 * See `vilmers.ts` for the full rationale (channel-form Tailwind wrapper).
 */
export const dominari: Theme = {
  name: "dominari",
  colors: {
    // Figma Design System Colors
    "dark-blue": "#22232c",
    "dark-blue-70": "#646C73",
    gold: "#d1aa66",
    "gold-10": "#F5F3EE",
    "gold-20": "#EBE7DD",
    "gold-30": "#E1DACC",
    line: "#D3D5D7",
    beige: "#DFD6C7",
    "beige-20": "#F9F7F4",
    white: "#FFFFFF",
    sale: "#E07E5A",
    divider: "rgba(34, 45, 55, 0.1)", // #222D37 · 10%
    "image-overlay": "rgba(0, 0, 0, 0.4)", // #000000 · 40%
    "beige-80": "#E5DED2",
    "white-20": "rgba(255, 255, 255, 0.2)", // #FFFFFF · 20%
    "white-80": "rgba(255, 255, 255, 0.8)", // #FFFFFF · 80%
    "beige-10": "#FCFBF9",
    "gray-inactive": "#F4F4F5",
    // Configurator accent primitives (see `surfaces.configurator_accent*`
    // below) — raw hex, not part of the Figma design-system palette above;
    // same treatment as `gold-20` (hex, converted to RGB channels by
    // `themeToCssVars`) so the `rgb(var() / <alpha-value>)` Tailwind wrapper
    // and opacity modifiers (e.g. `hover:bg-configurator-accent/10`) work.
    // Identical to Vilmers today, but tokenized independently per brand.
    navy: "#1e2a3a",
    "navy-hover": "#2a3a4a",
    // Validation feedback (cart line check): block = red, warn = amber. The
    // `-soft` tints are the banner / badge backgrounds.
    danger: "#B42318",
    "danger-soft": "#FDECEA",
    warning: "#9A6700",
    "warning-soft": "#FFF4D6",
    // Status Colors
    "status-completed": "#A8C014",
    "status-awaiting-payment": "#E07E5A",
    "status-pending": "#D5C3B8",
    "status-shipping": "#879BB9",
    "status-canceled": "#DCDFEA",
    "status-paid": "#B58575",
    "status-delivered": "#C0BCC1",
    // Legacy `grey` 0-90 scale (flattened; tailwind.config.js re-nests these
    // under the `grey.<n>` object using the same `var(--color-grey-<n>)` refs).
    "grey-0": "#FFFFFF",
    "grey-5": "#f9f9f9",
    "grey-10": "#F3F4F6",
    "grey-20": "#E5E7EB",
    "grey-30": "#D1D5DB",
    "grey-40": "#9CA3AF",
    "grey-50": "#6B7280",
    "grey-60": "#4B5563",
    "grey-70": "#374151",
    "grey-80": "#1F2937",
    "grey-90": "#111827",
  },
  // Semantic surface tokens (Layer 4) — copied from Vilmers as a starting
  // point; not yet brand-differentiated.
  surfaces: {
    page_background: "grey-5",
    page_foreground: "grey-80",
    top_menu_background: "dark-blue",
    top_menu_foreground: "white",
    nav_background: "white",
    nav_foreground: "grey-80",
    product_card_background: "white",
    footer_background: "dark-blue",
    footer_foreground: "white",
    hero_background: "grey-90", // home hero bg — hero headings are text-white, so dark-blue (dominari's own #22232c) keeps them readable, same primitive as footer_background
    accent: "gold",
    gallery_image_background: "white", // PDP gallery (product-image-gallery) main-image + thumbnail-card background — white, matching product_card_background rather than Vilmers's warm gallery-grey

    // Sofa configurator surfaces (see docs/superpowers/specs/2026-07-13-configurator-theme-tokens-design.md).
    // Surface/card use dominari's grey scale (matching product_card_background)
    // instead of the warm gold-20 the configurator hardcoded before — that was
    // the cross-theme bug this token set fixes.
    configurator_surface: "grey-20",
    configurator_card: "grey-20",
    configurator_accent: "navy",
    configurator_accent_hover: "navy-hover",
    configurator_accent_foreground: "white",
  },
  // Primitives copied from Vilmers, plus the `button_radius`/`input_radius`
  // role tokens (same values as Vilmers today — see `themeToCssVars` in
  // `src/themes/index.ts`).
  radius: {
    none: "0px",
    soft: "2px",
    base: "4px",
    rounded: "8px",
    large: "16px",
    circle: "9999px",
    button_radius: "base", // → 9999px, reproduces today's pill Button
    input_radius: "base", // → 0px, square
  },
  // Heading typography overrides — dominari-only, ~15% smaller than the
  // shared defaults (h1: 2.5rem/3.5rem base/lg; h2: 2rem/2.5rem base/lg, per
  // the `var(--heading-*, <default>)` fallbacks in `tailwind.config.js`),
  // rounded to clean rem steps. `leading`/`tracking`/`weight` are omitted
  // (all `HeadingToken` fields are optional) so those keep inheriting the
  // shared default via the Tailwind fallback — only `size`/`sizeLg` change.
  // h3/eyebrow are intentionally absent — they keep the shared defaults.
  typography: {
    h1: {
      size: "2.125rem", // 2.5rem -> 2.125rem (-15%)
      sizeLg: "3rem", // 3.5rem -> 3rem (-14.3%)
    },
    h2: {
      size: "1.75rem", // 2rem -> 1.75rem (-12.5%)
      sizeLg: "2.125rem", // 2.5rem -> 2.125rem (-15%)
    },
  },
  // PDP gallery object-fit config (see src/themes/types.ts) — DISTINCT from
  // Vilmers: both the main hero image and the thumbnail cards use "fit"
  // (contain, centered on the gallery_image_background surface above)
  // rather than "fill" (cover) crops.
  gallery: {
    mainImageFit: "contain",
    thumbnailFit: "contain",
  },
  // Navbar/layout config (see src/themes/types.ts) — DISTINCT from Vilmers,
  // used to verify the mechanism: top bar hidden, switcher moved into the
  // navbar, logo left-aligned and larger (taller nav).
  layout: {
    topBar: { show: false },
    backButton: { show: false },
    searchButton: { show: true },
    homepageHeader: { transparent: false, showCta: false },
    languageSwitcher: { placement: "navbar" },
    logo: {
      position: "left",
      height: 30,
      heightMobile: 25,
      paddingY: 20, // navHeight = 40 + 2*24 = 88
    },
    productCard: { showCategory: false },
    // Top-level "Overview" link disabled for Dominari — Vilmers-only for now
    // (see src/themes/types.ts). Note: if this were ever flipped on here,
    // it would still render correctly under the logo-left Store-only trim
    // (nav/index.tsx derives the Overview insertion from the ALREADY-trimmed
    // list, so it'd render as `[Store, Overview]`), not get silently dropped.
    overviewLink: { show: false },
    footer: {
      variant: "compact",
      facebook: "https://www.facebook.com/dominarigrupe/",
      linkedin: "https://www.linkedin.com/company/dominari/",
      instagram: "https://www.instagram.com/dominari_official/",
      footer_support_email: "info@dominari.lt",
      footer_privacy_url: "",
    },
  },
  demoMode: true,
  // Vilmers-AX configuration strings are meaningless for Dominari
  showErpConfigString: false,
  showProductPhotos: false,
  showClaims: false,
  demoAccountCards: ["exposition-rules"],
  // Pricelist (XLSX) export config (see src/themes/types.ts) — same values
  // as Vilmers today (starting point; not yet brand-differentiated on the
  // rounding/visibility fields). The group-header/border COLORS still
  // differ from Vilmers even with identical `pricelist` values here,
  // because those are resolved from `surfaces` (top_menu_background/
  // top_menu_foreground/accent above), not from this block — see
  // src/lib/util/pricelist-theme.ts. `copy` is left out: no brand renders
  // cover copy yet.
  pricelist: {
    rounding: { prices: 0, dimensions: 1 },
    showMultiplierRow: true,
    showVolumeColumn: true,
  },
}
