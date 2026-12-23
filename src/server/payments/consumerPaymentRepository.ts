import type {
  ConsumerPaymentRecord,
  ConsumerPaymentRepository,
} from "@/business/payments/consumerPayments"
import type { Prisma } from "@/generated/prisma/client"
import { getPrismaClient } from "@/server/infra/prisma/client"

export function createConsumerPaymentRepository(db = getPrismaClient()): ConsumerPaymentRepository & {
  listPayments(tenantId: string, restaurantId: string, limit?: number): Promise<ConsumerPaymentRecord[]>
  getSettings(tenantId: string, restaurantId: string): Promise<{
    consumerPaymentsEnabled: boolean
    requirePaymentBeforeKds: boolean
  }>
  updateSettings(
    tenantId: string,
    restaurantId: string,
    patch: { consumerPaymentsEnabled?: boolean; requirePaymentBeforeKds?: boolean },
  ): Promise<{ consumerPaymentsEnabled: boolean; requirePaymentBeforeKds: boolean }>
} {
  return {
    async findOrderForPayment(orderId, sessionId, sessionTokenHash) {
      const order = await db.order.findFirst({
        where: {
          id: orderId,
          sessionId,
          session: {
            tokenHash: sessionTokenHash,
            status: "active",
          },
        },
        select: {
          id: true,
          tenantId: true,
          restaurantId: true,
          sessionId: true,
          totalCents: true,
          currency: true,
          status: true,
          restaurant: {
            select: {
              consumerPaymentsEnabled: true,
              stripeAccountId: true,
              stripeConnectStatus: true,
            },
          },
        },
      })
      if (!order) return null
      return {
        id: order.id,
        tenantId: order.tenantId,
        restaurantId: order.restaurantId,
        sessionId: order.sessionId,
        totalCents: order.totalCents,
        currency: order.currency,
        status: order.status,
        consumerPaymentsEnabled: order.restaurant.consumerPaymentsEnabled,
        stripeAccountId: order.restaurant.stripeAccountId,
        stripeConnectStatus: order.restaurant.stripeConnectStatus,
      }
    },

    async findByIdempotencyKey(tenantId, restaurantId, idempotencyKey) {
      return db.consumerPayment.findUnique({
        where: {
          tenantId_restaurantId_idempotencyKey: {
            tenantId,
            restaurantId,
            idempotencyKey,
          },
        },
      })
    },

    async createPayment(input) {
      return db.consumerPayment.create({
        data: {
          tenantId: input.tenantId,
          restaurantId: input.restaurantId,
          orderId: input.orderId,
          tableSessionId: input.tableSessionId,
          method: input.method,
          status: input.status,
          amountCents: input.amountCents,
          currency: input.currency,
          applicationFeeCents: input.applicationFeeCents,
          stripePaymentIntentId: input.stripePaymentIntentId,
          idempotencyKey: input.idempotencyKey,
          metadata: input.metadata as Prisma.InputJsonValue,
        },
      })
    },

    async findByPaymentIntentId(paymentIntentId) {
      return db.consumerPayment.findUnique({
        where: { stripePaymentIntentId: paymentIntentId },
      })
    },

    async findByChargeId(chargeId) {
      return db.consumerPayment.findFirst({
        where: { stripeChargeId: chargeId },
      })
    },

    async recordEventIfNew(input) {
      if (input.stripeEventId) {
        const existing = await db.consumerPaymentEvent.findUnique({
          where: { stripeEventId: input.stripeEventId },
          select: { id: true },
        })
        if (existing) return false
      }
      await db.consumerPaymentEvent.create({
        data: {
          tenantId: input.tenantId,
          restaurantId: input.restaurantId,
          paymentId: input.paymentId,
          stripeEventId: input.stripeEventId,
          eventType: input.eventType,
          amountCents: input.amountCents,
          payload: (input.payload ?? null) as Prisma.InputJsonValue,
        },
      })
      return true
    },

    async updatePaymentStatus(paymentId, patch) {
      return db.consumerPayment.update({
        where: { id: paymentId },
        data: patch,
      })
    },

    async listPayments(tenantId, restaurantId, limit = 50) {
      return db.consumerPayment.findMany({
        where: { tenantId, restaurantId },
        orderBy: { createdAt: "desc" },
        take: limit,
      })
    },

    async getSettings(tenantId, restaurantId) {
      return db.restaurant.findFirstOrThrow({
        where: { id: restaurantId, tenantId },
        select: {
          consumerPaymentsEnabled: true,
          requirePaymentBeforeKds: true,
        },
      })
    },

    async updateSettings(tenantId, restaurantId, patch) {
      return db.restaurant.update({
        where: { tenantId_id: { tenantId, id: restaurantId } },
        data: patch,
        select: {
          consumerPaymentsEnabled: true,
          requirePaymentBeforeKds: true,
        },
      })
    },
  }
}
