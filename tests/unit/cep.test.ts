import { describe, expect, mock, test } from "bun:test"
import { formatCep, formatViaCepAddress, lookupAddressByCep } from "@/lib/cep"

describe("CEP helpers", () => {
  test("formatCep strips non-digits and formats 8-digit CEPs as 00000-000", () => {
    expect(formatCep("01310100")).toBe("01310-100")
    expect(formatCep("01310-100999")).toBe("01310-100")
    expect(formatCep("0131")).toBe("0131")
  })

  test("formatViaCepAddress formats complete and partial addresses cleanly", () => {
    expect(
      formatViaCepAddress({
        logradouro: "Avenida Paulista",
        bairro: "Bela Vista",
        localidade: "São Paulo",
        uf: "SP",
      })
    ).toBe("Avenida Paulista, Bela Vista, São Paulo - SP")

    expect(
      formatViaCepAddress({
        logradouro: "",
        bairro: "",
        localidade: "Campos do Jordão",
        uf: "SP",
      })
    ).toBe("Campos do Jordão - SP")
  })

  test("lookupAddressByCep fetches ViaCEP and returns formatted address", async () => {
    const fetchMock = mock(async () =>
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

    const result = await lookupAddressByCep("01310-100", fetchMock as unknown as typeof fetch)
    expect(result).toEqual({ address: "Avenida Paulista, Bela Vista, São Paulo - SP" })
    expect(fetchMock).toHaveBeenCalledWith("https://viacep.com.br/ws/01310100/json/")
  })

  test("lookupAddressByCep returns null for incomplete CEP or ViaCEP erro: true", async () => {
    const fetchMock = mock(async () => new Response(JSON.stringify({ erro: true }), { status: 200 }))

    expect(await lookupAddressByCep("0131", fetchMock as unknown as typeof fetch)).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()

    expect(await lookupAddressByCep("99999-999", fetchMock as unknown as typeof fetch)).toBeNull()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})
