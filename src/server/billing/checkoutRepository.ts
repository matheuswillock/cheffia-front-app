import type { BillingCycle, SubscriptionPlan } from "@/generated/prisma/client"
import type { CheckoutSessionRepository } from "@/business/billing/createCheckoutSession"
import { getStripeClient } from "@/server/infra/stripe/client"
import { getActivePriceForPlan } from "@/server/infra/stripe/prices"

// Fallback cycle prices in BRL cents used only if Stripe lookup_key has no unit_amount.
const PLAN_CYCLE_CENTS: Record<string, number> = {
  basic_monthly: 9900,
  basic_quarterly: 27000,
  basic_semiannual: 48000,
  basic_annual: 90000,
  pro_monthly: 14900,
  pro_quarterly: 40000,
  pro_semiannual: 72000,
  pro_annual: 134000,
  complete_monthly: 24900,
  complete_quarterly: 67000,
  complete_semiannual: 120000,
  complete_annual: 224000,
}

export function createCheckoutRepository(): CheckoutSessionRepository {
  return {
    async resolvePriceId(plan: SubscriptionPlan, billingCycle: BillingCycle): Promise<string | null> {
      const resolved = await getActivePriceForPlan(plan, billingCycle)
      return resolved?.priceId ?? null
    },

    async createSession({ priceId, customerEmail, metadata, successUrl, cancelUrl, paymentMethod, plan, billingCycle }) {
      const stripe = getStripeClient()

      if (paymentMethod === "pix") {
        const activePrice =
          plan && billingCycle ? await getActivePriceForPlan(plan, billingCycle) : null
        const unitAmount =
          activePrice?.unitAmount ?? PLAN_CYCLE_CENTS[`${plan}_${billingCycle}`] ?? 9900

        const pixSession = await stripe.checkout.sessions.create({
          mode: "payment",
          payment_method_types: ["pix"],
          line_items: [
            {
              quantity: 1,
              price_data: {
                currency: "brl",
                unit_amount: unitAmount,
                product_data: { name: `Cheffia ${plan} — ${billingCycle}` },
              },
            },
          ],
          customer_email: customerEmail,
          metadata,
          success_url: successUrl,
          cancel_url: cancelUrl,
        })

        if (!pixSession.url) throw new Error("Stripe did not return a session URL")
        return { url: pixSession.url }
      }

      const session = await stripe.checkout.sessions.create({
        mode: "subscription",
        payment_method_types: ["card"],
        line_items: [{ price: priceId, quantity: 1 }],
        customer_email: customerEmail,
        subscription_data: { metadata },
        success_url: successUrl,
        cancel_url: cancelUrl,
      })

      if (!session.url) {
        throw new Error("Stripe did not return a session URL")
      }

      return { url: session.url }
    },

    async updateSubscription({ stripeSubscriptionId, priceId, metadata }) {
      const stripe = getStripeClient()

      const subscription = await stripe.subscriptions.retrieve(stripeSubscriptionId)
      const itemId = subscription.items.data[0]?.id
      if (!itemId) throw new Error("Subscription has no items")

      await stripe.subscriptions.update(stripeSubscriptionId, {
        items: [{ id: itemId, price: priceId }],
        metadata,
        proration_behavior: "create_prorations",
      })

      return { subscriptionId: stripeSubscriptionId }
    },
  }
}
