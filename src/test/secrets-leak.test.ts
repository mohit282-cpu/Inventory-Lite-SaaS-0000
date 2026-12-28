import { describe, it, expect } from 'vitest'
import fs from 'fs'
import path from 'path'
import { buildSecureCookieOptions, SESSION_COOKIE_NAME } from '@/lib/cookies'

/**
 * Secrets-Leak & Secure-Cookie Guard
 *
 * Regression tests that keep server-only credentials out of the client bundle
 * and keep first-party cookies hardened (HttpOnly / Secure / SameSite).
 */

const SRC_ROOT = path.join(process.cwd(), 'src')

function collectSourceFiles(dir: string, acc: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      // Tests may legitimately mention secret names in mocks/assertions
      if (entry.name === 'test' || entry.name === '__tests__') continue
      collectSourceFiles(full, acc)
    } else if (/\.(ts|tsx)$/.test(entry.name)) {
      acc.push(full)
    }
  }
  return acc
}

const sourceFiles = collectSourceFiles(SRC_ROOT)

describe('Secrets never reach the client bundle', () => {
  it('only references allow-listed NEXT_PUBLIC_* variables', () => {
    const allowed = new Set([
      'NEXT_PUBLIC_APPWRITE_PROJECT_ID',
      'NEXT_PUBLIC_APPWRITE_ENDPOINT',
      'NEXT_PUBLIC_APPWRITE_DATABASE_ID',
    ])
    const offenders: string[] = []

    for (const file of sourceFiles) {
      const content = fs.readFileSync(file, 'utf8')
      const matches = content.match(/NEXT_PUBLIC_[A-Z0-9_]+/g) || []
      for (const match of matches) {
        // Feature flags are intentionally public (boolean toggles, no secrets)
        if (allowed.has(match) || match.startsWith('NEXT_PUBLIC_FLAG_')) continue
        offenders.push(`${path.relative(process.cwd(), file)}: ${match}`)
      }
    }

    expect(offenders).toEqual([])
  })

  it('contains no hardcoded secret literals for server-only credentials', () => {
    const secretPattern =
      /(APPWRITE_API_KEY|APPWRITE_ADMIN_KEY|COOKIE_SECRET|INTERNAL_API_KEY|REDIS_REST_TOKEN|OTEL_EXPORTER_OTLP_HEADERS|ERROR_TRACKING_WEBHOOK_URL|BACKUP_WEBHOOK_URL)\s*[:=]\s*['"`][^'"`]{8,}['"`]/g
    const offenders: string[] = []

    for (const file of sourceFiles) {
      const content = fs.readFileSync(file, 'utf8')
      const matches = content.match(secretPattern) || []
      for (const match of matches) {
        offenders.push(`${path.relative(process.cwd(), file)}: ${match.slice(0, 60)}`)
      }
    }

    expect(offenders).toEqual([])
  })

  it('documents INTERNAL_API_KEY (server-only bearer) in .env.example', () => {
    const envExample = fs.readFileSync(path.join(process.cwd(), '.env.example'), 'utf8')
    expect(envExample).toMatch(/^INTERNAL_API_KEY=/m)
    // Server-only secrets must never be exposed as NEXT_PUBLIC_ variables
    expect(envExample).not.toMatch(
      /^NEXT_PUBLIC_.*(SECRET|API_KEY|TOKEN|PASSWORD)/m
    )
  })
})

describe('Secure cookie configuration', () => {
  it('hardens session cookie defaults (HttpOnly, SameSite=Lax, scoped path)', () => {
    const options = buildSecureCookieOptions()
    expect(options.httpOnly).toBe(true)
    expect(options.sameSite).toBe('lax')
    expect(options.path).toBe('/')
    expect(options.secure).toBe(process.env.NODE_ENV === 'production')
    expect(options.maxAge).toBeGreaterThan(0)
  })

  it('forces Secure whenever SameSite=None is requested', () => {
    expect(buildSecureCookieOptions({ sameSite: 'none' }).secure).toBe(true)
  })

  it('uses a dedicated first-party session cookie name', () => {
    expect(SESSION_COOKIE_NAME).toBe('il_session')
  })
})
