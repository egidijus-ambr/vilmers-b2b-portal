"use server"

import { cookies } from "next/headers"
import { redirect } from "next/navigation"
import { revalidatePath } from "next/cache"
import {
  ACTING_CUSTOMER_COOKIE,
  actingCookieOptions,
  clearActingCookie,
} from "@lib/util/acting-customer-cookie"
import { canActForCustomers } from "@lib/util/roles"
import { isV1ProblemError } from "@lib/furnisystems-sdk/client/v1-data"
import { retrieveCustomer } from "./customer"
import { runIdentityCall, v1GetMeActing } from "./me-v1"

/**
 * The ONE write path of "who am I acting for" (docs/architecture/acting-customer.md).
 *
 * Validate on write: the backend is asked first (GET /me with
 * X-Acting-Customer-Id, the same check every scoped read runs), and the
 * httpOnly cookie is written only when it answers 200. A refused or unknown
 * id is reported to the picker and never becomes "selected".
 *
 * Then the server re-renders: `redirect(redirectTo)` when the pick should land
 * somewhere, else `revalidatePath` of the layout. Both are part of THIS
 * action's response, so no client router.push / router.refresh races it
 * (the Next 15 action-queue problem of aafe8fb9).
 */
export type SelectActingCustomerResult =
  | { ok: true }
  | { ok: false; error: "not_allowed" | "not_found" | "failed" }

const SAFE_PATH = /^\/(?!\/)[^\s\\]*$/

export async function selectActingCustomer(
  customerId: number | null,
  options: { redirectTo?: string | null } = {}
): Promise<SelectActingCustomerResult> {
  const me = await retrieveCustomer().catch(() => null)
  if (!me || !canActForCustomers(me)) return { ok: false, error: "not_allowed" }

  const store = await cookies()

  if (customerId === null) {
    clearActingCookie(store)
    revalidatePath("/", "layout")
    return { ok: true }
  }

  if (!Number.isInteger(customerId) || customerId <= 0 || customerId > 2147483647) {
    return { ok: false, error: "not_found" }
  }

  let verdict: "ok" | "not_allowed" | "not_found" | "failed"
  try {
    verdict = await runIdentityCall<"ok" | "not_allowed" | "not_found" | "failed">(
      "selectActingCustomer",
      {
        v1: async (bearer) => {
          try {
            await v1GetMeActing(bearer, customerId)
            return "ok"
          } catch (error) {
            if (isV1ProblemError(error) && error.status === 404) return "not_found"
            if (isV1ProblemError(error) && error.status === 403) return "not_allowed"
            throw error
          }
        },
        // Retired: legacy-only (`_furni_jwt`, no v1) logins no longer exist
        // (middleware ends them, D2), so this arm is reached only after an
        // unexpected v1 401 in a session with both cookies. A pick is only
        // ever validated on v1 (the transport every scoped read uses):
        // fail closed, the user retries.
        graphql: async () => "failed",
        guest: () => "not_allowed",
        onError: () => "failed",
      }
    )
  } catch {
    verdict = "failed"
  }

  if (verdict !== "ok") return { ok: false, error: verdict }

  store.set(ACTING_CUSTOMER_COOKIE, String(customerId), actingCookieOptions())

  const target = options.redirectTo
  if (target && SAFE_PATH.test(target)) {
    redirect(target)
  }
  revalidatePath("/", "layout")
  return { ok: true }
}
