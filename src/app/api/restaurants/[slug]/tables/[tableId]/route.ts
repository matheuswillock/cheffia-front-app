import { requireRouteSession } from "@/server/auth/routeSession"
import { getPrismaClient } from "@/server/infra/prisma/client"
import { jsonWithRequestId } from "@/server/ordering/requestContext"
import { TableOperationError, updateTableStatus } from "@/business/order/tableOperations"
import { createTableOperationsRepository } from "@/server/ordering/tableOperationsRepository"

export const dynamic = "force-dynamic"

export async function PATCH(
  request: Request,
  context: { params: Promise<{ slug: string; tableId: string }> },
) {
  const session = await requireRouteSession(request)
  if (!session.ok) return session.response

  const { slug, tableId } = await context.params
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

  const { isActive, isArchived } = body as Record<string, unknown>

  try {
    const table = await updateTableStatus(
      {
        tenantId: membership.tenantId,
        restaurantId: membership.restaurantId,
        tableId,
        actorRole: membership.role,
        isActive: typeof isActive === "boolean" ? isActive : undefined,
        isArchived: typeof isArchived === "boolean" ? isArchived : undefined,
      },
      createTableOperationsRepository(),
    )
    return jsonWithRequestId(request, { table }, { status: 200 })
  } catch (error) {
    if (error instanceof TableOperationError) {
      return jsonWithRequestId(request, { code: error.code }, { status: error.status })
    }
    console.error("[tables/patch] failed:", error)
    return jsonWithRequestId(request, { code: "TABLE_OPERATION_UNAVAILABLE" }, { status: 503 })
  }
}
