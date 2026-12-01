import { requireRouteSession } from "@/server/auth/routeSession"
import { getPrismaClient } from "@/server/infra/prisma/client"
import { getRequestId, jsonWithRequestId } from "@/server/ordering/requestContext"
import { revokeTeamInvite, TeamInviteError } from "@/business/team/invites"
import { createTeamInviteRepository } from "@/server/team/teamRepository"

export const dynamic = "force-dynamic"

export async function POST(
  request: Request,
  context: { params: Promise<{ slug: string; inviteId: string }> },
) {
  const session = await requireRouteSession(request)
  if (!session.ok) return session.response

  const { slug, inviteId } = await context.params
  const db = getPrismaClient()
  const membership = await db.restaurantMembership.findFirst({
    where: {
      userId: session.user.id,
      status: "active",
      restaurant: { slug, isActive: true },
    },
    select: { tenantId: true, restaurantId: true, role: true },
  })

  if (!membership) {
    return jsonWithRequestId(request, { code: "FORBIDDEN" }, { status: 403 })
  }

  try {
    await revokeTeamInvite(
      {
        tenantId: membership.tenantId,
        restaurantId: membership.restaurantId,
        inviteId,
        actorUserId: session.user.id,
        actorRole: membership.role,
        requestId: getRequestId(request.headers),
      },
      createTeamInviteRepository(),
    )
    return jsonWithRequestId(request, { ok: true }, { status: 200 })
  } catch (error) {
    if (error instanceof TeamInviteError) {
      return jsonWithRequestId(request, { code: error.code }, { status: error.status })
    }
    console.error("[team/invites/revoke] failed:", error)
    return jsonWithRequestId(request, { code: "INVITE_UNAVAILABLE" }, { status: 503 })
  }
}
