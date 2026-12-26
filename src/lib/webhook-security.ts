/**
 * Webhook Signature Verification (HMAC-SHA256 + Replay Protection)
 *
 * Verifies inbound payment/provider webhooks using constant-time comparison
 * and rejects stale timestamps to prevent forged or replayed notifications.
 */

import crypto from 'crypto'

export interface VerifyWebhookOptions {
  /** Raw request body string (must NOT be re-serialized JSON). */
  rawBody: string
  /** Signature header value (hex or `sha256=<hex>`). */
  signatureHeader: string | null | undefined
  /** Server-only shared webhook secret. */
  secret: string
  /** Optional unix timestamp (seconds) header for replay protection. */
  timestampHeader?: string | null
  /** Maximum allowed clock skew in seconds (default 300s / 5 min). */
  toleranceSeconds?: number
}

export interface VerifyWebhookResult {
  valid: boolean
  reason?: string
}

export function computeWebhookSignature(
  rawBody: string,
  secret: string,
  timestamp?: string
): string {
  const payload = timestamp ? `${timestamp}.${rawBody}` : rawBody
  return crypto.createHmac('sha256', secret).update(payload, 'utf8').digest('hex')
}

export function verifyWebhookSignature(options: VerifyWebhookOptions): VerifyWebhookResult {
  const {
    rawBody,
    signatureHeader,
    secret,
    timestampHeader,
    toleranceSeconds = 300,
  } = options

  if (!secret || !secret.trim()) {
    return { valid: false, reason: 'Missing webhook secret' }
  }
  if (!signatureHeader || !signatureHeader.trim()) {
    return { valid: false, reason: 'Missing signature header' }
  }

  // Optional replay-attack timestamp check
  if (timestampHeader) {
    const ts = Number.parseInt(timestampHeader, 10)
    if (!Number.isFinite(ts)) {
      return { valid: false, reason: 'Invalid webhook timestamp header' }
    }
    const nowSeconds = Math.floor(Date.now() / 1000)
    if (Math.abs(nowSeconds - ts) > toleranceSeconds) {
      return { valid: false, reason: 'Webhook timestamp outside tolerance window' }
    }
  }

  const providedHex = signatureHeader.trim().replace(/^sha256=/i, '')
  const expectedHex = computeWebhookSignature(rawBody, secret, timestampHeader || undefined)

  if (providedHex.length !== expectedHex.length || !/^[0-9a-f]+$/i.test(providedHex)) {
    return { valid: false, reason: 'Invalid signature format' }
  }

  const providedBuf = Buffer.from(providedHex, 'hex')
  const expectedBuf = Buffer.from(expectedHex, 'hex')
  if (providedBuf.length !== expectedBuf.length) {
    return { valid: false, reason: 'Signature length mismatch' }
  }

  const match = crypto.timingSafeEqual(providedBuf, expectedBuf)
  return match ? { valid: true } : { valid: false, reason: 'Signature mismatch' }
}
