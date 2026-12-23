import { JourneyEventError, recordJourneyEvent } from "@/business/experience/journeyEvents"
import { createExperienceRepository } from "@/server/experience/experienceRepository"
import { getPrismaClient } from "@/server/infra/prisma/client"
import { jsonWithRequestId } from "@/server/ordering/requestContext"

export const dynamic = "force-dynamic"

export async function POST(
  request: Request,
  context: { params: Promise<{ slug: string }> },
) {
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return jsonWithRequestId(request, { code: "INVALID_JSON" }, { status: 400 })
  }

  const { slug } = await context.params
  const payload = body as Record<string, unknown>

  try {
    const result = await recordJourneyEvent(
      {
        restaurantSlug: slug,
        tableSessionId:
          typeof payload.tableSessionId === "string" ? payload.tableSessionId : null,
        eventName: typeof payload.eventName === "string" ? payload.eventName : "",
        channel: typeof payload.channel === "string" ? payload.channel : "qr",
        metadata:
          payload.metadata && typeof payload.metadata === "object"
            ? (payload.metadata as Record<string, unknown>)
            : null,
      },
      createExperienceRepository(getPrismaClient()),
    )

    return jsonWithRequestId(request, { id: result.id }, { status: 201 })
  } catch (error) {
    if (error instanceof JourneyEventError) {
      return jsonWithRequestId(
        request,
        { code: error.code, message: error.message },
        { status: error.status },
      )
    }
    console.error("Journey event recording failed", error)
    return jsonWithRequestId(request, { code: "JOURNEY_EVENT_UNAVAILABLE" }, { status: 503 })
  }
}
