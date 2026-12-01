import type {
  DeliveryMode,
  PrepMode,
  PublicMenuMode,
  RestaurantOperationSettings,
  TableOperationsRepository,
} from "@/business/order/tableOperations"
import { getPrismaClient } from "@/server/infra/prisma/client"

export function createTableOperationsRepository(): TableOperationsRepository {
  return {
    async updateTableQrHash(tenantId, restaurantId, tableId, qrTokenHash) {
      const db = getPrismaClient()
      const res = await db.restaurantTable.updateMany({
        where: { id: tableId, tenantId, restaurantId, isArchived: false },
        data: { qrTokenHash },
      })
      if (res.count === 0) return null
      return db.restaurantTable.findFirst({
        where: { id: tableId, tenantId, restaurantId },
        select: { id: true, label: true },
      })
    },

    async updateTableState(tenantId, restaurantId, tableId, data) {
      const db = getPrismaClient()
      const res = await db.restaurantTable.updateMany({
        where: { id: tableId, tenantId, restaurantId },
        data: {
          ...(data.isActive !== undefined ? { isActive: data.isActive } : {}),
          ...(data.isArchived !== undefined
            ? { isArchived: data.isArchived, archivedAt: data.isArchived ? new Date() : null }
            : {}),
        },
      })
      if (res.count === 0) return null
      return db.restaurantTable.findFirst({
        where: { id: tableId, tenantId, restaurantId },
        select: { id: true, label: true, isActive: true, isArchived: true },
      })
    },

    async getOperationSettings(tenantId, restaurantId) {
      const db = getPrismaClient()
      const row = await db.restaurant.findUnique({
        where: { tenantId_id: { tenantId, id: restaurantId } },
        select: {
          acceptingOrders: true,
          publicMenuMode: true,
          sessionIdleTimeoutMinutes: true,
          prepMode: true,
          deliveryMode: true,
        },
      })
      if (!row) return null
      return {
        acceptingOrders: row.acceptingOrders,
        publicMenuMode: row.publicMenuMode as PublicMenuMode,
        sessionIdleTimeoutMinutes: row.sessionIdleTimeoutMinutes,
        prepMode: row.prepMode as PrepMode,
        deliveryMode: row.deliveryMode as DeliveryMode,
      }
    },

    async saveOperationSettings(tenantId, restaurantId, data): Promise<RestaurantOperationSettings> {
      const db = getPrismaClient()
      const row = await db.restaurant.update({
        where: { tenantId_id: { tenantId, id: restaurantId } },
        data: {
          ...(data.acceptingOrders !== undefined ? { acceptingOrders: data.acceptingOrders } : {}),
          ...(data.publicMenuMode !== undefined ? { publicMenuMode: data.publicMenuMode } : {}),
          ...(data.sessionIdleTimeoutMinutes !== undefined
            ? { sessionIdleTimeoutMinutes: data.sessionIdleTimeoutMinutes }
            : {}),
          ...(data.prepMode !== undefined ? { prepMode: data.prepMode } : {}),
          ...(data.deliveryMode !== undefined ? { deliveryMode: data.deliveryMode } : {}),
        },
        select: {
          acceptingOrders: true,
          publicMenuMode: true,
          sessionIdleTimeoutMinutes: true,
          prepMode: true,
          deliveryMode: true,
        },
      })
      return {
        acceptingOrders: row.acceptingOrders,
        publicMenuMode: row.publicMenuMode as PublicMenuMode,
        sessionIdleTimeoutMinutes: row.sessionIdleTimeoutMinutes,
        prepMode: row.prepMode as PrepMode,
        deliveryMode: row.deliveryMode as DeliveryMode,
      }
    },
  }
}
