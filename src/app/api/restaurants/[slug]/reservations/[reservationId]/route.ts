import type { ReservationStatus } from "@/generated/prisma/client"
import { requireRouteSession } from "@/server/auth/routeSession"
import { getPrismaClient } from "@/server/infra/prisma/client"
import { jsonWithRequestId } from "@/server/ordering/requestContext"
import { transitionReservationStatus, ReservationError } from "@/business/reservations/reservations"
import { createReservationRepository } from "@/server/reservations/reservationRepository"

export const dynamic = "force-dynamic"

const VALID_STATUSES = new Set<ReservationStatus>([
  "confirmed",
  "cancelled",
  "seated",
  "no_show",
])

export async function PATCH(
  request: Request,
  context: { params: Promise<{ slug: string; reservationId: string }> },
) {
  const session = await requireRouteSession(request)
  if (!session.ok) return session.response

  const { slug, reservationId } = await context.params
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return jsonWithRequestId(request, { code: "INVALID_JSON" }, { status: 400 })
  }

  const { status } = body as Record<string, unknown>
  if (typeof status !== "string" || !VALID_STATUSES.has(status as ReservationStatus)) {
    return jsonWithRequestId(request, { code: "INVALID_STATUS" }, { status: 400 })
  }

  const db = getPrismaClient()
  const membership = await db.restaurantMembership.findFirst({
    where: {
      userId: session.user.id,
      status: "active",
      role: { in: ["owner", "manager", "waiter"] },
      restaurant: { slug, isActive: true },
    },
    select: { tenantId: true, restaurantId: true },
  })

  if (!membership) {
    return jsonWithRequestId(request, { code: "FORBIDDEN" }, { status: 403 })
  }

  try {
    const reservation = await transitionReservationStatus(
      {
        tenantId: membership.tenantId,
        restaurantId: membership.restaurantId,
        reservationId,
        nextStatus: status as ReservationStatus,
      },
      createReservationRepository(),
    )
    return jsonWithRequestId(request, { reservation }, { status: 200 })
  } catch (error) {
    if (error instanceof ReservationError) {
      return jsonWithRequestId(request, { code: error.code }, { status: error.status })
    }
    console.error("[restaurants/reservations] update failed:", error)
    return jsonWithRequestId(request, { code: "RESERVATIONS_UNAVAILABLE" }, { status: 503 })
  }
}
