import { requireRouteSession } from "@/server/auth/routeSession"
import { getPrismaClient } from "@/server/infra/prisma/client"
import { jsonWithRequestId } from "@/server/ordering/requestContext"
import { createConsumerPaymentRepository } from "@/server/payments/consumerPaymentRepository"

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

  const repo = createConsumerPaymentRepository(db)
  const [settings, payments] = await Promise.all([
    repo.getSettings(membership.tenantId, membership.restaurantId),
    repo.listPayments(membership.tenantId, membership.restaurantId),
  ])

  return jsonWithRequestId(request, { settings, payments }, { status: 200 })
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

  if (!membership || (membership.role !== "owner" && membership.role !== "manager")) {
    return jsonWithRequestId(request, { code: "FORBIDDEN" }, { status: 403 })
  }

  const payload = body as Record<string, unknown>
  const repo = createConsumerPaymentRepository(db)

  if (typeof payload.confirmCashPaymentId === "string") {
    const payment = await db.consumerPayment.findFirst({
      where: {
        id: payload.confirmCashPaymentId,
        tenantId: membership.tenantId,
        restaurantId: membership.restaurantId,
        method: "cash",
      },
    })
    if (!payment) {
      return jsonWithRequestId(request, { code: "PAYMENT_NOT_FOUND" }, { status: 404 })
    }
    const updated = await repo.updatePaymentStatus(payment.id, { status: "succeeded" })
    return jsonWithRequestId(request, { payment: updated }, { status: 200 })
  }

  const settings = await repo.updateSettings(membership.tenantId, membership.restaurantId, {
    consumerPaymentsEnabled:
      typeof payload.consumerPaymentsEnabled === "boolean"
        ? payload.consumerPaymentsEnabled
        : undefined,
    requirePaymentBeforeKds:
      typeof payload.requirePaymentBeforeKds === "boolean"
        ? payload.requirePaymentBeforeKds
        : undefined,
  })

  return jsonWithRequestId(request, { settings }, { status: 200 })
}
