import { describe, expect, mock, test } from "bun:test"
import { resolveDashboardLandingPath } from "@/business/auth/dashboardLanding"

describe("resolveDashboardLandingPath", () => {
  test("redirects to /dashboard/[slug] when the user has an active restaurant membership", async () => {
    const findFirst = mock(async () => ({ restaurant: { slug: "bistro-central" } }))
    const path = await resolveDashboardLandingPath("user-1", findFirst)

    expect(path).toBe("/dashboard/bistro-central")
    expect(findFirst).toHaveBeenCalledWith("user-1")
  })

  test("redirects to /register/restaurant when the user has no active restaurant membership", async () => {
    const findFirst = mock(async () => null)
    const path = await resolveDashboardLandingPath("user-2", findFirst)

    expect(path).toBe("/register/restaurant")
  })
})
