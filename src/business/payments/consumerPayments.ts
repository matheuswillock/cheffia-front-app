import type {
  ConsumerPaymentMethod,
  ConsumerPaymentStatus,
} from "@/generated/prisma/client"

export type ConsumerPaymentRecord = {
  id: string
  tenantId: string
  restaurantId: string
  orderId: string
  tableSessionId: string
  provider: string
  method: ConsumerPaymentMethod
  status: ConsumerPaymentStatus
  amountCents: number
  currency: string
  applicationFeeCents: number
  stripePaymentIntentId: string | null
  stripeChargeId: string | null
  stripeTransferId: string | null
  idempotencyKey: string
  refundedCents: number
  disputeId: string | null
  disputeStatus: string | null
  createdAt: Date
}

export type OrderPaymentTarget = {
  id: string
  tenantId: string
  restaurantId: string
  sessionId: string
  totalCents: number
  currency: string
  status: string
  consumerPaymentsEnabled: boolean
  stripeAccountId: string | null
  stripeConnectStatus: string
}

export type ConsumerPaymentStripeClient = {
  paymentIntents: {
    create(
      params: {
        amount: number
        currency: string
        payment_method_types?: string[]
        automatic_payment_methods?: { enabled: boolean }
        application_fee_amount?: number
        transfer_data?: { destination: string }
        metadata: Record<string, string>
      },
      options?: { idempotencyKey?: string },
    ): Promise<{ id: string; client_secret: string | null; status: string }>
    retrieve(id: string): Promise<{ id: string; status: string; latest_charge?: string | null }>
  }
}

export type ConsumerPaymentRepository = {
  findOrderForPayment(
    orderId: string,
    sessionId: string,
    sessionTokenHash: string,
  ): Promise<OrderPaymentTarget | null>
  findByIdempotencyKey(
    tenantId: string,
    restaurantId: string,
    idempotencyKey: string,
  ): Promise<ConsumerPaymentRecord | null>
  createPayment(input: {
    tenantId: string
    restaurantId: string
    orderId: string
    tableSessionId: string
    method: ConsumerPaymentMethod
    status: ConsumerPaymentStatus
    amountCents: number
    currency: string
    applicationFeeCents: number
    stripePaymentIntentId: string | null
    idempotencyKey: string
    metadata: Record<string, unknown>
  }): Promise<ConsumerPaymentRecord>
  findByPaymentIntentId(paymentIntentId: string): Promise<ConsumerPaymentRecord | null>
  findByChargeId(chargeId: string): Promise<ConsumerPaymentRecord | null>
  recordEventIfNew(input: {
    tenantId: string
    restaurantId: string
    paymentId: string
    stripeEventId: string | null
    eventType: string
    amountCents: number
    payload: unknown
  }): Promise<boolean>
  updatePaymentStatus(
    paymentId: string,
    patch: {
      status?: ConsumerPaymentStatus
      stripeChargeId?: string | null
      stripeTransferId?: string | null
      refundedCents?: number
      disputeId?: string | null
      disputeStatus?: string | null
    },
  ): Promise<ConsumerPaymentRecord>
}

export class ConsumerPaymentError extends Error {
  constructor(
    public readonly code: string,
    public readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

export const PLATFORM_FEE_BPS = 250 // 2.5%

export function isConsumerCheckoutEnabled(
  restaurantEnabled: boolean,
  envFlag: string | undefined = process.env.NEXT_PUBLIC_ENABLE_CONSUMER_CHECKOUT,
): boolean {
  return envFlag === "true" && restaurantEnabled
}

export function canOrderEnterKds(
  requirePaymentBeforeKds: boolean,
  latestPaymentStatus: ConsumerPaymentStatus | null,
): boolean {
  if (!requirePaymentBeforeKds) return true
  return latestPaymentStatus === "succeeded"
}

export function computeApplicationFeeCents(
  amountCents: number,
  useConnectSplit: boolean,
): number {
  if (!useConnectSplit || amountCents <= 0) return 0
  return Math.round((amountCents * PLATFORM_FEE_BPS) / 10_000)
}

export function mapStripeIntentStatus(status: string): ConsumerPaymentStatus {
  switch (status) {
    case "succeeded":
      return "succeeded"
    case "requires_action":
    case "requires_confirmation":
    case "requires_payment_method":
      return "requires_action"
    case "canceled":
      return "cancelled"
    default:
      return "pending"
  }
}

export async function createConsumerPaymentIntent(
  input: {
    orderId: string
    sessionId: string
    sessionTokenHash: string
    method: ConsumerPaymentMethod
    idempotencyKey: string
    envFlag?: string
    mcc5813PixDirectFallback?: boolean
  },
  repository: ConsumerPaymentRepository,
  stripe: ConsumerPaymentStripeClient,
): Promise<{
  payment: ConsumerPaymentRecord
  clientSecret: string | null
  replayed: boolean
}> {
  if (!input.idempotencyKey.trim()) {
    throw new ConsumerPaymentError("IDEMPOTENCY_KEY_REQUIRED", 400, "Idempotency-Key obrigatório.")
  }

  const order = await repository.findOrderForPayment(
    input.orderId,
    input.sessionId,
    input.sessionTokenHash,
  )
  if (!order) {
    throw new ConsumerPaymentError("ORDER_NOT_FOUND", 404, "Pedido ou sessão não encontrado.")
  }

  if (!isConsumerCheckoutEnabled(order.consumerPaymentsEnabled, input.envFlag)) {
    throw new ConsumerPaymentError(
      "CONSUMER_PAYMENTS_DISABLED",
      403,
      "Pagamento digital na comanda está desabilitado para este restaurante.",
    )
  }

  if (order.status === "cancelled" || order.status === "rejected") {
    throw new ConsumerPaymentError(
      "ORDER_NOT_PAYABLE",
      409,
      "Pedido cancelado ou recusado não pode ser pago.",
    )
  }

  const existing = await repository.findByIdempotencyKey(
    order.tenantId,
    order.restaurantId,
    input.idempotencyKey,
  )
  if (existing) {
    if (existing.orderId !== order.id || existing.method !== input.method) {
      throw new ConsumerPaymentError(
        "IDEMPOTENCY_KEY_CONFLICT",
        409,
        "Idempotency-Key já utilizado com outro pedido ou método.",
      )
    }
    return { payment: existing, clientSecret: null, replayed: true }
  }

  if (input.method === "cash") {
    const payment = await repository.createPayment({
      tenantId: order.tenantId,
      restaurantId: order.restaurantId,
      orderId: order.id,
      tableSessionId: order.sessionId,
      method: "cash",
      status: "pending",
      amountCents: order.totalCents,
      currency: order.currency,
      applicationFeeCents: 0,
      stripePaymentIntentId: null,
      idempotencyKey: input.idempotencyKey,
      metadata: { mode: "cash_counter" },
    })
    return { payment, clientSecret: null, replayed: false }
  }

  const canConnectSplit =
    Boolean(order.stripeAccountId) &&
    order.stripeConnectStatus === "active" &&
    !(input.method === "pix" && input.mcc5813PixDirectFallback)

  const applicationFeeCents = computeApplicationFeeCents(order.totalCents, canConnectSplit)
  const paymentIntent = await stripe.paymentIntents.create(
    {
      amount: order.totalCents,
      currency: order.currency.toLowerCase(),
      ...(input.method === "pix"
        ? { payment_method_types: ["pix"] }
        : { automatic_payment_methods: { enabled: true } }),
      ...(canConnectSplit && order.stripeAccountId
        ? {
            application_fee_amount: applicationFeeCents,
            transfer_data: { destination: order.stripeAccountId },
          }
        : {}),
      metadata: {
        tenant_id: order.tenantId,
        restaurant_id: order.restaurantId,
        order_id: order.id,
        method: input.method,
      },
    },
    { idempotencyKey: `consumer_${order.tenantId}_${input.idempotencyKey}` },
  )

  const payment = await repository.createPayment({
    tenantId: order.tenantId,
    restaurantId: order.restaurantId,
    orderId: order.id,
    tableSessionId: order.sessionId,
    method: input.method,
    status: mapStripeIntentStatus(paymentIntent.status),
    amountCents: order.totalCents,
    currency: order.currency,
    applicationFeeCents,
    stripePaymentIntentId: paymentIntent.id,
    idempotencyKey: input.idempotencyKey,
    metadata: {
      connectSplit: canConnectSplit,
      mcc5813Fallback: Boolean(input.method === "pix" && input.mcc5813PixDirectFallback),
    },
  })

  return {
    payment,
    clientSecret: paymentIntent.client_secret,
    replayed: false,
  }
}

export async function handleConsumerPaymentWebhookEvent(
  event: {
    id: string
    type: string
    data: { object: Record<string, unknown> }
  },
  repository: ConsumerPaymentRepository,
): Promise<{ processed: boolean; reason?: string }> {
  const obj = event.data.object

  if (event.type === "payment_intent.succeeded" || event.type === "payment_intent.payment_failed") {
    const intentId = typeof obj.id === "string" ? obj.id : null
    if (!intentId) return { processed: false, reason: "MISSING_INTENT_ID" }
    const payment = await repository.findByPaymentIntentId(intentId)
    if (!payment) return { processed: false, reason: "PAYMENT_NOT_FOUND" }

    const isNew = await repository.recordEventIfNew({
      tenantId: payment.tenantId,
      restaurantId: payment.restaurantId,
      paymentId: payment.id,
      stripeEventId: event.id,
      eventType: event.type,
      amountCents: payment.amountCents,
      payload: obj,
    })
    if (!isNew) return { processed: false, reason: "DUPLICATE_EVENT" }

    const nextStatus: ConsumerPaymentStatus =
      event.type === "payment_intent.succeeded" ? "succeeded" : "failed"
    const chargeId = typeof obj.latest_charge === "string" ? obj.latest_charge : payment.stripeChargeId
    await repository.updatePaymentStatus(payment.id, {
      status: nextStatus,
      stripeChargeId: chargeId,
    })
    return { processed: true }
  }

  if (event.type === "charge.refunded") {
    const chargeId = typeof obj.id === "string" ? obj.id : null
    const intentId = typeof obj.payment_intent === "string" ? obj.payment_intent : null
    const payment =
      (intentId ? await repository.findByPaymentIntentId(intentId) : null) ??
      (chargeId ? await repository.findByChargeId(chargeId) : null)
    if (!payment) return { processed: false, reason: "PAYMENT_NOT_FOUND" }

    const refundedCents =
      typeof obj.amount_refunded === "number" ? obj.amount_refunded : payment.amountCents

    const isNew = await repository.recordEventIfNew({
      tenantId: payment.tenantId,
      restaurantId: payment.restaurantId,
      paymentId: payment.id,
      stripeEventId: event.id,
      eventType: event.type,
      amountCents: refundedCents,
      payload: obj,
    })
    if (!isNew) return { processed: false, reason: "DUPLICATE_EVENT" }

    await repository.updatePaymentStatus(payment.id, {
      status: refundedCents >= payment.amountCents ? "refunded" : payment.status,
      refundedCents,
    })
    return { processed: true }
  }

  if (event.type === "charge.dispute.created" || event.type === "charge.dispute.closed") {
    const chargeId = typeof obj.charge === "string" ? obj.charge : null
    const disputeId = typeof obj.id === "string" ? obj.id : null
    const disputeStatus = typeof obj.status === "string" ? obj.status : null
    const payment = chargeId ? await repository.findByChargeId(chargeId) : null
    if (!payment) return { processed: false, reason: "PAYMENT_NOT_FOUND" }

    const isNew = await repository.recordEventIfNew({
      tenantId: payment.tenantId,
      restaurantId: payment.restaurantId,
      paymentId: payment.id,
      stripeEventId: event.id,
      eventType: event.type,
      amountCents: typeof obj.amount === "number" ? obj.amount : payment.amountCents,
      payload: obj,
    })
    if (!isNew) return { processed: false, reason: "DUPLICATE_EVENT" }

    await repository.updatePaymentStatus(payment.id, {
      status:
        event.type === "charge.dispute.created"
          ? "disputed"
          : disputeStatus === "won"
            ? "succeeded"
            : "disputed",
      disputeId,
      disputeStatus,
    })
    return { processed: true }
  }

  return { processed: false, reason: "UNHANDLED_EVENT" }
}

export async function reconcileConsumerPayments(
  pendingPayments: ReadonlyArray<ConsumerPaymentRecord>,
  repository: ConsumerPaymentRepository,
  stripe: ConsumerPaymentStripeClient,
): Promise<{ checked: number; updated: number }> {
  let updated = 0
  for (const payment of pendingPayments) {
    if (!payment.stripePaymentIntentId) continue
    const intent = await stripe.paymentIntents.retrieve(payment.stripePaymentIntentId)
    const mapped = mapStripeIntentStatus(intent.status)
    if (mapped !== payment.status) {
      await repository.updatePaymentStatus(payment.id, {
        status: mapped,
        stripeChargeId: intent.latest_charge ?? payment.stripeChargeId,
      })
      updated += 1
    }
  }
  return { checked: pendingPayments.length, updated }
}
