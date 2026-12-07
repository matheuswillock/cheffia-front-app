import { CatalogManager } from "@/components/MenuContent/CatalogManager"

export const dynamic = "force-dynamic"

export default async function EditMenuPage({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  const { slug } = await params

  return (
    <main className="mx-auto max-w-4xl px-4 py-8">
      <h1 className="mb-6 font-clash text-2xl font-semibold">Gerenciar cardápio</h1>
      <CatalogManager restaurantSlug={slug} />
    </main>
  )
}
