"use client"

import { useState } from "react"
import { ALLOWED_REVIEW_TAGS, MAX_REVIEW_COMMENT_LENGTH } from "@/business/experience/orderReview"
import { notify } from "@/lib/toast"

const TAG_LABELS: Record<string, string> = {
  comida: "Comida",
  atendimento: "Atendimento",
  rapidez: "Rapidez",
  ambiente: "Ambiente",
  demora: "Demora",
  item_diferente: "Item diferente",
  problema_pedido: "Problema no pedido",
}

const STAR_LABELS: Record<number, string> = {
  1: "1 estrela — Muito ruim",
  2: "2 estrelas — Ruim",
  3: "3 estrelas — Regular",
  4: "4 estrelas — Bom",
  5: "5 estrelas — Excelente",
}

type OrderReviewCardProps = {
  orderId: string
  sessionId: string
  sessionToken: string
  source?: "qr" | "nfc"
}

export function OrderReviewCard({
  orderId,
  sessionId,
  sessionToken,
  source = "qr",
}: OrderReviewCardProps) {
  const [rating, setRating] = useState<number>(0)
  const [selectedTags, setSelectedTags] = useState<string[]>([])
  const [comment, setComment] = useState("")
  const [submitting, setSubmitting] = useState(false)
  const [dismissed, setDismissed] = useState(false)
  const [submittedResult, setSubmittedResult] = useState<{
    shouldPromptGoogleReview: boolean
    googleReviewUrl: string | null
  } | null>(null)

  if (dismissed) return null

  function toggleTag(tag: string) {
    setSelectedTags((current) =>
      current.includes(tag) ? current.filter((item) => item !== tag) : [...current, tag],
    )
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault()
    if (rating < 1 || rating > 5 || submitting) return

    setSubmitting(true)
    try {
      const response = await fetch(`/api/public/orders/${orderId}/review`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Table-Session-Id": sessionId,
          "X-Table-Session-Token": sessionToken,
        },
        body: JSON.stringify({
          rating,
          tags: selectedTags,
          comment: comment.trim() || undefined,
          source,
        }),
      })
      const payload = (await response.json()) as {
        shouldPromptGoogleReview?: boolean
        googleReviewUrl?: string | null
        message?: string
      }

      if (!response.ok) {
        notify.error(payload.message ?? "Não foi possível enviar sua avaliação.")
        return
      }

      setSubmittedResult({
        shouldPromptGoogleReview: Boolean(payload.shouldPromptGoogleReview),
        googleReviewUrl: payload.googleReviewUrl ?? null,
      })
      notify.success("Obrigado pela sua avaliação!")
    } catch {
      notify.error("Não foi possível enviar sua avaliação.")
    } finally {
      setSubmitting(false)
    }
  }

  async function handleGoogleClick() {
    await fetch(`/api/public/orders/${orderId}/review/google-click`, {
      method: "POST",
      headers: {
        "X-Table-Session-Id": sessionId,
        "X-Table-Session-Token": sessionToken,
      },
    }).catch(() => undefined)
  }

  if (submittedResult) {
    return (
      <section
        aria-label="Confirmação de avaliação"
        className="mt-4 rounded-xl border border-border bg-card p-4 text-sm"
      >
        <p className="font-medium">Obrigado! O restaurante recebeu seu feedback.</p>
        {submittedResult.shouldPromptGoogleReview && submittedResult.googleReviewUrl && (
          <div className="mt-3 flex flex-col gap-2">
            <p className="text-muted-foreground">Gostaria de avaliar no Google?</p>
            <a
              href={submittedResult.googleReviewUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => void handleGoogleClick()}
              className="inline-flex w-fit items-center rounded-lg bg-primary px-3 py-2 font-medium text-primary-foreground"
            >
              Avaliar no Google
            </a>
          </div>
        )}
      </section>
    )
  }

  return (
    <section
      aria-label="Avaliação do pedido"
      className="mt-4 rounded-xl border border-border bg-card p-4 text-sm"
    >
      <div className="flex items-start justify-between gap-2">
        <h3 className="font-semibold">Como foi sua experiência?</h3>
        <button
          type="button"
          onClick={() => setDismissed(true)}
          className="text-xs text-muted-foreground underline"
        >
          Agora não
        </button>
      </div>

      <form onSubmit={(e) => void handleSubmit(e)} className="mt-3 space-y-3">
        <fieldset>
          <legend className="sr-only">Nota de 1 a 5 estrelas</legend>
          <div className="flex flex-wrap gap-2">
            {[1, 2, 3, 4, 5].map((star) => (
              <button
                key={star}
                type="button"
                aria-label={STAR_LABELS[star]}
                aria-pressed={rating === star}
                onClick={() => setRating(star)}
                className={`rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors ${
                  rating >= star
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-background text-foreground"
                }`}
              >
                {star} ★
              </button>
            ))}
          </div>
        </fieldset>

        <fieldset>
          <legend className="mb-1 text-xs text-muted-foreground">Destaques (opcional)</legend>
          <div className="flex flex-wrap gap-1.5">
            {ALLOWED_REVIEW_TAGS.map((tag) => {
              const active = selectedTags.includes(tag)
              return (
                <button
                  key={tag}
                  type="button"
                  aria-pressed={active}
                  onClick={() => toggleTag(tag)}
                  className={`rounded-full border px-2.5 py-1 text-xs ${
                    active
                      ? "border-primary bg-primary/15 font-medium text-foreground"
                      : "border-border text-muted-foreground"
                  }`}
                >
                  {TAG_LABELS[tag] ?? tag}
                </button>
              )
            })}
          </div>
        </fieldset>

        <div>
          <label htmlFor={`review-comment-${orderId}`} className="mb-1 block text-xs text-muted-foreground">
            Comentário (opcional)
          </label>
          <textarea
            id={`review-comment-${orderId}`}
            rows={2}
            maxLength={MAX_REVIEW_COMMENT_LENGTH}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder="Conte como foi seu pedido..."
            className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
          />
        </div>

        <button
          type="submit"
          disabled={rating < 1 || submitting}
          className="w-full rounded-lg bg-primary px-4 py-2 font-medium text-primary-foreground disabled:opacity-50"
        >
          {submitting ? "Enviando avaliação…" : "Enviar avaliação"}
        </button>
      </form>
    </section>
  )
}
