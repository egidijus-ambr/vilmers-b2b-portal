import { test as base, expect } from "@playwright/test"

/**
 * Every test is its own "end user" for the backend's per-IP limits.
 *
 * All browser traffic reaches the backend from the portal server, i.e. from
 * 127.0.0.1. In production nginx sets X-Real-IP and the portal forwards it as
 * `x-client-ip` (with the BFF secret) so the limits apply per user. Here each
 * test's browser context sends its own X-Real-IP, which the portal forwards the
 * same way; without it every test shares one IP and trips the v1 rate limit
 * (`v1:ip`), which the portal then renders as a logged-out page.
 */
export const clientIp = { current: "198.51.100.1" }
let counter = 0

export const test = base.extend({
  extraHTTPHeaders: async ({}, provide) => {
    counter += 1
    clientIp.current = `198.51.100.${((counter - 1) % 250) + 1}`
    await provide({ "x-real-ip": clientIp.current })
  },
})

export { expect }
