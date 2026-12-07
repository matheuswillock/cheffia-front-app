import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'

const requestIdPattern = /^[A-Za-z0-9._:-]{1,128}$/

const PUBLIC_EXACT_PATHS = new Set([
  '/',
  '/sign-in',
  '/sign-up',
  '/reset-password',
  '/error',
  '/unauthorized',
])

const PUBLIC_PREFIXES = ['/auth/', '/table/', '/order/']
const PUBLIC_CUSTOMER_MENU_PATTERN = /^\/restaurant\/menu\/[^/]+(?:\/reservas)?\/?$/
const RESERVED_SUBDOMAINS = new Set(['www', 'app', 'api', 'staging', 'admin'])
const TENANT_SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/

export function extractTenantSubdomain(hostHeader: string | null): string | null {
  if (!hostHeader) return null
  const hostname = hostHeader.split(':')[0]?.trim().toLowerCase() ?? ''
  if (!hostname || hostname === 'localhost' || hostname === '127.0.0.1') return null

  const rootDomain = (process.env.NEXT_PUBLIC_ROOT_DOMAIN || 'cheffia.app').toLowerCase()
  let candidate: string | null = null

  if (hostname.endsWith(`.${rootDomain}`)) {
    candidate = hostname.slice(0, -(rootDomain.length + 1))
  } else if (hostname.endsWith('.localhost')) {
    candidate = hostname.slice(0, -'.localhost'.length)
  }

  if (!candidate || candidate.includes('.')) return null
  if (RESERVED_SUBDOMAINS.has(candidate)) return null
  return TENANT_SLUG_PATTERN.test(candidate) ? candidate : null
}

function resolveSubdomainRewritePath(pathname: string, slug: string): string | null {
  if (pathname === '/' || pathname === '') return `/restaurant/menu/${slug}`
  if (pathname === '/reservas' || pathname === '/reservas/') {
    return `/restaurant/menu/${slug}/reservas`
  }
  return null
}

export function isPublicPathname(pathname: string): boolean {
  if (PUBLIC_EXACT_PATHS.has(pathname)) return true
  if (PUBLIC_PREFIXES.some((prefix) => pathname.startsWith(prefix))) return true
  return PUBLIC_CUSTOMER_MENU_PATTERN.test(pathname)
}

function requestId(request: NextRequest) {
  const candidate = request.headers.get('X-Request-Id')?.trim()
  return candidate && requestIdPattern.test(candidate) ? candidate : crypto.randomUUID()
}

export async function updateSession(request: NextRequest) {
  const resolvedRequestId = requestId(request)
  let supabaseResponse = NextResponse.next({
    request,
  })
  supabaseResponse.headers.set('X-Request-Id', resolvedRequestId)

  // API handlers own their authentication/error contracts and request IDs. The page
  // middleware must not turn an API response into a login redirect before the handler
  // can return its documented 4xx response.
  if (request.nextUrl.pathname.startsWith('/api/')) return supabaseResponse

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
          supabaseResponse = NextResponse.next({
            request,
          })
          supabaseResponse.headers.set('X-Request-Id', resolvedRequestId)
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          )
        },
      },
    }
  )

  // Validate JWT claims locally/via JWKS without hitting /user on every page request.
  const { data } = await supabase.auth.getClaims()
  const hasClaims = Boolean(data?.claims?.sub)

  const hostHeader = request.headers.get('x-forwarded-host') ?? request.headers.get('host')
  const subdomainSlug = extractTenantSubdomain(hostHeader)
  const rewritePath = subdomainSlug
    ? resolveSubdomainRewritePath(request.nextUrl.pathname, subdomainSlug)
    : null

  const effectivePathname = rewritePath ?? request.nextUrl.pathname

  if (effectivePathname === '/' && request.nextUrl.searchParams.has('code')) {
    const callbackUrl = request.nextUrl.clone()
    callbackUrl.pathname = '/auth/callback'
    const redirect = NextResponse.redirect(callbackUrl)
    redirect.headers.set('X-Request-Id', resolvedRequestId)
    return redirect
  }

  if (!hasClaims && !isPublicPathname(effectivePathname)) {
    const url = request.nextUrl.clone()
    url.pathname = '/sign-in'
    const redirect = NextResponse.redirect(url)
    redirect.headers.set('X-Request-Id', resolvedRequestId)
    return redirect
  }

  if (rewritePath) {
    const rewriteUrl = request.nextUrl.clone()
    rewriteUrl.pathname = rewritePath
    const rewriteResponse = NextResponse.rewrite(rewriteUrl, { request })
    rewriteResponse.headers.set('X-Request-Id', resolvedRequestId)
    rewriteResponse.headers.set('x-cheffia-tenant-slug', subdomainSlug!)
    supabaseResponse.cookies.getAll().forEach((cookie) => {
      rewriteResponse.cookies.set(cookie.name, cookie.value, cookie)
    })
    return rewriteResponse
  }

  return supabaseResponse
}
