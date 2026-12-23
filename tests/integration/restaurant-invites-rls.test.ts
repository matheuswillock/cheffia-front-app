import { randomUUID } from "node:crypto"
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

async function seedInvite(
  tenantId: string,
  restaurantId: string,
  invitedByUserId: string,
  email = `invite-${randomUUID().slice(0, 8)}@cheffia.com`,
) {
  const res = await pool.query<{ id: string }>(
    `insert into public.restaurant_invites
      (tenant_id, restaurant_id, email, role, token_hash, invited_by_user_id, expires_at)
     values ($1, $2, $3, 'waiter', $4, $5, now() + interval '48 hours')
     returning id`,
    [tenantId, restaurantId, email, `hash-${randomUUID()}`, invitedByUserId],
  )
  return res.rows[0].id
}

describe("restaurant_invites RLS isolation (MVP-M5-T06)", () => {
  test("member can SELECT, INSERT and UPDATE own restaurant invites", async () => {
    const fixture = await createFixture(pool, { role: "owner" })
    const seededId = await seedInvite(fixture.tenantId, fixture.restaurantId, fixture.userId)

    const rows = await asAuthenticatedUser(fixture.userId, async (client) => {
      const selectRes = await client.query<{ id: string }>(
        "select id from public.restaurant_invites where id = $1",
        [seededId],
      )
      const insertRes = await client.query<{ id: string }>(
        `insert into public.restaurant_invites
          (tenant_id, restaurant_id, email, role, token_hash, invited_by_user_id, expires_at)
         values ($1, $2, $3, 'kitchen', $4, $5, now() + interval '48 hours')
         returning id`,
        [
          fixture.tenantId,
          fixture.restaurantId,
          `new-${randomUUID().slice(0, 6)}@cheffia.com`,
          `hash-${randomUUID()}`,
          fixture.userId,
        ],
      )
      const updateRes = await client.query(
        "update public.restaurant_invites set status = 'revoked', revoked_at = now() where id = $1",
        [insertRes.rows[0].id],
      )
      return {
        selectedCount: selectRes.rowCount,
        insertedId: insertRes.rows[0].id,
        updatedCount: updateRes.rowCount,
      }
    })

    expect(rows.selectedCount).toBe(1)
    expect(rows.insertedId).toBeTruthy()
    expect(rows.updatedCount).toBe(1)
  })

  test("cross-tenant member is blocked on SELECT, INSERT, UPDATE and DELETE", async () => {
    const tenantA = await createFixture(pool, { role: "owner" })
    const tenantB = await createFixture(pool, { role: "owner" })
    const inviteBId = await seedInvite(tenantB.tenantId, tenantB.restaurantId, tenantB.userId)

    const selected = await asAuthenticatedUser(tenantA.userId, async (client) => {
      const res = await client.query("select id from public.restaurant_invites where id = $1", [
        inviteBId,
      ])
      return res.rowCount
    })
    expect(selected).toBe(0)

    await expect(
      asAuthenticatedUser(tenantA.userId, (client) =>
        client.query(
          `insert into public.restaurant_invites
            (tenant_id, restaurant_id, email, role, token_hash, invited_by_user_id, expires_at)
           values ($1, $2, 'intruder@cheffia.com', 'manager', $3, $4, now() + interval '48 hours')`,
          [tenantB.tenantId, tenantB.restaurantId, `hash-${randomUUID()}`, tenantA.userId],
        ),
      ),
    ).rejects.toThrow()

    const updated = await asAuthenticatedUser(tenantA.userId, async (client) => {
      const res = await client.query(
        "update public.restaurant_invites set status = 'revoked' where id = $1",
        [inviteBId],
      )
      return res.rowCount
    })
    expect(updated).toBe(0)

    await expect(
      asAuthenticatedUser(tenantA.userId, (client) =>
        client.query("delete from public.restaurant_invites where id = $1", [inviteBId]),
      ),
    ).rejects.toThrow()
  })

  test("user without membership and user whose membership was removed are blocked", async () => {
    const fixture = await createFixture(pool, { role: "manager" })
    const inviteId = await seedInvite(fixture.tenantId, fixture.restaurantId, fixture.userId)
    const outsiderId = randomUUID()

    // Outsider without any membership
    const outsiderSelect = await asAuthenticatedUser(outsiderId, async (client) => {
      const res = await client.query("select id from public.restaurant_invites where id = $1", [
        inviteId,
      ])
      return res.rowCount
    })
    expect(outsiderSelect).toBe(0)

    await expect(
      asAuthenticatedUser(outsiderId, (client) =>
        client.query(
          `insert into public.restaurant_invites
            (tenant_id, restaurant_id, email, role, token_hash, invited_by_user_id, expires_at)
           values ($1, $2, 'outsider@cheffia.com', 'waiter', $3, $4, now() + interval '48 hours')`,
          [fixture.tenantId, fixture.restaurantId, `hash-${randomUUID()}`, outsiderId],
        ),
      ),
    ).rejects.toThrow()

    // Remove membership during session
    await pool.query(
      "delete from public.restaurant_memberships where tenant_id = $1 and restaurant_id = $2 and user_id = $3",
      [fixture.tenantId, fixture.restaurantId, fixture.userId],
    )

    const afterRemovalSelect = await asAuthenticatedUser(fixture.userId, async (client) => {
      const res = await client.query("select id from public.restaurant_invites where id = $1", [
        inviteId,
      ])
      return res.rowCount
    })
    expect(afterRemovalSelect).toBe(0)

    const afterRemovalUpdate = await asAuthenticatedUser(fixture.userId, async (client) => {
      const res = await client.query(
        "update public.restaurant_invites set status = 'revoked' where id = $1",
        [inviteId],
      )
      return res.rowCount
    })
    expect(afterRemovalUpdate).toBe(0)
  })
})
