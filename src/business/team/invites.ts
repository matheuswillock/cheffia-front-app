import { createHash, randomBytes } from "node:crypto"
import type { InviteStatus, MembershipRole } from "@/generated/prisma/client"
import { canInviteRole, hasPermission } from "@/business/team/permissions"

export const INVITE_TTL_HOURS = 48
const INVITE_TTL_MS = INVITE_TTL_HOURS * 60 * 60 * 1000
const FIVE_YEARS_MS = 5 * 365 * 24 * 60 * 60 * 1000

export class TeamInviteError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message)
    this.name = "TeamInviteError"
  }
}

export type TeamInviteRecord = {
  id: string
  tenantId: string
  restaurantId: string
  email: string
  role: MembershipRole
  tokenHash: string
  status: InviteStatus
  invitedByUserId: string
  expiresAt: Date
  acceptedAt: Date | null
  revokedAt: Date | null
  createdAt: Date
}

export type TeamInviteRepository = {
  supersedePendingInvites(tenantId: string, restaurantId: string, email: string): Promise<number>
  createInvite(input: {
    tenantId: string
    restaurantId: string
    email: string
    role: MembershipRole
    tokenHash: string
    invitedByUserId: string
    expiresAt: Date
  }): Promise<TeamInviteRecord>
  findInviteById(tenantId: string, restaurantId: string, inviteId: string): Promise<TeamInviteRecord | null>
  findInviteByTokenHash(tokenHash: string): Promise<TeamInviteRecord | null>
  markInviteStatus(inviteId: string, status: InviteStatus, timestamp: Date): Promise<void>
  activateMembershipFromInvite(input: {
    tenantId: string
    restaurantId: string
    userId: string
    role: MembershipRole
    inviteId: string
    acceptedAt: Date
  }): Promise<void>
  recordAuditLog(input: {
    tenantId: string
    restaurantId: string
    actorUserId: string
    action: string
    entityType: string
    entityId: string
    outcome: string
    retainUntil: Date
    requestId?: string
  }): Promise<void>
}

export function hashInviteToken(rawToken: string): string {
  return createHash("sha256").update(rawToken).digest("hex")
}

function generateInviteToken(): { rawToken: string; tokenHash: string } {
  const rawToken = randomBytes(24).toString("hex")
  return { rawToken, tokenHash: hashInviteToken(rawToken) }
}

export async function createTeamInvite(
  input: {
    tenantId: string
    restaurantId: string
    actorUserId: string
    actorRole: MembershipRole
    email: string
    role: MembershipRole
    requestId?: string
  },
  repository: TeamInviteRepository,
  now: Date = new Date(),
): Promise<{ invite: TeamInviteRecord; rawToken: string }> {
  const email = input.email.trim().toLowerCase()
  if (!email.includes("@") || email.length < 5 || email.length > 254) {
    throw new TeamInviteError(400, "INVALID_EMAIL", "Valid email is required")
  }
  if (!canInviteRole(input.actorRole, input.role)) {
    throw new TeamInviteError(403, "FORBIDDEN", "Insufficient permissions to invite this role")
  }

  await repository.supersedePendingInvites(input.tenantId, input.restaurantId, email)

  const { rawToken, tokenHash } = generateInviteToken()
  const expiresAt = new Date(now.getTime() + INVITE_TTL_MS)
  const invite = await repository.createInvite({
    tenantId: input.tenantId,
    restaurantId: input.restaurantId,
    email,
    role: input.role,
    tokenHash,
    invitedByUserId: input.actorUserId,
    expiresAt,
  })

  await repository.recordAuditLog({
    tenantId: input.tenantId,
    restaurantId: input.restaurantId,
    actorUserId: input.actorUserId,
    action: "team.invite_created",
    entityType: "restaurant_invite",
    entityId: invite.id,
    outcome: "success",
    retainUntil: new Date(now.getTime() + FIVE_YEARS_MS),
    requestId: input.requestId,
  })

  return { invite, rawToken }
}

export async function revokeTeamInvite(
  input: {
    tenantId: string
    restaurantId: string
    inviteId: string
    actorUserId: string
    actorRole: MembershipRole
    requestId?: string
  },
  repository: TeamInviteRepository,
  now: Date = new Date(),
): Promise<void> {
  if (!hasPermission(input.actorRole, "team:revoke")) {
    throw new TeamInviteError(403, "FORBIDDEN", "Insufficient permissions to revoke invite")
  }

  const invite = await repository.findInviteById(input.tenantId, input.restaurantId, input.inviteId)
  if (!invite) {
    throw new TeamInviteError(404, "INVITE_NOT_FOUND", "Invite not found")
  }
  if (invite.status !== "pending") {
    throw new TeamInviteError(409, "INVITE_NOT_PENDING", "Only pending invites can be revoked")
  }

  await repository.markInviteStatus(invite.id, "revoked", now)
  await repository.recordAuditLog({
    tenantId: input.tenantId,
    restaurantId: input.restaurantId,
    actorUserId: input.actorUserId,
    action: "team.invite_revoked",
    entityType: "restaurant_invite",
    entityId: invite.id,
    outcome: "success",
    retainUntil: new Date(now.getTime() + FIVE_YEARS_MS),
    requestId: input.requestId,
  })
}

export async function resendTeamInvite(
  input: {
    tenantId: string
    restaurantId: string
    inviteId: string
    actorUserId: string
    actorRole: MembershipRole
    requestId?: string
  },
  repository: TeamInviteRepository,
  now: Date = new Date(),
): Promise<{ invite: TeamInviteRecord; rawToken: string }> {
  const existing = await repository.findInviteById(input.tenantId, input.restaurantId, input.inviteId)
  if (!existing) {
    throw new TeamInviteError(404, "INVITE_NOT_FOUND", "Invite not found")
  }
  if (!canInviteRole(input.actorRole, existing.role)) {
    throw new TeamInviteError(403, "FORBIDDEN", "Insufficient permissions to resend invite")
  }

  await repository.supersedePendingInvites(input.tenantId, input.restaurantId, existing.email)

  const { rawToken, tokenHash } = generateInviteToken()
  const invite = await repository.createInvite({
    tenantId: input.tenantId,
    restaurantId: input.restaurantId,
    email: existing.email,
    role: existing.role,
    tokenHash,
    invitedByUserId: input.actorUserId,
    expiresAt: new Date(now.getTime() + INVITE_TTL_MS),
  })

  await repository.recordAuditLog({
    tenantId: input.tenantId,
    restaurantId: input.restaurantId,
    actorUserId: input.actorUserId,
    action: "team.invite_resent",
    entityType: "restaurant_invite",
    entityId: invite.id,
    outcome: "success",
    retainUntil: new Date(now.getTime() + FIVE_YEARS_MS),
    requestId: input.requestId,
  })

  return { invite, rawToken }
}

export async function acceptTeamInvite(
  input: {
    rawToken: string
    userId: string
    userEmail: string
    requestId?: string
  },
  repository: TeamInviteRepository,
  now: Date = new Date(),
): Promise<TeamInviteRecord> {
  const tokenHash = hashInviteToken(input.rawToken.trim())
  const invite = await repository.findInviteByTokenHash(tokenHash)
  if (!invite) {
    throw new TeamInviteError(404, "INVITE_NOT_FOUND", "Invite not found")
  }
  if (invite.status === "revoked") {
    throw new TeamInviteError(410, "INVITE_REVOKED", "Invite was revoked")
  }
  if (invite.status === "superseded") {
    throw new TeamInviteError(410, "INVITE_SUPERSEDED", "Invite was superseded by a newer invite")
  }
  if (invite.status === "accepted") {
    throw new TeamInviteError(409, "INVITE_ALREADY_ACCEPTED", "Invite already accepted")
  }
  if (invite.status === "expired" || invite.expiresAt.getTime() <= now.getTime()) {
    await repository.markInviteStatus(invite.id, "expired", now)
    throw new TeamInviteError(410, "INVITE_EXPIRED", "Invite has expired")
  }
  if (invite.email.toLowerCase() !== input.userEmail.trim().toLowerCase()) {
    throw new TeamInviteError(403, "INVITE_EMAIL_MISMATCH", "Signed-in email does not match invite")
  }

  await repository.activateMembershipFromInvite({
    tenantId: invite.tenantId,
    restaurantId: invite.restaurantId,
    userId: input.userId,
    role: invite.role,
    inviteId: invite.id,
    acceptedAt: now,
  })

  await repository.recordAuditLog({
    tenantId: invite.tenantId,
    restaurantId: invite.restaurantId,
    actorUserId: input.userId,
    action: "team.invite_accepted",
    entityType: "restaurant_invite",
    entityId: invite.id,
    outcome: "success",
    retainUntil: new Date(now.getTime() + FIVE_YEARS_MS),
    requestId: input.requestId,
  })

  return { ...invite, status: "accepted", acceptedAt: now }
}
