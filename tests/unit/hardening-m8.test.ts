import { existsSync } from "node:fs"
import { resolve } from "node:path"
import { describe, expect, mock, test } from "bun:test"
import {
  transitionOrderForStaff,
  type OrderTransitionRepository,
} from "@/business/order/transitionOrder"
import type { OrderStatus } from "@/business/order/orderState"

const queryRawMock = mock(async () => [{ "?column?": 1 }])
const groupByMock = mock(async () => [
  { status: "pending", _count: { _all: 2 }, _sum: { retryCount: 1 } },
  { status: "failed", _count: { _all: 1 }, _sum: { retryCount: 10 } },
])
const findFirstMock = mock(async () => ({ createdAt: new Date(Date.now() - 15_000) }))

mock.module("@/server/infra/prisma/client", () => ({
  getPrismaClient: () => ({
    $queryRaw: queryRawMock,
    outboxEvent: {
      groupBy: groupByMock,
      findFirst: findFirstMock,
    },
  }),
}))

const { GET: getHealth } = await import("@/app/api/health/route")

describe("M8 — Hardening, observability and concurrency load", () => {
  test("removes legacy useWebSocket hook and keeps consumer checkout flag disabled by default", () => {
    expect(existsSync(resolve(process.cwd(), "src/hooks/useWebSocket.ts"))).toBe(false)
    expect(process.env.NEXT_PUBLIC_ENABLE_CONSUMER_CHECKOUT).not.toBe("true")
  })

  test("exposes latencyMs, outbox counts and totalRetries on /api/health", async () => {
    const res = await getHealth(
      new Request("https://cheffia.app/api/health", { headers: { "X-Request-Id": "req-health-1" } }),
    )
    expect(res.status).toBe(200)
    expect(res.headers.get("X-Request-Id")).toBe("req-health-1")
    const body = await res.json()
    expect(body.status).toBe("ok")
    expect(typeof body.latencyMs).toBe("number")
    expect(body.outbox).toMatchObject({
      pending: 2,
      processing: 0,
      failed: 1,
      totalRetries: 11,
    })
  })

  test("returns 503 degraded with latencyMs when database fails", async () => {
    queryRawMock.mockRejectedValueOnce(new Error("db down"))
    const res = await getHealth(new Request("https://cheffia.app/api/health"))
    expect(res.status).toBe(503)
    const body = await res.json()
    expect(body.status).toBe("degraded")
    expect(body.dependencies.database).toBe("error")
    expect(typeof body.latencyMs).toBe("number")
  })

  test("handles 20 concurrent KDS transitions with optimistic locking (exactly 1 wins)", async () => {
    let currentVersion = 1
    let currentStatus: OrderStatus = "pending"

    const repository: OrderTransitionRepository = {
      async transaction(callback) {
        return callback({
          async findAuthorizedOrder() {
            return {
              tenantId: "t1",
              restaurantId: "r1",
              status: currentStatus,
              role: "kitchen",
              version: currentVersion,
            }
          },
          async updateStatus(input) {
            if (currentStatus !== input.expectedStatus) {
              return null
            }
            currentStatus = input.nextStatus
            currentVersion += 1
            return currentVersion
          },
          async createTransition() {},
          async createOutboxEvent() {},
        })
      },
    }

    const results = await Promise.allSettled(
      Array.from({ length: 20 }, (_, index) =>
        transitionOrderForStaff({
          repository,
          orderId: "ord-1",
          restaurantSlug: "bistro-demo",
          userId: `user-${index}`,
          nextStatus: "confirmed",
        }),
      ),
    )

    const fulfilled = results.filter((r) => r.status === "fulfilled")
    const rejected = results.filter((r) => r.status === "rejected")
    expect(fulfilled).toHaveLength(1)
    expect(rejected).toHaveLength(19)
    expect(currentVersion).toBe(2)
  })
})
