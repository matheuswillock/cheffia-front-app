import { createOutboxCronHandler } from "@/server/ordering/outboxCronHandler"
import { publishPendingOutbox } from "@/server/ordering/publishOutbox"
import { withRequestId } from "@/server/ordering/requestContext"

export const dynamic = "force-dynamic"

async function handle(request: Request) {
  const response = await createOutboxCronHandler({
    secret: process.env.CRON_SECRET,
    publish: () => publishPendingOutbox(),
  })(request)
  return withRequestId(request, response)
}

// Vercel Cron calls GET; POST stays available for manual runs.
export const GET = handle
export const POST = handle
