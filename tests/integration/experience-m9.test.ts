import { randomUUID } from "node:crypto"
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

describe("M9 — order_reviews & journey_events RLS + constraints", () => {
  test("enforces one review per order and isolates reviews and journey events by tenant", async () => {
    const tenantA = await createFixture(pool, { role: "owner" })
    const tenantB = await createFixture(pool, { role: "owner" })
    const orderA = await createOrder(pool, tenantA, "pending")

    await pool.query("update public.orders set status = 'delivered' where id = $1", [orderA])

    const reviewRes = await pool.query<{ id: string }>(
      `insert into public.order_reviews
        (tenant_id, restaurant_id, order_id, table_session_id, rating, tags, comment)
       values ($1, $2, $3, $4, 5, array['comida'], 'Excelente')
       returning id`,
      [tenantA.tenantId, tenantA.restaurantId, orderA, tenantA.sessionId],
    )
    const reviewId = reviewRes.rows[0].id

    // Duplicate review for same order must fail
    await expect(
      pool.query(
        `insert into public.order_reviews
          (tenant_id, restaurant_id, order_id, table_session_id, rating)
         values ($1, $2, $3, $4, 4)`,
        [tenantA.tenantId, tenantA.restaurantId, orderA, tenantA.sessionId],
      ),
    ).rejects.toThrow()

    const eventRes = await pool.query<{ id: string }>(
      `insert into public.journey_events
        (tenant_id, restaurant_id, table_session_id, event_name, channel)
       values ($1, $2, $3, 'tap_open', 'nfc')
       returning id`,
      [tenantA.tenantId, tenantA.restaurantId, tenantA.sessionId],
    )
    const eventId = eventRes.rows[0].id

    // Tenant A member reads own review & event
    const ownRead = await asAuthenticatedUser(tenantA.userId, async (client) => {
      const r = await client.query("select id from public.order_reviews where id = $1", [reviewId])
      const e = await client.query("select id from public.journey_events where id = $1", [eventId])
      return { reviews: r.rowCount, events: e.rowCount }
    })
    expect(ownRead).toEqual({ reviews: 1, events: 1 })

    // Tenant B member sees 0 rows and cannot insert directly
    const foreignRead = await asAuthenticatedUser(tenantB.userId, async (client) => {
      const r = await client.query("select id from public.order_reviews where id = $1", [reviewId])
      const e = await client.query("select id from public.journey_events where id = $1", [eventId])
      return { reviews: r.rowCount, events: e.rowCount }
    })
    expect(foreignRead).toEqual({ reviews: 0, events: 0 })

    await expect(
      asAuthenticatedUser(tenantB.userId, (client) =>
        client.query(
          `insert into public.order_reviews
            (tenant_id, restaurant_id, order_id, table_session_id, rating)
           values ($1, $2, $3, $4, 1)`,
          [tenantA.tenantId, tenantA.restaurantId, randomUUID(), tenantA.sessionId],
        ),
      ),
    ).rejects.toThrow()
  })
})
