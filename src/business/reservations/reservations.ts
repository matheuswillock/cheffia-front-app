import type { ReservationStatus } from "@/generated/prisma/client"

export class ReservationError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message)
    this.name = "ReservationError"
  }
}

export type ReservationRecord = {
  id: string
  tenantId: string
  restaurantId: string
  tableId: string | null
  customerName: string
  customerPhone: string
  customerEmail: string | null
  partySize: number
  reservedFor: Date
  status: ReservationStatus
  notes: string | null
  createdAt: Date
  updatedAt: Date
}

export type RestaurantLookup = {
  id: string
  tenantId: string
  slug: string | null
  name: string
  isActive: boolean
}

export type ReservationRepository = {
  findRestaurantBySlug(slug: string): Promise<RestaurantLookup | null>
  assertProPlan(
    tenantId: string,
    restaurantId: string,
  ): Promise<{ ok: true; plan: string } | { ok: false; status: 402 | 403; code: string }>
  createReservation(input: {
    tenantId: string
    restaurantId: string
    customerName: string
    customerPhone: string
    customerEmail?: string | null
    partySize: number
    reservedFor: Date
    notes?: string | null
  }): Promise<ReservationRecord>
  listReservations(tenantId: string, restaurantId: string): Promise<ReservationRecord[]>
  findReservationById(
    tenantId: string,
    restaurantId: string,
    reservationId: string,
  ): Promise<ReservationRecord | null>
  updateReservationStatus(
    tenantId: string,
    restaurantId: string,
    reservationId: string,
    status: ReservationStatus,
  ): Promise<ReservationRecord>
}

export type CreatePublicReservationInput = {
  slug: string
  customerName: string
  customerPhone: string
  customerEmail?: string | null
  partySize: number
  reservedFor: string
  notes?: string | null
}

const ALLOWED_TRANSITIONS: Record<ReservationStatus, ReservationStatus[]> = {
  pending: ["confirmed", "cancelled"],
  confirmed: ["seated", "cancelled", "no_show"],
  cancelled: [],
  seated: [],
  no_show: [],
}

export async function createPublicReservation(
  input: CreatePublicReservationInput,
  repository: ReservationRepository,
  now: Date = new Date(),
): Promise<ReservationRecord> {
  const name = input.customerName.trim()
  const phone = input.customerPhone.trim()
  if (name.length < 2 || name.length > 120) {
    throw new ReservationError(400, "INVALID_CUSTOMER_NAME", "Customer name is required")
  }
  if (phone.length < 8 || phone.length > 30) {
    throw new ReservationError(400, "INVALID_CUSTOMER_PHONE", "Customer phone is required")
  }
  if (!Number.isInteger(input.partySize) || input.partySize < 1 || input.partySize > 50) {
    throw new ReservationError(400, "INVALID_PARTY_SIZE", "Party size must be between 1 and 50")
  }

  const reservedDate = new Date(input.reservedFor)
  if (Number.isNaN(reservedDate.getTime()) || reservedDate.getTime() <= now.getTime()) {
    throw new ReservationError(400, "INVALID_RESERVATION_DATE", "Reservation date must be in the future")
  }

  const restaurant = await repository.findRestaurantBySlug(input.slug)
  if (!restaurant || !restaurant.isActive) {
    throw new ReservationError(404, "RESTAURANT_NOT_FOUND", "Restaurant not found")
  }

  const planCheck = await repository.assertProPlan(restaurant.tenantId, restaurant.id)
  if (!planCheck.ok) {
    throw new ReservationError(planCheck.status, planCheck.code, "Pro plan required for reservations")
  }

  return repository.createReservation({
    tenantId: restaurant.tenantId,
    restaurantId: restaurant.id,
    customerName: name,
    customerPhone: phone,
    customerEmail: input.customerEmail?.trim() || null,
    partySize: input.partySize,
    reservedFor: reservedDate,
    notes: input.notes?.trim() || null,
  })
}

export async function listRestaurantReservations(
  tenantId: string,
  restaurantId: string,
  repository: ReservationRepository,
): Promise<ReservationRecord[]> {
  const planCheck = await repository.assertProPlan(tenantId, restaurantId)
  if (!planCheck.ok) {
    throw new ReservationError(planCheck.status, planCheck.code, "Pro plan required for reservations")
  }

  return repository.listReservations(tenantId, restaurantId)
}

export async function transitionReservationStatus(
  input: {
    tenantId: string
    restaurantId: string
    reservationId: string
    nextStatus: ReservationStatus
  },
  repository: ReservationRepository,
): Promise<ReservationRecord> {
  const planCheck = await repository.assertProPlan(input.tenantId, input.restaurantId)
  if (!planCheck.ok) {
    throw new ReservationError(planCheck.status, planCheck.code, "Pro plan required for reservations")
  }

  const existing = await repository.findReservationById(
    input.tenantId,
    input.restaurantId,
    input.reservationId,
  )
  if (!existing) {
    throw new ReservationError(404, "RESERVATION_NOT_FOUND", "Reservation not found")
  }

  if (!ALLOWED_TRANSITIONS[existing.status].includes(input.nextStatus)) {
    throw new ReservationError(
      409,
      "INVALID_RESERVATION_TRANSITION",
      `Cannot transition reservation from ${existing.status} to ${input.nextStatus}`,
    )
  }

  return repository.updateReservationStatus(
    input.tenantId,
    input.restaurantId,
    input.reservationId,
    input.nextStatus,
  )
}
