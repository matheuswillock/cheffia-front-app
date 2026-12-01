import { requireRouteSession } from "@/server/auth/routeSession"
import { getPrismaClient } from "@/server/infra/prisma/client"
import { jsonWithRequestId } from "@/server/ordering/requestContext"
import { listRestaurantReservations, ReservationError } from "@/business/reservations/reservations"
import { createReservationRepository } from "@/server/reservations/reservationRepository"

export const dynamic = "force-dynamic"

export async function GET(
  request: Request,
  context: { params: Promise<{ slug: string }> },
) {
  const session = await requireRouteSession(request)
  if (!session.ok) return session.response

  const { slug } = await context.params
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
    const reservations = await listRestaurantReservations(
      membership.tenantId,
      membership.restaurantId,
      createReservationRepository(),
    )
    return jsonWithRequestId(request, { reservations }, { status: 200 })
  } catch (error) {
    if (error instanceof ReservationError) {
      return jsonWithRequestId(request, { code: error.code }, { status: error.status })
    }
    console.error("[restaurants/reservations] list failed:", error)
    return jsonWithRequestId(request, { code: "RESERVATIONS_UNAVAILABLE" }, { status: 503 })
  }
}
