import { describe, expect, mock, test } from "bun:test"

import {
  canOrderEnterKds,
  computeApplicationFeeCents,
  ConsumerPaymentError,
  createConsumerPaymentIntent,
  handleConsumerPaymentWebhookEvent,
  isConsumerCheckoutEnabled,
  reconcileConsumerPayments,
  type ConsumerPaymentRecord,
  type ConsumerPaymentRepository,
  type ConsumerPaymentStripeClient,
  type OrderPaymentTarget,
} from "@/business/payments/consumerPayments"

function makeFixture(overrides: Partial<OrderPaymentTarget> = {}) {
  const records = new Map<string, ConsumerPaymentRecord>()
  const events = new Set<string>()
  const target: OrderPaymentTarget = {
    id: "ord_1",
    tenantId: "t1",
    restaurantId: "r1",
    sessionId: "sess_1",
    totalCents: 10000,
    currency: "BRL",
    status: "pending",
    consumerPaymentsEnabled: true,
    stripeAccountId: "acct_rest_1",
    stripeConnectStatus: "active",
    ...overrides,
  }

  const repo: ConsumerPaymentRepository = {
    async findOrderForPayment() {
      return target
    },
    async findByIdempotencyKey(_t, _r, key) {
      return records.get(key) ?? null
    },
    async createPayment(input) {
      const rec: ConsumerPaymentRecord = {
        id: `pay_${records.size + 1}`,
        tenantId: input.tenantId,
        restaurantId: input.restaurantId,
        orderId: input.orderId,
        tableSessionId: input.tableSessionId,
        provider: "stripe",
        method: input.method,
        status: input.status,
        amountCents: input.amountCents,
        currency: input.currency,
        applicationFeeCents: input.applicationFeeCents,
        stripePaymentIntentId: input.stripePaymentIntentId,
        stripeChargeId: null,
        stripeTransferId: null,
        idempotencyKey: input.idempotencyKey,
        refundedCents: 0,
        disputeId: null,
        disputeStatus: null,
        createdAt: new Date("2026-12-23T15:00:00Z"),
      }
      records.set(input.idempotencyKey, rec)
      return rec
    },
    async findByPaymentIntentId(intentId) {
      return Array.from(records.values()).find((r) => r.stripePaymentIntentId === intentId) ?? null
    },
    async findByChargeId(chargeId) {
      return Array.from(records.values()).find((r) => r.stripeChargeId === chargeId) ?? null
    },
    async recordEventIfNew(input) {
      if (input.stripeEventId && events.has(input.stripeEventId)) return false
      if (input.stripeEventId) events.add(input.stripeEventId)
      return true
    },
    async updatePaymentStatus(paymentId, patch) {
      for (const [k, r] of records.entries()) {
        if (r.id === paymentId) {
          const updated = { ...r, ...patch }
          records.set(k, updated)
          return updated
        }
      }
      throw new Error("NOT_FOUND")
    },
  }

  const createMock = mock(async () => ({
    id: "pi_test_1",
    client_secret: "pi_test_1_secret",
    status: "requires_payment_method",
  }))
  const retrieveMock = mock(async () => ({
    id: "pi_test_1",
    status: "succeeded",
    latest_charge: "ch_test_1",
  }))
  const stripe: ConsumerPaymentStripeClient = {
    paymentIntents: { create: createMock, retrieve: retrieveMock },
  }

  return { repo, stripe, createMock, retrieveMock, records }
}

describe("M10 — Consumer Payments (Stripe Payment Element + Connect)", () => {
  test("requires both env flag and restaurant flag to enable consumer checkout", () => {
    expect(isConsumerCheckoutEnabled(true, undefined)).toBe(false)
    expect(isConsumerCheckoutEnabled(false, "true")).toBe(false)
    expect(isConsumerCheckoutEnabled(true, "true")).toBe(true)
  })

  test("blocks payment creation when feature flag is disabled", async () => {
    const { repo, stripe } = makeFixture({ consumerPaymentsEnabled: false })
    await expect(
      createConsumerPaymentIntent(
        {
          orderId: "ord_1",
          sessionId: "sess_1",
          sessionTokenHash: "h",
          method: "card",
          idempotencyKey: "k1",
          envFlag: "true",
        },
        repo,
        stripe,
      ),
    ).rejects.toMatchObject({ code: "CONSUMER_PAYMENTS_DISABLED", status: 403 })
  })

  test("creates idempotent Stripe Connect PaymentIntent and replays without duplicating", async () => {
    const { repo, stripe, createMock } = makeFixture()
    const first = await createConsumerPaymentIntent(
      {
        orderId: "ord_1",
        sessionId: "sess_1",
        sessionTokenHash: "h",
        method: "card",
        idempotencyKey: "idem-1",
        envFlag: "true",
      },
      repo,
      stripe,
    )
    expect(first.replayed).toBe(false)
    expect(first.clientSecret).toBe("pi_test_1_secret")
    expect(first.payment.applicationFeeCents).toBe(computeApplicationFeeCents(10000, true))
    expect(createMock).toHaveBeenCalledTimes(1)

    const replay = await createConsumerPaymentIntent(
      {
        orderId: "ord_1",
        sessionId: "sess_1",
        sessionTokenHash: "h",
        method: "card",
        idempotencyKey: "idem-1",
        envFlag: "true",
      },
      repo,
      stripe,
    )
    expect(replay.replayed).toBe(true)
    expect(replay.payment.id).toBe(first.payment.id)
    expect(createMock).toHaveBeenCalledTimes(1)

    await expect(
      createConsumerPaymentIntent(
        {
          orderId: "ord_1",
          sessionId: "sess_1",
          sessionTokenHash: "h",
          method: "pix",
          idempotencyKey: "idem-1",
          envFlag: "true",
        },
        repo,
        stripe,
      ),
    ).rejects.toBeInstanceOf(ConsumerPaymentError)
  })

  test("applies MCC 5813 PIX direct fallback without Connect split and supports cash", async () => {
    const { repo, stripe } = makeFixture()
    const pix = await createConsumerPaymentIntent(
      {
        orderId: "ord_1",
        sessionId: "sess_1",
        sessionTokenHash: "h",
        method: "pix",
        idempotencyKey: "idem-pix",
        envFlag: "true",
        mcc5813PixDirectFallback: true,
      },
      repo,
      stripe,
    )
    expect(pix.payment.applicationFeeCents).toBe(0)

    const cash = await createConsumerPaymentIntent(
      {
        orderId: "ord_1",
        sessionId: "sess_1",
        sessionTokenHash: "h",
        method: "cash",
        idempotencyKey: "idem-cash",
        envFlag: "true",
      },
      repo,
      stripe,
    )
    expect(cash.payment.status).toBe("pending")
    expect(cash.clientSecret).toBeNull()
  })

  test("handles webhook deduplication, refunds, disputes, KDS gate and reconciliation", async () => {
    const { repo, stripe, records } = makeFixture()
    await createConsumerPaymentIntent(
      {
        orderId: "ord_1",
        sessionId: "sess_1",
        sessionTokenHash: "h",
        method: "wallet",
        idempotencyKey: "idem-w",
        envFlag: "true",
      },
      repo,
      stripe,
    )

    expect(canOrderEnterKds(true, "requires_action")).toBe(false)

    const succeeded = await handleConsumerPaymentWebhookEvent(
      {
        id: "evt_1",
        type: "payment_intent.succeeded",
        data: { object: { id: "pi_test_1", latest_charge: "ch_1" } },
      },
      repo,
    )
    expect(succeeded).toEqual({ processed: true })
    expect(canOrderEnterKds(true, records.get("idem-w")!.status)).toBe(true)

    const dup = await handleConsumerPaymentWebhookEvent(
      {
        id: "evt_1",
        type: "payment_intent.succeeded",
        data: { object: { id: "pi_test_1", latest_charge: "ch_1" } },
      },
      repo,
    )
    expect(dup).toEqual({ processed: false, reason: "DUPLICATE_EVENT" })

    await handleConsumerPaymentWebhookEvent(
      {
        id: "evt_2",
        type: "charge.dispute.created",
        data: { object: { id: "dp_1", charge: "ch_1", status: "needs_response", amount: 10000 } },
      },
      repo,
    )
    expect(records.get("idem-w")!.status).toBe("disputed")

    await handleConsumerPaymentWebhookEvent(
      {
        id: "evt_3",
        type: "charge.refunded",
        data: { object: { id: "ch_1", payment_intent: "pi_test_1", amount_refunded: 10000 } },
      },
      repo,
    )
    expect(records.get("idem-w")!.status).toBe("refunded")

    const rec = await reconcileConsumerPayments(
      [{ ...records.get("idem-w")!, status: "pending" }],
      repo,
      stripe,
    )
    expect(rec).toEqual({ checked: 1, updated: 1 })
  })
})
