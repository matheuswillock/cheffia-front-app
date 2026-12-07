import { EventEmitter } from "node:events"
import { describe, expect, mock, test } from "bun:test"
import {
  buildStripeListenArgs,
  extractNextDevPort,
  parseDevPort,
  prefixStream,
  shouldStartStripeListen,
  startDev,
  STRIPE_WEBHOOK_EVENTS,
} from "../../scripts/dev-local.mjs"

function makeFakeChild() {
  const child = new EventEmitter() as EventEmitter & {
    stdout: EventEmitter
    stderr: EventEmitter
    killed: boolean
    kill: ReturnType<typeof mock>
  }
  child.stdout = new EventEmitter()
  child.stderr = new EventEmitter()
  child.killed = false
  child.kill = mock(() => {
    child.killed = true
    return true
  })
  return child
}

describe("dev-local script helpers", () => {
  test("STRIPE_WEBHOOK_EVENTS covers all 6 snapshot events handled by the webhook route", () => {
    expect(STRIPE_WEBHOOK_EVENTS).toEqual([
      "customer.subscription.created",
      "customer.subscription.updated",
      "customer.subscription.deleted",
      "invoice.payment_failed",
      "checkout.session.completed",
      "checkout.session.async_payment_succeeded",
    ])
  })

  test("parseDevPort defaults to 3000 and respects -p / --port", () => {
    expect(parseDevPort([])).toBe("3000")
    expect(parseDevPort(["-p", "3005"])).toBe("3005")
    expect(parseDevPort(["--port", "4000"])).toBe("4000")
    expect(parseDevPort(["--port=4500"])).toBe("4500")
  })

  test("buildStripeListenArgs targets the local webhook endpoint on the resolved port", () => {
    expect(buildStripeListenArgs("3000")).toEqual([
      "listen",
      "--events",
      STRIPE_WEBHOOK_EVENTS.join(","),
      "--forward-to",
      "localhost:3000/api/internal/stripe/webhook",
    ])
    expect(buildStripeListenArgs("3005")).toContain("localhost:3005/api/internal/stripe/webhook")
  })

  test("shouldStartStripeListen can be disabled via CHEFFIA_SKIP_STRIPE_LISTEN=1", () => {
    expect(shouldStartStripeListen({})).toBe(true)
    expect(shouldStartStripeListen({ CHEFFIA_SKIP_STRIPE_LISTEN: "0" })).toBe(true)
    expect(shouldStartStripeListen({ CHEFFIA_SKIP_STRIPE_LISTEN: "1" })).toBe(false)
  })

  test("prefixStream prefixes lines and flushes trailing buffer on end", () => {
    const stream = new EventEmitter()
    const chunks: string[] = []
    prefixStream(stream, "[stripe]", { write: (s: string) => chunks.push(s) })
    stream.emit("data", Buffer.from("line one\nline two\ntrailing"))
    stream.emit("end")
    expect(chunks).toEqual(["[stripe] line one\n", "[stripe] line two\n", "[stripe] trailing\n"])
  })

  test("extractNextDevPort parses the actual bound port from Next.js stdout (including ANSI codes)", () => {
    expect(extractNextDevPort("   - Local:        http://localhost:3001")).toBe("3001")
    expect(extractNextDevPort("\u001b[32m- Local:\u001b[39m http://127.0.0.1:4123")).toBe("4123")
    expect(extractNextDevPort("   - Network:      http://192.168.15.10:3001")).toBeNull()
    expect(extractNextDevPort("Ready in 1460ms")).toBeNull()
  })

  test("startDev spawns stripe listen on the actual port detected from next dev stdout", () => {
    const nextChild = makeFakeChild()
    const stripeChild = makeFakeChild()
    const spawnFn = mock((cmd: string, _args?: string[]) => (cmd === "bunx" ? nextChild : stripeChild))
    const spawnSyncFn = mock(() => ({ status: 0 }))
    const exit = mock(() => {})
    const signals: Record<string, () => void> = {}
    const logger = { log: mock(() => {}), warn: mock(() => {}) }

    startDev({
      argv: ["next", "dev"],
      env: { NODE_ENV: "development" },
      spawnFn: spawnFn as never,
      spawnSyncFn: spawnSyncFn as never,
      stdout: { write: () => true } as never,
      stderr: { write: () => true } as never,
      logger: logger as never,
      onSignal: ((sig: string, fn: () => void) => {
        signals[sig] = fn
      }) as never,
      exit: exit as never,
    })

    // Only next dev is spawned initially; stripe listen waits for the actual bound port
    expect(spawnFn).toHaveBeenCalledTimes(1)
    expect(spawnFn.mock.calls[0]?.[0]).toBe("bunx")
    expect(spawnFn.mock.calls[0]?.[1]).toEqual(["next", "dev"])

    // Next.js falls back to 3001 and prints it
    nextChild.stdout.emit("data", Buffer.from("⚠ Port 3000 is in use, trying 3001 instead.\n"))
    expect(spawnFn).toHaveBeenCalledTimes(1)

    nextChild.stdout.emit("data", Buffer.from("   - Local:        http://localhost:3001\n"))
    expect(spawnFn).toHaveBeenCalledTimes(2)
    expect(spawnFn.mock.calls[1]?.[0]).toBe("stripe")
    expect(spawnFn.mock.calls[1]?.[1]).toContain("localhost:3001/api/internal/stripe/webhook")

    // Emitting again does not spawn a second listener
    nextChild.stdout.emit("data", Buffer.from("   - Local:        http://localhost:3001\n"))
    expect(spawnFn).toHaveBeenCalledTimes(2)

    stripeChild.emit("exit", 1)
    expect(logger.warn).toHaveBeenCalled()

    signals.SIGINT?.()
    expect(stripeChild.kill).toHaveBeenCalledWith("SIGINT")
    expect(nextChild.kill).toHaveBeenCalledWith("SIGINT")

    nextChild.emit("exit", 0)
    expect(exit).toHaveBeenCalledWith(0)
  })

  test("startDev warns and skips stripe listen when CLI is missing", () => {
    const nextChild = makeFakeChild()
    const spawnFn = mock(() => nextChild)
    const spawnSyncFn = mock(() => ({ status: 1 }))
    const logger = { log: mock(() => {}), warn: mock(() => {}) }

    const result = startDev({
      argv: [],
      env: { NODE_ENV: "development" },
      spawnFn: spawnFn as never,
      spawnSyncFn: spawnSyncFn as never,
      logger: logger as never,
      onSignal: (() => {}) as never,
      exit: (() => {}) as never,
    })

    expect(result.stripeProcess).toBeNull()
    expect(spawnFn).toHaveBeenCalledTimes(1)
    expect(logger.warn).toHaveBeenCalled()
  })
})
