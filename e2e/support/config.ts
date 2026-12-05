import path from "path"

/**
 * One place for every knob of the browser e2e stack (docs/testing/e2e.md).
 * Everything is local: a backend on loopback bound to a throwaway `*e2e*_test`
 * Postgres database and a non-zero Redis DB index, and this portal built and
 * served on its own port. Nothing here ever points at the dev, test or
 * production servers.
 */
const env = process.env

const int = (value: string | undefined, fallback: number) => {
  const n = Number(value)
  return Number.isInteger(n) && n > 0 ? n : fallback
}

export const BACKEND_PORT = int(env.E2E_BACKEND_PORT, 4100)
export const PORTAL_PORT = int(env.E2E_PORTAL_PORT, 8190)

/** 127.0.0.1 everywhere: the backend binds it and the cookies stay on one host. */
export const BACKEND_URL = `http://127.0.0.1:${BACKEND_PORT}`
export const PORTAL_URL = `http://127.0.0.1:${PORTAL_PORT}`

export const REDIS_PORT = int(env.E2E_REDIS_PORT, 6379)
export const REDIS_DB_INDEX = int(env.E2E_REDIS_DB, 14)

/**
 * The e2e database. Default: the docker-compose Postgres of the backend repo
 * (furni_db, user from its docker-compose.yml) on loopback. The backend refuses
 * to start, and the seed refuses to run, unless the host is loopback and the
 * name contains `e2e` and ends in `_test` (test/e2e/guard.ts).
 */
export const DATABASE_URL =
  env.E2E_DATABASE_URL ||
  "postgres://postgres_user:myrandompass@127.0.0.1:5432/furnidb_e2e_test?pool_timeout=30"

/** The backend checkout that carries test/e2e (seed + preload). */
export const BACKEND_DIR = path.resolve(
  env.E2E_BACKEND_DIR || path.join(__dirname, "..", "..", "..", "furnisystems-backend")
)

export const PORTAL_DIR = path.resolve(__dirname, "..", "..")
export const GENERATED_DIR = path.join(PORTAL_DIR, "e2e", ".generated")
export const FIXTURE_PATH = path.join(GENERATED_DIR, "fixture.json")
export const SECRETS_PATH = path.join(GENERATED_DIR, "secrets.json")
export const PIDS_PATH = path.join(GENERATED_DIR, "pids.json")
export const NEXT_DIST_DIR = ".next-e2e"

export const SKIP_BUILD = env.E2E_SKIP_BUILD === "1"
export const KEEP_DB = env.E2E_KEEP_DB === "1"
