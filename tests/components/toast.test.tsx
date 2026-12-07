import { act, cleanup, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"

import { Toaster } from "@/components/smoothui/toast"
import { notify } from "@/lib/toast"

afterEach(() => { cleanup(); notify.dismiss() })

describe("notify + Toaster", () => {
  it("renders success, error and info toasts with their type", async () => {
    render(<Toaster />)
    act(() => { notify.success("Salvo"); notify.error("Falhou"); notify.info("Aviso") })
    for (const [text, type] of [["Salvo", "success"], ["Falhou", "error"], ["Aviso", "info"]]) {
      expect((await screen.findByText(text)).closest("[data-sonner-toast]")).toHaveAttribute("data-type", type)
    }
  })

  it("runs an action button callback", async () => {
    const onClick = vi.fn()
    const user = userEvent.setup()
    render(<Toaster />)
    act(() => { notify.info("Conta criada", { action: { label: "Ir para o login", onClick } }) })
    await user.click(await screen.findByRole("button", { name: "Ir para o login" }))
    expect(onClick).toHaveBeenCalledTimes(1)
  })

  it("shows loading then success for a resolved promise and returns the original promise", async () => {
    render(<Toaster />)
    let resolve!: (value: string) => void
    const pending = new Promise<string>((r) => { resolve = r })
    let returned!: Promise<string>
    act(() => { returned = notify.promise(pending, { loading: "Enviando…", success: (v) => `Pronto ${v}`, error: "Erro" }) })
    expect(await screen.findByText("Enviando…")).toBeInTheDocument()
    await act(async () => { resolve("ok") })
    expect(await screen.findByText("Pronto ok")).toBeInTheDocument()
    await expect(returned).resolves.toBe("ok")
  })

  it("shows the error message for a rejected promise and still rejects for the caller", async () => {
    render(<Toaster />)
    const failing = Promise.reject(new Error("boom"))
    let returned!: Promise<unknown>
    act(() => { returned = notify.promise(failing, { loading: "Enviando…", success: "Ok", error: "Não foi possível enviar" }) })
    expect(await screen.findByText("Não foi possível enviar")).toBeInTheDocument()
    await expect(returned).rejects.toThrow("boom")
  })

  it("dedupes repeated toasts that share an id", async () => {
    render(<Toaster />)
    act(() => { notify.error("Fila indisponível", { id: "queue" }); notify.error("Fila indisponível", { id: "queue" }) })
    expect(await screen.findAllByText("Fila indisponível")).toHaveLength(1)
  })
})
