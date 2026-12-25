import { NextResponse } from 'next/server'
import { databases, DATABASE_ID, COLLECTIONS } from '@/config/appwrite'
import { Query } from 'appwrite'
import { withTimeout } from '@/lib/async-utils'
import { latencyMetrics } from '@/lib/metrics'
import { cache } from '@/lib/cache'
import { createTraceHeaders, extractTraceContext, withSpan } from '@/lib/telemetry'

export const dynamic = 'force-dynamic'

/**
 * Readiness Probe API Route (`GET /api/ready`)
 *
 * Distinct from liveness (`/api/health`): returns HTTP 200 strictly when
 * required dependencies (Appwrite database) are reachable within timeout,
 * signaling load balancers and Kubernetes to route traffic to this replica.
 */
export async function GET(request: Request) {
  const parentTrace = extractTraceContext(request.headers)
  let responseHeaders: Record<string, string> = {
    'Cache-Control': 'no-store, no-cache, must-revalidate',
  }

  const check = await withSpan(
    'GET /api/ready',
    async (ctx) => {
      responseHeaders = { ...responseHeaders, ...createTraceHeaders(ctx) }
      const start = Date.now()
      try {
        await latencyMetrics.measure('GET /api/ready', () =>
          withTimeout(
            databases.listDocuments(DATABASE_ID, COLLECTIONS.BUSINESSES, [Query.limit(1)]),
            3000,
            'Readiness database check timed out after 3000ms'
          )
        )
        return { ready: true, latencyMs: Date.now() - start, error: null as string | null }
      } catch (err: any) {
        return {
          ready: false,
          latencyMs: Date.now() - start,
          error: (err?.message || 'Dependency check failed') as string | null,
        }
      }
    },
    { parent: parentTrace, attributes: { 'http.route': '/api/ready' } }
  )

  return NextResponse.json(
    {
      ready: check.ready,
      timestamp: new Date().toISOString(),
      checks: {
        database: {
          status: check.ready ? 'ready' : 'unavailable',
          latencyMs: check.latencyMs,
          ...(check.error ? { error: check.error } : {}),
        },
        cache: cache.getStats(),
      },
    },
    {
      status: check.ready ? 200 : 503,
      headers: responseHeaders,
    }
  )
}
