/**
 * Two-Factor Authentication (RFC 6238 TOTP) Utilities
 *
 * Zero-dependency TOTP generation, constant-time verification, recovery code
 * generation, and otpauth:// URI formatting for authenticator apps.
 */

import crypto from 'crypto'

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

function base32Encode(buffer: Buffer): string {
  let bits = 0
  let value = 0
  let output = ''
  for (const byte of buffer) {
    value = (value << 8) | byte
    bits += 8
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31]
      bits -= 5
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31]
  }
  return output
}

function base32Decode(input: string): Buffer {
  const clean = input.toUpperCase().replace(/[^A-Z2-7]/g, '')
  let bits = 0
  let value = 0
  const bytes: number[] = []
  for (const char of clean) {
    const idx = BASE32_ALPHABET.indexOf(char)
    if (idx === -1) continue
    value = (value << 5) | idx
    bits += 5
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff)
      bits -= 8
    }
  }
  return Buffer.from(bytes)
}

export function generateTotpSecret(byteLength = 20): string {
  return base32Encode(crypto.randomBytes(byteLength))
}

export function generateTotpCode(
  secretBase32: string,
  timestampMs = Date.now(),
  stepSeconds = 30,
  digits = 6
): string {
  const key = base32Decode(secretBase32)
  const counter = Math.floor(timestampMs / 1000 / stepSeconds)
  const counterBuf = Buffer.alloc(8)
  counterBuf.writeBigUInt64BE(BigInt(counter))

  const hmac = crypto.createHmac('sha1', key).update(counterBuf).digest()
  const offset = hmac[hmac.length - 1] & 0x0f
  const code =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff)

  return String(code % 10 ** digits).padStart(digits, '0')
}

export function verifyTotpCode(
  secretBase32: string,
  code: string,
  options: { timestampMs?: number; stepSeconds?: number; window?: number; digits?: number } = {}
): boolean {
  const { timestampMs = Date.now(), stepSeconds = 30, window = 1, digits = 6 } = options
  const normalized = String(code || '').replace(/\s+/g, '')
  if (!new RegExp(`^\\d{${digits}}$`).test(normalized)) return false

  const providedBuf = Buffer.from(normalized, 'utf8')
  for (let delta = -window; delta <= window; delta++) {
    const candidate = generateTotpCode(
      secretBase32,
      timestampMs + delta * stepSeconds * 1000,
      stepSeconds,
      digits
    )
    if (crypto.timingSafeEqual(providedBuf, Buffer.from(candidate, 'utf8'))) {
      return true
    }
  }
  return false
}

export function generateRecoveryCodes(count = 8): string[] {
  return Array.from({ length: count }, () => {
    const raw = crypto.randomBytes(4).toString('hex').toUpperCase()
    return `${raw.slice(0, 4)}-${raw.slice(4, 8)}`
  })
}

export function buildOtpAuthUri(params: {
  issuer: string
  accountName: string
  secret: string
}): string {
  const label = encodeURIComponent(`${params.issuer}:${params.accountName}`)
  const issuer = encodeURIComponent(params.issuer)
  return `otpauth://totp/${label}?secret=${params.secret}&issuer=${issuer}&algorithm=SHA1&digits=6&period=30`
}
