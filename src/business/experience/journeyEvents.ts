export const ALLOWED_JOURNEY_EVENTS = [
  "tap_open",
  "menu_view",
  "item_added",
  "order_created",
  "review_prompt_view",
  "review_started",
  "review_submitted",
  "review_dismissed",
  "google_review_prompted",
  "google_review_clicked",
] as const

export type JourneyEventName = (typeof ALLOWED_JOURNEY_EVENTS)[number]
const ALLOWED_EVENT_SET = new Set<string>(ALLOWED_JOURNEY_EVENTS)

const FORBIDDEN_PII_KEYS = new Set([
  "email",
  "phone",
  "phonenumber",
  "name",
  "fullname",
  "cpf",
  "cnpj",
  "document",
  "ip",
  "useragent",
  "password",
  "token",
])

export class JourneyEventError extends Error {
  constructor(
    public readonly code: string,
    public readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

export function isAllowedJourneyEvent(name: string): name is JourneyEventName {
  return ALLOWED_EVENT_SET.has(name)
}

export function sanitizeJourneyMetadata(
  raw: Record<string, unknown> | null | undefined,
): Record<string, string | number | boolean> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {}
  const clean: Record<string, string | number | boolean> = {}
  for (const [key, value] of Object.entries(raw)) {
    if (FORBIDDEN_PII_KEYS.has(key.toLowerCase())) continue
    if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
      clean[key] = typeof value === "string" ? value.slice(0, 120) : value
    }
  }
  return clean
}

export type JourneyEventRepository = {
  findRestaurantBySlug(slug: string): Promise<{ tenantId: string; restaurantId: string } | null>
  insertEvent(input: {
    tenantId: string
    restaurantId: string
    tableSessionId: string | null
    eventName: JourneyEventName
    channel: "nfc" | "qr"
    metadata: Record<string, string | number | boolean>
  }): Promise<{ id: string }>
}

export async function recordJourneyEvent(
  input: {
    restaurantSlug: string
    tableSessionId?: string | null
    eventName: string
    channel?: string | null
    metadata?: Record<string, unknown> | null
  },
  repository: JourneyEventRepository,
): Promise<{ id: string }> {
  if (!isAllowedJourneyEvent(input.eventName)) {
    throw new JourneyEventError("INVALID_JOURNEY_EVENT", 400, "Evento de jornada inválido.")
  }

  const restaurant = await repository.findRestaurantBySlug(input.restaurantSlug)
  if (!restaurant) {
    throw new JourneyEventError("RESTAURANT_NOT_FOUND", 404, "Restaurante não encontrado.")
  }

  const channel: "nfc" | "qr" = input.channel?.trim().toLowerCase() === "nfc" ? "nfc" : "qr"
  const metadata = sanitizeJourneyMetadata(input.metadata)

  return repository.insertEvent({
    tenantId: restaurant.tenantId,
    restaurantId: restaurant.restaurantId,
    tableSessionId: input.tableSessionId ?? null,
    eventName: input.eventName,
    channel,
    metadata,
  })
}
