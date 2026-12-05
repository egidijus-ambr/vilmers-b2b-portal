import fs from "fs"
import { FIXTURE_PATH } from "./config"

/** What test/e2e/seed.ts (backend) wrote: ids, emails, amounts, staff login. */
export type Fixture = {
  staff: { id: number; email: string; password: string }
  amounts: { default: number; l1: number; l2: number; discountedL1: number }
  product: { id: number; permalink: string; forms: number[]; name: string }
  standard: {
    id: number
    permalink: string
    name: string
    prices: { default: number; l1: number; l2: number }
  }
  palettes: { p1: number; p2: number; p3: number }
  fabricGroups: Record<string, { id: number; name: string; colour: string }>
  markets: { m1: string; m2: string }
  priceLists: { default: number; l1: number; l2: number }
  customers: { a: number; b: number; c: number; d: number; h: number; agent: number; manager: number }
  accounts: Record<"a" | "b" | "c" | "h" | "agent" | "manager" | "agent2", string>
  orders: Record<string, { id: string; total: number; item: number }>
  carts: Record<string, { id: number; price: number }>
}

let cached: Fixture | null = null

export function fixture(): Fixture {
  if (!cached) cached = JSON.parse(fs.readFileSync(FIXTURE_PATH, "utf8")) as Fixture
  return cached
}

export type AccountKey = keyof Fixture["accounts"]
