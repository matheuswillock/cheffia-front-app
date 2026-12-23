"use client"

import { useState } from "react"
import { notify } from "@/lib/toast"

type ConsumerPaymentMethodChoice = "card" | "wallet" | "pix" | "cash"

type ConsumerCheckoutPanelProps = {
  orderId: string
  totalCents: number
  currency?: string
  sessionId: string
  sessionToken: string
  enabled: boolean
}

export function ConsumerCheckoutPanel({
  orderId,
  totalCents,
  currency = "BRL",
  sessionId,
  sessionToken,
  enabled,
}: ConsumerCheckoutPanelProps) {
  const [method, setMethod] = useState<ConsumerPaymentMethodChoice>("card")
  const [submitting, setSubmitting] = useState(false)
  const [paymentStatus, setPaymentStatus] = useState<string | null>(null)

  if (!enabled) return null

  async function handlePay() {
    if (submitting) return
    setSubmitting(true)
    try {
      const res = await fetch(`/api/public/orders/${orderId}/payment`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": `pay-${orderId}-${method}`,
          "X-Table-Session-Id": sessionId,
          "X-Table-Session-Token": sessionToken,
        },
        body: JSON.stringify({ method }),
      })
      const data = (await res.json()) as { status?: string; message?: string }
      if (!res.ok) {
        notify.error(data.message ?? "Não foi possível iniciar o pagamento.")
        return
      }
      setPaymentStatus(data.status ?? "pending")
      notify.success(
        method === "cash"
          ? "Pagamento em dinheiro registrado para conferência no caixa."
          : "Pagamento iniciado via Stripe.",
      )
    } catch {
      notify.error("Não foi possível iniciar o pagamento.")
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <section
      aria-label="Pagamento da comanda"
      className="mt-4 rounded-xl border border-border bg-card p-4 text-sm"
    >
      <h3 className="font-semibold">Pagar comanda</h3>
      <p className="mt-1 text-xs text-muted-foreground">
        Total:{" "}
        {new Intl.NumberFormat("pt-BR", { style: "currency", currency }).format(totalCents / 100)}
      </p>

      <div className="mt-3 grid grid-cols-2 gap-2" role="radiogroup" aria-label="Forma de pagamento">
        {(
          [
            ["card", "Cartão"],
            ["wallet", "Apple / Google Pay"],
            ["pix", "PIX"],
            ["cash", "Dinheiro"],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={method === value}
            onClick={() => setMethod(value)}
            className={`rounded-lg border px-3 py-2 text-xs font-medium ${
              method === value ? "border-primary bg-primary text-primary-foreground" : "border-border"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <button
        type="button"
        disabled={submitting}
        onClick={() => void handlePay()}
        className="mt-3 w-full rounded-lg bg-primary px-4 py-2 font-medium text-primary-foreground disabled:opacity-50"
      >
        {submitting ? "Processando…" : "Confirmar pagamento"}
      </button>

      {paymentStatus && (
        <p role="status" className="mt-2 text-xs text-muted-foreground">
          Status do pagamento: <strong>{paymentStatus}</strong>
        </p>
      )}
    </section>
  )
}
