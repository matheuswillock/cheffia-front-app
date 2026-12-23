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

  const { orderId } = await context.params
  const repo = createExperienceRepository(getPrismaClient())
  const order = await repo.findOrderForReview(orderId, sessionId, hashSessionToken(sessionToken))
  if (!order) {
    return jsonWithRequestId(request, { code: "ORDER_NOT_FOUND" }, { status: 404 })
  }

  await repo.markGoogleClicked(order.tenantId, order.restaurantId, order.id, new Date())
  await repo
    .insertEvent({
      tenantId: order.tenantId,
      restaurantId: order.restaurantId,
      tableSessionId: sessionId,
      eventName: "google_review_clicked",
      channel: "qr",
      metadata: {},
    })
    .catch(() => undefined)

  return jsonWithRequestId(request, { recorded: true }, { status: 200 })
}
