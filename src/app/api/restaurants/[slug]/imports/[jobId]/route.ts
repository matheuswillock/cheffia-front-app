import {
  approveMenuImportJob,
  type DraftMenuItem,
  MenuImporterError,
} from "@/business/importer/menuImporter"
import { requireRouteSession } from "@/server/auth/routeSession"
import { createMenuImporterRepository } from "@/server/importer/menuImporterRepository"
import { getPrismaClient } from "@/server/infra/prisma/client"
import { jsonWithRequestId } from "@/server/ordering/requestContext"

export const dynamic = "force-dynamic"

export async function PATCH(
  request: Request,
  context: { params: Promise<{ slug: string; jobId: string }> },
) {
  const session = await requireRouteSession(request)
  if (!session.ok) return session.response

  const { slug, jobId } = await context.params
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
  if (!membership || (membership.role !== "owner" && membership.role !== "manager")) {
    return jsonWithRequestId(request, { code: "FORBIDDEN" }, { status: 403 })
  }

  const repo = createMenuImporterRepository(db)
  const existing = await repo.findJobById(membership.tenantId, membership.restaurantId, jobId)
  if (!existing) {
    return jsonWithRequestId(request, { code: "IMPORT_JOB_NOT_FOUND" }, { status: 404 })
  }
  if (existing.status === "approved") {
    return jsonWithRequestId(request, { code: "IMPORT_ALREADY_APPROVED" }, { status: 409 })
  }

  const payload = body as { draftItems?: DraftMenuItem[] }
  if (!Array.isArray(payload.draftItems)) {
    return jsonWithRequestId(request, { code: "INVALID_DRAFT_ITEMS" }, { status: 400 })
  }

  const job = await repo.updateJobDraft({
    jobId: existing.id,
    status: "draft_ready",
    draftItems: payload.draftItems,
    warnings: existing.warnings,
  })
  return jsonWithRequestId(request, { job }, { status: 200 })
}

export async function POST(
  request: Request,
  context: { params: Promise<{ slug: string; jobId: string }> },
) {
  const session = await requireRouteSession(request)
  if (!session.ok) return session.response

  const { slug, jobId } = await context.params
  const db = getPrismaClient()
  const membership = await db.restaurantMembership.findFirst({
    where: { userId: session.user.id, status: "active", restaurant: { slug, isActive: true } },
    select: { tenantId: true, restaurantId: true, role: true },
  })
  if (!membership) {
    return jsonWithRequestId(request, { code: "FORBIDDEN" }, { status: 403 })
  }

  try {
    const result = await approveMenuImportJob(
      {
        tenantId: membership.tenantId,
        restaurantId: membership.restaurantId,
        jobId,
        actorUserId: session.user.id,
        actorRole: membership.role,
      },
      createMenuImporterRepository(db),
    )

    return jsonWithRequestId(request, result, { status: 200 })
  } catch (error) {
    if (error instanceof MenuImporterError) {
      return jsonWithRequestId(
        request,
        { code: error.code, message: error.message },
        { status: error.status },
      )
    }
    console.error("Menu import approval failed", error)
    return jsonWithRequestId(request, { code: "MENU_IMPORT_APPROVAL_FAILED" }, { status: 500 })
  }
}
