import { describe, expect, mock, test } from "bun:test"
import { NextRequest } from "next/server"

const getClaimsMock = mock(async () => ({ data: null as { claims: Record<string, unknown> } | null, error: null }))
const getUserMock = mock(async () => ({ data: { user: null }, error: null }))

mock.module("@supabase/ssr", () => ({
  createServerClient: () => ({
    auth: {
      getClaims: getClaimsMock,
      getUser: getUserMock,
    },
  }),
}))

const { updateSession, isPublicPathname } = await import("@/utils/supabase/middleware")

function makeRequest(path: string, requestId?: string) {
  const headers = new Headers()
  if (requestId) headers.set("X-Request-Id", requestId)
  return new NextRequest(`https://cheffia.app${path}`, { headers })
}

describe("Lote 1 — Middleware auth.getClaims() and public/private routing", () => {
  test("recognizes public routes including customer menu without exposing edit/qrcode", () => {
    expect(isPublicPathname("/")).toBe(true)
    expect(isPublicPathname("/sign-in")).toBe(true)
    expect(isPublicPathname("/sign-up")).toBe(true)
    expect(isPublicPathname("/reset-password")).toBe(true)
    expect(isPublicPathname("/auth/callback")).toBe(true)
    expect(isPublicPathname("/table/signed-token-123")).toBe(true)
    expect(isPublicPathname("/restaurant/menu/bistro-demo")).toBe(true)
    expect(isPublicPathname("/order/checkout")).toBe(true)
    expect(isPublicPathname("/error")).toBe(true)
    expect(isPublicPathname("/unauthorized")).toBe(true)

    expect(isPublicPathname("/dashboard/bistro-demo")).toBe(false)
    expect(isPublicPathname("/register/restaurant")).toBe(false)
    expect(isPublicPathname("/restaurant/account")).toBe(false)
    expect(isPublicPathname("/restaurant/account/security")).toBe(false)
    expect(isPublicPathname("/restaurant/subscription")).toBe(false)
    expect(isPublicPathname("/restaurant/order-hub/bistro-demo")).toBe(false)
    expect(isPublicPathname("/restaurant/menu/bistro-demo/edit")).toBe(false)
    expect(isPublicPathname("/restaurant/menu/bistro-demo/qrcode")).toBe(false)
  })

  test("uses auth.getClaims() instead of auth.getUser() and redirects unauthenticated private routes to /sign-in", async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:54321"
    process.env.SUPABASE_ANON_KEY = "anon-key"
    getClaimsMock.mockClear()
    getUserMock.mockClear()
    getClaimsMock.mockResolvedValueOnce({ data: null, error: null })

    const response = await updateSession(makeRequest("/dashboard/demo", "req-m4-01"))

    expect(getClaimsMock).toHaveBeenCalledTimes(1)
    expect(getUserMock).not.toHaveBeenCalled()
    expect(response.status).toBe(307)
    expect(new URL(response.headers.get("location")!).pathname).toBe("/sign-in")
    expect(response.headers.get("X-Request-Id")).toBe("req-m4-01")
  })

  test("allows public routes without claims and attaches X-Request-Id", async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:54321"
    process.env.SUPABASE_ANON_KEY = "anon-key"
    getClaimsMock.mockResolvedValueOnce({ data: null, error: null })

    const response = await updateSession(makeRequest("/restaurant/menu/bistro-demo"))

    expect(response.status).toBe(200)
    expect(response.headers.get("X-Request-Id")).toMatch(/^[A-Za-z0-9._:-]+$/)
  })

  test("allows private routes when valid claims exist", async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:54321"
    process.env.SUPABASE_ANON_KEY = "anon-key"
    getClaimsMock.mockResolvedValueOnce({
      data: { claims: { sub: "user-123", aal: "aal1" } },
      error: null,
    })

    const response = await updateSession(makeRequest("/restaurant/subscription", "req-auth-ok"))

    expect(response.status).toBe(200)
    expect(response.headers.get("X-Request-Id")).toBe("req-auth-ok")
  })
})
