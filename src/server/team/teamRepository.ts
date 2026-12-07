import type { InviteStatus, MembershipRole } from "@/generated/prisma/client"
import type { OnboardingRepository } from "@/business/team/onboarding"
import type { TeamInviteRepository } from "@/business/team/invites"
import { getPrismaClient } from "@/server/infra/prisma/client"

export function createOnboardingRepository(): OnboardingRepository {
  return {
    async findRestaurantBySlug(slug) {
      const db = getPrismaClient()
      return db.restaurant.findFirst({
        where: { slug },
        select: { id: true },
      })
    },

    async createOnboardingBundle({
      userId,
      name,
      slug,
      requestId,
      retainUntil,
      cep,
      address,
      addressNumber,
      phoneNumber,
      ownerFullName,
      document,
    }) {
      const db = getPrismaClient()
      return db.$transaction(async (tx) => {
        const tenant = await tx.tenant.create({
          data: { slug, name, isActive: true },
        })
        const restaurant = await tx.restaurant.create({
          data: {
            tenantId: tenant.id,
            name,
            slug,
            isActive: true,
            cep: cep ?? null,
            address: address ?? null,
            addressNumber: addressNumber ?? null,
            phoneNumber: phoneNumber ?? null,
            ownerFullName: ownerFullName ?? null,
            document: document ?? null,
          },
        })
        await tx.restaurantMembership.create({
          data: {
            tenantId: tenant.id,
            restaurantId: restaurant.id,
            userId,
            role: "owner",
            status: "active",
          },
        })
        await tx.auditLog.create({
          data: {
            tenantId: tenant.id,
            restaurantId: restaurant.id,
            actorUserId: userId,
            action: "restaurant.onboarded",
            entityType: "restaurant",
            entityId: restaurant.id,
            outcome: "success",
            requestId: requestId ?? null,
            retainUntil,
          },
        })
        return {
          tenantId: tenant.id,
          restaurantId: restaurant.id,
          slug,
          name,
        }
      })
    },
  }
}

export function createTeamInviteRepository(): TeamInviteRepository {
  return {
    async supersedePendingInvites(tenantId, restaurantId, email) {
      const db = getPrismaClient()
      const res = await db.restaurantInvite.updateMany({
        where: { tenantId, restaurantId, email, status: "pending" },
        data: { status: "superseded" },
      })
      return res.count
    },

    async createInvite(input) {
      const db = getPrismaClient()
      return db.restaurantInvite.create({
        data: {
          tenantId: input.tenantId,
          restaurantId: input.restaurantId,
          email: input.email,
          role: input.role,
          tokenHash: input.tokenHash,
          invitedByUserId: input.invitedByUserId,
          expiresAt: input.expiresAt,
        },
      })
    },

    async findInviteById(tenantId, restaurantId, inviteId) {
      const db = getPrismaClient()
      return db.restaurantInvite.findFirst({
        where: { id: inviteId, tenantId, restaurantId },
      })
    },

    async findInviteByTokenHash(tokenHash) {
      const db = getPrismaClient()
      return db.restaurantInvite.findUnique({
        where: { tokenHash },
      })
    },

    async markInviteStatus(inviteId, status: InviteStatus, timestamp: Date) {
      const db = getPrismaClient()
      await db.restaurantInvite.update({
        where: { id: inviteId },
        data: {
          status,
          revokedAt: status === "revoked" ? timestamp : undefined,
        },
      })
    },

    async activateMembershipFromInvite({ tenantId, restaurantId, userId, role, inviteId, acceptedAt }) {
      const db = getPrismaClient()
      await db.$transaction(async (tx) => {
        await tx.restaurantMembership.upsert({
          where: { tenantId_restaurantId_userId: { tenantId, restaurantId, userId } },
          create: { tenantId, restaurantId, userId, role: role as MembershipRole, status: "active" },
          update: { role: role as MembershipRole, status: "active" },
        })
        await tx.restaurantInvite.update({
          where: { id: inviteId },
          data: { status: "accepted", acceptedAt },
        })
      })
    },

    async recordAuditLog(input) {
      const db = getPrismaClient()
      await db.auditLog.create({
        data: {
          tenantId: input.tenantId,
          restaurantId: input.restaurantId,
          actorUserId: input.actorUserId,
          action: input.action,
          entityType: input.entityType,
          entityId: input.entityId,
          outcome: input.outcome,
          retainUntil: input.retainUntil,
          requestId: input.requestId ?? null,
        },
      })
    },
  }
}
