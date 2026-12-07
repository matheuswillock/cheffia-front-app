import React from "react"
import { cleanup, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"
import { Toaster } from "@/components/smoothui/toast"
import RegisterRestaurantForm from "@/components/RegisterRestaurantContent/RegisterRestaurantForm"

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
}))

vi.mock("@/business/restaurant/restaurantBusiness", () => ({
  handleRegisterRestaurant: vi.fn(async () => ({ RestaurantId: "rest-1" })),
}))

describe("RegisterRestaurantForm CEP lookup", () => {
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it("auto-fills full address when a valid 8-digit CEP is entered", async () => {
    const user = userEvent.setup()
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          logradouro: "Avenida Paulista",
          bairro: "Bela Vista",
          localidade: "São Paulo",
          uf: "SP",
        }),
        { status: 200 }
      )
    )

    render(
      <>
        <RegisterRestaurantForm
          email="owner@cheffia.com"
          emailVerified={true}
          id="user-1"
          ownerFullName="Owner"
        />
        <Toaster />
      </>
    )

    await user.type(screen.getByLabelText("CEP"), "01310100")

    await waitFor(() => {
      expect(screen.getByLabelText("Endereço")).toHaveValue(
        "Avenida Paulista, Bela Vista, São Paulo - SP"
      )
    })

    const numberInput = screen.getByLabelText("Número")
    expect(numberInput).toBeInTheDocument()
    expect(numberInput.closest('[data-slot="field"]')).toBeInTheDocument()
    await user.type(numberInput, "1000")
    expect(numberInput).toHaveValue("1000")
  })

  it("shows an error toast when CEP is not found", async () => {
    const user = userEvent.setup()
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ erro: true }), { status: 200 })
    )

    render(
      <>
        <RegisterRestaurantForm
          email="owner@cheffia.com"
          emailVerified={true}
          id="user-1"
          ownerFullName="Owner"
        />
        <Toaster />
      </>
    )

    await user.type(screen.getByLabelText("CEP"), "99999999")

    expect(
      await screen.findByText("CEP não encontrado. Confira o número ou preencha o endereço manualmente.")
    ).toBeInTheDocument()
  })
})
