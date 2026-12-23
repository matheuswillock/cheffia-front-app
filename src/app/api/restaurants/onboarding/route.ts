import { requireRouteSession } from "@/server/auth/routeSession"
import { getRequestId, jsonWithRequestId } from "@/server/ordering/requestContext"
import { onboardRestaurant, OnboardingError } from "@/business/team/onboarding"
import { createOnboardingRepository } from "@/server/team/teamRepository"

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

  const { name, slug, cep, address, addressNumber, phoneNumber, ownerFullName, document } = body as Record<string, unknown>
  if (typeof name !== "string" || typeof slug !== "string") {
    return jsonWithRequestId(request, { code: "INVALID_ONBOARDING_PAYLOAD" }, { status: 400 })
  }

  try {
    const result = await onboardRestaurant(
      {
        userId: session.user.id,
        name,
        slug,
        cep: typeof cep === "string" ? cep : undefined,
        address: typeof address === "string" ? address : undefined,
        addressNumber: typeof addressNumber === "string" ? addressNumber : undefined,
        phoneNumber: typeof phoneNumber === "string" ? phoneNumber : undefined,
        ownerFullName: typeof ownerFullName === "string" ? ownerFullName : undefined,
        document: typeof document === "string" ? document : undefined,
        requestId: getRequestId(request.headers),
      },
      createOnboardingRepository(),
    )
    return jsonWithRequestId(request, result, { status: 201 })
  } catch (error) {
    if (error instanceof OnboardingError) {
      return jsonWithRequestId(request, { code: error.code, message: error.message }, { status: error.status })
    }
    console.error("[restaurants/onboarding] failed:", error)
    return jsonWithRequestId(request, { code: "ONBOARDING_UNAVAILABLE" }, { status: 503 })
  }
}
