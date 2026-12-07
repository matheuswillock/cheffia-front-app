import { requireRouteSession } from "@/server/auth/routeSession"
import { getPrismaClient } from "@/server/infra/prisma/client"
import { jsonWithRequestId } from "@/server/ordering/requestContext"
import {
  archiveCatalogItem,
  CatalogError,
  toggleItemAvailability,
} from "@/business/menu/catalogAdmin"
import { createCatalogAdminRepository } from "@/server/menu/catalogAdminRepository"

export const dynamic = "force-dynamic"

export async function PATCH(
  request: Request,
  context: { params: Promise<{ slug: string; itemId: string }> },
) {
  const session = await requireRouteSession(request)
  if (!session.ok) return session.response

  const { slug, itemId } = await context.params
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
  const repo = createCatalogAdminRepository()

  try {
    if (payload.archive === true) {
      const item = await archiveCatalogItem(
        {
          tenantId: membership.tenantId,
          restaurantId: membership.restaurantId,
          actorRole: membership.role,
          itemId,
        },
        repo,
      )
      return jsonWithRequestId(request, { item }, { status: 200 })
    }

    if (typeof payload.isAvailable === "boolean") {
      const item = await toggleItemAvailability(
        {
          tenantId: membership.tenantId,
          restaurantId: membership.restaurantId,
          actorRole: membership.role,
          itemId,
          isAvailable: payload.isAvailable,
        },
        repo,
      )
      return jsonWithRequestId(request, { item }, { status: 200 })
    }

    return jsonWithRequestId(request, { code: "INVALID_ITEM_UPDATE" }, { status: 400 })
  } catch (error) {
    if (error instanceof CatalogError) {
      return jsonWithRequestId(request, { code: error.code }, { status: error.status })
    }
    console.error("[catalog/items] update failed:", error)
    return jsonWithRequestId(request, { code: "CATALOG_UNAVAILABLE" }, { status: 503 })
  }
}
