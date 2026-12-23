import { afterEach, describe, expect, mock, test } from "bun:test"
import type Stripe from "stripe"
import {
  clearStripePriceCache,
  getActivePriceForPlan,
  parseLookupKey,
  resolvePriceFromStripe,
} from "@/server/infra/stripe/prices"

afterEach(() => {
  clearStripePriceCache()
})

describe("parseLookupKey", () => {
  test("parses valid plan_billingCycle lookup keys", () => {
    expect(parseLookupKey("basic_monthly")).toEqual({ plan: "basic", billingCycle: "monthly" })
    expect(parseLookupKey("pro_annual")).toEqual({ plan: "pro", billingCycle: "annual" })
    expect(parseLookupKey("complete_semiannual")).toEqual({ plan: "complete", billingCycle: "semiannual" })
    expect(parseLookupKey("basic_quarterly")).toEqual({ plan: "basic", billingCycle: "quarterly" })
  })

  test("returns null for invalid or missing lookup keys", () => {
    expect(parseLookupKey(null)).toBeNull()
    expect(parseLookupKey(undefined)).toBeNull()
    expect(parseLookupKey("")).toBeNull()
    expect(parseLookupKey("enterprise_monthly")).toBeNull()
    expect(parseLookupKey("pro_weekly")).toBeNull()
    expect(parseLookupKey("pro_annual_extra")).toBeNull()
  })
})

describe("getActivePriceForPlan", () => {
  test("queries Stripe prices.list by lookup_key and returns live priceId and unitAmount", async () => {
    const listMock = mock(async () => ({
      data: [{ id: "price_live_pro_monthly", unit_amount: 17900 }],
    }))
    const fakeStripe = { prices: { list: listMock } } as unknown as Stripe

    const result = await getActivePriceForPlan("pro", "monthly", { stripeClient: fakeStripe })

    expect(result).toEqual({ priceId: "price_live_pro_monthly", unitAmount: 17900 })
    expect(listMock).toHaveBeenCalledTimes(1)
    expect(listMock).toHaveBeenCalledWith({
      lookup_keys: ["pro_monthly"],
      active: true,
      limit: 1,
    })
  })

  test("caches result within TTL and refreshes after TTL expires", async () => {
    let currentTime = 1_000_000
    let callCount = 0
    const listMock = mock(async () => {
      callCount += 1
      return {
        data: [{ id: `price_v${callCount}`, unit_amount: 9900 + callCount * 100 }],
      }
    })
    const fakeStripe = { prices: { list: listMock } } as unknown as Stripe

    const first = await getActivePriceForPlan("basic", "monthly", {
      stripeClient: fakeStripe,
      ttlMs: 60_000,
      now: () => currentTime,
    })
    expect(first).toEqual({ priceId: "price_v1", unitAmount: 10000 })
    expect(listMock).toHaveBeenCalledTimes(1)

    // Still within TTL
    currentTime += 30_000
    const second = await getActivePriceForPlan("basic", "monthly", {
      stripeClient: fakeStripe,
      ttlMs: 60_000,
      now: () => currentTime,
    })
    expect(second).toEqual({ priceId: "price_v1", unitAmount: 10000 })
    expect(listMock).toHaveBeenCalledTimes(1)

    // Past TTL
    currentTime += 30_001
    const third = await getActivePriceForPlan("basic", "monthly", {
      stripeClient: fakeStripe,
      ttlMs: 60_000,
      now: () => currentTime,
    })
    expect(third).toEqual({ priceId: "price_v2", unitAmount: 10100 })
    expect(listMock).toHaveBeenCalledTimes(2)
  })

  test("falls back to static price ID when Stripe returns no price for lookup_key", async () => {
    const listMock = mock(async () => ({ data: [] }))
    const fakeStripe = { prices: { list: listMock } } as unknown as Stripe

    const result = await getActivePriceForPlan("basic", "monthly", { stripeClient: fakeStripe })

    expect(result).toEqual({ priceId: "price_1UX47FFZH3QKEcmX8tK1ghi0", unitAmount: null })
  })

  test("falls back to static price ID when Stripe API throws", async () => {
    const listMock = mock(async () => {
      throw new Error("Stripe network error")
    })
    const fakeStripe = { prices: { list: listMock } } as unknown as Stripe

    const result = await getActivePriceForPlan("pro", "annual", { stripeClient: fakeStripe })

    expect(result).toEqual({ priceId: "price_1UX47KFZH3QKEcmXBCMKkV7j", unitAmount: null })
  })
})

describe("resolvePriceFromStripe", () => {
  test("resolves directly from lookup_key without calling Stripe API", async () => {
    const retrieveMock = mock(async () => ({ id: "price_new", lookup_key: "complete_annual" }))
    const fakeStripe = { prices: { retrieve: retrieveMock } } as unknown as Stripe

    const resolved = await resolvePriceFromStripe(
      { id: "price_brand_new_123", lookup_key: "complete_annual" },
      fakeStripe
    )

    expect(resolved).toEqual({ plan: "complete", billingCycle: "annual" })
    expect(retrieveMock).not.toHaveBeenCalled()
  })

  test("falls back to static map when lookup_key is missing on known price ID", async () => {
    const retrieveMock = mock(async () => ({ id: "price_1UX47FFZH3QKEcmX8tK1ghi0", lookup_key: null }))
    const fakeStripe = { prices: { retrieve: retrieveMock } } as unknown as Stripe

    const resolved = await resolvePriceFromStripe(
      { id: "price_1UX47FFZH3QKEcmX8tK1ghi0" },
      fakeStripe
    )

    expect(resolved).toEqual({ plan: "basic", billingCycle: "monthly" })
    expect(retrieveMock).not.toHaveBeenCalled()
  })

  test("retrieves price from Stripe API when price ID is unknown locally and caches it", async () => {
    const retrieveMock = mock(async () => ({
      id: "price_dynamic_999",
      lookup_key: "pro_quarterly",
    }))
    const fakeStripe = { prices: { retrieve: retrieveMock } } as unknown as Stripe

    const first = await resolvePriceFromStripe({ id: "price_dynamic_999" }, fakeStripe)
    const second = await resolvePriceFromStripe({ id: "price_dynamic_999" }, fakeStripe)

    expect(first).toEqual({ plan: "pro", billingCycle: "quarterly" })
    expect(second).toEqual({ plan: "pro", billingCycle: "quarterly" })
    expect(retrieveMock).toHaveBeenCalledTimes(1)
  })

  test("returns null when Stripe retrieve fails or has no valid lookup_key", async () => {
    const retrieveMock = mock(async () => {
      throw new Error("Not found")
    })
    const fakeStripe = { prices: { retrieve: retrieveMock } } as unknown as Stripe

    const resolved = await resolvePriceFromStripe({ id: "price_missing" }, fakeStripe)
    expect(resolved).toBeNull()
  })
})
