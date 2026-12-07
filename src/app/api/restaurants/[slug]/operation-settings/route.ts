import { requireRouteSession } from "@/server/auth/routeSession"
import { getPrismaClient } from "@/server/infra/prisma/client"
import { jsonWithRequestId } from "@/server/ordering/requestContext"
import {
  type DeliveryMode,
  type PrepMode,
  type PublicMenuMode,
  TableOperationError,
  updateRestaurantOperationSettings,
} from "@/business/order/tableOperations"
import { createTableOperationsRepository } from "@/server/ordering/tableOperationsRepository"

export const dynamic = "force-dynamic"

const MENU_MODES = new Set<PublicMenuMode>(["order", "browse"])
const PREP_MODES = new Set<PrepMode>(["ticket", "item"])
const DELIVERY_MODES = new Set<DeliveryMode>(["kitchen", "waiter"])

export async function GET(
  request: Request,
  context: { params: Promise<{ slug: string }> },
) {
  const session = await requireRouteSession(request)
  if (!session.ok) return session.response

  const { slug } = await context.params
  const db = getPrismaClient()
  const membership = await db.restaurantMembership.findFirst({
    where: { userId: session.user.id, status: "active", restaurant: { slug, isActive: true } },
    select: { tenantId: true, restaurantId: true },
  })

  if (!membership) {
    return jsonWithRequestId(request, { code: "FORBIDDEN" }, { status: 403 })
  }

  const settings = await createTableOperationsRepository().getOperationSettings(
    membership.tenantId,
    membership.restaurantId,
  )
  return jsonWithRequestId(request, { settings }, { status: 200 })
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ slug: string }> },
) {
  const session = await requireRouteSession(request)
  if (!session.ok) return session.response

  const { slug } = await context.params
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return jsonWithRequestId(request, { code: "INVALID_JSON" }, { status: 400 })
  }

  const db = getPrismaClient()
  const membership = await db.restaurantMembership.findFirst({
    where: { userId: session.user.id, status: "active", restaurant: { slug, isActive: true } },
    select: { tenantId: true, restaurantId: true, role: true },
  })

  if (!membership) {
    return jsonWithRequestId(request, { code: "FORBIDDEN" }, { status: 403 })
  }

  const payload = body as Record<string, unknown>

  try {
    const settings = await updateRestaurantOperationSettings(
      {
        tenantId: membership.tenantId,
        restaurantId: membership.restaurantId,
        actorRole: membership.role,
        acceptingOrders:
          typeof payload.acceptingOrders === "boolean" ? payload.acceptingOrders : undefined,
        publicMenuMode:
          typeof payload.publicMenuMode === "string" &&
          MENU_MODES.has(payload.publicMenuMode as PublicMenuMode)
            ? (payload.publicMenuMode as PublicMenuMode)
            : undefined,
        sessionIdleTimeoutMinutes:
          typeof payload.sessionIdleTimeoutMinutes === "number"
            ? payload.sessionIdleTimeoutMinutes
            : undefined,
        prepMode:
          typeof payload.prepMode === "string" && PREP_MODES.has(payload.prepMode as PrepMode)
            ? (payload.prepMode as PrepMode)
            : undefined,
        deliveryMode:
          typeof payload.deliveryMode === "string" &&
          DELIVERY_MODES.has(payload.deliveryMode as DeliveryMode)
            ? (payload.deliveryMode as DeliveryMode)
            : undefined,
      },
      createTableOperationsRepository(),
    )
    return jsonWithRequestId(request, { settings }, { status: 200 })
  } catch (error) {
    if (error instanceof TableOperationError) {
      return jsonWithRequestId(request, { code: error.code }, { status: error.status })
    }
    console.error("[operation-settings] failed:", error)
    return jsonWithRequestId(request, { code: "OPERATION_SETTINGS_UNAVAILABLE" }, { status: 503 })
  }
}
