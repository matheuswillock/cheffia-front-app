import type Stripe from "stripe"
import type { BillingCycle, SubscriptionPlan } from "@/generated/prisma/client"
import { getStripeClient } from "@/server/infra/stripe/client"

export type PriceKey = `${SubscriptionPlan}_${BillingCycle}`

export type ResolvedPlanCycle = {
  plan: SubscriptionPlan
  billingCycle: BillingCycle
}

export type ActiveStripePrice = {
  priceId: string
  unitAmount: number | null
}

const VALID_PLANS = new Set<SubscriptionPlan>(["basic", "pro", "complete"])
const VALID_CYCLES = new Set<BillingCycle>(["monthly", "quarterly", "semiannual", "annual"])

const DEFAULT_PRICE_TTL_MS = 5 * 60 * 1000

const STATIC_PRICE_ENTRIES: ReadonlyArray<{
  envKey: string
  fallback: string
  plan: SubscriptionPlan
  billingCycle: BillingCycle
}> = [
  { envKey: "STRIPE_PRICE_BASIC_MONTHLY", fallback: "price_1UX47FFZH3QKEcmX8tK1ghi0", plan: "basic", billingCycle: "monthly" },
  { envKey: "STRIPE_PRICE_BASIC_QUARTERLY", fallback: "price_1UX47GFZH3QKEcmXO72jMIgP", plan: "basic", billingCycle: "quarterly" },
  { envKey: "STRIPE_PRICE_BASIC_SEMIANNUAL", fallback: "price_1UX47HFZH3QKEcmXly1yECgx", plan: "basic", billingCycle: "semiannual" },
  { envKey: "STRIPE_PRICE_BASIC_ANNUAL", fallback: "price_1UX47HFZH3QKEcmX9Dnm7Xcl", plan: "basic", billingCycle: "annual" },
  { envKey: "STRIPE_PRICE_PRO_MONTHLY", fallback: "price_1UX47IFZH3QKEcmXpmVnrMUp", plan: "pro", billingCycle: "monthly" },
  { envKey: "STRIPE_PRICE_PRO_QUARTERLY", fallback: "price_1UX47JFZH3QKEcmXU1b0CpfP", plan: "pro", billingCycle: "quarterly" },
  { envKey: "STRIPE_PRICE_PRO_SEMIANNUAL", fallback: "price_1UX47KFZH3QKEcmXGhGJZJjj", plan: "pro", billingCycle: "semiannual" },
  { envKey: "STRIPE_PRICE_PRO_ANNUAL", fallback: "price_1UX47KFZH3QKEcmXBCMKkV7j", plan: "pro", billingCycle: "annual" },
  { envKey: "STRIPE_PRICE_COMPLETE_MONTHLY", fallback: "price_1UX47LFZH3QKEcmXAaTP1kzr", plan: "complete", billingCycle: "monthly" },
  { envKey: "STRIPE_PRICE_COMPLETE_QUARTERLY", fallback: "price_1UX47MFZH3QKEcmXT2KS3zUt", plan: "complete", billingCycle: "quarterly" },
  { envKey: "STRIPE_PRICE_COMPLETE_SEMIANNUAL", fallback: "price_1UX47MFZH3QKEcmX6xh74LmA", plan: "complete", billingCycle: "semiannual" },
  { envKey: "STRIPE_PRICE_COMPLETE_ANNUAL", fallback: "price_1UX47NFZH3QKEcmXnGFVNE0A", plan: "complete", billingCycle: "annual" },
]

// Static fallback map built from env vars / Test mode defaults.
const PRICE_MAP: Record<string, ResolvedPlanCycle> = {}
const STATIC_PLAN_CYCLE_TO_PRICE: Record<string, string> = {}

for (const entry of STATIC_PRICE_ENTRIES) {
  const envValue = process.env[entry.envKey]
  const priceId = envValue && envValue !== "undefined" ? envValue : entry.fallback
  const resolved: ResolvedPlanCycle = { plan: entry.plan, billingCycle: entry.billingCycle }
  PRICE_MAP[priceId] = resolved
  STATIC_PLAN_CYCLE_TO_PRICE[`${entry.plan}_${entry.billingCycle}`] = priceId
}

type CachedActivePrice = ActiveStripePrice & { expiresAt: number }
type CachedResolvedPrice = { value: ResolvedPlanCycle; expiresAt: number }

const activePriceCache = new Map<string, CachedActivePrice>()
const resolvedPriceIdCache = new Map<string, CachedResolvedPrice>()

/** Clears in-memory Stripe price caches (primarily for unit tests). */
export function clearStripePriceCache(): void {
  activePriceCache.clear()
  resolvedPriceIdCache.clear()
}

/** Parses a canonical Stripe lookup_key (`<plan>_<billingCycle>`) into plan and billingCycle. */
export function parseLookupKey(lookupKey: string | null | undefined): ResolvedPlanCycle | null {
  if (!lookupKey) return null
  const parts = lookupKey.split("_")
  if (parts.length !== 2) return null
  const [plan, billingCycle] = parts
  if (!VALID_PLANS.has(plan as SubscriptionPlan)) return null
  if (!VALID_CYCLES.has(billingCycle as BillingCycle)) return null
  return {
    plan: plan as SubscriptionPlan,
    billingCycle: billingCycle as BillingCycle,
  }
}

export function resolvePriceId(priceId: string): ResolvedPlanCycle | null {
  return PRICE_MAP[priceId] ?? null
}

export function getStaticPriceId(plan: SubscriptionPlan, billingCycle: BillingCycle): string | null {
  return STATIC_PLAN_CYCLE_TO_PRICE[`${plan}_${billingCycle}`] ?? null
}

/**
 * Fetches the active Stripe Price for `(plan, billingCycle)` by `lookup_key`
 * with an in-memory TTL cache, falling back to static env/default IDs when unavailable.
 */
export async function getActivePriceForPlan(
  plan: SubscriptionPlan,
  billingCycle: BillingCycle,
  options?: {
    stripeClient?: Stripe
    ttlMs?: number
    now?: () => number
  }
): Promise<ActiveStripePrice | null> {
  const lookupKey: PriceKey = `${plan}_${billingCycle}`
  const now = options?.now ?? Date.now
  const ttlMs = options?.ttlMs ?? DEFAULT_PRICE_TTL_MS
  const currentTime = now()

  const cached = activePriceCache.get(lookupKey)
  if (cached && cached.expiresAt > currentTime) {
    return { priceId: cached.priceId, unitAmount: cached.unitAmount }
  }

  try {
    const stripe = options?.stripeClient ?? getStripeClient()
    if (typeof stripe.prices?.list === "function") {
      const response = await stripe.prices.list({
        lookup_keys: [lookupKey],
        active: true,
        limit: 1,
      })
      const livePrice = response.data[0]
      if (livePrice?.id) {
        const result: ActiveStripePrice = {
          priceId: livePrice.id,
          unitAmount: livePrice.unit_amount ?? null,
        }
        activePriceCache.set(lookupKey, {
          ...result,
          expiresAt: currentTime + ttlMs,
        })
        return result
      }
    }
  } catch (error) {
    console.warn(`[stripe/prices] failed to query lookup_key=${lookupKey}, using static fallback:`, error)
  }

  const staticPriceId = getStaticPriceId(plan, billingCycle)
  if (!staticPriceId) return null
  return { priceId: staticPriceId, unitAmount: null }
}

/**
 * Resolves a Stripe Price object (from a webhook event) to `(plan, billingCycle)`
 * using its `lookup_key` first, then static map, then a TTL-cached `prices.retrieve` call.
 */
export async function resolvePriceFromStripe(
  price: { id: string; lookup_key?: string | null },
  stripeClient?: Stripe,
  options?: { ttlMs?: number; now?: () => number }
): Promise<ResolvedPlanCycle | null> {
  const fromLookupKey = parseLookupKey(price.lookup_key)
  if (fromLookupKey) return fromLookupKey

  const fromStatic = resolvePriceId(price.id)
  if (fromStatic) return fromStatic

  const now = options?.now ?? Date.now
  const ttlMs = options?.ttlMs ?? DEFAULT_PRICE_TTL_MS
  const currentTime = now()

  const cached = resolvedPriceIdCache.get(price.id)
  if (cached && cached.expiresAt > currentTime) {
    return cached.value
  }

  try {
    const stripe = stripeClient ?? getStripeClient()
    if (typeof stripe.prices?.retrieve !== "function") return null
    const retrieved = await stripe.prices.retrieve(price.id)
    const resolved = parseLookupKey(retrieved.lookup_key)
    if (!resolved) return null
    resolvedPriceIdCache.set(price.id, {
      value: resolved,
      expiresAt: currentTime + ttlMs,
    })
    return resolved
  } catch (error) {
    console.warn(`[stripe/prices] failed to retrieve price ${price.id}:`, error)
    return null
  }
}

const CYCLE_MONTHS: Record<BillingCycle, number> = {
  monthly: 1,
  quarterly: 3,
  semiannual: 6,
  annual: 12,
}

export function addBillingCycleEndDate(start: Date, billingCycle: BillingCycle): Date {
  const end = new Date(start.getTime())
  end.setUTCMonth(end.getUTCMonth() + CYCLE_MONTHS[billingCycle])
  return end
}
