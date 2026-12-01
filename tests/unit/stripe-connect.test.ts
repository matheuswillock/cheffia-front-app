import { describe, expect, mock, test } from "bun:test"
import {
  createConnectAccount,
  ConnectAccountError,
  type ConnectRepository,
} from "@/business/billing/createConnectAccount"

describe("Lote 4 — Stripe Connect onboarding (MVP-M4-T14)", () => {
  test("creates a new Stripe Connect account and onboarding link when restaurant has none", async () => {
    const createExpressAccount = mock(async () => "acct_connect_123")
    const saveStripeAccountId = mock(async () => {})
    const createAccountLink = mock(async () => "https://connect.stripe.com/setup/s/test")

    const repo: ConnectRepository = {
      findRestaurantConnect: mock(async () => ({
        stripeAccountId: null,
        stripeConnectStatus: "not_started",
      })),
      createExpressAccount,
      saveStripeAccountId,
      createAccountLink,
    }

    const result = await createConnectAccount(
      {
        tenantId: "t1",
        restaurantId: "r1",
        ownerEmail: "owner@cheffia.app",
        refreshUrl: "https://cheffia.app/restaurant/subscription?connect=refresh",
        returnUrl: "https://cheffia.app/restaurant/subscription?connect=return",
      },
      repo,
    )

    expect(createExpressAccount).toHaveBeenCalledWith({
      tenantId: "t1",
      restaurantId: "r1",
      email: "owner@cheffia.app",
    })
    expect(saveStripeAccountId).toHaveBeenCalledWith("t1", "r1", "acct_connect_123")
    expect(createAccountLink).toHaveBeenCalledWith({
      stripeAccountId: "acct_connect_123",
      refreshUrl: "https://cheffia.app/restaurant/subscription?connect=refresh",
      returnUrl: "https://cheffia.app/restaurant/subscription?connect=return",
    })
    expect(result).toEqual({
      accountId: "acct_connect_123",
      url: "https://connect.stripe.com/setup/s/test",
    })
  })

  test("reuses existing stripeAccountId without creating a duplicate Stripe account", async () => {
    const createExpressAccount = mock(async () => "acct_new")
    const saveStripeAccountId = mock(async () => {})
    const createAccountLink = mock(async () => "https://connect.stripe.com/setup/s/reuse")

    const repo: ConnectRepository = {
      findRestaurantConnect: mock(async () => ({
        stripeAccountId: "acct_existing_999",
        stripeConnectStatus: "pending",
      })),
      createExpressAccount,
      saveStripeAccountId,
      createAccountLink,
    }

    const result = await createConnectAccount(
      {
        tenantId: "t1",
        restaurantId: "r1",
        ownerEmail: "owner@cheffia.app",
        refreshUrl: "https://cheffia.app/refresh",
        returnUrl: "https://cheffia.app/return",
      },
      repo,
    )

    expect(createExpressAccount).not.toHaveBeenCalled()
    expect(saveStripeAccountId).not.toHaveBeenCalled()
    expect(result.accountId).toBe("acct_existing_999")
    expect(result.url).toBe("https://connect.stripe.com/setup/s/reuse")
  })

  test("throws RESTAURANT_NOT_FOUND when restaurant does not exist", async () => {
    const repo: ConnectRepository = {
      findRestaurantConnect: mock(async () => null),
      createExpressAccount: mock(async () => "acct_x"),
      saveStripeAccountId: mock(async () => {}),
      createAccountLink: mock(async () => "https://connect.stripe.com/x"),
    }

    await expect(
      createConnectAccount(
        {
          tenantId: "t1",
          restaurantId: "missing",
          ownerEmail: "owner@cheffia.app",
          refreshUrl: "https://cheffia.app/refresh",
          returnUrl: "https://cheffia.app/return",
        },
        repo,
      ),
    ).rejects.toThrow(ConnectAccountError)
  })
})
