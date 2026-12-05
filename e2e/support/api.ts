import crypto from "crypto"
import { Client } from "pg"
import { BACKEND_URL, DATABASE_URL } from "./config"
import fs from "fs"
import { SECRETS_PATH } from "./config"
import { fixture, Fixture, AccountKey } from "./fixture"

/**
 * Direct backend calls used to ARRANGE state (carts, hand-off codes). The
 * assertions always go through the browser. Every request carries its own
 * X-Forwarded-For so the per-IP auth limits never interfere between tests.
 */
let ipCounter = 0
const nextIp = () => `198.51.100.${(ipCounter = (ipCounter % 250) + 1)}`

/**
 * Mints a v1 magic-link token for a seeded login by inserting its SHA-256
 * row, exactly what the backend stores (src/auth/magicLinks.ts). This replaces
 * "e-mail the link" (SendGrid is not available): the browser still redeems the
 * token through the real /auth/magic-link page, server action and backend.
 * Only ever connects to the guarded e2e database.
 */
export async function mintMagicLinkToken(accountId: string): Promise<string> {
  const url = new URL(DATABASE_URL)
  const name = decodeURIComponent(url.pathname.slice(1))
  if (!name.includes("e2e") || !name.endsWith("_test")) {
    throw new Error(`refusing to touch database ${name}`)
  }
  url.search = ""
  const token = crypto.randomBytes(32).toString("base64url")
  const hash = crypto.createHash("sha256").update(token, "utf8").digest("hex")
  const client = new Client({ connectionString: url.toString() })
  await client.connect()
  try {
    await client.query(
      `INSERT INTO "MagicLinkToken" (id, "customerAccountId", "tokenHash", "expiresAt")
       VALUES ($1, $2, $3, now() AT TIME ZONE 'UTC' + interval '15 minutes')`,
      [`e2e-ml-${crypto.randomUUID()}`, accountId, hash]
    )
  } finally {
    await client.end()
  }
  return token
}

/**
 * A read query against the guarded e2e database (assertions on what the
 * server STORED, e.g. an order's attribution). Same guard as above.
 */
export async function queryE2eDb<T = Record<string, any>>(sql: string, params: unknown[] = []): Promise<T[]> {
  const url = new URL(DATABASE_URL)
  const name = decodeURIComponent(url.pathname.slice(1))
  if (!name.includes("e2e") || !name.endsWith("_test")) {
    throw new Error(`refusing to touch database ${name}`)
  }
  url.search = ""
  const client = new Client({ connectionString: url.toString() })
  await client.connect()
  try {
    return (await client.query(sql, params)).rows as T[]
  } finally {
    await client.end()
  }
}

type Json = Record<string, any>

async function call(
  method: string,
  path: string,
  opts: { token?: string; body?: unknown; acting?: number; ip?: string | null; headers?: Record<string, string> } = {}
): Promise<{ status: number; body: Json; headers: Headers }> {
  const res = await fetch(`${BACKEND_URL}/api/v1${path}`, {
    method,
    headers: {
      "content-type": "application/json",
      ...(opts.ip === null ? {} : { "x-forwarded-for": opts.ip ?? nextIp() }),
      ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}),
      ...(opts.acting ? { "x-acting-customer-id": String(opts.acting) } : {}),
      ...(opts.headers ?? {}),
    },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  })
  const text = await res.text()
  return { status: res.status, body: text ? JSON.parse(text) : {}, headers: res.headers }
}

/** A customer login's access token (magic-link verify, no browser). */
export async function accessTokenFor(accountId: string): Promise<string> {
  const token = await mintMagicLinkToken(accountId)
  const res = await call("POST", "/auth/magic-link/verify", { body: { token } })
  if (res.status !== 200) throw new Error(`magic-link verify ${res.status}: ${JSON.stringify(res.body)}`)
  return res.body.accessToken
}

/**
 * A new ACTIVE cart for the login holding one E2E-FORM-A line at `price`
 * (the line price is stored as sent; the seed sizes it to the owner's list).
 */
export async function seedActiveCart(
  f: Fixture,
  account: AccountKey,
  price: number,
  reference: string
): Promise<{ id: number; price: number }> {
  const token = await accessTokenFor(f.accounts[account])
  const cart = await call("POST", "/me/carts", { token })
  if (cart.status !== 201) throw new Error(`create cart ${cart.status}: ${JSON.stringify(cart.body)}`)
  // an acting role has no palette of its own: its line carries no fabric
  const palette =
    account === "b" ? f.fabricGroups.p3 : account === "agent" || account === "manager" ? null : f.fabricGroups.p1
  const drawing = JSON.stringify([
    [
      JSON.stringify({
        attrs: { originalSofaForm: { id: f.product.forms[0], code: "E2E-FORM-A" } },
        className: "Group",
      }),
    ],
  ])
  const item = await call("POST", `/me/carts/${cart.body.id}/items`, {
    token,
    body: {
      productContainerId: f.product.id,
      productType: "ADVANCED_PRODUCT",
      advancedProductType: "SOFA",
      quantity: 1,
      price,
      volume: 0.5,
      ...(palette ? { fabricGroupId: palette.id } : {}),
      reference,
      language: "en",
      selectedSofaCombinations: drawing,
    },
  })
  if (item.status !== 201 && item.status !== 200) {
    throw new Error(`add cart item ${item.status}: ${JSON.stringify(item.body)}`)
  }
  return { id: cart.body.id, price }
}

/**
 * Staff password login, then the impersonation hand-off code for `customerId`.
 * The code is bound to the IP that issued it; the portal redeems it with the
 * browser's X-Real-IP forwarded as `x-client-ip` (trusted through the BFF
 * secret), so the issuing call sends the same pair.
 */
export async function impersonationHandoffCode(
  f: Fixture,
  customerId: number,
  browserIp: string
): Promise<string> {
  const bff = JSON.parse(fs.readFileSync(SECRETS_PATH, "utf8")).bff as string
  const ip = null
  const asBrowser = { "x-bff-secret": bff, "x-client-ip": browserIp }
  const login = await call("POST", "/auth/staff/login", {
    ip,
    headers: asBrowser,
    body: { email: f.staff.email, password: f.staff.password },
  })
  if (login.status !== 200) throw new Error(`staff login ${login.status}: ${JSON.stringify(login.body)}`)
  const issued = await call("POST", `/admin/customers/${customerId}/impersonation`, {
    ip,
    headers: asBrowser,
    token: login.body.accessToken,
  })
  if (issued.status !== 201) throw new Error(`impersonation ${issued.status}: ${JSON.stringify(issued.body)}`)
  return issued.body.handoffCode
}

export { fixture }
