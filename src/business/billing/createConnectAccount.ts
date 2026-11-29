export class ConnectAccountError extends Error {
  constructor(
    public readonly code: "RESTAURANT_NOT_FOUND" | "STRIPE_CONNECT_UNAVAILABLE",
    message: string,
  ) {
    super(message)
    this.name = "ConnectAccountError"
  }
}

export type RestaurantConnectState = {
  stripeAccountId: string | null
  stripeConnectStatus: string
}

export type ConnectRepository = {
  findRestaurantConnect(tenantId: string, restaurantId: string): Promise<RestaurantConnectState | null>
  createExpressAccount(input: {
    tenantId: string
    restaurantId: string
    email: string
  }): Promise<string>
  saveStripeAccountId(tenantId: string, restaurantId: string, stripeAccountId: string): Promise<void>
  createAccountLink(input: {
    stripeAccountId: string
    refreshUrl: string
    returnUrl: string
  }): Promise<string>
}

export type CreateConnectAccountInput = {
  tenantId: string
  restaurantId: string
  ownerEmail: string
  refreshUrl: string
  returnUrl: string
}

export async function createConnectAccount(
  input: CreateConnectAccountInput,
  repository: ConnectRepository,
): Promise<{ accountId: string; url: string }> {
  const existing = await repository.findRestaurantConnect(input.tenantId, input.restaurantId)
  if (!existing) {
    throw new ConnectAccountError("RESTAURANT_NOT_FOUND", "Restaurant not found")
  }

  let accountId = existing.stripeAccountId
  if (!accountId) {
    accountId = await repository.createExpressAccount({
      tenantId: input.tenantId,
      restaurantId: input.restaurantId,
      email: input.ownerEmail,
    })
    await repository.saveStripeAccountId(input.tenantId, input.restaurantId, accountId)
  }

  const url = await repository.createAccountLink({
    stripeAccountId: accountId,
    refreshUrl: input.refreshUrl,
    returnUrl: input.returnUrl,
  })

  return { accountId, url }
}
