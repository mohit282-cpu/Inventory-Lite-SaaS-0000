/**
 * Secure Cookie Configuration Helpers
 *
 * Enforces HttpOnly, Secure (in production), SameSite, and Path defaults
 * so session and CSRF cookies cannot be stolen via XSS or cross-site requests.
 */

import type { NextResponse } from 'next/server'

export interface SecureCookieOptions {
  maxAge?: number
  sameSite?: 'lax' | 'strict' | 'none'
  httpOnly?: boolean
  secure?: boolean
  path?: string
  domain?: string
}

export const SESSION_COOKIE_NAME = 'il_session'

/**
 * Build hardened cookie attributes for NextResponse.cookies.set().
 */
export function buildSecureCookieOptions(overrides: SecureCookieOptions = {}) {
  const isProd = process.env.NODE_ENV === 'production'
  const sameSite = overrides.sameSite ?? 'lax'
  // Browsers require Secure whenever SameSite=None
  const secure = sameSite === 'none' ? true : (overrides.secure ?? isProd)

  return {
    httpOnly: overrides.httpOnly ?? true,
    secure,
    sameSite,
    path: overrides.path ?? '/',
    maxAge: overrides.maxAge ?? 60 * 60 * 24 * 7, // 7 days
    ...(overrides.domain ? { domain: overrides.domain } : {}),
  }
}

/**
 * Set a hardened session cookie on a NextResponse.
 */
export function setSecureCookie(
  response: NextResponse,
  name: string,
  value: string,
  overrides: SecureCookieOptions = {}
): NextResponse {
  response.cookies.set(name, value, buildSecureCookieOptions(overrides))
  return response
}

/**
 * Expire and clear a cookie safely using matching security flags.
 */
export function clearSecureCookie(response: NextResponse, name: string, path = '/'): NextResponse {
  response.cookies.set(
    name,
    '',
    buildSecureCookieOptions({ path, maxAge: 0 })
  )
  return response
}
