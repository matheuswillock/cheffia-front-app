import { describe, expect, mock, test } from "bun:test"

const getUserMock = mock(async () => ({
  data: { user: { id: "user-owner", email: "owner@cheffia.app" } as unknown },
  error: null,
}))
const getAalMock = mock(async () => ({
  data: { currentLevel: "aal1", nextLevel: "aal2" },
  error: null,
}))

mock.module("@/utils/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      getUser: getUserMock,
      mfa: {
        getAuthenticatorAssuranceLevel: getAalMock,
      },
    },
  }),
}))

const { requireMfaAal2 } = await import("@/server/auth/routeSession")

describe("Lote 3 — requireMfaAal2 enforcement", () => {
  test("returns 403 MFA_REQUIRED with X-Request-Id when assurance level is aal1", async () => {
    getUserMock.mockResolvedValueOnce({
      data: { user: { id: "user-owner", email: "owner@cheffia.app" } },
      error: null,
    })
    getAalMock.mockResolvedValueOnce({
      data: { currentLevel: "aal1", nextLevel: "aal2" },
      error: null,
    })

    const res = await requireMfaAal2(
      new Request("https://cheffia.app/api/internal/stripe/delete-account", {
        headers: { "X-Request-Id": "req-mfa-1" },
      }),
    )

    expect(res.ok).toBe(false)
    if (!res.ok) {
      expect(res.response.status).toBe(403)
      expect(res.response.headers.get("X-Request-Id")).toBe("req-mfa-1")
      await expect(res.response.json()).resolves.toMatchObject({ code: "MFA_REQUIRED" })
    }
  })

  test("allows request when assurance level is aal2", async () => {
    getUserMock.mockResolvedValueOnce({
      data: { user: { id: "user-owner", email: "owner@cheffia.app" } },
      error: null,
    })
    getAalMock.mockResolvedValueOnce({
      data: { currentLevel: "aal2", nextLevel: "aal2" },
      error: null,
    })

    const res = await requireMfaAal2(
      new Request("https://cheffia.app/api/internal/stripe/delete-account"),
    )

    expect(res.ok).toBe(true)
    if (res.ok) {
      expect(res.user.id).toBe("user-owner")
    }
  })

  test("redirects to /unauthorized when no authenticated user exists", async () => {
    getUserMock.mockResolvedValueOnce({ data: { user: null }, error: null })

    const res = await requireMfaAal2(
      new Request("https://cheffia.app/api/internal/stripe/delete-account"),
    )

    expect(res.ok).toBe(false)
    if (!res.ok) {
      expect(res.response.status).toBe(307)
      expect(res.response.headers.get("Location")).toBe("/unauthorized")
    }
  })
})
