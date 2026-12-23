import { afterEach, describe, expect, mock, test } from "bun:test"

mock.module("@/server/ordering/publishOutbox", () => ({
  publishPendingOutbox: mock(async () => ({ claimed: 1, published: 1, failed: 0 })),
}))

const { GET, POST } = await import("@/app/api/internal/outbox/publish/route")

describe("GET/POST /api/internal/outbox/publish", () => {
  const originalSecret = process.env.CRON_SECRET

  afterEach(() => {
    if (originalSecret === undefined) {
      delete process.env.CRON_SECRET
    } else {
      process.env.CRON_SECRET = originalSecret
    }
  })

  test("propagates X-Request-Id on GET and generates one when absent on POST", async () => {
    process.env.CRON_SECRET = "cron-secret-test"

    const getRes = await GET(
      new Request("http://localhost/api/internal/outbox/publish", {
        method: "GET",
        headers: {
          authorization: "Bearer cron-secret-test",
          "X-Request-Id": "req-outbox-123",
        },
      }),
    )
    expect(getRes.status).toBe(200)
    expect(getRes.headers.get("X-Request-Id")).toBe("req-outbox-123")

    const postRes = await POST(
      new Request("http://localhost/api/internal/outbox/publish", {
        method: "POST",
        headers: {
          authorization: "Bearer cron-secret-test",
        },
      }),
    )
    expect(postRes.status).toBe(200)
    expect(postRes.headers.get("X-Request-Id")).toMatch(/^[0-9a-f-]{36}$/i)
  })
})
