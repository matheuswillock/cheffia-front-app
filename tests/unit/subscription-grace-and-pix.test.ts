import { describe, expect, mock, test } from "bun:test"
import {
  getRestaurantPlan,
  GRACE_PERIOD_DAYS,
  type PlanGateRepository,
  type PlanInfo,
} from "@/business/billing/getRestaurantPlan"
import { addBillingCycleEndDate } from "@/server/infra/stripe/prices"

const PERIOD_END = new Date("2026-11-01T00:00:00.000Z")

function makeRepo(sub: PlanInfo | null): PlanGateRepository {
  return {
    findActiveSubscription: mock(async () => sub),
  }
}

describe("Lote 2 — 7-day grace period, read_only state and PIX billing cycle", () => {
  test("GRACE_PERIOD_DAYS is 7", () => {
    expect(GRACE_PERIOD_DAYS).toBe(7)
  })

  test("allows past_due within 7 days of currentPeriodEnd and marks inGracePeriod", async () => {
    const withinGrace = new Date("2026-11-07T23:59:59.000Z")
    const result = await getRestaurantPlan(
      "t1",
      "r1",
      makeRepo({
        plan: "pro",
        status: "past_due",
        cancelAtPeriodEnd: false,
        currentPeriodEnd: PERIOD_END,
      }),
      withinGrace,
    )

    expect(result.allowed).toBe(true)
    if (result.allowed) {
      expect(result.inGracePeriod).toBe(true)
      expect(result.graceEndsAt?.toISOString()).toBe("2026-11-08T00:00:00.000Z")
    }
  })

  test("blocks past_due after 7 days with SUBSCRIPTION_READ_ONLY", async () => {
    const afterGrace = new Date("2026-11-08T00:00:01.000Z")
    const result = await getRestaurantPlan(
      "t1",
      "r1",
      makeRepo({
        plan: "pro",
        status: "past_due",
        cancelAtPeriodEnd: false,
        currentPeriodEnd: PERIOD_END,
      }),
      afterGrace,
    )

    expect(result.allowed).toBe(false)
    if (!result.allowed) {
      expect(result.reason).toBe("SUBSCRIPTION_READ_ONLY")
    }
  })

  test("computes exact PIX period end for monthly, quarterly, semiannual and annual", () => {
    const start = new Date("2026-01-15T12:00:00.000Z")
    expect(addBillingCycleEndDate(start, "monthly").toISOString()).toBe("2026-02-15T12:00:00.000Z")
    expect(addBillingCycleEndDate(start, "quarterly").toISOString()).toBe("2026-04-15T12:00:00.000Z")
    expect(addBillingCycleEndDate(start, "semiannual").toISOString()).toBe("2026-07-15T12:00:00.000Z")
    expect(addBillingCycleEndDate(start, "annual").toISOString()).toBe("2027-01-15T12:00:00.000Z")
  })
})
