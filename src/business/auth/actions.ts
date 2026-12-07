'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { headers } from 'next/headers'
import { createClient } from '@/utils/supabase/server'

function normalizeAuthErrorCode(error: { code?: string; status?: number; message?: string }): string {
  if (error.code) return error.code
  const msg = (error.message ?? '').toLowerCase()
  if (msg.includes('invalid login credentials')) return 'invalid_credentials'
  if (msg.includes('email not confirmed')) return 'email_not_confirmed'
  if (error.status === 429 || msg.includes('rate limit') || msg.includes('too many requests')) {
    return 'too_many_requests'
  }
  return 'unknown'
}

export async function signIn(formData: FormData): Promise<{ success: true } | { success: false; code: string }> {
  try {
    const supabase = await createClient()
    const { error } = await supabase.auth.signInWithPassword({
      email: String(formData.get('email') || ''),
      password: String(formData.get('password') || ''),
    })

    if (error) {
      const code = normalizeAuthErrorCode(error)
      console.error('[auth/signIn] failed:', { code, status: error.status, message: error.message })
      return { success: false, code }
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    console.error('[auth/signIn] threw:', message)
    if (/fetch|network|timeout|econn|enotfound/i.test(message)) {
      return { success: false, code: 'network_error' }
    }
    return { success: false, code: 'unknown' }
  }
  revalidatePath('/', 'layout')
  redirect('/dashboard')
}

async function resolveCallbackUrl(nextPath: string): Promise<string | undefined> {
  const requestHeaders = await headers()
  const host = requestHeaders.get('x-forwarded-host') ?? requestHeaders.get('host')
  if (!host) return undefined
  const protocol = requestHeaders.get('x-forwarded-proto') ?? (host.startsWith('localhost') || host.startsWith('127.0.0.1') ? 'http' : 'https')
  return `${protocol}://${host}/auth/callback?next=${encodeURIComponent(nextPath)}`
}

export async function signUp(
  formData: FormData
): Promise<{ success: true } | { success: false; code: string }> {
  const supabase = await createClient()
  const emailRedirectTo = await resolveCallbackUrl('/register/restaurant')
  const { data, error } = await supabase.auth.signUp({
    email: String(formData.get('email') || ''),
    password: String(formData.get('password') || ''),
    ...(emailRedirectTo ? { options: { emailRedirectTo } } : {}),
  })

  if (error) {
    if (error.code === 'user_already_exists' || error.code === 'email_exists') {
      return { success: false, code: 'user_already_exists' }
    }
    if (error.code) {
      return { success: false, code: error.code }
    }
    redirect('/error?code=account-creation')
  }

  if (data?.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
    return { success: false, code: 'user_already_exists' }
  }

  if (data && !data.session) {
    return { success: false, code: 'email_confirmation_required' }
  }

  revalidatePath('/', 'layout')
  redirect('/register/restaurant')
}

export async function requestPasswordRecovery(formData: FormData): Promise<
  { success: true } | { success: false; error: 'invalid-email' }
> {
  const email = String(formData.get('email') || '').trim()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { success: false, error: 'invalid-email' }
  }

  const requestHeaders = await headers()
  const host = requestHeaders.get('x-forwarded-host') ?? requestHeaders.get('host')
  if (!host) return { success: true }
  const protocol = requestHeaders.get('x-forwarded-proto') ?? 'https'
  const redirectTo = `${protocol}://${host}/auth/callback?next=%2Freset-password`

  try {
    const supabase = await createClient()
    await supabase.auth.resetPasswordForEmail(email, { redirectTo })
  } catch {
    // Keep provider failures indistinguishable from an unknown account.
  }

  return { success: true }
}
