const LOCALES: Record<string, string> = {
  en: "en-GB",
  de: "de-DE",
  fr: "fr-FR",
  lt: "lt-LT",
  da: "da-DK",
}

/**
 * Date for tables / details, identical on the server render and in the browser.
 *
 * Account pages are server-rendered. `toLocaleDateString()` with no arguments
 * uses the host's locale and time zone, which differ between the Node server
 * and the visitor's browser and would log a hydration mismatch. So the locale
 * is the UI language and the zone is fixed to UTC (the backend stores UTC
 * instants / date-only values at 00:00Z).
 */
export function formatDate(
  value: string | number | Date,
  language: string,
  options: Intl.DateTimeFormatOptions = {}
): string {
  return new Date(value).toLocaleDateString(LOCALES[language] || "en-GB", {
    timeZone: "UTC",
    ...options,
  })
}
