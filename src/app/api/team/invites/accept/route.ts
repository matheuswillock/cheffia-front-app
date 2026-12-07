import { requireRouteSession } from "@/server/auth/routeSession"
import { getRequestId, jsonWithRequestId } from "@/server/ordering/requestContext"
import { acceptTeamInvite, TeamInviteError } from "@/business/team/invites"
import { createTeamInviteRepository } from "@/server/team/teamRepository"

export const dynamic = "force-dynamic"

export async function POST(request: Request) {
  const session = await requireRouteSession(request)
  if (!session.ok) return session.response

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return jsonWithRequestId(request, { code: "INVALID_JSON" }, { status: 400 })
  }

  const { token } = body as Record<string, unknown>
  if (typeof token !== "string" || !token.trim()) {
    return jsonWithRequestId(request, { code: "TOKEN_REQUIRED" }, { status: 400 })
  }

  try {
    const invite = await acceptTeamInvite(
      {
        rawToken: token,
        userId: session.user.id,
        userEmail: session.user.email ?? "",
        requestId: getRequestId(request.headers),
      },
      createTeamInviteRepository(),
    )
    return jsonWithRequestId(request, { inviteId: invite.id, role: invite.role }, { status: 200 })
  } catch (error) {
    if (error instanceof TeamInviteError) {
      return jsonWithRequestId(request, { code: error.code, message: error.message }, { status: error.status })
    }
    console.error("[team/invites/accept] failed:", error)
    return jsonWithRequestId(request, { code: "INVITE_UNAVAILABLE" }, { status: 503 })
  }
}
