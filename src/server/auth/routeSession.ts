import type { User } from "@supabase/supabase-js"

import { jsonWithRequestId, redirectWithRequestId } from "@/server/ordering/requestContext"
import { createClient } from "@/utils/supabase/server"

export type RouteSession = { ok: true; user: User } | { ok: false; response: Response }

// Same decision as verifySessionServer (no user -> redirect to /unauthorized), but it returns the
// response instead of throwing Next's auth interrupt, so the redirect can carry X-Request-Id.
export async function requireRouteSession(request: Request): Promise<RouteSession> {
  const supabase = await createClient()
  const { error, data: { user } } = await supabase.auth.getUser()

  if (error || !user) {
    return { ok: false, response: redirectWithRequestId(request, "/unauthorized") }
  }

  return { ok: true, user }
}

export async function requireMfaAal2(request: Request): Promise<RouteSession> {
  const supabase = await createClient()
  const { error, data: { user } } = await supabase.auth.getUser()

  if (error || !user) {
    return { ok: false, response: redirectWithRequestId(request, "/unauthorized") }
  }

  const { data: aalData, error: aalError } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel()
  if (aalError || aalData?.currentLevel !== "aal2") {
    return { ok: false, response: jsonWithRequestId(request, { code: "MFA_REQUIRED" }, { status: 403 }) }
  }

  return { ok: true, user }
}
