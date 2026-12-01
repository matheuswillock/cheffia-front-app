"use client"

import { useCallback, useEffect, useState } from "react"
import { toast } from "sonner"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

type MemberItem = {
  id: string
  userId: string
  role: string
  status: string
}

type InviteItem = {
  id: string
  email: string
  role: string
  status: string
  expiresAt: string
}

export function TeamManager({ restaurantSlug }: { restaurantSlug: string }) {
  const [members, setMembers] = useState<MemberItem[]>([])
  const [invites, setInvites] = useState<InviteItem[]>([])
  const [loading, setLoading] = useState(true)
  const [email, setEmail] = useState("")
  const [role, setRole] = useState<"manager" | "kitchen" | "waiter">("kitchen")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const loadTeam = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const response = await fetch(`/api/restaurants/${restaurantSlug}/team`)
      const data = (await response.json()) as {
        members?: MemberItem[]
        invites?: InviteItem[]
      }
      if (!response.ok) {
        setError("Não foi possível carregar a equipe.")
        return
      }
      setMembers(data.members ?? [])
      setInvites(data.invites ?? [])
    } catch {
      setError("Erro de conexão ao carregar a equipe.")
    } finally {
      setLoading(false)
    }
  }, [restaurantSlug])

  useEffect(() => {
    void loadTeam()
  }, [loadTeam])

  async function handleInvite(event: React.FormEvent) {
    event.preventDefault()
    setBusy(true)
    try {
      const response = await fetch(`/api/restaurants/${restaurantSlug}/team/invites`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, role }),
      })
      const data = (await response.json()) as { invite?: InviteItem }
      if (!response.ok || !data.invite) {
        toast.error("Não foi possível enviar o convite.")
        return
      }
      setInvites((prev) => [data.invite!, ...prev])
      setEmail("")
      toast.success("Convite enviado com validade de 48 horas.")
    } finally {
      setBusy(false)
    }
  }

  async function handleRevoke(inviteId: string) {
    setBusy(true)
    try {
      const response = await fetch(
        `/api/restaurants/${restaurantSlug}/team/invites/${inviteId}/revoke`,
        { method: "POST" },
      )
      if (!response.ok) {
        toast.error("Não foi possível revogar o convite.")
        return
      }
      setInvites((prev) =>
        prev.map((item) => (item.id === inviteId ? { ...item, status: "revoked" } : item)),
      )
      toast.success("Convite revogado.")
    } finally {
      setBusy(false)
    }
  }

  async function handleResend(inviteId: string) {
    setBusy(true)
    try {
      const response = await fetch(
        `/api/restaurants/${restaurantSlug}/team/invites/${inviteId}/resend`,
        { method: "POST" },
      )
      const data = (await response.json()) as { invite?: InviteItem }
      if (!response.ok || !data.invite) {
        toast.error("Não foi possível reenviar o convite.")
        return
      }
      setInvites((prev) => [
        data.invite!,
        ...prev.map((item) => (item.id === inviteId ? { ...item, status: "superseded" } : item)),
      ])
      toast.success("Novo convite emitido (anterior substituído).")
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-6">
      <Card className="border-border bg-card text-card-foreground">
        <CardHeader>
          <CardTitle className="font-clash text-xl">Convidar membro</CardTitle>
          <CardDescription>Convites expiram em 48 horas e podem ser revogados ou reenviados.</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={(e) => void handleInvite(e)} className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="invite-email">Email do convidado</Label>
              <Input
                id="invite-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="invite-role">Papel</Label>
              <select
                id="invite-role"
                value={role}
                onChange={(e) => setRole(e.target.value as "manager" | "kitchen" | "waiter")}
                className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm"
              >
                <option value="kitchen">Cozinha</option>
                <option value="waiter">Garçom</option>
                <option value="manager">Gerente</option>
              </select>
            </div>
            <div className="sm:col-span-3">
              <Button type="submit" disabled={busy}>
                Enviar convite
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card className="border-border bg-card text-card-foreground">
        <CardHeader>
          <CardTitle className="font-clash text-xl">Equipe e convites</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          {loading ? (
            <p className="text-sm text-muted-foreground">Carregando equipe...</p>
          ) : (
            <>
              <div className="space-y-2">
                <h2 className="text-sm font-medium">Membros ({members.length})</h2>
                <ul className="space-y-2">
                  {members.map((member) => (
                    <li
                      key={member.id}
                      className="flex items-center justify-between rounded-md border border-border px-3 py-2 text-sm"
                    >
                      <span className="font-mono text-xs">{member.userId}</span>
                      <Badge variant="outline">{member.role}</Badge>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="space-y-2">
                <h2 className="text-sm font-medium">Convites ({invites.length})</h2>
                <ul className="space-y-2">
                  {invites.map((invite) => (
                    <li
                      key={invite.id}
                      className="flex flex-col gap-2 rounded-md border border-border p-3 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div>
                        <p className="text-sm font-medium">{invite.email}</p>
                        <p className="text-xs text-muted-foreground">
                          {invite.role} · {invite.status}
                        </p>
                      </div>
                      {invite.status === "pending" && (
                        <div className="flex gap-2">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={busy}
                            onClick={() => void handleResend(invite.id)}
                          >
                            Reenviar
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={busy}
                            onClick={() => void handleRevoke(invite.id)}
                          >
                            Revogar
                          </Button>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
