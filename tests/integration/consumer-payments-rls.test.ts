import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import type pg from "pg"

import { createFixture, createOrder, createTestPool } from "./support/database"

let pool: pg.Pool

beforeAll(async () => {
  pool = await createTestPool()
})

afterAll(async () => {
  await pool.end()
})

async function asAuthenticatedUser<T>(
  userId: string,
  fn: (client: pg.PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect()
  try {
    await client.query("begin")
    await client.query("set local role authenticated")
    await client.query("select set_config('request.jwt.claims', $1, true)", [
      JSON.stringify({ sub: userId, role: "authenticated" }),
    ])
    const result = await fn(client)
    await client.query("commit")
    return result
  } catch (error) {
    await client.query("rollback")
    throw error
  } finally {
    client.release()
  }
}

describe("M10 — consumer_payments & consumer_payment_events RLS", () => {
  test("isolates consumer payments and events by tenant and enforces idempotency", async () => {
    const tenantA = await createFixture(pool, { role: "owner" })
    const tenantB = await createFixture(pool, { role: "owner" })
    const orderA = await createOrder(pool, tenantA, "pending")

    const payRes = await pool.query<{ id: string }>(
      `insert into public.consumer_payments
        (tenant_id, restaurant_id, order_id, table_session_id, method, status, amount_cents, idempotency_key)
       values ($1, $2, $3, $4, 'card', 'succeeded', 2500, 'idem-rls-1')
       returning id`,
      [tenantA.tenantId, tenantA.restaurantId, orderA, tenantA.sessionId],
    )
    const paymentId = payRes.rows[0].id

    // Duplicate idempotency_key in same tenant+restaurant must fail
    await expect(
      pool.query(
        `insert into public.consumer_payments
          (tenant_id, restaurant_id, order_id, table_session_id, method, status, amount_cents, idempotency_key)
         values ($1, $2, $3, $4, 'card', 'pending', 2500, 'idem-rls-1')`,
        [tenantA.tenantId, tenantA.restaurantId, orderA, tenantA.sessionId],
      ),
    ).rejects.toThrow()

    const evtRes = await pool.query<{ id: string }>(
      `insert into public.consumer_payment_events
        (tenant_id, restaurant_id, payment_id, stripe_event_id, event_type, amount_cents)
       values ($1, $2, $3, 'evt_rls_1', 'payment_intent.succeeded', 2500)
       returning id`,
      [tenantA.tenantId, tenantA.restaurantId, paymentId],
    )
    const eventId = evtRes.rows[0].id

    const own = await asAuthenticatedUser(tenantA.userId, async (client) => {
      const p = await client.query("select id from public.consumer_payments where id = $1", [paymentId])
      const e = await client.query("select id from public.consumer_payment_events where id = $1", [eventId])
      return { payments: p.rowCount, events: e.rowCount }
    })
    expect(own).toEqual({ payments: 1, events: 1 })

    const foreign = await asAuthenticatedUser(tenantB.userId, async (client) => {
      const p = await client.query("select id from public.consumer_payments where id = $1", [paymentId])
      const e = await client.query("select id from public.consumer_payment_events where id = $1", [eventId])
      return { payments: p.rowCount, events: e.rowCount }
    })
    expect(foreign).toEqual({ payments: 0, events: 0 })
  })
})
