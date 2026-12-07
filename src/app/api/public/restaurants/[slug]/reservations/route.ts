import { createPublicReservation, ReservationError } from "@/business/reservations/reservations"
import { jsonWithRequestId } from "@/server/ordering/requestContext"
import { createReservationRepository } from "@/server/reservations/reservationRepository"

export const dynamic = "force-dynamic"

export async function POST(
  request: Request,
  context: { params: Promise<{ slug: string }> },
) {
  const { slug } = await context.params

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return jsonWithRequestId(request, { code: "INVALID_JSON" }, { status: 400 })
  }

  const { customerName, customerPhone, customerEmail, partySize, reservedFor, notes } =
    body as Record<string, unknown>

  if (typeof customerName !== "string" || typeof customerPhone !== "string" || typeof reservedFor !== "string") {
    return jsonWithRequestId(request, { code: "INVALID_RESERVATION_PAYLOAD" }, { status: 400 })
  }

  try {
    const reservation = await createPublicReservation(
      {
        slug,
        customerName,
        customerPhone,
        customerEmail: typeof customerEmail === "string" ? customerEmail : null,
        partySize: typeof partySize === "number" ? partySize : Number(partySize),
        reservedFor,
        notes: typeof notes === "string" ? notes : null,
      },
      createReservationRepository(),
    )
    return jsonWithRequestId(request, { reservation }, { status: 201 })
  } catch (error) {
    if (error instanceof ReservationError) {
      return jsonWithRequestId(request, { code: error.code, message: error.message }, { status: error.status })
    }
    console.error("[public/reservations] failed:", error)
    return jsonWithRequestId(request, { code: "RESERVATION_UNAVAILABLE" }, { status: 503 })
  }
}
