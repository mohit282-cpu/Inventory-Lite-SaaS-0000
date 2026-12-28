import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

// In-memory Appwrite stand-in: the error paths below never reach persistence,
// but the route module imports these bindings at load time.
vi.mock('@/config/appwrite', () => ({
  DATABASE_ID: 'test_db',
  COLLECTIONS: {
    BUSINESSES: 'businesses',
    USERS: 'users',
    BUSINESS_MEMBERS: 'business_members',
  },
  BUCKETS: { LOGOS: 'business_logos', DOCUMENTS: 'documents' },
  databases: {
    listDocuments: vi.fn(async () => ({ documents: [], total: 0 })),
    createDocument: vi.fn(async (_db: string, _col: string, id: string, data: any) => ({
      $id: id || `doc_${Date.now()}`,
      ...data,
    })),
    deleteDocument: vi.fn(async () => ({})),
  },
  account: {
    deleteSessions: vi.fn(async () => ({})),
    deleteSession: vi.fn(async () => ({})),
  },
  storage: {
    listFiles: vi.fn(async () => ({ files: [] })),
    deleteFile: vi.fn(async () => ({})),
  },
}))

// Mock Appwrite auth classes so credential verification never hits the network:
// createEmailPasswordSession always rejects, which is exactly the
// "wrong password" error path this suite exercises.
vi.mock('appwrite', async (importOriginal) => {
  const actual = await importOriginal<typeof import('appwrite')>()
  return {
    ...actual,
    Client: class MockClient {
      setEndpoint() {
        return this
      }
      setProject() {
        return this
      }
      setSession() {
        return this
      }
    },
    Account: class MockAccount {
      async createEmailPasswordSession(): Promise<never> {
        throw new Error('Invalid credentials')
      }
      async get() {
        return null
      }
    },
  }
})

import { POST } from '@/app/api/account/delete/route'
import { rateLimiter } from '@/lib/rate-limiter'

function makeRequest(body: unknown): NextRequest {
  return new NextRequest('http://localhost:3000/api/account/delete', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-real-ip': '198.51.100.77',
    },
    body: JSON.stringify(body),
  })
}

describe('POST /api/account/delete — auth & error paths (integration)', () => {
  beforeEach(() => {
    rateLimiter.reset()
  })

  it('rejects a missing password with HTTP 400', async () => {
    const res = await POST(makeRequest({}))
    expect(res.status).toBe(400)
    const data = await res.json()
    expect(data.error).toMatch(/password/i)
  })

  it('rejects a missing or invalid userEmail with HTTP 400', async () => {
    const res = await POST(makeRequest({ password: 'secret-123' }))
    expect(res.status).toBe(400)
    const data = await res.json()
    expect(data.error).toMatch(/userEmail/i)
  })

  it('returns 400 when Appwrite rejects the credentials', async () => {
    const res = await POST(
      makeRequest({ password: 'secret-123', userEmail: 'user@example.com' })
    )
    expect(res.status).toBe(400)
    const data = await res.json()
    expect(data.error).toMatch(/re-authentication failed/i)
  })

  it('instruments every response with an x-request-id header', async () => {
    const res = await POST(makeRequest({}))
    expect(res.headers.get('x-request-id')).toBeTruthy()
  })

  it('rate-limits repeated attempts with HTTP 429 after 5 per minute', async () => {
    // 5 attempts pass the limiter (each failing later at the password check)...
    for (let i = 0; i < 5; i++) {
      const res = await POST(makeRequest({}))
      expect(res.status).toBe(400)
    }
    // ...the 6th is blocked before any credential work happens.
    const res6 = await POST(makeRequest({}))
    expect(res6.status).toBe(429)
    const data = await res6.json()
    expect(data.error).toMatch(/rate limit exceeded/i)
  })
})
