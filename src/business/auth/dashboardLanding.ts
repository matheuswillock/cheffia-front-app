export type MembershipSlugLookup = (
  userId: string
) => Promise<{ restaurant: { slug: string | null } } | null>

/** Resolves the post-login /dashboard landing path for an authenticated user. */
export async function resolveDashboardLandingPath(
  userId: string,
  findFirstMembership: MembershipSlugLookup
): Promise<string> {
  const membership = await findFirstMembership(userId)
  if (membership?.restaurant?.slug) {
    return `/dashboard/${membership.restaurant.slug}`
  }
  return "/register/restaurant"
}
