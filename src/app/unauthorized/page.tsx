import { StatusPageCard } from "@/components/AuthContent/StatusPageCard"

export default function UnauthorizedPage() {
  return (
    <StatusPageCard
      eyebrow="Acesso restrito"
      tone="primary"
      title="Sessão necessária"
      description="Entre com sua conta para acessar esta área do Cheffia."
      primaryHref="/sign-in"
      primaryLabel="Entrar no app"
    />
  )
}
