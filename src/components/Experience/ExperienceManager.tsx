"use client"

import { useEffect, useState } from "react"
import { Field, FieldControl, FieldGroup, FieldLabel } from "@/components/smoothui/field"
import { notify } from "@/lib/toast"

type BrandHubState = {
  tagline: string
  googleReviewUrl: string
  wifiSsid: string
  wifiPassword: string
  visualMenuEnabled: boolean
}

type ReviewSummary = {
  totalReviews: number
  averageRating: number
  distribution: Record<1 | 2 | 3 | 4 | 5, number>
  topTags: Array<{ tag: string; count: number }>
  googleClicks: number
}

type RecentReview = {
  id: string
  rating: number
  tags: string[]
  comment: string | null
  createdAt: string
}

export function ExperienceManager({ restaurantSlug }: { restaurantSlug: string }) {
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [hub, setHub] = useState<BrandHubState>({
    tagline: "",
    googleReviewUrl: "",
    wifiSsid: "",
    wifiPassword: "",
    visualMenuEnabled: false,
  })
  const [summary, setSummary] = useState<ReviewSummary | null>(null)
  const [recentReviews, setRecentReviews] = useState<RecentReview[]>([])
  const [funnel, setFunnel] = useState<Record<string, number>>({})

  useEffect(() => {
    let active = true
    async function load() {
      setLoading(true)
      try {
        const res = await fetch(`/api/restaurants/${restaurantSlug}/experience`)
        if (!res.ok) throw new Error("LOAD_FAILED")
        const data = (await res.json()) as {
          brandHub: {
            tagline: string | null
            googleReviewUrl: string | null
            wifiSsid: string | null
            wifiPassword: string | null
            visualMenuEnabled: boolean
          }
          reviewSummary: ReviewSummary
          recentReviews: RecentReview[]
          journeyFunnel: Record<string, number>
        }
        if (!active) return
        setHub({
          tagline: data.brandHub.tagline ?? "",
          googleReviewUrl: data.brandHub.googleReviewUrl ?? "",
          wifiSsid: data.brandHub.wifiSsid ?? "",
          wifiPassword: data.brandHub.wifiPassword ?? "",
          visualMenuEnabled: data.brandHub.visualMenuEnabled,
        })
        setSummary(data.reviewSummary)
        setRecentReviews(data.recentReviews)
        setFunnel(data.journeyFunnel)
      } catch {
        if (active) notify.error("Não foi possível carregar os dados de experiência.")
      } finally {
        if (active) setLoading(false)
      }
    }
    void load()
    return () => {
      active = false
    }
  }, [restaurantSlug])

  async function handleSave(event: React.FormEvent) {
    event.preventDefault()
    if (saving) return
    setSaving(true)
    try {
      await notify.promise(
        fetch(`/api/restaurants/${restaurantSlug}/experience`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(hub),
        }).then(async (res) => {
          if (!res.ok) {
            const err = (await res.json()) as { message?: string }
            throw new Error(err.message ?? "Erro ao salvar configurações")
          }
          return res.json()
        }),
        {
          loading: "Salvando Hub de marca...",
          success: "Configurações de experiência atualizadas.",
          error: (err: unknown) => (err instanceof Error ? err.message : "Erro ao salvar."),
        },
      )
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return <p className="p-6 text-sm text-muted-foreground">Carregando experiência...</p>
  }

  return (
    <main className="mx-auto max-w-4xl space-y-8 p-6">
      <header>
        <h1 className="text-2xl font-bold">Experiência & Hub de Marca</h1>
        <p className="text-sm text-muted-foreground">
          Configure o hub público, modo visual do cardápio e acompanhe avaliações e funil.
        </p>
      </header>

      <section className="rounded-xl border border-border bg-card p-6">
        <h2 className="mb-4 text-lg font-semibold">Hub público e Modo Visual</h2>
        <form onSubmit={(e) => void handleSave(e)} className="space-y-4">
          <FieldGroup>
            <Field controlId="hub-tagline">
              <FieldLabel>Tagline do restaurante</FieldLabel>
              <FieldControl>
                <input
                  type="text"
                  value={hub.tagline}
                  onChange={(e) => setHub((h) => ({ ...h, tagline: e.target.value }))}
                  placeholder="Ex.: Massa artesanal feita na hora"
                  className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
                />
              </FieldControl>
            </Field>

            <Field controlId="hub-google-url">
              <FieldLabel>Link do Google Review</FieldLabel>
              <FieldControl>
                <input
                  type="url"
                  value={hub.googleReviewUrl}
                  onChange={(e) => setHub((h) => ({ ...h, googleReviewUrl: e.target.value }))}
                  placeholder="https://g.page/r/..."
                  className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
                />
              </FieldControl>
            </Field>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field controlId="hub-wifi-ssid">
                <FieldLabel>Wi-Fi (rede)</FieldLabel>
                <FieldControl>
                  <input
                    type="text"
                    value={hub.wifiSsid}
                    onChange={(e) => setHub((h) => ({ ...h, wifiSsid: e.target.value }))}
                    placeholder="Cheffia_Guest"
                    className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
                  />
                </FieldControl>
              </Field>
              <Field controlId="hub-wifi-pass">
                <FieldLabel>Wi-Fi (senha)</FieldLabel>
                <FieldControl>
                  <input
                    type="text"
                    value={hub.wifiPassword}
                    onChange={(e) => setHub((h) => ({ ...h, wifiPassword: e.target.value }))}
                    placeholder="Opcional"
                    className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
                  />
                </FieldControl>
              </Field>
            </div>
          </FieldGroup>

          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={hub.visualMenuEnabled}
              onChange={(e) => setHub((h) => ({ ...h, visualMenuEnabled: e.target.checked }))}
            />
            <span>Habilitar modo visual do cardápio (sempre com modo lista acessível)</span>
          </label>

          <button
            type="submit"
            disabled={saving}
            className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50"
          >
            {saving ? "Salvando…" : "Salvar configurações"}
          </button>
        </form>
      </section>

      <section className="grid gap-4 sm:grid-cols-2">
        <div className="rounded-xl border border-border bg-card p-6">
          <h2 className="text-lg font-semibold">Avaliações pós-entrega</h2>
          {summary ? (
            <div className="mt-3 space-y-2 text-sm">
              <p>
                Nota média: <strong>{summary.averageRating.toFixed(1)}</strong> ({summary.totalReviews}{" "}
                avaliações)
              </p>
              <p className="text-muted-foreground">
                Cliques no Google Review: <strong>{summary.googleClicks}</strong>
              </p>
              {recentReviews.length > 0 && (
                <ul className="mt-3 space-y-2 border-t pt-3">
                  {recentReviews.slice(0, 5).map((r) => (
                    <li key={r.id} className="text-xs">
                      <span className="font-semibold">{r.rating}★</span>{" "}
                      {r.comment ? `— ${r.comment}` : "(sem comentário)"}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : null}
        </div>

        <div className="rounded-xl border border-border bg-card p-6">
          <h2 className="text-lg font-semibold">Funil anônimo</h2>
          <dl className="mt-3 space-y-1.5 text-sm">
            <div className="flex justify-between">
              <dt className="text-muted-foreground">Aberturas (tap_open)</dt>
              <dd className="font-medium">{funnel.tap_open ?? 0}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-muted-foreground">Pedidos criados (order_created)</dt>
              <dd className="font-medium">{funnel.order_created ?? 0}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-muted-foreground">Avaliações enviadas</dt>
              <dd className="font-medium">{funnel.review_submitted ?? 0}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-muted-foreground">Cliques Google Review</dt>
              <dd className="font-medium">{funnel.google_review_clicked ?? 0}</dd>
            </div>
          </dl>
        </div>
      </section>
    </main>
  )
}
