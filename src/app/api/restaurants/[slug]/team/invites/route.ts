import type { MembershipRole } from "@/generated/prisma/client"
import { requireRouteSession } from "@/server/auth/routeSession"
import { getPrismaClient } from "@/server/infra/prisma/client"
import { getRequestId, jsonWithRequestId } from "@/server/ordering/requestContext"
import { createTeamInvite, TeamInviteError } from "@/business/team/invites"
import { createTeamInviteRepository } from "@/server/team/teamRepository"

export const dynamic = "force-dynamic"

const INVITABLE_ROLES = new Set<MembershipRole>(["manager", "kitchen", "waiter"])

export async function POST(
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

  const { email, role } = body as Record<string, unknown>
  if (typeof email !== "string" || typeof role !== "string" || !INVITABLE_ROLES.has(role as MembershipRole)) {
    return jsonWithRequestId(request, { code: "INVALID_INVITE_PAYLOAD" }, { status: 400 })
  }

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
    const result = await createTeamInvite(
      {
        tenantId: membership.tenantId,
        restaurantId: membership.restaurantId,
        actorUserId: session.user.id,
        actorRole: membership.role,
        email,
        role: role as MembershipRole,
        requestId: getRequestId(request.headers),
      },
      createTeamInviteRepository(),
    )
    return jsonWithRequestId(
      request,
      {
        invite: {
          id: result.invite.id,
          email: result.invite.email,
          role: result.invite.role,
          status: result.invite.status,
          expiresAt: result.invite.expiresAt,
        },
        inviteToken: result.rawToken,
      },
      { status: 201 },
    )
  } catch (error) {
    if (error instanceof TeamInviteError) {
      return jsonWithRequestId(request, { code: error.code, message: error.message }, { status: error.status })
    }
    console.error("[team/invites] create failed:", error)
    return jsonWithRequestId(request, { code: "INVITE_UNAVAILABLE" }, { status: 503 })
  }
}
