export const ALLOWED_REVIEW_TAGS = [
  "comida",
  "atendimento",
  "rapidez",
  "ambiente",
  "demora",
  "item_diferente",
  "problema_pedido",
] as const

export type ReviewTag = (typeof ALLOWED_REVIEW_TAGS)[number]
const ALLOWED_TAG_SET = new Set<string>(ALLOWED_REVIEW_TAGS)

export const MAX_REVIEW_COMMENT_LENGTH = 500
export const HIGH_RATING_THRESHOLD = 4

export type OrderReviewRecord = {
  id: string
  tenantId: string
  restaurantId: string
  orderId: string
  tableSessionId: string
  rating: number
  tags: string[]
  comment: string | null
  source: string
  googlePromptedAt: Date | null
  googleClickedAt: Date | null
  createdAt: Date
}

export type OrderReviewTarget = {
  id: string
  tenantId: string
  restaurantId: string
  sessionId: string
  status: string
  googleReviewUrl: string | null
}

export type OrderReviewRepository = {
  findOrderForReview(
    orderId: string,
    sessionId: string,
    sessionTokenHash: string,
  ): Promise<OrderReviewTarget | null>
  findReviewByOrderId(tenantId: string, restaurantId: string, orderId: string): Promise<OrderReviewRecord | null>
  createReview(input: {
    tenantId: string
    restaurantId: string
    orderId: string
    tableSessionId: string
    rating: number
    tags: string[]
    comment: string | null
    source: string
    googlePromptedAt: Date | null
  }): Promise<OrderReviewRecord>
  markGoogleClicked(tenantId: string, restaurantId: string, orderId: string, at: Date): Promise<void>
}

export class OrderReviewError extends Error {
  constructor(
    public readonly code: string,
    public readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

export function normalizeReviewTags(tags: unknown): string[] {
  if (!Array.isArray(tags)) return []
  const unique = new Set<string>()
  for (const tag of tags) {
    if (typeof tag === "string" && ALLOWED_TAG_SET.has(tag)) {
      unique.add(tag)
    }
  }
  return Array.from(unique)
}

export function normalizeReviewComment(comment: unknown): string | null {
  if (typeof comment !== "string") return null
  const trimmed = comment.trim()
  if (!trimmed) return null
  if (trimmed.length > MAX_REVIEW_COMMENT_LENGTH) {
    throw new OrderReviewError(
      "REVIEW_COMMENT_TOO_LONG",
      400,
      `Comentário deve ter no máximo ${MAX_REVIEW_COMMENT_LENGTH} caracteres.`,
    )
  }
  return trimmed
}

export async function submitOrderReview(
  input: {
    orderId: string
    sessionId: string
    sessionTokenHash: string
    rating: number
    tags?: unknown
    comment?: unknown
    source?: string
    now?: Date
  },
  repository: OrderReviewRepository,
): Promise<{
  review: OrderReviewRecord
  alreadySubmitted: boolean
  shouldPromptGoogleReview: boolean
  googleReviewUrl: string | null
}> {
  if (!Number.isInteger(input.rating) || input.rating < 1 || input.rating > 5) {
    throw new OrderReviewError("INVALID_REVIEW_RATING", 400, "A nota deve ser entre 1 e 5.")
  }

  const tags = normalizeReviewTags(input.tags)
  const comment = normalizeReviewComment(input.comment)

  const order = await repository.findOrderForReview(
    input.orderId,
    input.sessionId,
    input.sessionTokenHash,
  )
  if (!order) {
    throw new OrderReviewError("ORDER_NOT_FOUND", 404, "Pedido ou sessão não encontrado.")
  }

  if (order.status !== "delivered") {
    throw new OrderReviewError(
      "ORDER_NOT_ELIGIBLE_FOR_REVIEW",
      409,
      "A avaliação só fica disponível após o pedido ser entregue.",
    )
  }

  const existing = await repository.findReviewByOrderId(
    order.tenantId,
    order.restaurantId,
    order.id,
  )
  if (existing) {
    const shouldPromptGoogle =
      existing.rating >= HIGH_RATING_THRESHOLD && Boolean(order.googleReviewUrl)
    return {
      review: existing,
      alreadySubmitted: true,
      shouldPromptGoogleReview: shouldPromptGoogle,
      googleReviewUrl: shouldPromptGoogle ? order.googleReviewUrl : null,
    }
  }

  const shouldPromptGoogle =
    input.rating >= HIGH_RATING_THRESHOLD && Boolean(order.googleReviewUrl)
  const now = input.now ?? new Date()

  const review = await repository.createReview({
    tenantId: order.tenantId,
    restaurantId: order.restaurantId,
    orderId: order.id,
    tableSessionId: order.sessionId,
    rating: input.rating,
    tags,
    comment,
    source: input.source?.trim() || "table_hub",
    googlePromptedAt: shouldPromptGoogle ? now : null,
  })

  return {
    review,
    alreadySubmitted: false,
    shouldPromptGoogleReview: shouldPromptGoogle,
    googleReviewUrl: shouldPromptGoogle ? order.googleReviewUrl : null,
  }
}

export type ReviewSummary = {
  totalReviews: number
  averageRating: number
  distribution: Record<1 | 2 | 3 | 4 | 5, number>
  topTags: Array<{ tag: string; count: number }>
  googleClicks: number
}

export function summarizeOrderReviews(reviews: ReadonlyArray<OrderReviewRecord>): ReviewSummary {
  const distribution: Record<1 | 2 | 3 | 4 | 5, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }
  const tagCounts = new Map<string, number>()
  let ratingSum = 0
  let googleClicks = 0

  for (const review of reviews) {
    const r = review.rating as 1 | 2 | 3 | 4 | 5
    if (r >= 1 && r <= 5) {
      distribution[r] += 1
      ratingSum += r
    }
    for (const tag of review.tags) {
      tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1)
    }
    if (review.googleClickedAt) {
      googleClicks += 1
    }
  }

  const topTags = Array.from(tagCounts.entries())
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count)

  return {
    totalReviews: reviews.length,
    averageRating: reviews.length ? Number((ratingSum / reviews.length).toFixed(2)) : 0,
    distribution,
    topTags,
    googleClicks,
  }
}
