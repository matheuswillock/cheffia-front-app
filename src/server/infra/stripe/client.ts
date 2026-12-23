import { getStripeClient as getBaseStripeClient } from "@/utils/stripe"

export function getStripeClient() {
  return getBaseStripeClient()
}
