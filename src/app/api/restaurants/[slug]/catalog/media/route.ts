import { requireRouteSession } from "@/server/auth/routeSession"
import { getPrismaClient } from "@/server/infra/prisma/client"
import { jsonWithRequestId } from "@/server/ordering/requestContext"
import { buildCatalogMediaPath, canWriteCatalog, MENU_MEDIA_BUCKET } from "@/business/menu/catalogAdmin"
import { createClient } from "@/utils/supabase/server"

export const dynamic = "force-dynamic"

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

  const { filename } = body as Record<string, unknown>
  if (typeof filename !== "string" || !filename.trim()) {
    return jsonWithRequestId(request, { code: "FILENAME_REQUIRED" }, { status: 400 })
  }

  const db = getPrismaClient()
  const membership = await db.restaurantMembership.findFirst({
    where: { userId: session.user.id, status: "active", restaurant: { slug, isActive: true } },
    select: { tenantId: true, restaurantId: true, role: true },
  })

  if (!membership || !canWriteCatalog(membership.role)) {
    return jsonWithRequestId(request, { code: "FORBIDDEN" }, { status: 403 })
  }

  const objectPath = buildCatalogMediaPath(membership.tenantId, membership.restaurantId, filename)
  const supabase = await createClient()
  const { data, error } = await supabase.storage
    .from(MENU_MEDIA_BUCKET)
    .createSignedUploadUrl(objectPath)

  if (error || !data) {
    return jsonWithRequestId(request, { code: "STORAGE_UPLOAD_UNAVAILABLE" }, { status: 503 })
  }

  return jsonWithRequestId(
    request,
    { bucket: MENU_MEDIA_BUCKET, path: objectPath, signedUrl: data.signedUrl, token: data.token },
    { status: 201 },
  )
}
