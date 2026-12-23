import type { BrandHubConfig, BrandHubRepository } from "@/business/experience/brandHub"
import type { JourneyEventRepository } from "@/business/experience/journeyEvents"
import type { OrderReviewRecord, OrderReviewRepository } from "@/business/experience/orderReview"
import type { Prisma } from "@/generated/prisma/client"
import { getPrismaClient } from "@/server/infra/prisma/client"

export function createExperienceRepository(db = getPrismaClient()): BrandHubRepository &
  OrderReviewRepository &
  JourneyEventRepository & {
    listReviews(tenantId: string, restaurantId: string, limit?: number): Promise<OrderReviewRecord[]>
    countJourneyFunnel(
      tenantId: string,
      restaurantId: string,
    ): Promise<Record<string, number>>
  } {
  return {
    async getBrandHub(tenantId, restaurantId) {
      const row = await db.restaurant.findFirstOrThrow({
        where: { id: restaurantId, tenantId },
        select: {
          tagline: true,
          logoPath: true,
          coverPath: true,
          googleReviewUrl: true,
          wifiSsid: true,
          wifiPassword: true,
          visualMenuEnabled: true,
        },
      })
      return row
    },

    async updateBrandHub(tenantId, restaurantId, patch) {
      const updated = await db.restaurant.update({
        where: { tenantId_id: { tenantId, id: restaurantId } },
        data: patch,
        select: {
          tagline: true,
          logoPath: true,
          coverPath: true,
          googleReviewUrl: true,
          wifiSsid: true,
          wifiPassword: true,
          visualMenuEnabled: true,
        },
      })
      return updated satisfies BrandHubConfig
    },

    async findOrderForReview(orderId, sessionId, sessionTokenHash) {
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
          status: true,
          restaurant: { select: { googleReviewUrl: true } },
        },
      })
      if (!order) return null
      return {
        id: order.id,
        tenantId: order.tenantId,
        restaurantId: order.restaurantId,
        sessionId: order.sessionId,
        status: order.status,
        googleReviewUrl: order.restaurant.googleReviewUrl,
      }
    },

    async findReviewByOrderId(tenantId, restaurantId, orderId) {
      return db.orderReview.findUnique({
        where: { tenantId_restaurantId_orderId: { tenantId, restaurantId, orderId } },
      })
    },

    async createReview(input) {
      return db.orderReview.create({
        data: {
          tenantId: input.tenantId,
          restaurantId: input.restaurantId,
          orderId: input.orderId,
          tableSessionId: input.tableSessionId,
          rating: input.rating,
          tags: input.tags,
          comment: input.comment,
          source: input.source,
          googlePromptedAt: input.googlePromptedAt,
        },
      })
    },

    async markGoogleClicked(tenantId, restaurantId, orderId, at) {
      await db.orderReview.updateMany({
        where: { tenantId, restaurantId, orderId, googleClickedAt: null },
        data: { googleClickedAt: at },
      })
    },

    async findRestaurantBySlug(slug) {
      const restaurant = await db.restaurant.findFirst({
        where: { slug, isActive: true },
        select: { id: true, tenantId: true },
      })
      if (!restaurant) return null
      return { tenantId: restaurant.tenantId, restaurantId: restaurant.id }
    },

    async insertEvent(input) {
      return db.journeyEvent.create({
        data: {
          tenantId: input.tenantId,
          restaurantId: input.restaurantId,
          tableSessionId: input.tableSessionId,
          eventName: input.eventName,
          channel: input.channel,
          metadata: input.metadata as Prisma.InputJsonValue,
        },
        select: { id: true },
      })
    },

    async listReviews(tenantId, restaurantId, limit = 50) {
      return db.orderReview.findMany({
        where: { tenantId, restaurantId },
        orderBy: { createdAt: "desc" },
        take: limit,
      })
    },

    async countJourneyFunnel(tenantId, restaurantId) {
      const rows = await db.journeyEvent.groupBy({
        by: ["eventName"],
        where: { tenantId, restaurantId },
        _count: { _all: true },
      })
      const counts: Record<string, number> = {}
      for (const row of rows) {
        counts[row.eventName] = row._count._all
      }
      return counts
    },
  }
}
