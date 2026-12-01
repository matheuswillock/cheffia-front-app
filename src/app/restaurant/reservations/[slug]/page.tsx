import { ReservationManager } from "@/components/Reservations/ReservationManager"

export const dynamic = "force-dynamic"

export default async function RestaurantReservationsPage({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  const { slug } = await params

  return (
    <main className="mx-auto max-w-4xl px-4 py-8">
      <h1 className="mb-6 font-clash text-2xl font-semibold">Gestão de reservas</h1>
      <ReservationManager restaurantSlug={slug} />
    </main>
  )
}
