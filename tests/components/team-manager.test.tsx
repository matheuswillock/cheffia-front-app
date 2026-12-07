import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { TeamManager } from "@/components/Team/TeamManager"

describe("M5 — TeamManager UI", () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it("loads members and invites, sends a new invite, and revokes a pending invite", async () => {
    const user = userEvent.setup()
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          members: [{ id: "m-1", userId: "u-owner", role: "owner", status: "active" }],
          invites: [
            {
              id: "inv-1",
              email: "cozinha@cheffia.app",
              role: "kitchen",
              status: "pending",
              expiresAt: "2026-12-03T12:00:00.000Z",
            },
          ],
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          invite: {
            id: "inv-2",
            email: "garcom@cheffia.app",
            role: "waiter",
            status: "pending",
            expiresAt: "2026-12-03T12:00:00.000Z",
          },
          inviteToken: "tok-new",
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ ok: true }),
      })

    vi.stubGlobal("fetch", fetchMock)

    render(<TeamManager restaurantSlug="bistro-demo" />)

    expect(await screen.findByText("cozinha@cheffia.app")).toBeInTheDocument()

    await user.type(screen.getByLabelText(/email do convidado/i), "garcom@cheffia.app")
    await user.selectOptions(screen.getByLabelText(/papel/i), "waiter")
    await user.click(screen.getByRole("button", { name: /enviar convite/i }))

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/restaurants/bistro-demo/team/invites",
        expect.objectContaining({ method: "POST" }),
      )
    })
    expect(await screen.findByText("garcom@cheffia.app")).toBeInTheDocument()

    const revokeButtons = screen.getAllByRole("button", { name: /revogar/i })
    await user.click(revokeButtons[0]!)

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringMatching(/\/api\/restaurants\/bistro-demo\/team\/invites\/inv-\d+\/revoke/),
        expect.objectContaining({ method: "POST" }),
      )
    })
  })
})
