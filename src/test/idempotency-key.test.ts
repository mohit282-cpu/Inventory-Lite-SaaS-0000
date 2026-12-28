import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/config/appwrite', () => ({
  DATABASE_ID: 'test_db',
  COLLECTIONS: { CONTACT_SUBMISSIONS: 'contact_submissions' },
  databases: {
    createDocument: vi.fn(async (_db: string, _col: string, id: string, data: any) => ({
      $id: id,
      ...data,
    })),
    listDocuments: vi.fn(async () => ({ documents: [], total: 0 })),
  },
}))

import { withIdempotencyKey, resetIdempotencyKeyStoreForTests } from '@/lib/idempotency-key'
import { POST as contactPost } from '@/app/api/contact/route'

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })

describe('withIdempotencyKey', () => {
  beforeEach(() => {
    resetIdempotencyKeyStoreForTests()
  })

  it('passes through when no key is provided', async () => {
    const handler = vi.fn(async () => jsonResponse({ ok: true }))
    await withIdempotencyKey('t', null, handler)
    await withIdempotencyKey('t', undefined, handler)
    expect(handler).toHaveBeenCalledTimes(2)
  })

  it('replays the stored response for a repeated key', async () => {
    const handler = vi.fn(async () => jsonResponse({ ok: true }, 201))

    const first = await withIdempotencyKey('t', 'key-1', handler)
    const second = await withIdempotencyKey('t', 'key-1', handler)

    expect(handler).toHaveBeenCalledTimes(1)
    expect(first.status).toBe(201)
    expect(second.status).toBe(201)
    expect(second.headers.get('idempotency-replayed')).toBe('true')
    expect(first.headers.get('idempotency-replayed')).toBeNull()
    expect(await second.json()).toEqual(await first.json())
  })

  it('does not deduplicate across different scopes or keys', async () => {
    const handler = vi.fn(async () => jsonResponse({ n: 1 }))
    await withIdempotencyKey('a', 'k', handler)
    await withIdempotencyKey('b', 'k', handler)
    await withIdempotencyKey('a', 'other', handler)
    expect(handler).toHaveBeenCalledTimes(3)
  })

  it('never replays failures — the same key can retry after an error', async () => {
    const handler = vi
      .fn<() => Promise<Response>>()
      .mockResolvedValueOnce(jsonResponse({ error: 'boom' }, 500))
      .mockResolvedValueOnce(jsonResponse({ ok: true }, 200))

    const failed = await withIdempotencyKey('t', 'retry-key', handler)
    const retried = await withIdempotencyKey('t', 'retry-key', handler)

    expect(failed.status).toBe(500)
    expect(retried.status).toBe(200)
    expect(handler).toHaveBeenCalledTimes(2)
  })

  it('shares one execution between concurrent duplicates', async () => {
    let release!: () => void
    const gate = new Promise<void>((r) => (release = r))
    const handler = vi.fn(async () => {
      await gate
      return jsonResponse({ shared: true })
    })

    const p1 = withIdempotencyKey('t', 'concurrent', handler)
    const p2 = withIdempotencyKey('t', 'concurrent', handler)
    release()

    const [r1, r2] = await Promise.all([p1, p2])
    expect(handler).toHaveBeenCalledTimes(1)
    expect(r2.headers.get('idempotency-replayed')).toBe('true')
    expect(await r1.json()).toEqual({ shared: true })
    expect(await r2.json()).toEqual({ shared: true })
  })
})

describe('POST /api/contact — Idempotency-Key integration', () => {
  beforeEach(async () => {
    resetIdempotencyKeyStoreForTests()
    const { databases } = await import('@/config/appwrite')
    vi.mocked(databases.createDocument).mockClear()
  })

  const validBody = {
    name: 'Test User',
    phone: '9800000000',
    message: 'This is a test message for the support team.',
  }

  function makeRequest(key?: string): NextRequest {
    return new NextRequest('http://localhost/api/contact', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-real-ip': '203.0.113.9',
        ...(key ? { 'idempotency-key': key } : {}),
      },
      body: JSON.stringify(validBody),
    })
  }

  /** The mock is shared with the rate-limiter, which also persists documents. */
  async function contactInserts() {
    const { databases } = await import('@/config/appwrite')
    return vi
      .mocked(databases.createDocument)
      .mock.calls.filter((call) => call[1] === 'contact_submissions')
  }

  it('persists once and replays for a repeated Idempotency-Key', async () => {
    const first = await contactPost(makeRequest('submit-1'))
    const second = await contactPost(makeRequest('submit-1'))

    expect(first.status).toBe(200)
    expect(second.status).toBe(200)
    expect(second.headers.get('idempotency-replayed')).toBe('true')
    expect(await contactInserts()).toHaveLength(1)
    expect(await first.json()).toEqual(await second.json())
  })

  it('executes normally when no Idempotency-Key is sent', async () => {
    const res = await contactPost(makeRequest())
    expect(res.status).toBe(200)
    expect(res.headers.get('idempotency-replayed')).toBeNull()
    expect(await contactInserts()).toHaveLength(1)
  })
})
