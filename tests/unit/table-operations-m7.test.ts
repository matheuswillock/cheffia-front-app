import { describe, expect, mock, test } from "bun:test"
import {
  DEFAULT_IDLE_TIMEOUT_MINUTES,
  isSessionExpired,
  MAX_IDLE_TIMEOUT_MINUTES,
  resolveTableSession,
} from "@/business/order/tableSession"
import { createTableToken } from "@/business/order/tableToken"
import {
  assertOrderChannelOpen,
  rotateTableQrToken,
  TableOperationError,
  updateRestaurantOperationSettings,
  updateTableStatus,
  type TableOperationsRepository,
} from "@/business/order/tableOperations"

function makeOpsRepo(overrides: Partial<TableOperationsRepository> = {}): TableOperationsRepository {
  return {
    updateTableQrHash: mock(async () => ({ id: "table-1", label: "Mesa 1" })),
    updateTableState: mock(async (_t, _r, tableId, data) => ({
      id: tableId,
      label: "Mesa 1",
      isActive: data.isActive ?? true,
      isArchived: data.isArchived ?? false,
    })),
    getOperationSettings: mock(async () => ({
      acceptingOrders: true,
      publicMenuMode: "order" as const,
      sessionIdleTimeoutMinutes: 30,
      prepMode: "ticket" as const,
      deliveryMode: "kitchen" as const,
    })),
    saveOperationSettings: mock(async (_t, _r, data) => ({
      acceptingOrders: data.acceptingOrders ?? true,
      publicMenuMode: data.publicMenuMode ?? "order",
      sessionIdleTimeoutMinutes: data.sessionIdleTimeoutMinutes ?? 30,
      prepMode: data.prepMode ?? "ticket",
      deliveryMode: data.deliveryMode ?? "kitchen",
    })),
    ...overrides,
  }
}

describe("M7 — Table session 30m default / 2h max expiration & payment protection", () => {
  test("resolveTableSession defaults to 30 minutes and clamps to 120 minutes max", async () => {
    expect(DEFAULT_IDLE_TIMEOUT_MINUTES).toBe(30)
    expect(MAX_IDLE_TIMEOUT_MINUTES).toBe(120)

    const now = new Date("2026-12-01T15:00:00.000Z")
    const secret = "test-qr-secret-32-chars-minimum-ok"
    const tableId = "11111111-1111-4111-8111-111111111111"
    const token = createTableToken(tableId, secret)

    const sessionDefault = await resolveTableSession({
      token,
      signingSecret: secret,
      now,
      repository: {
        findActiveTable: async () => ({
          id: tableId,
          tenantId: "t1",
          restaurantId: "r1",
          label: "Mesa 1",
          restaurantSlug: "demo",
        }),
        createSession: async (input) => ({
          id: "sess-1",
          tenantId: input.tenantId,
          restaurantId: input.restaurantId,
          tableId: input.tableId,
          tableLabel: "Mesa 1",
          restaurantSlug: "demo",
          sessionTokenHash: input.tokenHash,
        }),
      },
    })
    expect(sessionDefault.expiresAt.toISOString()).toBe("2026-12-01T15:30:00.000Z")

    const sessionClamped = await resolveTableSession({
      token,
      signingSecret: secret,
      now,
      idleTimeoutMinutes: 600,
      repository: {
        findActiveTable: async () => ({
          id: tableId,
          tenantId: "t1",
          restaurantId: "r1",
          label: "Mesa 1",
          restaurantSlug: "demo",
        }),
        createSession: async (input) => ({
          id: "sess-2",
          tenantId: input.tenantId,
          restaurantId: input.restaurantId,
          tableId: input.tableId,
          tableLabel: "Mesa 1",
          restaurantSlug: "demo",
          sessionTokenHash: input.tokenHash,
        }),
      },
    })
    expect(sessionClamped.expiresAt.toISOString()).toBe("2026-12-01T17:00:00.000Z")
  })

  test("isSessionExpired respects controlled clock and protects active payments", () => {
    const expiresAt = new Date("2026-12-01T15:30:00.000Z")
    expect(isSessionExpired({ expiresAt }, new Date("2026-12-01T15:29:59.000Z"), false)).toBe(false)
    expect(isSessionExpired({ expiresAt }, new Date("2026-12-01T15:30:01.000Z"), false)).toBe(true)
    expect(isSessionExpired({ expiresAt }, new Date("2026-12-01T15:30:01.000Z"), true)).toBe(false)
  })
})

describe("M7 — QR rotation, table lifecycle and global order switch", () => {
  test("rotates QR token without revoking existing sessions", async () => {
    const repo = makeOpsRepo()
    const tableId = "11111111-1111-4111-8111-111111111111"
    const result = await rotateTableQrToken(
      {
        tenantId: "t1",
        restaurantId: "r1",
        tableId,
        actorRole: "manager",
        signingSecret: "secret-32-chars-minimum-ok-12345",
      },
      repo,
    )
    expect(result.tableId).toBe("table-1")
    expect(result.signedToken.length).toBeGreaterThan(20)
    expect(repo.updateTableQrHash).toHaveBeenCalledTimes(1)
  })

  test("blocks order channel when acceptingOrders is false or mode is browse", () => {
    expect(() =>
      assertOrderChannelOpen({ acceptingOrders: false, publicMenuMode: "order" }),
    ).toThrow(TableOperationError)

    expect(() =>
      assertOrderChannelOpen({ acceptingOrders: true, publicMenuMode: "browse" }),
    ).toThrow(TableOperationError)
  })

  test("updates operation settings and table active/archived state", async () => {
    const repo = makeOpsRepo()
    const settings = await updateRestaurantOperationSettings(
      {
        tenantId: "t1",
        restaurantId: "r1",
        actorRole: "owner",
        acceptingOrders: false,
        publicMenuMode: "browse",
        sessionIdleTimeoutMinutes: 60,
        prepMode: "item",
        deliveryMode: "waiter",
      },
      repo,
    )
    expect(settings.prepMode).toBe("item")
    expect(settings.deliveryMode).toBe("waiter")

    const table = await updateTableStatus(
      {
        tenantId: "t1",
        restaurantId: "r1",
        tableId: "table-1",
        actorRole: "owner",
        isArchived: true,
      },
      repo,
    )
    expect(table.isArchived).toBe(true)
  })
})
