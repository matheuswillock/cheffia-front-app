import { describe, expect, mock, test } from "bun:test"
import {
  createPublicReservation,
  listRestaurantReservations,
  transitionReservationStatus,
  ReservationError,
  type ReservationRepository,
  type ReservationRecord,
} from "@/business/reservations/reservations"

const FUTURE_DATE = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()

function makeRecord(overrides: Partial<ReservationRecord> = {}): ReservationRecord {
  return {
    id: "res-1",
    tenantId: "t1",
    restaurantId: "r1",
    tableId: null,
    customerName: "Ana Silva",
    customerPhone: "11999998888",
    customerEmail: "ana@example.com",
    partySize: 4,
    reservedFor: new Date(FUTURE_DATE),
    status: "pending",
    notes: "Mesa perto da janela",
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  }
}

function makeRepo(overrides: Partial<ReservationRepository> = {}): ReservationRepository {
  return {
    findRestaurantBySlug: mock(async () => ({
      id: "r1",
      tenantId: "t1",
      slug: "bistro-demo",
      name: "Bistrô Demo",
      isActive: true,
    })),
    assertProPlan: mock(async () => ({ ok: true as const, plan: "pro" as const })),
    createReservation: mock(async (data) =>
      makeRecord({
        customerName: data.customerName,
        customerPhone: data.customerPhone,
        customerEmail: data.customerEmail ?? null,
        partySize: data.partySize,
        reservedFor: data.reservedFor,
        notes: data.notes ?? null,
      }),
    ),
    listReservations: mock(async () => [makeRecord()]),
    findReservationById: mock(async () => makeRecord()),
    updateReservationStatus: mock(async (_t, _r, _id, status) => makeRecord({ status })),
    ...overrides,
  }
}

describe("M4.5 — Reservations domain & Pro plan gating", () => {
  test("creates a pending reservation for an active Pro restaurant", async () => {
    const repo = makeRepo()
    const created = await createPublicReservation(
      {
        slug: "bistro-demo",
        customerName: "Ana Silva",
        customerPhone: "11999998888",
        customerEmail: "ana@example.com",
        partySize: 4,
        reservedFor: FUTURE_DATE,
        notes: "Mesa perto da janela",
      },
      repo,
    )

    expect(created.status).toBe("pending")
    expect(created.customerName).toBe("Ana Silva")
    expect(created.partySize).toBe(4)
  })

  test("blocks reservation creation when restaurant plan is basic (403 PLAN_INSUFFICIENT)", async () => {
    const repo = makeRepo({
      assertProPlan: mock(async () => ({
        ok: false as const,
        status: 403 as const,
        code: "PLAN_INSUFFICIENT",
      })),
    })

    await expect(
      createPublicReservation(
        {
          slug: "bistro-demo",
          customerName: "Ana Silva",
          customerPhone: "11999998888",
          partySize: 2,
          reservedFor: FUTURE_DATE,
        },
        repo,
      ),
    ).rejects.toMatchObject({
      name: "ReservationError",
      status: 403,
      code: "PLAN_INSUFFICIENT",
    })
  })

  test("rejects invalid partySize or past reservedFor", async () => {
    const repo = makeRepo()

    await expect(
      createPublicReservation(
        {
          slug: "bistro-demo",
          customerName: "Ana",
          customerPhone: "11999998888",
          partySize: 0,
          reservedFor: FUTURE_DATE,
        },
        repo,
      ),
    ).rejects.toThrow(ReservationError)

    await expect(
      createPublicReservation(
        {
          slug: "bistro-demo",
          customerName: "Ana",
          customerPhone: "11999998888",
          partySize: 2,
          reservedFor: "2020-01-01T12:00:00.000Z",
        },
        repo,
      ),
    ).rejects.toMatchObject({ status: 400, code: "INVALID_RESERVATION_DATE" })
  })

  test("lists reservations for authorized Pro restaurant", async () => {
    const repo = makeRepo()
    const items = await listRestaurantReservations("t1", "r1", repo)
    expect(items).toHaveLength(1)
    expect(items[0]?.id).toBe("res-1")
  })

  test("transitions pending -> confirmed and blocks invalid cancelled -> confirmed", async () => {
    const repo = makeRepo()
    const confirmed = await transitionReservationStatus(
      { tenantId: "t1", restaurantId: "r1", reservationId: "res-1", nextStatus: "confirmed" },
      repo,
    )
    expect(confirmed.status).toBe("confirmed")

    const cancelledRepo = makeRepo({
      findReservationById: mock(async () => makeRecord({ status: "cancelled" })),
    })
    await expect(
      transitionReservationStatus(
        { tenantId: "t1", restaurantId: "r1", reservationId: "res-1", nextStatus: "confirmed" },
        cancelledRepo,
      ),
    ).rejects.toMatchObject({ status: 409, code: "INVALID_RESERVATION_TRANSITION" })
  })
})
