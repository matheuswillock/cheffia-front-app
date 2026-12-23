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

const ANSI_ESCAPE_RE = /\u001b\[[0-9;]*m/g
const LOCAL_URL_PORT_RE = /-\s*Local:\s*https?:\/\/[^:\s]+:(\d+)/i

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

export function extractNextDevPort(text) {
  if (!text) return null
  const clean = text.replace(ANSI_ESCAPE_RE, "")
  const match = clean.match(LOCAL_URL_PORT_RE)
  return match?.[1] ?? null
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

export function prefixStream(stream, prefix, target) {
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

export function startDev({
  argv = process.argv.slice(2),
  env = process.env,
  spawnFn = spawn,
  spawnSyncFn = spawnSync,
  stdout = process.stdout,
  stderr = process.stderr,
  logger = console,
  onSignal = (sig, fn) => process.on(sig, fn),
  exit = (code) => process.exit(code),
} = {}) {
  const extraArgs =
    argv[0] === "next" && argv[1] === "dev" ? argv.slice(2) : argv
  const fallbackPort = parseDevPort(extraArgs)

  const nextProcess = spawnFn("bunx", ["next", "dev", ...extraArgs], {
    stdio: ["inherit", "pipe", "pipe"],
    env: {
      ...env,
      NODE_TLS_REJECT_UNAUTHORIZED: "0",
      NODE_ENV: "development",
    },
  })

  let stripeProcess = null
  let stripeStarted = false

  const startStripe = (port) => {
    if (stripeStarted) return
    stripeStarted = true
    const listenArgs = buildStripeListenArgs(port)
    logger.log(`[stripe] Starting webhook listener -> localhost:${port}/api/internal/stripe/webhook`)
    stripeProcess = spawnFn("stripe", listenArgs, {
      stdio: ["ignore", "pipe", "pipe"],
      env,
    })
    prefixStream(stripeProcess.stdout, "[stripe]", stdout)
    prefixStream(stripeProcess.stderr, "[stripe]", stderr)
    stripeProcess.on("exit", (code) => {
      if (code !== null && code !== 0) {
        logger.warn(
          `[stripe] stripe listen exited with code ${code}. If not authenticated, run 'stripe login'.`
        )
      }
    })
  }

  const stripeEnabled =
    shouldStartStripeListen(env) &&
    spawnSyncFn("which", ["stripe"], { stdio: "ignore" }).status === 0

  if (shouldStartStripeListen(env) && !stripeEnabled) {
    logger.warn("[stripe] Stripe CLI not found; skipping automatic webhook listener.")
  }

  nextProcess.stdout?.on("data", (chunk) => {
    stdout.write(chunk)
    if (!stripeEnabled || stripeStarted) return
    const text = chunk.toString()
    const detectedPort = extractNextDevPort(text)
    if (detectedPort) {
      startStripe(detectedPort)
    } else if (/Ready in\s/i.test(text.replace(ANSI_ESCAPE_RE, ""))) {
      startStripe(fallbackPort)
    }
  })

  nextProcess.stderr?.on("data", (chunk) => {
    stderr.write(chunk)
  })

  const shutdown = (signal) => {
    if (stripeProcess && !stripeProcess.killed) {
      stripeProcess.kill(signal)
    }
    if (!nextProcess.killed) {
      nextProcess.kill(signal)
    }
  }

  onSignal("SIGINT", () => shutdown("SIGINT"))
  onSignal("SIGTERM", () => shutdown("SIGTERM"))

  nextProcess.on("exit", (code) => {
    if (stripeProcess && !stripeProcess.killed) {
      stripeProcess.kill("SIGTERM")
    }
    exit(code ?? 0)
  })

  return { nextProcess, stripeProcess, shutdown }
}

const isEntrypoint =
  typeof process.argv[1] === "string" &&
  import.meta.url === pathToFileURL(process.argv[1]).href

if (isEntrypoint) {
  startDev()
}
