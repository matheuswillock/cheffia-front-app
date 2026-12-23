import { randomUUID } from "node:crypto"
import type { QueueMessageStatus } from "@/generated/prisma/client"

export const DEFAULT_VISIBILITY_TIMEOUT_MS = 30_000
export const DEFAULT_MAX_ATTEMPTS = 5

export type DurableQueueMessageRecord = {
  id: string
  tenantId: string
  restaurantId: string
  topic: string
  eventId: string
  payload: Record<string, unknown>
  status: QueueMessageStatus
  attempts: number
  maxAttempts: number
  visibleAt: Date
  leaseToken: string | null
  lastError: string | null
  completedAt: Date | null
}

export type DurableQueueRepository = {
  enqueueIfNew(input: {
    tenantId: string
    restaurantId: string
    topic: string
    eventId: string
    payload: Record<string, unknown>
    maxAttempts?: number
  }): Promise<{ message: DurableQueueMessageRecord; enqueued: boolean }>
  claimDueMessages(input: {
    topic: string
    limit: number
    now: Date
    leaseToken: string
    visibilityTimeoutMs: number
  }): Promise<DurableQueueMessageRecord[]>
  markCompleted(messageId: string, leaseToken: string, now: Date): Promise<void>
  markFailedOrDeadLetter(input: {
    messageId: string
    leaseToken: string
    attempts: number
    maxAttempts: number
    errorMessage: string
    nextVisibleAt: Date
  }): Promise<QueueMessageStatus>
}

export function computeNextVisibilityDate(attempts: number, now: Date): Date {
  const backoffSeconds = Math.min(600, Math.pow(2, Math.max(0, attempts - 1)) * 5)
  return new Date(now.getTime() + backoffSeconds * 1000)
}

export async function enqueueDurableMessage(
  input: {
    tenantId: string
    restaurantId: string
    topic: string
    eventId: string
    payload: Record<string, unknown>
    maxAttempts?: number
  },
  repository: DurableQueueRepository,
) {
  return repository.enqueueIfNew({
    ...input,
    maxAttempts: input.maxAttempts ?? DEFAULT_MAX_ATTEMPTS,
  })
}

export async function processDurableQueueBatch(
  input: {
    topic: string
    limit?: number
    visibilityTimeoutMs?: number
    now?: Date
  },
  handler: (message: DurableQueueMessageRecord) => Promise<void>,
  repository: DurableQueueRepository,
): Promise<{ claimed: number; completed: number; retried: number; deadLettered: number }> {
  const now = input.now ?? new Date()
  const leaseToken = randomUUID()
  const messages = await repository.claimDueMessages({
    topic: input.topic,
    limit: input.limit ?? 10,
    now,
    leaseToken,
    visibilityTimeoutMs: input.visibilityTimeoutMs ?? DEFAULT_VISIBILITY_TIMEOUT_MS,
  })

  let completed = 0
  let retried = 0
  let deadLettered = 0

  for (const msg of messages) {
    try {
      await handler(msg)
      await repository.markCompleted(msg.id, leaseToken, now)
      completed += 1
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message.slice(0, 500) : "UNKNOWN_ERROR"
      const nextStatus = await repository.markFailedOrDeadLetter({
        messageId: msg.id,
        leaseToken,
        attempts: msg.attempts,
        maxAttempts: msg.maxAttempts,
        errorMessage,
        nextVisibleAt: computeNextVisibilityDate(msg.attempts, now),
      })
      if (nextStatus === "dead_letter") {
        deadLettered += 1
      } else {
        retried += 1
      }
    }
  }

  return { claimed: messages.length, completed, retried, deadLettered }
}
