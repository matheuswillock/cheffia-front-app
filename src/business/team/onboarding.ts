export class OnboardingError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message)
    this.name = "OnboardingError"
  }
}

export type OnboardingAddressProfile = {
  cep?: string
  address?: string
  addressNumber?: string
  phoneNumber?: string
  ownerFullName?: string
  document?: string
}

export type OnboardingRepository = {
  findRestaurantBySlug(slug: string): Promise<{ id: string } | null>
  createOnboardingBundle(
    input: {
      userId: string
      name: string
      slug: string
      requestId?: string
      retainUntil: Date
    } & OnboardingAddressProfile
  ): Promise<{
    tenantId: string
    restaurantId: string
    slug: string
    name: string
  }>
}

const SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/
const FIVE_YEARS_MS = 5 * 365 * 24 * 60 * 60 * 1000

function normalizeOptionalDigits(value?: string): string | undefined {
  const digits = value?.replace(/\D/g, "").trim()
  return digits ? digits : undefined
}

function normalizeOptionalText(value?: string): string | undefined {
  const trimmed = value?.trim()
  return trimmed ? trimmed : undefined
}

export async function onboardRestaurant(
  input: {
    userId: string
    name: string
    slug: string
    requestId?: string
  } & OnboardingAddressProfile,
  repository: OnboardingRepository,
  now: Date = new Date(),
) {
  const name = input.name.trim()
  const slug = input.slug.trim().toLowerCase()

  if (name.length < 2 || name.length > 120) {
    throw new OnboardingError(400, "INVALID_RESTAURANT_NAME", "Restaurant name is required")
  }
  if (!SLUG_PATTERN.test(slug)) {
    throw new OnboardingError(400, "INVALID_RESTAURANT_SLUG", "Invalid restaurant slug")
  }

  const existing = await repository.findRestaurantBySlug(slug)
  if (existing) {
    throw new OnboardingError(409, "SLUG_TAKEN", "Restaurant slug already in use")
  }

  const retainUntil = new Date(now.getTime() + FIVE_YEARS_MS)
  return repository.createOnboardingBundle({
    userId: input.userId,
    name,
    slug,
    requestId: input.requestId,
    retainUntil,
    cep: normalizeOptionalDigits(input.cep),
    address: normalizeOptionalText(input.address),
    addressNumber: normalizeOptionalText(input.addressNumber),
    phoneNumber: normalizeOptionalDigits(input.phoneNumber),
    ownerFullName: normalizeOptionalText(input.ownerFullName),
    document: normalizeOptionalDigits(input.document),
  })
}
