import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import type pg from "pg"

import { createFixture, createTestPool } from "./support/database"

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

describe("M11 — menu_import_jobs & durable_queue_messages RLS", () => {
  test("isolates import jobs and queue messages by tenant", async () => {
    const tenantA = await createFixture(pool, { role: "owner" })
    const tenantB = await createFixture(pool, { role: "owner" })

    const jobRes = await pool.query<{ id: string }>(
      `insert into public.menu_import_jobs
        (tenant_id, restaurant_id, created_by_user_id, source_type, raw_payload, idempotency_key)
       values ($1, $2, $3, 'csv', 'Lanches,Burger,,30.00', 'imp-rls-1')
       returning id`,
      [tenantA.tenantId, tenantA.restaurantId, tenantA.userId],
    )
    const jobId = jobRes.rows[0].id

    const qRes = await pool.query<{ id: string }>(
      `insert into public.durable_queue_messages
        (tenant_id, restaurant_id, topic, event_id, payload)
       values ($1, $2, 'menu.import.parse', 'evt-rls-q-1', '{"jobId":"1"}'::jsonb)
       returning id`,
      [tenantA.tenantId, tenantA.restaurantId],
    )
    const msgId = qRes.rows[0].id

    const own = await asAuthenticatedUser(tenantA.userId, async (client) => {
      const j = await client.query("select id from public.menu_import_jobs where id = $1", [jobId])
      const q = await client.query("select id from public.durable_queue_messages where id = $1", [msgId])
      return { jobs: j.rowCount, queue: q.rowCount }
    })
    expect(own).toEqual({ jobs: 1, queue: 1 })

    const foreign = await asAuthenticatedUser(tenantB.userId, async (client) => {
      const j = await client.query("select id from public.menu_import_jobs where id = $1", [jobId])
      const q = await client.query("select id from public.durable_queue_messages where id = $1", [msgId])
      return { jobs: j.rowCount, queue: q.rowCount }
    })
    expect(foreign).toEqual({ jobs: 0, queue: 0 })
  })
})
