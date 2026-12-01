import { notFound } from "next/navigation"
import { getPrismaClient } from "@/server/infra/prisma/client"
import { PublicReservationForm } from "@/components/Reservations/PublicReservationForm"

export const dynamic = "force-dynamic"

export default async function PublicRestaurantReservationPage({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  const { slug } = await params
  const db = getPrismaClient()
  const restaurant = await db.restaurant.findFirst({
    where: { slug, isActive: true },
    select: { name: true, slug: true },
  })

  if (!restaurant || !restaurant.slug) {
    notFound()
  }

  return (
    <main className="mx-auto max-w-xl px-4 py-8">
      <PublicReservationForm
        restaurantSlug={restaurant.slug}
        restaurantName={restaurant.name}
      />
    </main>
  )
}
