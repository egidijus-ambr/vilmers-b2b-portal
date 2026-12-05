import { Page } from "@playwright/test"
import { containsAmount } from "./money"

/**
 * "No flash": records every moment a marker is VISIBLE in the DOM (a
 * MutationObserver surviving client navigations, mirrored into sessionStorage
 * so full reloads keep the log) and every document / fetch / server-action /
 * RSC response whose body carries a marker. A marker is a string, or an
 * amount (matched in all number formats).
 */
export type Marker = string | { amount: number; label: string }

const label = (m: Marker) => (typeof m === "string" ? m : m.label)

export type Recorder = {
  /** markers seen in the DOM since install (incl. before reloads) */
  domHits(): Promise<string[]>
  /** `<marker> in <url>` for network bodies */
  networkHits(): string[]
  /** forgets the network hits so far (the DOM log is kept) */
  resetNetwork(): void
  /** forgets everything (DOM log and network hits) */
  reset(): Promise<void>
}

export async function installRecorder(page: Page, markers: Marker[]): Promise<Recorder> {
  const strings = markers.filter((m): m is string => typeof m === "string")
  const amounts = markers.filter((m): m is { amount: number; label: string } => typeof m !== "string")
  const amountSources = amounts.map((a) => ({ label: a.label, amount: a.amount }))

  await page.addInitScript(
    ({ strings, amountSources }) => {
      const KEY = "__e2eFlash"
      const seen = new Set<string>(JSON.parse(sessionStorage.getItem(KEY) || "[]"))
      const re = (amount: number) => {
        const [int, dec] = amount.toFixed(2).split(".")
        const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, "[,. \\u00a0\\u202f]?")
        return new RegExp(`(?<![0-9])${grouped}[.,]${dec}(?![0-9])`)
      }
      const amountRes = amountSources.map((a: { label: string; amount: number }) => ({ label: a.label, re: re(a.amount) }))
      const check = () => {
        const text = document.body ? document.body.innerText : ""
        for (const s of strings) if (text.includes(s) && !seen.has(s)) seen.add(s)
        for (const a of amountRes) if (a.re.test(text) && !seen.has(a.label)) seen.add(a.label)
        sessionStorage.setItem(KEY, JSON.stringify(Array.from(seen)))
      }
      new MutationObserver(check).observe(document, { subtree: true, childList: true, characterData: true })
      document.addEventListener("DOMContentLoaded", check)
    },
    { strings, amountSources }
  )

  const hits: string[] = []
  page.on("response", async (response) => {
    const type = response.request().resourceType()
    if (!["document", "fetch", "xhr"].includes(type)) return
    let body = ""
    try {
      body = await response.text()
    } catch {
      return
    }
    for (const m of markers) {
      const found = typeof m === "string" ? body.includes(m) : containsAmount(body, m.amount)
      if (found) {
        const at = typeof m === "string" ? body.indexOf(m) : 0
        const request = response.request()
        const action = request.headers()["next-action"] ? ` [server action ${request.headers()["next-action"].slice(0, 8)}]` : ""
        hits.push(
          `${label(m)} in ${request.method()} ${response.url().replace(/^https?:\/\/[^/]+/, "")}${action}: ...${body.slice(Math.max(0, at - 120), at + 160).replace(/\s+/g, " ")}...`
        )
      }
    }
  })

  return {
    domHits: async () =>
      page.evaluate(() => JSON.parse(sessionStorage.getItem("__e2eFlash") || "[]") as string[]),
    networkHits: () => [...hits],
    resetNetwork: () => {
      hits.length = 0
    },
    reset: async () => {
      hits.length = 0
      await page.evaluate(() => sessionStorage.removeItem("__e2eFlash"))
    },
  }
}

/** Client-side (no full load) navigation through Next's router. */
export async function clientNavigate(page: Page, url: string): Promise<void> {
  await page.evaluate((u) => {
    ;(window as unknown as { next: { router: { push: (u: string) => void } } }).next.router.push(u)
  }, url)
  await page.waitForURL(`**${url}`)
}
