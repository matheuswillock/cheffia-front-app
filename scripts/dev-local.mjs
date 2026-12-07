import { spawn, spawnSync } from "node:child_process"
import { pathToFileURL } from "node:url"

export const STRIPE_WEBHOOK_EVENTS = [
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "invoice.payment_failed",
  "checkout.session.completed",
  "checkout.session.async_payment_succeeded",
]

export function parseDevPort(args) {
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i]
    if (arg === "-p" || arg === "--port") {
      const next = args[i + 1]
      if (next) return next
    }
    if (arg.startsWith("--port=")) {
      return arg.slice("--port=".length) || "3000"
    }
  }
  return "3000"
}

export function buildStripeListenArgs(port) {
  return [
    "listen",
    "--events",
    STRIPE_WEBHOOK_EVENTS.join(","),
    "--forward-to",
    `localhost:${port}/api/internal/stripe/webhook`,
  ]
}

/** @param {Record<string, string | undefined>} [env] */
export function shouldStartStripeListen(env = process.env) {
  return env.CHEFFIA_SKIP_STRIPE_LISTEN !== "1"
}

function prefixStream(stream, prefix, target) {
  if (!stream) return
  let buffer = ""
  stream.on("data", (chunk) => {
    buffer += chunk.toString()
    const lines = buffer.split(/\r?\n/)
    buffer = lines.pop() ?? ""
    for (const line of lines) {
      if (line.length > 0) target.write(`${prefix} ${line}\n`)
    }
  })
  stream.on("end", () => {
    if (buffer.length > 0) target.write(`${prefix} ${buffer}\n`)
  })
}

function startDev() {
  const rawArgs = process.argv.slice(2)
  const extraArgs =
    rawArgs[0] === "next" && rawArgs[1] === "dev" ? rawArgs.slice(2) : rawArgs
  const port = parseDevPort(extraArgs)

  const nextProcess = spawn("bunx", ["next", "dev", ...extraArgs], {
    stdio: "inherit",
    env: {
      ...process.env,
      NODE_TLS_REJECT_UNAUTHORIZED: "0",
      NODE_ENV: "development",
    },
  })

  let stripeProcess = null

  if (shouldStartStripeListen(process.env)) {
    const check = spawnSync("which", ["stripe"], { stdio: "ignore" })
    if (check.status === 0) {
      const listenArgs = buildStripeListenArgs(port)
      console.log(`[stripe] Starting webhook listener -> localhost:${port}/api/internal/stripe/webhook`)
      stripeProcess = spawn("stripe", listenArgs, {
        stdio: ["ignore", "pipe", "pipe"],
        env: process.env,
      })
      prefixStream(stripeProcess.stdout, "[stripe]", process.stdout)
      prefixStream(stripeProcess.stderr, "[stripe]", process.stderr)
      stripeProcess.on("exit", (code) => {
        if (code !== null && code !== 0) {
          console.warn(
            `[stripe] stripe listen exited with code ${code}. If not authenticated, run 'stripe login'.`
          )
        }
      })
    } else {
      console.warn("[stripe] Stripe CLI not found; skipping automatic webhook listener.")
    }
  }

  const shutdown = (signal) => {
    if (stripeProcess && !stripeProcess.killed) {
      stripeProcess.kill(signal)
    }
    if (!nextProcess.killed) {
      nextProcess.kill(signal)
    }
  }

  process.on("SIGINT", () => shutdown("SIGINT"))
  process.on("SIGTERM", () => shutdown("SIGTERM"))

  nextProcess.on("exit", (code) => {
    if (stripeProcess && !stripeProcess.killed) {
      stripeProcess.kill("SIGTERM")
    }
    process.exit(code ?? 0)
  })
}

const isEntrypoint =
  typeof process.argv[1] === "string" &&
  import.meta.url === pathToFileURL(process.argv[1]).href

if (isEntrypoint) {
  startDev()
}
