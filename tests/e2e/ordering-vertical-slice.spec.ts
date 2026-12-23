import { expect, test } from "@playwright/test"
import { Client } from "pg"
import { requireCreatedOrder, requireE2EEnvironment } from "../../scripts/e2e-preflight.mjs"

async function outboxStatuses(databaseUrl: string, orderId: string) {
  const client = new Client({ connectionString: databaseUrl })
  await client.connect()
  try {
    const result = await client.query<{ status: string }>(
      "select status::text from public.outbox_events where aggregate_type = 'order' and aggregate_id = $1 order by sequence",
      [orderId],
    )
    return result.rows.map((row) => row.status)
  } finally {
    await client.end()
  }
}

test.describe("ordering vertical slice with local fixtures", () => {
  test.skip(!process.env.E2E_TABLE_TOKEN, "requires scripts/e2e-local.mjs fixtures")

  test("customer submits an order, kitchen confirms it, and customer resyncs status", async ({ browser }) => {
    const tableToken = requireE2EEnvironment(process.env, "E2E_TABLE_TOKEN")
    const staffEmail = requireE2EEnvironment(process.env, "E2E_STAFF_EMAIL")
    const staffPassword = requireE2EEnvironment(process.env, "E2E_STAFF_PASSWORD")
    const customerContext = await browser.newContext({
      viewport: { width: 390, height: 844 },
    })
    const customer = await customerContext.newPage()

    await customer.goto(`/table/${tableToken}`)
    await expect(customer).toHaveURL(/\/restaurant\/menu\/e2e-demo/)
    await expect(customer.getByText("Burger E2E")).toBeVisible()

    await customer.getByRole("button", { name: "Adicionar Burger E2E" }).click()
    const orderResponsePromise = customer.waitForResponse(
      (response) => response.url().endsWith("/api/public/orders") && response.request().method() === "POST",
    )
    const realtimeTokenPromise = customer.waitForResponse(
      (response) => response.url().includes("/realtime-token") && response.request().method() === "GET",
    )
    await customer.getByRole("button", { name: "Enviar pedido" }).click()
    const orderResponse = await orderResponsePromise
    expect(orderResponse.status()).toBe(201)
    const order = requireCreatedOrder(await orderResponse.json())
    expect((await realtimeTokenPromise).status()).toBe(200)
    await expect(customer.getByRole("status")).toContainText("pending")

    const kitchenContext = await browser.newContext()
    const kitchen = await kitchenContext.newPage()
    await kitchen.goto("/sign-in")
    await kitchen.getByLabel("Email").fill(staffEmail)
    await kitchen.getByLabel("Senha", { exact: true }).fill(staffPassword)
    await kitchen.getByRole("button", { name: "Entrar no app", exact: true }).click()
    await kitchen.waitForURL(/\/dashboard/)
    await kitchen.goto("/restaurant/order-hub/e2e-demo")

    await expect(kitchen.getByText("Mesa E2E")).toBeVisible()
    await kitchen.getByRole("button", { name: `Confirmar pedido ${order.orderId}` }).click()
    await expect(kitchen.getByText("Confirmado")).toBeVisible()

    // No manual publisher call: writes must publish their own outbox events, with the cron as safety net.
    await expect
      .poll(() => outboxStatuses(requireE2EEnvironment(process.env, "E2E_DATABASE_URL"), order.orderId), {
        timeout: 10_000,
      })
      .toEqual(["published", "published"])

    await expect(customer.getByRole("status")).toContainText("confirmed", { timeout: 15_000 })

    await kitchenContext.close()
    await customerContext.close()
  })

  test("idempotent retry does not duplicate orders and rejects conflicting payloads (MVP-M2-T11)", async ({
    browser,
  }) => {
    const tableToken = requireE2EEnvironment(process.env, "E2E_TABLE_TOKEN")
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } })
    const page = await context.newPage()

    await page.goto(`/table/${tableToken}`)
    await expect(page.getByText("Burger E2E")).toBeVisible()

    const menuRes = await page.request.get("/api/public/restaurants/e2e-demo/menu")
    expect(menuRes.status()).toBe(200)
    const menuData = (await menuRes.json()) as {
      categories: Array<{ items: Array<{ id: string }> }>
    }
    const menuItemId = menuData.categories[0]?.items[0]?.id
    expect(menuItemId).toBeTruthy()

    const cookies = await context.cookies()
    const sessionCookie = cookies.find((c) => c.name === "cheffia_table_session")
    expect(sessionCookie).toBeTruthy()
    const session = JSON.parse(decodeURIComponent(sessionCookie!.value)) as {
      id: string
      token: string
    }

    const idempotencyKey = `e2e-idem-${Date.now()}`
    const payload = {
      restaurantSlug: "e2e-demo",
      sessionId: session.id,
      sessionToken: session.token,
      items: [{ menuItemId, quantity: 1, modifierIds: [] }],
    }

    const first = await page.request.post("/api/public/orders", {
      headers: { "Idempotency-Key": idempotencyKey },
      data: payload,
    })
    expect(first.status()).toBe(201)
    const firstOrder = requireCreatedOrder(await first.json())

    const retry = await page.request.post("/api/public/orders", {
      headers: { "Idempotency-Key": idempotencyKey },
      data: payload,
    })
    expect([200, 201]).toContain(retry.status())
    const retryOrder = requireCreatedOrder(await retry.json())
    expect(retryOrder.orderId).toBe(firstOrder.orderId)

    const conflict = await page.request.post("/api/public/orders", {
      headers: { "Idempotency-Key": idempotencyKey },
      data: {
        ...payload,
        items: [{ menuItemId, quantity: 2, modifierIds: [] }],
      },
    })
    expect(conflict.status()).toBe(409)

    await context.close()
  })

  test("staff cannot access cross-tenant orders (MVP-M2-T11)", async ({ browser }) => {
    const staffEmail = requireE2EEnvironment(process.env, "E2E_STAFF_EMAIL")
    const staffPassword = requireE2EEnvironment(process.env, "E2E_STAFF_PASSWORD")
    const context = await browser.newContext()
    const page = await context.newPage()

    await page.goto("/sign-in")
    await page.getByLabel("Email").fill(staffEmail)
    await page.getByLabel("Senha", { exact: true }).fill(staffPassword)
    await page.getByRole("button", { name: "Entrar no app", exact: true }).click()
    await page.waitForURL(/\/dashboard/)

    const foreignOrders = await page.request.get("/api/restaurants/other-tenant-slug/orders")
    expect([403, 404]).toContain(foreignOrders.status())

    await context.close()
  })

  test("mobile ordering view preserves landmarks, keyboard focus and no horizontal overflow (MVP-M2-T12)", async ({
    browser,
  }) => {
    const tableToken = requireE2EEnvironment(process.env, "E2E_TABLE_TOKEN")
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } })
    const page = await context.newPage()

    await page.goto(`/table/${tableToken}`)
    await expect(page.getByRole("main")).toBeVisible()
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible()
    await expect(page.getByRole("heading", { name: "Seu pedido" })).toBeVisible()

    const addButton = page.getByRole("button", { name: "Adicionar Burger E2E" })
    await addButton.focus()
    await expect(addButton).toBeFocused()

    const hasHorizontalOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    )
    expect(hasHorizontalOverflow).toBe(false)

    // Manual reload / resync keeps menu usable
    await page.reload()
    await expect(page.getByText("Burger E2E")).toBeVisible()

    await context.close()
  })
})

test.describe("outbox publisher cron contract", () => {
  test.skip(!process.env.E2E_TABLE_TOKEN, "requires scripts/e2e-local.mjs fixtures")

  test("Vercel cron GET is authorized and unauthenticated calls are rejected", async ({ request }) => {
    const secret = requireE2EEnvironment(process.env, "E2E_CRON_SECRET")

    expect((await request.get("/api/internal/outbox/publish", { headers: { Authorization: `Bearer ${secret}` } })).status()).toBe(200)
    expect((await request.get("/api/internal/outbox/publish")).status()).toBe(401)
  })
})
