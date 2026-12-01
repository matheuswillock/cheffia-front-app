import type { ReservationStatus } from "@/generated/prisma/client"
import type { ReservationRepository } from "@/business/reservations/reservations"
import { assertPlan } from "@/server/billing/planGate"
import { getPrismaClient } from "@/server/infra/prisma/client"

export function createReservationRepository(): ReservationRepository {
  return {
    async findRestaurantBySlug(slug) {
      const db = getPrismaClient()
      return db.restaurant.findFirst({
        where: { slug, isActive: true },
        select: { id: true, tenantId: true, slug: true, name: true, isActive: true },
      })
    },

    async assertProPlan(tenantId, restaurantId) {
      return assertPlan(tenantId, restaurantId, "pro")
    },

    async createReservation(input) {
      const db = getPrismaClient()
      return db.reservation.create({
        data: {
          tenantId: input.tenantId,
          restaurantId: input.restaurantId,
          customerName: input.customerName,
          customerPhone: input.customerPhone,
          customerEmail: input.customerEmail ?? null,
          partySize: input.partySize,
          reservedFor: input.reservedFor,
          notes: input.notes ?? null,
        },
      })
    },

    async listReservations(tenantId, restaurantId) {
      const db = getPrismaClient()
      return db.reservation.findMany({
        where: { tenantId, restaurantId },
        orderBy: { reservedFor: "asc" },
      })
    },

    async findReservationById(tenantId, restaurantId, reservationId) {
      const db = getPrismaClient()
      return db.reservation.findFirst({
        where: { id: reservationId, tenantId, restaurantId },
      })
    },

    async updateReservationStatus(tenantId, restaurantId, reservationId, status: ReservationStatus) {
      const db = getPrismaClient()
      await db.reservation.updateMany({
        where: { id: reservationId, tenantId, restaurantId },
        data: { status },
      })
      const updated = await db.reservation.findFirst({
        where: { id: reservationId, tenantId, restaurantId },
      })
      if (!updated) throw new Error("Reservation disappeared after update")
      return updated
    },
  }
}
