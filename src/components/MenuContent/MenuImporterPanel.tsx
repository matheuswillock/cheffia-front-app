"use client"

import { useState } from "react"
import type { DraftMenuItem } from "@/business/importer/menuImporter"
import { notify } from "@/lib/toast"

type ImportJobView = {
  id: string
  status: string
  draftItems: DraftMenuItem[]
  warnings: string[]
}

export function MenuImporterPanel({ restaurantSlug }: { restaurantSlug: string }) {
  const [csvText, setCsvText] = useState("")
  const [job, setJob] = useState<ImportJobView | null>(null)
  const [busy, setBusy] = useState(false)

  async function handleImport(event: React.FormEvent) {
    event.preventDefault()
    if (!csvText.trim() || busy) return
    setBusy(true)
    try {
      const res = await fetch(`/api/restaurants/${restaurantSlug}/imports`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": `csv-import-${Date.now()}`,
        },
        body: JSON.stringify({ sourceType: "csv", rawPayload: csvText }),
      })
      const data = (await res.json()) as { job?: ImportJobView; message?: string }
      if (!res.ok || !data.job) {
        notify.error(data.message ?? "Falha ao importar cardápio.")
        return
      }
      setJob(data.job)
      notify.success("Rascunho de importação gerado para revisão.")
    } catch {
      notify.error("Falha ao importar cardápio.")
    } finally {
      setBusy(false)
    }
  }

  async function handleApprove() {
    if (!job || busy) return
    setBusy(true)
    try {
      const res = await fetch(`/api/restaurants/${restaurantSlug}/imports/${job.id}`, {
        method: "POST",
      })
      const data = (await res.json()) as { job?: ImportJobView; message?: string }
      if (!res.ok || !data.job) {
        notify.error(data.message ?? "Falha ao aprovar rascunho.")
        return
      }
      setJob(data.job)
      notify.success("Cardápio importado e publicado!")
    } catch {
      notify.error("Falha ao aprovar rascunho.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <section aria-label="Importador de cardápio" className="rounded-xl border border-border bg-card p-6 text-sm">
      <h2 className="text-lg font-semibold">Importar cardápio (CSV / Excel / Link)</h2>
      <form onSubmit={(e) => void handleImport(e)} className="mt-3 space-y-3">
        <label htmlFor="menu-import-csv" className="block text-xs text-muted-foreground">
          Cole linhas CSV (categoria,nome,descrição,preço,url_imagem)
        </label>
        <textarea
          id="menu-import-csv"
          rows={4}
          value={csvText}
          onChange={(e) => setCsvText(e.target.value)}
          placeholder="Lanches,Burger Clássico,Pão e carne,32.90,https://exemplo.com/burger.jpg"
          className="w-full rounded-md border border-border bg-background p-2 font-mono text-xs"
        />
        <button
          type="submit"
          disabled={busy || !csvText.trim()}
          className="rounded-lg bg-primary px-4 py-2 font-medium text-primary-foreground disabled:opacity-50"
        >
          {busy ? "Processando…" : "Gerar rascunho"}
        </button>
      </form>

      {job && (
        <div className="mt-4 space-y-2 border-t pt-4">
          <p role="status">
            Status: <strong>{job.status}</strong> ({job.draftItems.length} itens)
          </p>
          {job.warnings.length > 0 && (
            <ul className="list-disc pl-5 text-xs text-muted-foreground">
              {job.warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          )}
          {job.status === "draft_ready" && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleApprove()}
              className="rounded-lg border border-primary px-4 py-2 font-medium"
            >
              Aprovar e publicar cardápio
            </button>
          )}
        </div>
      )}
    </section>
  )
}
