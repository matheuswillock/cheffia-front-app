"use client"

import { useState } from "react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"

type PublicReservationFormProps = {
  restaurantSlug: string
  restaurantName: string
}

export function PublicReservationForm({
  restaurantSlug,
  restaurantName,
}: PublicReservationFormProps) {
  const [customerName, setCustomerName] = useState("")
  const [customerPhone, setCustomerPhone] = useState("")
  const [customerEmail, setCustomerEmail] = useState("")
  const [partySize, setPartySize] = useState("2")
  const [reservedFor, setReservedFor] = useState("")
  const [notes, setNotes] = useState("")
  const [submitting, setSubmitting] = useState(false)
  const [submittedId, setSubmittedId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault()
    setSubmitting(true)
    setError(null)

    try {
      const response = await fetch(`/api/public/restaurants/${restaurantSlug}/reservations`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          customerName,
          customerPhone,
          customerEmail: customerEmail || null,
          partySize: Number(partySize),
          reservedFor: new Date(reservedFor).toISOString(),
          notes: notes || null,
        }),
      })

      const data = (await response.json()) as {
        reservation?: { id: string }
        code?: string
      }

      if (!response.ok || !data.reservation) {
        const message =
          data.code === "PLAN_INSUFFICIENT" || data.code === "NO_SUBSCRIPTION"
            ? "Reservas online não estão habilitadas para este restaurante."
            : "Não foi possível enviar a solicitação de reserva. Verifique os dados."
        setError(message)
        toast.error(message)
        return
      }

      setSubmittedId(data.reservation.id)
      toast.success("Reserva solicitada com sucesso.")
    } catch {
      setError("Erro de conexão ao enviar sua reserva.")
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Card className="border-border bg-card text-card-foreground">
      <CardHeader>
        <CardTitle className="font-clash text-2xl">Reservar mesa — {restaurantName}</CardTitle>
        <CardDescription>
          Preencha os dados abaixo para solicitar uma reserva. A equipe do restaurante confirmará o horário.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {submittedId ? (
          <div className="space-y-3 rounded-md border border-border p-4">
            <p className="font-medium text-primary">Reserva solicitada</p>
            <p className="text-sm text-muted-foreground">
              Código da solicitação: <span className="font-mono">{submittedId}</span>
            </p>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setSubmittedId(null)
                setCustomerName("")
                setCustomerPhone("")
                setCustomerEmail("")
                setNotes("")
              }}
            >
              Fazer nova solicitação
            </Button>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}

            <div className="space-y-2">
              <Label htmlFor="res-name">Nome completo</Label>
              <Input
                id="res-name"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                required
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="res-phone">Telefone / WhatsApp</Label>
                <Input
                  id="res-phone"
                  type="tel"
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="res-email">Email (opcional)</Label>
                <Input
                  id="res-email"
                  type="email"
                  value={customerEmail}
                  onChange={(e) => setCustomerEmail(e.target.value)}
                />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="res-party">Pessoas</Label>
                <Input
                  id="res-party"
                  type="number"
                  min={1}
                  max={50}
                  value={partySize}
                  onChange={(e) => setPartySize(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="res-date">Data e hora</Label>
                <Input
                  id="res-date"
                  type="datetime-local"
                  value={reservedFor}
                  onChange={(e) => setReservedFor(e.target.value)}
                  required
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="res-notes">Observações (opcional)</Label>
              <Textarea
                id="res-notes"
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </div>

            <Button type="submit" disabled={submitting} className="w-full">
              {submitting ? "Enviando..." : "Solicitar reserva"}
            </Button>
          </form>
        )}
      </CardContent>
    </Card>
  )
}
