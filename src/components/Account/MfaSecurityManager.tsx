"use client"

import { useCallback, useEffect, useState } from "react"
import { toast } from "sonner"
import { createClient } from "@/utils/supabase/client"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

type TotpFactor = {
  id: string
  friendly_name?: string
  status?: string
}

type PendingEnrollment = {
  factorId: string
  qrCode: string
  secret: string
}

export function MfaSecurityManager() {
  const [factors, setFactors] = useState<TotpFactor[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [pending, setPending] = useState<PendingEnrollment | null>(null)
  const [code, setCode] = useState("")
  const [error, setError] = useState<string | null>(null)

  const loadFactors = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const supabase = await createClient()
      const { data, error: listError } = await supabase.auth.mfa.listFactors()
      if (listError) {
        setError(listError.message)
      } else {
        setFactors((data?.totp ?? []) as TotpFactor[])
      }
    } catch {
      setError("Não foi possível carregar os fatores de autenticação.")
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadFactors()
  }, [loadFactors])

  async function handleEnroll() {
    setBusy(true)
    setError(null)
    try {
      const supabase = await createClient()
      const { data, error: enrollError } = await supabase.auth.mfa.enroll({
        factorType: "totp",
        friendlyName: "Cheffia Authenticator",
      })
      if (enrollError || !data) {
        setError(enrollError?.message ?? "Falha ao iniciar configuração de MFA.")
        return
      }
      setPending({
        factorId: data.id,
        qrCode: data.totp.qr_code,
        secret: data.totp.secret,
      })
    } finally {
      setBusy(false)
    }
  }

  async function handleVerify(event: React.FormEvent) {
    event.preventDefault()
    if (!pending || code.trim().length < 6) return

    setBusy(true)
    setError(null)
    try {
      const supabase = await createClient()
      const { error: verifyError } = await supabase.auth.mfa.challengeAndVerify({
        factorId: pending.factorId,
        code: code.trim(),
      })
      if (verifyError) {
        setError(verifyError.message)
        toast.error("Código inválido. Verifique o aplicativo autenticador.")
        return
      }
      setPending(null)
      setCode("")
      toast.success("Autenticação em dois fatores ativada.")
      await loadFactors()
    } finally {
      setBusy(false)
    }
  }

  async function handleUnenroll(factorId: string) {
    setBusy(true)
    setError(null)
    try {
      const supabase = await createClient()
      const { error: unenrollError } = await supabase.auth.mfa.unenroll({ factorId })
      if (unenrollError) {
        setError(unenrollError.message)
        toast.error("Não foi possível remover o fator MFA.")
        return
      }
      toast.success("Fator MFA removido.")
      await loadFactors()
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card className="border-border bg-card text-card-foreground">
      <CardHeader>
        <CardTitle className="font-clash text-xl">Autenticação em dois fatores (MFA)</CardTitle>
        <CardDescription>
          Obrigatória para ações sensíveis de owner e administradores da conta.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}

        {loading ? (
          <p className="text-sm text-muted-foreground">Carregando configuração de segurança...</p>
        ) : (
          <>
            {factors.length > 0 ? (
              <ul className="space-y-2">
                {factors.map((factor) => (
                  <li
                    key={factor.id}
                    className="flex items-center justify-between rounded-md border border-border px-4 py-3"
                  >
                    <div>
                      <p className="text-sm font-medium">
                        {factor.friendly_name || "Autenticador TOTP"}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Status: {factor.status === "verified" ? "Ativo" : "Pendente"}
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={busy}
                      onClick={() => void handleUnenroll(factor.id)}
                    >
                      Remover MFA
                    </Button>
                  </li>
                ))}
              </ul>
            ) : !pending ? (
              <div className="space-y-3">
                <p className="text-sm text-muted-foreground">
                  Nenhum autenticador TOTP configurado nesta conta.
                </p>
                <Button type="button" disabled={busy} onClick={() => void handleEnroll()}>
                  Ativar MFA
                </Button>
              </div>
            ) : null}

            {pending && (
              <form onSubmit={(e) => void handleVerify(e)} className="space-y-4 rounded-md border border-border p-4">
                <div className="space-y-2">
                  <p className="text-sm font-medium">
                    Escaneie o QR Code no seu aplicativo autenticador ou use a chave manual:
                  </p>
                  {pending.qrCode && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={pending.qrCode}
                      alt="QR Code para configuração de MFA TOTP"
                      className="h-40 w-40 rounded-md border border-border bg-white p-2"
                    />
                  )}
                  <p className="font-mono text-xs text-muted-foreground break-all">
                    Chave secreta: {pending.secret}
                  </p>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="mfa-totp-code">Código de verificação</Label>
                  <Input
                    id="mfa-totp-code"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    placeholder="000000"
                    maxLength={6}
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    required
                  />
                </div>

                <div className="flex gap-2">
                  <Button type="submit" disabled={busy || code.trim().length < 6}>
                    Confirmar código
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={busy}
                    onClick={() => {
                      setPending(null)
                      setCode("")
                    }}
                  >
                    Cancelar
                  </Button>
                </div>
              </form>
            )}
          </>
        )}
      </CardContent>
    </Card>
  )
}
