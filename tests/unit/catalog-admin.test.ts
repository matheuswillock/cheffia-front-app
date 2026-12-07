import { describe, expect, mock, test } from "bun:test"
import {
  archiveCatalogItem,
  buildCatalogMediaPath,
  CatalogError,
  createCatalogCategory,
  createCatalogItem,
  createModifierGroup,
  toggleItemAvailability,
  type CatalogRepository,
} from "@/business/menu/catalogAdmin"

function makeRepo(overrides: Partial<CatalogRepository> = {}): CatalogRepository {
  return {
    listCatalog: mock(async () => ({ categories: [], items: [], modifierGroups: [] })),
    createCategory: mock(async (input) => ({
      id: "cat-1",
      name: input.name,
      sortOrder: input.sortOrder,
      isPublished: input.isPublished,
      isArchived: false,
    })),
    createItem: mock(async (input) => ({
      id: "item-1",
      categoryId: input.categoryId,
      name: input.name,
      description: input.description ?? null,
      priceCents: input.priceCents,
      isPublished: input.isPublished,
      isAvailable: true,
      isArchived: false,
      imagePath: input.imagePath ?? null,
    })),
    updateItemAvailability: mock(async (_t, _r, itemId, isAvailable) => ({
      id: itemId,
      categoryId: "cat-1",
      name: "X-Burger",
      description: null,
      priceCents: 3200,
      isPublished: true,
      isAvailable,
      isArchived: false,
      imagePath: null,
    })),
    archiveItem: mock(async (_t, _r, itemId) => ({
      id: itemId,
      categoryId: "cat-1",
      name: "X-Burger",
      description: null,
      priceCents: 3200,
      isPublished: false,
      isAvailable: false,
      isArchived: true,
      imagePath: null,
    })),
    createModifierGroup: mock(async (input) => ({
      id: "mg-1",
      name: input.name,
      minSelections: input.minSelections,
      maxSelections: input.maxSelections,
      isActive: true,
    })),
    appendCatalogOutboxEvent: mock(async () => {}),
    ...overrides,
  }
}

describe("M6 — Catalog admin, modifier rules, Outbox & Storage namespace", () => {
  test("forbids kitchen/waiter from mutating catalog", async () => {
    const repo = makeRepo()
    await expect(
      createCatalogCategory(
        { tenantId: "t1", restaurantId: "r1", actorRole: "kitchen", name: "Lanches" },
        repo,
      ),
    ).rejects.toMatchObject({ status: 403, code: "FORBIDDEN" })
  })

  test("creates category and item, emitting catalog.updated outbox event", async () => {
    const repo = makeRepo()
    const cat = await createCatalogCategory(
      { tenantId: "t1", restaurantId: "r1", actorRole: "owner", name: "Lanches", isPublished: true },
      repo,
    )
    expect(cat.name).toBe("Lanches")

    const item = await createCatalogItem(
      {
        tenantId: "t1",
        restaurantId: "r1",
        actorRole: "manager",
        categoryId: "cat-1",
        name: "X-Burger",
        priceCents: 3200,
        isPublished: true,
      },
      repo,
    )
    expect(item.priceCents).toBe(3200)
    expect(repo.appendCatalogOutboxEvent).toHaveBeenCalledTimes(2)
  })

  test("toggles availability and soft-archives item without deleting history", async () => {
    const repo = makeRepo()
    const unavailable = await toggleItemAvailability(
      { tenantId: "t1", restaurantId: "r1", actorRole: "manager", itemId: "item-1", isAvailable: false },
      repo,
    )
    expect(unavailable.isAvailable).toBe(false)

    const archived = await archiveCatalogItem(
      { tenantId: "t1", restaurantId: "r1", actorRole: "owner", itemId: "item-1" },
      repo,
    )
    expect(archived.isArchived).toBe(true)
    expect(archived.isPublished).toBe(false)
  })

  test("validates modifier group min/max rules", async () => {
    const repo = makeRepo()
    await expect(
      createModifierGroup(
        {
          tenantId: "t1",
          restaurantId: "r1",
          actorRole: "owner",
          name: "Adicionais",
          minSelections: 2,
          maxSelections: 1,
        },
        repo,
      ),
    ).rejects.toThrow(CatalogError)

    const group = await createModifierGroup(
      {
        tenantId: "t1",
        restaurantId: "r1",
        actorRole: "owner",
        name: "Ponto da carne",
        minSelections: 1,
        maxSelections: 1,
      },
      repo,
    )
    expect(group.minSelections).toBe(1)
  })

  test("builds tenant/restaurant scoped Storage path safely", () => {
    expect(buildCatalogMediaPath("t-uuid", "r-uuid", "../burger foto!.png")).toBe(
      "t-uuid/r-uuid/burger_foto_.png",
    )
  })
})
