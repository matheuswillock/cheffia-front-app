import React from "react"
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

let mockCode: string | null = null

vi.mock("next/navigation", () => ({
  useSearchParams: () => ({
    get: (key: string) => (key === "code" ? mockCode : null),
  }),
}))

import ErrorPage from "@/app/error/page"
import UnauthorizedPage from "@/app/unauthorized/page"

describe("Auth/Status pages", () => {
  afterEach(() => {
    cleanup()
  })

  beforeEach(() => {
    mockCode = null
  })

  it("renders UnauthorizedPage with Cheffia branding, Portuguese copy, and navigation actions", () => {
    render(<UnauthorizedPage />)

    expect(screen.getByAltText("Marca Cheffia")).toBeInTheDocument()
    expect(screen.getByRole("heading", { name: "Sessão necessária" })).toBeInTheDocument()
    expect(screen.getByText("Entre com sua conta para acessar esta área do Cheffia.")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Entrar no app" })).toHaveAttribute("href", "/sign-in")
    expect(screen.getByRole("link", { name: "Voltar ao site" })).toHaveAttribute("href", "/")
  })

  it("renders ErrorPage with contextual message for account-creation and navigation actions", () => {
    mockCode = "account-creation"
    render(<ErrorPage />)

    expect(screen.getByAltText("Marca Cheffia")).toBeInTheDocument()
    expect(screen.getByRole("heading", { name: "Algo não saiu como esperado" })).toBeInTheDocument()
    expect(screen.getByText("Não foi possível criar sua conta. Confira os dados e tente novamente.")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Tentar novamente" })).toHaveAttribute("href", "/sign-in")
    expect(screen.getByRole("link", { name: "Voltar ao site" })).toHaveAttribute("href", "/")
  })

  it("renders ErrorPage with generic fallback message when code is unknown", () => {
    mockCode = null
    render(<ErrorPage />)

    expect(screen.getByText("Não foi possível concluir agora. Tente novamente.")).toBeInTheDocument()
  })
})
