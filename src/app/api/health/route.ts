import { NextResponse } from 'next/server'
import { databases, DATABASE_ID, COLLECTIONS } from '@/config/appwrite'
import { Query } from 'appwrite'
import { withTimeout } from '@/lib/async-utils'
import { latencyMetrics } from '@/lib/metrics'
import { cache } from '@/lib/cache'
import { createTraceHeaders, extractTraceContext, withSpan } from '@/lib/telemetry'

export const dynamic = 'force-dynamic'

/**
 * Health Check API Route
 *
 * Returns HTTP 200 when application and database are healthy.
 * Returns HTTP 503 when application is up but Appwrite database connectivity fails,
 * allowing monitoring systems and load balancers to distinguish application availability
 * from database degradation.
 *
 * Supports `?metrics=true` to expose p50/p95/p99 API latency metrics and cache stats.
 */
export async function GET(request: Request) {
  const timestamp = new Date().toISOString()
  const uptime = process.uptime ? Math.floor(process.uptime()) : 0
  const includeMetrics = new URL(request.url).searchParams.get('metrics') === 'true'
  const parentTrace = extractTraceContext(request.headers)

  let responseHeaders: Record<string, string> = {
    'Cache-Control': 'no-store, no-cache, must-revalidate',
  }

  const dbCheck = await withSpan(
    'GET /api/health',
    async (ctx) => {
      responseHeaders = { ...responseHeaders, ...createTraceHeaders(ctx) }
      const start = Date.now()
      try {
        await latencyMetrics.measure('GET /api/health', () =>
          withTimeout(
            databases.listDocuments(DATABASE_ID, COLLECTIONS.BUSINESSES, [Query.limit(1)]),
            5000,
            'Database health check timed out after 5000ms'
          )
        )
        return {
          status: 'connected' as const,
          latencyMs: Date.now() - start,
          error: null as string | null,
        }
      } catch (err: any) {
        return {
          status: 'disconnected' as const,
          latencyMs: Date.now() - start,
          error: (err?.message || 'Database query failed') as string | null,
        }
      }
    },
    { parent: parentTrace, attributes: { 'http.route': '/api/health' } }
  )

  const isHealthy = dbCheck.status === 'connected'

  const responsePayload = {
    status: isHealthy ? 'healthy' : 'degraded',
    version: '1.0.0',
    timestamp,
    uptimeSeconds: uptime,
    services: {
      web: { status: 'up' },
      database: {
        status: dbCheck.status,
        latencyMs: dbCheck.latencyMs,
        ...(dbCheck.error ? { error: dbCheck.error } : {}),
      },
      cache: cache.getStats(),
    },
    ...(includeMetrics ? { metrics: { latency: latencyMetrics.getSnapshot() } } : {}),
  }

  return NextResponse.json(responsePayload, {
    status: isHealthy ? 200 : 503,
    headers: responseHeaders,
  })
}
