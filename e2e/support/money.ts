/** The portal formats prices with Intl en-GB EUR (EN pages): "€1,110.00". */
export const eur = (amount: number): string =>
  new Intl.NumberFormat("en-GB", { style: "currency", currency: "EUR" }).format(amount)

/**
 * Every way an amount can appear in text or in a JSON / RSC payload:
 * "8,484.84", "8484.84", "8 484,84", "8.484,84", "8484,84", "8484.8".
 */
export function amountPatterns(amount: number): RegExp[] {
  const [int, dec] = amount.toFixed(2).split(".")
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, "[,. \\u00a0\\u202f]?")
  return [
    new RegExp(`(?<![0-9])${grouped}[.,]${dec}(?![0-9])`),
    new RegExp(`(?<![0-9])${int}[.,]${dec.replace(/0+$/, "") || "0"}(?![0-9])`),
  ]
}

export function containsAmount(text: string, amount: number): boolean {
  return amountPatterns(amount).some((re) => re.test(text))
}
