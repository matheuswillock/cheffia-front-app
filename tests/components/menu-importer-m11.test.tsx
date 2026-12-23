import { afterEach, describe, expect, test, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { MenuImporterPanel } from "@/components/MenuContent/MenuImporterPanel"

describe("M11 — MenuImporterPanel", () => {
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  test("submits CSV draft and approves publication", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            job: {
              id: "job_1",
              status: "draft_ready",
              draftItems: [{ categoryName: "Lanches", name: "Burger", priceCents: 3290 }],
              warnings: [],
            },
          }),
          { status: 201 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            job: {
              id: "job_1",
              status: "approved",
              draftItems: [{ categoryName: "Lanches", name: "Burger", priceCents: 3290 }],
              warnings: [],
            },
          }),
          { status: 200 },
        ),
      )

    render(<MenuImporterPanel restaurantSlug="bistro" />)

    fireEvent.change(screen.getByLabelText(/Cole linhas CSV/), {
      target: { value: "Lanches,Burger,Pão e carne,32.90" },
    })
    fireEvent.click(screen.getByRole("button", { name: "Gerar rascunho" }))

    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent("draft_ready")
    })

    fireEvent.click(screen.getByRole("button", { name: "Aprovar e publicar cardápio" }))

    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent("approved")
    })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})
