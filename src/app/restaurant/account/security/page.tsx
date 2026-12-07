import { MfaSecurityManager } from "@/components/Account/MfaSecurityManager"

export const dynamic = "force-dynamic"

export default function AccountSecurityPage() {
  return (
    <main className="mx-auto max-w-2xl px-4 py-8">
      <h1 className="mb-6 font-clash text-2xl font-semibold">Segurança da conta</h1>
      <MfaSecurityManager />
    </main>
  )
}
