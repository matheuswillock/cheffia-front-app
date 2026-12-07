import type { SubscriptionPlan, SubscriptionStatus } from "@/generated/prisma/client"

export const GRACE_PERIOD_DAYS = 7
const GRACE_PERIOD_MS = GRACE_PERIOD_DAYS * 24 * 60 * 60 * 1000

export type PlanInfo = {
  plan: SubscriptionPlan
  status: SubscriptionStatus
  cancelAtPeriodEnd: boolean
  currentPeriodEnd: Date
}

export type PlanGateRepository = {
  findActiveSubscription(tenantId: string, restaurantId: string): Promise<PlanInfo | null>
}

export type PlanGateResult =
  | {
      allowed: true
      plan: SubscriptionPlan
      status: SubscriptionStatus
      inGracePeriod?: boolean
      graceEndsAt?: Date
    }
  | {
      allowed: false
      reason: "NO_SUBSCRIPTION" | "SUBSCRIPTION_INACTIVE" | "SUBSCRIPTION_READ_ONLY"
    }

export const PLAN_HIERARCHY: Record<SubscriptionPlan, number> = {
  basic: 0,
  pro: 1,
  complete: 2,
}

export function requiresPlan(requiredPlan: SubscriptionPlan, actualPlan: SubscriptionPlan): boolean {
  return PLAN_HIERARCHY[actualPlan] >= PLAN_HIERARCHY[requiredPlan]
}

export function getGraceEndsAt(currentPeriodEnd: Date): Date {
  return new Date(currentPeriodEnd.getTime() + GRACE_PERIOD_MS)
}

export async function getRestaurantPlan(
  tenantId: string,
  restaurantId: string,
  repository: PlanGateRepository,
  now: Date = new Date(),
): Promise<PlanGateResult> {
  const subscription = await repository.findActiveSubscription(tenantId, restaurantId)

  if (!subscription) {
    return { allowed: false, reason: "NO_SUBSCRIPTION" }
  }

  if (subscription.status === "active") {
    return {
      allowed: true,
      plan: subscription.plan,
      status: subscription.status,
      inGracePeriod: false,
    }
  }

  if (subscription.status === "past_due") {
    const graceEndsAt = getGraceEndsAt(subscription.currentPeriodEnd)
    if (now.getTime() <= graceEndsAt.getTime()) {
      return {
        allowed: true,
        plan: subscription.plan,
        status: subscription.status,
        inGracePeriod: true,
        graceEndsAt,
      }
    }
    return { allowed: false, reason: "SUBSCRIPTION_READ_ONLY" }
  }

  return { allowed: false, reason: "SUBSCRIPTION_INACTIVE" }
}
