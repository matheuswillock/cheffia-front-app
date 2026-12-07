import { requireMfaAal2 } from "@/server/auth/routeSession"
import { jsonWithRequestId } from "@/server/ordering/requestContext"
import { createConnectAccount, ConnectAccountError } from "@/business/billing/createConnectAccount"
import { createConnectRepository } from "@/server/billing/connectRepository"
import { getPrismaClient } from "@/server/infra/prisma/client"

export const dynamic = "force-dynamic"

export async function POST(request: Request) {
  const session = await requireMfaAal2(request)
  if (!session.ok) return session.response

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return jsonWithRequestId(request, { code: "INVALID_JSON" }, { status: 400 })
  }

  const { restaurantId, tenantId } = body as Record<string, unknown>
  if (typeof restaurantId !== "string" || !restaurantId) {
    return jsonWithRequestId(request, { code: "RESTAURANT_ID_REQUIRED" }, { status: 400 })
  }
  if (typeof tenantId !== "string" || !tenantId) {
    return jsonWithRequestId(request, { code: "TENANT_ID_REQUIRED" }, { status: 400 })
  }

  const db = getPrismaClient()
  const membership = await db.restaurantMembership.findFirst({
    where: {
      tenantId,
      restaurantId,
      userId: session.user.id,
      status: "active",
      role: "owner",
    },
    select: { role: true },
  })

  if (!membership) {
    return jsonWithRequestId(request, { code: "FORBIDDEN" }, { status: 403 })
  }

  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000"

  try {
    const result = await createConnectAccount(
      {
        tenantId,
        restaurantId,
        ownerEmail: session.user.email ?? "",
        refreshUrl: `${appUrl}/restaurant/subscription?connect=refresh`,
        returnUrl: `${appUrl}/restaurant/subscription?connect=return`,
      },
      createConnectRepository(),
    )
    return jsonWithRequestId(request, result, { status: 200 })
  } catch (error) {
    if (error instanceof ConnectAccountError && error.code === "RESTAURANT_NOT_FOUND") {
      return jsonWithRequestId(request, { code: error.code }, { status: 404 })
    }
    console.error("[stripe/connect] failed:", error)
    return jsonWithRequestId(request, { code: "STRIPE_CONNECT_UNAVAILABLE" }, { status: 503 })
  }
}
