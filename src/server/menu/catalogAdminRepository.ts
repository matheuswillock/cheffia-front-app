import type { Prisma } from "@/generated/prisma/client"
import type { CatalogRepository } from "@/business/menu/catalogAdmin"
import { getPrismaClient } from "@/server/infra/prisma/client"

export function createCatalogAdminRepository(): CatalogRepository {
  return {
    async listCatalog(tenantId, restaurantId) {
      const db = getPrismaClient()
      const [categories, items, modifierGroups] = await Promise.all([
        db.menuCategory.findMany({
          where: { tenantId, restaurantId, isArchived: false },
          orderBy: { sortOrder: "asc" },
          select: { id: true, name: true, sortOrder: true, isPublished: true, isArchived: true },
        }),
        db.menuItem.findMany({
          where: { tenantId, restaurantId, isArchived: false },
          orderBy: { sortOrder: "asc" },
          select: {
            id: true,
            categoryId: true,
            name: true,
            description: true,
            priceCents: true,
            isPublished: true,
            isAvailable: true,
            isArchived: true,
            imagePath: true,
          },
        }),
        db.modifierGroup.findMany({
          where: { tenantId, restaurantId, isActive: true },
          orderBy: { createdAt: "asc" },
          select: { id: true, name: true, minSelections: true, maxSelections: true, isActive: true },
        }),
      ])
      return { categories, items, modifierGroups }
    },

    async createCategory(input) {
      const db = getPrismaClient()
      return db.menuCategory.create({
        data: {
          tenantId: input.tenantId,
          restaurantId: input.restaurantId,
          name: input.name,
          sortOrder: input.sortOrder,
          isPublished: input.isPublished,
        },
        select: { id: true, name: true, sortOrder: true, isPublished: true, isArchived: true },
      })
    },

    async createItem(input) {
      const db = getPrismaClient()
      return db.menuItem.create({
        data: {
          tenantId: input.tenantId,
          restaurantId: input.restaurantId,
          categoryId: input.categoryId,
          name: input.name,
          description: input.description ?? null,
          priceCents: input.priceCents,
          isPublished: input.isPublished,
          imagePath: input.imagePath ?? null,
        },
        select: {
          id: true,
          categoryId: true,
          name: true,
          description: true,
          priceCents: true,
          isPublished: true,
          isAvailable: true,
          isArchived: true,
          imagePath: true,
        },
      })
    },

    async updateItemAvailability(tenantId, restaurantId, itemId, isAvailable) {
      const db = getPrismaClient()
      const res = await db.menuItem.updateMany({
        where: { id: itemId, tenantId, restaurantId, isArchived: false },
        data: { isAvailable },
      })
      if (res.count === 0) return null
      return db.menuItem.findFirst({
        where: { id: itemId, tenantId, restaurantId },
        select: {
          id: true,
          categoryId: true,
          name: true,
          description: true,
          priceCents: true,
          isPublished: true,
          isAvailable: true,
          isArchived: true,
          imagePath: true,
        },
      })
    },

    async archiveItem(tenantId, restaurantId, itemId) {
      const db = getPrismaClient()
      const res = await db.menuItem.updateMany({
        where: { id: itemId, tenantId, restaurantId, isArchived: false },
        data: { isArchived: true, isPublished: false, isAvailable: false, archivedAt: new Date() },
      })
      if (res.count === 0) return null
      return db.menuItem.findFirst({
        where: { id: itemId, tenantId, restaurantId },
        select: {
          id: true,
          categoryId: true,
          name: true,
          description: true,
          priceCents: true,
          isPublished: true,
          isAvailable: true,
          isArchived: true,
          imagePath: true,
        },
      })
    },

    async createModifierGroup(input) {
      const db = getPrismaClient()
      return db.modifierGroup.create({
        data: {
          tenantId: input.tenantId,
          restaurantId: input.restaurantId,
          name: input.name,
          minSelections: input.minSelections,
          maxSelections: input.maxSelections,
        },
        select: { id: true, name: true, minSelections: true, maxSelections: true, isActive: true },
      })
    },

    async appendCatalogOutboxEvent(input) {
      const db = getPrismaClient()
      await db.outboxEvent.create({
        data: {
          tenantId: input.tenantId,
          restaurantId: input.restaurantId,
          aggregateType: "catalog",
          aggregateId: input.aggregateId,
          eventType: input.eventType,
          payload: input.payload as Prisma.InputJsonValue,
        },
      })
    },
  }
}
