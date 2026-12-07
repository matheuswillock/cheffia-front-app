import { describe, expect, test } from "bun:test"
import {
  buildStripeListenArgs,
  parseDevPort,
  shouldStartStripeListen,
  STRIPE_WEBHOOK_EVENTS,
} from "../../scripts/dev-local.mjs"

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
})
