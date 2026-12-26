import { describe, it, expect, beforeEach, vi } from 'vitest'
import { computeWebhookSignature, verifyWebhookSignature } from '@/lib/webhook-security'
import {
  generateTotpSecret,
  generateTotpCode,
  verifyTotpCode,
  generateRecoveryCodes,
  buildOtpAuthUri,
} from '@/lib/two-factor'
import {
  isFeatureEnabled,
  setFeatureFlagOverride,
  clearFeatureFlagOverrides,
  getAllFeatureFlags,
} from '@/lib/feature-flags'
import { ConnectionPool } from '@/lib/connection-pool'
import { captureException } from '@/lib/error-tracker'

describe('Platform Foundations', () => {
  beforeEach(() => {
    clearFeatureFlagOverrides()
    vi.restoreAllMocks()
  })

  it('verifies valid HMAC webhook signatures and rejects forged or stale payloads', () => {
    const secret = 'whsec_test_secret'
    const body = JSON.stringify({ event: 'payment.succeeded', amount: 499 })
    const nowTs = String(Math.floor(Date.now() / 1000))
    const sig = computeWebhookSignature(body, secret, nowTs)

    expect(
      verifyWebhookSignature({
        rawBody: body,
        signatureHeader: `sha256=${sig}`,
        secret,
        timestampHeader: nowTs,
      })
    ).toEqual({ valid: true })

    expect(
      verifyWebhookSignature({
        rawBody: body.replace('499', '1'),
        signatureHeader: sig,
        secret,
        timestampHeader: nowTs,
      }).valid
    ).toBe(false)

    const staleTs = String(Math.floor(Date.now() / 1000) - 3600)
    expect(
      verifyWebhookSignature({
        rawBody: body,
        signatureHeader: computeWebhookSignature(body, secret, staleTs),
        secret,
        timestampHeader: staleTs,
      }).valid
    ).toBe(false)
  })

  it('generates and verifies RFC 6238 TOTP 2FA codes and recovery codes', () => {
    const secret = generateTotpSecret()
    const now = Date.now()
    const code = generateTotpCode(secret, now)

    expect(code).toMatch(/^\d{6}$/)
    expect(verifyTotpCode(secret, code, { timestampMs: now })).toBe(true)
    expect(verifyTotpCode(secret, '000000', { timestampMs: now, window: 0 })).toBe(code === '000000')

    const recovery = generateRecoveryCodes(8)
    expect(recovery).toHaveLength(8)
    expect(recovery[0]).toMatch(/^[0-9A-F]{4}-[0-9A-F]{4}$/)

    const uri = buildOtpAuthUri({
      issuer: 'Inventory Lite',
      accountName: 'owner@example.com',
      secret,
    })
    expect(uri.startsWith('otpauth://totp/')).toBe(true)
    expect(uri).toContain(`secret=${secret}`)
  })

  it('supports one-click feature flag overrides and defaults', () => {
    expect(isFeatureEnabled('dark_mode')).toBe(true)
    expect(isFeatureEnabled('cbms_sync')).toBe(false)

    setFeatureFlagOverride('dark_mode', false)
    expect(isFeatureEnabled('dark_mode')).toBe(false)

    const flags = getAllFeatureFlags()
    expect(flags.dark_mode).toBe(false)
    expect(flags.background_jobs).toBe(true)
  })

  it('bounds concurrent operations using ConnectionPool', async () => {
    const pool = new ConnectionPool(2)
    let active = 0
    let maxObserved = 0

    await Promise.all(
      Array.from({ length: 6 }, () =>
        pool.run(async () => {
          active++
          maxObserved = Math.max(maxObserved, active)
          await new Promise((r) => setTimeout(r, 15))
          active--
        })
      )
    )

    expect(maxObserved).toBe(2)
    expect(pool.getStats().active).toBe(0)
  })

  it('captures exceptions and returns a correlation ID', async () => {
    const id = await captureException(new Error('Test outage'), {
      path: '/api/sales',
      severity: 'ERROR',
    })
    expect(id).toMatch(/^err_/)
  })
})
