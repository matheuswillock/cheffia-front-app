import { processDurableQueueBatch } from "@/business/importer/durableQueue"
import { processMenuImportJob } from "@/business/importer/menuImporter"
import { createMenuImporterRepository } from "@/server/importer/menuImporterRepository"
import { getPrismaClient } from "@/server/infra/prisma/client"
import { jsonWithRequestId } from "@/server/ordering/requestContext"

export const dynamic = "force-dynamic"

async function handle(request: Request) {
  const secret = process.env.CRON_SECRET
  const auth = request.headers.get("authorization")
  if (!secret || auth !== `Bearer ${secret}`) {
    return jsonWithRequestId(request, { code: "UNAUTHORIZED" }, { status: 401 })
  }

  const repo = createMenuImporterRepository(getPrismaClient())
  const result = await processDurableQueueBatch(
    { topic: "menu.import.parse", limit: 10 },
    async (msg) => {
      const jobId = typeof msg.payload.jobId === "string" ? msg.payload.jobId : ""
      if (!jobId) throw new Error("MISSING_JOB_ID")
      await processMenuImportJob(msg.tenantId, msg.restaurantId, jobId, repo)
    },
    repo,
  )

  return jsonWithRequestId(request, result, { status: 200 })
}

export const GET = handle
export const POST = handle
