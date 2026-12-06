/**
 * Tenant display name for client-side copy (e.g. the order phase badge).
 * Same resolution as src/app/layout.tsx and manifest.ts: the admin-managed
 * default manufacturer company name, else the capitalised active theme key
 * (NEXT_PUBLIC_THEME). Pure and dependency-free so verify scripts can run it.
 */
export function resolveBrandName(
  companyName: string | null | undefined,
  themeName: string
): string {
  const trimmed = companyName?.trim()
  if (trimmed) return trimmed
  return themeName.charAt(0).toUpperCase() + themeName.slice(1)
}
