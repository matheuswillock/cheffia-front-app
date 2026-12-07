'use client'

import { Suspense } from 'react'
import { useSearchParams } from 'next/navigation'
import { StatusPageCard } from '@/components/AuthContent/StatusPageCard'

function ErrorContent() {
  const searchParams = useSearchParams()
  const code = searchParams.get('code')
  const description =
    code === 'invalid-credentials'
      ? 'Não foi possível entrar. Confira seu email e senha.'
      : code === 'account-creation'
        ? 'Não foi possível criar sua conta. Confira os dados e tente novamente.'
        : 'Não foi possível concluir agora. Tente novamente.'

  return (
    <StatusPageCard
      eyebrow="Algo deu errado"
      tone="destructive"
      title="Algo não saiu como esperado"
      description={description}
      primaryHref="/sign-in"
      primaryLabel="Tentar novamente"
    />
  )
}

export default function ErrorPage() {
  return (
    <Suspense fallback={null}>
      <ErrorContent />
    </Suspense>
  )
}
