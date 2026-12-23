import {
  ConsumerPaymentError,
  createConsumerPaymentIntent,
  type ConsumerPaymentStripeClient,
} from "@/business/payments/consumerPayments"
import { getIdempotencyKey } from "@/business/order/orderContracts"
import { hashSessionToken } from "@/business/order/tableToken"
import type { ConsumerPaymentMethod } from "@/generated/prisma/client"
import { getPrismaClient } from "@/server/infra/prisma/client"
import { getStripeClient } from "@/server/infra/stripe/client"
import { jsonWithRequestId } from "@/server/ordering/requestContext"
import { createConsumerPaymentRepository } from "@/server/payments/consumerPaymentRepository"

export const dynamic = "force-dynamic"

const ALLOWED_METHODS = new Set<ConsumerPaymentMethod>(["card", "pix", "wallet", "cash"])

export async function POST(
  request: Request,
  context: { params: Promise<{ orderId: string }> },
) {
  const idempotencyKey = getIdempotencyKey(request.headers)
  const sessionId = request.headers.get("X-Table-Session-Id")
  const sessionToken = request.headers.get("X-Table-Session-Token")

  if (!idempotencyKey) {
    return jsonWithRequestId(request, { code: "IDEMPOTENCY_KEY_REQUIRED" }, { status: 400 })
  }
  if (!sessionId || !sessionToken) {
    return jsonWithRequestId(request, { code: "ORDER_SESSION_REQUIRED" }, { status: 401 })
  }

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return jsonWithRequestId(request, { code: "INVALID_JSON" }, { status: 400 })
  }

  const payload = body as Record<string, unknown>
  const method = payload.method as ConsumerPaymentMethod
  if (!ALLOWED_METHODS.has(method)) {
    return jsonWithRequestId(request, { code: "INVALID_PAYMENT_METHOD" }, { status: 400 })
  }

  const { orderId } = await context.params

  try {
    const result = await createConsumerPaymentIntent(
      {
        orderId,
        sessionId,
        sessionTokenHash: hashSessionToken(sessionToken),
        method,
        idempotencyKey,
        mcc5813PixDirectFallback: process.env.STRIPE_MCC5813_PIX_DIRECT === "true",
      },
      createConsumerPaymentRepository(getPrismaClient()),
      getStripeClient() as unknown as ConsumerPaymentStripeClient,
    )

    return jsonWithRequestId(
      request,
      {
        paymentId: result.payment.id,
        status: result.payment.status,
        method: result.payment.method,
        amountCents: result.payment.amountCents,
        clientSecret: result.clientSecret,
        replayed: result.replayed,
      },
      { status: result.replayed ? 200 : 201 },
    )
  } catch (error) {
    if (error instanceof ConsumerPaymentError) {
      return jsonWithRequestId(
        request,
        { code: error.code, message: error.message },
        { status: error.status },
      )
    }
    console.error("Consumer payment creation failed", error)
    return jsonWithRequestId(request, { code: "CONSUMER_PAYMENT_UNAVAILABLE" }, { status: 503 })
  }
}
