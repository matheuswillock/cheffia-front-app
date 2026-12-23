import { redirect } from "next/navigation"
import { resolveDashboardLandingPath } from "@/business/auth/dashboardLanding"
import { getPrismaClient } from "@/server/infra/prisma/client"
import { verifySessionServer } from "@/utils/supabase/server"

export const dynamic = "force-dynamic"

export default async function DashboardIndexPage() {
  const user = await verifySessionServer()
  const db = getPrismaClient()

  const destination = await resolveDashboardLandingPath(user.id, (userId) =>
    db.restaurantMembership.findFirst({
      where: { userId, status: "active" },
      select: { restaurant: { select: { slug: true } } },
      orderBy: { createdAt: "asc" },
    })
  )

  redirect(destination)
}
