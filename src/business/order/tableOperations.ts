import type { MembershipRole } from "@/generated/prisma/client"
import { createTableToken, hashTableToken } from "@/business/order/tableToken"
import { MAX_IDLE_TIMEOUT_MINUTES, MIN_IDLE_TIMEOUT_MINUTES } from "@/business/order/tableSession"

export type PublicMenuMode = "order" | "browse"
export type PrepMode = "ticket" | "item"
export type DeliveryMode = "kitchen" | "waiter"

export type RestaurantOperationSettings = {
  acceptingOrders: boolean
  publicMenuMode: PublicMenuMode
  sessionIdleTimeoutMinutes: number
  prepMode: PrepMode
  deliveryMode: DeliveryMode
}

export type TableOperationsRepository = {
  updateTableQrHash(
    tenantId: string,
    restaurantId: string,
    tableId: string,
    qrTokenHash: string,
  ): Promise<{ id: string; label: string } | null>
  updateTableState(
    tenantId: string,
    restaurantId: string,
    tableId: string,
    data: { isActive?: boolean; isArchived?: boolean },
  ): Promise<{ id: string; label: string; isActive: boolean; isArchived: boolean } | null>
  getOperationSettings(
    tenantId: string,
    restaurantId: string,
  ): Promise<RestaurantOperationSettings | null>
  saveOperationSettings(
    tenantId: string,
    restaurantId: string,
    data: Partial<RestaurantOperationSettings>,
  ): Promise<RestaurantOperationSettings>
}

export class TableOperationError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message)
    this.name = "TableOperationError"
  }
}

function assertManagerOrOwner(role: MembershipRole) {
  if (role !== "owner" && role !== "manager") {
    throw new TableOperationError(403, "FORBIDDEN", "Insufficient permissions for table/operation settings")
  }
}

export function assertOrderChannelOpen(settings: {
  acceptingOrders: boolean
  publicMenuMode: PublicMenuMode
}) {
  if (!settings.acceptingOrders) {
    throw new TableOperationError(403, "ORDERS_PAUSED", "Restaurant is not accepting orders right now")
  }
  if (settings.publicMenuMode === "browse") {
    throw new TableOperationError(403, "MENU_BROWSE_ONLY", "Menu is currently in browse-only mode")
  }
}

export async function rotateTableQrToken(
  input: {
    tenantId: string
    restaurantId: string
    tableId: string
    actorRole: MembershipRole
    signingSecret: string
  },
  repository: TableOperationsRepository,
) {
  assertManagerOrOwner(input.actorRole)
  if (!input.signingSecret) {
    throw new TableOperationError(500, "SIGNING_SECRET_MISSING", "QR signing secret is not configured")
  }

  const signedToken = createTableToken(input.tableId, input.signingSecret)
  const updated = await repository.updateTableQrHash(
    input.tenantId,
    input.restaurantId,
    input.tableId,
    hashTableToken(signedToken),
  )
  if (!updated) {
    throw new TableOperationError(404, "TABLE_NOT_FOUND", "Table not found")
  }

  return {
    tableId: updated.id,
    label: updated.label,
    signedToken,
  }
}

export async function updateTableStatus(
  input: {
    tenantId: string
    restaurantId: string
    tableId: string
    actorRole: MembershipRole
    isActive?: boolean
    isArchived?: boolean
  },
  repository: TableOperationsRepository,
) {
  assertManagerOrOwner(input.actorRole)
  const updated = await repository.updateTableState(
    input.tenantId,
    input.restaurantId,
    input.tableId,
    {
      isActive: input.isArchived ? false : input.isActive,
      isArchived: input.isArchived,
    },
  )
  if (!updated) {
    throw new TableOperationError(404, "TABLE_NOT_FOUND", "Table not found")
  }
  return updated
}

export async function updateRestaurantOperationSettings(
  input: {
    tenantId: string
    restaurantId: string
    actorRole: MembershipRole
  } & Partial<RestaurantOperationSettings>,
  repository: TableOperationsRepository,
): Promise<RestaurantOperationSettings> {
  assertManagerOrOwner(input.actorRole)

  if (
    input.sessionIdleTimeoutMinutes !== undefined &&
    (!Number.isInteger(input.sessionIdleTimeoutMinutes) ||
      input.sessionIdleTimeoutMinutes < MIN_IDLE_TIMEOUT_MINUTES ||
      input.sessionIdleTimeoutMinutes > MAX_IDLE_TIMEOUT_MINUTES)
  ) {
    throw new TableOperationError(
      400,
      "INVALID_IDLE_TIMEOUT",
      `Idle timeout must be between ${MIN_IDLE_TIMEOUT_MINUTES} and ${MAX_IDLE_TIMEOUT_MINUTES} minutes`,
    )
  }

  return repository.saveOperationSettings(input.tenantId, input.restaurantId, {
    acceptingOrders: input.acceptingOrders,
    publicMenuMode: input.publicMenuMode,
    sessionIdleTimeoutMinutes: input.sessionIdleTimeoutMinutes,
    prepMode: input.prepMode,
    deliveryMode: input.deliveryMode,
  })
}
