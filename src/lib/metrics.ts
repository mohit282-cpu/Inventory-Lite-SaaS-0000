/**
 * In-Process API Latency Metrics (p50 / p95 / p99)
 *
 * Uses a bounded ring buffer per route so memory stays constant while
 * accurately reporting p95 latency and error rates to health/metrics endpoints.
 */

export interface RouteMetricsSummary {
  route: string
  count: number
  errorCount: number
  errorRate: number
  avgMs: number
  p50Ms: number
  p95Ms: number
  p99Ms: number
  maxMs: number
}

interface RouteBucket {
  samples: number[]
  count: number
  errorCount: number
}

const DEFAULT_WINDOW_SIZE = 500

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))
  return Math.round(sorted[idx] * 100) / 100
}

export class LatencyMetrics {
  private buckets = new Map<string, RouteBucket>()
  private readonly maxSamples: number

  constructor(maxSamples = DEFAULT_WINDOW_SIZE) {
    this.maxSamples = maxSamples
  }

  record(route: string, durationMs: number, isError = false): void {
    const safeDuration = Math.max(0, durationMs)
    let bucket = this.buckets.get(route)
    if (!bucket) {
      bucket = { samples: [], count: 0, errorCount: 0 }
      this.buckets.set(route, bucket)
    }

    bucket.count++
    if (isError) bucket.errorCount++

    bucket.samples.push(safeDuration)
    if (bucket.samples.length > this.maxSamples) {
      bucket.samples.shift()
    }
  }

  getRouteSummary(route: string): RouteMetricsSummary | null {
    const bucket = this.buckets.get(route)
    if (!bucket || bucket.count === 0) return null

    const sorted = [...bucket.samples].sort((a, b) => a - b)
    const sum = sorted.reduce((acc, v) => acc + v, 0)

    return {
      route,
      count: bucket.count,
      errorCount: bucket.errorCount,
      errorRate: Math.round((bucket.errorCount / bucket.count) * 10000) / 10000,
      avgMs: Math.round((sum / sorted.length) * 100) / 100,
      p50Ms: percentile(sorted, 50),
      p95Ms: percentile(sorted, 95),
      p99Ms: percentile(sorted, 99),
      maxMs: sorted.length > 0 ? Math.round(sorted[sorted.length - 1] * 100) / 100 : 0,
    }
  }

  getSnapshot(): RouteMetricsSummary[] {
    const out: RouteMetricsSummary[] = []
    for (const route of this.buckets.keys()) {
      const summary = this.getRouteSummary(route)
      if (summary) out.push(summary)
    }
    return out.sort((a, b) => b.p95Ms - a.p95Ms)
  }

  /**
   * Time an async API handler or service call and record its latency automatically.
   */
  async measure<T>(route: string, fn: () => Promise<T>): Promise<T> {
    const start = performance.now ? performance.now() : Date.now()
    let isError = false
    try {
      return await fn()
    } catch (err) {
      isError = true
      throw err
    } finally {
      const end = performance.now ? performance.now() : Date.now()
      this.record(route, end - start, isError)
    }
  }

  clear(): void {
    this.buckets.clear()
  }
}

export const latencyMetrics = new LatencyMetrics()
