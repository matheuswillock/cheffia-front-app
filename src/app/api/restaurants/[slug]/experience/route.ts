import { BrandHubError, updateBrandHubSettings } from "@/business/experience/brandHub"
import { summarizeOrderReviews } from "@/business/experience/orderReview"
import { requireRouteSession } from "@/server/auth/routeSession"
import { createExperienceRepository } from "@/server/experience/experienceRepository"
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
    where: { userId: session.user.id, status: "active", restaurant: { slug, isActive: true } },
    select: { tenantId: true, restaurantId: true },
  })

  if (!membership) {
    return jsonWithRequestId(request, { code: "FORBIDDEN" }, { status: 403 })
  }

  const repo = createExperienceRepository(db)
  const [brandHub, reviews, journeyFunnel] = await Promise.all([
    repo.getBrandHub(membership.tenantId, membership.restaurantId),
    repo.listReviews(membership.tenantId, membership.restaurantId),
    repo.countJourneyFunnel(membership.tenantId, membership.restaurantId),
  ])

  return jsonWithRequestId(
    request,
    {
      brandHub,
      reviewSummary: summarizeOrderReviews(reviews),
      recentReviews: reviews.slice(0, 20),
      journeyFunnel,
    },
    { status: 200 },
  )
}

export async function PATCH(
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

  const db = getPrismaClient()
  const membership = await db.restaurantMembership.findFirst({
    where: { userId: session.user.id, status: "active", restaurant: { slug, isActive: true } },
    select: { tenantId: true, restaurantId: true, role: true },
  })

  if (!membership) {
    return jsonWithRequestId(request, { code: "FORBIDDEN" }, { status: 403 })
  }

  const payload = body as Record<string, unknown>

  try {
    const brandHub = await updateBrandHubSettings(
      {
        tenantId: membership.tenantId,
        restaurantId: membership.restaurantId,
        actorRole: membership.role,
        tagline: payload.tagline as string | null | undefined,
        logoPath: payload.logoPath as string | null | undefined,
        coverPath: payload.coverPath as string | null | undefined,
        googleReviewUrl: payload.googleReviewUrl as string | null | undefined,
        wifiSsid: payload.wifiSsid as string | null | undefined,
        wifiPassword: payload.wifiPassword as string | null | undefined,
        visualMenuEnabled:
          typeof payload.visualMenuEnabled === "boolean" ? payload.visualMenuEnabled : undefined,
      },
      createExperienceRepository(db),
    )

    return jsonWithRequestId(request, { brandHub }, { status: 200 })
  } catch (error) {
    if (error instanceof BrandHubError) {
      return jsonWithRequestId(request, { code: error.code, message: error.message }, { status: error.status })
    }
    console.error("Failed to update brand hub settings", error)
    return jsonWithRequestId(request, { code: "EXPERIENCE_UPDATE_FAILED" }, { status: 500 })
  }
}
