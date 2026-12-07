import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { PublicReservationForm } from "@/components/Reservations/PublicReservationForm"
import { ReservationManager } from "@/components/Reservations/ReservationManager"

describe("M4.5 — PublicReservationForm & ReservationManager", () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it("submits a public reservation and displays confirmation", async () => {
    const user = userEvent.setup()
    const fetchMock = vi.fn().mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        reservation: { id: "res-99", status: "pending", customerName: "Carlos" },
      }),
    })
    vi.stubGlobal("fetch", fetchMock)

    render(<PublicReservationForm restaurantSlug="bistro-demo" restaurantName="Bistrô Demo" />)

    await user.type(screen.getByLabelText(/nome completo/i), "Carlos")
    await user.type(screen.getByLabelText(/telefone/i), "11999990000")
    await user.clear(screen.getByLabelText(/pessoas/i))
    await user.type(screen.getByLabelText(/pessoas/i), "3")
    await user.type(screen.getByLabelText(/data e hora/i), "2027-05-10T20:00")
    await user.click(screen.getByRole("button", { name: /solicitar reserva/i }))

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/public/restaurants/bistro-demo/reservations",
        expect.objectContaining({ method: "POST" }),
      )
    })
    expect(await screen.findByText(/reserva solicitada/i)).toBeInTheDocument()
  })

  it("lists reservations and confirms a pending reservation", async () => {
    const user = userEvent.setup()
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          reservations: [
            {
              id: "res-1",
              customerName: "Ana Silva",
              customerPhone: "11999998888",
              partySize: 4,
              reservedFor: "2027-05-10T20:00:00.000Z",
              status: "pending",
              notes: null,
            },
          ],
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          reservation: { id: "res-1", status: "confirmed" },
        }),
      })
    vi.stubGlobal("fetch", fetchMock)

    render(<ReservationManager restaurantSlug="bistro-demo" />)

    expect(await screen.findByText("Ana Silva")).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: /confirmar/i }))

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/restaurants/bistro-demo/reservations/res-1",
        expect.objectContaining({ method: "PATCH" }),
      )
    })
    expect(await screen.findByText(/confirmada/i)).toBeInTheDocument()
  })
})
