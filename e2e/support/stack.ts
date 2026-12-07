import { spawn, spawnSync, ChildProcess } from "child_process"
import crypto from "crypto"
import fs from "fs"
import net from "net"
import path from "path"
import {
  BACKEND_DIR,
  BACKEND_PORT,
  BACKEND_URL,
  DATABASE_URL,
  FIXTURE_PATH,
  GENERATED_DIR,
  NEXT_DIST_DIR,
  PIDS_PATH,
  PORTAL_DIR,
  PORTAL_PORT,
  PORTAL_URL,
  REDIS_DB_INDEX,
  REDIS_PORT,
  SECRETS_PATH,
  SKIP_BUILD,
} from "./config"

/** The few variables a child needs; NEVER the caller's whole environment. */
const baseEnv = (): NodeJS.ProcessEnv =>
  ({
    HOME: process.env.HOME,
    PATH: process.env.PATH,
    TMPDIR: process.env.TMPDIR,
    LANG: process.env.LANG,
  }) as unknown as NodeJS.ProcessEnv

export type Secrets = { session: string; app: string; bff: string }

const randomSecret = () => crypto.randomBytes(24).toString("hex")

/** Fresh per-run secrets; the backend and the portal must share `bff`. */
export function makeSecrets(): Secrets {
  const secrets = { session: randomSecret(), app: randomSecret(), bff: randomSecret() }
  fs.mkdirSync(GENERATED_DIR, { recursive: true })
  fs.writeFileSync(SECRETS_PATH, JSON.stringify(secrets), { mode: 0o600 })
  return secrets
}

/** Loopback only, whatever the configured URLs say. */
export function assertLocalStack(): void {
  const db = new URL(DATABASE_URL)
  const name = decodeURIComponent(db.pathname.slice(1))
  if (!["127.0.0.1", "localhost", "::1"].includes(db.hostname)) {
    throw new Error(`E2E refuses a non-loopback database host (${db.hostname})`)
  }
  if (!name.includes("e2e") || !name.endsWith("_test")) {
    throw new Error(`E2E database name must contain "e2e" and end in "_test" (got ${name})`)
  }
  if (REDIS_DB_INDEX < 1 || REDIS_DB_INDEX > 15) {
    throw new Error("E2E Redis DB index must be 1-15 (0 is a dev backend's)")
  }
  if (!fs.existsSync(path.join(BACKEND_DIR, "test", "e2e", "seed.ts"))) {
    throw new Error(
      `E2E_BACKEND_DIR (${BACKEND_DIR}) has no test/e2e/seed.ts: point it at a furnisystems-backend checkout that includes the e2e harness`
    )
  }
}

/**
 * EVERY key named in the backend's `.env.example`, pinned to an explicit safe
 * value. dotenv (src/server.ts) and Prisma (client + CLI) only fill keys that
 * are NOT already in the process environment, so a key set here (even to "")
 * can never be filled from the checkout's real `.env`, which points at PROD
 * and holds live SendGrid / AWS / GCS / New Relic credentials. Secrets and
 * external services are "" (the backend guard refuses them if non-empty);
 * database / redis / urls are loopback; behaviour flags keep their documented
 * defaults. `assertBackendEnvCovered` fails the run when the backend adds a
 * key that is not listed here, so a new key can never leak in silently.
 */
const isolatedBackendKeys = (secrets: Secrets): Record<string, string> => ({
  // secrets and external services: empty
  SEND_GRID_API_KEY: "",
  GCLOUD_BUCKET: "",
  GCLOUD_BUCKET_DEV: "",
  GCLOUD_BUCKET_PREFIX: "",
  SEED_ADMIN_EMAIL: "",
  SEED_ADMIN_PASSWORD: "",
  B2B_TO_CLAIMS_SECRET: "",
  B2B_TO_CLAIMS_API: "",
  VILMERS_PROXY_API_KEY: "",
  NEW_RELIC_LICENSE_KEY: "",
  NEW_RELIC_APP_NAME: "",
  AWS_ACCESS_KEY_ID: "",
  AWS_SECRET_ACCESS_KEY: "",
  AWS_S3_BUCKET_NAME: "",
  AWS_S3_ALLOWED_PREFIXES: "",
  TAWK_API_KEY: "",
  LOGIN_ATTEMPTS_API_KEY: "",
  API_KEY_PEPPER: "",
  SESSION_SECRET_PREVIOUS: "",
  SESSION_KID_PREVIOUS: "",
  WEBHOOKS_ERP_PRINCIPAL_EMAILS: "",
  WEBHOOKS_ALERT_EMAIL: "",
  WEBHOOKS_BRAND: "",
  // database / redis / urls: loopback
  DATABASE_URL,
  REDIS_DB_ENDPOINT: "127.0.0.1",
  REDIS_DB_PORT: String(REDIS_PORT),
  TEST_DATABASE_URL: DATABASE_URL,
  TEST_REDIS_HOST: "127.0.0.1",
  TEST_REDIS_PORT: String(REDIS_PORT),
  TEST_REDIS_DB: String(REDIS_DB_INDEX),
  BACKEND_URL,
  B2B_PORTAL_URL: PORTAL_URL,
  B2B_REVALIDATE_SECRET: "e2e-revalidate-secret",
  // any accidental ERP / AX call lands on a closed local port
  AX_HOSTNAME: "http://127.0.0.1:9",
  VILMERS_API_URL: "http://127.0.0.1:9",
  // the suite's own configuration
  APP_SECRET: secrets.app,
  SESSION_SECRET: secrets.session,
  SESSION_KID: "v1",
  BFF_SHARED_SECRET: secrets.bff,
  TENANT: "vilmers",
  DEFAULT_ORDER_STATUS: "AWAITING_SINCHRONIZATION",
  ORDER_CODE_TEMPLATE: "TFS00000",
  ADDITIONAL_CORS_ORIGINS: `${PORTAL_URL},http://localhost:${PORTAL_PORT}`,
  LISTEN_HOST: "127.0.0.1",
  API_V1_ENABLED: "true",
  // no BullMQ worker: nothing consumes the (isolated) ERP / mail / image queues
  QUEUE_WORKERS_ENABLED: "false",
  NEW_RELIC_ENABLED: "false",
  NEW_RELIC_NO_CONFIG_FILE: "true",
  NEW_RELIC_LOG_ENABLED: "false",
  NEW_RELIC_LOG_LEVEL: "info",
  NEW_RELIC_LOG: "stdout",
  // behaviour flags: the documented defaults, nothing writes outside
  PRINCIPAL_CACHE_TTL_MS: "60000",
  ORDER_PRICE_VERIFICATION: "log",
  COUPON_VALIDATION: "enforce",
  COUPON_DISCOUNT_VERIFICATION: "log",
  GUEST_OFFER_EMAIL: "log",
  OFFER_EMAIL_RECIPIENT_POLICY: "log",
  TRUST_PROXY_HOPS: "0",
  GRAPHQL_UPLOAD_MAX_BYTES: "104857600",
  REVALIDATE_TARGET: "shop",
  B2B_REVALIDATE_DEBOUNCE_MS: "30000",
  GRAPHQL_TELEMETRY_ENABLED: "true",
  GRAPHQL_TELEMETRY_NEWRELIC: "false",
  GRAPHQL_MODE: "on",
  GRAPHQL_ALLOW: "",
  GRAPHQL_WS_ENABLED: "false",
  SHIELD_FALLBACK_RULE: "allow",
  AWS_REGION: "eu-north-1",
  BLUEPRINT_RENDER_ENABLED: "false",
  BLUEPRINT_SHOW_CONNECTORS: "false",
  IMAGE_RESIZE_WRITE_ENABLED: "false",
  IMAGE_VARIANT_PREFIX: "dev",
  ACCESS_TOKEN_TTL_SECONDS: "3600",
  WEBHOOKS_ENABLED: "false",
  WEBHOOKS_CURRENCY: "EUR",
  ORDER_ERP_HISTORY: "off",
  AX_SYNC_UNIFIED: "off",
  TRACKING_RETENTION_DAYS: "0",
  // set by the suite elsewhere / not in .env.example but cheap to pin
  REDIS_DB_INDEX: String(REDIS_DB_INDEX),
  DATABASE_URL_PROD: "",
  NODE_ENV: "development",
  PORT: String(BACKEND_PORT),
  // a stray .env of the checkout must never inject anything (server.ts)
  DOTENV_CONFIG_PATH: "/nonexistent-e2e-dotenv",
})

/**
 * Fail loudly if the backend's `.env.example` names a key we do not pin.
 * Only key NAMES are read, from the example file, never the real `.env`.
 */
export function assertBackendEnvCovered(secrets: Secrets): void {
  const example = path.join(BACKEND_DIR, ".env.example")
  if (!fs.existsSync(example)) return
  const pinned = isolatedBackendKeys(secrets)
  const names = Array.from(fs.readFileSync(example, "utf8").matchAll(/^#?\s*([A-Z][A-Z0-9_]*)=/gm), (m) => m[1])
  const missing = names.filter((k, i) => names.indexOf(k) === i && !(k in pinned))
  if (missing.length) {
    throw new Error(
      `E2E env isolation: ${BACKEND_DIR}/.env.example names keys that e2e/support/stack.ts does not pin: ${missing.join(", ")}. ` +
        `Add each to isolatedBackendKeys() with an explicit safe value so the checkout's real .env cannot fill it.`
    )
  }
}

const backendEnv = (secrets: Secrets): NodeJS.ProcessEnv => ({
  ...baseEnv(),
  ...isolatedBackendKeys(secrets),
})

/** Everything the portal build and server read; all `NEXT_PUBLIC_*` are inlined at build. */
const portalEnv = (secrets: Secrets): NodeJS.ProcessEnv => ({
  ...baseEnv(),
  NEXT_DIST_DIR,
  NEXT_TELEMETRY_DISABLED: "1",
  NEXT_PUBLIC_BACKEND_GRAPHQL: `${BACKEND_URL}/graphql`,
  NEXT_PUBLIC_BACKEND_REST_API: `${BACKEND_URL}/api`,
  NEXT_PUBLIC_BASE_URL: PORTAL_URL,
  NEXT_PUBLIC_SHOP_URL: PORTAL_URL,
  NEXT_PUBLIC_THEME: "vilmers",
  NEXT_PUBLIC_FEATURE_ORDER_DETAILS: "true",
  NEXT_PUBLIC_CONFIGURATOR_PAGE_ENABLED: "true",
  NEXT_PUBLIC_FEATURE_PRODUCT_CATALOG: "false",
  NEXT_PUBLIC_FEATURE_PRICELIST_EXPORT: "false",
  NEXT_PUBLIC_SHOW_VOLUME: "true",
  NEXT_PUBLIC_TAWK_ENABLED: "false",
  NEXT_PUBLIC_NEWSLETTER_ENABLED: "false",
  REVALIDATE_SECRET: "e2e-revalidate-secret",
  BFF_SHARED_SECRET: secrets.bff,
  // the stock-availability proxy: a closed local port
  VILMERS_AX_API_BASE_URL: "http://127.0.0.1:9",
})

const children: ChildProcess[] = []

function run(label: string, cmd: string, args: string[], cwd: string, env: NodeJS.ProcessEnv): Promise<void> {
  return new Promise((resolve, reject) => {
    const logFile = path.join(GENERATED_DIR, `${label}.log`)
    const out = fs.openSync(logFile, "w")
    const child = spawn(cmd, args, { cwd, env, stdio: ["ignore", out, out] })
    child.on("exit", (code) =>
      code === 0 ? resolve() : reject(new Error(`${label} failed (exit ${code}); see ${logFile}`))
    )
  })
}

function start(label: string, cmd: string, args: string[], cwd: string, env: NodeJS.ProcessEnv): ChildProcess {
  const logFile = path.join(GENERATED_DIR, `${label}.log`)
  const out = fs.openSync(logFile, "w")
  const child = spawn(cmd, args, { cwd, env, stdio: ["ignore", out, out], detached: true })
  children.push(child)
  fs.writeFileSync(PIDS_PATH, JSON.stringify(children.map((c) => c.pid)))
  return child
}

const portFree = (port: number) =>
  new Promise<boolean>((resolve) => {
    const server = net.createServer()
    server.once("error", () => resolve(false))
    server.once("listening", () => server.close(() => resolve(true)))
    server.listen(port, "127.0.0.1")
  })

async function waitFor(url: string, label: string, timeoutMs: number, child?: ChildProcess): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (child && child.exitCode !== null) {
      throw new Error(`${label} exited early (exit ${child.exitCode}); see e2e/.generated/${label}.log`)
    }
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(3000) })
      if (res.status < 500) return
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 1000))
  }
  throw new Error(`${label} did not answer ${url} within ${timeoutMs / 1000}s; see e2e/.generated/${label}.log`)
}

const tsNode = () => path.join(BACKEND_DIR, "node_modules", "ts-node", "register", "transpile-only.js")

export async function bringUp(): Promise<void> {
  assertLocalStack()
  for (const [port, name] of [
    [BACKEND_PORT, "E2E_BACKEND_PORT"],
    [PORTAL_PORT, "E2E_PORTAL_PORT"],
  ] as const) {
    if (!(await portFree(port))) {
      throw new Error(`Port ${port} is in use (${name}); stop what listens there or set ${name}`)
    }
  }
  fs.mkdirSync(GENERATED_DIR, { recursive: true })
  const secrets = makeSecrets()
  assertBackendEnvCovered(secrets)

  // 1. database: create if missing, migrate, truncate, seed, write the fixture; flush the e2e Redis DB
  await run(
    "seed",
    process.execPath,
    ["-r", tsNode(), path.join(BACKEND_DIR, "test", "e2e", "seed.ts")],
    BACKEND_DIR,
    { ...backendEnv(secrets), E2E_FIXTURE_PATH: FIXTURE_PATH }
  )

  // 2. backend (real Apollo + REST v1, outbound effects stubbed by test/e2e/preload.ts)
  const backend = start(
    "backend",
    process.execPath,
    ["--stack-size=2048", "-r", tsNode(), "-r", path.join(BACKEND_DIR, "test", "e2e", "preload.ts"), "src/server.ts"],
    BACKEND_DIR,
    backendEnv(secrets)
  )
  await waitFor(`${BACKEND_URL}/.well-known/apollo/server-health`, "backend", 180_000, backend)

  // 3. portal: production build against the local backend, then serve it
  const nextBin = path.join(PORTAL_DIR, "node_modules", "next", "dist", "bin", "next")
  if (!SKIP_BUILD || !fs.existsSync(path.join(PORTAL_DIR, NEXT_DIST_DIR, "BUILD_ID"))) {
    // `next build` with a custom distDir rewrites these two tracked files
    // (tsconfig include, next-env.d.ts route types); put them back afterwards.
    const tracked = ["tsconfig.json", "next-env.d.ts"].map((f) => path.join(PORTAL_DIR, f))
    const snapshot = tracked.map((f) => fs.readFileSync(f, "utf8"))
    try {
      await run("portal-build", process.execPath, [nextBin, "build"], PORTAL_DIR, portalEnv(secrets))
    } finally {
      tracked.forEach((f, i) => fs.writeFileSync(f, snapshot[i]))
    }
  }
  const portal = start(
    "portal",
    process.execPath,
    [nextBin, "start", "-H", "127.0.0.1", "-p", String(PORTAL_PORT)],
    PORTAL_DIR,
    portalEnv(secrets)
  )
  await waitFor(`${PORTAL_URL}/en`, "portal", 120_000, portal)
}

export async function bringDown(dropDatabase: boolean): Promise<void> {
  for (const child of children) {
    try {
      if (child.pid) process.kill(-child.pid, "SIGTERM")
    } catch {
      /* already gone */
    }
  }
  await new Promise((r) => setTimeout(r, 1500))
  for (const child of children) {
    try {
      if (child.pid) process.kill(-child.pid, "SIGKILL")
    } catch {
      /* already gone */
    }
  }
  children.length = 0
  fs.rmSync(PIDS_PATH, { force: true })
  if (dropDatabase) {
    const { Client } = await import("pg")
    const url = new URL(DATABASE_URL)
    const name = decodeURIComponent(url.pathname.slice(1))
    assertLocalStack()
    url.pathname = "/postgres"
    url.search = ""
    const client = new Client({ connectionString: url.toString() })
    await client.connect()
    try {
      await client.query(`DROP DATABASE IF EXISTS "${name.replace(/"/g, "")}" WITH (FORCE)`)
    } finally {
      await client.end()
    }
  }
}

export { spawnSync }
