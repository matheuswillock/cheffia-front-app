import path from "node:path"
import type { MembershipRole } from "@/generated/prisma/client"

export const MENU_MEDIA_BUCKET = "cheffia-menu-media"

export class CatalogError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message)
    this.name = "CatalogError"
  }
}

export type CatalogCategoryRecord = {
  id: string
  name: string
  sortOrder: number
  isPublished: boolean
  isArchived: boolean
}

export type CatalogItemRecord = {
  id: string
  categoryId: string
  name: string
  description: string | null
  priceCents: number
  isPublished: boolean
  isAvailable: boolean
  isArchived: boolean
  imagePath: string | null
}

export type CatalogModifierGroupRecord = {
  id: string
  name: string
  minSelections: number
  maxSelections: number
  isActive: boolean
}

export type CatalogSnapshot = {
  categories: CatalogCategoryRecord[]
  items: CatalogItemRecord[]
  modifierGroups: CatalogModifierGroupRecord[]
}

export type CatalogRepository = {
  listCatalog(tenantId: string, restaurantId: string): Promise<CatalogSnapshot>
  createCategory(input: {
    tenantId: string
    restaurantId: string
    name: string
    sortOrder: number
    isPublished: boolean
  }): Promise<CatalogCategoryRecord>
  createItem(input: {
    tenantId: string
    restaurantId: string
    categoryId: string
    name: string
    description?: string | null
    priceCents: number
    isPublished: boolean
    imagePath?: string | null
  }): Promise<CatalogItemRecord>
  updateItemAvailability(
    tenantId: string,
    restaurantId: string,
    itemId: string,
    isAvailable: boolean,
  ): Promise<CatalogItemRecord | null>
  archiveItem(
    tenantId: string,
    restaurantId: string,
    itemId: string,
  ): Promise<CatalogItemRecord | null>
  createModifierGroup(input: {
    tenantId: string
    restaurantId: string
    name: string
    minSelections: number
    maxSelections: number
  }): Promise<CatalogModifierGroupRecord>
  appendCatalogOutboxEvent(input: {
    tenantId: string
    restaurantId: string
    aggregateId: string
    eventType: string
    payload: Record<string, unknown>
  }): Promise<void>
}

export function canReadCatalog(role: MembershipRole): boolean {
  return role === "owner" || role === "manager" || role === "kitchen" || role === "waiter"
}

export function canWriteCatalog(role: MembershipRole): boolean {
  return role === "owner" || role === "manager"
}

function assertCatalogWritePermission(role: MembershipRole) {
  if (!canWriteCatalog(role)) {
    throw new CatalogError(403, "FORBIDDEN", "Insufficient permissions to manage catalog")
  }
}

export function buildCatalogMediaPath(
  tenantId: string,
  restaurantId: string,
  filename: string,
): string {
  const baseName = path.basename(filename).replace(/[^A-Za-z0-9._-]/g, "_")
  const safeName = baseName && baseName !== "." && baseName !== ".." ? baseName : "media.bin"
  return `${tenantId}/${restaurantId}/${safeName}`
}

export async function createCatalogCategory(
  input: {
    tenantId: string
    restaurantId: string
    actorRole: MembershipRole
    name: string
    sortOrder?: number
    isPublished?: boolean
  },
  repository: CatalogRepository,
): Promise<CatalogCategoryRecord> {
  assertCatalogWritePermission(input.actorRole)
  const name = input.name.trim()
  if (name.length < 2 || name.length > 80) {
    throw new CatalogError(400, "INVALID_CATEGORY_NAME", "Category name is required")
  }

  const category = await repository.createCategory({
    tenantId: input.tenantId,
    restaurantId: input.restaurantId,
    name,
    sortOrder: input.sortOrder ?? 0,
    isPublished: input.isPublished ?? true,
  })

  await repository.appendCatalogOutboxEvent({
    tenantId: input.tenantId,
    restaurantId: input.restaurantId,
    aggregateId: category.id,
    eventType: "catalog.updated",
    payload: { kind: "category_created", categoryId: category.id },
  })

  return category
}

export async function createCatalogItem(
  input: {
    tenantId: string
    restaurantId: string
    actorRole: MembershipRole
    categoryId: string
    name: string
    description?: string | null
    priceCents: number
    isPublished?: boolean
    imagePath?: string | null
  },
  repository: CatalogRepository,
): Promise<CatalogItemRecord> {
  assertCatalogWritePermission(input.actorRole)
  const name = input.name.trim()
  if (name.length < 2 || name.length > 120) {
    throw new CatalogError(400, "INVALID_ITEM_NAME", "Item name is required")
  }
  if (!Number.isInteger(input.priceCents) || input.priceCents < 0) {
    throw new CatalogError(400, "INVALID_PRICE_CENTS", "Price must be a non-negative integer")
  }

  const item = await repository.createItem({
    tenantId: input.tenantId,
    restaurantId: input.restaurantId,
    categoryId: input.categoryId,
    name,
    description: input.description?.trim() || null,
    priceCents: input.priceCents,
    isPublished: input.isPublished ?? true,
    imagePath: input.imagePath ?? null,
  })

  await repository.appendCatalogOutboxEvent({
    tenantId: input.tenantId,
    restaurantId: input.restaurantId,
    aggregateId: item.id,
    eventType: "catalog.updated",
    payload: { kind: "item_created", itemId: item.id },
  })

  return item
}

export async function toggleItemAvailability(
  input: {
    tenantId: string
    restaurantId: string
    actorRole: MembershipRole
    itemId: string
    isAvailable: boolean
  },
  repository: CatalogRepository,
): Promise<CatalogItemRecord> {
  assertCatalogWritePermission(input.actorRole)
  const updated = await repository.updateItemAvailability(
    input.tenantId,
    input.restaurantId,
    input.itemId,
    input.isAvailable,
  )
  if (!updated) {
    throw new CatalogError(404, "ITEM_NOT_FOUND", "Menu item not found")
  }

  await repository.appendCatalogOutboxEvent({
    tenantId: input.tenantId,
    restaurantId: input.restaurantId,
    aggregateId: updated.id,
    eventType: "catalog.updated",
    payload: { kind: "item_availability_changed", itemId: updated.id, isAvailable: updated.isAvailable },
  })

  return updated
}

export async function archiveCatalogItem(
  input: {
    tenantId: string
    restaurantId: string
    actorRole: MembershipRole
    itemId: string
  },
  repository: CatalogRepository,
): Promise<CatalogItemRecord> {
  assertCatalogWritePermission(input.actorRole)
  const archived = await repository.archiveItem(input.tenantId, input.restaurantId, input.itemId)
  if (!archived) {
    throw new CatalogError(404, "ITEM_NOT_FOUND", "Menu item not found")
  }

  await repository.appendCatalogOutboxEvent({
    tenantId: input.tenantId,
    restaurantId: input.restaurantId,
    aggregateId: archived.id,
    eventType: "catalog.updated",
    payload: { kind: "item_archived", itemId: archived.id },
  })

  return archived
}

export async function createModifierGroup(
  input: {
    tenantId: string
    restaurantId: string
    actorRole: MembershipRole
    name: string
    minSelections: number
    maxSelections: number
  },
  repository: CatalogRepository,
): Promise<CatalogModifierGroupRecord> {
  assertCatalogWritePermission(input.actorRole)
  const name = input.name.trim()
  if (name.length < 2 || name.length > 80) {
    throw new CatalogError(400, "INVALID_MODIFIER_GROUP_NAME", "Modifier group name is required")
  }
  if (
    !Number.isInteger(input.minSelections) ||
    !Number.isInteger(input.maxSelections) ||
    input.minSelections < 0 ||
    input.maxSelections < 1 ||
    input.maxSelections < input.minSelections
  ) {
    throw new CatalogError(400, "INVALID_MODIFIER_BOUNDS", "Invalid min/max modifier bounds")
  }

  return repository.createModifierGroup({
    tenantId: input.tenantId,
    restaurantId: input.restaurantId,
    name,
    minSelections: input.minSelections,
    maxSelections: input.maxSelections,
  })
}
