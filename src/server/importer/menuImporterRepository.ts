import type {
  DurableQueueMessageRecord,
  DurableQueueRepository,
} from "@/business/importer/durableQueue"
import type {
  DraftMenuItem,
  MenuImporterRepository,
  MenuImportJobRecord,
} from "@/business/importer/menuImporter"
import type { Prisma, QueueMessageStatus } from "@/generated/prisma/client"
import { getPrismaClient } from "@/server/infra/prisma/client"

function toJobRecord(row: {
  id: string
  tenantId: string
  restaurantId: string
  createdByUserId: string
  sourceType: MenuImportJobRecord["sourceType"]
  sourceRef: string | null
  rawPayload: string | null
  idempotencyKey: string
  status: MenuImportJobRecord["status"]
  draftItems: unknown
  warnings: unknown
  approvedAt: Date | null
  approvedByUserId: string | null
  lastError: string | null
  createdAt: Date
}): MenuImportJobRecord {
  return {
    ...row,
    draftItems: Array.isArray(row.draftItems) ? (row.draftItems as DraftMenuItem[]) : [],
    warnings: Array.isArray(row.warnings) ? (row.warnings as string[]) : [],
  }
}

export function createMenuImporterRepository(
  db = getPrismaClient(),
): MenuImporterRepository & DurableQueueRepository {
  return {
    async enqueueIfNew(input) {
      const existing = await db.durableQueueMessage.findUnique({
        where: { eventId: input.eventId },
      })
      if (existing) {
        return {
          message: {
            ...existing,
            payload: (existing.payload as Record<string, unknown>) ?? {},
          },
          enqueued: false,
        }
      }
      const created = await db.durableQueueMessage.create({
        data: {
          tenantId: input.tenantId,
          restaurantId: input.restaurantId,
          topic: input.topic,
          eventId: input.eventId,
          payload: input.payload as Prisma.InputJsonValue,
          maxAttempts: input.maxAttempts ?? 5,
        },
      })
      return {
        message: {
          ...created,
          payload: (created.payload as Record<string, unknown>) ?? {},
        },
        enqueued: true,
      }
    },

    async claimDueMessages(input) {
      const leaseExpires = new Date(input.now.getTime() + input.visibilityTimeoutMs)
      const candidates = await db.durableQueueMessage.findMany({
        where: {
          topic: input.topic,
          OR: [
            { status: "pending", visibleAt: { lte: input.now } },
            { status: "processing", visibleAt: { lte: input.now } },
          ],
        },
        orderBy: { visibleAt: "asc" },
        take: input.limit,
      })

      const claimed: DurableQueueMessageRecord[] = []
      for (const candidate of candidates) {
        const updated = await db.durableQueueMessage.updateMany({
          where: {
            id: candidate.id,
            status: candidate.status,
            visibleAt: { lte: input.now },
          },
          data: {
            status: "processing",
            attempts: candidate.attempts + 1,
            leaseToken: input.leaseToken,
            visibleAt: leaseExpires,
          },
        })
        if (updated.count === 1) {
          claimed.push({
            ...candidate,
            status: "processing",
            attempts: candidate.attempts + 1,
            leaseToken: input.leaseToken,
            visibleAt: leaseExpires,
            payload: (candidate.payload as Record<string, unknown>) ?? {},
          })
        }
      }
      return claimed
    },

    async markCompleted(messageId, leaseToken, now) {
      await db.durableQueueMessage.updateMany({
        where: { id: messageId, leaseToken },
        data: { status: "completed", completedAt: now, leaseToken: null },
      })
    },

    async markFailedOrDeadLetter(input) {
      const nextStatus: QueueMessageStatus =
        input.attempts >= input.maxAttempts ? "dead_letter" : "pending"
      await db.durableQueueMessage.updateMany({
        where: { id: input.messageId, leaseToken: input.leaseToken },
        data: {
          status: nextStatus,
          lastError: input.errorMessage,
          visibleAt: input.nextVisibleAt,
          leaseToken: null,
        },
      })
      return nextStatus
    },

    async findByIdempotencyKey(tenantId, restaurantId, idempotencyKey) {
      const row = await db.menuImportJob.findUnique({
        where: {
          tenantId_restaurantId_idempotencyKey: {
            tenantId,
            restaurantId,
            idempotencyKey,
          },
        },
      })
      return row ? toJobRecord(row) : null
    },

    async findJobById(tenantId, restaurantId, jobId) {
      const row = await db.menuImportJob.findFirst({
        where: { id: jobId, tenantId, restaurantId },
      })
      return row ? toJobRecord(row) : null
    },

    async listJobs(tenantId, restaurantId) {
      const rows = await db.menuImportJob.findMany({
        where: { tenantId, restaurantId },
        orderBy: { createdAt: "desc" },
        take: 25,
      })
      return rows.map(toJobRecord)
    },

    async createJob(input) {
      const row = await db.menuImportJob.create({
        data: {
          tenantId: input.tenantId,
          restaurantId: input.restaurantId,
          createdByUserId: input.createdByUserId,
          sourceType: input.sourceType,
          sourceRef: input.sourceRef,
          rawPayload: input.rawPayload,
          idempotencyKey: input.idempotencyKey,
        },
      })
      return toJobRecord(row)
    },

    async updateJobDraft(input) {
      const row = await db.menuImportJob.update({
        where: { id: input.jobId },
        data: {
          status: input.status,
          draftItems: input.draftItems as unknown as Prisma.InputJsonValue,
          warnings: input.warnings as unknown as Prisma.InputJsonValue,
          lastError: input.lastError ?? null,
        },
      })
      return toJobRecord(row)
    },

    async approveAndPublishDraft(input) {
      return db.$transaction(async (tx) => {
        const categoryMap = new Map<string, string>()
        let createdCategories = 0
        let createdItems = 0

        for (const item of input.draftItems) {
          let categoryId = categoryMap.get(item.categoryName)
          if (!categoryId) {
            const existingCat = await tx.menuCategory.findFirst({
              where: {
                tenantId: input.tenantId,
                restaurantId: input.restaurantId,
                name: item.categoryName,
              },
              select: { id: true },
            })
            if (existingCat) {
              categoryId = existingCat.id
            } else {
              const createdCat = await tx.menuCategory.create({
                data: {
                  tenantId: input.tenantId,
                  restaurantId: input.restaurantId,
                  name: item.categoryName,
                  isPublished: true,
                },
                select: { id: true },
              })
              categoryId = createdCat.id
              createdCategories += 1
            }
            categoryMap.set(item.categoryName, categoryId)
          }

          await tx.menuItem.create({
            data: {
              tenantId: input.tenantId,
              restaurantId: input.restaurantId,
              categoryId,
              name: item.name,
              description: item.description,
              priceCents: item.priceCents,
              imagePath: item.imageUrl,
              isPublished: true,
              isAvailable: true,
            },
          })
          createdItems += 1
        }

        const updatedJob = await tx.menuImportJob.update({
          where: { id: input.jobId },
          data: {
            status: "approved",
            approvedAt: input.now,
            approvedByUserId: input.approvedByUserId,
          },
        })

        return {
          job: toJobRecord(updatedJob),
          createdCategories,
          createdItems,
        }
      })
    },
  }
}
