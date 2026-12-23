import type { SubscriptionPlan } from "@/generated/prisma/client"
import { requiresPlan } from "@/business/billing/getRestaurantPlan"

export type ExperienceFeature =
  | "brand_hub"
  | "nfc_pilot"
  | "visual_menu"
  | "order_reviews"
  | "journey_analytics"

export type BrandHubConfig = {
  tagline: string | null
  logoPath: string | null
  coverPath: string | null
  googleReviewUrl: string | null
  wifiSsid: string | null
  wifiPassword: string | null
  visualMenuEnabled: boolean
}

export type UpdateBrandHubInput = {
  tenantId: string
  restaurantId: string
  actorRole: string
  tagline?: string | null
  logoPath?: string | null
  coverPath?: string | null
  googleReviewUrl?: string | null
  wifiSsid?: string | null
  wifiPassword?: string | null
  visualMenuEnabled?: boolean
}

export class BrandHubError extends Error {
  constructor(
    public readonly code: string,
    public readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

export function canUseExperienceFeature(
  plan: SubscriptionPlan,
  _feature: ExperienceFeature,
): boolean {
  // Core ordering & QR work on all plans; Experience Hub / NFC pilot / Visual Menu / Reviews require Pro+.
  return requiresPlan("pro", plan)
}

export function normalizeOptionalText(
  value: string | null | undefined,
  maxLength: number,
  fieldName: string,
): string | null | undefined {
  if (value === undefined) return undefined
  if (value === null) return null
  const trimmed = value.trim()
  if (!trimmed) return null
  if (trimmed.length > maxLength) {
    throw new BrandHubError(
      "INVALID_HUB_FIELD",
      400,
      `${fieldName} deve ter no máximo ${maxLength} caracteres.`,
    )
  }
  return trimmed
}

export function normalizeGoogleReviewUrl(value: string | null | undefined): string | null | undefined {
  if (value === undefined) return undefined
  if (value === null) return null
  const trimmed = value.trim()
  if (!trimmed) return null
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    throw new BrandHubError("INVALID_GOOGLE_REVIEW_URL", 400, "URL do Google Review inválida.")
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new BrandHubError("INVALID_GOOGLE_REVIEW_URL", 400, "URL do Google Review deve usar http/https.")
  }
  return parsed.toString()
}

export function buildNfcTapUrl(baseUrl: string, signedToken: string): string {
  const url = new URL(`/table/${encodeURIComponent(signedToken)}`, baseUrl)
  url.searchParams.set("channel", "nfc")
  return url.toString()
}

export function resolveEntryChannel(channelParam: string | null | undefined): "nfc" | "qr" {
  return channelParam?.trim().toLowerCase() === "nfc" ? "nfc" : "qr"
}

export type BrandHubRepository = {
  getBrandHub(tenantId: string, restaurantId: string): Promise<BrandHubConfig>
  updateBrandHub(
    tenantId: string,
    restaurantId: string,
    patch: Partial<BrandHubConfig>,
  ): Promise<BrandHubConfig>
}

export async function updateBrandHubSettings(
  input: UpdateBrandHubInput,
  repository: BrandHubRepository,
): Promise<BrandHubConfig> {
  if (input.actorRole !== "owner" && input.actorRole !== "manager") {
    throw new BrandHubError("FORBIDDEN", 403, "Sem permissão para editar o Hub de marca.")
  }

  const patch: Partial<BrandHubConfig> = {}
  const tagline = normalizeOptionalText(input.tagline, 140, "Tagline")
  if (tagline !== undefined) patch.tagline = tagline

  const logoPath = normalizeOptionalText(input.logoPath, 255, "Logo")
  if (logoPath !== undefined) patch.logoPath = logoPath

  const coverPath = normalizeOptionalText(input.coverPath, 255, "Capa")
  if (coverPath !== undefined) patch.coverPath = coverPath

  const googleReviewUrl = normalizeGoogleReviewUrl(input.googleReviewUrl)
  if (googleReviewUrl !== undefined) patch.googleReviewUrl = googleReviewUrl

  const wifiSsid = normalizeOptionalText(input.wifiSsid, 64, "Wi-Fi SSID")
  if (wifiSsid !== undefined) patch.wifiSsid = wifiSsid

  const wifiPassword = normalizeOptionalText(input.wifiPassword, 64, "Senha do Wi-Fi")
  if (wifiPassword !== undefined) patch.wifiPassword = wifiPassword

  if (input.visualMenuEnabled !== undefined) {
    patch.visualMenuEnabled = input.visualMenuEnabled
  }

  return repository.updateBrandHub(input.tenantId, input.restaurantId, patch)
}
