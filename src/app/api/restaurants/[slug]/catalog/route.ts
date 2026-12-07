import { requireRouteSession } from "@/server/auth/routeSession"
import { getPrismaClient } from "@/server/infra/prisma/client"
import { jsonWithRequestId } from "@/server/ordering/requestContext"
import {
  canReadCatalog,
  CatalogError,
  createCatalogCategory,
  createCatalogItem,
  createModifierGroup,
} from "@/business/menu/catalogAdmin"
import { createCatalogAdminRepository } from "@/server/menu/catalogAdminRepository"

export const dynamic = "force-dynamic"

async function resolveCatalogMembership(userId: string, slug: string) {
  const db = getPrismaClient()
  return db.restaurantMembership.findFirst({
    where: { userId, status: "active", restaurant: { slug, isActive: true } },
    select: { tenantId: true, restaurantId: true, role: true },
  })
}

export async function GET(
  request: Request,
  context: { params: Promise<{ slug: string }> },
) {
  const session = await requireRouteSession(request)
  if (!session.ok) return session.response

  const { slug } = await context.params
  const membership = await resolveCatalogMembership(session.user.id, slug)
  if (!membership || !canReadCatalog(membership.role)) {
    return jsonWithRequestId(request, { code: "FORBIDDEN" }, { status: 403 })
  }

  const catalog = await createCatalogAdminRepository().listCatalog(
    membership.tenantId,
    membership.restaurantId,
  )
  return jsonWithRequestId(request, catalog, { status: 200 })
}

export async function POST(
  request: Request,
  context: { params: Promise<{ slug: string }> },
) {
  const session = await requireRouteSession(request)
  if (!session.ok) return session.response

  const { slug } = await context.params
  const membership = await resolveCatalogMembership(session.user.id, slug)
  if (!membership) {
    return jsonWithRequestId(request, { code: "FORBIDDEN" }, { status: 403 })
  }

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return jsonWithRequestId(request, { code: "INVALID_JSON" }, { status: 400 })
  }

  const payload = body as Record<string, unknown>
  const repo = createCatalogAdminRepository()

  try {
    if (payload.kind === "category") {
      const category = await createCatalogCategory(
        {
          tenantId: membership.tenantId,
          restaurantId: membership.restaurantId,
          actorRole: membership.role,
          name: String(payload.name ?? ""),
          sortOrder: typeof payload.sortOrder === "number" ? payload.sortOrder : 0,
          isPublished: typeof payload.isPublished === "boolean" ? payload.isPublished : true,
        },
        repo,
      )
      return jsonWithRequestId(request, { category }, { status: 201 })
    }

    if (payload.kind === "item") {
      const item = await createCatalogItem(
        {
          tenantId: membership.tenantId,
          restaurantId: membership.restaurantId,
          actorRole: membership.role,
          categoryId: String(payload.categoryId ?? ""),
          name: String(payload.name ?? ""),
          description: typeof payload.description === "string" ? payload.description : null,
          priceCents: Number(payload.priceCents),
          isPublished: typeof payload.isPublished === "boolean" ? payload.isPublished : true,
          imagePath: typeof payload.imagePath === "string" ? payload.imagePath : null,
        },
        repo,
      )
      return jsonWithRequestId(request, { item }, { status: 201 })
    }

    if (payload.kind === "modifierGroup") {
      const modifierGroup = await createModifierGroup(
        {
          tenantId: membership.tenantId,
          restaurantId: membership.restaurantId,
          actorRole: membership.role,
          name: String(payload.name ?? ""),
          minSelections: Number(payload.minSelections ?? 0),
          maxSelections: Number(payload.maxSelections ?? 1),
        },
        repo,
      )
      return jsonWithRequestId(request, { modifierGroup }, { status: 201 })
    }

    return jsonWithRequestId(request, { code: "INVALID_CATALOG_KIND" }, { status: 400 })
  } catch (error) {
    if (error instanceof CatalogError) {
      return jsonWithRequestId(request, { code: error.code, message: error.message }, { status: error.status })
    }
    console.error("[catalog] create failed:", error)
    return jsonWithRequestId(request, { code: "CATALOG_UNAVAILABLE" }, { status: 503 })
  }
}
