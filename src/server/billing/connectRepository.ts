import type { ConnectRepository } from "@/business/billing/createConnectAccount"
import { getPrismaClient } from "@/server/infra/prisma/client"
import { getStripeClient } from "@/server/infra/stripe/client"

export function createConnectRepository(): ConnectRepository {
  return {
    async findRestaurantConnect(tenantId, restaurantId) {
      const db = getPrismaClient()
      return db.restaurant.findUnique({
        where: { tenantId_id: { tenantId, id: restaurantId } },
        select: { stripeAccountId: true, stripeConnectStatus: true },
      })
    },

    async createExpressAccount({ tenantId, restaurantId, email }) {
      const stripe = getStripeClient()
      const account = await stripe.accounts.create({
        type: "express",
        country: "BR",
        email: email || undefined,
        metadata: { tenant_id: tenantId, restaurant_id: restaurantId },
      })
      return account.id
    },

    async saveStripeAccountId(tenantId, restaurantId, stripeAccountId) {
      const db = getPrismaClient()
      await db.restaurant.update({
        where: { tenantId_id: { tenantId, id: restaurantId } },
        data: { stripeAccountId, stripeConnectStatus: "pending" },
      })
    },

    async createAccountLink({ stripeAccountId, refreshUrl, returnUrl }) {
      const stripe = getStripeClient()
      const link = await stripe.accountLinks.create({
        account: stripeAccountId,
        refresh_url: refreshUrl,
        return_url: returnUrl,
        type: "account_onboarding",
      })
      return link.url
    },
  }
}
