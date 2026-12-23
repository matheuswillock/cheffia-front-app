import {
  createMenuImportJob,
  MenuImporterError,
  processMenuImportJob,
} from "@/business/importer/menuImporter"
import { getIdempotencyKey } from "@/business/order/orderContracts"
import type { MenuImportSourceType } from "@/generated/prisma/client"
import { requireRouteSession } from "@/server/auth/routeSession"
import { createMenuImporterRepository } from "@/server/importer/menuImporterRepository"
import { getPrismaClient } from "@/server/infra/prisma/client"
import { jsonWithRequestId } from "@/server/ordering/requestContext"

export const dynamic = "force-dynamic"

const SOURCE_TYPES = new Set<MenuImportSourceType>(["csv", "excel", "url"])

export async function GET(
  request: Request,
  context: { params: Promise<{ slug: string }> },
) {
  const session = await requireRouteSession(request)
  if (!session.ok) return session.response

  const { slug } = await context.params
  const db = getPrismaClient()
  const membership = await db.restaurantMembership.findFirst({
    where: { userId: session.user.id, status: "active", restaurant: { slug, isActive: true } },
    select: { tenantId: true, restaurantId: true },
  })
  if (!membership) {
    return jsonWithRequestId(request, { code: "FORBIDDEN" }, { status: 403 })
  }

  const jobs = await createMenuImporterRepository(db).listJobs(
    membership.tenantId,
    membership.restaurantId,
  )
  return jsonWithRequestId(request, { jobs }, { status: 200 })
}

export async function POST(
  request: Request,
  context: { params: Promise<{ slug: string }> },
) {
  const session = await requireRouteSession(request)
  if (!session.ok) return session.response

  const idempotencyKey = getIdempotencyKey(request.headers)
  if (!idempotencyKey) {
    return jsonWithRequestId(request, { code: "IDEMPOTENCY_KEY_REQUIRED" }, { status: 400 })
  }

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return jsonWithRequestId(request, { code: "INVALID_JSON" }, { status: 400 })
  }

  const { slug } = await context.params
  const db = getPrismaClient()
  const membership = await db.restaurantMembership.findFirst({
    where: { userId: session.user.id, status: "active", restaurant: { slug, isActive: true } },
    select: { tenantId: true, restaurantId: true, role: true },
  })
  if (!membership) {
    return jsonWithRequestId(request, { code: "FORBIDDEN" }, { status: 403 })
  }

  const payload = body as Record<string, unknown>
  const sourceType = payload.sourceType as MenuImportSourceType
  if (!SOURCE_TYPES.has(sourceType)) {
    return jsonWithRequestId(request, { code: "INVALID_SOURCE_TYPE" }, { status: 400 })
  }

  const repo = createMenuImporterRepository(db)

  try {
    const created = await createMenuImportJob(
      {
        tenantId: membership.tenantId,
        restaurantId: membership.restaurantId,
        actorUserId: session.user.id,
        actorRole: membership.role,
        sourceType,
        sourceRef: typeof payload.sourceRef === "string" ? payload.sourceRef : null,
        rawPayload: typeof payload.rawPayload === "string" ? payload.rawPayload : null,
        idempotencyKey,
      },
      repo,
      repo,
    )

    const job =
      !created.replayed && created.job.status === "queued"
        ? await processMenuImportJob(
            membership.tenantId,
            membership.restaurantId,
            created.job.id,
            repo,
          )
        : created.job

    return jsonWithRequestId(
      request,
      { job, replayed: created.replayed },
      { status: created.replayed ? 200 : 201 },
    )
  } catch (error) {
    if (error instanceof MenuImporterError) {
      return jsonWithRequestId(
        request,
        { code: error.code, message: error.message },
        { status: error.status },
      )
    }
    console.error("Menu import creation failed", error)
    return jsonWithRequestId(request, { code: "MENU_IMPORT_FAILED" }, { status: 500 })
  }
}
