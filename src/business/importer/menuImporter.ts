import type { MenuImportSourceType, MenuImportStatus } from "@/generated/prisma/client"
import { enqueueDurableMessage, type DurableQueueRepository } from "./durableQueue"

export type DraftMenuItem = {
  categoryName: string
  name: string
  description: string | null
  priceCents: number
  imageUrl: string | null
  confidence: number
  warnings: string[]
}

export type MenuImportJobRecord = {
  id: string
  tenantId: string
  restaurantId: string
  createdByUserId: string
  sourceType: MenuImportSourceType
  sourceRef: string | null
  rawPayload: string | null
  idempotencyKey: string
  status: MenuImportStatus
  draftItems: DraftMenuItem[]
  warnings: string[]
  approvedAt: Date | null
  approvedByUserId: string | null
  lastError: string | null
  createdAt: Date
}

export class MenuImporterError extends Error {
  constructor(
    public readonly code: string,
    public readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

export function normalizeImageUrl(raw: string | null | undefined): {
  url: string | null
  warning: string | null
} {
  if (!raw || !raw.trim()) return { url: null, warning: null }
  const trimmed = raw.trim()
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return { url: null, warning: `URL de imagem insegura ignorada: ${trimmed}` }
    }
    return { url: parsed.toString(), warning: null }
  } catch {
    return { url: null, warning: `URL de imagem inválida ignorada: ${trimmed}` }
  }
}

function parsePriceToCents(raw: string | undefined): { cents: number; warning: string | null } {
  if (!raw || !raw.trim()) {
    return { cents: 0, warning: "Preço ausente — revisar antes de aprovar." }
  }
  const normalized = raw.trim().replace(/[R$\s]/g, "").replace(",", ".")
  const parsed = Number(normalized)
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return { cents: 0, warning: `Preço inválido ("${raw.trim()}") — revisar antes de aprovar.` }
  }
  return { cents: Math.round(parsed * 100), warning: null }
}

/**
 * Parses CSV/TSV rows (`category,name,description,price,imageUrl`) into reviewable draft items
 * with confidence scores and explicit warnings for human review.
 */
export function parseMenuCsv(rawCsv: string): {
  items: DraftMenuItem[]
  warnings: string[]
} {
  const lines = rawCsv
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)

  if (lines.length === 0) {
    return { items: [], warnings: ["Arquivo ou conteúdo vazio."] }
  }

  const separator = lines[0].includes(";") ? ";" : lines[0].includes("\t") ? "\t" : ","
  const startIndex = /categoria|category|nome|name/i.test(lines[0]) ? 1 : 0
  const items: DraftMenuItem[] = []
  const warnings: string[] = []

  for (let i = startIndex; i < lines.length; i += 1) {
    const cols = lines[i].split(separator).map((c) => c.trim())
    const categoryName = cols[0] || "Geral"
    const name = cols[1] || ""
    if (!name) {
      warnings.push(`Linha ${i + 1}: nome do item ausente (ignorada).`)
      continue
    }

    const description = cols[2] ? cols[2] : null
    const price = parsePriceToCents(cols[3])
    const image = normalizeImageUrl(cols[4])

    const itemWarnings: string[] = []
    if (!cols[0]) itemWarnings.push("Categoria inferida como Geral.")
    if (price.warning) itemWarnings.push(price.warning)
    if (image.warning) itemWarnings.push(image.warning)

    const confidence =
      itemWarnings.length === 0 ? 0.95 : Math.max(0.4, 0.9 - itemWarnings.length * 0.2)

    items.push({
      categoryName,
      name,
      description,
      priceCents: price.cents,
      imageUrl: image.url,
      confidence: Number(confidence.toFixed(2)),
      warnings: itemWarnings,
    })
  }

  return { items, warnings }
}

export type MenuImporterRepository = {
  findByIdempotencyKey(
    tenantId: string,
    restaurantId: string,
    idempotencyKey: string,
  ): Promise<MenuImportJobRecord | null>
  findJobById(tenantId: string, restaurantId: string, jobId: string): Promise<MenuImportJobRecord | null>
  listJobs(tenantId: string, restaurantId: string): Promise<MenuImportJobRecord[]>
  createJob(input: {
    tenantId: string
    restaurantId: string
    createdByUserId: string
    sourceType: MenuImportSourceType
    sourceRef: string | null
    rawPayload: string | null
    idempotencyKey: string
  }): Promise<MenuImportJobRecord>
  updateJobDraft(input: {
    jobId: string
    status: MenuImportStatus
    draftItems: DraftMenuItem[]
    warnings: string[]
    lastError?: string | null
  }): Promise<MenuImportJobRecord>
  approveAndPublishDraft(input: {
    tenantId: string
    restaurantId: string
    jobId: string
    approvedByUserId: string
    draftItems: DraftMenuItem[]
    now: Date
  }): Promise<{ job: MenuImportJobRecord; createdCategories: number; createdItems: number }>
}

export async function createMenuImportJob(
  input: {
    tenantId: string
    restaurantId: string
    actorUserId: string
    actorRole: string
    sourceType: MenuImportSourceType
    sourceRef?: string | null
    rawPayload?: string | null
    idempotencyKey: string
  },
  repository: MenuImporterRepository,
  queueRepository: DurableQueueRepository,
): Promise<{ job: MenuImportJobRecord; replayed: boolean }> {
  if (input.actorRole !== "owner" && input.actorRole !== "manager") {
    throw new MenuImporterError("FORBIDDEN", 403, "Sem permissão para importar cardápio.")
  }
  if (!input.idempotencyKey.trim()) {
    throw new MenuImporterError("IDEMPOTENCY_KEY_REQUIRED", 400, "Idempotency-Key obrigatório.")
  }
  if (input.sourceType === "url" && !input.sourceRef?.trim()) {
    throw new MenuImporterError("SOURCE_URL_REQUIRED", 400, "URL do cardápio é obrigatória.")
  }
  if ((input.sourceType === "csv" || input.sourceType === "excel") && !input.rawPayload?.trim()) {
    throw new MenuImporterError("SOURCE_CONTENT_REQUIRED", 400, "Conteúdo do arquivo é obrigatório.")
  }

  const existing = await repository.findByIdempotencyKey(
    input.tenantId,
    input.restaurantId,
    input.idempotencyKey,
  )
  if (existing) {
    return { job: existing, replayed: true }
  }

  const job = await repository.createJob({
    tenantId: input.tenantId,
    restaurantId: input.restaurantId,
    createdByUserId: input.actorUserId,
    sourceType: input.sourceType,
    sourceRef: input.sourceRef?.trim() || null,
    rawPayload: input.rawPayload ?? null,
    idempotencyKey: input.idempotencyKey,
  })

  await enqueueDurableMessage(
    {
      tenantId: input.tenantId,
      restaurantId: input.restaurantId,
      topic: "menu.import.parse",
      eventId: `menu_import:${job.id}`,
      payload: {
        jobId: job.id,
        tenantId: input.tenantId,
        restaurantId: input.restaurantId,
      },
    },
    queueRepository,
  )

  return { job, replayed: false }
}

export async function processMenuImportJob(
  tenantId: string,
  restaurantId: string,
  jobId: string,
  repository: MenuImporterRepository,
): Promise<MenuImportJobRecord> {
  const job = await repository.findJobById(tenantId, restaurantId, jobId)
  if (!job) {
    throw new MenuImporterError("IMPORT_JOB_NOT_FOUND", 404, "Job de importação não encontrado.")
  }
  if (job.status === "approved" || job.status === "draft_ready") {
    return job
  }

  if (job.sourceType === "url") {
    return repository.updateJobDraft({
      jobId: job.id,
      status: "draft_ready",
      draftItems: job.rawPayload ? parseMenuCsv(job.rawPayload).items : [],
      warnings: [
        `Link registrado (${job.sourceRef ?? ""}). Revise e complete os itens antes de aprovar.`,
      ],
    })
  }

  const parsed = parseMenuCsv(job.rawPayload ?? "")
  return repository.updateJobDraft({
    jobId: job.id,
    status: parsed.items.length > 0 ? "draft_ready" : "failed",
    draftItems: parsed.items,
    warnings: parsed.warnings,
    lastError: parsed.items.length === 0 ? "Nenhum item válido encontrado no arquivo." : null,
  })
}

export async function approveMenuImportJob(
  input: {
    tenantId: string
    restaurantId: string
    jobId: string
    actorUserId: string
    actorRole: string
    now?: Date
  },
  repository: MenuImporterRepository,
): Promise<{
  job: MenuImportJobRecord
  alreadyApproved: boolean
  createdCategories: number
  createdItems: number
}> {
  if (input.actorRole !== "owner" && input.actorRole !== "manager") {
    throw new MenuImporterError("FORBIDDEN", 403, "Sem permissão para aprovar importação.")
  }

  const job = await repository.findJobById(input.tenantId, input.restaurantId, input.jobId)
  if (!job) {
    throw new MenuImporterError("IMPORT_JOB_NOT_FOUND", 404, "Job de importação não encontrado.")
  }

  if (job.status === "approved") {
    return { job, alreadyApproved: true, createdCategories: 0, createdItems: 0 }
  }

  if (job.draftItems.length === 0) {
    throw new MenuImporterError("EMPTY_IMPORT_DRAFT", 400, "O rascunho não possui itens para aprovar.")
  }

  const invalidPrice = job.draftItems.find((item) => item.priceCents <= 0)
  if (invalidPrice) {
    throw new MenuImporterError(
      "INVALID_DRAFT_PRICE",
      400,
      `O item "${invalidPrice.name}" precisa de preço válido antes da aprovação.`,
    )
  }

  const result = await repository.approveAndPublishDraft({
    tenantId: input.tenantId,
    restaurantId: input.restaurantId,
    jobId: job.id,
    approvedByUserId: input.actorUserId,
    draftItems: job.draftItems,
    now: input.now ?? new Date(),
  })

  return { ...result, alreadyApproved: false }
}
