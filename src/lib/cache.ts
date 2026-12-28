/**
 * Distributed Redis Cache Adapter with Bounded In-Memory LRU Fallback
 *
 * Uses Upstash/Redis REST API when `REDIS_REST_URL` and `REDIS_REST_TOKEN` are
 * configured on the server. Gracefully falls back to a bounded in-memory TTL
 * LRU cache for local development, tests, and single-instance deployments.
 */

export interface CacheEntry<T> {
  value: T
  expiresAt: number
}

export interface CacheStats {
  backend: 'redis-rest' | 'memory'
  hits: number
  misses: number
  size: number
}

const DEFAULT_TTL_SECONDS = 60
const DEFAULT_MAX_MEMORY_ENTRIES = 1000

/**
 * Server-side read cache gate.
 * - Disabled under NODE_ENV=test so unit tests stay deterministic.
 * - Opt out at runtime with CACHE_DISABLED=true (documented in .env.example).
 */
export function isServerCacheEnabled(): boolean {
  if (process.env.CACHE_DISABLED === 'true') return false
  if (process.env.NODE_ENV === 'test') return false
  return true
}

/** Default read-cache TTL in seconds (env CACHE_TTL_SECONDS, clamped 1s–1h). */
export function getDefaultTtlSeconds(): number {
  const raw = Number(process.env.CACHE_TTL_SECONDS)
  if (Number.isFinite(raw) && raw > 0) return Math.min(Math.floor(raw), 3600)
  return DEFAULT_TTL_SECONDS
}

class MemoryLRUCache {
  private store = new Map<string, CacheEntry<unknown>>()
  private maxEntries: number

  constructor(maxEntries = DEFAULT_MAX_MEMORY_ENTRIES) {
    this.maxEntries = maxEntries
  }

  get<T>(key: string): T | undefined {
    const entry = this.store.get(key)
    if (!entry) return undefined

    if (Date.now() > entry.expiresAt) {
      this.store.delete(key)
      return undefined
    }

    // Refresh recency for LRU ordering
    this.store.delete(key)
    this.store.set(key, entry)
    return entry.value as T
  }

  set<T>(key: string, value: T, ttlSeconds = DEFAULT_TTL_SECONDS): void {
    if (this.store.has(key)) {
      this.store.delete(key)
    } else if (this.store.size >= this.maxEntries) {
      const oldestKey = this.store.keys().next().value
      if (oldestKey !== undefined) {
        this.store.delete(oldestKey)
      }
    }

    this.store.set(key, {
      value,
      expiresAt: Date.now() + ttlSeconds * 1000,
    })
  }

  delete(key: string): void {
    this.store.delete(key)
  }

  deleteByPrefix(prefix: string): number {
    let removed = 0
    for (const key of Array.from(this.store.keys())) {
      if (key.startsWith(prefix)) {
        this.store.delete(key)
        removed++
      }
    }
    return removed
  }

  clear(): void {
    this.store.clear()
  }

  get size(): number {
    return this.store.size
  }
}

function getRedisRestConfig(): { url: string; token: string } | null {
  if (typeof window !== 'undefined') return null
  const url = process.env.REDIS_REST_URL
  const token = process.env.REDIS_REST_TOKEN
  if (url && token) {
    return { url: url.replace(/\/+$/, ''), token }
  }
  return null
}

async function redisRestCommand<T = unknown>(
  config: { url: string; token: string },
  command: (string | number)[],
  timeoutMs = 1500
): Promise<T> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetch(config.url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(command),
      signal: controller.signal,
    })
    if (!res.ok) {
      throw new Error(`Redis REST error: HTTP ${res.status}`)
    }
    const payload = (await res.json()) as { result: T; error?: string }
    if (payload.error) {
      throw new Error(`Redis REST error: ${payload.error}`)
    }
    return payload.result
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Deep-copy cache values so shared references (memory backend) can't be
 * mutated by callers; falls back to the original value if not cloneable.
 */
function safeClone<T>(value: T): T {
  if (value === null || typeof value !== 'object') return value
  try {
    return structuredClone(value)
  } catch {
    return value
  }
}

export class CacheClient {
  private memory = new MemoryLRUCache()
  private hits = 0
  private misses = 0

  get backend(): 'redis-rest' | 'memory' {
    return getRedisRestConfig() ? 'redis-rest' : 'memory'
  }

  async get<T>(key: string): Promise<T | null> {
    const redis = getRedisRestConfig()
    if (redis) {
      try {
        const raw = await redisRestCommand<string | null>(redis, ['GET', key])
        if (raw !== null && raw !== undefined) {
          this.hits++
          return JSON.parse(raw) as T
        }
        this.misses++
        return null
      } catch {
        // Fall through to in-memory cache so Redis blips don't take down requests
      }
    }

    const hit = this.memory.get<T>(key)
    if (hit !== undefined) {
      this.hits++
      return hit
    }
    this.misses++
    return null
  }

  async set<T>(key: string, value: T, ttlSeconds = DEFAULT_TTL_SECONDS): Promise<void> {
    const safeTtl = Math.max(1, Math.floor(ttlSeconds))
    this.memory.set(key, value, safeTtl)

    const redis = getRedisRestConfig()
    if (redis) {
      try {
        await redisRestCommand(redis, ['SET', key, JSON.stringify(value), 'EX', safeTtl])
      } catch {
        // Keep local copy; Redis failure is non-fatal
      }
    }
  }

  async delete(key: string): Promise<void> {
    this.memory.delete(key)
    const redis = getRedisRestConfig()
    if (redis) {
      try {
        await redisRestCommand(redis, ['DEL', key])
      } catch {
        // Non-fatal
      }
    }
  }

  async invalidatePrefix(prefix: string): Promise<number> {
    const localRemoved = this.memory.deleteByPrefix(prefix)
    const redis = getRedisRestConfig()
    if (redis) {
      try {
        const keys = await redisRestCommand<string[]>(redis, ['KEYS', `${prefix}*`])
        if (Array.isArray(keys) && keys.length > 0) {
          await redisRestCommand(redis, ['DEL', ...keys])
          return keys.length
        }
      } catch {
        // Non-fatal
      }
    }
    return localRemoved
  }

  /**
   * Read-through cache helper: returns cached value or computes, stores, and returns it.
   * Values are defensively cloned so callers can never mutate the stored copy.
   * Callers in tests should gate on `isServerCacheEnabled()` if determinism matters.
   */
  async getOrSet<T>(
    key: string,
    factory: () => Promise<T>,
    ttlSeconds: number = getDefaultTtlSeconds()
  ): Promise<T> {
    const cached = await this.get<T>(key)
    if (cached !== null) {
      return safeClone(cached)
    }
    const fresh = await factory()
    await this.set(key, safeClone(fresh), ttlSeconds)
    return fresh
  }

  getStats(): CacheStats {
    return {
      backend: this.backend,
      hits: this.hits,
      misses: this.misses,
      size: this.memory.size,
    }
  }

  clear(): void {
    this.memory.clear()
    this.hits = 0
    this.misses = 0
  }
}

export const cache = new CacheClient()
