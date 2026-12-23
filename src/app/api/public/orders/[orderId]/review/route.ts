import { OrderReviewError, submitOrderReview } from "@/business/experience/orderReview"
import { hashSessionToken } from "@/business/order/tableToken"
import { createExperienceRepository } from "@/server/experience/experienceRepository"
import { getPrismaClient } from "@/server/infra/prisma/client"
import { jsonWithRequestId } from "@/server/ordering/requestContext"

export const dynamic = "force-dynamic"

export async function POST(
  request: Request,
  context: { params: Promise<{ orderId: string }> },
) {
  const sessionId = request.headers.get("X-Table-Session-Id")
  const sessionToken = request.headers.get("X-Table-Session-Token")
  if (!sessionId || !sessionToken) {
    return jsonWithRequestId(request, { code: "ORDER_SESSION_REQUIRED" }, { status: 401 })
  }

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return jsonWithRequestId(request, { code: "INVALID_JSON" }, { status: 400 })
  }

  const { orderId } = await context.params
  const payload = body as Record<string, unknown>
  const repo = createExperienceRepository(getPrismaClient())

  try {
    const result = await submitOrderReview(
      {
        orderId,
        sessionId,
        sessionTokenHash: hashSessionToken(sessionToken),
        rating: Number(payload.rating),
        tags: payload.tags,
        comment: payload.comment,
        source: typeof payload.source === "string" ? payload.source : undefined,
      },
      repo,
    )

    if (!result.alreadySubmitted) {
      await repo
        .insertEvent({
          tenantId: result.review.tenantId,
          restaurantId: result.review.restaurantId,
          tableSessionId: sessionId,
          eventName: "review_submitted",
          channel: result.review.source === "nfc" ? "nfc" : "qr",
          metadata: { rating: result.review.rating },
        })
        .catch(() => undefined)

      if (result.shouldPromptGoogleReview) {
        await repo
          .insertEvent({
            tenantId: result.review.tenantId,
            restaurantId: result.review.restaurantId,
            tableSessionId: sessionId,
            eventName: "google_review_prompted",
            channel: result.review.source === "nfc" ? "nfc" : "qr",
            metadata: { rating: result.review.rating },
          })
          .catch(() => undefined)
      }
    }

    return jsonWithRequestId(
      request,
      {
        review: {
          id: result.review.id,
          rating: result.review.rating,
          tags: result.review.tags,
          comment: result.review.comment,
        },
        alreadySubmitted: result.alreadySubmitted,
        shouldPromptGoogleReview: result.shouldPromptGoogleReview,
        googleReviewUrl: result.googleReviewUrl,
      },
      { status: result.alreadySubmitted ? 200 : 201 },
    )
  } catch (error) {
    if (error instanceof OrderReviewError) {
      return jsonWithRequestId(
        request,
        { code: error.code, message: error.message },
        { status: error.status },
      )
    }
    console.error("Order review submission failed", error)
    return jsonWithRequestId(request, { code: "ORDER_REVIEW_UNAVAILABLE" }, { status: 503 })
  }
}
