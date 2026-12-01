const baseUrl = (process.env.SMOKE_BASE_URL || "http://localhost:3000").replace(/\/$/, "")

async function runSmoke() {
  const healthRes = await fetch(`${baseUrl}/api/health`, {
    headers: { "X-Request-Id": `smoke-${Date.now()}` },
  })
  if (healthRes.status !== 200) {
    throw new Error(`Health smoke failed with status ${healthRes.status}`)
  }
  const health = await healthRes.json()
  if (health.status !== "ok" || health.dependencies?.database !== "ok") {
    throw new Error(`Unexpected health payload: ${JSON.stringify(health)}`)
  }
  if (!healthRes.headers.get("x-request-id")) {
    throw new Error("Missing X-Request-Id header on /api/health")
  }

  const homeRes = await fetch(`${baseUrl}/`)
  if (homeRes.status !== 200) {
    throw new Error(`Home smoke failed with status ${homeRes.status}`)
  }

  console.log(`Smoke passed for ${baseUrl} (latencyMs=${health.latencyMs ?? "n/a"})`)
}

runSmoke().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error))
  process.exit(1)
})
