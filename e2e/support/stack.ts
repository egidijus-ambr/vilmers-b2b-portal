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

const backendEnv = (secrets: Secrets): NodeJS.ProcessEnv => ({
  ...baseEnv(),
  NODE_ENV: "development",
  PORT: String(BACKEND_PORT),
  LISTEN_HOST: "127.0.0.1",
  // a stray .env of the checkout must never inject a real DATABASE_URL
  DOTENV_CONFIG_PATH: "/nonexistent-e2e-dotenv",
  DATABASE_URL,
  REDIS_DB_ENDPOINT: "127.0.0.1",
  REDIS_DB_PORT: String(REDIS_PORT),
  REDIS_DB_INDEX: String(REDIS_DB_INDEX),
  SESSION_SECRET: secrets.session,
  SESSION_KID: "v1",
  APP_SECRET: secrets.app,
  BFF_SHARED_SECRET: secrets.bff,
  TENANT: "vilmers",
  // no BullMQ worker: nothing consumes the (isolated) ERP / mail / image queues
  QUEUE_WORKERS_ENABLED: "false",
  NEW_RELIC_ENABLED: "false",
  NEW_RELIC_NO_CONFIG_FILE: "true",
  // any accidental ERP / AX call lands on a closed local port
  AX_HOSTNAME: "http://127.0.0.1:9",
  VILMERS_API_URL: "http://127.0.0.1:9",
  B2B_PORTAL_URL: PORTAL_URL,
  ADDITIONAL_CORS_ORIGINS: `${PORTAL_URL},http://localhost:${PORTAL_PORT}`,
  DEFAULT_ORDER_STATUS: "AWAITING_SINCHRONIZATION",
  ORDER_CODE_TEMPLATE: "TFS00000",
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
