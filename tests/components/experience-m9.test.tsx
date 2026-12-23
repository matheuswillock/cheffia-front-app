import { afterEach, describe, expect, test, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { OrderReviewCard } from "@/components/Experience/OrderReviewCard"
import { ExperienceManager } from "@/components/Experience/ExperienceManager"

describe("M9 — OrderReviewCard & ExperienceManager", () => {
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  test("OrderReviewCard submits high rating and displays Google Review CTA", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          review: { id: "rev_1", rating: 5, tags: ["comida"], comment: null },
          alreadySubmitted: false,
          shouldPromptGoogleReview: true,
          googleReviewUrl: "https://g.page/r/cheffia",
        }),
        { status: 201 },
      ),
    )

    render(
      <OrderReviewCard
        orderId="ord_1"
        sessionId="sess_1"
        sessionToken="tok_1"
        source="nfc"
      />,
    )

    const fiveStars = screen.getByRole("button", { name: "5 estrelas — Excelente" })
    fireEvent.click(fiveStars)
    expect(fiveStars.getAttribute("aria-pressed")).toBe("true")

    fireEvent.click(screen.getByRole("button", { name: "Comida" }))
    fireEvent.click(screen.getByRole("button", { name: "Enviar avaliação" }))

    await waitFor(() => {
      expect(screen.getByText("Gostaria de avaliar no Google?")).toBeInTheDocument()
    })
    expect(screen.getByRole("link", { name: "Avaliar no Google" })).toHaveAttribute(
      "href",
      "https://g.page/r/cheffia",
    )
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  test("ExperienceManager loads hub data and saves updated tagline", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            brandHub: {
              tagline: "Original",
              googleReviewUrl: null,
              wifiSsid: null,
              wifiPassword: null,
              visualMenuEnabled: false,
            },
            reviewSummary: {
              totalReviews: 1,
              averageRating: 5,
              distribution: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 1 },
              topTags: [],
              googleClicks: 1,
            },
            recentReviews: [],
            journeyFunnel: { tap_open: 4, order_created: 2 },
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            brandHub: {
              tagline: "Nova tagline",
              googleReviewUrl: null,
              wifiSsid: null,
              wifiPassword: null,
              visualMenuEnabled: true,
            },
          }),
          { status: 200 },
        ),
      )

    render(<ExperienceManager restaurantSlug="bistro" />)

    await waitFor(() => {
      expect(screen.getByDisplayValue("Original")).toBeInTheDocument()
    })

    fireEvent.change(screen.getByLabelText("Tagline do restaurante"), {
      target: { value: "Nova tagline" },
    })
    fireEvent.click(screen.getByRole("button", { name: "Salvar configurações" }))

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(2)
    })
  })
})
