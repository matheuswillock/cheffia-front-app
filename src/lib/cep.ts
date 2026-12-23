export type ViaCepResponse = {
  logradouro?: string
  bairro?: string
  localidade?: string
  uf?: string
  erro?: boolean
}

export function normalizeCepDigits(raw: string): string {
  return raw.replace(/\D/g, "").slice(0, 8)
}

export function formatCep(raw: string): string {
  const digits = normalizeCepDigits(raw)
  if (digits.length <= 5) return digits
  return `${digits.slice(0, 5)}-${digits.slice(5)}`
}

export function formatViaCepAddress(data: ViaCepResponse): string {
  const parts = [data.logradouro?.trim(), data.bairro?.trim()].filter(Boolean)
  const cityState = [data.localidade?.trim(), data.uf?.trim()].filter(Boolean).join(" - ")
  if (cityState) parts.push(cityState)
  return parts.join(", ")
}

export async function lookupAddressByCep(
  cep: string,
  fetchFn: typeof fetch = fetch
): Promise<{ address: string } | null> {
  const digits = normalizeCepDigits(cep)
  if (digits.length !== 8) return null

  const response = await fetchFn(`https://viacep.com.br/ws/${digits}/json/`)
  if (!response.ok) {
    throw new Error(`ViaCEP request failed with status ${response.status}`)
  }

  const data = (await response.json()) as ViaCepResponse
  if (data.erro) return null

  const address = formatViaCepAddress(data)
  return address ? { address } : null
}
