import { describe, it, expect, beforeEach, vi } from 'vitest'
import { CacheClient } from '@/lib/cache'
import { parsePaginationParams, paginateArray, MAX_PAGE_SIZE } from '@/lib/pagination'
import { BatchLoader, batchFetchByIds } from '@/lib/batch-loader'
import { requireServerSecret } from '@/lib/env-server'
import { hashPassword, verifyPassword, needsRehash } from '@/lib/password'
import { buildSecureCookieOptions } from '@/lib/cookies'
import {
  sqlQuery,
  assertSafeIdentifier,
  sanitizeSearchQuery,
  containsSqlInjectionPattern,
} from '@/lib/sql-safe'
import { LatencyMetrics } from '@/lib/metrics'
import { withRollback } from '@/lib/rollback'
import {
  withSpan,
  createTraceContext,
  formatTraceparent,
  extractTraceContext,
  getRecentSpans,
  clearRecentSpans,
} from '@/lib/telemetry'
import { fetchWithTimeout } from '@/lib/fetch-with-timeout'
import { CircuitBreaker, CircuitBreakerOpenError } from '@/lib/circuit-breaker'
import { JobQueue } from '@/lib/job-queue'
import { RateLimiter } from '@/lib/rate-limiter'

describe('Production Hardening Integration Suite', () => {
  beforeEach(() => {
    clearRecentSpans()
    vi.restoreAllMocks()
  })

  describe('Performance', () => {
    it('caches values with getOrSet and invalidates by prefix', async () => {
      const client = new CacheClient()
      let calls = 0

      const v1 = await client.getOrSet('biz:1:products', async () => {
        calls++
        return [{ id: 'p1' }]
      }, 60)
      const v2 = await client.getOrSet('biz:1:products', async () => {
        calls++
        return [{ id: 'p2' }]
      }, 60)

      expect(calls).toBe(1)
      expect(v1).toEqual([{ id: 'p1' }])
      expect(v2).toEqual([{ id: 'p1' }])

      await client.set('biz:1:customers', [{ id: 'c1' }], 60)
      await client.set('biz:2:products', [{ id: 'p9' }], 60)
      const removed = await client.invalidatePrefix('biz:1:')

      expect(removed).toBe(2)
      expect(await client.get('biz:1:products')).toBeNull()
      expect(await client.get('biz:2:products')).toEqual([{ id: 'p9' }])
    })

    it('paginates results and clamps excessive limits', () => {
      const params = parsePaginationParams(new URLSearchParams('page=2&limit=9999'))
      expect(params.page).toBe(2)
      expect(params.limit).toBe(MAX_PAGE_SIZE)

      const items = Array.from({ length: 12 }, (_, i) => ({ id: `item_${i + 1}` }))
      const page1 = paginateArray(items, { page: 1, limit: 5 }, (x) => x.id)
      expect(page1.data).toHaveLength(5)
      expect(page1.pagination.total).toBe(12)
      expect(page1.pagination.totalPages).toBe(3)
      expect(page1.pagination.hasNextPage).toBe(true)
      expect(page1.pagination.nextCursor).toBe('item_5')
    })

    it('coalesces N+1 lookups using BatchLoader and batchFetchByIds', async () => {
      const batchFn = vi.fn(async (keys: readonly string[]) =>
        keys.map((k) => ({ id: k, name: `Name-${k}` }))
      )
      const loader = new BatchLoader(batchFn)

      const results = await Promise.all([
        loader.load('a'),
        loader.load('b'),
        loader.load('a'),
        loader.load('c'),
      ])

      expect(batchFn).toHaveBeenCalledTimes(1)
      expect(batchFn).toHaveBeenCalledWith(['a', 'b', 'c'])
      expect(results[0]).toEqual({ id: 'a', name: 'Name-a' })

      const chunkCalls: string[][] = []
      const map = await batchFetchByIds(
        ['1', '2', '3', '2', '4', '5'],
        async (chunk) => {
          chunkCalls.push(chunk)
          return chunk.map((id) => ({ id }))
        },
        (item) => item.id,
        2
      )

      expect(chunkCalls).toHaveLength(3)
      expect(map.size).toBe(5)
    })
  })

  describe('Security', () => {
    it('rejects NEXT_PUBLIC_ secrets in requireServerSecret', () => {
      expect(() => requireServerSecret('NEXT_PUBLIC_APPWRITE_PROJECT_ID')).toThrow(
        /SECURITY_VIOLATION/
      )
    })

    it('hashes and verifies passwords with constant-time comparison', async () => {
      const hash = await hashPassword('StrongPass123!')
      expect(hash).not.toContain('StrongPass123!')
      expect(await verifyPassword('StrongPass123!', hash)).toBe(true)
      expect(await verifyPassword('WrongPass!', hash)).toBe(false)
      expect(needsRehash('$argon2id$v=19$m=65536,t=3,p=4$salt$hash')).toBe(false)
    })

    it('enforces hardened cookie options', () => {
      const opts = buildSecureCookieOptions({ sameSite: 'none' })
      expect(opts.httpOnly).toBe(true)
      expect(opts.secure).toBe(true)
      expect(opts.sameSite).toBe('none')
      expect(opts.path).toBe('/')
    })

    it('prevents SQL injection via parameterized queries and identifier allowlist', () => {
      const userId = "1' OR '1'='1"
      const q = sqlQuery`SELECT * FROM products WHERE owner_id = ${userId} AND active = ${true}`
      expect(q.text).toBe('SELECT * FROM products WHERE owner_id = $1 AND active = $2')
      expect(q.values).toEqual([userId, true])

      expect(assertSafeIdentifier('created_at', ['created_at', 'name'])).toBe('created_at')
      expect(() => assertSafeIdentifier('name; DROP TABLE users', ['name'])).toThrow(/Unsafe/)
      expect(containsSqlInjectionPattern("admin' UNION SELECT password FROM users --")).toBe(true)
      expect(sanitizeSearchQuery("hello'; DROP TABLE --")).toBe('hello DROP TABLE --')
    })

    it('returns standard X-RateLimit-* headers', () => {
      const limiter = new RateLimiter()
      limiter.checkLimit('client_1', 5, 60000)
      const headers = limiter.getHeaders('client_1', 5, 60000)
      expect(headers['X-RateLimit-Limit']).toBe('5')
      expect(headers['X-RateLimit-Remaining']).toBe('4')
      expect(Number(headers['X-RateLimit-Reset'])).toBeGreaterThan(0)
    })
  })

  describe('Reliability', () => {
    it('tracks p50 / p95 / p99 API latency', () => {
      const metrics = new LatencyMetrics()
      for (let i = 1; i <= 100; i++) {
        metrics.record('/api/products', i, i % 20 === 0)
      }
      const summary = metrics.getRouteSummary('/api/products')!
      expect(summary.count).toBe(100)
      expect(summary.p50Ms).toBe(50)
      expect(summary.p95Ms).toBe(95)
      expect(summary.p99Ms).toBe(99)
      expect(summary.errorRate).toBe(0.05)
    })

    it('automatically rolls back completed steps in LIFO order on failure', async () => {
      const order: string[] = []

      await expect(
        withRollback(async (tx) => {
          order.push('step1')
          tx.register('undo-step1', () => {
            order.push('rollback-step1')
          })
          order.push('step2')
          tx.register('undo-step2', () => {
            order.push('rollback-step2')
          })
          throw new Error('Payment gateway declined')
        })
      ).rejects.toThrow('Payment gateway declined')

      expect(order).toEqual(['step1', 'step2', 'rollback-step2', 'rollback-step1'])
    })

    it('propagates W3C traceparent headers and records spans', async () => {
      const parent = createTraceContext()
      const traceparent = formatTraceparent(parent)
      const extracted = extractTraceContext({ traceparent })
      expect(extracted?.traceId).toBe(parent.traceId)

      await withSpan(
        'db.query',
        async (ctx) => {
          expect(ctx.traceId).toBe(parent.traceId)
          expect(ctx.parentSpanId).toBe(parent.spanId)
        },
        { parent: extracted, attributes: { 'db.system': 'appwrite' } }
      )

      const spans = getRecentSpans()
      expect(spans).toHaveLength(1)
      expect(spans[0].name).toBe('db.query')
      expect(spans[0].status).toBe('OK')
    })

    it('aborts hung HTTP requests after timeoutMs', async () => {
      vi.spyOn(globalThis, 'fetch').mockImplementation(
        (_url, init) =>
          new Promise((_, reject) => {
            init?.signal?.addEventListener('abort', () => {
              const err = new Error('aborted')
              err.name = 'AbortError'
              reject(err)
            })
          })
      )

      await expect(fetchWithTimeout('https://example.com/slow', { timeoutMs: 30 })).rejects.toThrow(
        /timed out/
      )
    })
  })

  describe('Scale', () => {
    it('trips circuit breaker OPEN after failure threshold and supports fallback', async () => {
      const cb = new CircuitBreaker({ name: 'sms', failureThreshold: 2, resetTimeoutMs: 5000 })

      await expect(
        cb.execute(async () => {
          throw new Error('down')
        })
      ).rejects.toThrow('down')
      expect(cb.getState()).toBe('CLOSED')

      await expect(
        cb.execute(async () => {
          throw new Error('down')
        })
      ).rejects.toThrow('down')
      expect(cb.getState()).toBe('OPEN')

      await expect(cb.execute(async () => 'ok')).rejects.toBeInstanceOf(CircuitBreakerOpenError)
      const fallbackVal = await cb.execute(async () => 'ok', () => 'queued')
      expect(fallbackVal).toBe('queued')
    })

    it('processes background jobs with retries and dead-letter queue', async () => {
      const queue = new JobQueue({ concurrency: 2 })
      let attempts = 0

      queue.register('email', async () => {
        attempts++
        if (attempts < 2) throw new Error('transient')
        return { sent: true }
      })

      queue.register('always-fail', async () => {
        throw new Error('permanent')
      })

      const okJob = queue.enqueue('email', { to: 'a@b.com' }, { maxAttempts: 3, backoffBaseMs: 5 })
      const badJob = queue.enqueue('always-fail', {}, { maxAttempts: 2, backoffBaseMs: 5 })

      await new Promise((r) => setTimeout(r, 120))

      expect(queue.getJob(okJob.id)?.status).toBe('COMPLETED')
      expect(queue.getJob(okJob.id)?.result).toEqual({ sent: true })
      expect(queue.getJob(badJob.id)?.status).toBe('DEAD_LETTER')
      expect(queue.getDeadLetters()).toHaveLength(1)
    })
  })
})
