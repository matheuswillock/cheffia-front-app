import { TeamManager } from "@/components/Team/TeamManager"

export const dynamic = "force-dynamic"

export default async function RestaurantTeamPage({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  const { slug } = await params

  return (
    <main className="mx-auto max-w-4xl px-4 py-8">
      <h1 className="mb-6 font-clash text-2xl font-semibold">Gestão de equipe</h1>
      <TeamManager restaurantSlug={slug} />
    </main>
  )
}
