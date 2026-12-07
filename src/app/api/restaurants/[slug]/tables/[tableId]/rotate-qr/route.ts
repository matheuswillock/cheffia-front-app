import { requireRouteSession } from "@/server/auth/routeSession"
import { getPrismaClient } from "@/server/infra/prisma/client"
import { jsonWithRequestId } from "@/server/ordering/requestContext"
import { rotateTableQrToken, TableOperationError } from "@/business/order/tableOperations"
import { createTableOperationsRepository } from "@/server/ordering/tableOperationsRepository"

export const dynamic = "force-dynamic"

export async function POST(
  request: Request,
  context: { params: Promise<{ slug: string; tableId: string }> },
) {
  const session = await requireRouteSession(request)
  if (!session.ok) return session.response

  const { slug, tableId } = await context.params
  const db = getPrismaClient()
  const membership = await db.restaurantMembership.findFirst({
    where: { userId: session.user.id, status: "active", restaurant: { slug, isActive: true } },
    select: { tenantId: true, restaurantId: true, role: true },
  })

  if (!membership) {
    return jsonWithRequestId(request, { code: "FORBIDDEN" }, { status: 403 })
  }

  try {
    const result = await rotateTableQrToken(
      {
        tenantId: membership.tenantId,
        restaurantId: membership.restaurantId,
        tableId,
        actorRole: membership.role,
        signingSecret: process.env.TABLE_QR_SIGNING_SECRET ?? "",
      },
      createTableOperationsRepository(),
    )
    return jsonWithRequestId(request, result, { status: 200 })
  } catch (error) {
    if (error instanceof TableOperationError) {
      return jsonWithRequestId(request, { code: error.code }, { status: error.status })
    }
    console.error("[tables/rotate-qr] failed:", error)
    return jsonWithRequestId(request, { code: "TABLE_OPERATION_UNAVAILABLE" }, { status: 503 })
  }
}
