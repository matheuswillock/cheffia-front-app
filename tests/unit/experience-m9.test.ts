import { describe, expect, test } from "bun:test"

import {
  BrandHubError,
  buildNfcTapUrl,
  canUseExperienceFeature,
  resolveEntryChannel,
  updateBrandHubSettings,
  type BrandHubConfig,
  type BrandHubRepository,
} from "@/business/experience/brandHub"
import {
  recordJourneyEvent,
  sanitizeJourneyMetadata,
  JourneyEventError,
  type JourneyEventRepository,
} from "@/business/experience/journeyEvents"
import {
  OrderReviewError,
  submitOrderReview,
  summarizeOrderReviews,
  type OrderReviewRecord,
  type OrderReviewRepository,
} from "@/business/experience/orderReview"

describe("M9 — Brand Hub, NFC pilot & Plan Gating", () => {
  const initialHub: BrandHubConfig = {
    tagline: null,
    logoPath: null,
    coverPath: null,
    googleReviewUrl: null,
    wifiSsid: null,
    wifiPassword: null,
    visualMenuEnabled: false,
  }

  function makeRepo(state = { ...initialHub }): BrandHubRepository {
    return {
      async getBrandHub() {
        return state
      },
      async updateBrandHub(_t, _r, patch) {
        Object.assign(state, patch)
        return { ...state }
      },
    }
  }

  test("allows owner/manager to update brand hub and visual menu mode", async () => {
    const updated = await updateBrandHubSettings(
      {
        tenantId: "t1",
        restaurantId: "r1",
        actorRole: "owner",
        tagline: "  Cozinha artesanal  ",
        googleReviewUrl: "https://g.page/r/cheffia",
        wifiSsid: "Cheffia_Guest",
        visualMenuEnabled: true,
      },
      makeRepo(),
    )

    expect(updated.tagline).toBe("Cozinha artesanal")
    expect(updated.googleReviewUrl).toBe("https://g.page/r/cheffia")
    expect(updated.wifiSsid).toBe("Cheffia_Guest")
    expect(updated.visualMenuEnabled).toBe(true)
  })

  test("blocks non-manager roles and invalid Google Review URLs", async () => {
    await expect(
      updateBrandHubSettings(
        { tenantId: "t1", restaurantId: "r1", actorRole: "kitchen", tagline: "x" },
        makeRepo(),
      ),
    ).rejects.toBeInstanceOf(BrandHubError)

    await expect(
      updateBrandHubSettings(
        {
          tenantId: "t1",
          restaurantId: "r1",
          actorRole: "owner",
          googleReviewUrl: "javascript:alert(1)",
        },
        makeRepo(),
      ),
    ).rejects.toThrow("URL do Google Review")
  })

  test("builds NFC NDEF tap URL and resolves channel with QR fallback", () => {
    const url = buildNfcTapUrl("https://app.cheffia.app", "v1.abc.sig")
    expect(url).toBe("https://app.cheffia.app/table/v1.abc.sig?channel=nfc")
    expect(resolveEntryChannel("nfc")).toBe("nfc")
    expect(resolveEntryChannel(undefined)).toBe("qr")
  })

  test("gates experience features to Pro+ plans", () => {
    expect(canUseExperienceFeature("basic", "brand_hub")).toBe(false)
    expect(canUseExperienceFeature("pro", "brand_hub")).toBe(true)
    expect(canUseExperienceFeature("complete", "nfc_pilot")).toBe(true)
  })
})

describe("M9 — Post-delivery Order Review", () => {
  function makeReviewRepo(opts: {
    status?: string
    googleReviewUrl?: string | null
    existing?: OrderReviewRecord | null
  }): OrderReviewRepository {
    let stored: OrderReviewRecord | null = opts.existing ?? null
    return {
      async findOrderForReview() {
        return {
          id: "ord_1",
          tenantId: "t1",
          restaurantId: "r1",
          sessionId: "sess_1",
          status: opts.status ?? "delivered",
          googleReviewUrl: opts.googleReviewUrl ?? "https://g.page/r/cheffia",
        }
      },
      async findReviewByOrderId() {
        return stored
      },
      async createReview(input) {
        stored = {
          id: "rev_1",
          ...input,
          googleClickedAt: null,
          createdAt: new Date("2026-12-23T15:00:00Z"),
        }
        return stored
      },
      async markGoogleClicked() {},
    }
  }

  test("rejects reviews when order is not delivered", async () => {
    await expect(
      submitOrderReview(
        {
          orderId: "ord_1",
          sessionId: "sess_1",
          sessionTokenHash: "hash",
          rating: 5,
        },
        makeReviewRepo({ status: "preparing" }),
      ),
    ).rejects.toMatchObject({ code: "ORDER_NOT_ELIGIBLE_FOR_REVIEW", status: 409 })
  })

  test("rejects out-of-range ratings", async () => {
    await expect(
      submitOrderReview(
        {
          orderId: "ord_1",
          sessionId: "sess_1",
          sessionTokenHash: "hash",
          rating: 6,
        },
        makeReviewRepo({}),
      ),
    ).rejects.toBeInstanceOf(OrderReviewError)
  })

  test("keeps low ratings private and prompts Google Review only on high ratings", async () => {
    const low = await submitOrderReview(
      {
        orderId: "ord_1",
        sessionId: "sess_1",
        sessionTokenHash: "hash",
        rating: 2,
        tags: ["demora", "unknown_tag"],
        comment: "  Demorou um pouco  ",
      },
      makeReviewRepo({}),
    )
    expect(low.shouldPromptGoogleReview).toBe(false)
    expect(low.googleReviewUrl).toBeNull()
    expect(low.review.tags).toEqual(["demora"])
    expect(low.review.comment).toBe("Demorou um pouco")

    const high = await submitOrderReview(
      {
        orderId: "ord_1",
        sessionId: "sess_1",
        sessionTokenHash: "hash",
        rating: 5,
        tags: ["comida", "rapidez"],
      },
      makeReviewRepo({}),
    )
    expect(high.shouldPromptGoogleReview).toBe(true)
    expect(high.googleReviewUrl).toBe("https://g.page/r/cheffia")
  })

  test("is idempotent on retry and summarizes reviews accurately", async () => {
    const repo = makeReviewRepo({})
    const first = await submitOrderReview(
      { orderId: "ord_1", sessionId: "sess_1", sessionTokenHash: "hash", rating: 4 },
      repo,
    )
    const second = await submitOrderReview(
      { orderId: "ord_1", sessionId: "sess_1", sessionTokenHash: "hash", rating: 4 },
      repo,
    )
    expect(first.alreadySubmitted).toBe(false)
    expect(second.alreadySubmitted).toBe(true)
    expect(second.review.id).toBe(first.review.id)

    const summary = summarizeOrderReviews([
      first.review,
      { ...first.review, id: "rev_2", rating: 2, tags: ["demora"], googleClickedAt: new Date() },
    ])
    expect(summary.totalReviews).toBe(2)
    expect(summary.averageRating).toBe(3)
    expect(summary.distribution[4]).toBe(1)
    expect(summary.distribution[2]).toBe(1)
    expect(summary.googleClicks).toBe(1)
  })
})

describe("M9 — Anonymous Journey Events", () => {
  test("strips PII keys from metadata and records allowed events", async () => {
    const inserted: Array<Record<string, unknown>> = []
    const repo: JourneyEventRepository = {
      async findRestaurantBySlug() {
        return { tenantId: "t1", restaurantId: "r1" }
      },
      async insertEvent(input) {
        inserted.push(input)
        return { id: "evt_1" }
      },
    }

    const res = await recordJourneyEvent(
      {
        restaurantSlug: "bistro",
        eventName: "tap_open",
        channel: "nfc",
        metadata: {
          email: "leak@test.com",
          cpf: "123",
          viewMode: "visual",
        },
      },
      repo,
    )
    expect(res.id).toBe("evt_1")
    expect(inserted[0].channel).toBe("nfc")
    expect(inserted[0].metadata).toEqual({ viewMode: "visual" })
    expect(sanitizeJourneyMetadata({ token: "secret", itemCount: 2 })).toEqual({ itemCount: 2 })

    await expect(
      recordJourneyEvent({ restaurantSlug: "bistro", eventName: "invalid_event" }, repo),
    ).rejects.toBeInstanceOf(JourneyEventError)
  })
})
