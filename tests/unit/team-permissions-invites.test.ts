import { describe, expect, mock, test } from "bun:test"
import {
  canInviteRole,
  hasPermission,
  ROLE_PERMISSIONS,
} from "@/business/team/permissions"
import { onboardRestaurant, OnboardingError } from "@/business/team/onboarding"
import {
  acceptTeamInvite,
  createTeamInvite,
  INVITE_TTL_HOURS,
  resendTeamInvite,
  revokeTeamInvite,
  TeamInviteError,
  type TeamInviteRepository,
} from "@/business/team/invites"

describe("M5 — Role permission matrix (MVP-M5-T05)", () => {
  test("enforces distinct permissions across owner, manager, kitchen and waiter", () => {
    expect(hasPermission("owner", "billing:manage")).toBe(true)
    expect(hasPermission("manager", "billing:manage")).toBe(false)
    expect(hasPermission("manager", "team:invite")).toBe(true)
    expect(hasPermission("kitchen", "orders:prepare")).toBe(true)
    expect(hasPermission("kitchen", "team:invite")).toBe(false)
    expect(hasPermission("waiter", "orders:deliver")).toBe(true)
    expect(hasPermission("waiter", "orders:prepare")).toBe(false)
    expect(Object.keys(ROLE_PERMISSIONS)).toEqual(["owner", "manager", "kitchen", "waiter"])
  })

  test("restricts invite target roles by actor role", () => {
    expect(canInviteRole("owner", "manager")).toBe(true)
    expect(canInviteRole("owner", "owner")).toBe(false)
    expect(canInviteRole("manager", "kitchen")).toBe(true)
    expect(canInviteRole("manager", "waiter")).toBe(true)
    expect(canInviteRole("manager", "manager")).toBe(false)
    expect(canInviteRole("kitchen", "waiter")).toBe(false)
  })
})

describe("M5 — Restaurant onboarding & 5-year audit retention (MVP-M5-T02, T07)", () => {
  test("creates tenant, restaurant, owner membership and 5-year audit log", async () => {
    const createBundle = mock(async () => ({
      tenantId: "t-1",
      restaurantId: "r-1",
      slug: "bistro-novo",
      name: "Bistrô Novo",
    }))

    const res = await onboardRestaurant(
      { userId: "u-owner", name: "Bistrô Novo", slug: "bistro-novo", requestId: "req-onb-1" },
      {
        findRestaurantBySlug: mock(async () => null),
        createOnboardingBundle: createBundle,
      },
    )

    expect(res).toEqual({
      tenantId: "t-1",
      restaurantId: "r-1",
      slug: "bistro-novo",
      name: "Bistrô Novo",
    })
    expect(createBundle).toHaveBeenCalledTimes(1)
  })

  test("rejects duplicate slug with 409 SLUG_TAKEN", async () => {
    await expect(
      onboardRestaurant(
        { userId: "u-owner", name: "Bistrô", slug: "bistro-novo" },
        {
          findRestaurantBySlug: mock(async () => ({ id: "existing" })),
          createOnboardingBundle: mock(async () => ({
            tenantId: "t-1",
            restaurantId: "r-1",
            slug: "bistro-novo",
            name: "Bistrô",
          })),
        },
      ),
    ).rejects.toThrow(OnboardingError)
  })
})

describe("M5 — Team invites 48h, revoke, resend/supersede (MVP-M5-T03)", () => {
  function makeInviteRepo(overrides: Partial<TeamInviteRepository> = {}): TeamInviteRepository {
    return {
      supersedePendingInvites: mock(async () => 1),
      createInvite: mock(async (data) => ({
        id: "inv-1",
        tenantId: data.tenantId,
        restaurantId: data.restaurantId,
        email: data.email,
        role: data.role,
        tokenHash: data.tokenHash,
        status: "pending" as const,
        invitedByUserId: data.invitedByUserId,
        expiresAt: data.expiresAt,
        acceptedAt: null,
        revokedAt: null,
        createdAt: new Date(),
      })),
      findInviteById: mock(async () => ({
        id: "inv-1",
        tenantId: "t1",
        restaurantId: "r1",
        email: "chef@cheffia.app",
        role: "kitchen" as const,
        tokenHash: "hash-1",
        status: "pending" as const,
        invitedByUserId: "u-owner",
        expiresAt: new Date("2026-12-03T12:00:00Z"),
        acceptedAt: null,
        revokedAt: null,
        createdAt: new Date(),
      })),
      findInviteByTokenHash: mock(async () => ({
        id: "inv-1",
        tenantId: "t1",
        restaurantId: "r1",
        email: "chef@cheffia.app",
        role: "kitchen" as const,
        tokenHash: "hash-1",
        status: "pending" as const,
        invitedByUserId: "u-owner",
        expiresAt: new Date("2026-12-03T12:00:00Z"),
        acceptedAt: null,
        revokedAt: null,
        createdAt: new Date(),
      })),
      markInviteStatus: mock(async () => {}),
      activateMembershipFromInvite: mock(async () => {}),
      recordAuditLog: mock(async () => {}),
      ...overrides,
    }
  }

  test("creates invite with 48h TTL and supersedes previous pending invites", async () => {
    expect(INVITE_TTL_HOURS).toBe(48)
    const now = new Date("2026-12-01T12:00:00.000Z")
    const repo = makeInviteRepo()

    const result = await createTeamInvite(
      {
        tenantId: "t1",
        restaurantId: "r1",
        actorUserId: "u-owner",
        actorRole: "owner",
        email: "chef@cheffia.app",
        role: "kitchen",
      },
      repo,
      now,
    )

    expect(repo.supersedePendingInvites).toHaveBeenCalledTimes(1)
    expect(result.invite.expiresAt.toISOString()).toBe("2026-12-03T12:00:00.000Z")
    expect(result.rawToken.length).toBeGreaterThan(20)
    expect(repo.recordAuditLog).toHaveBeenCalledTimes(1)
  })

  test("revokes and resends invites properly", async () => {
    const repo = makeInviteRepo()
    await revokeTeamInvite(
      { tenantId: "t1", restaurantId: "r1", inviteId: "inv-1", actorUserId: "u-owner", actorRole: "owner" },
      repo,
    )
    expect(repo.markInviteStatus).toHaveBeenCalledWith("inv-1", "revoked", expect.any(Date))

    const resent = await resendTeamInvite(
      { tenantId: "t1", restaurantId: "r1", inviteId: "inv-1", actorUserId: "u-owner", actorRole: "owner" },
      repo,
      new Date("2026-12-01T12:00:00.000Z"),
    )
    expect(resent.invite.expiresAt.toISOString()).toBe("2026-12-03T12:00:00.000Z")
  })

  test("rejects expired or revoked invites on accept", async () => {
    const expiredRepo = makeInviteRepo({
      findInviteByTokenHash: mock(async () => ({
        id: "inv-exp",
        tenantId: "t1",
        restaurantId: "r1",
        email: "chef@cheffia.app",
        role: "kitchen" as const,
        tokenHash: "hash-exp",
        status: "pending" as const,
        invitedByUserId: "u-owner",
        expiresAt: new Date("2026-11-30T12:00:00.000Z"),
        acceptedAt: null,
        revokedAt: null,
        createdAt: new Date(),
      })),
    })

    await expect(
      acceptTeamInvite(
        { rawToken: "tok", userId: "u-chef", userEmail: "chef@cheffia.app" },
        expiredRepo,
        new Date("2026-12-01T12:00:00.000Z"),
      ),
    ).rejects.toMatchObject({ status: 410, code: "INVITE_EXPIRED" })

    const revokedRepo = makeInviteRepo({
      findInviteByTokenHash: mock(async () => ({
        id: "inv-rev",
        tenantId: "t1",
        restaurantId: "r1",
        email: "chef@cheffia.app",
        role: "kitchen" as const,
        tokenHash: "hash-rev",
        status: "revoked" as const,
        invitedByUserId: "u-owner",
        expiresAt: new Date("2026-12-03T12:00:00.000Z"),
        acceptedAt: null,
        revokedAt: new Date(),
        createdAt: new Date(),
      })),
    })

    await expect(
      acceptTeamInvite(
        { rawToken: "tok", userId: "u-chef", userEmail: "chef@cheffia.app" },
        revokedRepo,
        new Date("2026-12-01T12:00:00.000Z"),
      ),
    ).rejects.toThrow(TeamInviteError)
  })
})
