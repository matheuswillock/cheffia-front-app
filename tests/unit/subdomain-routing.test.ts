import { describe, expect, mock, test } from "bun:test"
import { NextRequest } from "next/server"

const getClaimsMock = mock(async () => ({ data: null as { claims: Record<string, unknown> } | null, error: null }))

mock.module("@supabase/ssr", () => ({
  createServerClient: () => ({
    auth: {
      getClaims: getClaimsMock,
    },
  }),
}))

const { extractTenantSubdomain, updateSession, isPublicPathname } = await import(
  "@/utils/supabase/middleware"
)

function makeHostRequest(host: string, path: string, requestId = "req-sub-1") {
  return new NextRequest(`https://${host}${path}`, {
    headers: {
      host,
      "X-Request-Id": requestId,
    },
  })
}

describe("M4.5 — Subdomain routing in middleware", () => {
  test("extracts tenant slug from *.cheffia.app and *.localhost while ignoring apex and reserved hosts", () => {
    expect(extractTenantSubdomain("bistro-demo.cheffia.app")).toBe("bistro-demo")
    expect(extractTenantSubdomain("cantina.cheffia.app:443")).toBe("cantina")
    expect(extractTenantSubdomain("bistro-demo.localhost:3000")).toBe("bistro-demo")

    expect(extractTenantSubdomain("cheffia.app")).toBeNull()
    expect(extractTenantSubdomain("www.cheffia.app")).toBeNull()
    expect(extractTenantSubdomain("app.cheffia.app")).toBeNull()
    expect(extractTenantSubdomain("api.cheffia.app")).toBeNull()
    expect(extractTenantSubdomain("localhost:3000")).toBeNull()
    expect(extractTenantSubdomain("cheffia-git-main.vercel.app")).toBeNull()
  })

  test("recognizes public reservation route /restaurant/menu/[slug]/reservas", () => {
    expect(isPublicPathname("/restaurant/menu/bistro-demo/reservas")).toBe(true)
    expect(isPublicPathname("/restaurant/reservations/bistro-demo")).toBe(false)
  })

  test("rewrites <slug>.cheffia.app/ to /restaurant/menu/<slug> without requiring auth", async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:54321"
    process.env.SUPABASE_ANON_KEY = "anon-key"
    getClaimsMock.mockResolvedValueOnce({ data: null, error: null })

    const response = await updateSession(makeHostRequest("bistro-demo.cheffia.app", "/"))

    expect(response.status).toBe(200)
    expect(response.headers.get("x-middleware-rewrite")).toBe(
      "https://bistro-demo.cheffia.app/restaurant/menu/bistro-demo",
    )
    expect(response.headers.get("X-Request-Id")).toBe("req-sub-1")
  })

  test("rewrites <slug>.cheffia.app/reservas to /restaurant/menu/<slug>/reservas", async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:54321"
    process.env.SUPABASE_ANON_KEY = "anon-key"
    getClaimsMock.mockResolvedValueOnce({ data: null, error: null })

    const response = await updateSession(makeHostRequest("bistro-demo.cheffia.app", "/reservas"))

    expect(response.status).toBe(200)
    expect(response.headers.get("x-middleware-rewrite")).toBe(
      "https://bistro-demo.cheffia.app/restaurant/menu/bistro-demo/reservas",
    )
  })
})
