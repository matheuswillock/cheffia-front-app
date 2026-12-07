import Link from "next/link"

export default function AccountPage() {
  return (
    <main className="mx-auto max-w-2xl space-y-4 px-4 py-8">
      <h1 className="font-clash text-2xl font-semibold">Conta</h1>
      <p className="text-sm text-muted-foreground">
        Gerencie as configurações de acesso e segurança da sua conta.
      </p>
      <Link
        href="/restaurant/account/security"
        className="inline-flex items-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground"
      >
        Segurança e MFA
      </Link>
    </main>
  )
}
