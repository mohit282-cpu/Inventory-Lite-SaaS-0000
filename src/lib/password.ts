/**
 * Password Hashing Utility (Argon2id with OWASP Defaults)
 *
 * Uses native `argon2` (or `@node-rs/argon2`) when installed in the runtime.
 * If no native Argon2 binding is installed, falls back cleanly to Node's
 * memory-hard `crypto.scrypt` with a 16-byte random salt and constant-time
 * `timingSafeEqual` verification, preserving PHC-style self-describing hashes.
 *
 * Note: For Appwrite-managed user accounts, Appwrite hashes passwords natively
 * using Argon2id on its backend. Use this helper for any custom/local credentials.
 */

import crypto from 'crypto'

export const ARGON2ID_DEFAULTS = {
  memoryCost: 65536, // 64 MiB (OWASP recommended minimum is 19-46 MiB)
  timeCost: 3, // 3 iterations
  parallelism: 4, // 4 lanes
  hashLength: 32,
} as const

interface Argon2Module {
  hash: (plain: string, options?: Record<string, unknown>) => Promise<string>
  verify: (hash: string, plain: string) => Promise<boolean>
  argon2id?: number
}

function tryLoadArgon2(): Argon2Module | null {
  try {
    // Dynamic require so builds succeed even when native addon isn't installed
    // eslint-disable-next-line @typescript-eslint/no-implied-eval
    const req = eval('require') as NodeRequire
    try {
      const mod = req('@node-rs/argon2')
      if (mod && typeof mod.hash === 'function' && typeof mod.verify === 'function') {
        return mod as Argon2Module
      }
    } catch {
      // Try `argon2` package next
    }
    const mod = req('argon2')
    if (mod && typeof mod.hash === 'function' && typeof mod.verify === 'function') {
      return mod as Argon2Module
    }
  } catch {
    // Fall back to crypto.scrypt
  }
  return null
}

function scryptAsync(
  password: string,
  salt: Buffer,
  keylen: number,
  options: crypto.ScryptOptions
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, keylen, options, (err, derivedKey) => {
      if (err) reject(err)
      else resolve(derivedKey)
    })
  })
}

/**
 * Hash a plaintext password using Argon2id (or memory-hard scrypt fallback).
 */
export async function hashPassword(password: string): Promise<string> {
  if (!password || typeof password !== 'string') {
    throw new Error('Password must be a non-empty string')
  }

  const argon2 = tryLoadArgon2()
  if (argon2) {
    return argon2.hash(password, {
      ...(argon2.argon2id !== undefined ? { type: argon2.argon2id } : {}),
      memoryCost: ARGON2ID_DEFAULTS.memoryCost,
      timeCost: ARGON2ID_DEFAULTS.timeCost,
      parallelism: ARGON2ID_DEFAULTS.parallelism,
      hashLength: ARGON2ID_DEFAULTS.hashLength,
    })
  }

  // Memory-hard fallback using Node built-in scrypt (N=16384, r=8, p=1)
  const salt = crypto.randomBytes(16)
  const N = 16384
  const r = 8
  const p = 1
  const derived = await scryptAsync(password, salt, ARGON2ID_DEFAULTS.hashLength, {
    N,
    r,
    p,
    maxmem: 64 * 1024 * 1024,
  })
  return `$scrypt$n=${N},r=${r},p=${p}$${salt.toString('base64')}$${derived.toString('base64')}`
}

/**
 * Verify a plaintext password against a stored Argon2id or scrypt hash using constant-time comparison.
 */
export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  if (!password || !storedHash) return false

  if (storedHash.startsWith('$argon2')) {
    const argon2 = tryLoadArgon2()
    if (!argon2) {
      throw new Error('Argon2 binding is required to verify an $argon2 hash')
    }
    return argon2.verify(storedHash, password)
  }

  if (storedHash.startsWith('$scrypt$')) {
    const parts = storedHash.split('$')
    // ['', 'scrypt', 'n=16384,r=8,p=1', '<salt>', '<hash>']
    if (parts.length !== 5) return false

    const paramMap = Object.fromEntries(
      parts[2].split(',').map((kv) => {
        const [k, v] = kv.split('=')
        return [k, Number.parseInt(v, 10)]
      })
    )
    const salt = Buffer.from(parts[3], 'base64')
    const expected = Buffer.from(parts[4], 'base64')
    const derived = await scryptAsync(password, salt, expected.length, {
      N: paramMap.n || 16384,
      r: paramMap.r || 8,
      p: paramMap.p || 1,
      maxmem: 64 * 1024 * 1024,
    })

    if (derived.length !== expected.length) return false
    return crypto.timingSafeEqual(derived, expected)
  }

  return false
}

/**
 * Returns true if a stored hash should be upgraded to the current algorithm/cost.
 */
export function needsRehash(storedHash: string): boolean {
  if (!storedHash) return true
  if (storedHash.startsWith('$argon2id$')) return false
  return true
}
