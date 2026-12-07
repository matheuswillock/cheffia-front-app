import type { MembershipRole } from "@/generated/prisma/client"

export type TeamAction =
  | "team:read"
  | "team:invite"
  | "team:revoke"
  | "team:remove_member"
  | "menu:read"
  | "menu:write"
  | "tables:read"
  | "tables:write"
  | "orders:read"
  | "orders:prepare"
  | "orders:deliver"
  | "billing:manage"
  | "audit:read"

export const ROLE_PERMISSIONS: Record<MembershipRole, readonly TeamAction[]> = {
  owner: [
    "team:read",
    "team:invite",
    "team:revoke",
    "team:remove_member",
    "menu:read",
    "menu:write",
    "tables:read",
    "tables:write",
    "orders:read",
    "orders:prepare",
    "orders:deliver",
    "billing:manage",
    "audit:read",
  ],
  manager: [
    "team:read",
    "team:invite",
    "team:revoke",
    "menu:read",
    "menu:write",
    "tables:read",
    "tables:write",
    "orders:read",
    "orders:prepare",
    "orders:deliver",
    "audit:read",
  ],
  kitchen: [
    "menu:read",
    "orders:read",
    "orders:prepare",
  ],
  waiter: [
    "menu:read",
    "tables:read",
    "orders:read",
    "orders:deliver",
  ],
}

export function hasPermission(role: MembershipRole, action: TeamAction): boolean {
  return ROLE_PERMISSIONS[role].includes(action)
}

export function canInviteRole(actorRole: MembershipRole, targetRole: MembershipRole): boolean {
  if (actorRole === "owner") {
    return targetRole === "manager" || targetRole === "kitchen" || targetRole === "waiter"
  }
  if (actorRole === "manager") {
    return targetRole === "kitchen" || targetRole === "waiter"
  }
  return false
}
