import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { CatalogManager } from "@/components/MenuContent/CatalogManager"

describe("M6 — CatalogManager UI", () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it("loads catalog, toggles availability and archives item", async () => {
    const user = userEvent.setup()
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          categories: [{ id: "cat-1", name: "Lanches", sortOrder: 0, isPublished: true }],
          items: [
            {
              id: "item-1",
              categoryId: "cat-1",
              name: "X-Burger",
              priceCents: 3200,
              isPublished: true,
              isAvailable: true,
            },
          ],
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          item: {
            id: "item-1",
            categoryId: "cat-1",
            name: "X-Burger",
            priceCents: 3200,
            isPublished: true,
            isAvailable: false,
          },
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ item: { id: "item-1", isArchived: true } }),
      })

    vi.stubGlobal("fetch", fetchMock)

    render(<CatalogManager restaurantSlug="bistro-demo" />)

    expect(await screen.findByText("X-Burger")).toBeInTheDocument()

    await user.click(screen.getByRole("button", { name: /pausar/i }))
    expect(await screen.findByText("Indisponível")).toBeInTheDocument()

    await user.click(screen.getByRole("button", { name: /arquivar/i }))
    await waitFor(() => {
      expect(screen.queryByText("X-Burger")).not.toBeInTheDocument()
    })
  })
})
