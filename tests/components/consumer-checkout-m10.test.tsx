import { afterEach, describe, expect, test, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { ConsumerCheckoutPanel } from "@/components/Payments/ConsumerCheckoutPanel"

describe("M10 — ConsumerCheckoutPanel", () => {
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  test("renders nothing when consumer checkout flag is disabled", () => {
    const { container } = render(
      <ConsumerCheckoutPanel
        orderId="ord_1"
        totalCents={5500}
        sessionId="sess_1"
        sessionToken="tok_1"
        enabled={false}
      />,
    )
    expect(container.firstChild).toBeNull()
  })

  test("selects payment method and starts consumer checkout", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ paymentId: "pay_1", status: "pending" }), { status: 201 }),
    )

    render(
      <ConsumerCheckoutPanel
        orderId="ord_1"
        totalCents={5500}
        sessionId="sess_1"
        sessionToken="tok_1"
        enabled={true}
      />,
    )

    fireEvent.click(screen.getByRole("radio", { name: "Dinheiro" }))
    fireEvent.click(screen.getByRole("button", { name: "Confirmar pagamento" }))

    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent("pending")
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})
