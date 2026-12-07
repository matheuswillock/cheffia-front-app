"use client"

import { useCallback, useEffect, useState } from "react"
import { toast } from "sonner"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"

type ReservationItem = {
  id: string
  customerName: string
  customerPhone: string
  partySize: number
  reservedFor: string
  status: "pending" | "confirmed" | "cancelled" | "seated" | "no_show"
  notes: string | null
}

const STATUS_LABELS: Record<ReservationItem["status"], string> = {
  pending: "Pendente",
  confirmed: "Confirmada",
  cancelled: "Cancelada",
  seated: "Acomodada",
  no_show: "Não compareceu",
}

export function ReservationManager({ restaurantSlug }: { restaurantSlug: string }) {
  const [reservations, setReservations] = useState<ReservationItem[]>([])
  const [loading, setLoading] = useState(true)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const loadReservations = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const response = await fetch(`/api/restaurants/${restaurantSlug}/reservations`)
      const data = (await response.json()) as { reservations?: ReservationItem[]; code?: string }
      if (!response.ok) {
        setError(
          data.code === "PLAN_INSUFFICIENT"
            ? "Reservas exigem o plano Pro ou Complete."
            : "Não foi possível carregar as reservas.",
        )
        return
      }
      setReservations(data.reservations ?? [])
    } catch {
      setError("Erro de conexão ao carregar as reservas.")
    } finally {
      setLoading(false)
    }
  }, [restaurantSlug])

  useEffect(() => {
    void loadReservations()
  }, [loadReservations])

  async function updateStatus(reservationId: string, status: ReservationItem["status"]) {
    setBusyId(reservationId)
    try {
      const response = await fetch(
        `/api/restaurants/${restaurantSlug}/reservations/${reservationId}`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ status }),
        },
      )
      const data = (await response.json()) as { reservation?: { id: string; status: ReservationItem["status"] } }
      if (!response.ok || !data.reservation) {
        toast.error("Não foi possível atualizar a reserva.")
        return
      }
      setReservations((prev) =>
        prev.map((item) =>
          item.id === reservationId ? { ...item, status: data.reservation!.status } : item,
        ),
      )
      toast.success(`Reserva ${STATUS_LABELS[data.reservation.status].toLowerCase()}.`)
    } finally {
      setBusyId(null)
    }
  }

  return (
    <Card className="border-border bg-card text-card-foreground">
      <CardHeader>
        <CardTitle className="font-clash text-xl">Reservas de mesa</CardTitle>
        <CardDescription>Confirme, acomode ou cancele solicitações de reserva.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}

        {loading ? (
          <p className="text-sm text-muted-foreground">Carregando reservas...</p>
        ) : reservations.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhuma reserva registrada.</p>
        ) : (
          <ul className="space-y-3">
            {reservations.map((item) => (
              <li
                key={item.id}
                className="flex flex-col gap-3 rounded-md border border-border p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="font-medium">{item.customerName}</span>
                    <Badge variant="outline">{STATUS_LABELS[item.status]}</Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {item.partySize} pessoas · {item.customerPhone} ·{" "}
                    {new Date(item.reservedFor).toLocaleString("pt-BR")}
                  </p>
                  {item.notes && <p className="text-xs text-muted-foreground">{item.notes}</p>}
                </div>

                <div className="flex flex-wrap gap-2">
                  {item.status === "pending" && (
                    <>
                      <Button
                        type="button"
                        size="sm"
                        disabled={busyId === item.id}
                        onClick={() => void updateStatus(item.id, "confirmed")}
                      >
                        Confirmar
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={busyId === item.id}
                        onClick={() => void updateStatus(item.id, "cancelled")}
                      >
                        Cancelar
                      </Button>
                    </>
                  )}
                  {item.status === "confirmed" && (
                    <>
                      <Button
                        type="button"
                        size="sm"
                        disabled={busyId === item.id}
                        onClick={() => void updateStatus(item.id, "seated")}
                      >
                        Acomodar
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={busyId === item.id}
                        onClick={() => void updateStatus(item.id, "no_show")}
                      >
                        Não compareceu
                      </Button>
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}
