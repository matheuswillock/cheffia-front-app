import { describe, expect, mock, test } from "bun:test"
import { onboardRestaurant } from "@/business/team/onboarding"

describe("onboardRestaurant address & profile persistence", () => {
  test("passes cep, address, addressNumber, phoneNumber, ownerFullName, and document to repository", async () => {
    const createOnboardingBundle = mock(async (input) => ({
      tenantId: "tenant-1",
      restaurantId: "rest-1",
      slug: input.slug,
      name: input.name,
    }))

    const result = await onboardRestaurant(
      {
        userId: "user-1",
        name: "Bistrô Paulista",
        slug: "bistro-paulista",
        cep: "01310-100",
        address: "Avenida Paulista, Bela Vista, São Paulo - SP",
        addressNumber: "1000",
        phoneNumber: "11999999999",
        ownerFullName: "Matheus Willock",
        document: "12345678901",
      },
      {
        findRestaurantBySlug: async () => null,
        createOnboardingBundle,
      }
    )

    expect(result.slug).toBe("bistro-paulista")
    expect(createOnboardingBundle).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "Bistrô Paulista",
        slug: "bistro-paulista",
        cep: "01310100",
        address: "Avenida Paulista, Bela Vista, São Paulo - SP",
        addressNumber: "1000",
        phoneNumber: "11999999999",
        ownerFullName: "Matheus Willock",
        document: "12345678901",
      })
    )
  })
})
