import { describe, expect, test } from "bun:test"

import {
  enqueueDurableMessage,
  processDurableQueueBatch,
  type DurableQueueMessageRecord,
  type DurableQueueRepository,
} from "@/business/importer/durableQueue"
import {
  approveMenuImportJob,
  createMenuImportJob,
  MenuImporterError,
  normalizeImageUrl,
  parseMenuCsv,
  processMenuImportJob,
  type MenuImportJobRecord,
  type MenuImporterRepository,
} from "@/business/importer/menuImporter"

function makeRepos() {
  const jobs = new Map<string, MenuImportJobRecord>()
  const queue = new Map<string, DurableQueueMessageRecord>()

  const queueRepo: DurableQueueRepository = {
    async enqueueIfNew(input) {
      if (queue.has(input.eventId)) {
        return { message: queue.get(input.eventId)!, enqueued: false }
      }
      const msg: DurableQueueMessageRecord = {
        id: `q_${queue.size + 1}`,
        tenantId: input.tenantId,
        restaurantId: input.restaurantId,
        topic: input.topic,
        eventId: input.eventId,
        payload: input.payload,
        status: "pending",
        attempts: 0,
        maxAttempts: input.maxAttempts ?? 5,
        visibleAt: new Date("2026-12-23T15:00:00Z"),
        leaseToken: null,
        lastError: null,
        completedAt: null,
      }
      queue.set(input.eventId, msg)
      return { message: msg, enqueued: true }
    },
    async claimDueMessages(input) {
      const claimed: DurableQueueMessageRecord[] = []
      for (const msg of queue.values()) {
        if (
          msg.topic === input.topic &&
          (msg.status === "pending" || msg.status === "processing") &&
          msg.visibleAt.getTime() <= input.now.getTime() &&
          claimed.length < input.limit
        ) {
          msg.status = "processing"
          msg.attempts += 1
          msg.leaseToken = input.leaseToken
          msg.visibleAt = new Date(input.now.getTime() + input.visibilityTimeoutMs)
          claimed.push({ ...msg })
        }
      }
      return claimed
    },
    async markCompleted(messageId, _leaseToken, now) {
      for (const msg of queue.values()) {
        if (msg.id === messageId) {
          msg.status = "completed"
          msg.completedAt = now
          msg.leaseToken = null
        }
      }
    },
    async markFailedOrDeadLetter(input) {
      for (const msg of queue.values()) {
        if (msg.id === input.messageId) {
          const next = input.attempts >= input.maxAttempts ? "dead_letter" : "pending"
          msg.status = next
          msg.lastError = input.errorMessage
          msg.visibleAt = input.nextVisibleAt
          msg.leaseToken = null
          return next
        }
      }
      return "dead_letter"
    },
  }

  const importerRepo: MenuImporterRepository = {
    async findByIdempotencyKey(_t, _r, key) {
      return Array.from(jobs.values()).find((j) => j.idempotencyKey === key) ?? null
    },
    async findJobById(_t, _r, id) {
      return jobs.get(id) ?? null
    },
    async listJobs() {
      return Array.from(jobs.values())
    },
    async createJob(input) {
      const job: MenuImportJobRecord = {
        id: `job_${jobs.size + 1}`,
        tenantId: input.tenantId,
        restaurantId: input.restaurantId,
        createdByUserId: input.createdByUserId,
        sourceType: input.sourceType,
        sourceRef: input.sourceRef,
        rawPayload: input.rawPayload,
        idempotencyKey: input.idempotencyKey,
        status: "queued",
        draftItems: [],
        warnings: [],
        approvedAt: null,
        approvedByUserId: null,
        lastError: null,
        createdAt: new Date("2026-12-23T15:00:00Z"),
      }
      jobs.set(job.id, job)
      return job
    },
    async updateJobDraft(input) {
      const job = jobs.get(input.jobId)!
      const updated: MenuImportJobRecord = {
        ...job,
        status: input.status,
        draftItems: input.draftItems,
        warnings: input.warnings,
        lastError: input.lastError ?? null,
      }
      jobs.set(job.id, updated)
      return updated
    },
    async approveAndPublishDraft(input) {
      const job = jobs.get(input.jobId)!
      const updated: MenuImportJobRecord = {
        ...job,
        status: "approved",
        approvedAt: input.now,
        approvedByUserId: input.approvedByUserId,
      }
      jobs.set(job.id, updated)
      return {
        job: updated,
        createdCategories: new Set(input.draftItems.map((i) => i.categoryName)).size,
        createdItems: input.draftItems.length,
      }
    },
  }

  return { jobs, queue, queueRepo, importerRepo }
}

describe("M11 — Menu Importer & Idempotent Approval", () => {
  test("parses CSV, normalizes images, flags low confidence items", () => {
    const csv = [
      "categoria,nome,descricao,preco,imagem",
      "Lanches,X-Burger,Carne e queijo,29.90,https://cdn.cheffia.app/burger.jpg",
      ",Suco Natural,,invalid,javascript:alert(1)",
    ].join("\n")

    const parsed = parseMenuCsv(csv)
    expect(parsed.items).toHaveLength(2)
    expect(parsed.items[0].priceCents).toBe(2990)
    expect(parsed.items[0].confidence).toBe(0.95)
    expect(parsed.items[1].categoryName).toBe("Geral")
    expect(parsed.items[1].imageUrl).toBeNull()
    expect(parsed.items[1].warnings.length).toBeGreaterThanOrEqual(2)
    expect(normalizeImageUrl("https://a.com/x.png").url).toBe("https://a.com/x.png")
    expect(normalizeImageUrl("javascript:alert(1)").url).toBeNull()
  })

  test("creates idempotent import job, processes draft and approves without duplicating", async () => {
    const { importerRepo, queueRepo, queue } = makeRepos()
    const created = await createMenuImportJob(
      {
        tenantId: "t1",
        restaurantId: "r1",
        actorUserId: "u1",
        actorRole: "owner",
        sourceType: "csv",
        rawPayload: "Lanches,Burger,Delicioso,35.00,https://cdn.cheffia.app/b.jpg",
        idempotencyKey: "imp-1",
      },
      importerRepo,
      queueRepo,
    )
    expect(created.replayed).toBe(false)
    expect(queue.size).toBe(1)

    const replay = await createMenuImportJob(
      {
        tenantId: "t1",
        restaurantId: "r1",
        actorUserId: "u1",
        actorRole: "owner",
        sourceType: "csv",
        rawPayload: "Lanches,Burger,Delicioso,35.00,https://cdn.cheffia.app/b.jpg",
        idempotencyKey: "imp-1",
      },
      importerRepo,
      queueRepo,
    )
    expect(replay.replayed).toBe(true)

    const processed = await processMenuImportJob("t1", "r1", created.job.id, importerRepo)
    expect(processed.status).toBe("draft_ready")

    const approved = await approveMenuImportJob(
      { tenantId: "t1", restaurantId: "r1", jobId: created.job.id, actorUserId: "u1", actorRole: "owner" },
      importerRepo,
    )
    expect(approved.alreadyApproved).toBe(false)
    expect(approved.createdItems).toBe(1)

    const approvedAgain = await approveMenuImportJob(
      { tenantId: "t1", restaurantId: "r1", jobId: created.job.id, actorUserId: "u1", actorRole: "owner" },
      importerRepo,
    )
    expect(approvedAgain.alreadyApproved).toBe(true)
    expect(approvedAgain.createdItems).toBe(0)

    await expect(
      createMenuImportJob(
        {
          tenantId: "t1",
          restaurantId: "r1",
          actorUserId: "u1",
          actorRole: "kitchen",
          sourceType: "csv",
          rawPayload: "a,b,,10",
          idempotencyKey: "imp-2",
        },
        importerRepo,
        queueRepo,
      ),
    ).rejects.toBeInstanceOf(MenuImporterError)
  })
})

describe("M11 — Durable At-Least-Once Queue", () => {
  test("deduplicates by eventId, retries with backoff, and moves to dead_letter after maxAttempts", async () => {
    const { queueRepo, queue } = makeRepos()
    const first = await enqueueDurableMessage(
      {
        tenantId: "t1",
        restaurantId: "r1",
        topic: "menu.import.parse",
        eventId: "evt-q-1",
        payload: { jobId: "j1" },
        maxAttempts: 2,
      },
      queueRepo,
    )
    const dup = await enqueueDurableMessage(
      {
        tenantId: "t1",
        restaurantId: "r1",
        topic: "menu.import.parse",
        eventId: "evt-q-1",
        payload: { jobId: "j1" },
        maxAttempts: 2,
      },
      queueRepo,
    )
    expect(first.enqueued).toBe(true)
    expect(dup.enqueued).toBe(false)

    const t0 = new Date("2026-12-23T15:00:00Z")
    const attempt1 = await processDurableQueueBatch(
      { topic: "menu.import.parse", now: t0 },
      async () => {
        throw new Error("TRANSIENT_FAILURE")
      },
      queueRepo,
    )
    expect(attempt1).toEqual({ claimed: 1, completed: 0, retried: 1, deadLettered: 0 })

    const t1 = new Date(t0.getTime() + 60_000)
    const attempt2 = await processDurableQueueBatch(
      { topic: "menu.import.parse", now: t1 },
      async () => {
        throw new Error("PERMANENT_FAILURE")
      },
      queueRepo,
    )
    expect(attempt2).toEqual({ claimed: 1, completed: 0, retried: 0, deadLettered: 1 })
    expect(queue.get("evt-q-1")!.status).toBe("dead_letter")
    expect(queue.get("evt-q-1")!.lastError).toBe("PERMANENT_FAILURE")
  })
})
