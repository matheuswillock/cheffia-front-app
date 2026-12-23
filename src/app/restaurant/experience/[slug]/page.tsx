import { ExperienceManager } from "@/components/Experience/ExperienceManager"

export const dynamic = "force-dynamic"

export default async function ExperiencePage({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  const { slug } = await params
  return <ExperienceManager restaurantSlug={slug} />
}
