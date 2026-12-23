import { handleConsumerPaymentWebhookEvent } from "@/business/payments/consumerPayments"
import { getPrismaClient } from "@/server/infra/prisma/client"
import { getStripeClient } from "@/server/infra/stripe/client"
import { jsonWithRequestId } from "@/server/ordering/requestContext"
import { createConsumerPaymentRepository } from "@/server/payments/consumerPaymentRepository"

export const dynamic = "force-dynamic"

export async function POST(request: Request) {
  const secret =
    process.env.STRIPE_CONSUMER_WEBHOOK_SECRET || process.env.STRIPE_WEBHOOK_SECRET
  if (!secret) {
    return jsonWithRequestId(request, { code: "WEBHOOK_SECRET_NOT_SET" }, { status: 500 })
  }

  const signature = request.headers.get("stripe-signature")
  if (!signature) {
    return jsonWithRequestId(request, { code: "MISSING_STRIPE_SIGNATURE" }, { status: 400 })
  }

  const rawBody = await request.text()
  const stripe = getStripeClient()

  let event: { id: string; type: string; data: { object: Record<string, unknown> } }
  try {
    event = stripe.webhooks.constructEvent(rawBody, signature, secret) as unknown as {
      id: string
      type: string
      data: { object: Record<string, unknown> }
    }
  } catch {
    return jsonWithRequestId(request, { code: "INVALID_STRIPE_SIGNATURE" }, { status: 400 })
  }

  const result = await handleConsumerPaymentWebhookEvent(
    event,
    createConsumerPaymentRepository(getPrismaClient()),
  )

  return jsonWithRequestId(request, result, { status: 200 })
}
