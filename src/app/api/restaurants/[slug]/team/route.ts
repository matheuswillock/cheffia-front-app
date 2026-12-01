import { requireRouteSession } from "@/server/auth/routeSession"
import { hasPermission } from "@/business/team/permissions"
import { getPrismaClient } from "@/server/infra/prisma/client"
import { jsonWithRequestId } from "@/server/ordering/requestContext"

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
      restaurant: { slug, isActive: true },
    },
    select: { tenantId: true, restaurantId: true, role: true },
  })

  if (!membership || !hasPermission(membership.role, "team:read")) {
    return jsonWithRequestId(request, { code: "FORBIDDEN" }, { status: 403 })
  }

  const [members, invites] = await Promise.all([
    db.restaurantMembership.findMany({
      where: { tenantId: membership.tenantId, restaurantId: membership.restaurantId },
      select: { id: true, userId: true, role: true, status: true, createdAt: true },
      orderBy: { createdAt: "asc" },
    }),
    db.restaurantInvite.findMany({
      where: { tenantId: membership.tenantId, restaurantId: membership.restaurantId },
      select: {
        id: true,
        email: true,
        role: true,
        status: true,
        expiresAt: true,
        createdAt: true,
      },
      orderBy: { createdAt: "desc" },
    }),
  ])

  return jsonWithRequestId(request, { members, invites }, { status: 200 })
}
